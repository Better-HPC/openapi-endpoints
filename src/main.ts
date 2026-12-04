/**
 * Top level logic for generating TypeScript definitions from an OpenAPI document.
 *
 * The `main` function defines the top level application logic and is responsible for
 * executing application steps in order. The logic behind each step is abstracted into
 * submodules which report problems by throwing errors. The outputs and errors of each
 * step are handled here to determine the final exit code.
 */

import { CommanderError } from "commander";
import pkg from "../package.json" with { type: "json" };
import { createParser, parseArgs } from "./cli.ts";
import { deriveDeclarations } from "./generation/declarations.ts";
import { assignNames } from "./generation/naming.ts";
import { renderModule } from "./generation/render.ts";
import { resolveDocument } from "./generation/resolve.ts";
import { parseOpenApiText } from "./openapi/parse.ts";
import { readOpenApiSource } from "./openapi/read.ts";
import { validateOpenApiDocument } from "./openapi/validate.ts";
import { checkOutput, writeOutput } from "./output.ts";

/** Exit code for a successful run. */
const EXIT_SUCCESS = 0;

/** Exit code for a failed run (including a failed schema check). */
const EXIT_FAILURE = 1;

/**
 * Generate TypeScript definitions from an OpenAPI document.
 *
 * @param args The application command line arguments, excluding the executable and script paths.
 * @returns A promise for the process exit code.
 */
export async function main(args: readonly string[]): Promise<number> {
  const parser = createParser(pkg.version);

  try {
    // Parse the raw command line arguments
    const parsedArgs = parseArgs(parser, args);

    // Fetch, parse, and validate the openapi specification
    const openApiSource = await readOpenApiSource(parsedArgs.schema);
    const unvalidatedSpec = parseOpenApiText(openApiSource.text);
    const openApiSpec = validateOpenApiDocument(unvalidatedSpec);

    // Name the model types, derive TypeScript declarations, and render the TS module
    const api = resolveDocument(openApiSpec);
    const typeNames = assignNames(api.schemas.keys());
    const module = deriveDeclarations(api, typeNames);
    const code = renderModule(module, openApiSource.name);

    // Deliver the generated code
    if (parsedArgs.action === "check") {
      const upToDate = checkOutput(code, parsedArgs.output);
      return upToDate ? EXIT_SUCCESS : EXIT_FAILURE;
    }

    writeOutput(code, parsedArgs.output);
    return EXIT_SUCCESS;

  } catch (error) {
    // Commander has already printed its own message
    if (error instanceof CommanderError) {
      return error.exitCode;
    }

    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`error: ${message}\n`);
    return EXIT_FAILURE;
  }
}
