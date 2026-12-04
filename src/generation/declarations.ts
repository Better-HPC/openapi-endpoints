/** Conversion of a resolved OpenAPI document into TypeScript declarations. */

import {
  componentNameFromRef,
  expectRecord,
  joinPointer,
  optionalRecord,
} from "../helpers/pointers.ts";
import { buildDocs } from "../helpers/docstring.ts";
import {
  arrayOf,
  BOOLEAN,
  declaration,
  type GeneratedTypeName,
  intersection,
  literal,
  type ModuleNode,
  NEVER,
  NULL,
  NUMBER,
  objectOf,
  property,
  type PropertyNode,
  reference,
  sourceDeclaration,
  type SourceDeclarationNode,
  STRING,
  type TypeDeclarationNode,
  type TypeNode,
  UNDEFINED,
  union,
  UNKNOWN,
  VOID,
} from "../helpers/nodes.ts";
import {
  HTTP_METHODS,
  type ResolvedApi,
  type ResolvedBody,
  type ResolvedContent,
  type ResolvedOperation,
  type ResolvedParameter,
  type ResolvedPath,
} from "../helpers/resolved.ts";

/** Schema keywords that determine the generated type in every supported OpenAPI version. */
const SHARED_TYPE_KEYWORDS = [
  "$ref",
  "additionalProperties",
  "allOf",
  "anyOf",
  "enum",
  "items",
  "oneOf",
  "properties",
  "required",
  "type",
] as const;

/** Schema keywords that determine the generated type in OpenAPI 3.0 documents. */
const OPENAPI_30_TYPE_KEYWORDS: ReadonlySet<string> = new Set([...SHARED_TYPE_KEYWORDS, "nullable"]);

/** Schema keywords that determine the generated type in OpenAPI 3.1 and later documents. */
const JSON_SCHEMA_TYPE_KEYWORDS: ReadonlySet<string> = new Set([...SHARED_TYPE_KEYWORDS, "const"]);

/** Schema keywords that annotate or validate values without changing the generated type. */
const ANNOTATION_KEYWORDS: ReadonlySet<string> = new Set([
  "$comment",
  "contentEncoding",
  "contentMediaType",
  "default",
  "deprecated",
  "description",
  "discriminator",
  "example",
  "examples",
  "exclusiveMaximum",
  "exclusiveMinimum",
  "externalDocs",
  "format",
  "maxItems",
  "maxLength",
  "maxProperties",
  "maximum",
  "minItems",
  "minLength",
  "minProperties",
  "minimum",
  "multipleOf",
  "pattern",
  "readOnly",
  "title",
  "uniqueItems",
  "writeOnly",
  "xml",
]);

/** Schema keywords that describe the structure of a value when present without `enum` or `const`. */
const STRUCTURE_KEYWORDS = ["additionalProperties", "items", "properties", "required", "type"] as const;

/** Schema keywords that imply an object type when `type` is missing. */
const OBJECT_KEYWORDS = ["additionalProperties", "properties", "required"] as const;

/** Schema keywords that combine a list of subschemas. */
type CompositionKeyword = "allOf" | "anyOf" | "oneOf";

/** Settings shared by the conversion of every schema in a document. */
interface ConversionContext {
  /** Whether schemas follow the OpenAPI 3.0 rules rather than the JSON Schema rules of later versions. */
  readonly isOpenApi30: boolean;

  /** Model type names keyed by schema name. */
  readonly typeNames: ReadonlyMap<string, string>;
}

/** Name of the declared endpoint map. */
const ENDPOINTS_NAME: GeneratedTypeName = "Endpoints";

/** Documentation comment lines written above the endpoint map. */
const ENDPOINTS_DOCS = [
  "Request and response types for every operation in the API, keyed by path and HTTP method.",
  "",
  "Each operation describes its path parameters, query parameters, request body, successful",
  "response, and responses keyed by status. Parts the operation does not define are `never`,",
  "except the successful response, which is `unknown` if there is no `2XX` response.",
  "",
  "Bodies use the type of their JSON content, or `unknown` if their content is not JSON.",
  "Responses without content are `void`, and optional request bodies also accept `undefined`.",
];

/** Regex pattern for the status keys of successful responses, such as `200` or `2XX`. */
const SUCCESS_STATUS = /^2(?:\d\d|XX)$/i;

