import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import { createDockerFunctionDeploymentReplicaRuntime } from "./function_deployment_worker_docker_runtime.js";
import { codeBuildBuiltinPackageFiles } from "../../code/build/code_build_builtin_packages.js";
import { generatedOntologyApi } from "../../code/imports/code_build_ontology_imports.js";
import type {
  CodeBuildAliases,
  CodeBuildOntologyImports,
  CodeBuildSourceImports,
  CodeFile
} from "#shared/code";

const enabled = process.env.FOUNDRY_FUNCTIONS_DOCKER_INTEGRATION === "true";

describe("Docker Functions deployment replica runtime", { skip: !enabled }, () => {
  it("keeps TypeScript/Node module state warm across requests", async () => {
    const workspace = await mkdtemp(join(tmpdir(), "functions-node-integration-"));
    const source = [
        '"use strict";',
        "let count = 0;",
        "exports.main = async input => ({ count: ++count, input, token: process.env.RUNTIME_TOKEN });",
        "exports.stream = async function* (input) {",
        "  for (const value of input.values) yield { value, token: process.env.RUNTIME_TOKEN };",
        "};",
        "exports.platform = async (client, value) => client.request('/api/echo', {",
        "  method: 'POST', headers: {'content-type':'application/json'}, body: JSON.stringify({value})",
        "});",
        "exports.broker = async () => {",
        "  const sources = require('@foundry/external-systems/sources');",
        "  const { getSource, getFetch } = require('@palantir/functions-sources');",
        "  const models = require('@foundry/languagemodelservice/models');",
        "  const webhook = await sources.weather.webhooks.forecast.call({city:'Singapore'});",
        "  const source = await getSource('weather');",
        "  const response = await (await getFetch(source))('https://weather.example.test/current');",
        "  const model = await models.chat.createChatCompletion({messages:[{role:'user',content:'forecast'}]});",
        "  return {webhook, source:await response.json(), model};",
        "};",
        "exports.aggregation = async () => {",
        "  const { Objects } = require('@foundry/ontology-api');",
        "  const result = await Objects.search().expenses()",
        "    .groupBy(expense => expense.departmentName.topValues())",
        "    .segmentBy(expense => expense.date.byMonths())",
        "    .sum(expense => expense.amount);",
        "  return { buckets: result.buckets.map(bucket => ({",
        "    key: bucket.key,",
        "    value: [...bucket.value, {key:{min:'2026-02-01',max:'2026-03-01'},value:bucket.value.at(-1).value}]",
        "  })) };",
        "};",
        "exports.ontologyReads = async () => {",
        "  const ontology = require('@foundry/ontology-api');",
        "  const expenses = await ontology.Objects.search().expenses().allAsync();",
        "  const expense = ontology.$wrapInput({objectTypeId:'expense',objectId:'expense-one',properties:{departmentName:'Operations'}});",
        "  const department = await expense.department.getAsync();",
        "  return {expenses, department};",
        "};"
      ].join("\n");
    await writeFile(join(workspace, "index.js"), source);
    const aliases = functionBrokerAliases();
    const sourceImports = functionBrokerSourceImports();
    for (const file of codeBuildBuiltinPackageFiles(
      [codeFile("index.js", source)],
      functionBrokerOntologyImports(),
      aliases,
      sourceImports
    )) {
      const target = join(workspace, ...file.path.split("/"));
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, file.content);
    }
    const ontologyApiTarget = join(workspace, "node_modules", "@foundry", "ontology-api", "index.js");
    await mkdir(dirname(ontologyApiTarget), { recursive: true });
    await writeFile(ontologyApiTarget, generatedOntologyApi(functionBrokerOntologyImports()));
    const runtime = createDockerFunctionDeploymentReplicaRuntime({
      nodeImage: requiredEnvironment("FOUNDRY_FUNCTIONS_NODE_IMAGE")
    });
    const replica = await runtime.start({
      replicaId: "node-integration",
      deploymentId: "node-integration",
      runtimeKind: "typescript_v2",
      entrypoints: ["index.js"],
      workspace,
      cpuCores: 0.25,
      gpuCount: 0,
      memoryMb: 512,
      environment: { RUNTIME_TOKEN: "tenant-secret" }
    });
    const brokerCalls: Array<Record<string, unknown>> = [];
    const platformServer = createServer((request, response) => {
      assert.equal(request.headers.authorization, "Bearer short-lived-function-token");
      let raw = "";
      request.setEncoding("utf8");
      request.on("data", (chunk) => { raw += chunk; });
      request.on("end", () => {
        response.setHeader("content-type", "application/json");
        if (request.url === "/api/v1/logic/runtime-broker") {
          const body = JSON.parse(raw) as Record<string, unknown>;
          brokerCalls.push(body);
          const value = body.kind === "webhook"
            ? { type: "ok", value: { output: { accepted: true }, statusCode: 200 } }
            : body.kind === "sourceHttp"
              ? { status: 200, headers: {}, body: { temperature: 31 } }
              : body.kind === "objectQuery"
                ? {
                    ok: true,
                    kind: "object_query",
                    items: [{ objectTypeId: "expense", objectId: "expense-one", properties: { departmentName: "Operations" } }],
                    page: { limit: 100, nextCursor: null }
                  }
                : body.kind === "objectTraverse"
                  ? {
                      ok: true,
                      kind: "object_link_traversal",
                      records: [{ objectTypeId: "department", objectId: "department-one", properties: { name: "Operations" } }]
                    }
                  : body.kind === "objectAggregate"
                ? {
                    ok: true,
                    kind: "object_aggregation",
                    objectTypeId: "expense",
                    totalObjects: 2,
                    buckets: [{
                      key: "Operations",
                      objectCount: 2,
                      metricValue: 250,
                      segments: [{
                        key: "2026-01-01",
                        objectCount: 2,
                        metricValue: 250
                      }]
                    }]
                  }
              : {
                  choices: [{ message: { content: "sunny" } }]
                };
          response.end(JSON.stringify({ ok: true, value }));
          return;
        }
        response.end(JSON.stringify({ ok: true, received: JSON.parse(raw) }));
      });
    });
    await new Promise<void>((resolve, reject) => {
      platformServer.once("error", reject);
      platformServer.listen(0, "0.0.0.0", resolve);
    });
    try {
      assert.equal(await replica.health(), true);
      const first = await replica.execute(execution("index.js", { value: 1 }));
      const second = await replica.execute(execution("index.js", { value: 2 }));
      assert.deepEqual(first.output, { count: 1, input: { value: 1 }, token: "tenant-secret" });
      assert.deepEqual(second.output, { count: 2, input: { value: 2 }, token: "tenant-secret" });
      const chunks: unknown[] = [];
      const streamed = await replica.execute({
        ...execution("index.js", { values: [2, 4, 8] }),
        functionName: "stream",
        streaming: true,
        onStreamChunk: async (value, index) => {
          assert.equal(index, chunks.length);
          chunks.push(value);
          await Promise.resolve();
        }
      });
      assert.deepEqual(chunks, [
        { value: 2, token: "tenant-secret" },
        { value: 4, token: "tenant-secret" },
        { value: 8, token: "tenant-secret" }
      ]);
      assert.deepEqual(streamed.output, chunks);
      assert.equal(streamed.streamed, true);
      assert.equal(streamed.streamChunkCount, 3);
      const port = (platformServer.address() as AddressInfo).port;
      const platform = await replica.execute({
        ...execution("index.js", {}),
        functionName: "platform",
        arguments: ["hello"],
        platformClient: {
          baseUrl: `http://host.docker.internal:${port}`,
          accessToken: "short-lived-function-token",
          scopes: ["api:functions-read"]
        }
      });
      assert.deepEqual(platform.output, {
        ok: true,
        received: { value: "hello" }
      });
      const brokered = await replica.execute({
        ...execution("index.js", {}),
        functionName: "broker",
        arguments: [],
        brokerClient: {
          baseUrl: `http://host.docker.internal:${port}`,
          accessToken: "short-lived-function-token",
          functionId: "function.weather",
          buildId: "integration-build",
          artifactSha256: "a".repeat(64)
        }
      });
      assert.deepEqual(brokered.output, {
        webhook: { type: "ok", value: { output: { accepted: true }, statusCode: 200 } },
        source: { temperature: 31 },
        model: { type: "ok", value: { completion: "sunny" } }
      });
      assert.deepEqual(brokerCalls.map((call) => call.kind), ["webhook", "sourceHttp", "model"]);
      assert.equal(brokerCalls.every((call) =>
        call.functionId === "function.weather"
        && call.buildId === "integration-build"
        && call.artifactSha256 === "a".repeat(64)
      ), true);
      const aggregation = await replica.execute({
        ...execution("index.js", {}),
        functionName: "aggregation",
        arguments: [],
        brokerClient: {
          baseUrl: `http://host.docker.internal:${port}`,
          accessToken: "short-lived-function-token",
          functionId: "function.weather",
          buildId: "integration-build",
          artifactSha256: "a".repeat(64)
        }
      });
      assert.deepEqual(aggregation.output, {
        buckets: [{
          key: "Operations",
          value: [{
            key: "2026-01-01",
            value: 250
          }, {
            key: {
              min: "2026-02-01",
              max: "2026-03-01"
            },
            value: 250
          }]
        }]
      });
      assert.equal(brokerCalls.at(-1)?.kind, "objectAggregate");
      const ontologyReads = await replica.execute({
        ...execution("index.js", {}),
        functionName: "ontologyReads",
        arguments: [],
        brokerClient: {
          baseUrl: `http://host.docker.internal:${port}`,
          accessToken: "short-lived-function-token",
          functionId: "function.weather",
          buildId: "integration-build",
          artifactSha256: "a".repeat(64)
        }
      });
      assert.deepEqual(ontologyReads.output, {
        expenses: [{
          objectTypeId: "expense",
          objectId: "expense-one",
          properties: { departmentName: "Operations" },
          departmentName: "Operations"
        }],
        department: {
          objectTypeId: "department",
          objectId: "department-one",
          properties: { name: "Operations" },
          name: "Operations"
        }
      });
      assert.deepEqual(brokerCalls.slice(-2).map((call) => call.kind), ["objectQuery", "objectTraverse"]);
    } finally {
      await replica.stop();
      await new Promise<void>((resolve, reject) =>
        platformServer.close((error) => error ? reject(error) : resolve())
      );
      await rm(workspace, { recursive: true, force: true });
    }
  });

  it("keeps Python module state warm across requests", async () => {
    const workspace = await mkdtemp(join(tmpdir(), "functions-python-integration-"));
    const source = [
        "import os",
        "from functions.api import Double, NestedBucket, Range, SingleBucket, ThreeDimensionalAggregation",
        "from functions.sources import get_source",
        "from openai import OpenAI",
        "from ontology_sdk import FoundryClient",
        "from ontology_sdk.ontology.objects import Aircraft, Expense",
        "count = 0",
        "def main(value):",
        "    global count",
        "    count += 1",
        "    return {'count': count, 'input': value, 'token': os.environ.get('RUNTIME_TOKEN')}",
        "def stream(value):",
        "    for item in value['values']:",
        "        yield {'value': item, 'token': os.environ.get('RUNTIME_TOKEN')}",
        "def search():",
        "    aircraft = FoundryClient().ontology.objects.Aircraft.where(Aircraft.object_type.capacity > 100)",
        "    return [item.brand for item in aircraft]",
        "def broker():",
        "    source = get_source('weather')",
        "    weather = source.get_https_connection().get_client().get('https://weather.example.test/current').json()",
        "    completion = OpenAI().chat.completions.create(model='ri.model.chat', messages=[{'role':'user','content':'forecast'}])",
        "    return {'weather': weather, 'model': completion.choices[0].message.content}",
        "def aggregation() -> ThreeDimensionalAggregation[str, str, Double]:",
        "    result = (FoundryClient().ontology.objects.Expense",
        "        .group_by(Expense.object_type.department_name.exact())",
        "        .group_by(Expense.object_type.date.by_month())",
        "        .sum(Expense.object_type.amount)",
        "        .compute())",
        "    current = ThreeDimensionalAggregation.from_osdk(result, 'departmentName', 'date')",
        "    projected = []",
        "    for bucket in current.buckets:",
        "        last = bucket.buckets[-1]",
        "        projected.append(NestedBucket(bucket.key, bucket.buckets + [",
        "            SingleBucket(Range(min='2026-02-01', max='2026-03-01'), last.value)",
        "        ]))",
        "    return ThreeDimensionalAggregation(projected)"
      ].join("\n");
    await writeFile(join(workspace, "main.py"), source);
    const ontologyImports: CodeBuildOntologyImports = {
      formatVersion: 1,
      objectTypes: [{
        kind: "objectType",
        id: "aircraft",
        rid: "ri.ontology.main.object-type.aircraft",
        apiName: "Aircraft",
        primaryKey: "aircraftId",
        properties: [{
          id: "capacity",
          apiName: "capacity",
          type: "integer"
        }, {
          id: "brand",
          apiName: "brand",
          type: "string"
        }],
        interfaceIds: []
      }, {
        kind: "objectType",
        id: "expense",
        rid: "ri.ontology.main.object-type.expense",
        apiName: "Expense",
        primaryKey: "expenseId",
        properties: [{
          id: "departmentName",
          apiName: "department_name",
          type: "string"
        }, {
          id: "date",
          apiName: "date",
          type: "date"
        }, {
          id: "amount",
          apiName: "amount",
          type: "double"
        }],
        interfaceIds: []
      }],
      linkTypes: [],
      interfaces: []
    };
    const builtins = codeBuildBuiltinPackageFiles(
      [codeFile("main.py", source)],
      ontologyImports,
      functionBrokerAliases(),
      functionBrokerSourceImports()
    );
    for (const file of builtins) {
      const target = join(workspace, ...file.path.split("/"));
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, file.content);
    }
    const runtime = createDockerFunctionDeploymentReplicaRuntime({
      pythonImage: requiredEnvironment("FOUNDRY_FUNCTIONS_PYTHON_IMAGE")
    });
    const replica = await runtime.start({
      replicaId: "python-integration",
      deploymentId: "python-integration",
      runtimeKind: "python",
      entrypoints: ["main.py"],
      workspace,
      cpuCores: 0.25,
      gpuCount: 0,
      memoryMb: 512,
      environment: { RUNTIME_TOKEN: "tenant-secret" }
    });
    const brokerCalls: Array<Record<string, unknown>> = [];
    const platformServer = createServer((request, response) => {
      assert.equal(request.headers.authorization, "Bearer short-lived-python-token");
      let raw = "";
      request.setEncoding("utf8");
      request.on("data", (chunk) => { raw += chunk; });
      request.on("end", () => {
        if (request.url === "/api/v1/logic/runtime-broker") {
          const body = JSON.parse(raw) as Record<string, unknown>;
          brokerCalls.push(body);
          const value = body.kind === "sourceHttp"
            ? { status: 200, headers: {}, body: { temperature: 31 } }
            : { choices: [{ message: { content: "sunny" } }] };
          response.setHeader("content-type", "application/json");
          response.end(JSON.stringify({ ok: true, value }));
          return;
        }
        if (request.url === "/api/objects/aggregate") {
          const body = JSON.parse(raw) as {
            objectTypeId?: string;
            groupBy?: { propertyId?: string; selection?: string };
            segmentBy?: { propertyId?: string; unit?: string };
            metric?: { operation?: string; propertyId?: string };
          };
          assert.equal(body.objectTypeId, "expense");
          assert.deepEqual(body.groupBy, {
            kind: "values",
            propertyId: "departmentName",
            selection: "exact"
          });
          assert.deepEqual(body.segmentBy, {
            kind: "temporal",
            propertyId: "date",
            valueType: "date",
            unit: "month"
          });
          assert.deepEqual(body.metric, {
            operation: "sum",
            propertyId: "amount"
          });
          response.setHeader("content-type", "application/json");
          response.end(JSON.stringify({
            ok: true,
            kind: "object_aggregation",
            objectTypeId: "expense",
            totalObjects: 2,
            buckets: [{
              key: "Operations",
              objectCount: 2,
              metricValue: 250,
              segments: [{
                key: "2026-01-01",
                objectCount: 2,
                metricValue: 250
              }]
            }]
          }));
          return;
        }
        assert.equal(request.url, "/api/objects/query");
        const body = JSON.parse(raw) as { objectTypeId?: string; filterExpression?: { operator?: string } };
        assert.equal(body.objectTypeId, "aircraft");
        assert.equal(body.filterExpression?.operator, "gt");
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify({
          ok: true,
          records: [{
            objectTypeId: "aircraft",
            objectId: "aircraft-1",
            properties: { brand: "Airbus", capacity: 180 }
          }]
        }));
      });
    });
    await new Promise<void>((resolve, reject) => {
      platformServer.once("error", reject);
      platformServer.listen(0, "0.0.0.0", resolve);
    });
    try {
      assert.equal(await replica.health(), true);
      const first = await replica.execute(execution("main.py", { value: 1 }));
      const second = await replica.execute(execution("main.py", { value: 2 }));
      assert.deepEqual(first.output, { count: 1, input: { value: 1 }, token: "tenant-secret" });
      assert.deepEqual(second.output, { count: 2, input: { value: 2 }, token: "tenant-secret" });
      const chunks: unknown[] = [];
      const streamed = await replica.execute({
        ...execution("main.py", { values: [3, 6, 9] }),
        functionName: "stream",
        streaming: true,
        onStreamChunk: async (value, index) => {
          assert.equal(index, chunks.length);
          chunks.push(value);
          await Promise.resolve();
        }
      });
      assert.deepEqual(chunks, [
        { value: 3, token: "tenant-secret" },
        { value: 6, token: "tenant-secret" },
        { value: 9, token: "tenant-secret" }
      ]);
      assert.deepEqual(streamed.output, chunks);
      assert.equal(streamed.streamed, true);
      assert.equal(streamed.streamChunkCount, 3);
      const port = (platformServer.address() as AddressInfo).port;
      const searched = await replica.execute({
        ...execution("main.py", {}),
        functionName: "search",
        arguments: [],
        platformClient: {
          baseUrl: `http://host.docker.internal:${port}`,
          accessToken: "short-lived-python-token",
          scopes: ["api:ontologies-read"]
        }
      });
      assert.deepEqual(searched.output, ["Airbus"]);
      const brokered = await replica.execute({
        ...execution("main.py", {}),
        functionName: "broker",
        arguments: [],
        brokerClient: {
          baseUrl: `http://host.docker.internal:${port}`,
          accessToken: "short-lived-python-token",
          functionId: "function.weather-python",
          buildId: "integration-build",
          artifactSha256: "a".repeat(64)
        }
      });
      assert.deepEqual(brokered.output, {
        weather: { temperature: 31 },
        model: "sunny"
      });
      assert.deepEqual(brokerCalls.map((call) => call.kind), ["sourceHttp", "model"]);
      const aggregation = await replica.execute({
        ...execution("main.py", {}),
        functionName: "aggregation",
        arguments: [],
        platformClient: {
          baseUrl: `http://host.docker.internal:${port}`,
          accessToken: "short-lived-python-token",
          scopes: ["api:ontologies-read"]
        }
      });
      assert.deepEqual(aggregation.output, {
        buckets: [{
          key: "Operations",
          buckets: [{
            key: "2026-01-01",
            value: 250
          }, {
            key: {
              min: "2026-02-01",
              max: "2026-03-01"
            },
            value: 250
          }]
        }]
      });
    } finally {
      await replica.stop();
      await new Promise<void>((resolve, reject) =>
        platformServer.close((error) => error ? reject(error) : resolve())
      );
      await rm(workspace, { recursive: true, force: true });
    }
  });
});

