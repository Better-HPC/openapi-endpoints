/** Tests for the command line parser. */

import { CommanderError } from "commander";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createParser, parseArgs, type Parser } from "../src/cli.ts";

const VERSION = "1.2.3";

/** Create a parser whose output is captured instead of printed. */
function createTestParser() {
  const stdout: string[] = [];
  const parser = createParser(VERSION);
  parser.configureOutput({
    writeOut: (text) => stdout.push(text),
    writeErr: () => {},
  });

  return {parser, stdout};
}

/** Parse arguments that are expected to fail, and return the error thrown by the parser. */
function parseFailure(parser: Parser, args: string[]): CommanderError {
  try {
    parseArgs(parser, args);
  } catch (error) {
    expect(error).toBeInstanceOf(CommanderError);
    return error as CommanderError;
  }

  return expect.unreachable("Expected the parser to throw a CommanderError");
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("valid arguments", () => {
  it("generates to standard output when no output file is given", () => {
    const {parser} = createTestParser();

    expect(parseArgs(parser, ["spec.yaml"])).toEqual({
      action: "generate",
      schema: "spec.yaml",
      output: undefined,
    });
  });

  it.each(["-o", "--output"])("generates to a file with %s", (flag) => {
    const {parser} = createTestParser();

    expect(parseArgs(parser, ["spec.yaml", flag, "out.ts"])).toEqual({
      action: "generate",
      schema: "spec.yaml",
      output: "out.ts",
    });
  });

  it("checks an output file when --check and --output are given", () => {
    const {parser} = createTestParser();

    expect(parseArgs(parser, ["spec.yaml", "--check", "-o", "out.ts"])).toEqual({
      action: "check",
      schema: "spec.yaml",
      output: "out.ts",
    });
  });
});

describe("invalid arguments", () => {
  it("rejects --check without --output", () => {
    const {parser} = createTestParser();
    const error = parseFailure(parser, ["spec.yaml", "--check"]);

    expect(error.exitCode).toBe(1);
    expect(error.message).toContain("'--check' requires option '--output <file>'");
  });

  it.each([
    ["without --check", ["spec.yaml", "-o", ""]],
    ["with --check", ["spec.yaml", "--check", "-o", ""]],
  ])("rejects an empty output path %s", (_description, args) => {
    const {parser} = createTestParser();
    const error = parseFailure(parser, args);

    expect(error.exitCode).toBe(1);
    expect(error.message).toContain("requires a non-empty path");
  });
});

describe("parser contract", () => {
  it("throws a CommanderError instead of exiting the process", () => {
    const exit = vi.spyOn(process, "exit").mockImplementation((() => {
      throw new Error("process.exit was called");
    }) as never);

    // A missing schema argument is an error reported by the parser itself
    const {parser} = createTestParser();
    const error = parseFailure(parser, []);

    expect(error.exitCode).not.toBe(0);
    expect(exit).not.toHaveBeenCalled();
  });

  it("reports the version it was created with", () => {
    const {parser, stdout} = createTestParser();

    const error = parseFailure(parser, ["--version"]);

    expect(error.exitCode).toBe(0);
    expect(stdout.join("")).toContain(VERSION);
  });
});