/**
 * Type expression for the key of the response status `S` in a responses object.
 *
 * Status codes are declared as numeric keys, so numeric strings such as `"200"` are
 * converted to numbers. Other statuses, such as `4XX` and `default`, are used as is.
 */
const STATUS_KEY = "(S extends `${infer N extends number}` ? N : S)";

/**
 * Helper types declared after the endpoint map.
 *
 * The helpers rely on generic parameters and conditional types, which type nodes
 * cannot describe, so they are declared as fixed TypeScript source.
 */
const HELPER_DECLARATIONS: readonly SourceDeclarationNode[] = [
  helperDeclaration(
    "HttpMethod",
    `export type HttpMethod = ${HTTP_METHODS.map((method) => JSON.stringify(method)).join(" | ")};`,
    ["An HTTP method that can define an operation."],
  ),
  helperDeclaration(
    "EndpointPath",
    `export type EndpointPath = keyof ${ENDPOINTS_NAME} & string;`,
    ["A path defined in the endpoint map."],
  ),
  helperDeclaration(
    "EndpointMethod",
    `export type EndpointMethod<P extends EndpointPath> = keyof ${ENDPOINTS_NAME}[P] & HttpMethod;`,
    ["An HTTP method that defines an operation on the given path."],
  ),
  helperDeclaration(
    "EndpointPathsWith",
    [
      "export type EndpointPathsWith<M extends HttpMethod> = {",
      `  [P in EndpointPath]: M extends keyof ${ENDPOINTS_NAME}[P] ? P : never;`,
      "}[EndpointPath];",
    ].join("\n"),
    ["Paths that define an operation for the given HTTP method."],
  ),
  helperDeclaration(
    "EndpointOperation",
    [
      "export type EndpointOperation<P extends EndpointPath, M extends HttpMethod> =",
      `  M extends keyof ${ENDPOINTS_NAME}[P] ? ${ENDPOINTS_NAME}[P][M] : never;`,
    ].join("\n"),
    ["The operation for the given path and HTTP method, or `never` if it is not defined."],
  ),
  operationPartHelper("EndpointPathParams", "path", "Path parameters for the given path and HTTP method."),
  operationPartHelper("EndpointQueryParams", "query", "Query parameters for the given path and HTTP method."),
  operationPartHelper("EndpointRequestBody", "body", "Request body for the given path and HTTP method."),
  operationPartHelper("EndpointResponse", "response", "Successful response body for the given path and HTTP method."),
  helperDeclaration(
    "EndpointStatusResponse",
    [
      "export type EndpointStatusResponse<P extends EndpointPath, M extends HttpMethod, S extends number | string> =",
      `  M extends keyof ${ENDPOINTS_NAME}[P]`,
      `    ? (${ENDPOINTS_NAME}[P][M] extends { responses: infer R } ? R[${STATUS_KEY} & keyof R] : never)`,
      "    : never;",
    ].join("\n"),
    ["Response body for the given path, HTTP method, and response status."],
  ),
];

/**
 * Convert a resolved document into the declarations of the generated module.
 *
 * The module declares one model type per schema in `components.schemas`, followed by
 * the `Endpoints` map, which has one property per path, and the helper types in
 * `HELPER_DECLARATIONS`.
 *
 * @param api The resolved document.
 * @param typeNames Model type names keyed by schema name, as chosen by `assignNames`.
 * @returns The declarations of the generated module.
 * @throws Error If a schema has no type name or cannot be converted, or model types reference each other in a cycle TypeScript rejects.
 */
export function deriveDeclarations(api: ResolvedApi, typeNames: ReadonlyMap<string, string>): ModuleNode {
  const context: ConversionContext = {isOpenApi30: api.isOpenApi30, typeNames};
  const models = [...api.schemas].map(([schemaName, {schema, pointer}]) => {
    const typeName = typeNames.get(schemaName);
    if (typeName === undefined) {
      throw new Error(`No type name was assigned to schema ${JSON.stringify(schemaName)} at ${pointer}`);
    }

    return declaration(typeName, convertSchema(schema, context, pointer), schemaDocs(schema, context, pointer));
  });

  checkReferenceCycles(models, typeNames);

  const paths = api.paths.map((path) => property(path.path, convertPath(path, context), false, path.docs));
  return {
    info: api.info,
    models,
    endpoints: [declaration(ENDPOINTS_NAME, objectOf(paths), ENDPOINTS_DOCS), ...HELPER_DECLARATIONS],
  };
}

