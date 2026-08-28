import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CodeBuildArtifact, CodeBuildExecutionResponse } from "#shared/code";
import type {
  LogicFunctionDefinition,
  LogicFunctionDeploymentRecord
} from "#shared/logic";
import {
  FUNCTION_DEPLOYMENT_FLEET_RECONCILE_CONCURRENCY,
  FunctionDeploymentWorkerFleet,
  type FunctionDeploymentReplica,
  type FunctionDeploymentReplicaRuntime,
  type FunctionDeploymentWorkerArtifactProvider
} from "./function_deployment_worker_fleet.js";

const DIGEST = "a".repeat(64);
const TENANT = { organizationId: "org-one", spaceId: "space-one" };

describe("FunctionDeploymentWorkerFleet", () => {
  it("starts the configured minimum, resolves tenant secrets, executes, and stops", async () => {
    const started: Array<{ environment: Record<string, string>; stopped: boolean }> = [];
    let released = false;
    const fleet = new FunctionDeploymentWorkerFleet({
      artifactProvider: artifactProvider(() => { released = true; }),
      secretResolver: {
        async resolve(ref, tenant) {
          assert.equal(ref, "secret:functions:token");
          assert.deepEqual(tenant, TENANT);
          return "resolved-secret";
        }
      },
      replicaRuntime: {
        async start(spec) {
          const state = { environment: spec.environment, stopped: false };
          started.push(state);
          return successfulReplica(spec.replicaId, () => { state.stopped = true; });
        }
      }
    });
    const deployment = deploymentFixture({
      minReplicas: 2,
      environment: [
        { name: "PLAIN", value: "value" },
        { name: "TOKEN", secretRef: "secret:functions:token" }
      ]
    });
    const startedFleet = await fleet.start({
      deployment,
      definition: definitionFixture(),
      artifact: artifactFixture(),
      tenantScope: TENANT
    });
    assert.match(startedFleet.runtimeId, /^functions-runtime:/);
    assert.equal(startedFleet.replicas, 2);
    assert.deepEqual(started[0]?.environment, { PLAIN: "value", TOKEN: "resolved-secret" });
    const result = await fleet.execute({
      deployment,
      definition: definitionFixture(),
      execution: executionFixture({ input: { value: 4 } }),
      tenantScope: TENANT
    });
    assert.equal(result.status, "succeeded");
    assert.deepEqual(result.output, { value: 4 });
    await fleet.stop({ deployment, tenantScope: TENANT });
    assert(started.every((state) => state.stopped));
    assert.equal(released, true);
    assert.deepEqual(fleet.status(), []);
  });

  it("scales out under concurrent load up to maxReplicas then scales idle replicas down", async () => {
    let now = 1_000;
    let releaseFirst!: () => void;
    const firstBlocked = new Promise<void>((resolve) => { releaseFirst = resolve; });
    let starts = 0;
    const stopped: string[] = [];
    const runtime: FunctionDeploymentReplicaRuntime = {
      async start(spec) {
        starts += 1;
        const ordinal = starts;
        return successfulReplica(
          spec.replicaId,
          () => { stopped.push(spec.replicaId); },
          ordinal === 1 ? firstBlocked : undefined
        );
      }
    };
    const fleet = new FunctionDeploymentWorkerFleet({
      artifactProvider: artifactProvider(),
      secretResolver: { resolve: async () => null },
      replicaRuntime: runtime,
      scaleDownIdleMs: 1_000,
      now: () => now
    });
    const deployment = deploymentFixture({ minReplicas: 1, maxReplicas: 2 });
    await fleet.start({
      deployment,
      definition: definitionFixture(),
      artifact: artifactFixture(),
      tenantScope: TENANT
    });
    const first = fleet.execute({
      deployment,
      definition: definitionFixture(),
      execution: executionFixture({ input: { request: 1 } }),
      tenantScope: TENANT
    });
    await Promise.resolve();
    const second = fleet.execute({
      deployment,
      definition: definitionFixture(),
      execution: executionFixture({ input: { request: 2 } }),
      tenantScope: TENANT
    });
    assert.deepEqual((await second).output, { request: 2 });
    assert.equal(starts, 2);
    releaseFirst();
    await first;
    now = 2_500;
    const evidence = await fleet.reconcile();
    assert.deepEqual(evidence, [{ deploymentId: deployment.deploymentId, replicas: 1 }]);
    assert.equal(stopped.length, 1);
    await fleet.shutdown();
  });

  it("bounds cross-fleet reconcile probes while preserving fleet order", async () => {
    let activeHealthChecks = 0;
    let peakHealthChecks = 0;
    const fleet = new FunctionDeploymentWorkerFleet({
      artifactProvider: artifactProvider(),
      secretResolver: { resolve: async () => null },
      replicaRuntime: {
        async start(spec) {
          return successfulReplica(spec.replicaId, undefined, undefined, async () => {
            activeHealthChecks += 1;
            peakHealthChecks = Math.max(peakHealthChecks, activeHealthChecks);
            await Promise.resolve();
            activeHealthChecks -= 1;
            return true;
          });
        }
      }
    });
    const deployments = Array.from({ length: FUNCTION_DEPLOYMENT_FLEET_RECONCILE_CONCURRENCY + 2 }, (_, index) => ({
      ...deploymentFixture(),
      deploymentId: `function-deployment:${index}`
    }));
    await Promise.all(deployments.map((deployment) => fleet.start({
      deployment,
      definition: definitionFixture(),
      artifact: artifactFixture(),
      tenantScope: TENANT
    })));

    peakHealthChecks = 0;
    const evidence = await fleet.reconcile();

    assert.equal(peakHealthChecks, FUNCTION_DEPLOYMENT_FLEET_RECONCILE_CONCURRENCY);
    assert.deepEqual(
      evidence.map((item) => item.deploymentId),
      deployments.map((deployment) => deployment.deploymentId)
    );
    await fleet.shutdown();
  });

  it("fails closed for missing tenant scope, missing secrets, and mismatched execution identity", async () => {
    const fleet = new FunctionDeploymentWorkerFleet({
      artifactProvider: artifactProvider(),
      secretResolver: { resolve: async () => null },
      replicaRuntime: { start: async (spec) => successfulReplica(spec.replicaId) }
    });
    const deployment = deploymentFixture({
      environment: [{ name: "TOKEN", secretRef: "missing" }]
    });
    await assert.rejects(
      fleet.start({
        deployment,
        definition: definitionFixture(),
        artifact: artifactFixture(),
        tenantScope: TENANT
      }),
      /was not found/
    );
    await assert.rejects(
      fleet.start({
        deployment: deploymentFixture(),
        definition: definitionFixture(),
        artifact: artifactFixture(),
        tenantScope: {}
      }),
      /requires organizationId and spaceId/
    );
    const valid = deploymentFixture();
    await fleet.start({
      deployment: valid,
      definition: definitionFixture(),
      artifact: artifactFixture(),
      tenantScope: TENANT
    });
    await assert.rejects(
      fleet.execute({
        deployment: valid,
        definition: definitionFixture(),
        execution: executionFixture({ artifactSha256: "b".repeat(64) }),
        tenantScope: TENANT
      }),
      /does not match/
    );
    await fleet.shutdown();
  });
});

