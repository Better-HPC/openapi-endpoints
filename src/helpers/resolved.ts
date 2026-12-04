/**
 * Resolved representations of an OpenAPI document, passed from resolution to derivation.
 *
 * `resolveDocument` reduces a parsed document to the paths, operations, parameters, and
 * bodies that are converted to types, with component references followed and each schema
 * paired with its location. `deriveDeclarations` then converts these into type nodes.
 */

import type { OpenApiInfo } from "../openapi/parse.ts";

/** HTTP methods that can define an operation on a path, in the order used by the OpenAPI specification. */
export const HTTP_METHODS = ["get", "put", "post", "delete", "options", "head", "patch", "trace", "query"] as const;

/** An HTTP method that can define an operation on a path. */
export type HttpMethod = (typeof HTTP_METHODS)[number];

/** A schema and its location in the OpenAPI document. */
export interface SchemaSite {
  /** The schema, which has not been checked or converted. */
  readonly schema: unknown;

  /** Location of the schema, used for error messages. */
  readonly pointer: string;
}

/** The parts of an OpenAPI document that are converted to types, with component references followed. */
export interface ResolvedApi {
  /** Metadata about the API, shown in the header comment of the generated module. */
  readonly info: OpenApiInfo;

  /** Whether schemas follow the OpenAPI 3.0 rules rather than the JSON Schema rules of later versions. */
  readonly isOpenApi30: boolean;

  /** The schemas in `components.schemas`, keyed by schema name and sorted by name. */
  readonly schemas: ReadonlyMap<string, SchemaSite>;

  /** The paths in the document, sorted by path template. */
  readonly paths: readonly ResolvedPath[];
}

/** A path and the operations defined on it. */
export interface ResolvedPath {
  /** The path template, such as `/users/{id}`. */
  readonly path: string;

  /** Lines of documentation from the path item's summary and description. */
  readonly docs: readonly string[];

  /** The operations on the path, in the order of `HTTP_METHODS`. */
  readonly operations: readonly ResolvedOperation[];
}

/** An operation with its parameters, request body, and responses. */
export interface ResolvedOperation {
  /** The HTTP method that defines the operation. */
  readonly method: HttpMethod;

  /** Lines of documentation from the operation's summary, description, and deprecation. */
  readonly docs: readonly string[];

  /** Path and query parameters, including those defined on the path item. */
  readonly parameters: readonly ResolvedParameter[];

  /** The request body, or `undefined` if the operation does not accept one. */
  readonly requestBody: ResolvedBody | undefined;

  /** The responses, sorted by status. */
  readonly responses: readonly ResolvedResponse[];
}

/** A path or query parameter. */
export interface ResolvedParameter {
  /** The parameter name. */
  readonly name: string;

  /** The parameter location. */
  readonly location: "path" | "query";

  /** Whether the parameter must be sent, which is always the case for path parameters. */
  readonly required: boolean;

  /** Lines of documentation from the parameter's description and deprecation. */
  readonly docs: readonly string[];

  /** The schema of the parameter value, which is the empty schema if the parameter defines none. */
  readonly schema: SchemaSite;
}

/** A request body. */
export interface ResolvedBody {
  /** Whether the body must be sent. */
  readonly required: boolean;

  /** The media types the body can be sent as. */
  readonly content: ResolvedContent;
}

/** A response to an operation. */
export interface ResolvedResponse {
  /** The status key, such as `200`, `4XX`, or `default`. */
  readonly status: string;

  /** Lines of documentation from the response's description. */
  readonly docs: readonly string[];

  /** The media types the response can be sent as. */
  readonly content: ResolvedContent;
}

/**
 * The media types of a request body or response.
 *
 * Only JSON media types are described by schemas. A JSON media type without a schema
 * uses the empty schema, which accepts any value.
 */
export type ResolvedContent =
  | { readonly kind: "none" }
  | { readonly kind: "other" }
  | { readonly kind: "json"; readonly schemas: readonly SchemaSite[] };