/**
 * Convert a path into an object type with one property per HTTP method.
 *
 * @param path The resolved path.
 * @param context The settings shared by the conversion of every schema.
 * @returns The object type describing the operations on the path.
 * @throws Error If a schema used by an operation cannot be converted.
 */
function convertPath(path: ResolvedPath, context: ConversionContext): TypeNode {
  return objectOf(path.operations.map((operation) => {
    return property(operation.method, convertOperation(operation, context), false, operation.docs);
  }));
}

/**
 * Convert an operation into an object type describing its requests and responses.
 *
 * @param operation The resolved operation.
 * @param context The settings shared by the conversion of every schema.
 * @returns The object type with `path`, `query`, `body`, `response`, and `responses` properties.
 * @throws Error If a schema used by the operation cannot be converted.
 */
function convertOperation(operation: ResolvedOperation, context: ConversionContext): TypeNode {
  // Responses without content have no body
  const responses = operation.responses.map((response) => {
    return property(response.status, convertContent(response.content, context) ?? VOID, false, response.docs);
  });

  return objectOf([
    property("path", convertParameters(operation.parameters, "path", context)),
    property("query", convertParameters(operation.parameters, "query", context)),
    property("body", convertRequestBody(operation.requestBody, context)),
    property("response", successResponse(responses)),
    property("responses", responses.length > 0 ? objectOf(responses) : NEVER),
  ]);
}

/**
 * Convert the parameters in one location into an object type keyed by parameter name.
 *
 * @param parameters The operation's parameters.
 * @param location The parameter location to include.
 * @param context The settings shared by the conversion of every schema.
 * @returns The object type, or `never` if the operation has no parameters in the location.
 * @throws Error If a parameter schema cannot be converted.
 */
function convertParameters(
  parameters: readonly ResolvedParameter[],
  location: ResolvedParameter["location"],
  context: ConversionContext,
): TypeNode {
  const properties = parameters
    .filter((parameter) => parameter.location === location)
    .map((parameter) => {
      const {schema, pointer} = parameter.schema;
      return property(parameter.name, convertSchema(schema, context, pointer), !parameter.required, parameter.docs);
    });

  return properties.length > 0 ? objectOf(properties) : NEVER;
}

/**
 * Convert an operation's request body into the type of the body.
 *
 * Bodies without JSON content are typed as `unknown`. Request bodies are optional
 * unless marked as required, so optional bodies also accept `undefined`.
 *
 * @param body The resolved request body, or `undefined` if the operation does not accept one.
 * @param context The settings shared by the conversion of every schema.
 * @returns The request body type, or `never` if the operation does not accept a request body.
 * @throws Error If a schema of the body cannot be converted.
 */
function convertRequestBody(body: ResolvedBody | undefined, context: ConversionContext): TypeNode {
  if (body === undefined) {
    return NEVER;
  }

  const type = convertContent(body.content, context) ?? UNKNOWN;
  return body.required ? type : union([type, UNDEFINED]);
}

/**
 * Convert the media types of a request body or response into the type of the body.
 *
 * @param content The resolved media types.
 * @param context The settings shared by the conversion of every schema.
 * @returns The union of the JSON schemas, `unknown` if no media type is JSON, or `undefined` if there are no media types.
 * @throws Error If a schema cannot be converted.
 */
function convertContent(content: ResolvedContent, context: ConversionContext): TypeNode | undefined {
  switch (content.kind) {
    case "none":
      return undefined;
    case "other":
      return UNKNOWN;
    case "json":
      return union(content.schemas.map(({schema, pointer}) => convertSchema(schema, context, pointer)));
  }
}

/**
 * Return the type of a successful response to an operation.
 *
 * The type is the union of all `2XX` responses, or `unknown` if there are none. The
 * default response is not used, since it usually describes errors.
 *
 * @param responses The operation's responses, keyed by status.
 * @returns The successful response type.
 */
