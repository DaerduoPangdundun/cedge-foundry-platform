import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { OntologyRegistryResponse } from "#shared/ontology";
import type { DataConnectionRegistryResponse } from "#shared/data-connection";
import type { LogicRegistryResponse } from "#shared/logic";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import {
  codeBuildCpuTimeoutForWallTimeout,
  classifyFunctionExecutionFailure,
  executeCodeBuildArtifact
} from "../build/code_build_worker.js";
import { publishCodeBuildArtifact, readVerifiedCodeBuildBundle } from "../build/code_build_artifact.js";
import {
  createFoundryCodeBuild,
  saveFoundryCodeFile
} from "../core/foundry_code.js";

async function withTempAppRoot(run: (appRoot: string) => Promise<void>): Promise<void> {
  const appRoot = await mkdtemp(join(tmpdir(), "foundry-code-artifact-"));
  try {
    await run(appRoot);
  } finally {
    await rm(appRoot, { recursive: true, force: true });
  }
}

function ontologyImportRegistry(): OntologyRegistryResponse {
  return {
    objectTypes: [{
      id: "employee",
      rid: "ri.ontology.main.object-type.employee",
      apiName: "Employee",
      primaryKey: "employeeId",
      properties: [{
        id: "employeeId",
        apiName: "employeeId",
        type: "string"
      }, {
        id: "brand",
        apiName: "brand",
        type: "string"
      }, {
        id: "capacity",
        apiName: "capacity",
        type: "integer"
      }],
      interfaces: []
    }],
    links: [],
    interfaces: [],
    ontologyCodeRepositories: []
  } as unknown as OntologyRegistryResponse;
}

function sourceImportRegistry(): DataConnectionRegistryResponse {
  return {
    sources: [{
      id: "weather",
      rid: "ri.source.main.weather",
      name: "Weather",
      kind: "public_dataset",
      status: "ready",
      runtime: "external_http",
      system: "rest",
      description: "Weather API",
      owner: "data",
      authMode: "none",
      endpoint: "https://weather.example.test",
      ontologyDataSources: [],
      capabilities: ["use_in_code"],
      syncIds: [],
      agentIds: [],
      webhookIds: ["weather-forecast"],
      health: { configured: true, diagnostics: [] },
      codeImport: {
        apiName: "weatherApi",
        allowImport: true,
        enableExports: true,
        certificateChainConfigured: true
      }
    }],
    webhooks: [{
      id: "weather-forecast",
      sourceId: "weather",
      name: "GetForecast",
      direction: "outbound",
      status: "ready",
      endpointPolicy: "allowlisted",
      execution: {
        dispatchMode: "live",
        method: "POST",
        url: "https://weather.example.test/forecast"
      },
      actionTypes: [],
      guardrails: [],
      description: "Forecast lookup"
    }]
  } as unknown as DataConnectionRegistryResponse;
}

function queryImportRegistry(): LogicRegistryResponse {
  return {
    ok: true,
    generatedAt: "2026-07-28T00:00:00.000Z",
    version: "1",
    functions: [{
      id: "score-query",
      rid: "ri.function.main.query.score",
      apiName: "score",
      version: "1.2.0",
      status: "stable",
      title: { default: "Score" },
      description: { default: "Score a value" },
      inputs: [{
        id: "value",
        label: { default: "Value" },
        type: "number",
        required: true
      }],
      outputs: [{
        id: "score",
        label: { default: "Score" },
        type: "number",
        required: true
      }],
      blocks: [],
      toolBindings: [],
      actionBindings: [],
      ontologyBinding: { objectTypeIds: [], readPolicy: "current_user" },
      publication: {
        ontologySpaceId: "ontology-main",
        objectTypeIds: [],
        surfaces: ["api"]
      },
      execution: {
        defaultMode: "read_only",
        allowedModes: ["read_only"],
        reviewPolicy: "none",
        auditLevel: "summary"
      },
      evalSuiteIds: [],
      tags: [],
      updatedAt: "2026-07-28T00:00:00.000Z"
    }],
    evalSuites: [],
    gaps: [],
    nextActions: []
  };
}