function execution(entrypoint: string, input: unknown) {
  return {
    buildId: "integration-build",
    artifactSha256: "a".repeat(64),
    entrypoint,
    input,
    timeoutMs: 10_000
  };
}

function requiredEnvironment(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is required for the Docker integration test`);
  return value;
}

function codeFile(path: string, content: string): CodeFile {
  return {
    path,
    content,
    repoId: "deployment-broker-integration",
    language: path.endsWith(".py") ? "python" : "javascript",
    size: Buffer.byteLength(content),
    modifiedAt: new Date(0).toISOString()
  };
}

function functionBrokerAliases(): CodeBuildAliases {
  return {
    formatVersion: 1,
    custom: [],
    models: [{ key: "chat", rid: "ri.model.chat" }],
    sources: [{ key: "weather", rid: "ri.source.weather" }]
  };
}

function functionBrokerSourceImports(): CodeBuildSourceImports {
  return {
    formatVersion: 1,
    sources: [{
      rid: "ri.source.weather",
      sourceId: "weather-source",
      apiName: "weather",
      endpoint: "https://weather.example.test",
      authMode: "secret_store",
      secretNames: [],
      webhooks: [{ id: "weather-forecast", apiName: "forecast" }]
    }]
  };
}

function functionBrokerOntologyImports(): CodeBuildOntologyImports {
  return {
    formatVersion: 1,
    objectTypes: [{
      kind: "objectType",
      id: "expense",
      rid: "ri.ontology.main.object-type.expense",
      apiName: "Expense",
      primaryKey: "expenseId",
      properties: [{
        id: "departmentName",
        apiName: "departmentName",
        type: "string"
      }, {
        id: "date",
        apiName: "date",
        type: "date"
      }, {
        id: "amount",
        apiName: "amount",
        type: "double"
      }],
      interfaceIds: []
    }, {
      kind: "objectType",
      id: "department",
      rid: "ri.ontology.main.object-type.department",
      apiName: "Department",
      primaryKey: "departmentId",
      properties: [{ id: "name", apiName: "name", type: "string" }],
      interfaceIds: []
    }],
    linkTypes: [{
      kind: "linkType",
      id: "expense-department",
      rid: "ri.ontology.main.link-type.expense-department",
      apiName: "department",
      fromObjectTypeId: "expense",
      toObjectTypeId: "department",
      cardinality: "many_to_one"
    }],
    interfaces: []
  };
}