function successfulReplica(
  replicaId: string,
  stopped: () => void = () => undefined,
  gate?: Promise<void>,
  health: () => Promise<boolean> = async () => true
): FunctionDeploymentReplica {
  return {
    replicaId,
    health,
    stop: async () => { stopped(); },
    async execute(request) {
      if (gate) await gate;
      const timestamp = "2026-07-28T00:00:00.000Z";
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
        output: request.input,
        logs: []
      } satisfies CodeBuildExecutionResponse;
    }
  };
}

function artifactProvider(release: () => void = () => undefined): FunctionDeploymentWorkerArtifactProvider {
  return {
    async prepare(_deployment, descriptor) {
      return {
        descriptor,
        workspace: "C:\\verified-function-artifact",
        release: async () => { release(); }
      };
    }
  };
}

function deploymentFixture(
  configuration: Partial<LogicFunctionDeploymentRecord["configuration"]> = {}
): LogicFunctionDeploymentRecord {
  return {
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
      maxReplicas: 3,
      environment: [],
      ...configuration
    },
    desiredState: "running",
    observedState: "starting",
    revision: 1,
    createdAt: "2026-07-28T00:00:00.000Z",
    createdBy: "tester",
    updatedAt: "2026-07-28T00:00:00.000Z",
    updatedBy: "tester"
  };
}

function definitionFixture(): LogicFunctionDefinition {
  return {
    id: "function-one",
    title: { default: "Function one" },
    description: { default: "Test" },
    version: "1.0.0",
    status: "stable",
    inputs: [],
    outputs: [],
    blocks: [],
    toolBindings: [],
    actionBindings: [],
    execution: {
      defaultMode: "read_only",
      allowedModes: ["read_only"],
      reviewPolicy: "none",
      auditLevel: "summary"
    },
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
    },
    ontologyBinding: { objectTypeIds: [], readPolicy: "current_user" },
    evalSuiteIds: [],
    tags: [],
    updatedAt: "2026-07-28T00:00:00.000Z"
  };
}

function artifactFixture(): CodeBuildArtifact {
  return {
    formatVersion: 1,
    artifactRef: "local://platform-blobs/platform-demo/code-build-artifacts/aa/aa/".concat(DIGEST),
    sha256: DIGEST,
    sourceDigest: "c".repeat(64),
    sizeBytes: 100,
    mediaType: "application/vnd.foundry.code-build.v1+json+gzip",
    files: 1,
    compiledFiles: 1,
    entrypoints: ["index.js"],
    languages: ["javascript"],
    publishedAt: "2026-07-28T00:00:00.000Z"
  };
}

function executionFixture(
  overrides: Partial<ReturnType<typeof executionFixtureBase>> = {}
): ReturnType<typeof executionFixtureBase> {
  return { ...executionFixtureBase(), ...overrides };
}

function executionFixtureBase() {
  return {
    buildId: "build-one",
    artifactSha256: DIGEST,
    entrypoint: "index.js",
    input: {},
    timeoutMs: 5_000
  };
}
