/** Resolution of an OpenAPI document into the parts that are converted to types. */

import { buildDocs } from "../helpers/docstring.ts";
import { componentNameFromRef, expectRecord, joinPointer, optionalRecord, } from "../helpers/pointers.ts";
import {
  HTTP_METHODS,
  type HttpMethod,
  type ResolvedApi,
  type ResolvedBody,
  type ResolvedContent,
  type ResolvedOperation,
  type ResolvedParameter,
  type ResolvedPath,
  type ResolvedResponse,
  type SchemaSite,
} from "../helpers/resolved.ts";
import type { ComponentSection, OpenApiDocument } from "../openapi/parse.ts";

/** Regex matching for status keys covering a range of status codes, such as `4XX`. */
const STATUS_RANGE = /^[1-5]XX$/i;

/** A property of the OpenAPI `components` field whose objects are found by following references. */
type ResolvedSection = Exclude<ComponentSection, "schemas">;

/** A document object with any references to other components resolved. */
interface ResolvedObject {
  /** The resolved object. */
  readonly value: Record<string, unknown>;

  /** Location of the resolved object. */
  readonly pointer: string;
}

/** A parameter definition with references resolved, before it is filtered by location. */
interface Parameter {
  /** The parameter name. */
  readonly name: string;

  /** The parameter location, such as `path` or `query`. */
  readonly location: string;

  /** The parameter object from the document. */
  readonly definition: Record<string, unknown>;

  /** Location of the parameter object. */
  readonly pointer: string;
}

/**
 * Resolve an OpenAPI document into the parts that are converted to types.
 *
 * @param openApiSpec The parsed OpenAPI specification.
 * @returns The schemas and operations of the document.
 * @throws Error If a path, operation, parameter, request body, or response cannot be resolved.
 */
export function resolveDocument(openApiSpec: OpenApiDocument): ResolvedApi {
  const schemas = openApiSpec.components?.schemas ?? {};
  const paths = openApiSpec.paths ?? {};

  return {
    info: openApiSpec.info,

    // The parser only accepts versions 3.0 to 3.2, and versions 3.1 and 3.2 use the same schema rules
    isOpenApi30: /^3\.0(?:\.\d+)?$/.test(openApiSpec.openapi),

    schemas: new Map(Object.keys(schemas).sort().map((name) => {
      return [name, {schema: schemas[name], pointer: joinPointer("#/components/schemas", name)}];
    })),

    paths: Object.keys(paths).sort().map((path) => {
      return resolvePath(path, paths[path], openApiSpec, joinPointer("#/paths", path));
    }),
  };
}

/**
 * Resolve a path item and the operations defined on it.
 *
 * @param path The path template.
 * @param value The path item object.
 * @param document The OpenAPI document containing the path item.
 * @param pointer Location of the path item.
 * @returns The path and its operations.
 * @throws Error If the path item is not an object, is a reference, uses `additionalOperations`, or an operation cannot be resolved.
 */
function resolvePath(path: string, value: unknown, document: OpenApiDocument, pointer: string): ResolvedPath {
  const pathItem = expectRecord(value, pointer);
  if (Object.hasOwn(pathItem, "$ref")) {
    throw new Error(`Path item references are not supported at ${pointer}/$ref`);
  }

  // OpenAPI 3.2 operations for methods without a fixed field would need an open-ended method type
  if (Object.hasOwn(pathItem, "additionalOperations")) {
    throw new Error(`Additional operations are not supported at ${pointer}/additionalOperations`);
  }

  const sharedParameters = readParameters(pathItem, document, pointer);
  const operations = HTTP_METHODS.filter((method) => Object.hasOwn(pathItem, method)).map((method) => {
    const operationPointer = `${pointer}/${method}`;
    const operation = expectRecord(pathItem[method], operationPointer);
    return resolveOperation(method, operation, sharedParameters, document, operationPointer);
  });

  return {path, docs: buildDocs([pathItem["summary"], pathItem["description"]]), operations};
}

