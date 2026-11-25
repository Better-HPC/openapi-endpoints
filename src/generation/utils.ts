/** Intermediate OpenAPI representations passed between the code generation steps. */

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

/** A TypeScript keyword type used in generated code. */
export type KeywordName = "boolean" | "never" | "null" | "number" | "string" | "undefined" | "unknown" | "void";

/** A value that can be written as a TypeScript literal type. */
export type LiteralValue = string | number | boolean;

/** A property of an object type. */
export interface PropertyNode {
  /** The property name, exactly as it appears in the OpenAPI document. */
  readonly name: string;

  /** The type of the property value. */
  readonly type: TypeNode;

  /** Whether the property may be omitted. */
  readonly optional: boolean;

  /** Lines of the documentation comment written above the property. */
  readonly docs: readonly string[];
}

/** A named type exported by the generated module, described by a type node. */
export interface TypeDeclarationNode {
  /** Discriminator separating declarations built from type nodes and from fixed source. */
  readonly kind: "type";

  /** The name of the declared type. */
  readonly name: string;

  /** The declared type. */
  readonly type: TypeNode;

  /** Lines of the documentation comment written above the declaration. */
  readonly docs: readonly string[];
}

/** A named type exported by the generated module, written as fixed TypeScript source. */
export interface SourceDeclarationNode {
  /** Discriminator separating declarations built from type nodes and from fixed source. */
  readonly kind: "source";

  /** The name of the declared type. */
  readonly name: string;

  /** The TypeScript source of the declaration, including the `export` keyword. */
  readonly source: string;

  /** Lines of the documentation comment written above the declaration. */
  readonly docs: readonly string[];
}

/** A named type exported by the generated module. */
export type DeclarationNode = TypeDeclarationNode | SourceDeclarationNode;

/**
 * A generated module, made of model types followed by the endpoint map and its helper types.
 *
 * Until `assignNames` runs, each model declaration is named after its schema, and
 * references to it use the schema name too.
 */
export interface ModuleNode {
  /** Metadata about the API, shown in the header comment. */
  readonly info: OpenApiInfo;

  /** The model types, one per schema in `components.schemas`. */
  readonly models: readonly TypeDeclarationNode[];

  /** The endpoint map and its helper types, whose names are fixed. */
  readonly endpoints: readonly DeclarationNode[];
}

/**
 * A TypeScript type expression.
 *
 * Nodes are built by `deriveDeclarations` and printed by `renderModule`. They are never
 * modified after they are created, so the same node can be shared.
 */
export type TypeNode =
  | { readonly kind: "keyword"; readonly name: KeywordName }
  | { readonly kind: "literal"; readonly value: LiteralValue }
  | { readonly kind: "reference"; readonly name: string }
  | { readonly kind: "array"; readonly element: TypeNode }
  | { readonly kind: "union"; readonly members: readonly TypeNode[] }
  | { readonly kind: "intersection"; readonly members: readonly TypeNode[] }
  | { readonly kind: "object"; readonly properties: readonly PropertyNode[]; readonly indexType: TypeNode | null };

/** The `boolean` type. */
export const BOOLEAN = keyword("boolean");

/** The `never` type, which has no values. */
export const NEVER = keyword("never");

/** The `null` type. */
export const NULL = keyword("null");

/** The `number` type. */
export const NUMBER = keyword("number");

/** The `string` type. */
export const STRING = keyword("string");

/** The `undefined` type, used for optional request bodies. */
export const UNDEFINED = keyword("undefined");

/** The `unknown` type, which accepts any value. */
export const UNKNOWN = keyword("unknown");

/** The `void` type, used for responses without a body. */
export const VOID = keyword("void");

/**
 * Create a literal type.
 *
 * @param value The literal value.
 * @returns The literal type node.
 */
export function literal(value: LiteralValue): TypeNode {
  return {kind: "literal", value};
}

/**
 * Create a reference to a named type.
 *
 * @param name The type name, or the schema name of a model type whose name is not assigned yet.
 * @returns The reference type node.
 */
export function reference(name: string): TypeNode {
  return {kind: "reference", name};
}

/**
 * Create an array type.
 *
 * @param element The type of the array elements.
 * @returns The array type node.
 */
export function arrayOf(element: TypeNode): TypeNode {
  return {kind: "array", element};
}

/**
 * Create an object type.
 *
 * @param properties The properties of the object.
 * @param indexType The type of values for undeclared keys, or `null` if undeclared keys are not allowed.
 * @returns The object type node.
 */
export function objectOf(properties: readonly PropertyNode[], indexType: TypeNode | null = null): TypeNode {
  return {kind: "object", properties, indexType};
}

/**
 * Create a property of an object type.
 *
 * @param name The property name.
 * @param type The type of the property value.
 * @param optional Whether the property may be omitted.
 * @param docs Lines of the documentation comment written above the property.
 * @returns The property node.
 */
export function property(name: string, type: TypeNode, optional = false, docs: readonly string[] = []): PropertyNode {
  return {name, type, optional, docs};
}

/**
 * Create a declaration of a named type.
 *
 * @param name The name of the declared type.
 * @param type The declared type.
 * @param docs Lines of the documentation comment written above the declaration.
 * @returns The declaration node.
 */
export function declaration(name: string, type: TypeNode, docs: readonly string[] = []): TypeDeclarationNode {
  return {kind: "type", name, type, docs};
}

/**
 * Create a declaration of a named type from fixed TypeScript source.
 *
 * @param name The name of the declared type.
 * @param source The TypeScript source of the declaration, including the `export` keyword.
 * @param docs Lines of the documentation comment written above the declaration.
 * @returns The declaration node.
 */
export function sourceDeclaration(name: string, source: string, docs: readonly string[] = []): SourceDeclarationNode {
  return {kind: "source", name, source, docs};
}

