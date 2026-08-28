import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import type { LogicFunctionDefinition, LogicFunctionDeploymentRecord } from "#shared/logic";
import {
  createHttpLogicFunctionDeploymentRuntime,
  createHttpLogicFunctionDeploymentRuntimeFromEnvironment
} from "./http_logic_function_deployment_runtime.js";

describe("HTTP Logic Function deployment runtime", () => {
  it("routes tenant-scoped start, execute, and stop requests to the worker control plane", async () => {
    const requests: Array<{ path: string; authorization?: string; body: Record<string, unknown> }> = [];
    await withWorker(async (request, response) => {
      const body = JSON.parse(await readBody(request)) as Record<string, unknown>;
      requests.push({
        path: request.url ?? "",
        authorization: request.headers.authorization,
        body
      });
      if (request.url === "/v1/deployments/start") {
        return json(response, { runtimeId: "runtime-one", replicas: 2 });
      }
      if (request.url === "/v1/deployments/execute") {
        const execution = body.execution as Record<string, unknown>;
        if (execution.streaming === true) {
          response.statusCode = 200;
          response.setHeader("content-type", "application/x-ndjson");
          response.write(`${JSON.stringify({ type: "chunk", index: 0, value: 1 })}\n`);
          response.write(`${JSON.stringify({ type: "chunk", index: 1, value: 2 })}\n`);
          response.end(`${JSON.stringify({
            type: "result",
            response: {
              ...executionResponse(),
              functionName: "streamValues",
              output: [1, 2],
              streamed: true,
              streamChunkCount: 2
            }
          })}\n`);
          return;
        }
        return json(response, executionResponse());
      }
      return json(response, { ok: true });
    }, async (endpoint) => {
      const runtime = createHttpLogicFunctionDeploymentRuntime({
        endpoint,
        bearerToken: "worker-secret",
        allowInsecureLoopback: true
      });
      const context = {
        tenantScope: { organizationId: "org-one", spaceId: "space-one" }
      };
      assert.deepEqual(
        await runtime.start(deployment(), definition(), context),
        { runtimeId: "runtime-one", replicas: 2 }
      );
      assert.deepEqual(
        await runtime.execute(
          deployment(),
          definition(),
          {
            buildId: "build-one",
            artifactSha256: "d".repeat(64),
            entrypoint: "main.js",
            input: { value: 21 },
            timeoutMs: 60_000,
            actor: "user-one"
          },
          context
        ),
        executionResponse()
      );
      const chunks: unknown[] = [];
      assert.deepEqual(
        await runtime.execute(
          deployment(),
          { ...definition(), streaming: true },
          {
            buildId: "build-one",
            artifactSha256: "d".repeat(64),
            entrypoint: "main.js",
            functionName: "streamValues",
            input: { value: 21 },
            timeoutMs: 60_000,
            streaming: true,
            onStreamChunk: async (value) => { chunks.push(value); }
          },
          context
        ),
        {
          ...executionResponse(),
          functionName: "streamValues",
          output: [1, 2],
          streamed: true,
          streamChunkCount: 2
        }
      );
      assert.deepEqual(chunks, [1, 2]);
      await runtime.stop(deployment(), context);
    });

    assert.deepEqual(requests.map((request) => request.path), [
      "/v1/deployments/start",
      "/v1/deployments/execute",
      "/v1/deployments/execute",
      "/v1/deployments/stop"
    ]);
    assert.ok(requests.every((request) => request.authorization === "Bearer worker-secret"));
    assert.deepEqual(requests[0]?.body.tenantScope, {
      organizationId: "org-one",
      spaceId: "space-one"
    });
    assert.deepEqual(
      (requests[1]?.body.execution as Record<string, unknown>).input,
      { value: 21 }
    );
    assert.equal(
      (requests[2]?.body.execution as Record<string, unknown>).functionName,
      "streamValues"
    );
  });

  it("requires HTTPS except for an explicitly enabled loopback worker", () => {
    assert.throws(
      () => createHttpLogicFunctionDeploymentRuntime({
        endpoint: "http://worker.internal/",
        bearerToken: "worker-secret"
      }),
      /must use HTTPS/
    );
    assert.throws(
      () => createHttpLogicFunctionDeploymentRuntime({
        endpoint: "http://127.0.0.1:8080/",
        bearerToken: "worker-secret"
      }),
      /must use HTTPS/
    );
  });

  it("fails closed on partial environment configuration", () => {
    assert.equal(createHttpLogicFunctionDeploymentRuntimeFromEnvironment({}), undefined);
    assert.throws(
      () => createHttpLogicFunctionDeploymentRuntimeFromEnvironment({
        FOUNDRY_FUNCTIONS_DEPLOYMENT_RUNTIME_URL: "https://worker.internal/"
      }),
      /must be configured together/
    );
  });
});