function successResponse(responses: readonly PropertyNode[]): TypeNode {
  const successes = responses.filter((response) => SUCCESS_STATUS.test(response.name));
  return successes.length > 0 ? union(successes.map((response) => response.type)) : UNKNOWN;
}

/**
 * Convert a schema into a TypeScript type.
 *
 * Every applicable keyword contributes a part of the type: references, `allOf`
 * intersections, `oneOf` and `anyOf` unions, and either the enumerated values or
 * the declared structure. The parts are intersected, and the OpenAPI 3.0 `nullable`
 * keyword adds `null`. The schema is assumed to be structurally valid OpenAPI, so only
 * the keywords that affect the generated type are checked. References to other schemas
 * use the model type name.
 *
 * @param schema The schema to convert.
 * @param context The settings shared by the conversion of every schema.
 * @param pointer Location of the schema.
 * @returns The TypeScript type for values matching the schema.
 * @throws Error If the schema is not an object or boolean, or uses an unsupported or malformed keyword.
 */
function convertSchema(schema: unknown, context: ConversionContext, pointer: string): TypeNode {
  // OpenAPI 3.1 introduced boolean schemas that accept any value or no value
  if (typeof schema === "boolean") {
    if (context.isOpenApi30) {
      throw new Error(`Boolean schemas are not supported in OpenAPI 3.0 at ${pointer}`);
    }

    return schema ? UNKNOWN : NEVER;
  }

  const keywords = applicableKeywords(schema, context, pointer);
  validateKeywords(keywords, context, pointer);

  // Collect references and compositions of other schemas
  const parts: TypeNode[] = [];
  if (Object.hasOwn(keywords, "$ref")) {
    parts.push(convertReference(keywords["$ref"], context, `${pointer}/$ref`));
  }

  if (Object.hasOwn(keywords, "allOf")) {
    parts.push(intersection(convertMembers(keywords, "allOf", context, pointer)));
  }

  for (const keyword of ["oneOf", "anyOf"] as const) {
    if (Object.hasOwn(keywords, keyword)) {
      parts.push(union(convertMembers(keywords, keyword, context, pointer)));
    }
  }

  // Enumerated values are more specific than the declared type, so they take precedence
  if (Object.hasOwn(keywords, "const")) {
    parts.push(convertLiteral(keywords["const"], `${pointer}/const`));
  } else if (Object.hasOwn(keywords, "enum")) {
    parts.push(convertEnum(keywords["enum"], `${pointer}/enum`));
  } else if (STRUCTURE_KEYWORDS.some((keyword) => Object.hasOwn(keywords, keyword))) {
    const structure = convertStructure(keywords, context, pointer);

    // An object type without properties accepts any object, so it only adds noise to the other parts
    if (parts.length === 0 || !isOpenObject(structure)) {
      parts.push(structure);
    }
  }

  // Combine the parts and apply the OpenAPI 3.0 `nullable` keyword
  const type = intersection(parts);
  return isNullable(keywords, pointer) ? union([type, NULL]) : type;
}

/**
 * Return the documentation comment lines describing a schema.
 *
 * The lines contain the schema description, followed by `@format`, `@default`, and
 * `@deprecated` tags where they apply. Boolean schemas have no keywords to document,
 * so they produce no lines.
 *
 * @param schema The schema to describe.
 * @param context The settings shared by the conversion of every schema.
 * @param pointer Location of the schema.
 * @returns The documentation comment lines.
 * @throws Error If the schema is not an object or boolean.
 */
function schemaDocs(schema: unknown, context: ConversionContext, pointer: string): string[] {
  const keywords = applicableKeywords(schema, context, pointer);
  const tags: string[] = [];
  if (typeof keywords["format"] === "string") {
    tags.push(`@format ${keywords["format"]}`);
  }

  if (Object.hasOwn(keywords, "default")) {
    tags.push(`@default ${JSON.stringify(keywords["default"])}`);
  }

  if (keywords["deprecated"] === true) {
    tags.push("@deprecated");
  }

  return buildDocs([keywords["description"]], tags);
}

/**
 * Return the keywords of a schema that apply in the document's OpenAPI version.
 *
 * OpenAPI 3.0 treats a schema with `$ref` as a reference object and ignores its other
 * keywords, while later versions apply them alongside the reference. Boolean schemas
 * have no keywords.
 *
 * @param schema The schema to read.
 * @param context The settings shared by the conversion of every schema.
 * @param pointer Location of the schema.
 * @returns The applicable keywords and their values.
 * @throws Error If the schema is not an object or boolean.
 */
