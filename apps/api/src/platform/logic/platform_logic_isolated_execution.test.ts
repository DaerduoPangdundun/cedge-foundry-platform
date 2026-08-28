import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CodeBuildExecutionResponse, CodeBuildRecord } from "#shared/code";
import type { LogicFunctionDefinition } from "#shared/logic";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { createStaticLogicService } from "./platform_logic.js";
import {
  saveLogicFunctionDeployment,
  type LogicFunctionDeploymentRuntime
} from "./platform_logic_function_deployments.js";
import {
  executeIsolatedLogicFunction,
  type LogicIsolatedArtifactExecutor
} from "./platform_logic_isolated_execution.js";

const DIGEST = "a".repeat(64);

describe("platform Logic isolated Function execution", () => {
  it("routes a published Code Repository Function through the attached tenant executor", async () => {
    const tenants: unknown[] = [];
    const executor = artifactExecutor({ output: 42 });
    const logic = createStaticLogicService({
      appRoot: process.cwd(),
      storage: { namespace: "isolated-function-service-test" },
      persistence: createMemoryPlatformPersistence(),
      version: "isolated-function-service-test",
      functions: [functionDefinition()],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      isolatedArtifactExecutor: (tenant) => {
        tenants.push(tenant);
        return executor;
      }
    });

    const response = await logic.runFunction({
      functionId: "function.serverless",
      input: { value: 21 },
      mode: "read_only",
      actor: "user-one",
      organizationId: "org-one",
      spaceId: "space-one"
    });

    assert.equal(response.run.status, "completed");
    assert.deepEqual(response.run.outputs, { result: 42 });
    assert.deepEqual(tenants, [{ organizationId: "org-one", spaceId: "space-one" }]);
  });

  it("verifies the immutable build before persisting a publish-ready Function version", async () => {
    const logic = createStaticLogicService({
      appRoot: process.cwd(),
      storage: { namespace: "isolated-function-publication-test" },
      persistence: createMemoryPlatformPersistence(),
      version: "isolated-function-publication-test",
      functions: [],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      isolatedArtifactExecutor: () => artifactExecutor({
        build: { ...buildRecord(), repoId: "other-repository" }
      })
    });

    await assert.rejects(
      logic.upsertDraft({
        draftId: "serverless-function-draft",
        status: "publish_ready",
        definition: functionDefinition(),
        validationProblems: [],
        actor: "publisher",
        organizationId: "org-one",
        spaceId: "space-one"
      }),
      /different Code Repository/
    );
  });

  it("executes the exact immutable artifact and validates the declared output", async () => {
    const calls: unknown[] = [];
    const executor = artifactExecutor({
      output: 42,
      onExecute: (...args) => calls.push(args)
    });
    const run = await executeIsolatedLogicFunction(
      functionDefinition(),
      {
        functionId: "function.serverless",
        input: { value: 21 },
        mode: "read_only",
        actor: "user-one"
      },
      "read_only",
      executor
    );

    assert.equal(run.status, "completed");
    assert.deepEqual(run.outputs, { result: 42 });
    assert.equal(run.telemetry?.spans[0]?.attributes["foundry.function.artifact_sha256"], DIGEST);
    assert.deepEqual(calls[0], [
      "build-one",
      { entrypoint: "main.js", input: { value: 21 }, arguments: [21], timeoutMs: 60_000 },
      "user-one",
      {
        expectedArtifactSha256: DIGEST,
        functionRuntime: {
          isolation: "container",
          runtimeKind: "typescript_v2",
          deployment: "serverless",
          memoryMb: 1024,
          snapshotMode: "default"
        },
        signal: undefined
      }
    ]);
  });

  it("dispatches deployed Functions only through the matching running repository deployment", async () => {
    const persistence = createMemoryPlatformPersistence();
    const storage = { namespace: "deployed-function-execution-test" };
    const definition = functionDefinition("deployed");
    const artifactCalls: unknown[] = [];
    const deployedCalls: unknown[] = [];
    const executor = artifactExecutor({
      output: 99,
      onExecute: (...args) => artifactCalls.push(args)
    });
    const runtime: LogicFunctionDeploymentRuntime = {
      start: async () => ({ runtimeId: "runtime-one", replicas: 1 }),
      stop: async () => undefined,
      execute: async (...args) => {
        deployedCalls.push(args);
        return executionResponse(42);
      }
    };
    await saveLogicFunctionDeployment({
      persistence,
      storage,
      definition,
      configuration: {
        cpuCores: 1,
        gpuCount: 0,
        memoryMb: 2_048,
        minReplicas: 1,
        maxReplicas: 2,
        environment: []
      },
      start: true,
      actor: "release-manager",
      artifactExecutor: executor,
      runtime
    });
    const logic = createStaticLogicService({
      appRoot: process.cwd(),
      storage,
      persistence,
      version: "deployed-function-execution-test",
      functions: [definition],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      isolatedArtifactExecutor: () => executor,
      deploymentRuntime: runtime
    });

    const response = await logic.runFunction({
      functionId: definition.id,
      version: definition.version,
      input: { value: 21 },
      mode: "read_only",
      actor: "user-one"
    });

    assert.equal(response.run.status, "completed");
    assert.deepEqual(response.run.outputs, { result: 42 });
    assert.equal(artifactCalls.length, 0);
    assert.equal(deployedCalls.length, 1);
    assert.equal(
      ((deployedCalls[0] as unknown[])[0] as { deploymentId: string }).deploymentId,
      (await logic.getFunctionDeployment?.(definition.id))?.deploymentId
    );
    assert.deepEqual((deployedCalls[0] as unknown[])[2], {
      buildId: "build-one",
      artifactSha256: DIGEST,
      entrypoint: "main.js",
      input: { value: 21 },
      arguments: [21],
      timeoutMs: 60_000,
      actor: "user-one"
    });
  });

  it("fails closed instead of running a deployed Function in a one-shot container", async () => {
    const definition = functionDefinition("deployed");
    const executor = artifactExecutor({ output: 42 });
    await assert.rejects(
      executeIsolatedLogicFunction(
        definition,
        { functionId: definition.id, input: { value: 21 }, mode: "read_only" },
        "read_only",
        executor
      ),
      /requires a running repository deployment/
    );
  });

  it("passes the version memory and snapshot configuration to the container executor", async () => {
    const calls: unknown[] = [];
    const definition = functionDefinition();
    definition.runtime!.configurableResources = ["timeout", "memory", "snapshot"];
    definition.runtimeConfiguration = {
      timeoutMs: 120_000,
      memoryMb: 4_096,
      snapshotMode: "enabled"
    };
    await executeIsolatedLogicFunction(
      definition,
      {
        functionId: "function.serverless",
        input: { value: 21 },
        mode: "read_only",
        actor: "user-one"
      },
      "read_only",
      artifactExecutor({ output: 42, onExecute: (...args) => calls.push(args) })
    );

    assert.deepEqual((calls[0] as unknown[])[3], {
      expectedArtifactSha256: DIGEST,
      functionRuntime: {
        isolation: "container",
        runtimeKind: "typescript_v2",
        deployment: "serverless",
        memoryMb: 4_096,
        snapshotMode: "enabled"
      },
      signal: undefined
    });
    assert.equal(((calls[0] as unknown[])[1] as { timeoutMs: number }).timeoutMs, 120_000);
  });

  it("fails closed when worker output violates the Function signature", async () => {
    const run = await executeIsolatedLogicFunction(
      functionDefinition(),
      { functionId: "function.serverless", input: { value: 21 }, mode: "read_only" },
      "read_only",
      artifactExecutor({ output: "forty-two" })
    );

    assert.equal(run.status, "failed");
    assert.deepEqual(run.outputs, {});
    assert.equal(run.problems[0]?.code, "logic_isolated_output_type_mismatch");
  });

  it("preserves declared FunctionsResult errors and rejects undeclared names", async () => {
    const definition = functionDefinition();
    definition.runtime!.kind = "typescript_v1";
    definition.returnsResult = true;
    definition.errorTypes = [{ name: "InvalidValue", valueType: "number" }];
    const accepted = await executeIsolatedLogicFunction(
      definition,
      { functionId: definition.id, input: { value: 21 }, mode: "read_only" },
      "read_only",
      artifactExecutor({
        output: { type: "err", error: { name: "InvalidValue", value: 21 } }
      })
    );
    assert.equal(accepted.status, "completed");
    assert.deepEqual(accepted.outputs.result, {
      type: "err",
      error: { name: "InvalidValue", value: 21 }
    });

    const rejected = await executeIsolatedLogicFunction(
      definition,
      { functionId: definition.id, input: { value: 21 }, mode: "read_only" },
      "read_only",
      artifactExecutor({
        output: { type: "err", error: { name: "NotDeclared", value: 21 } }
      })
    );
    assert.equal(rejected.status, "failed");
    assert.equal(rejected.problems[0]?.code, "logic_isolated_result_error_undeclared");
  });

  it("converts all official TypeScript infrastructure failures into FunctionsResult errors", async () => {
    const definition = functionDefinition();
    definition.runtime!.kind = "typescript_v1";
    definition.returnsResult = true;
    definition.errorTypes = [{ name: "InvalidValue", valueType: "number" }];
    const variants = [
      ["cpu_timeout", "FunctionsTypeScriptExecutorService:CpuTimeoutError"],
      ["wall_timeout", "FunctionsTypeScriptExecutorService:WallTimeoutError"],
      ["out_of_memory", "FunctionsTypeScriptExecutorService:OutOfMemoryError"],
      ["runtime", "FunctionsTypeScriptExecutorService:RuntimeError"]
    ] as const;

    for (const [failureType, name] of variants) {
      const run = await executeIsolatedLogicFunction(
        definition,
        { functionId: definition.id, input: { value: 21 }, mode: "read_only" },
        "read_only",
        artifactExecutor({
          execution: {
            ...executionResponse(undefined),
            status: "failed",
            error: "internal worker detail that must not escape",
            failureType
          }
        })
      );
      assert.equal(run.status, "completed");
      assert.deepEqual(run.outputs.result, {
        type: "err",
        error: { name, value: {} }
      });
      assert.doesNotMatch(JSON.stringify(run.outputs), /internal worker detail/);
    }
  });

  it("normalizes staged TypeScript v2 edits into the governed Action edit-plan contract", async () => {
    const definition = functionDefinition();
    definition.outputs = [{
      id: "ontologyEditPlan",
      label: { default: "Ontology edit plan" },
      type: "action_proposal",
      required: true
    }];
    const edits = [{
      id: "edit-1",
      kind: "update_object",
      objectTypeId: "Aircraft",
      objectId: "aircraft-1",
      properties: { arrived: true }
    }];
    const run = await executeIsolatedLogicFunction(
      definition,
      { functionId: definition.id, input: { value: 21 }, mode: "read_only" },
      "read_only",
      artifactExecutor({ output: edits })
    );

    assert.equal(run.status, "completed");
    assert.deepEqual(run.outputs.ontologyEditPlan, { version: "1", edits });
  });

  it("keeps staged-write return values while attaching the hidden atomic edit plan", async () => {
    const edits = [{
      id: "edit-1",
      kind: "update_object",
      objectTypeId: "Employee",
      objectId: "employee-1",
      properties: { active: true }
    }];
    const run = await executeIsolatedLogicFunction(
      functionDefinition(),
      { functionId: "function.serverless", input: { value: 21 }, mode: "read_only" },
      "read_only",
      artifactExecutor({ output: 42, stagedEdits: edits })
    );

    assert.equal(run.status, "completed");
    assert.deepEqual(run.outputs, {
      result: 42,
      ontologyEditPlan: { version: "1", edits }
    });
  });

  it("validates, forwards, and persists streaming chunks in order", async () => {
    const definition = functionDefinition();
    definition.streaming = true;
    const persistence = createMemoryPlatformPersistence();
    const received: unknown[] = [];
    const logic = createStaticLogicService({
      appRoot: process.cwd(),
      storage: { namespace: "isolated-function-streaming-test" },
      persistence,
      version: "isolated-function-streaming-test",
      functions: [definition],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      isolatedArtifactExecutor: () => artifactExecutor({ streamChunks: [2, 4, 8] })
    });

    const response = await logic.runFunction(
      {
        functionId: definition.id,
        input: { value: 21 },
        mode: "read_only",
        actor: "user-one"
      },
      {
        onStreamChunk: async (chunk) => {
          assert.equal(chunk.index, received.length);
          received.push(chunk.value);
          await Promise.resolve();
        }
      }
    );

    assert.deepEqual(received, [2, 4, 8]);
    assert.deepEqual(response.run.outputs, { result: [2, 4, 8] });
    const persisted = (await logic.listRuns(10)).find((run) => run.functionId === definition.id);
    assert.deepEqual(persisted?.outputs, { result: [2, 4, 8] });
  });

  it("stops a stream before exposing a chunk that violates the declared output type", async () => {
    const definition = functionDefinition();
    definition.streaming = true;
    const received: unknown[] = [];

    await assert.rejects(
      executeIsolatedLogicFunction(
        definition,
        { functionId: definition.id, input: { value: 21 }, mode: "read_only" },
        "read_only",
        artifactExecutor({ streamChunks: [2, "invalid", 8] }),
        {
          preview: false,
          onStreamChunk: async (chunk) => {
            received.push(chunk.value);
          }
        }
      ),
      /chunk 1 does not match declared type integer/
    );
    assert.deepEqual(received, [2]);
  });

  it("rejects a build that does not match the published repository and digest", async () => {
    const executor = artifactExecutor({
      build: {
        ...buildRecord(),
        repoId: "other-repository"
      }
    });
    await assert.rejects(
      executeIsolatedLogicFunction(
        functionDefinition(),
        { functionId: "function.serverless", input: { value: 21 }, mode: "read_only" },
        "read_only",
        executor
      ),
      /different Code Repository/
    );
  });

  it("rolls back by publishing a new immutable version pinned to the prior artifact", async () => {
    const secondDigest = "c".repeat(64);
    const first = functionDefinition();
    const second: LogicFunctionDefinition = {
      ...functionDefinition(),
      version: "1.1.0",
      source: {
        ...functionDefinition().source!,
        artifact: {
          buildId: "build-two",
          artifactSha256: secondDigest,
          entrypoint: "main.js"
        }
      },
      updatedAt: "2026-07-28T01:00:00.000Z"
    };
    const logic = createStaticLogicService({
      appRoot: process.cwd(),
      storage: { namespace: "isolated-function-rollback-test" },
      persistence: createMemoryPlatformPersistence(),
      version: "isolated-function-rollback-test",
      functions: [],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      isolatedArtifactExecutor: () => artifactExecutor({
        getBuild: (buildId) => buildId === "build-two"
          ? buildRecord("build-two", secondDigest)
          : buildRecord()
      })
    });
    let publishedFunctionId = "";
    for (const definition of [first, second]) {
      const published = await logic.upsertDraft({
        draftId: "release-draft",
        status: "publish_ready",
        definition,
        validationProblems: [],
        actor: "publisher"
      });
      publishedFunctionId = published.draft.publishedFunctionId!;
    }

    const rolledBack = await logic.rollbackFunctionVersion?.(
      publishedFunctionId,
      {
        sourceVersion: "1.0.0",
        targetVersion: "1.1.1",
        reason: "Regression in 1.1.0"
      },
      "release-manager"
    );

    assert.equal(rolledBack?.draft.definition.version, "1.1.1");
    assert.equal(
      rolledBack?.draft.definition.source?.artifact?.artifactSha256,
      DIGEST
    );
    const versions = await logic.listFunctionVersions?.(publishedFunctionId);
    const release = versions?.find((record) => record.version === "1.1.1");
    assert.deepEqual(release?.release, {
      kind: "rollback",
      sourceVersion: "1.0.0",
      reason: "Regression in 1.1.0",
      buildId: "build-one",
      artifactSha256: DIGEST
    });
  });
});