describe("Code Repository build artifacts", () => {
  it("classifies the four official TypeScript infrastructure failure categories", () => {
    assert.equal(classifyFunctionExecutionFailure("Script execution timed out after 100ms"), "cpu_timeout");
    assert.equal(classifyFunctionExecutionFailure("Execution exceeded 5000 ms."), "wall_timeout");
    assert.equal(classifyFunctionExecutionFailure("FATAL ERROR: JavaScript heap out of memory"), "out_of_memory");
    assert.equal(classifyFunctionExecutionFailure("TypeError: unexpected runtime failure"), "runtime");
    assert.equal(codeBuildCpuTimeoutForWallTimeout(100), 50);
    assert.equal(codeBuildCpuTimeoutForWallTimeout(500), 250);
    assert.equal(codeBuildCpuTimeoutForWallTimeout(5_000), 4_750);
  });

  it("compiles TypeScript into an immutable artifact and executes it in a child worker", async () => {
    await withTempAppRoot(async (appRoot) => {
      const persistence = createMemoryPlatformPersistence();
      const storage = { namespace: "code-artifact-runtime" };
      await saveFoundryCodeFile(appRoot, "runtime-config", {
        path: "main.ts",
        content: [
          'import { Employee, Queries } from "@foundry/ontology-api";',
          "export async function main(input: { value: number }) {",
          "  const score = await Queries.score({ value: input.value });",
          "  return { doubled: input.value * 2, objectType: Employee.apiName, score };",
          "}"
        ].join("\n"),
        actor: "builder"
      }, storage, persistence);
      await saveFoundryCodeFile(appRoot, "runtime-config", {
        path: "resources.json",
        content: JSON.stringify({
          version: 1,
          objectTypes: [{ rid: "ri.ontology.main.object-type.employee" }],
          functions: [{ rid: "ri.function.main.query.score", version: "1.2.0" }]
        }),
        actor: "builder"
      }, storage, persistence);

      const first = (await createFoundryCodeBuild(
        appRoot, "runtime-config", { actor: "builder" }, storage, persistence, {},
        ontologyImportRegistry(), undefined, queryImportRegistry()
      )).build;
      const second = (await createFoundryCodeBuild(
        appRoot, "runtime-config", { actor: "builder" }, storage, persistence, {},
        ontologyImportRegistry(), undefined, queryImportRegistry()
      )).build;

      assert.equal(first.status, "succeeded");
      assert.ok(first.artifact);
      assert.equal(first.artifact.sha256, second.artifact?.sha256);
      assert.equal(first.artifact.artifactRef, second.artifact?.artifactRef);
      assert.ok(first.artifact.entrypoints.includes("main.js"));
      assert.deepEqual(first.artifact.resourceImports?.functions, [{
        rid: "ri.function.main.query.score",
        version: "1.2.0"
      }]);
      assert.deepEqual(first.artifact.ontologyImports?.objectTypes.map((item) => item.apiName), ["Employee"]);
      assert.deepEqual(first.artifact.queryImports?.queries.map((item) => item.apiName), ["score"]);

      const execution = await executeCodeBuildArtifact(
        appRoot,
        storage,
        persistence,
        {},
        first,
        { entrypoint: "main.js", input: { value: 21 }, timeoutMs: 5_000 },
        "operator",
        {
          queryCaller: async (rid, version, input) => {
            assert.equal(rid, "ri.function.main.query.score");
            assert.equal(version, "1.2.0");
            return Number(input.value) + 1;
          }
        }
      );
      assert.equal(execution.status, "succeeded", execution.error ?? "");
      assert.deepEqual(execution.output, { doubled: 42, objectType: "Employee", score: 22 });
      assert.equal(execution.runtime, "node");
      assert.equal(execution.artifactSha256, first.artifact.sha256);
    });
  });

  it("interrupts synchronous CPU exhaustion separately from the wall timeout", async () => {
    await withTempAppRoot(async (appRoot) => {
      const persistence = createMemoryPlatformPersistence();
      const storage = { namespace: "code-artifact-cpu-timeout" };
      await saveFoundryCodeFile(appRoot, "runtime-config", {
        path: "main.ts",
        content: "export function main() { while (true) {} }",
        actor: "builder"
      }, storage, persistence);
      const build = (await createFoundryCodeBuild(
        appRoot,
        "runtime-config",
        { actor: "builder" },
        storage,
        persistence
      )).build;
      assert.equal(build.status, "succeeded");

      const execution = await executeCodeBuildArtifact(
        appRoot,
        storage,
        persistence,
        {},
        build,
        { entrypoint: "main.js", functionName: "main", input: {}, timeoutMs: 500 },
        "operator"
      );
      assert.equal(execution.status, "failed");
      assert.equal(execution.failureType, "cpu_timeout");
      assert.match(execution.error ?? "", /Script execution timed out/);
    });
  });

  it("executes the exact named TypeScript and Python Function exports", async () => {
    await withTempAppRoot(async (appRoot) => {
      const persistence = createMemoryPlatformPersistence();
      const storage = { namespace: "code-artifact-named-functions" };
      await saveFoundryCodeFile(appRoot, "runtime-config", {
        path: "queries.ts",
        content: [
          "export function first(input: { value: number }) { return input.value + 1; }",
          "export function second(input: { value: number }) { return input.value + 2; }"
        ].join("\n"),
        actor: "builder"
      }, storage, persistence);
      await saveFoundryCodeFile(appRoot, "runtime-config", {
        path: "queries.py",
        content: [
          "def first(input_value):",
          "    return input_value['value'] + 1",
          "",
          "def second(input_value):",
          "    return input_value['value'] + 2"
        ].join("\n"),
        actor: "builder"
      }, storage, persistence);
      const build = (await createFoundryCodeBuild(
        appRoot, "runtime-config", { actor: "builder" }, storage, persistence
      )).build;
      assert.equal(build.status, "succeeded");

      const typescript = await executeCodeBuildArtifact(
        appRoot,
        storage,
        persistence,
        {},
        build,
        { entrypoint: "queries.js", functionName: "second", input: { value: 40 } },
        "operator"
      );
      const python = await executeCodeBuildArtifact(
        appRoot,
        storage,
        persistence,
        {},
        build,
        { entrypoint: "queries.py", functionName: "second", input: { value: 40 } },
        "operator"
      );
      assert.equal(typescript.output, 42);
      assert.equal(typescript.functionName, "second");
      assert.equal(python.output, 42);
      assert.equal(python.functionName, "second");
    });
  });

  it("executes a decorated class through its cross-file index re-export", async () => {
    await withTempAppRoot(async (appRoot) => {
      const persistence = createMemoryPlatformPersistence();
      const storage = { namespace: "code-artifact-functions-v1-reexport" };
      await saveFoundryCodeFile(appRoot, "runtime-config", {
        path: "src/functions.ts",
        content: [
          'import { Function } from "@foundry/functions-api";',
          "export class ExampleFunctions {",
          "  @Function()",
          "  public increment(value: number) { return value + 1; }",
          "}"
        ].join("\n"),
        actor: "builder"
      }, storage, persistence);
      await saveFoundryCodeFile(appRoot, "runtime-config", {
        path: "src/index.ts",
        content: 'export { ExampleFunctions } from "./functions";',
        actor: "builder"
      }, storage, persistence);
      const build = (await createFoundryCodeBuild(
        appRoot, "runtime-config", { actor: "builder" }, storage, persistence
      )).build;
      assert.equal(build.status, "succeeded", build.diagnostics.map((value) => value.message).join("; "));
      assert.deepEqual(build.artifact?.functions, [{
        kind: "function",
        entrypoint: "src/index.js",
        functionName: "ExampleFunctions.increment",
        runtime: "typescript_v1"
      }]);

      const execution = await executeCodeBuildArtifact(
        appRoot,
        storage,
        persistence,
        {},
        build,
        {
          entrypoint: "src/index.js",
          functionName: "ExampleFunctions.increment",
          arguments: [41]
        },
        "operator"
      );
      assert.equal(execution.status, "succeeded", execution.error ?? "");
      assert.equal(execution.output, 42);
    });
  });

  it("provides the official TypeScript v1 Functions utility and result runtimes", async () => {
    await withTempAppRoot(async (appRoot) => {
      const persistence = createMemoryPlatformPersistence();
      const storage = { namespace: "code-artifact-functions-v1-builtins" };
      await saveFoundryCodeFile(appRoot, "runtime-config", {
        path: "main.ts",
        content: [
          'import { Function, FunctionsResult, isOk } from "@foundry/functions-api";',
          'import { Uuid } from "@foundry/functions-utils";',
          "export class ExampleFunctions {",
          "  @Function()",
          "  public main(input: { fail?: boolean }) {",
          '    const result = input.fail ? FunctionsResult.err("Rejected", "bad input") : FunctionsResult.ok(Uuid.random());',
          "    return { result, ok: isOk(result) };",
          "  }",
          "}"
        ].join("\n"),
        actor: "builder"
      }, storage, persistence);
      const build = (await createFoundryCodeBuild(
        appRoot, "runtime-config", { actor: "builder" }, storage, persistence
      )).build;
      assert.ok(build.artifact);
      assert.deepEqual(build.artifact.functions, [{
        kind: "function",
        entrypoint: "main.js",
        functionName: "ExampleFunctions.main",
        runtime: "typescript_v1"
      }]);

      const execution = await executeCodeBuildArtifact(
        appRoot,
        storage,
        persistence,
        {},
        build,
        {
          entrypoint: "main.js",
          functionName: "ExampleFunctions.main",
          input: {},
          timeoutMs: 5_000
        },
        "operator"
      );
      const output = execution.output as { result: { type: string; value: string }; ok: boolean };
      assert.equal(execution.status, "succeeded", execution.error ?? "");
      assert.equal(output.ok, true);
      assert.equal(output.result.type, "ok");
      assert.match(output.result.value, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    });
  });

  it("publishes, discovers, and executes a versioned TypeScript v1 function interface", async () => {
    await withTempAppRoot(async (appRoot) => {
      const persistence = createMemoryPlatformPersistence();
      const storage = { namespace: "code-artifact-function-interface" };
      await saveFoundryCodeFile(appRoot, "runtime-config", {
        path: "model.ts",
        content: [
          'import { ChatCompletion } from "@palantir/languagemodelservice/contracts";',
          'import type { FunctionsGenericChatCompletionRequestMessages as Messages, GenericCompletionParams as Params, FunctionsGenericChatCompletionResponse as Response } from "@palantir/languagemodelservice/api";',
          "export class RegisteredModel {",
          "  @ChatCompletion()",
          "  public async complete(messages: Messages, params: Params): Promise<Response> {",
          "    return { choices: [{ message: { role: 'assistant', content: messages[0]?.content ?? String(params.temperature ?? '') } }] };",
          "  }",
          "}"
        ].join("\n"),
        actor: "builder"
      }, storage, persistence);
      await saveFoundryCodeFile(appRoot, "runtime-config", {
        path: "resources.json",
        content: JSON.stringify({
          version: 1,
          functionInterfaces: [{
            rid: "ri.function-interface.main.chat-completion",
            version: "1.2.3"
          }]
        }),
        actor: "builder"
      }, storage, persistence);
      const build = (await createFoundryCodeBuild(
        appRoot, "runtime-config", { actor: "builder" }, storage, persistence
      )).build;
      assert.ok(build.artifact);
      assert.deepEqual(build.artifact.functions?.[0]?.functionInterface, {
        rid: "ri.function-interface.main.chat-completion",
        version: "1.2.3",
        decorator: "ChatCompletion",
        inputs: ["messages", "params"],
        outputType: "Promise<Response>"
      });

      const execution = await executeCodeBuildArtifact(
        appRoot,
        storage,
        persistence,
        {},
        build,
        {
          entrypoint: "model.js",
          functionName: "RegisteredModel.complete",
          arguments: [[{ role: "user", content: "hello" }], { temperature: 0 }],
          timeoutMs: 5_000
        },
        "operator"
      );
      assert.equal(execution.status, "succeeded", execution.error ?? "");
      assert.deepEqual(execution.output, {
        choices: [{ message: { role: "assistant", content: "hello" } }]
      });
    });
  });

  it("binds immutable custom, model, and source aliases into the Function runtime", async () => {
    await withTempAppRoot(async (appRoot) => {
      const persistence = createMemoryPlatformPersistence();
      const storage = { namespace: "code-artifact-aliases" };
      await saveFoundryCodeFile(appRoot, "runtime-config", {
        path: "main.ts",
        content: [
          'import { Aliases } from "@osdk/functions";',
          "export default function main() {",
          "  return {",
          '    region: Aliases.custom("region"),',
          '    modelRid: Aliases.model("chatModel").rid,',
          '    sourceRid: Aliases.source("weather").rid',
          "  };",
          "}"
        ].join("\n"),
        actor: "builder"
      }, storage, persistence);
      await saveFoundryCodeFile(appRoot, "runtime-config", {
        path: "resources.json",
        content: JSON.stringify({
          version: 1,
          sources: [{ rid: "ri.source.main.weather" }]
        }),
        actor: "builder"
      }, storage, persistence);
      await saveFoundryCodeFile(appRoot, "runtime-config", {
        path: "aliases.json",
        content: JSON.stringify({
          version: 1,
          custom: [{ key: "region", value: "apac" }],
          models: [{ key: "chatModel", rid: "ri.model.main.chat" }],
          sources: [{ key: "weather", rid: "ri.source.main.weather" }]
        }),
        actor: "builder"
      }, storage, persistence);
      const build = (await createFoundryCodeBuild(
        appRoot,
        "runtime-config",
        { actor: "builder" },
        storage,
        persistence,
        {},
        undefined,
        sourceImportRegistry()
      )).build;
      assert.ok(build.artifact);
      assert.equal(build.artifact.aliases?.custom[0]?.value, "apac");

      const execution = await executeCodeBuildArtifact(
        appRoot,
        storage,
        persistence,
        {},
        build,
        { entrypoint: "main.js", functionName: "default", input: {}, timeoutMs: 5_000 },
        "operator"
      );
      assert.equal(execution.status, "succeeded", execution.error ?? "");
      assert.deepEqual(execution.output, {
        region: "apac",
        modelRid: "ri.model.main.chat",
        sourceRid: "ri.source.main.weather"
      });
    });
  });

  it("calls an imported TypeScript v1 webhook through the governed parent broker", async () => {
    await withTempAppRoot(async (appRoot) => {
      const persistence = createMemoryPlatformPersistence();
      const storage = { namespace: "code-artifact-webhooks" };
      await saveFoundryCodeFile(appRoot, "runtime-config", {
        path: "main.ts",
        content: [
          'import { isOk } from "@foundry/functions-api";',
          'import { weatherApi } from "@foundry/external-systems/sources";',
          "export async function main(input: { city: string }) {",
          "  const result = await weatherApi.webhooks.GetForecast.call({ city: input.city });",
          "  return isOk(result) ? result.value.output : result.error.name;",
          "}"
        ].join("\n"),
        actor: "builder"
      }, storage, persistence);
      await saveFoundryCodeFile(appRoot, "runtime-config", {
        path: "resources.json",
        content: JSON.stringify({
          version: 1,
          sources: [{ rid: "ri.source.main.weather" }]
        }),
        actor: "builder"
      }, storage, persistence);
      const build = (await createFoundryCodeBuild(
        appRoot,
        "runtime-config",
        { actor: "builder" },
        storage,
        persistence,
        {},
        undefined,
        sourceImportRegistry()
      )).build;
      assert.equal(build.status, "succeeded");
      assert.deepEqual(build.artifact?.sourceImports?.sources[0]?.webhooks, [{
        id: "weather-forecast",
        apiName: "GetForecast"
      }]);
      const calls: Array<{ webhookId: string; input: Record<string, unknown> }> = [];
      const execution = await executeCodeBuildArtifact(
        appRoot,
        storage,
        persistence,
        {},
        build,
        { entrypoint: "main.js", functionName: "main", input: { city: "Shanghai" }, timeoutMs: 5_000 },
        "operator",
        {
          webhookCaller: async (webhookId, input) => {
            calls.push({ webhookId, input });
            return { type: "ok", value: { output: { city: input.city, temperature: 31 } } };
          }
        }
      );
      assert.equal(execution.status, "succeeded", execution.error ?? "");
      assert.deepEqual(execution.output, { city: "Shanghai", temperature: 31 });
      assert.deepEqual(calls, [{
        webhookId: "weather-forecast",
        input: { city: "Shanghai" }
      }]);
    });
  });

  it("uses official TypeScript v1 and v2 source clients through the governed HTTP broker", async () => {
    await withTempAppRoot(async (appRoot) => {
      const persistence = createMemoryPlatformPersistence();
      const storage = { namespace: "code-artifact-source-http" };
      const resources = JSON.stringify({
        version: 1,
        sources: [{ rid: "ri.source.main.weather" }]
      });
      await saveFoundryCodeFile(appRoot, "runtime-config", {
        path: "main.ts",
        content: [
          'import { ExternalSystems, Function } from "@foundry/functions-api";',
          'import { weatherApi } from "@foundry/external-systems/sources";',
          "export class ExternalFunctions {",
          "  @ExternalSystems({ sources: [weatherApi] })",
          "  @Function()",
          "  public async forecast(city: string): Promise<unknown> {",
          "    const { url } = weatherApi.getHttpsConnection();",
          '    const response = await weatherApi.fetch(url + "/forecast?city=" + city);',
          "    return response.json();",
          "  }",
          "}"
        ].join("\n"),
        actor: "builder"
      }, storage, persistence);
      await saveFoundryCodeFile(appRoot, "runtime-config", {
        path: "resources.json",
        content: resources,
        actor: "builder"
      }, storage, persistence);
      const v1 = (await createFoundryCodeBuild(
        appRoot, "runtime-config", { actor: "builder" }, storage, persistence, {}, undefined, sourceImportRegistry()
      )).build;
      await saveFoundryCodeFile(appRoot, "runtime-config", {
        path: "main.ts",
        content: [
          'import { getSource, getHttpsConnection, getFetch } from "@palantir/functions-sources";',
          'export const config = { sources: ["weather"] };',
          "export default async function forecast(city: string): Promise<unknown> {",
          '  const source = await getSource("weather");',
          "  const { url } = getHttpsConnection(source);",
          "  const fetch = await getFetch(source);",
          '  return (await fetch(url + "/forecast?city=" + city)).json();',
          "}"
        ].join("\n"),
        actor: "builder"
      }, storage, persistence);
      await saveFoundryCodeFile(appRoot, "runtime-config", {
        path: "resources.json",
        content: resources,
        actor: "builder"
      }, storage, persistence);
      await saveFoundryCodeFile(appRoot, "runtime-config", {
        path: "aliases.json",
        content: JSON.stringify({
          version: 1,
          sources: [{ key: "weather", rid: "ri.source.main.weather" }]
        }),
        actor: "builder"
      }, storage, persistence);
      const v2 = (await createFoundryCodeBuild(
        appRoot, "runtime-config", { actor: "builder" }, storage, persistence, {}, undefined, sourceImportRegistry()
      )).build;
      assert.equal(v1.status, "succeeded", v1.diagnostics.map((item) => item.message).join("; "));
      assert.equal(v2.status, "succeeded", v2.diagnostics.map((item) => item.message).join("; "));
      const calls: Array<{ sourceId: string; url: string }> = [];
      const sourceHttpCaller = async (sourceId: string, request: { url: string }) => {
        calls.push({ sourceId, url: request.url });
        return {
          status: 200,
          headers: { "content-type": "application/json" },
          body: { city: request.url.split("=").at(-1), temperature: 31 }
        };
      };
      const first = await executeCodeBuildArtifact(
        appRoot,
        storage,
        persistence,
        {},
        v1,
        { entrypoint: "main.js", functionName: "ExternalFunctions.forecast", arguments: ["Shanghai"] },
        "operator",
        { sourceHttpCaller }
      );
      const second = await executeCodeBuildArtifact(
        appRoot,
        storage,
        persistence,
        {},
        v2,
        { entrypoint: "main.js", functionName: "default", arguments: ["Singapore"] },
        "operator",
        { sourceHttpCaller }
      );
      assert.equal(first.status, "succeeded", first.error ?? "");
      assert.equal(second.status, "succeeded", second.error ?? "");
      assert.deepEqual(first.output, { city: "Shanghai", temperature: 31 });
      assert.deepEqual(second.output, { city: "Singapore", temperature: 31 });
      assert.deepEqual(calls, [{
        sourceId: "weather",
        url: "https://weather.example.test/forecast?city=Shanghai"
      }, {
        sourceId: "weather",
        url: "https://weather.example.test/forecast?city=Singapore"
      }]);
    });
  });

  it("uses current and legacy TypeScript language-model clients through the governed model broker", async () => {
    await withTempAppRoot(async (appRoot) => {
      const persistence = createMemoryPlatformPersistence();
      const storage = { namespace: "code-artifact-language-models" };
      await saveFoundryCodeFile(appRoot, "runtime-config", {
        path: "main.ts",
        content: [
          'import OpenAI from "openai";',
          'import { Aliases } from "@osdk/functions";',
          'import { getFoundryToken, getOpenAiBaseUrl, createFetch } from "@osdk/language-models";',
          'import { Gpt41 } from "@foundry/languagemodelservice/models";',
          'import { GPT_4o } from "@foundry/models-api/language-models";',
          "export async function modern(prompt: string) {",
          "  const client = new OpenAI({",
          "    apiKey: await getFoundryToken({}),",
          "    baseURL: getOpenAiBaseUrl({}),",
          "    fetch: createFetch({})",
          "  });",
          "  const completion = await client.chat.completions.create({",
          '    model: Aliases.model("ChatModel").rid,',
          '    messages: [{ role: "user", content: prompt }]',
          "  });",
          '  return completion.choices[0]?.message.content ?? "";',
          "}",
          "export async function current(prompt: string) {",
          "  const result = await Gpt41.createChatCompletion({",
          '    messages: [{ role: "USER", content: prompt }]',
          "  });",
          '  return result.type === "ok" ? result.value.completion : result.error.name;',
          "}",
          "export async function legacy(prompt: string) {",
          "  const result = await GPT_4o.createChatCompletion({",
          '    messages: [{ role: "USER", contents: [{ text: prompt }] }]',
          "  });",
          '  return result.choices[0]?.message.content ?? "";',
          "}"
        ].join("\n"),
        actor: "builder"
      }, storage, persistence);
      await saveFoundryCodeFile(appRoot, "runtime-config", {
        path: "aliases.json",
        content: JSON.stringify({
          version: 1,
          models: [{
            key: "ChatModel",
            rid: "model-current"
          }, {
            key: "Gpt41",
            rid: "model-current"
          }, {
            key: "GPT_4o",
            rid: "model-legacy"
          }]
        }),
        actor: "builder"
      }, storage, persistence);
      const build = (await createFoundryCodeBuild(
        appRoot, "runtime-config", { actor: "builder" }, storage, persistence
      )).build;
      assert.equal(build.status, "succeeded", build.diagnostics.map((item) => item.message).join("; "));
      const calls: Array<{ modelId: string; prompt: string }> = [];
      const modelCaller = async (
        modelId: string,
        operation: "chat.completions.create" | "embeddings.create",
        request: Record<string, unknown>
      ) => {
        assert.equal(operation, "chat.completions.create");
        const messages = request.messages as Array<{ content?: string; contents?: Array<{ text?: string }> }>;
        const prompt = messages[0]?.content ?? messages[0]?.contents?.[0]?.text ?? "";
        calls.push({ modelId, prompt });
        return {
          id: "completion",
          object: "chat.completion",
          model: modelId,
          choices: [{
            index: 0,
            finish_reason: "stop",
            message: { role: "assistant", content: `${modelId}:${prompt}` }
          }]
        };
      };
      const execute = (functionName: string, prompt: string) => executeCodeBuildArtifact(
        appRoot,
        storage,
        persistence,
        {},
        build,
        { entrypoint: "main.js", functionName, arguments: [prompt] },
        "operator",
        { modelCaller }
      );
      const modern = await execute("modern", "one");
      const current = await execute("current", "two");
      const legacy = await execute("legacy", "three");
      assert.equal(modern.status, "succeeded", modern.error ?? "");
      assert.equal(current.status, "succeeded", current.error ?? "");
      assert.equal(legacy.status, "succeeded", legacy.error ?? "");
      assert.equal(modern.output, "model-current:one");
      assert.equal(current.output, "model-current:two");
      assert.equal(legacy.output, "model-legacy:three");
      assert.deepEqual(calls, [{
        modelId: "model-current",
        prompt: "one"
      }, {
        modelId: "model-current",
        prompt: "two"
      }, {
        modelId: "model-legacy",
        prompt: "three"
      }]);
    });
  });

  it("reads and stages Attachment and Media values through the isolated Function SDK", async () => {
    await withTempAppRoot(async (appRoot) => {
      const persistence = createMemoryPlatformPersistence();
      const storage = { namespace: "code-artifact-binary-values" };
      await saveFoundryCodeFile(appRoot, "runtime-config", {
        path: "main.ts",
        content: [
          'import { Attachments } from "@foundry/functions-api";',
          'import { uploadMedia } from "@osdk/functions";',
          "export async function main(attachment: any, media: any) {",
          "  const attachmentText = await (await attachment.readAsync()).text();",
          "  const mediaResponse = await media.fetchContents();",
          "  const mediaText = await mediaResponse.text();",
          "  const uploadedAttachment = await Attachments.uploadFile(",
          '    "combined.txt",',
          '    new Blob([attachmentText, ":", mediaText], { type: "text/plain" })',
          "  );",
          "  const uploadedMedia = await uploadMedia({}, {",
          '    data: new Blob([mediaText], { type: "text/plain" }),',
          '    fileName: "echo.txt"',
          "  });",
          "  return { attachmentText, mediaText, uploadedAttachment, uploadedMedia };",
          "}"
        ].join("\n"),
        actor: "builder"
      }, storage, persistence);
      const build = (await createFoundryCodeBuild(
        appRoot, "runtime-config", { actor: "builder" }, storage, persistence
      )).build;
      assert.equal(build.status, "succeeded", build.diagnostics.map((item) => item.message).join("; "));
      const execution = await executeCodeBuildArtifact(
        appRoot,
        storage,
        persistence,
        {},
        build,
        {
          entrypoint: "main.js",
          functionName: "main",
          arguments: [{
            kind: "attachment",
            id: "attachment-input"
          }, {
            kind: "media",
            id: "media-input"
          }]
        },
        "operator",
        {
          binaryResources: [{
            id: "attachment-input",
            kind: "attachment",
            fileName: "maintenance.txt",
            contentType: "text/plain",
            dataBase64: Buffer.from("maintenance").toString("base64")
          }, {
            id: "media-input",
            kind: "media",
            fileName: "note.txt",
            contentType: "text/plain",
            dataBase64: Buffer.from("complete").toString("base64")
          }]
        }
      );
      assert.equal(execution.status, "succeeded", execution.error ?? "");
      assert.deepEqual(execution.output, {
        attachmentText: "maintenance",
        mediaText: "complete",
        uploadedAttachment: {
          kind: "attachment",
          id: execution.binaryUploads?.[0]?.id
        },
        uploadedMedia: {
          kind: "media",
          id: execution.binaryUploads?.[1]?.id
        }
      });
      assert.deepEqual(execution.binaryUploads?.map((item) => ({
        kind: item.kind,
        fileName: item.fileName,
        contentType: item.contentType,
        text: Buffer.from(item.dataBase64, "base64").toString("utf8")
      })), [{
        kind: "attachment",
        fileName: "combined.txt",
        contentType: "text/plain",
        text: "maintenance:complete"
      }, {
        kind: "media",
        fileName: "echo.txt",
        contentType: "text/plain",
        text: "complete"
      }]);
    });
  });

  it("preserves official undefined and Ontology object-identifier semantics", async () => {
    await withTempAppRoot(async (appRoot) => {
      const persistence = createMemoryPlatformPersistence();
      const storage = { namespace: "code-artifact-object-semantics" };
      await saveFoundryCodeFile(appRoot, "runtime-config", {
        path: "main.ts",
        content: [
          'import { UserFacingError } from "@foundry/functions-api";',
          "export function fullName(employee: any): string {",
          "  if (!(employee.firstName && employee.lastName)) {",
          '    throw new UserFacingError("Cannot derive full name because either first or last name is undefined.");',
          "  }",
          "  return employee.firstName! + ' ' + employee.lastName!;",
          "}",
          "export function identities(first: any, second: any) {",
          "  return {",
          "    looseObjectEquality: first == second,",
          "    strictObjectEquality: first === second,",
          "    primaryPropertyEquality: first.employeeId === second.employeeId,",
          "    genericIdentityEquality:",
          "      first.typeId === second.typeId",
          "      && JSON.stringify(first.primaryKey) === JSON.stringify(second.primaryKey),",
          "    typeId: first.typeId,",
          "    primaryKey: first.primaryKey",
          "  };",
          "}"
        ].join("\n"),
        actor: "builder"
      }, storage, persistence);
      await saveFoundryCodeFile(appRoot, "runtime-config", {
        path: "resources.json",
        content: JSON.stringify({
          version: 1,
          objectTypes: [{ rid: "ri.ontology.main.object-type.employee" }]
        }),
        actor: "builder"
      }, storage, persistence);
      const build = (await createFoundryCodeBuild(
        appRoot,
        "runtime-config",
        { actor: "builder" },
        storage,
        persistence,
        {},
        ontologyImportRegistry()
      )).build;
      assert.equal(build.status, "succeeded", build.diagnostics.map((item) => item.message).join("; "));
      const complete = await executeCodeBuildArtifact(
        appRoot,
        storage,
        persistence,
        {},
        build,
        {
          entrypoint: "main.js",
          functionName: "fullName",
          arguments: [{
            $objectType: "employee",
            $primaryKey: "E-1",
            employeeId: "E-1",
            firstName: "Ada",
            lastName: "Lovelace"
          }]
        },
        "operator"
      );
      const missing = await executeCodeBuildArtifact(
        appRoot,
        storage,
        persistence,
        {},
        build,
        {
          entrypoint: "main.js",
          functionName: "fullName",
          arguments: [{
            $objectType: "employee",
            $primaryKey: "E-1",
            employeeId: "E-1",
            firstName: "Ada"
          }]
        },
        "operator"
      );
      const identifiers = await executeCodeBuildArtifact(
        appRoot,
        storage,
        persistence,
        {},
        build,
        {
          entrypoint: "main.js",
          functionName: "identities",
          arguments: [{
            $objectType: "employee",
            $primaryKey: "E-1",
            employeeId: "E-1"
          }, {
            $objectType: "employee",
            $primaryKey: "E-1",
            employeeId: "E-1"
          }]
        },
        "operator"
      );
      assert.equal(complete.status, "succeeded", complete.error ?? "");
      assert.equal(complete.output, "Ada Lovelace");
      assert.equal(missing.status, "failed");
      assert.match(missing.error ?? "", /either first or last name is undefined/);
      assert.equal(identifiers.status, "succeeded", identifiers.error ?? "");
      assert.deepEqual(identifiers.output, {
        looseObjectEquality: false,
        strictObjectEquality: false,
        primaryPropertyEquality: true,
        genericIdentityEquality: true,
        typeId: "employee",
        primaryKey: "E-1"
      });
    });
  });

  it("brokers governed capabilities through a network-disabled Node container", {
    skip: process.env.FOUNDRY_FUNCTIONS_CONTAINER_RUNTIME_TEST?.trim().toLowerCase() !== "true"
  }, async () => {
    await withTempAppRoot(async (appRoot) => {
      const persistence = createMemoryPlatformPersistence();
      const storage = { namespace: "code-artifact-container-brokers" };
      await saveFoundryCodeFile(appRoot, "runtime-config", {
        path: "main.ts",
        content: [
          'import OpenAI from "openai";',
          'import { Aliases } from "@osdk/functions";',
          'import { weatherApi } from "@foundry/external-systems/sources";',
          'import { Objects } from "@foundry/ontology-api";',
          "export async function main(city: string) {",
          "  const webhook = await weatherApi.webhooks.GetForecast.call({ city });",
          "  const source = await weatherApi.fetch(weatherApi.getHttpsConnection().url + '/status');",
          "  const model = await new OpenAI().chat.completions.create({",
          '    model: Aliases.model("ChatModel").rid,',
          '    messages: [{ role: "user", content: city }]',
          "  });",
          "  const aggregate = await Objects.search().employees()",
          "    .groupBy(employee => employee.brand.topValues())",
          "    .segmentBy(employee => employee.capacity.exactValues())",
          "    .sum(employee => employee.capacity);",
          "  return {",
          "    webhook: webhook.value.output,",
          "    source: await source.json(),",
          "    model: model.choices[0].message.content,",
          "    aggregate",
          "  };",
          "}"
        ].join("\n"),
        actor: "builder"
      }, storage, persistence);
      await saveFoundryCodeFile(appRoot, "runtime-config", {
        path: "resources.json",
        content: JSON.stringify({
          version: 1,
          sources: [{ rid: "ri.source.main.weather" }],
          objectTypes: [{ rid: "ri.ontology.main.object-type.employee" }]
        }),
        actor: "builder"
      }, storage, persistence);
      await saveFoundryCodeFile(appRoot, "runtime-config", {
        path: "aliases.json",
        content: JSON.stringify({
          version: 1,
          models: [{ key: "ChatModel", rid: "model-current" }]
        }),
        actor: "builder"
      }, storage, persistence);
      const build = (await createFoundryCodeBuild(
        appRoot,
        "runtime-config",
        { actor: "builder" },
        storage,
        persistence,
        {},
        ontologyImportRegistry(),
        sourceImportRegistry()
      )).build;
      assert.equal(build.status, "succeeded", build.diagnostics.map((item) => item.message).join("; "));
      assert.ok(build.artifact);
      const execution = await executeCodeBuildArtifact(
        appRoot,
        storage,
        persistence,
        {},
        build,
        {
          entrypoint: "main.js",
          functionName: "main",
          arguments: ["Shanghai"],
          timeoutMs: 60_000
        },
        "operator",
        {
          expectedArtifactSha256: build.artifact.sha256,
          webhookCaller: async (_webhookId, input) => ({
            type: "ok",
            value: { output: { city: input.city, forecast: "clear" } }
          }),
          sourceHttpCaller: async (_sourceId, request) => ({
            status: 200,
            headers: { "content-type": "application/json" },
            body: { url: request.url, ready: true }
          }),
          modelCaller: async (modelId, _operation, request) => ({
            id: "container-completion",
            object: "chat.completion",
            model: modelId,
            choices: [{
              index: 0,
              finish_reason: "stop",
              message: {
                role: "assistant",
                content: `hello:${(request.messages as Array<{ content: string }>)[0]?.content}`
              }
            }]
          }),
          objectAggregateCaller: async (objectTypeId, aggregation) => {
            assert.equal(objectTypeId, "employee");
            assert.deepEqual(aggregation, {
              groupBy: {
                kind: "values",
                propertyId: "brand",
                selection: "top"
              },
              segmentBy: {
                kind: "values",
                propertyId: "capacity",
                selection: "exact"
              },
              metric: {
                operation: "sum",
                propertyId: "capacity"
              },
              limit: 1000
            });
            return {
              ok: true,
              kind: "object_aggregation",
              objectTypeId,
              totalObjects: 2,
              buckets: [{
                key: "Airbus",
                objectCount: 2,
                metricValue: 300,
                segments: [{
                  key: 150,
                  objectCount: 2,
                  metricValue: 300
                }]
              }]
            };
          },
          functionRuntime: {
            isolation: "container",
            runtimeKind: "typescript_v2",
            deployment: "serverless",
            memoryMb: 512,
            snapshotMode: "default"
          }
        }
      );
      assert.equal(execution.status, "succeeded", execution.error ?? "");
      assert.deepEqual(execution.output, {
        webhook: { city: "Shanghai", forecast: "clear" },
        source: {
          url: "https://weather.example.test/status",
          ready: true
        },
        model: "hello:Shanghai",
        aggregate: {
          buckets: [{
            key: "Airbus",
            value: [{
              key: 150,
              value: 300
            }]
          }]
        }
      });
    });
  });

  it("brokers source and model calls through a network-disabled Python container", {
    skip: process.env.FOUNDRY_FUNCTIONS_CONTAINER_RUNTIME_TEST?.trim().toLowerCase() !== "true"
  }, async () => {
    await withTempAppRoot(async (appRoot) => {
      const persistence = createMemoryPlatformPersistence();
      const storage = { namespace: "code-artifact-python-container-brokers" };
      await saveFoundryCodeFile(appRoot, "runtime-config", {
        path: "main.py",
        content: [
          "from openai import OpenAI",
          "from functions.api import ThreeDimensionalAggregation, function",
          "from functions.aliases import model",
          "from functions.sources import get_source",
          "from foundry_sdk.v2.language_models import get_openai_base_url, get_foundry_token, get_http_client",
          "from ontology_sdk import FoundryClient",
          "from ontology_sdk.ontology.objects import Employee",
          "",
          "@function",
          "def main(city: str) -> dict:",
          '    source = get_source("weather")',
          '    response = source.get_https_connection().get_client().get(source.get_https_connection().url + "/status")',
          "    completion = OpenAI(",
          "        api_key=get_foundry_token(preview=True),",
          "        base_url=get_openai_base_url(preview=True),",
          "    ).chat.completions.create(",
          '        model=model("ChatModel").rid,',
          '        messages=[{"role": "user", "content": city}],',
          "    )",
          "    aggregate_result = (FoundryClient().ontology.objects.Employee",
          "        .group_by(Employee.object_type.brand.exact())",
          "        .group_by(Employee.object_type.capacity.exact())",
          "        .sum(Employee.object_type.capacity)",
          "        .compute())",
          "    aggregate = ThreeDimensionalAggregation.from_osdk(aggregate_result, 'brand', 'capacity')",
          "    return {",
          '        "source": response.json(),',
          '        "model": completion.choices[0].message.content,',
          '        "aggregate": aggregate,',
          "    }"
        ].join("\n"),
        actor: "builder"
      }, storage, persistence);
      await saveFoundryCodeFile(appRoot, "runtime-config", {
        path: "resources.json",
        content: JSON.stringify({
          version: 1,
          sources: [{ rid: "ri.source.main.weather" }],
          objectTypes: [{ rid: "ri.ontology.main.object-type.employee" }]
        }),
        actor: "builder"
      }, storage, persistence);
      await saveFoundryCodeFile(appRoot, "runtime-config", {
        path: "aliases.json",
        content: JSON.stringify({
          version: 1,
          models: [{ key: "ChatModel", rid: "model-current" }],
          sources: [{ key: "weather", rid: "ri.source.main.weather" }]
        }),
        actor: "builder"
      }, storage, persistence);
      const build = (await createFoundryCodeBuild(
        appRoot,
        "runtime-config",
        { actor: "builder" },
        storage,
        persistence,
        {},
        ontologyImportRegistry(),
        sourceImportRegistry()
      )).build;
      assert.equal(build.status, "succeeded", build.diagnostics.map((item) => item.message).join("; "));
      assert.ok(build.artifact);
      const execution = await executeCodeBuildArtifact(
        appRoot,
        storage,
        persistence,
        {},
        build,
        {
          entrypoint: "main.py",
          functionName: "main",
          arguments: ["Singapore"],
          timeoutMs: 60_000
        },
        "operator",
        {
          expectedArtifactSha256: build.artifact.sha256,
          sourceHttpCaller: async (_sourceId, request) => ({
            status: 200,
            headers: { "content-type": "application/json" },
            body: { url: request.url, ready: true }
          }),
          modelCaller: async (modelId, _operation, request) => ({
            id: "python-container-completion",
            object: "chat.completion",
            model: modelId,
            choices: [{
              index: 0,
              finish_reason: "stop",
              message: {
                role: "assistant",
                content: `hello:${(request.messages as Array<{ content: string }>)[0]?.content}`
              }
            }]
          }),
          objectAggregateCaller: async (objectTypeId, aggregation) => {
            assert.equal(objectTypeId, "employee");
            assert.deepEqual(aggregation, {
              groupBy: {
                kind: "values",
                propertyId: "brand",
                selection: "exact"
              },
              segmentBy: {
                kind: "values",
                propertyId: "capacity",
                selection: "exact"
              },
              metric: {
                operation: "sum",
                propertyId: "capacity"
              },
              limit: 1000
            });
            return {
              ok: true,
              kind: "object_aggregation",
              objectTypeId,
              totalObjects: 2,
              buckets: [{
                key: "Airbus",
                objectCount: 2,
                metricValue: 300,
                segments: [{
                  key: 150,
                  objectCount: 2,
                  metricValue: 300
                }]
              }]
            };
          },
          functionRuntime: {
            isolation: "container",
            runtimeKind: "python",
            deployment: "serverless",
            memoryMb: 512,
            snapshotMode: "default"
          }
        }
      );
      assert.equal(execution.status, "succeeded", execution.error ?? "");
      assert.deepEqual(execution.output, {
        source: {
          url: "https://weather.example.test/status",
          ready: true
        },
        model: "hello:Singapore",
        aggregate: {
          buckets: [{
            key: "Airbus",
            buckets: [{
              key: 150,
              value: 300
            }]
          }]
        }
      });
    });
  });

  it("stages TypeScript v2 writes with invocation-local read-after-write", async () => {
    await withTempAppRoot(async (appRoot) => {
      const persistence = createMemoryPlatformPersistence();
      const storage = { namespace: "code-artifact-staged-writes" };
      await saveFoundryCodeFile(appRoot, "runtime-config", {
        path: "main.ts",
        content: [
          'import { Edits } from "@osdk/functions";',
          'import { WriteableClient } from "@osdk/functions/experimental";',
          "type Employee = { employeeId: string; active: boolean };",
          "type Changes = Edits.Object<Employee>;",
          'const Employee = { $apiName: "Employee" };',
          "export default async function createAndRead(client: WriteableClient<Changes>, employeeId: string) {",
          "  await client.create(Employee, { employeeId, active: false });",
          "  const created = await client(Employee).get(employeeId);",
          "  await client.update(created, { active: true });",
          "  const updated = await client(Employee).get(employeeId);",
          "  return { employeeId: updated.employeeId, active: updated.active };",
          "}"
        ].join("\n"),
        actor: "builder"
      }, storage, persistence);
      await saveFoundryCodeFile(appRoot, "runtime-config", {
        path: "resources.json",
        content: JSON.stringify({
          version: 1,
          objectTypes: [{ rid: "ri.ontology.main.object-type.employee" }]
        }),
        actor: "builder"
      }, storage, persistence);
      const build = (await createFoundryCodeBuild(
        appRoot,
        "runtime-config",
        { actor: "builder" },
        storage,
        persistence,
        {},
        ontologyImportRegistry()
      )).build;
      assert.ok(build.artifact);
      assert.deepEqual(build.artifact.stagedWrites, [{
        entrypoint: "main.js",
        functionName: "createAndRead",
        runtime: "typescript_v2",
        editedObjectTypes: ["Employee"]
      }]);

      const execution = await executeCodeBuildArtifact(
        appRoot,
        storage,
        persistence,
        {},
        build,
        {
          entrypoint: "main.js",
          functionName: "default",
          arguments: ["employee-1"],
          timeoutMs: 5_000
        },
        "operator"
      );
      assert.equal(execution.status, "succeeded", execution.error ?? "");
      assert.deepEqual(execution.output, { employeeId: "employee-1", active: true });
      assert.deepEqual(execution.stagedEdits, [{
        id: "edit-1",
        kind: "create_object",
        objectTypeId: "Employee",
        objectId: "employee-1",
        properties: { employeeId: "employee-1", active: false }
      }, {
        id: "edit-2",
        kind: "update_object",
        objectTypeId: "Employee",
        objectId: "employee-1",
        properties: { active: true }
      }]);
      if (process.env.FOUNDRY_FUNCTIONS_CONTAINER_RUNTIME_TEST?.trim().toLowerCase() === "true") {
        const containerExecution = await executeCodeBuildArtifact(
          appRoot,
          storage,
          persistence,
          {},
          build,
          {
            entrypoint: "main.js",
            functionName: "default",
            arguments: ["employee-2"],
            timeoutMs: 30_000
          },
          "operator",
          {
            expectedArtifactSha256: build.artifact.sha256,
            functionRuntime: {
              isolation: "container",
              runtimeKind: "typescript_v2",
              deployment: "serverless",
              memoryMb: 512
            }
          }
        );
        assert.equal(containerExecution.status, "succeeded", containerExecution.error ?? "");
        assert.deepEqual(containerExecution.output, { employeeId: "employee-2", active: true });
        assert.equal(containerExecution.stagedEdits?.length, 2);
      }
    });
  });

  it("streams TypeScript v2 and Python chunks through the isolated worker protocol", async () => {
    await withTempAppRoot(async (appRoot) => {
      const persistence = createMemoryPlatformPersistence();
      const storage = { namespace: "code-artifact-streaming-functions" };
      await saveFoundryCodeFile(appRoot, "runtime-config", {
        path: "stream.ts",
        content: [
          "export async function* numbers(input: { count: number }) {",
          "  for (let index = 0; index < input.count; index += 1) yield index;",
          "}"
        ].join("\n"),
        actor: "builder"
      }, storage, persistence);
      await saveFoundryCodeFile(appRoot, "runtime-config", {
        path: "stream.py",
        content: [
          "def numbers(input_value):",
          "    for index in range(input_value['count']):",
          "        yield index"
        ].join("\n"),
        actor: "builder"
      }, storage, persistence);
      const build = (await createFoundryCodeBuild(
        appRoot, "runtime-config", { actor: "builder" }, storage, persistence
      )).build;
      const typescriptChunks: unknown[] = [];
      const pythonChunks: unknown[] = [];

      const typescript = await executeCodeBuildArtifact(
        appRoot,
        storage,
        persistence,
        {},
        build,
        {
          entrypoint: "stream.js",
          functionName: "numbers",
          input: { count: 3 },
          streaming: true
        },
        "operator",
        { onStreamChunk: async (value) => { typescriptChunks.push(value); } }
      );
      const python = await executeCodeBuildArtifact(
        appRoot,
        storage,
        persistence,
        {},
        build,
        {
          entrypoint: "stream.py",
          functionName: "numbers",
          input: { count: 2 },
          streaming: true
        },
        "operator",
        { onStreamChunk: async (value) => { pythonChunks.push(value); } }
      );

      assert.deepEqual(typescriptChunks, [0, 1, 2]);
      assert.deepEqual(typescript.output, [0, 1, 2]);
      assert.equal(typescript.streamed, true);
      assert.equal(typescript.streamChunkCount, 3);
      assert.deepEqual(pythonChunks, [0, 1]);
      assert.deepEqual(python.output, [0, 1]);
      assert.equal(python.streamed, true);
      assert.equal(python.streamChunkCount, 2);
    });
  });

  it("fails closed and publishes no artifact when compilation fails", async () => {
    await withTempAppRoot(async (appRoot) => {
      const persistence = createMemoryPlatformPersistence();
      const storage = { namespace: "code-artifact-invalid" };
      await saveFoundryCodeFile(appRoot, "runtime-config", {
        path: "invalid.json",
        content: "{\"missing\":",
        actor: "builder"
      }, storage, persistence);

      const { build } = await createFoundryCodeBuild(
        appRoot, "runtime-config", { actor: "builder" }, storage, persistence
      );

      assert.equal(build.status, "failed");
      assert.equal(build.artifact, undefined);
      assert.ok(build.diagnostics.some((diagnostic) => diagnostic.path === "invalid.json"));
    });
  });

  it("fails a build with runtime NPM dependencies when package-lock.json is absent", async () => {
    const result = await publishCodeBuildArtifact("", {}, "repo", "main", [{
      repoId: "repo",
      path: "package.json",
      language: "json",
      content: JSON.stringify({ dependencies: { "is-number": "7.0.0" } }),
      size: 43,
      modifiedAt: "2026-07-28T00:00:00.000Z"
    }], {
      delete: async () => false,
      list: async () => [],
      read: async () => Buffer.alloc(0),
      stream: async function* () { yield Buffer.alloc(0); },
      write: async () => {
        throw new Error("artifact must not be written");
      }
    });

    assert.equal(result.artifact, undefined);
    assert.ok(result.diagnostics.some((diagnostic) =>
      diagnostic.message.includes("require a committed package-lock.json")
    ));
  });

  it("rejects an artifact whose stored bytes no longer match the published digest", async () => {
    let stored = Buffer.alloc(0);
    const blobStore = {
      delete: async () => false,
      list: async () => [],
      read: async () => stored,
      stream: async function* () { yield stored; },
      write: async ({ content }: { content: Buffer }) => {
        stored = Buffer.from(content);
        return {
          backend: "local-fs" as const,
          blobRef: "local://platform-blobs/test/code-build-artifacts/artifact",
          metadata: {},
          sha256: createHash("sha256").update(content).digest("hex"),
          sizeBytes: content.length
        };
      }
    };
    const result = await publishCodeBuildArtifact("", {}, "repo", "main", [{
      repoId: "repo",
      path: "main.js",
      language: "javascript",
      content: "exports.main = value => value;\n",
      size: 31,
      modifiedAt: "2026-07-25T00:00:00.000Z"
    }], blobStore);
    assert.ok(result.artifact);
    stored[stored.length - 1] ^= 1;
    await assert.rejects(
      readVerifiedCodeBuildBundle(result.artifact, blobStore),
      /integrity verification failed/
    );
  });

  it(
    "fails closed when a Function requests an unconfigured container runtime",
    {
      skip: process.env.FOUNDRY_FUNCTIONS_CONTAINER_RUNTIME_ENABLED?.trim().toLowerCase() === "true"
    },
    async () => {
      await withTempAppRoot(async (appRoot) => {
        const persistence = createMemoryPlatformPersistence();
        const storage = { namespace: "code-artifact-container-disabled" };
        await saveFoundryCodeFile(appRoot, "runtime-config", {
          path: "main.ts",
          content: "export function main() { return 42; }\n",
          actor: "builder"
        }, storage, persistence);
        const { build } = await createFoundryCodeBuild(
          appRoot, "runtime-config", { actor: "builder" }, storage, persistence
        );

        await assert.rejects(
          executeCodeBuildArtifact(
            appRoot,
            storage,
            persistence,
            {},
            build,
            { entrypoint: "main.js", input: {}, timeoutMs: 60_000 },
            "operator",
            {
              functionRuntime: {
                isolation: "container",
                runtimeKind: "typescript_v2",
                deployment: "serverless",
                memoryMb: 1_024,
                snapshotMode: "default"
              }
            }
          ),
          /container runtime is disabled/
        );
      });
    }
  );

  it(
    "executes a multi-file TypeScript Function in the hardened container runtime",
    {
      skip: process.env.FOUNDRY_FUNCTIONS_CONTAINER_RUNTIME_TEST?.trim().toLowerCase() !== "true"
    },
    async () => {
      await withTempAppRoot(async (appRoot) => {
        const persistence = createMemoryPlatformPersistence();
        const storage = { namespace: "code-artifact-container-runtime" };
        await saveFoundryCodeFile(appRoot, "runtime-config", {
          path: "math.ts",
          content: "export const double = (value: number) => value * 2;\n",
          actor: "builder"
        }, storage, persistence);
        await saveFoundryCodeFile(appRoot, "runtime-config", {
          path: "main.ts",
          content: [
            "import { double } from './math';",
            "export function main(input: { value: number }) {",
            "  console.log('container function executed');",
            "  return { doubled: double(input.value) };",
            "}",
            "export async function* stream(input: { values: number[] }) {",
            "  for (const value of input.values) yield double(value);",
            "}",
            ""
          ].join("\n"),
          actor: "builder"
        }, storage, persistence);
        const { build } = await createFoundryCodeBuild(
          appRoot, "runtime-config", { actor: "builder" }, storage, persistence
        );
        assert.ok(build.artifact);

        const execution = await executeCodeBuildArtifact(
          appRoot,
          storage,
          persistence,
          {},
          build,
          { entrypoint: "main.js", input: { value: 21 }, timeoutMs: 60_000 },
          "operator",
          {
            expectedArtifactSha256: build.artifact.sha256,
            functionRuntime: {
              isolation: "container",
              runtimeKind: "typescript_v2",
              deployment: "serverless",
              memoryMb: 512,
              snapshotMode: "default"
            }
          }
        );

        assert.equal(execution.status, "succeeded", execution.error ?? "");
        assert.deepEqual(execution.output, { doubled: 42 });
        assert.ok(execution.logs.includes("container function executed"));
        assert.ok(execution.logs.includes("Worker completed in a hardened container."));

        const chunks: unknown[] = [];
        const streamed = await executeCodeBuildArtifact(
          appRoot,
          storage,
          persistence,
          {},
          build,
          {
            entrypoint: "main.js",
            functionName: "stream",
            input: { values: [2, 4, 8] },
            timeoutMs: 60_000,
            streaming: true
          },
          "operator",
          {
            expectedArtifactSha256: build.artifact.sha256,
            functionRuntime: {
              isolation: "container",
              runtimeKind: "typescript_v2",
              deployment: "serverless",
              memoryMb: 512,
              snapshotMode: "default"
            },
            onStreamChunk: async (value, index) => {
              assert.equal(index, chunks.length);
              chunks.push(value);
              await Promise.resolve();
            }
          }
        );
        assert.deepEqual(chunks, [4, 8, 16]);
        assert.deepEqual(streamed.output, chunks);
        assert.equal(streamed.streamed, true);
        assert.equal(streamed.streamChunkCount, 3);
      });
    }
  );

  it(
    "executes a multi-file Python Function in the hardened container runtime",
    {
      skip: process.env.FOUNDRY_FUNCTIONS_CONTAINER_RUNTIME_TEST?.trim().toLowerCase() !== "true"
    },
    async () => {
      await withTempAppRoot(async (appRoot) => {
        const persistence = createMemoryPlatformPersistence();
        const storage = { namespace: "code-artifact-python-container-runtime" };
        await saveFoundryCodeFile(appRoot, "runtime-config", {
          path: "math_helper.py",
          content: "def double(value):\n    return value * 2\n",
          actor: "builder"
        }, storage, persistence);
        await saveFoundryCodeFile(appRoot, "runtime-config", {
          path: "main.py",
          content: [
            "from math_helper import double",
            "from ontology_sdk import FoundryClient",
            "def main(input):",
            "    print('python container function executed')",
            "    return {'doubled': double(input['value'])}",
            "def stream(input):",
            "    for value in input['values']:",
            "        yield double(value)",
            "def edit(input):",
            "    edits = FoundryClient().ontology.edits()",
            "    employee = edits.objects.Employee.edit(input['employee'])",
            "    employee.last_name = input['last_name']",
            "    return edits.get_edits()",
            ""
          ].join("\n"),
          actor: "builder"
        }, storage, persistence);
        const { build } = await createFoundryCodeBuild(
          appRoot, "runtime-config", { actor: "builder" }, storage, persistence
        );
        assert.ok(build.artifact);

        const execution = await executeCodeBuildArtifact(
          appRoot,
          storage,
          persistence,
          {},
          build,
          { entrypoint: "main.py", input: { value: 21 }, timeoutMs: 60_000 },
          "operator",
          {
            expectedArtifactSha256: build.artifact.sha256,
            functionRuntime: {
              isolation: "container",
              runtimeKind: "python",
              deployment: "serverless",
              memoryMb: 512,
              snapshotMode: "default"
            }
          }
        );

        assert.equal(execution.status, "succeeded", execution.error ?? "");
        assert.deepEqual(execution.output, { doubled: 42 });
        assert.ok(execution.logs.includes("python container function executed"));
        assert.ok(execution.logs.includes("Worker completed in a hardened container."));

        const chunks: unknown[] = [];
        const streamed = await executeCodeBuildArtifact(
          appRoot,
          storage,
          persistence,
          {},
          build,
          {
            entrypoint: "main.py",
            functionName: "stream",
            input: { values: [3, 6, 9] },
            timeoutMs: 60_000,
            streaming: true
          },
          "operator",
          {
            expectedArtifactSha256: build.artifact.sha256,
            functionRuntime: {
              isolation: "container",
              runtimeKind: "python",
              deployment: "serverless",
              memoryMb: 512,
              snapshotMode: "default"
            },
            onStreamChunk: async (value, index) => {
              assert.equal(index, chunks.length);
              chunks.push(value);
              await Promise.resolve();
            }
          }
        );
        assert.deepEqual(chunks, [6, 12, 18]);
        assert.deepEqual(streamed.output, chunks);
        assert.equal(streamed.streamed, true);
        assert.equal(streamed.streamChunkCount, 3);

        const edited = await executeCodeBuildArtifact(
          appRoot,
          storage,
          persistence,
          {},
          build,
          {
            entrypoint: "main.py",
            functionName: "edit",
            input: {
              employee: { objectTypeId: "Employee", objectId: "employee-1" },
              last_name: "Lovelace"
            },
            timeoutMs: 60_000
          },
          "operator",
          {
            expectedArtifactSha256: build.artifact.sha256,
            functionRuntime: {
              isolation: "container",
              runtimeKind: "python",
              deployment: "serverless",
              memoryMb: 512,
              snapshotMode: "default"
            }
          }
        );
        assert.deepEqual(edited.output, [{
          id: "edit-1",
          kind: "update_object",
          objectTypeId: "Employee",
          objectId: "employee-1",
          properties: { last_name: "Lovelace" }
        }]);
      });
    }
  );

  it(
    "hydrates Python Ontology objects and ObjectSets in the hardened container runtime",
    {
      skip: process.env.FOUNDRY_FUNCTIONS_CONTAINER_RUNTIME_TEST?.trim().toLowerCase() !== "true"
    },
    async () => {
      await withTempAppRoot(async (appRoot) => {
        const persistence = createMemoryPlatformPersistence();
        const storage = { namespace: "code-artifact-python-object-runtime" };
        await saveFoundryCodeFile(appRoot, "runtime-config", {
          path: "main.py",
          content: [
            "from functions.api import function",
            "from ontology_sdk.ontology.objects import Employee",
            "from ontology_sdk.ontology.object_sets import EmployeeObjectSet",
            "@function",
            "def describe(employee: Employee) -> str:",
            "    return f'{employee.brand}:{employee.capacity}'",
            "@function",
            "def columns(selected: EmployeeObjectSet) -> dict[Employee, int]:",
            "    return {employee: 10 for employee in selected}",
            "@function",
            "def capacity(selected: EmployeeObjectSet) -> int:",
            "    return selected.to_dataframe()['capacity'].sum()",
            ""
          ].join("\n"),
          actor: "builder"
        }, storage, persistence);
        await saveFoundryCodeFile(appRoot, "runtime-config", {
          path: "resources.json",
          content: JSON.stringify({
            version: 1,
            objectTypes: [{ rid: "ri.ontology.main.object-type.employee" }]
          }),
          actor: "builder"
        }, storage, persistence);
        const build = (await createFoundryCodeBuild(
          appRoot,
          "runtime-config",
          { actor: "builder" },
          storage,
          persistence,
          {},
          ontologyImportRegistry()
        )).build;
        assert.ok(build.artifact);
        const runtime = {
          isolation: "container" as const,
          runtimeKind: "python" as const,
          deployment: "serverless" as const,
          memoryMb: 512,
          snapshotMode: "default" as const
        };
        const records = [{
          objectTypeId: "employee",
          objectId: "employee-1",
          properties: { brand: "Airbus", capacity: 120 }
        }, {
          objectTypeId: "employee",
          objectId: "employee-2",
          properties: { brand: "Boeing", capacity: 180 }
        }];
        const describe = await executeCodeBuildArtifact(
          appRoot, storage, persistence, {}, build,
          {
            entrypoint: "main.py",
            functionName: "describe",
            input: {},
            arguments: [records[0]],
            timeoutMs: 60_000
          },
          "operator",
          { expectedArtifactSha256: build.artifact.sha256, functionRuntime: runtime }
        );
        assert.equal(describe.status, "succeeded", describe.error ?? "");
        assert.equal(describe.output, "Airbus:120");

        const columns = await executeCodeBuildArtifact(
          appRoot, storage, persistence, {}, build,
          {
            entrypoint: "main.py",
            functionName: "columns",
            input: {},
            arguments: [records],
            timeoutMs: 60_000
          },
          "operator",
          { expectedArtifactSha256: build.artifact.sha256, functionRuntime: runtime }
        );
        assert.equal(columns.status, "succeeded", columns.error ?? "");
        assert.deepEqual(columns.output, { "employee-1": 10, "employee-2": 10 });

        const capacity = await executeCodeBuildArtifact(
          appRoot, storage, persistence, {}, build,
          {
            entrypoint: "main.py",
            functionName: "capacity",
            input: {},
            arguments: [records],
            timeoutMs: 60_000
          },
          "operator",
          { expectedArtifactSha256: build.artifact.sha256, functionRuntime: runtime }
        );
        assert.equal(capacity.status, "succeeded", capacity.error ?? "");
        assert.equal(capacity.output, 300);
      });
    }
  );

  it(
    "locks, bundles, and executes an NPM dependency without runtime network access",
    {
      skip: process.env.FOUNDRY_FUNCTIONS_NPM_BUNDLE_TEST?.trim().toLowerCase() !== "true"
    },
    async () => {
      await withTempAppRoot(async (appRoot) => {
        const persistence = createMemoryPlatformPersistence();
        const storage = { namespace: "code-artifact-npm-container-runtime" };
        const packageJson = {
          name: "function-dependency-test",
          version: "1.0.0",
          dependencies: { "is-number": "7.0.0" }
        };
        const packageLock = {
          name: "function-dependency-test",
          version: "1.0.0",
          lockfileVersion: 3,
          requires: true,
          packages: {
            "": {
              name: "function-dependency-test",
              version: "1.0.0",
              dependencies: { "is-number": "7.0.0" }
            },
            "node_modules/is-number": {
              version: "7.0.0",
              resolved: "https://registry.npmjs.org/is-number/-/is-number-7.0.0.tgz",
              integrity: "sha512-41Cifkg6e8TylSpdtTpeLVMqvSBEVzTttHvERD741+pnZ8ANv0004MRL43QKPDlK9cGvNp6NZWZUBlbGXYxxng==",
              engines: { node: ">=0.12.0" }
            }
          }
        };
        await saveFoundryCodeFile(appRoot, "runtime-config", {
          path: "package.json",
          content: JSON.stringify(packageJson, null, 2),
          actor: "builder"
        }, storage, persistence);
        await saveFoundryCodeFile(appRoot, "runtime-config", {
          path: "package-lock.json",
          content: JSON.stringify(packageLock, null, 2),
          actor: "builder"
        }, storage, persistence);
        await saveFoundryCodeFile(appRoot, "runtime-config", {
          path: "main.ts",
          content: [
            "const isNumber = require('is-number');",
            "export function main(input: { value: unknown }) {",
            "  return { numeric: isNumber(input.value) };",
            "}",
            ""
          ].join("\n"),
          actor: "builder"
        }, storage, persistence);
        const { build } = await createFoundryCodeBuild(
          appRoot, "runtime-config", { actor: "builder" }, storage, persistence
        );
        assert.equal(build.status, "succeeded", build.diagnostics.map((value) => value.message).join("; "));
        assert.ok(build.artifact);
        assert.equal(build.artifact.npmDependencies?.packageCount, 1);
        assert.equal(build.artifact.npmDependencies?.installScripts, false);
        assert.match(build.artifact.npmDependencies?.lockSha256 ?? "", /^[a-f0-9]{64}$/);

        const execution = await executeCodeBuildArtifact(
          appRoot,
          storage,
          persistence,
          {},
          build,
          { entrypoint: "main.js", input: { value: "42" }, timeoutMs: 60_000 },
          "operator",
          {
            expectedArtifactSha256: build.artifact.sha256,
            functionRuntime: {
              isolation: "container",
              runtimeKind: "typescript_v2",
              deployment: "serverless",
              memoryMb: 512,
              snapshotMode: "default"
            }
          }
        );

        assert.equal(execution.status, "succeeded", execution.error ?? "");
        assert.deepEqual(execution.output, { numeric: true });
      });
    }
  );
});