function applicableKeywords(schema: unknown, context: ConversionContext, pointer: string): Record<string, unknown> {
  if (typeof schema === "boolean") {
    return {};
  }

  const schemaObject = expectRecord(schema, pointer);
  const isReferenceObject = context.isOpenApi30 && Object.hasOwn(schemaObject, "$ref");
  return isReferenceObject ? {$ref: schemaObject["$ref"]} : schemaObject;
}

/**
 * Confirm a schema only uses keywords the converter understands.
 *
 * Unsupported keywords, including type keywords from another OpenAPI version, throw an
 * error instead of being ignored, so the generated types are never silently wrong.
 * Vendor extensions starting with `x-` are always allowed.
 *
 * @param schema The schema to check.
 * @param context The settings shared by the conversion of every schema.
 * @param pointer Location of the schema.
 * @throws Error If the schema uses an unsupported keyword.
 */
function validateKeywords(schema: Record<string, unknown>, context: ConversionContext, pointer: string): void {
  const typeKeywords = context.isOpenApi30 ? OPENAPI_30_TYPE_KEYWORDS : JSON_SCHEMA_TYPE_KEYWORDS;
  for (const keyword of Object.keys(schema)) {
    const isSupported = keyword.startsWith("x-") || typeKeywords.has(keyword) || ANNOTATION_KEYWORDS.has(keyword);
    if (!isSupported) {
      throw new Error(`Unsupported schema keyword ${JSON.stringify(keyword)} at ${joinPointer(pointer, keyword)}`);
    }
  }
}

/**
 * Convert a `$ref` value into a reference to the corresponding model type.
 *
 * @param ref The reference value.
 * @param context The settings shared by the conversion of every schema.
 * @param pointer Location of the reference value.
 * @returns A reference to the model type, by type name.
 * @throws Error If the reference does not point to a schema in `components.schemas`.
 */
function convertReference(ref: unknown, context: ConversionContext, pointer: string): TypeNode {
  const schemaName = componentNameFromRef(ref, "schemas");
  const typeName = schemaName === undefined ? undefined : context.typeNames.get(schemaName);
  if (typeName === undefined) {
    throw new Error(`Reference ${JSON.stringify(ref)} does not match any schema at ${pointer}`);
  }

  return reference(typeName);
}

/**
 * Convert the subschemas listed by a composition keyword.
 *
 * @param schema The schema containing the keyword.
 * @param keyword The composition keyword.
 * @param context The settings shared by the conversion of every schema.
 * @param pointer Location of the schema.
 * @returns The types of the subschemas, in order.
 * @throws Error If the keyword value is not a non-empty array.
 */
function convertMembers(
  schema: Record<string, unknown>,
  keyword: CompositionKeyword,
  context: ConversionContext,
  pointer: string,
): TypeNode[] {
  const membersPointer = `${pointer}/${keyword}`;
  const members = schema[keyword];
  if (!Array.isArray(members) || members.length === 0) {
    throw new Error(`Expected a non-empty array of schemas at ${membersPointer}`);
  }

  return members.map((member, index) => convertSchema(member, context, `${membersPointer}/${index}`));
}

/**
 * Convert the values of an `enum` keyword into a union of literal types.
 *
 * @param values The enumerated values.
 * @param pointer Location of the `enum` keyword.
 * @returns The union of the literal types.
 * @throws Error If the values are not a non-empty array of supported literals.
 */
function convertEnum(values: unknown, pointer: string): TypeNode {
  if (!Array.isArray(values) || values.length === 0) {
    throw new Error(`Expected a non-empty array of values at ${pointer}`);
  }

  return union(values.map((value, index) => convertLiteral(value, `${pointer}/${index}`)));
}

/**
 * Convert an enumerated or constant value into a literal type.
 *
 * @param value The value.
 * @param pointer Location of the value.
 * @returns The literal type, or `null` for null values.
 * @throws Error If the value is not a string, finite number, boolean, or null.
 */
