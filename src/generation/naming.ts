/** Name generation for the model types declared for OpenAPI schemas. */

import type { OpenApiDocument } from "../openapi/parse.ts";
import { ENDPOINT_TYPE_NAMES } from "./endpoints.ts";

/** Maps OpenAPI schema names to TypeScript names. */
export type ModelNameMap = ReadonlyMap<string, string>;

/** Regex matching for runs of characters that separate words in a schema name. */
const WORD_SEPARATORS = /[^A-Za-z0-9]+/;

/** Reserved names that cannot be used for TypeScript types and interfaces. */
const RESERVED_TYPE_NAMES: ReadonlySet<string> = new Set([
  // Reserved words
  "await", "break", "case", "catch", "class", "const", "continue", "debugger", "default",
  "delete", "do", "else", "enum", "export", "extends", "false", "finally", "for", "function",
  "if", "implements", "import", "in", "instanceof", "interface", "let", "new", "null", "package",
  "private", "protected", "public", "return", "static", "super", "switch", "this", "throw",
  "true", "try", "typeof", "var", "void", "while", "with", "yield",

  // Predefined types
  "any", "bigint", "boolean", "never", "number", "object", "string", "symbol", "undefined", "unknown",
]);

/**
 * Derive a valid TypeScript type name for every schema in an OpenAPI specification.
 *
 * Schemas are read from the `components.schemas` field of the specification. An
 * error is thrown if two schemas produce the same type name, or if a type name
 * conflicts with a TypeScript keyword, a built-in type, or one of the types declared
 * by `generation/endpoints.ts`.
 *
 * @param openApiSpec The parsed OpenAPI specification.
 * @returns A mapping from schema name to type name.
 * @throws Error If a schema name cannot be converted or conflicts with another name.
 */
export function deriveModelNames(openApiSpec: OpenApiDocument): ModelNameMap {
  const typeNames = new Map<string, string>();
  const schemaNamesByTypeName = new Map<string, string>();

  for (const schemaName of Object.keys(openApiSpec.components?.schemas ?? {}).sort()) {
    // Create type name
    const pointer = `#/components/schemas/${schemaName}`;
    const typeName = toIdentifier(schemaName, pointer);

    // Ensure type name does not conflict with reserved names
    if (RESERVED_TYPE_NAMES.has(typeName) || ENDPOINT_TYPE_NAMES.has(typeName)) {
      throw new Error(`Schema name ${JSON.stringify(schemaName)} conflicts with a reserved type name at ${pointer}`);
    }

    // Ensure type name is not a duplicate
    const existingSchemaName = schemaNamesByTypeName.get(typeName);
    if (existingSchemaName !== undefined) {
      throw new Error(
        `Schemas ${JSON.stringify(existingSchemaName)} and ${JSON.stringify(schemaName)} both use the type name ${JSON.stringify(typeName)} at ${pointer}`,
      );
    }

    // Store generated name
    schemaNamesByTypeName.set(typeName, schemaName);
    typeNames.set(schemaName, typeName);
  }

  return typeNames;
}

/**
 * Convert an OpenAPI schema name into a valid TypeScript identifier.
 *
 * Names are split into words on any character other than an ASCII letter or digit,
 * including `_` and `$`, and the words are joined in PascalCase. The rest of each word
 * keeps its original casing, so acronyms such as `HTTPError` are preserved. The result
 * is prefixed with an underscore if it starts with a digit.
 *
 * @param name The OpenAPI schema name.
 * @param pointer Location of the schema in the document.
 * @returns The TypeScript identifier.
 * @throws Error If the name contains no characters usable in an identifier.
 */
function toIdentifier(name: string, pointer: string): string {
  const identifier = name
    .split(WORD_SEPARATORS)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join("");

  // Confirm the name contained at least one usable character
  if (identifier === "") {
    throw new Error(`Schema name ${JSON.stringify(name)} cannot be converted to a type name at ${pointer}`);
  }

  // Prefix leading digits with an underscore
  return /^\d/.test(identifier) ? `_${identifier}` : identifier;
}
