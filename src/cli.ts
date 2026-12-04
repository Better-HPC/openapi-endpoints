/** Command line interface definitions and argument parsing logic. */

import { type Command, createCommand } from "@commander-js/extra-typings";

/** A command line parser, typed with the arguments and options used by this application. */
export type Parser = Command<[string], { output?: string; check?: true }>;

/** The action requested by the command line arguments. */
export type ParsingResult =
  | { readonly action: "generate"; readonly schema: string; readonly output: string | undefined }
  | { readonly action: "check"; readonly schema: string; readonly output: string };

/**
 * Create a command line parser.
 *
 * The parser never exits the process itself. Requests for help or the version number,
 * invalid arguments, and calls to the parser's `error` method print their message to
 * the process output streams and then throw a `CommanderError` carrying the intended
 * exit code. Callers must catch the error and decide how to exit.
 *
 * @param version The application version number.
 * @returns The configured parser.
 */
export function createParser(version: string): Parser {
  return createCommand("openapi-endpoints")
    .description("Generate TypeScript model types from an OpenAPI specification.")
    .helpOption("-h, --help", "Show the application help text")
    .version(version, "-v, --version", "Show the application version number")
    .argument("<schema>", "Path or URL of an OpenAPI specification in YAML or JSON format")
    .option("-o, --output <file>", "Write the generated module to a file instead of STDOUT")
    .option("--check", "Exit with an error if the output file is missing or out of date")
    .exitOverride();
}

/**
 * Parse the command line arguments into the requested command.
 *
 * Help text, version numbers, and argument errors are printed by the parser, which
 * then throws a `CommanderError` carrying the exit code.
 *
 * @param command The parser returned by `createParser`.
 * @param args The command line arguments to parse.
 * @returns The parsed and validated arguments formatted to indicate the desired application behavior.
 */
export function parseArgs(command: Parser, args: readonly string[]): ParsingResult {
  command.parse([...args], {from: "user"});

  // Parse and collect arguments
  const schema: string = command.processedArgs[0];
  const {output, check} = command.opts();

  // Validate parsed arguments
  if (output === "") {
    command.error("error: option '--output <file>' requires a non-empty path");
  }

  if (!check) {
    return {action: "generate", schema, output};
  } else if (output) {
    return {action: "check", schema, output};
  } else {
    command.error("error: option '--check' requires option '--output <file>'");
  }
}