function convertLiteral(value: unknown, pointer: string): TypeNode {
  if (value === null) {
    return NULL;
  }

  const isLiteral = typeof value === "string" || typeof value === "boolean";
  const isFiniteNumber = typeof value === "number" && Number.isFinite(value);
  if (isLiteral || isFiniteNumber) {
    return literal(value);
  }

  throw new Error(`Only string, number, boolean, and null values are supported at ${pointer}`);
}

/**
 * Convert the structural keywords of a schema, such as `type` and `properties`.
 *
 * Each type allowed by the schema is converted separately, and the results are
 * combined into a union.
 *
 * @param schema The schema to convert.
 * @param context The settings shared by the conversion of every schema.
 * @param pointer Location of the schema.
 * @returns The TypeScript type described by the structural keywords.
 * @throws Error If no type is allowed or a declared type is unsupported.
 */
function convertStructure(schema: Record<string, unknown>, context: ConversionContext, pointer: string): TypeNode {
  const types = readTypes(schema, context, pointer);
  if (types.length === 0) {
    throw new Error(`Expected at least one type at ${pointer}/type`);
  }

  return union(types.map((type) => convertType(type, schema, context, pointer)));
}

/**
 * Return the JSON types allowed by a schema.
 *
 * OpenAPI 3.1 and later allow a list of types, which is returned as is. When `type` is
 * missing, the types are inferred from the other structural keywords: `array` if the
 * schema defines `items`, and `object` if it defines any object keywords.
 *
 * @param schema The schema to inspect.
 * @param context The settings shared by the conversion of every schema.
 * @param pointer Location of the schema.
 * @returns The allowed type names, which are not checked to be valid.
 * @throws Error If an OpenAPI 3.0 schema declares a list of types or the `null` type.
 */
function readTypes(schema: Record<string, unknown>, context: ConversionContext, pointer: string): readonly unknown[] {
  const declared = schema["type"];

  // OpenAPI 3.0 allows a single type, and expresses `null` with the `nullable` keyword instead
  if (context.isOpenApi30 && (Array.isArray(declared) || declared === "null")) {
    throw new Error(`Expected a single type other than "null" in OpenAPI 3.0 at ${pointer}/type`);
  }

  if (Array.isArray(declared)) {
    return declared;
  }

  if (declared !== undefined) {
    return [declared];
  }

  const inferred: string[] = [];
  if (Object.hasOwn(schema, "items")) {
    inferred.push("array");
  }

  if (OBJECT_KEYWORDS.some((keyword) => Object.hasOwn(schema, keyword))) {
    inferred.push("object");
  }

  return inferred;
}

/**
 * Convert a single JSON type name into a TypeScript type.
 *
 * @param type The JSON type name, such as `string` or `object`.
 * @param schema The schema declaring the type.
 * @param context The settings shared by the conversion of every schema.
 * @param pointer Location of the schema.
 * @returns The TypeScript type for the JSON type.
 * @throws Error If the type name is not a JSON type.
 */
function convertType(type: unknown, schema: Record<string, unknown>, context: ConversionContext, pointer: string): TypeNode {
  switch (type) {
    case "string":
      return STRING;
    case "integer":
    case "number":
      return NUMBER;
    case "boolean":
      return BOOLEAN;
    case "null":
      return NULL;
    case "array":
      return arrayOf(convertItems(schema, context, pointer));
    case "object":
      return convertObject(schema, context, pointer);
    default:
      throw new Error(`Unsupported schema type ${JSON.stringify(type)} at ${pointer}/type`);
  }
}

/**
 * Convert the `items` keyword of an array schema into the array element type.
 *
 * @param schema The array schema.
 * @param context The settings shared by the conversion of every schema.
 * @param pointer Location of the schema.
 * @returns The element type, or `unknown` if `items` is missing.
 * @throws Error If `items` is a list of schemas, which describes a tuple.
 */
function convertItems(schema: Record<string, unknown>, context: ConversionContext, pointer: string): TypeNode {
  if (!Object.hasOwn(schema, "items")) {
    return UNKNOWN;
  }

  const items = schema["items"];
  if (Array.isArray(items)) {
    throw new Error(`Tuple schemas are not supported at ${pointer}/items`);
  }

  return convertSchema(items, context, `${pointer}/items`);
}