function artifactExecutor(options: {
  output?: unknown;
  stagedEdits?: unknown[];
  streamChunks?: unknown[];
  build?: CodeBuildRecord;
  getBuild?: (buildId: string) => CodeBuildRecord;
  onExecute?: (...args: unknown[]) => void;
  execution?: CodeBuildExecutionResponse;
}): LogicIsolatedArtifactExecutor {
  return {
    getBuild: async (buildId) => options.getBuild?.(buildId) ?? options.build ?? buildRecord(),
    executeBuild: async (...args) => {
      options.onExecute?.(...args);
      if (options.execution) return options.execution;
      if (options.streamChunks) {
        const executionOptions = args[3];
        for (const [index, value] of options.streamChunks.entries()) {
          await executionOptions?.onStreamChunk?.(value, index);
        }
        return {
          ...executionResponse(options.streamChunks),
          streamed: true,
          streamChunkCount: options.streamChunks.length
        };
      }
      return {
        ...executionResponse(options.output),
        ...(options.stagedEdits ? { stagedEdits: options.stagedEdits } : {})
      };
    }
  };
}

function functionDefinition(
  deployment: "serverless" | "deployed" = "serverless"
): LogicFunctionDefinition {
  return {
    id: "function.serverless",
    familyId: "function.serverless",
    title: { default: "Serverless function" },
    description: { default: "Runs from an immutable Code Repository artifact." },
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
    inputs: [{ id: "value", label: { default: "Value" }, type: "integer", required: true }],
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
      deployment,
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

function buildRecord(buildId = "build-one", digest = DIGEST): CodeBuildRecord {
  return {
    buildId,
    repoId: "repository-one",
    branch: "main",
    status: "succeeded",
    requestedAt: "2026-07-28T00:00:00.000Z",
    completedAt: "2026-07-28T00:00:01.000Z",
    requestedBy: "user-one",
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
      sha256: digest,
      sourceDigest: "b".repeat(64),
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

function executionResponse(output: unknown): CodeBuildExecutionResponse {
  return {
    ok: true,
    buildId: "build-one",
    artifactSha256: DIGEST,
    entrypoint: "main.js",
    runtime: "node",
    status: "succeeded",
    startedAt: "2026-07-28T00:00:02.000Z",
    completedAt: "2026-07-28T00:00:03.000Z",
    durationMs: 1_000,
    output,
    logs: []
  };
}
