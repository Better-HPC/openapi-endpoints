/** Assignment of TypeScript names to the model types of a generated module. */

import { joinPointer } from "../helpers/pointers.ts";
import { GENERATED_TYPE_NAMES } from "../helpers/index.ts";

/** Regex matching for runs of characters that separate words in a schema name. */
const WORD_SEPARATORS = /[^A-Za-z0-9]+/;

/** Names of generated types, which model types cannot use. */
const GENERATED_NAMES: ReadonlySet<string> = new Set(GENERATED_TYPE_NAMES);

/**
 * Choose a valid TypeScript name for the model type of every schema.
 *
 * An error is thrown if two schemas produce the same type name, or if a type name
 * conflicts with a generated type such as `Endpoints` or `HttpMethod`.
 *
 * @param schemaNames The names of the schemas in `components.schemas`.
 * @returns Model type names keyed by schema name.
 * @throws Error If a schema name cannot be converted or conflicts with another name.
 */
export function assignNames(schemaNames: Iterable<string>): ReadonlyMap<string, string> {
  const typeNames = new Map<string, string>();
  const schemaNamesByTypeName = new Map<string, string>();

  for (const schemaName of schemaNames) {
    // Create type name
    const pointer = joinPointer("#/components/schemas", schemaName);
    const typeName = toIdentifier(schemaName, pointer);

    // PascalCase names cannot be TypeScript keywords, but they can collide with generated types
    if (GENERATED_NAMES.has(typeName)) {
      throw new Error(`Schema name ${JSON.stringify(schemaName)} conflicts with the generated type ${JSON.stringify(typeName)} at ${pointer}`);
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
