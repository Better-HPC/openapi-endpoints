/** Construction of documentation comment lines from OpenAPI descriptions. */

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