/**
 * Create a union of types, simplified where possible.
 *
 * Nested unions are flattened, duplicate members are removed, and `never` members
 * are dropped. A union containing `unknown` is `unknown`, an empty union is `never`,
 * and a union with a single member is that member.
 *
 * @param members The types to combine.
 * @returns The simplified union type node.
 */
export function union(members: readonly TypeNode[]): TypeNode {
  const flattened = members.flatMap((member) => member.kind === "union" ? member.members : [member]);
  if (flattened.some((member) => isKeyword(member, "unknown"))) {
    return UNKNOWN;
  }

  const unique = deduplicate(flattened.filter((member) => !isKeyword(member, "never")));
  const [first, ...rest] = unique;
  if (first === undefined) {
    return NEVER;
  }

  if (rest.length === 0) {
    return first;
  }

  return {kind: "union", members: unique};
}

/**
 * Create an intersection of types, simplified where possible.
 *
 * Nested intersections are flattened, duplicate members are removed, and `unknown`
 * members are dropped. An intersection containing `never` is `never`, an empty
 * intersection is `unknown`, and an intersection with a single member is that member.
 *
 * @param members The types to combine.
 * @returns The simplified intersection type node.
 */
export function intersection(members: readonly TypeNode[]): TypeNode {
  const flattened = members.flatMap((member) => member.kind === "intersection" ? member.members : [member]);
  if (flattened.some((member) => isKeyword(member, "never"))) {
    return NEVER;
  }

  const unique = deduplicate(flattened.filter((member) => !isKeyword(member, "unknown")));
  const [first, ...rest] = unique;
  if (first === undefined) {
    return UNKNOWN;
  }

  if (rest.length === 0) {
    return first;
  }

  return {kind: "intersection", members: unique};
}

/**
 * Combine descriptive text and tags into the lines of a documentation comment.
 *
 * Text values that are not strings, are blank, or repeat an earlier value are skipped.
 * Each remaining text and the block of tags are separated by a blank line.
 *
 * @param texts Candidate descriptions, such as a summary followed by a longer description.
 * @param tags Documentation tags, such as `@deprecated`.
 * @returns The lines of the documentation comment.
 */
export function buildDocs(texts: readonly unknown[], tags: readonly string[] = []): string[] {
  const blocks: string[][] = [];
  const seen = new Set<string>();
  for (const text of texts) {
    if (typeof text !== "string") {
      continue;
    }

    const trimmed = text.trim();
    if (trimmed === "" || seen.has(trimmed)) {
      continue;
    }

    seen.add(trimmed);
    blocks.push(trimmed.split(/\r?\n/));
  }

  if (tags.length > 0) {
    blocks.push([...tags]);
  }

  return blocks.flatMap((block, index) => index === 0 ? block : ["", ...block]);
}

/**
 * Append a reference token to a JSON pointer.
 *
 * The token is escaped as described by RFC 6901, so `~` is written as `~0` and `/` as `~1`.
 *
 * @param pointer The JSON pointer to extend.
 * @param token The reference token to append, such as a property name or path template.
 * @returns The extended JSON pointer.
 */
export function joinPointer(pointer: string, token: string): string {
  return `${pointer}/${token.replaceAll("~", "~0").replaceAll("/", "~1")}`;
}

/**
 * Return the name of the component targeted by a local `$ref` value.
 *
 * The reference is decoded as a URI fragment containing a JSON pointer, as described by
 * RFC 6901, so component names may be written with `~0`, `~1`, and percent-encoding.
 *
 * @param ref The `$ref` value.
 * @param section The property of `components` the reference must point into, such as `schemas`.
 * @returns The component name, or `undefined` if the value does not reference a component in the section.
 */
export function componentNameFromRef(ref: unknown, section: string): string | undefined {
  if (typeof ref !== "string" || !ref.startsWith("#/")) {
    return undefined;
  }

  let fragment: string;
  try {
    fragment = decodeURIComponent(ref.slice(1));
  } catch {
    return undefined;
  }

  const tokens = fragment.split("/").map((token) => token.replaceAll("~1", "/").replaceAll("~0", "~"));
  const [, root, refSection, name, ...rest] = tokens;
  return root === "components" && refSection === section && rest.length === 0 ? name : undefined;
}

/**
 * Create a keyword type.
 *
 * @param name The keyword.
 * @returns The keyword type node.
 */
function keyword(name: KeywordName): TypeNode {
  return {kind: "keyword", name};
}

/**
 * Return whether a node is a specific keyword type.
 *
 * @param node The node to check.
 * @param name The keyword to compare against.
 * @returns Whether the node is the given keyword type.
 */
function isKeyword(node: TypeNode, name: KeywordName): boolean {
  return node.kind === "keyword" && node.name === name;
}

/**
 * Remove structurally identical nodes, keeping the first occurrence of each.
 *
 * Documentation comments do not change a type, so nodes that differ only in the docs
 * of their properties are treated as identical, and the first node's docs are kept.
 *
 * @param nodes The nodes to deduplicate.
 * @returns The unique nodes in their original order.
 */
function deduplicate(nodes: readonly TypeNode[]): TypeNode[] {
  const seen = new Set<string>();
  return nodes.filter((node) => {
    const key = JSON.stringify(node, ignoreDocs);
    if (seen.has(key)) {
      return false;
    }

    seen.add(key);
    return true;
  });
}

/**
 * Omit documentation from the JSON used to compare type nodes.
 *
 * @param key The property name being serialized.
 * @param value The property value being serialized.
 * @returns The value, or `undefined` to omit `docs` properties.
 */
function ignoreDocs(key: string, value: unknown): unknown {
  return key === "docs" ? undefined : value;
}