/**
 * Convert an object schema into an object type.
 *
 * Properties are optional unless they are listed in `required`. The same types describe
 * requests and responses, so properties marked `readOnly` or `writeOnly` are always
 * optional, because each is only sent in one direction. Default values do not affect
 * whether a property is optional.
 *
 * @param schema The object schema.
 * @param context The settings shared by the conversion of every schema.
 * @param pointer Location of the schema.
 * @returns The object type.
 * @throws Error If `properties` or `required` is malformed or a property schema cannot be converted.
 */
function convertObject(schema: Record<string, unknown>, context: ConversionContext, pointer: string): TypeNode {
  const required = readRequired(schema, pointer);
  const propertiesPointer = `${pointer}/properties`;
  const definitions = optionalRecord(schema, "properties", pointer);

  const properties = Object.entries(definitions).map(([name, definition]) => {
    const propertyPointer = joinPointer(propertiesPointer, name);
    const keywords = applicableKeywords(definition, context, propertyPointer);
    const isOneWay = keywords["readOnly"] === true || keywords["writeOnly"] === true;
    return property(
      name,
      convertSchema(definition, context, propertyPointer),
      !required.has(name) || isOneWay,
      schemaDocs(definition, context, propertyPointer),
    );
  });

  return objectOf(properties, convertIndexType(schema, properties.length > 0, context, pointer));
}

/**
 * Return the property names listed by the `required` keyword of an object schema.
 *
 * @param schema The object schema.
 * @param pointer Location of the schema.
 * @returns The required property names.
 * @throws Error If `required` is not an array of strings.
 */
function readRequired(schema: Record<string, unknown>, pointer: string): Set<string> {
  if (!Object.hasOwn(schema, "required")) {
    return new Set();
  }

  const required = schema["required"];
  if (!Array.isArray(required) || !required.every((name) => typeof name === "string")) {
    throw new Error(`Expected an array of property names at ${pointer}/required`);
  }

  return new Set<string>(required);
}

/**
 * Convert the `additionalProperties` keyword into the index signature of an object type.
 *
 * Objects without declared properties accept any keys unless `additionalProperties`
 * is `false`. Objects with declared properties only get an index signature when
 * `additionalProperties` allows extra keys explicitly.
 *
 * @param schema The object schema.
 * @param hasProperties Whether the schema declares any properties.
 * @param context The settings shared by the conversion of every schema.
 * @param pointer Location of the schema.
 * @returns The index signature value type, or `null` if the object has no index signature.
 * @throws Error If the `additionalProperties` schema cannot be converted.
 */
function convertIndexType(
  schema: Record<string, unknown>,
  hasProperties: boolean,
  context: ConversionContext,
  pointer: string,
): TypeNode | null {
  if (!Object.hasOwn(schema, "additionalProperties")) {
    return hasProperties ? null : UNKNOWN;
  }

  const additionalProperties = schema["additionalProperties"];
  if (additionalProperties === false) {
    return hasProperties ? null : NEVER;
  }

  // Unlike other subschemas, `additionalProperties` may be `true` in every OpenAPI version
  const valueType = additionalProperties === true
    ? UNKNOWN
    : convertSchema(additionalProperties, context, `${pointer}/additionalProperties`);

  // An index signature must accept the types of all declared properties, so a
  // specific value type can only be used when no properties are declared
  return hasProperties ? UNKNOWN : valueType;
}

/**
 * Return whether a schema allows `null` through the OpenAPI 3.0 `nullable` keyword.
 *
 * @param schema The schema to check.
 * @param pointer Location of the schema.
 * @returns The value of `nullable`, or `false` if it is missing.
 * @throws Error If `nullable` is not a boolean.
 */
function isNullable(schema: Record<string, unknown>, pointer: string): boolean {
  if (!Object.hasOwn(schema, "nullable")) {
    return false;
  }

  const nullable = schema["nullable"];
  if (typeof nullable !== "boolean") {
    throw new Error(`Expected a boolean at ${pointer}/nullable`);
  }

  return nullable;
}

/**
 * Return whether a type accepts any object, as converted from an object schema without properties.
 *
 * @param node The type to check.
 * @returns Whether the type is an object type without properties and with an `unknown` index signature.
 */
