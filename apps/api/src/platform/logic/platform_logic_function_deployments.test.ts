import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CodeBuildExecutionResponse, CodeBuildRecord } from "#shared/code";
import type { LogicFunctionDefinition } from "#shared/logic";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import {
  getLogicFunctionDeployment,
  normalizedDeploymentConfiguration,
  saveLogicFunctionDeployment,
  stopLogicFunctionDeployment,
  type LogicFunctionDeploymentRuntime
} from "./platform_logic_function_deployments.js";
import type { LogicIsolatedArtifactExecutor } from "./platform_logic_isolated_execution.js";

const DIGEST = "d".repeat(64);
const STORAGE = { namespace: "logic-function-deployment-test" };

describe("platform Logic repository deployments", () => {
  it("saves repository-level configuration without starting a runtime", async () => {
    const persistence = createMemoryPlatformPersistence();
    const deployment = await saveLogicFunctionDeployment({
      persistence,
      storage: STORAGE,
      definition: deployedFunction(),
      configuration: configuration(),
      start: false,
      actor: "release-manager",
      artifactExecutor: executor()
    });

    assert.equal(deployment.observedState, "stopped");
    assert.equal(deployment.desiredState, "stopped");
    assert.deepEqual(deployment.functionVersions, { "logic.published.score": "1.0.0" });
    assert.equal(
      (await getLogicFunctionDeployment(
        persistence,
        STORAGE,
        "repository-one"
      ))?.artifactSha256,
      DIGEST
    );
    const events = await persistence.listEvents?.({
      namespace: STORAGE.namespace,
      area: "logic",
      eventTypes: ["logic.function.deployment.stopped"],
      limit: 10
    });
    assert.equal(events?.length, 1);
    assert.deepEqual(events?.[0]?.payload.environmentNames, ["PUBLIC_MODE", "API_TOKEN"]);
    assert.doesNotMatch(JSON.stringify(events?.[0]?.payload), /literal-value|secret-reference-value/);
  });

  it("starts and stops through an attached long-lived runtime", async () => {
    const persistence = createMemoryPlatformPersistence();
    const calls: string[] = [];
    const runtime: LogicFunctionDeploymentRuntime = {
      start: async (deployment) => {
        calls.push(`start:${deployment.buildId}`);
        return { runtimeId: "runtime-one", replicas: 2 };
      },
      stop: async (deployment) => {
        calls.push(`stop:${deployment.runtimeId}`);
      },
      execute: async () => {
        throw new Error("not used");
      }
    };
    const running = await saveLogicFunctionDeployment({
      persistence,
      storage: STORAGE,
      definition: deployedFunction(),
      configuration: { ...configuration(), minReplicas: 2, maxReplicas: 4 },
      start: true,
      actor: "release-manager",
      artifactExecutor: executor(),
      runtime
    });
    assert.equal(running.observedState, "running");
    assert.equal(running.runtimeId, "runtime-one");
    assert.equal(running.replicas, 2);

    const stopped = await stopLogicFunctionDeployment({
      persistence,
      storage: STORAGE,
      repositoryId: "repository-one",
      actor: "release-manager",
      runtime
    });
    assert.equal(stopped.observedState, "stopped");
    assert.equal(stopped.replicas, 0);
    assert.deepEqual(calls, ["start:build-one", "stop:runtime-one"]);
  });

  it("records a failed desired deployment when no long-lived runtime is attached", async () => {
    const persistence = createMemoryPlatformPersistence();
    const deployment = await saveLogicFunctionDeployment({
      persistence,
      storage: STORAGE,
      definition: deployedFunction(),
      configuration: configuration(),
      start: true,
      actor: "release-manager",
      artifactExecutor: executor()
    });

    assert.equal(deployment.desiredState, "running");
    assert.equal(deployment.observedState, "failed");
    assert.equal(deployment.failureCode, "deployment_runtime_unavailable");
    const stopped = await stopLogicFunctionDeployment({
      persistence,
      storage: STORAGE,
      repositoryId: "repository-one",
      actor: "release-manager"
    });
    assert.equal(stopped.observedState, "stopped");
    assert.equal(stopped.failureCode, undefined);
  });

  it("does not claim a running deployment stopped when the worker cannot confirm it", async () => {
    const persistence = createMemoryPlatformPersistence();
    const runtime: LogicFunctionDeploymentRuntime = {
      start: async () => ({ runtimeId: "runtime-one", replicas: 1 }),
      stop: async () => undefined,
      execute: async () => {
        throw new Error("not used");
      }
    };
    await saveLogicFunctionDeployment({
      persistence,
      storage: STORAGE,
      definition: deployedFunction(),
      configuration: configuration(),
      start: true,
      actor: "release-manager",
      artifactExecutor: executor(),
      runtime
    });

    const stopped = await stopLogicFunctionDeployment({
      persistence,
      storage: STORAGE,
      repositoryId: "repository-one",
      actor: "release-manager"
    });
    assert.equal(stopped.desiredState, "stopped");
    assert.equal(stopped.observedState, "failed");
    assert.equal(stopped.failureCode, "deployment_runtime_unavailable");
  });

  it("requires an explicit stop before saving a stopped configuration", async () => {
    const persistence = createMemoryPlatformPersistence();
    const runtime: LogicFunctionDeploymentRuntime = {
      start: async () => ({ runtimeId: "runtime-one", replicas: 1 }),
      stop: async () => undefined,
      execute: async () => {
        throw new Error("not used");
      }
    };
    await saveLogicFunctionDeployment({
      persistence,
      storage: STORAGE,
      definition: deployedFunction(),
      configuration: configuration(),
      start: true,
      actor: "release-manager",
      artifactExecutor: executor(),
      runtime
    });

    await assert.rejects(
      saveLogicFunctionDeployment({
        persistence,
        storage: STORAGE,
        definition: deployedFunction(),
        configuration: configuration(),
        start: false,
        actor: "release-manager",
        artifactExecutor: executor(),
        runtime
      }),
      /stop the repository deployment/
    );
  });

  it("rejects resource, autoscaling, and environment configurations it cannot enforce", () => {
    assert.throws(
      () => normalizedDeploymentConfiguration({
        ...configuration(),
        minReplicas: 3,
        maxReplicas: 2
      }),
      /maxReplicas must be between 3 and 100/
    );
    assert.throws(
      () => normalizedDeploymentConfiguration({
        ...configuration(),
        environment: [
          { name: "TOKEN", value: "plain", secretRef: "secret-ref" }
        ]
      }),
      /exactly one value or secretRef/
    );
  });
});

