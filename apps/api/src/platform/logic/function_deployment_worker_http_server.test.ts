import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CodeBuildExecutionResponse } from "#shared/code";
import { FunctionDeploymentWorkerFleet } from "./function_deployment_worker_fleet.js";
import { createFunctionDeploymentWorkerHttpServer } from "./function_deployment_worker_http_server.js";

const TOKEN = "worker-test-token-that-is-at-least-thirty-two-characters";
const DIGEST = "d".repeat(64);

describe("Functions deployment worker HTTP server", () => {
  it("authenticates the protocol and serves start, execute, and stop lifecycle", async () => {
    let releases = 0;
    let stops = 0;
    const fleet = new FunctionDeploymentWorkerFleet({
      artifactProvider: {
        async prepare(_deployment, descriptor) {
          return {
            descriptor,
            workspace: "C:\\verified",
            release: async () => { releases += 1; }
          };
        }
      },
      secretResolver: { resolve: async () => null },
      replicaRuntime: {
        async start(spec) {
          return {
            replicaId: spec.replicaId,
            health: async () => true,
            stop: async () => { stops += 1; },
            async execute(request) {
              const timestamp = "2026-07-28T00:00:00.000Z";
              if (request.streaming) {
                await request.onStreamChunk?.("first", 0);
                await request.onStreamChunk?.("second", 1);
              }
              return {
                ok: true,
                buildId: request.buildId,
                artifactSha256: request.artifactSha256,
                entrypoint: request.entrypoint,
                runtime: "node",
                status: "succeeded",
                startedAt: timestamp,
                completedAt: timestamp,
                durationMs: 1,
                output: request.streaming ? ["first", "second"] : request.input,
                ...(request.streaming ? { streamed: true, streamChunkCount: 2 } : {}),
                logs: []
              } satisfies CodeBuildExecutionResponse;
            }
          };
        }
      }
    });
    const worker = createFunctionDeploymentWorkerHttpServer({
      fleet,
      bearerToken: TOKEN,
      port: 0
    });
    const address = await worker.listen();
    const endpoint = `http://127.0.0.1:${address.port}`;
    try {
      const health = await fetch(`${endpoint}/health`);
      assert.equal(health.status, 200);
      const unauthorized = await fetch(`${endpoint}/v1/deployments/start`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}"
      });
      assert.equal(unauthorized.status, 401);
      const invalidProtocol = await workerRequest(endpoint, "/v1/deployments/start", controlBody(), "2");
      assert.equal(invalidProtocol.status, 409);
      const start = await workerRequest(endpoint, "/v1/deployments/start", controlBody());
      assert.equal(start.status, 200);
      const startBody = await start.json() as { runtimeId: string; replicas: number };
      assert.match(startBody.runtimeId, /^functions-runtime:/);
      assert.equal(startBody.replicas, 1);
      const execute = await workerRequest(endpoint, "/v1/deployments/execute", {
        ...controlBody(),
        execution: {
          buildId: "build-one",
          artifactSha256: DIGEST,
          entrypoint: "index.js",
          input: { value: 9 },
          timeoutMs: 5_000
        }
      });
      assert.equal(execute.status, 200);
      assert.deepEqual((await execute.json() as { output: unknown }).output, { value: 9 });
      const stream = await workerRequest(endpoint, "/v1/deployments/execute", {
        ...controlBody(),
        execution: {
          buildId: "build-one",
          artifactSha256: DIGEST,
          entrypoint: "index.js",
          input: {},
          timeoutMs: 5_000,
          streaming: true
        }
      });
      assert.match(stream.headers.get("content-type") ?? "", /application\/x-ndjson/);
      const streamEvents = (await stream.text()).trim().split("\n").map((line) => JSON.parse(line));
      assert.deepEqual(streamEvents.slice(0, 2).map((event) => event.value), ["first", "second"]);
      assert.equal(streamEvents[2]?.response.streamChunkCount, 2);
      const stop = await workerRequest(endpoint, "/v1/deployments/stop", {
        deployment: controlBody().deployment,
        tenantScope: controlBody().tenantScope
      });
      assert.equal(stop.status, 200);
      assert.equal(stops, 1);
      assert.equal(releases, 1);
      const recovered = await workerRequest(endpoint, "/v1/deployments/execute", {
        ...controlBody(),
        execution: {
          buildId: "build-one",
          artifactSha256: DIGEST,
          entrypoint: "index.js",
          input: { recovered: true },
          timeoutMs: 5_000
        }
      });
      assert.equal(recovered.status, 200);
      assert.deepEqual((await recovered.json() as { output: unknown }).output, { recovered: true });
    } finally {
      await worker.close();
    }
  });
});

function workerRequest(
  endpoint: string,
  path: string,
  body: unknown,
  protocol = "1"
): Promise<Response> {
  return fetch(`${endpoint}${path}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${TOKEN}`,
      "content-type": "application/json",
      "x-foundry-functions-protocol": protocol
    },
    body: JSON.stringify(body)
  });
}

function controlBody() {
  return {
    deployment: {
      deploymentId: "function-deployment:repo-one",
      repositoryId: "repo-one",
      buildId: "build-one",
      artifactSha256: DIGEST,
      functionVersions: { "function-one": "1.0.0" },
      configuration: {
        cpuCores: 1,
        gpuCount: 0,
        memoryMb: 1024,
        minReplicas: 1,
        maxReplicas: 2,
        environment: []
      },
      desiredState: "running",
      observedState: "starting",
      revision: 1,
      createdAt: "2026-07-28T00:00:00.000Z",
      createdBy: "tester",
      updatedAt: "2026-07-28T00:00:00.000Z",
      updatedBy: "tester"
    },
    artifact: {
      formatVersion: 1,
      artifactRef: `local://platform-blobs/platform-demo/code-build-artifacts/dd/dd/${DIGEST}`,
      sha256: DIGEST,
      sourceDigest: "c".repeat(64),
      sizeBytes: 10,
      mediaType: "application/vnd.foundry.code-build.v1+json+gzip",
      files: 1,
      compiledFiles: 1,
      entrypoints: ["index.js"],
      languages: ["javascript"],
      publishedAt: "2026-07-28T00:00:00.000Z"
    },
    function: {
      id: "function-one",
      version: "1.0.0",
      runtime: {
        kind: "typescript_v2",
        deployment: "deployed",
        supportsConfiguration: true,
        configurableResources: ["timeout", "memory"],
        isolated: true
      },
      source: {
        kind: "code_repository",
        repositoryId: "repo-one",
        artifact: {
          buildId: "build-one",
          artifactSha256: DIGEST,
          entrypoint: "index.js"
        }
      }
    },
    tenantScope: {
      organizationId: "org-one",
      spaceId: "space-one"
    }
  };
}