function deployment(): LogicFunctionDeploymentRecord {
  return {
    deploymentId: "deployment-one",
    repositoryId: "repository-one",
    buildId: "build-one",
    artifactSha256: "d".repeat(64),
    functionVersions: { "function.deployed": "1.0.0" },
    configuration: {
      cpuCores: 2,
      gpuCount: 0,
      memoryMb: 4_096,
      minReplicas: 1,
      maxReplicas: 4,
      environment: []
    },
    desiredState: "running",
    observedState: "running",
    revision: 1,
    runtimeId: "runtime-one",
    replicas: 2,
    createdAt: "2026-07-28T00:00:00.000Z",
    createdBy: "release-manager",
    updatedAt: "2026-07-28T00:00:01.000Z",
    updatedBy: "release-manager"
  };
}

function definition(): LogicFunctionDefinition {
  return {
    id: "function.deployed",
    familyId: "function.deployed",
    title: { default: "Deployed Function" },
    description: { default: "Worker-routed Function" },
    version: "1.0.0",
    status: "stable",
    source: {
      kind: "code_repository",
      repositoryId: "repository-one",
      language: "typescript",
      artifact: {
        buildId: "build-one",
        artifactSha256: "d".repeat(64),
        entrypoint: "main.js"
      }
    },
    inputs: [],
    outputs: [],
    blocks: [],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: { objectTypeIds: [], readPolicy: "current_user" },
    execution: {
      defaultMode: "read_only",
      allowedModes: ["read_only"],
      reviewPolicy: "none",
      auditLevel: "full"
    },
    runtime: {
      kind: "typescript_v2",
      deployment: "deployed",
      language: "typescript",
      supportsConfiguration: true,
      configurableResources: ["timeout"],
      isolated: true
    },
    evalSuiteIds: [],
    tags: [],
    updatedAt: "2026-07-28T00:00:00.000Z"
  };
}

function executionResponse() {
  return {
    ok: true as const,
    buildId: "build-one",
    artifactSha256: "d".repeat(64),
    entrypoint: "main.js",
    runtime: "node" as const,
    status: "succeeded" as const,
    startedAt: "2026-07-28T00:00:02.000Z",
    completedAt: "2026-07-28T00:00:03.000Z",
    durationMs: 1_000,
    output: 42,
    logs: []
  };
}

async function withWorker(
  handler: (request: IncomingMessage, response: ServerResponse) => Promise<void>,
  run: (endpoint: string) => Promise<void>
): Promise<void> {
  const server = createServer((request, response) => {
    void handler(request, response).catch((error) => {
      response.statusCode = 500;
      response.end(String(error));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as AddressInfo;
  try {
    await run(`http://127.0.0.1:${address.port}/`);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => error ? reject(error) : resolve())
    );
  }
}

async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString("utf8");
}

function json(response: ServerResponse, body: unknown): void {
  response.statusCode = 200;
  response.setHeader("content-type", "application/json");
  response.end(JSON.stringify(body));
}
