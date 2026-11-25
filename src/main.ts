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
import { deriveEndpoints } from "./generation/endpoints.ts";
import { deriveModels } from "./generation/models.ts";
import { deriveModelNames } from "./generation/naming.ts";
import { parseOpenApiText } from "./openapi/parse.ts";
import { readOpenApiSource } from "./openapi/read.ts";
import { checkOutput, type OutputStreams, writeOutput } from "./rendering/output.ts";
import { renderModule } from "./rendering/render.ts";

/** Exit code for a successful run. */
const EXIT_SUCCESS = 0;

/** Exit code for a failed run (including a failed schema check). */
const EXIT_FAILURE = 1;

/**
 * Generate TypeScript definitions from an OpenAPI document.
 *
 * @param args The application command line arguments, excluding the executable and script paths.
 * @param streams Input/Output streams for generated code and messages.
 * @returns A promise for the process exit code.
 */
export async function main(args: readonly string[], streams: OutputStreams = process): Promise<number> {
  const parser = createParser(pkg.version);

  try {
    // Parse the raw command line arguments
    const parsedArgs = parseArgs(parser, args);
    console.log("Parsed: %o", parsedArgs);

    // Fetch and parse the openapi specification
    const openApiSource = await readOpenApiSource(parsedArgs.schema);
    const openApiSpec = parseOpenApiText(openApiSource.text);

    // Derive TypeScript interfaces
    const modelNames = deriveModelNames(openApiSpec);
    const models = deriveModels(openApiSpec, modelNames);
    const endpoints = deriveEndpoints(openApiSpec, modelNames);

    // Render the declarations as TypeScript source
    const code = renderModule(models, endpoints, openApiSpec.info, openApiSource.name);

    // Deliver the generated code
    if (parsedArgs.action === "check") {
      const upToDate = checkOutput(code, parsedArgs.output, streams);
      return upToDate ? EXIT_SUCCESS : EXIT_FAILURE;
    }

    writeOutput(code, parsedArgs.output, streams);
    return EXIT_SUCCESS;

  } catch (error) {
    // Commander has already printed its own message
    if (error instanceof CommanderError) {
      return error.exitCode;
    }

    const message = error instanceof Error ? error.message : String(error);
    streams.stderr.write(`error: ${message}\n`);
    return EXIT_FAILURE;
  }
}