/**
 * Resolve an operation's parameters, request body, and responses.
 *
 * @param method The HTTP method that defines the operation.
 * @param operation The operation object.
 * @param sharedParameters Parameters defined on the path item, which apply to every operation.
 * @param document The OpenAPI document containing the operation.
 * @param pointer Location of the operation.
 * @returns The resolved operation.
 * @throws Error If a parameter, request body, or response cannot be resolved.
 */
function resolveOperation(
  method: HttpMethod,
  operation: Record<string, unknown>,
  sharedParameters: readonly Parameter[],
  document: OpenApiDocument,
  pointer: string,
): ResolvedOperation {
  const parameters = mergeParameters(sharedParameters, readParameters(operation, document, pointer));
  const tags = operation["deprecated"] === true ? ["@deprecated"] : [];

  return {
    method,
    docs: buildDocs([operation["summary"], operation["description"]], tags),
    parameters: resolveParameters(parameters, document),
    requestBody: resolveRequestBody(operation, document, pointer),
    responses: resolveResponses(operation, document, pointer),
  };
}

/**
 * Read the parameters listed by a path item or operation, resolving references.
 *
 * @param owner The path item or operation object.
 * @param document The OpenAPI document containing the owner.
 * @param pointer Location of the owner.
 * @returns The parameters in the order they are listed.
 * @throws Error If the parameter list or a parameter is malformed.
 */
function readParameters(owner: Record<string, unknown>, document: OpenApiDocument, pointer: string): Parameter[] {
  if (!Object.hasOwn(owner, "parameters")) {
    return [];
  }

  const listPointer = `${pointer}/parameters`;
  const parameterList = owner["parameters"];
  if (!Array.isArray(parameterList)) {
    throw new Error(`Expected an array of parameters at ${listPointer}`);
  }

  // Resolve each parameter and confirm it has a name and location
  return parameterList.map((entry, index) => {
    const resolved = resolveObject(entry, "parameters", document, `${listPointer}/${index}`);
    const name = resolved.value["name"];
    const location = resolved.value["in"];
    if (typeof name !== "string" || typeof location !== "string") {
      throw new Error(`Expected a parameter with a string name and location at ${resolved.pointer}`);
    }

    return {name, location, definition: resolved.value, pointer: resolved.pointer};
  });
}

/**
 * Combine the parameters of a path item and one of its operations.
 *
 * Parameters are matched by name and location, as described by the OpenAPI
 * specification, and an operation parameter replaces a matching path item parameter.
 *
 * @param shared Parameters defined on the path item.
 * @param own Parameters defined on the operation.
 * @returns The combined parameters.
 */
function mergeParameters(shared: readonly Parameter[], own: readonly Parameter[]): Parameter[] {
  const merged = new Map<string, Parameter>();
  for (const parameter of [...shared, ...own]) {
    merged.set(`${parameter.location}:${parameter.name}`, parameter);
  }

  return [...merged.values()];
}

/**
 * Resolve the path and query parameters of an operation.
 *
 * Path parameters are always required. Query parameters are required only if marked as required.
 *
 * @param parameters The operation's parameters, in every location.
 * @param document The OpenAPI document containing the parameters.
 * @returns The path and query parameters, in their original order.
 * @throws Error If a parameter is a query string parameter or its media type reference cannot be resolved.
 */
function resolveParameters(parameters: readonly Parameter[], document: OpenApiDocument): ResolvedParameter[] {
  const resolved: ResolvedParameter[] = [];
  for (const {name, location, definition, pointer} of parameters) {
    // OpenAPI 3.2 query string parameters replace the individual query parameters, so skipping them would be wrong
    if (location === "querystring") {
      throw new Error(`Query string parameters are not supported at ${pointer}/in`);
    }

    // Header and cookie parameters are not part of the endpoint map
    if (location !== "path" && location !== "query") {
      continue;
    }

    const tags = definition["deprecated"] === true ? ["@deprecated"] : [];
    resolved.push({
      name,
      location,
      required: location === "path" || definition["required"] === true,
      docs: buildDocs([definition["description"]], tags),
      schema: parameterSchema(definition, document, pointer),
    });
  }

  return resolved;
}

