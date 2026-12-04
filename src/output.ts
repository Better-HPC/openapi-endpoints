/** Delivery and validation of generated code to the user. */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/**
 * Write generated code to a file, or to standard output if no file is given.
 *
 * Missing parent directories of the file are created.
 *
 * @param code The generated code.
 * @param path The output file path, or `undefined` to write to standard output.
 * @throws Error If the file or its parent directories cannot be written.
 */
export function writeOutput(code: string, path: string | undefined): void {
  if (path === undefined) {
    process.stdout.write(code);
    return;
  }

  mkdirSync(dirname(path), {recursive: true});
  writeFileSync(path, code, "utf8");
  process.stdout.write(`Wrote ${path}\n`);
}

/**
 * Compare generated code with the contents of an existing output file.
 *
 * Line endings are ignored, so a file checked out with CRLF line endings, for example
 * by Git on Windows, still matches code generated with LF line endings.
 *
 * @param code The generated code.
 * @param path The output file path.
 * @returns Whether the file exists and matches the generated code.
 * @throws Error If the file exists but cannot be read.
 */
export function checkOutput(code: string, path: string): boolean {
  const existingCode = readOptionalFile(path);
  if (existingCode !== undefined && normalizeLineEndings(existingCode) === normalizeLineEndings(code)) {
    process.stdout.write(`${path} is up to date\n`);
    return true;
  }

  const problem = existingCode === undefined ? "does not exist" : "is out of date";
  process.stderr.write(`error: ${path} ${problem}. Run the command without --check to regenerate it.\n`);
  return false;
}

/**
 * Read a text file that may not exist.
 *
 * @param path The file path.
 * @returns The file contents, or `undefined` if the file does not exist.
 * @throws Error If the file exists but cannot be read.
 */
function readOptionalFile(path: string): string | undefined {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return undefined;
    }

    throw error;
  }
}

/**
 * Convert CRLF line endings to LF.
 *
 * @param text The text to convert.
 * @returns The text with LF line endings.
 */
function normalizeLineEndings(text: string): string {
  return text.replaceAll("\r\n", "\n");
}
