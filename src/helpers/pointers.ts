/**
 * Helpers for locating and reading values in an OpenAPI document.
 *
 * Every value read from a document is tracked by its JSON pointer, so problems can be
 * reported at the exact location they occur. These helpers build and decode those
 * pointers and check the shape of values found at them.
 */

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
  return Object.hasOwn(parent, key) ? expectRecord(parent[key], joinPointer(pointer, key)) : {};
}