/**
 * Return the schema describing a parameter's value.
 *
 * @param definition The parameter object.
 * @param document The OpenAPI document containing the parameter.
 * @param pointer Location of the parameter object.
 * @returns The schema, or the empty schema if the parameter defines none.
 * @throws Error If the parameter's content is malformed or its media type reference cannot be resolved.
 */
function parameterSchema(definition: Record<string, unknown>, document: OpenApiDocument, pointer: string): SchemaSite {
  if (Object.hasOwn(definition, "schema")) {
    return {schema: definition["schema"], pointer: `${pointer}/schema`};
  }

  // Parameters may describe their value with a single media type instead of a schema
  const content = optionalRecord(definition, "content", pointer);
  const [mediaEntry] = Object.entries(content);
  if (mediaEntry === undefined) {
    return {schema: {}, pointer};
  }

  const [mediaType, media] = mediaEntry;
  return mediaSchema(media, document, joinPointer(`${pointer}/content`, mediaType));
}

/**
 * Resolve an operation's request body.
 *
 * @param operation The operation object.
 * @param document The OpenAPI document containing the operation.
 * @param pointer Location of the operation.
 * @returns The request body, or `undefined` if the operation does not accept one.
 * @throws Error If the request body or one of its media types cannot be resolved.
 */
function resolveRequestBody(operation: Record<string, unknown>, document: OpenApiDocument, pointer: string): ResolvedBody | undefined {
  if (!Object.hasOwn(operation, "requestBody")) {
    return undefined;
  }

  const body = resolveObject(operation["requestBody"], "requestBodies", document, `${pointer}/requestBody`);
  return {required: body.value["required"] === true, content: resolveContent(body.value, document, body.pointer)};
}

/**
 * Resolve an operation's responses.
 *
 * Responses are sorted by status code, followed by status ranges and the default response.
 *
 * @param operation The operation object.
 * @param document The OpenAPI document containing the operation.
 * @param pointer Location of the operation.
 * @returns The responses, sorted by status.
 * @throws Error If the responses are malformed or a response or one of its media types cannot be resolved.
 */
function resolveResponses(operation: Record<string, unknown>, document: OpenApiDocument, pointer: string): ResolvedResponse[] {
  const responsesPointer = `${pointer}/responses`;
  const responses = optionalRecord(operation, "responses", pointer);

  return Object.keys(responses).sort(compareStatuses).map((status) => {
    const response = resolveObject(responses[status], "responses", document, joinPointer(responsesPointer, status));
    return {
      status,
      docs: buildDocs([response.value["description"]]),
      content: resolveContent(response.value, document, response.pointer),
    };
  });
}

/**
 * Resolve the media types of a request body or response.
 *
 * @param owner The request body or response object.
 * @param document The OpenAPI document containing the owner.
 * @param pointer Location of the owner.
 * @returns The schemas of the JSON media types, or the kind of content if none are JSON.
 * @throws Error If the content is malformed or a JSON media type reference cannot be resolved.
 */
function resolveContent(owner: Record<string, unknown>, document: OpenApiDocument, pointer: string): ResolvedContent {
  const contentPointer = `${pointer}/content`;
  const content = optionalRecord(owner, "content", pointer);
  const mediaTypes = Object.keys(content);
  if (mediaTypes.length === 0) {
    return {kind: "none"};
  }

  const jsonMediaTypes = mediaTypes.filter((mediaType) => isJsonMediaType(mediaType));
  if (jsonMediaTypes.length === 0) {
    return {kind: "other"};
  }

  const schemas = jsonMediaTypes.map((mediaType) => {
    return mediaSchema(content[mediaType], document, joinPointer(contentPointer, mediaType));
  });
  return {kind: "json", schemas};
}

