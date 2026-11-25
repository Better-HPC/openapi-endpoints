/** Parsing and validation for OpenAPI documents. */

import { type Document, isAlias, isScalar, parseDocument } from "yaml";

/** Minor versions of the OpenAPI specification supported by this package. */
const SUPPORTED_VERSIONS: ReadonlySet<string> = new Set(["3.0", "3.1", "3.2"]);

/** Regex matching an OpenAPI version and capturing its major and minor parts. */
const VERSION_PATTERN = /^(\d+\.\d+)(?:\.\d+)?$/;

/** Properties of the OpenAPI `components` field used by this package. */
const COMPONENT_SECTIONS = ["mediaTypes", "parameters", "requestBodies", "responses", "schemas"] as const;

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
 * @param text The text of an OpenAPI specification.
 * @returns The parsed and validated content.
 * @throws Error If the input cannot be parsed or is not a supported OpenAPI document.
 */
export function parseOpenApiText(text: string): OpenApiDocument {
  let value: unknown;
  try {
    const yamlDocument = parseDocument(text);
    const [syntaxError] = yamlDocument.errors;
    if (syntaxError !== undefined) {
      throw syntaxError;
    }

    preserveVersionText(yamlDocument, text);
    value = yamlDocument.toJS();
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`The document is not valid YAML or JSON: ${reason} at #`);
  }

  return validateDocument(value);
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

/**
 * Confirm a parsed file is a valid OpenAPI specification with a supported version.
 *
 * The following properties are checked:
 *
 * - The value is an object.
 * - The `openapi` property is a string whose major and minor version is supported.
 * - The `info` property is an object with a string `title` and a string `version`.
 * - The `paths` and `components` properties are objects, if present.
 * - The `components` sections read by the generator are objects, if present.
 *
 * @param value The value parsed from the document text.
 * @returns The input value, typed as an OpenAPI document.
 * @throws Error If the value is not a valid OpenAPI specification.
 */
function validateDocument(value: unknown): OpenApiDocument {
  const document = expectRecord(value, "#");

  // Confirm the specification version is supported
  const version = document["openapi"];
  const minorVersion = typeof version === "string" ? VERSION_PATTERN.exec(version)?.[1] : undefined;
  if (minorVersion === undefined || !SUPPORTED_VERSIONS.has(minorVersion)) {
    throw new Error("The provided OpenAPI version is not supported at #/openapi");
  }

  // Confirm the API metadata shown in the generated header
  const info = expectRecord(document["info"], "#/info");
  if (typeof info["title"] !== "string") {
    throw new Error("Expected a string at #/info/title");
  }

  // Numeric versions are converted to their source text by `preserveVersionText`
  if (typeof info["version"] !== "string") {
    throw new Error("Expected a string at #/info/version");
  }

  // Confirm the sections iterated over by the conversion steps are objects
  optionalRecord(document, "paths", "#");
  const components = optionalRecord(document, "components", "#");
  for (const section of COMPONENT_SECTIONS) {
    optionalRecord(components, section, "#/components");
  }

  return value as OpenApiDocument;
}

/**
 * Return a value cast as a key/value object.
 *
 * Returns the value unchanged if it is an object other than an array or `null`.
 * Otherwise, throws an error that includes the location of the value in its
 * parent OpenAPI document.
 *
 * @param value The value to check.
 * @param pointer Location of the value in the document.
 * @returns The value, typed as a key/value object.
 * @throws Error If the value is an array, `null`, or not an object.
 */
export function expectRecord(value: unknown, pointer: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`Expected an object at ${pointer}`);
  }

  return value as Record<string, unknown>;
}

/**
 * Return an optional property cast as a key/value object.
 *
 * Returns an empty object if the property is missing, so callers can iterate
 * over the result without checking for its absence. If the property is
 * present, it is checked the same way as in `expectRecord`.
 *
 * @param parent The object containing the property.
 * @param key The property name.
 * @param pointer Location of the parent object in the document.
 * @returns The property value, or an empty object if the property is missing.
 * @throws Error If the property is present but is not a key/value object.
 */
export function optionalRecord(parent: Record<string, unknown>, key: string, pointer: string): Record<string, unknown> {
  return Object.hasOwn(parent, key) ? expectRecord(parent[key], `${pointer}/${key}`) : {};
}
