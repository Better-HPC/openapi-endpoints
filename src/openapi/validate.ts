/** Validation of parsed OpenAPI documents. */

import { expectRecord, optionalRecord } from "../helpers/pointers.ts";
import { COMPONENT_SECTIONS, type OpenApiDocument } from "./parse.ts";

/** Minor versions of the OpenAPI specification supported by this package. */
const SUPPORTED_VERSIONS: ReadonlySet<string> = new Set(["3.0", "3.1", "3.2"]);

/** Regex matching an OpenAPI version and capturing its major and minor parts. */
const VERSION_PATTERN = /^(\d+\.\d+)(?:\.\d+)?$/;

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
export function validateOpenApiDocument(value: unknown): OpenApiDocument {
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

  // Numeric versions are converted to their source text by `parseOpenApiText`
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