function isOpenObject(node: TypeNode): boolean {
  return node.kind === "object" && node.properties.length === 0 && node.indexType === UNKNOWN;
}

/**
 * Confirm no model type refers back to itself except through an object or array type.
 *
 * TypeScript rejects type aliases that resolve to themselves, such as `type A = A` or
 * `type A = B | null` with `type B = A`. References inside object properties, index
 * signatures, and array elements are deferred by TypeScript and can safely form cycles.
 *
 * @param models The model declarations.
 * @param typeNames Model type names keyed by schema name, used to report the cycle by schema name.
 * @throws Error If the references between model types form a cycle TypeScript rejects.
 */
function checkReferenceCycles(models: readonly TypeDeclarationNode[], typeNames: ReadonlyMap<string, string>): void {
  const schemaNames = new Map([...typeNames].map(([schemaName, typeName]) => [typeName, schemaName]));
  const references = new Map(models.map((model) => [model.name, directReferences(model.type)]));
  const finished = new Set<string>();

  for (const model of models) {
    const cycle = findCycle(model.name, references, [], finished);
    if (cycle === undefined) {
      continue;
    }

    const cycleSchemaNames = cycle.map((typeName) => schemaNames.get(typeName) ?? typeName);
    const description = cycleSchemaNames.map((schemaName) => JSON.stringify(schemaName)).join(" -> ");
    const pointer = joinPointer("#/components/schemas", cycleSchemaNames[0] ?? model.name);
    throw new Error(`Schema references ${description} form a cycle without an object or array type at ${pointer}`);
  }
}

/**
 * Follow the direct references of a model type, depth first, looking for a cycle.
 *
 * @param name The type name of the model type to visit.
 * @param references The direct references of each model type, keyed by type name.
 * @param chain The type names visited on the way to this model type.
 * @param finished Type names whose references are already known to be free of cycles.
 * @returns The type names forming a cycle, starting and ending with the same name, or `undefined` if there is none.
 */
function findCycle(
  name: string,
  references: ReadonlyMap<string, readonly string[]>,
  chain: readonly string[],
  finished: Set<string>,
): readonly string[] | undefined {
  const cycleStart = chain.indexOf(name);
  if (cycleStart !== -1) {
    return [...chain.slice(cycleStart), name];
  }

  if (finished.has(name)) {
    return undefined;
  }

  for (const target of references.get(name) ?? []) {
    const cycle = findCycle(target, references, [...chain, name], finished);
    if (cycle !== undefined) {
      return cycle;
    }
  }

  finished.add(name);
  return undefined;
}

/**
 * Return the names referenced by a type without passing through an object or array type.
 *
 * @param node The type to inspect.
 * @returns The referenced names, in order.
 */
function directReferences(node: TypeNode): string[] {
  switch (node.kind) {
    case "reference":
      return [node.name];
    case "union":
    case "intersection":
      return node.members.flatMap((member) => directReferences(member));
    default:
      return [];
  }
}

/**
 * Build a helper type that extracts one part of an operation from the endpoint map.
 *
 * @param name The name of the helper type.
 * @param key The operation property the helper extracts.
 * @param description A one sentence description of the extracted part.
 * @returns The helper declaration.
 */
function operationPartHelper(name: GeneratedTypeName, key: string, description: string): SourceDeclarationNode {
  const source = [
    `export type ${name}<P extends EndpointPath, M extends HttpMethod> =`,
    `  M extends keyof ${ENDPOINTS_NAME}[P] ? (${ENDPOINTS_NAME}[P][M] extends { ${key}: infer T } ? T : never) : never;`,
  ].join("\n");

  return helperDeclaration(name, source, [description.replace(/\.$/, ", or `never` if the operation does not define it.")]);
}

/**
 * Create a helper type declaration from fixed TypeScript source.
 *
 * The name must be listed in `GENERATED_TYPE_NAMES`, so `assignNames` keeps model types
 * from using it.
 *
 * @param name The name of the helper type.
 * @param source The TypeScript source of the declaration, including the `export` keyword.
 * @param docs Lines of the documentation comment written above the declaration.
 * @returns The helper declaration.
 */
function helperDeclaration(name: GeneratedTypeName, source: string, docs: readonly string[]): SourceDeclarationNode {
  return sourceDeclaration(name, source, docs);
}
