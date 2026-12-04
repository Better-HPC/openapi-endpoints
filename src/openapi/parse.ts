/** Parsing of OpenAPI documents from YAML or JSON text. */

import { type Document, isAlias, isScalar, parseDocument } from "yaml";

/** Properties of the OpenAPI `components` field used by this package. */
export const COMPONENT_SECTIONS = ["mediaTypes", "parameters", "requestBodies", "responses", "schemas"] as const;

/** A property of the OpenAPI `components` field used by this package. */
export type ComponentSection = (typeof COMPONENT_SECTIONS)[number];

/** Metadata about the API described by an OpenAPI document. */
export interface OpenApiInfo {
  /** The title of the API. */
  readonly title: string;

  /** The version of the API, exactly as written in the document. */
  readonly version: string;
}

/** Reusable objects that other parts of an OpenAPI document can reference. */
export interface OpenApiComponents {
  /** Reusable media type objects, keyed by name (OpenAPI 3.2 and later). */
  readonly mediaTypes?: Record<string, unknown>;

  /** Reusable parameter objects, keyed by name. */
  readonly parameters?: Record<string, unknown>;

  /** Reusable request body objects, keyed by name. */
  readonly requestBodies?: Record<string, unknown>;

  /** Reusable response objects, keyed by name. */
  readonly responses?: Record<string, unknown>;

  /** Reusable schema objects, keyed by name. */
  readonly schemas?: Record<string, unknown>;
}

/** A parsed OpenAPI document, limited to the fields used by this package. */
export interface OpenApiDocument {
  /** The version of the OpenAPI specification used by the document. */
  readonly openapi: string;

  /** Metadata about the API, such as its title and version. */
  readonly info: OpenApiInfo;

  /** Operations available on each path, keyed by path template. */
  readonly paths?: Record<string, unknown>;

  /** Reusable objects that other parts of the document can reference. */
  readonly components?: OpenApiComponents;
}

/**
 * Parse the YAML or JSON text from an OpenAPI specification.
 *
 * The result is only checked for valid YAML or JSON syntax. Pass it to
 * `validateOpenApiDocument` to confirm it is a supported OpenAPI document.
 *
 * @param text The text of an OpenAPI specification.
 * @returns The parsed value, which has not been validated.
 * @throws Error If the input cannot be parsed.
 */
export function parseOpenApiText(text: string): unknown {
  const yamlDocument = parseDocument(text);
  const [syntaxError] = yamlDocument.errors;
  if (syntaxError !== undefined) {
    throw new Error(`The document is not valid YAML or JSON: ${syntaxError.message} at #`);
  }

  preserveVersionText(yamlDocument, text);
  return yamlDocument.toJS();
}

/**
 * Replace a numeric API version with the text it is written as.
 *
 * The specification requires `info.version` to be a string, but unquoted YAML values and
 * JSON numbers such as `1.0` or `1.10` parse as numbers and lose their formatting. Reading
 * the original text back keeps the version in the generated header exactly as written.
 *
 * @param yamlDocument The parsed YAML document, which is modified in place.
 * @param text The text the YAML document was parsed from.
 */
function preserveVersionText(yamlDocument: Document, text: string): void {
  const versionNode = yamlDocument.getIn(["info", "version"], true);
  const node = isAlias(versionNode) ? versionNode.resolve(yamlDocument) : versionNode;
  if (isScalar(node) && typeof node.value === "number" && node.range) {
    node.value = text.slice(node.range[0], node.range[1]);
  }
}
