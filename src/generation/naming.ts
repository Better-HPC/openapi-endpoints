/**
 * Assignment of TypeScript names to the model types of a generated module.
 *
 * This is the last generation step, so it sees every declaration in the module. Each
 * model type is renamed from its schema name to a valid TypeScript identifier, the names
 * are checked against each other and against the fixed endpoint declarations, and the
 * references to the models are updated to match.
 */

import {
  arrayOf,
  declaration,
  joinPointer,
  type ModuleNode,
  objectOf,
  property,
  reference,
  type TypeNode,
} from "./utils.ts";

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
 * Give every model type in a module a valid TypeScript name.
 *
 * Model types are renamed from their schema names, and references to them are updated
 * to match. An error is thrown if two schemas produce the same type name, or if a type
 * name conflicts with a TypeScript keyword, a built-in type, or an endpoint declaration.
 *
 * @param module The module, with model types named after their schemas.
 * @returns The module, with model types named for TypeScript.
 * @throws Error If a schema name cannot be converted or conflicts with another name.
 */
export function assignNames(module: ModuleNode): ModuleNode {
  const endpointNames = new Set(module.endpoints.map((endpoint) => endpoint.name));
  const typeNames = new Map<string, string>();
  const schemaNamesByTypeName = new Map<string, string>();

  for (const {name: schemaName} of module.models) {
    // Create type name
    const pointer = joinPointer("#/components/schemas", schemaName);
    const typeName = toIdentifier(schemaName, pointer);

    // Ensure type name does not conflict with reserved names or endpoint declarations
    if (RESERVED_TYPE_NAMES.has(typeName) || endpointNames.has(typeName)) {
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

  // Rename the models, then update the references to them in every declaration
  return {
    info: module.info,
    models: module.models.map((model) => {
      return declaration(typeNames.get(model.name) ?? model.name, renameReferences(model.type, typeNames), model.docs);
    }),
    endpoints: module.endpoints.map((endpoint) => {
      return endpoint.kind === "type"
        ? declaration(endpoint.name, renameReferences(endpoint.type, typeNames), endpoint.docs)
        : endpoint;
    }),
  };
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

/**
 * Replace the schema names in reference types with the corresponding type names.
 *
 * @param node The type to update.
 * @param typeNames Type names keyed by schema name.
 * @returns A copy of the type with every reference renamed.
 */
function renameReferences(node: TypeNode, typeNames: ReadonlyMap<string, string>): TypeNode {
  switch (node.kind) {
    case "keyword":
    case "literal":
      return node;
    case "reference":
      return reference(typeNames.get(node.name) ?? node.name);
    case "array":
      return arrayOf(renameReferences(node.element, typeNames));
    case "union":
    case "intersection":
      return {kind: node.kind, members: node.members.map((member) => renameReferences(member, typeNames))};
    case "object":
      return objectOf(
        node.properties.map(({name, type, optional, docs}) => property(name, renameReferences(type, typeNames), optional, docs)),
        node.indexType === null ? null : renameReferences(node.indexType, typeNames),
      );
  }
}
