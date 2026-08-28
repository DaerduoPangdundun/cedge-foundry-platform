import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CodeFile } from "#shared/code";
import { extractCodeBuildQueryExports } from "./code_build_query_exports.js";

describe("Code Repository query discovery", () => {
  it("discovers official TypeScript v2 config exports", async () => {
    const result = await extractCodeBuildQueryExports([file(
      "src/query.ts",
      [
        "export const config = { apiName: \"getReschedulableAircraftCount\" };",
        "async function countAircraft() { return 1; }",
        "export default countAircraft;"
      ].join("\n")
    )]);
    assert.deepEqual(result.diagnostics, []);
    assert.deepEqual(result.queries, [{
      apiName: "getReschedulableAircraftCount",
      entrypoint: "src/query.js",
      functionName: "countAircraft",
      runtime: "typescript_v2"
    }]);
  });

  it("discovers a first-class TypeScript v2 PlatformClient parameter", async () => {
    const result = await extractCodeBuildQueryExports([file(
      "src/platform.ts",
      [
        'import type { PlatformClient } from "@osdk/client";',
        'export const config = { apiName: "readPlatformStatus" };',
        "export default async function readPlatformStatus(client: PlatformClient, value: string) {",
        "  return client.request('/api/status?value=' + encodeURIComponent(value));",
        "}"
      ].join("\n")
    )]);
    assert.deepEqual(result.diagnostics, []);
    assert.equal(result.queries[0]?.platformSdk, true);
  });

  it("discovers official TypeScript v1 Query decorators", async () => {
    const result = await extractCodeBuildQueryExports([file(
      "src/queries.ts",
      [
        "class PublishedQueries {",
        "  @Query({ apiName: \"getAircraftCount\" })",
        "  public async countAircraft(): Promise<number> { return 1; }",
        "}"
      ].join("\n")
    )]);
    assert.deepEqual(result.diagnostics, []);
    assert.deepEqual(result.queries, [{
      apiName: "getAircraftCount",
      entrypoint: "src/queries.js",
      functionName: "PublishedQueries.countAircraft",
      runtime: "typescript_v1"
    }]);
  });

  it("extracts the official FunctionsResult error union into immutable query metadata", async () => {
    const result = await extractCodeBuildQueryExports([file(
      "src/result-query.ts",
      [
        'type MissingAircraft = FunctionsError<"MissingAircraft", { aircraftId: string; related: Employee[] }>;',
        'type InvalidState = FunctionsError<"InvalidState", { state: "parked" | "flying"; retryable?: boolean }>;',
        "type QueryErrors = MissingAircraft | InvalidState;",
        "class PublishedQueries {",
        '  @Query({ apiName: "getAircraftStatus" })',
        "  public async getStatus(): Promise<FunctionsResult<string, QueryErrors>> {",
        '    return FunctionsResult.err("MissingAircraft", { aircraftId: "a-1" });',
        "  }",
        "}"
      ].join("\n")
    )]);

    assert.deepEqual(result.diagnostics, []);
    assert.deepEqual(result.queries[0], {
      apiName: "getAircraftStatus",
      entrypoint: "src/result-query.js",
      functionName: "PublishedQueries.getStatus",
      runtime: "typescript_v1",
      returnsResult: true,
      errorTypes: [{
        name: "InvalidState",
        valueType: '{ readonly "state": "parked" | "flying"; readonly "retryable"?: boolean; }'
      }, {
        name: "MissingAircraft",
        valueType: '{ readonly "aircraftId": string; readonly "related": Array<__ontology("Employee")>; }'
      }]
    });
  });

  it("discovers official Python function decorators", async () => {
    const result = await extractCodeBuildQueryExports([file(
      "src/query.py",
      [
        "from functions.api import function",
        "",
        "@function(api_name=\"getAircraftCount\")",
        "def count_aircraft():",
        "    return 1"
      ].join("\n")
    )]);
    assert.deepEqual(result.diagnostics, []);
    assert.deepEqual(result.queries, [{
      apiName: "getAircraftCount",
      entrypoint: "src/query.py",
      functionName: "count_aircraft",
      runtime: "python"
    }]);
  });

  it("discovers TypeScript v2 async generators and Python yielded query streams", async () => {
    const result = await extractCodeBuildQueryExports([
      file("src/stream.ts", [
        "export const config = { apiName: \"streamAircraft\" };",
        "export default async function* streamAircraft() { yield 1; yield 2; }"
      ].join("\n")),
      file("src/stream.py", [
        "@function(api_name=\"streamFlights\")",
        "def stream_flights():",
        "    yield 'one'",
        "    yield 'two'"
      ].join("\n"))
    ]);

    assert.deepEqual(result.diagnostics, []);
    assert.deepEqual(result.queries, [{
      apiName: "streamAircraft",
      entrypoint: "src/stream.js",
      functionName: "streamAircraft",
      runtime: "typescript_v2",
      streaming: true
    }, {
      apiName: "streamFlights",
      entrypoint: "src/stream.py",
      functionName: "stream_flights",
      runtime: "python",
      streaming: true
    }]);
  });

  it("rejects streaming decorators for the unsupported TypeScript v1 runtime", async () => {
    const result = await extractCodeBuildQueryExports([file(
      "src/legacy.ts",
      [
        "class LegacyQueries {",
        "  @Query({ apiName: \"streamLegacy\" })",
        "  public async *streamLegacy() { yield 1; }",
        "}"
      ].join("\n")
    )]);

    assert.equal(result.queries.length, 0);
    assert.match(result.diagnostics[0]?.message ?? "", /only for TypeScript v2 and Python/);
  });

  it("fails a build contract with invalid or duplicate API names", async () => {
    const result = await extractCodeBuildQueryExports([
      file("src/one.ts", "export const config = { apiName: \"duplicateQuery\" }; export default () => 1;"),
      file("src/two.ts", "export const config = { apiName: \"duplicateQuery\" }; export default () => 2;"),
      file("src/invalid.py", "@function(api_name=\"Invalid-Query\")\ndef invalid():\n    return 0\n")
    ]);
    assert.equal(result.queries.length, 2);
    assert.ok(result.diagnostics.some((diagnostic) => diagnostic.message.includes("declared more than once")));
    assert.ok(result.diagnostics.some((diagnostic) => diagnostic.message.includes("must be lowerCamelCase")));
  });
});

function file(path: string, content: string): CodeFile {
  return {
    repoId: "query-repository",
    path,
    language: path.endsWith(".py") ? "python" : "typescript",
    content,
    size: Buffer.byteLength(content),
    modifiedAt: "2026-07-28T00:00:00.000Z"
  };
}