/**
 * Return the schema of a media type object.
 *
 * Media type objects may reference a shared component in `components.mediaTypes`,
 * which OpenAPI 3.2 introduced.
 *
 * @param media The media type object, which may be a reference object.
 * @param document The OpenAPI document containing the media type object.
 * @param pointer Location of the media type object.
 * @returns The schema, or the empty schema if the media type defines none.
 * @throws Error If the media type reference cannot be resolved.
 */
function mediaSchema(media: unknown, document: OpenApiDocument, pointer: string): SchemaSite {
  const resolved = resolveObject(media, "mediaTypes", document, pointer);
  return Object.hasOwn(resolved.value, "schema")
    ? {schema: resolved.value["schema"], pointer: `${resolved.pointer}/schema`}
    : {schema: {}, pointer: resolved.pointer};
}

/**
 * Return a parameter, request body, response, or media type object with references resolved.
 *
 * References are followed until an object without a `$ref` is found. Because the
 * resolved location is returned, a problem inside a shared component is reported at
 * the component rather than at every operation that uses it.
 *
 * @param value The object, which may be a reference object.
 * @param section The property of `components` that references must point into.
 * @param document The OpenAPI document containing the object.
 * @param pointer Location of the object.
 * @returns The resolved object and its location.
 * @throws Error If a value is not an object, or a reference does not match a component in `section` or is circular.
 */
function resolveObject(
  value: unknown,
  section: ResolvedSection,
  document: OpenApiDocument,
  pointer: string,
): ResolvedObject {
  const components = document.components?.[section] ?? {};
  const visited = new Set<string>();

  let currentObject = expectRecord(value, pointer);
  let currentPointer = pointer;
  while (Object.hasOwn(currentObject, "$ref")) {
    // Confirm the reference points to an existing component
    const ref = currentObject["$ref"];
    const refPointer = `${currentPointer}/$ref`;
    const name = componentNameFromRef(ref, section);
    if (name === undefined || !Object.hasOwn(components, name)) {
      throw new Error(`Reference ${JSON.stringify(ref)} does not match any component in \`components.${section}\` at ${refPointer}`);
    }

    // Guard against references that loop back on themselves
    if (visited.has(name)) {
      throw new Error(`Circular reference to ${JSON.stringify(ref)} at ${refPointer}`);
    }

    visited.add(name);
    currentPointer = joinPointer(`#/components/${section}`, name);
    currentObject = expectRecord(components[name], currentPointer);
  }

  return {value: currentObject, pointer: currentPointer};
}

/**
 * Return whether a media type describes JSON content.
 *
 * @param mediaType The media type, which may include parameters such as a character set.
 * @returns Whether the media type is `application/json` or uses the `+json` structured syntax suffix.
 */
function isJsonMediaType(mediaType: string): boolean {
  const baseType = (mediaType.split(";")[0] ?? "").trim().toLowerCase();
  return baseType === "application/json" || baseType.endsWith("+json");
}

/**
 * Compare two response status keys for sorting.
 *
 * @param left The first status key.
 * @param right The second status key.
 * @returns A negative number, zero, or a positive number, as expected by `Array.prototype.sort`.
 */
function compareStatuses(left: string, right: string): number {
  const rankDifference = statusRank(left) - statusRank(right);
  if (rankDifference !== 0) {
    return rankDifference;
  }

  // Keys with the same rank, such as `4XX` and `4xx`, are ordered by their text
  if (left === right) {
    return 0;
  }

  return left < right ? -1 : 1;
}

/**
 * Return a sort rank for a response status key.
 *
 * Status codes rank by their number, and ranges such as `4XX` rank just after the
 * last code in the range. The `default` response ranks after every status, and any
 * other key ranks last.
 *
 * @param status The status key, such as `200`, `4XX`, or `default`.
 * @returns The sort rank of the status key.
 */
function statusRank(status: string): number {
  if (/^\d{3}$/.test(status)) {
    return Number(status);
  }

  if (STATUS_RANGE.test(status)) {
    return Number(status.charAt(0)) * 100 + 99.5;
  }

  return status === "default" ? 1000 : 1001;
}