function configuration() {
  return {
    cpuCores: 2,
    gpuCount: 0,
    memoryMb: 4_096,
    minReplicas: 1,
    maxReplicas: 4,
    environment: [
      { name: "PUBLIC_MODE", value: "literal-value" },
      { name: "API_TOKEN", secretRef: "secret-reference-value" }
    ]
  };
}

function deployedFunction(): LogicFunctionDefinition {
  return {
    id: "logic.published.score",
    familyId: "logic.published.score",
    title: { default: "Score" },
    description: { default: "Deployed score Function" },
    version: "1.0.0",
    status: "stable",
    source: {
      kind: "code_repository",
      repositoryId: "repository-one",
      language: "typescript",
      artifact: {
        buildId: "build-one",
        artifactSha256: DIGEST,
        entrypoint: "main.js"
      }
    },
    inputs: [],
    outputs: [{ id: "result", label: { default: "Result" }, type: "integer", required: true }],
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

function executor(): LogicIsolatedArtifactExecutor {
  return {
    getBuild: async () => buildRecord(),
    executeBuild: async (): Promise<CodeBuildExecutionResponse> => {
      throw new Error("not used");
    }
  };
}

function buildRecord(): CodeBuildRecord {
  return {
    buildId: "build-one",
    repoId: "repository-one",
    branch: "main",
    status: "succeeded",
    requestedAt: "2026-07-28T00:00:00.000Z",
    completedAt: "2026-07-28T00:00:01.000Z",
    requestedBy: "builder",
    durationMs: 1_000,
    summary: {
      filesChecked: 1,
      transforms: 0,
      inputs: 0,
      outputs: 0,
      diagnostics: 0,
      errors: 0,
      warnings: 0
    },
    diagnostics: [],
    transforms: [],
    lineage: {
      repoId: "repository-one",
      generatedAt: "2026-07-28T00:00:01.000Z",
      transforms: [],
      nodes: [],
      edges: [],
      diagnostics: []
    },
    logs: [],
    artifact: {
      formatVersion: 1,
      artifactRef: "blob-one",
      sha256: DIGEST,
      sourceDigest: "e".repeat(64),
      sizeBytes: 100,
      mediaType: "application/vnd.foundry.code-build.v1+json+gzip",
      files: 1,
      compiledFiles: 1,
      entrypoints: ["main.js"],
      languages: ["javascript"],
      publishedAt: "2026-07-28T00:00:01.000Z"
    }
  };
}
