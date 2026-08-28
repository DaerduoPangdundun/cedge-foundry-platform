import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CodeBuildRecord } from "#shared/code";
import type { DataConnectionRegistryResponse } from "#shared/data-connection";
import type { LogicFunctionDefinition } from "#shared/logic";
import {
  PIPELINE_PYTHON_UDF_PREVIEW_CONCURRENCY,
  previewPipelinePythonFunctionUdf,
  publishPipelinePythonFunctionUdf
} from "./python_function_udf.js";
import { buildPipelinePreview } from "./preview.js";
import { createPipelineService } from "../core/service.js";

const DIGEST = "a".repeat(64);

describe("Pipeline Builder Python Function UDF", () => {
  it("publishes an immutable Python sidecar contract without requiring Function deployment", () => {
    const udf = publishPipelinePythonFunctionUdf(definition(), build(), registry());
    assert.equal(udf.executionMode, "pipeline_sidecar");
    assert.equal(udf.requiresDeployment, false);
    assert.deepEqual(udf.artifact, {
      buildId: "build-python",
      artifactSha256: DIGEST,
      entrypoint: "main.py",
      functionName: "score"
    });
    assert.deepEqual(udf.sourceIds, ["weather"]);
  });

  it("maps columns and parameters into row-wise sidecar calls for preview", async () => {
    const udf = publishPipelinePythonFunctionUdf(definition(), build(), registry());
    const calls: unknown[] = [];
    const preview = await previewPipelinePythonFunctionUdf({
      udf,
      inputBindings: {
        value: { kind: "column", columnKey: "amount" },
        multiplier: { kind: "parameter", value: 2 }
      },
      outputColumns: { result: "score" }
    }, [{ amount: 3 }, { amount: 5 }], async (request) => {
      calls.push(request);
      return {
        ok: true,
        output: Number(request.arguments[0]) * Number(request.arguments[1])
      };
    });
    assert.deepEqual(preview.rows, [
      { amount: 3, score: 6 },
      { amount: 5, score: 10 }
    ]);
    assert.equal(preview.sidecar.deployedFunctionRequired, false);
    assert.equal(preview.sidecar.dynamicallyScaled, true);
    assert.deepEqual(calls, [{
      buildId: "build-python",
      artifactSha256: DIGEST,
      entrypoint: "main.py",
      functionName: "score",
      arguments: [3, 2]
    }, {
      buildId: "build-python",
      artifactSha256: DIGEST,
      entrypoint: "main.py",
      functionName: "score",
      arguments: [5, 2]
    }]);
  });

  it("bounds sidecar calls while preserving preview row order", async () => {
    const udf = publishPipelinePythonFunctionUdf(definition(), build(), registry());
    const rows = Array.from(
      { length: PIPELINE_PYTHON_UDF_PREVIEW_CONCURRENCY * 3 },
      (_, index) => ({ amount: index })
    );
    let active = 0;
    let peak = 0;

    const preview = await previewPipelinePythonFunctionUdf({
      udf,
      inputBindings: {
        value: { kind: "column", columnKey: "amount" },
        multiplier: { kind: "parameter", value: 2 }
      },
      outputColumns: { result: "score" }
    }, rows, async (request) => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise<void>((resolve) => setImmediate(resolve));
      active -= 1;
      return {
        ok: true,
        output: Number(request.arguments[0]) * Number(request.arguments[1])
      };
    });

    assert.equal(peak, PIPELINE_PYTHON_UDF_PREVIEW_CONCURRENCY);
    assert.deepEqual(
      preview.rows.map((row) => row.score),
      rows.map((row) => row.amount * 2)
    );
  });

  it("dispatches the canonical Pipeline preview request through the sidecar executor", async () => {
    const udf = publishPipelinePythonFunctionUdf(definition(), build(), registry());
    const preview = await buildPipelinePreview({
      registry: async () => registry(),
      sourcePreview: async () => ({
        ok: true,
        kind: "data_connection_source_preview",
        generatedAt: "2026-07-28T00:00:00.000Z",
        sourceId: "weather",
        sourceName: "Weather",
        fields: [{ name: "amount", type: "double", origin: "weather" }],
        rows: [["3"], ["5"]],
        rowCount: 2,
        masked: false,
        provenance: {
          actionable: true,
          actionability: "actionable_snapshot",
          syncIds: [],
          security: { markings: [] },
          diagnostics: []
        }
      })
    } as never, {
      nodeKind: "pythonFunction",
      pythonFunction: {
        input: { nodeKind: "source", sourceId: "weather" },
        transform: {
          udf,
          inputBindings: {
            value: { kind: "column", columnKey: "amount" },
            multiplier: { kind: "parameter", value: 2 }
          },
          outputColumns: { result: "score" }
        }
      }
    }, {}, undefined, undefined, async (request) => ({
      ok: true,
      output: Number(request.arguments[0]) * Number(request.arguments[1])
    }));

    assert.equal(preview.ok, true);
    assert.equal(preview.nodeKind, "pythonFunction");
    assert.equal(preview.provenance.provider, "python_function_udf_preview");
    assert.deepEqual(preview.rows, [["3", "6"], ["5", "10"]]);
  });

  it("binds Pipeline preview to the tenant code service and hardened container runtime", async () => {
    const udf = publishPipelinePythonFunctionUdf(definition(), build(), registry());
    const executions: unknown[][] = [];
    const code: any = {
      forTenant: () => code,
      builds: {
        executeBuild: async (...args: unknown[]) => {
          executions.push(args);
          return {
            ok: true,
            buildId: "build-python",
            artifactSha256: DIGEST,
            entrypoint: "main.py",
            functionName: "score",
            runtime: "python",
            status: "succeeded",
            startedAt: "2026-07-28T00:00:00.000Z",
            completedAt: "2026-07-28T00:00:00.010Z",
            durationMs: 10,
            output: 6,
            logs: []
          };
        }
      }
    };
    const service = createPipelineService({
      code: () => code,
      dataConnection: {
        registry: async () => registry(),
        sourcePreview: async () => ({
          ok: true,
          kind: "data_connection_source_preview",
          generatedAt: "2026-07-28T00:00:00.000Z",
          sourceId: "weather",
          sourceName: "Weather",
          fields: [{ name: "amount", type: "double", origin: "weather" }],
          rows: [["3"]],
          rowCount: 1,
          masked: false,
          provenance: {
            actionable: true,
            actionability: "actionable_snapshot",
            syncIds: [],
            security: { markings: [] },
            diagnostics: []
          }
        })
      } as never
    });

    const preview = await service.preview({
      nodeKind: "pythonFunction",
      pythonFunction: {
        input: { nodeKind: "source", sourceId: "weather" },
        transform: {
          udf,
          inputBindings: {
            value: { kind: "column", columnKey: "amount" },
            multiplier: { kind: "parameter", value: 2 }
          },
          outputColumns: { result: "score" }
        }
      }
    }, {
      actor: "user-1",
      organizationId: "organization-1",
      spaceId: "space-1"
    });

    assert.deepEqual(preview.rows, [["3", "6"]]);
    assert.equal(executions[0]?.[0], "build-python");
    assert.equal(executions[0]?.[2], "user-1");
    assert.deepEqual(executions[0]?.[3], {
      expectedArtifactSha256: DIGEST,
      functionRuntime: {
        isolation: "container",
        runtimeKind: "python",
        deployment: "serverless",
        memoryMb: 512,
        snapshotMode: "default"
      }
    });
  });
});

function definition(): LogicFunctionDefinition {
  return {
    id: "python-score",
    rid: "ri.function.main.python-score",
    apiName: "pythonScore",
    title: { default: "Python score" },
    description: { default: "Scores pipeline rows." },
    version: "1.0.0",
    status: "stable",
    inputs: [{
      id: "value",
      label: { default: "Value" },
      type: "double",
      required: true
    }, {
      id: "multiplier",
      label: { default: "Multiplier" },
      type: "double",
      required: true
    }],
    outputs: [{
      id: "result",
      label: { default: "Result" },
      type: "double",
      required: true
    }],
    source: {
      kind: "code_repository",
      language: "python",
      artifact: {
        buildId: "build-python",
        artifactSha256: DIGEST,
        entrypoint: "main.py",
        functionName: "score"
      }
    },
    runtime: {
      kind: "python",
      deployment: "serverless",
      language: "python",
      supportsConfiguration: true,
      configurableResources: ["timeout", "memory"],
      isolated: true
    },
    streaming: false,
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
    evalSuiteIds: [],
    tags: [],
    updatedAt: "2026-07-28T00:00:00.000Z"
  } as unknown as LogicFunctionDefinition;
}

function build(): CodeBuildRecord {
  return {
    buildId: "build-python",
    repoId: "python-repo",
    branch: "main",
    status: "succeeded",
    requestedAt: "2026-07-28T00:00:00.000Z",
    completedAt: "2026-07-28T00:00:01.000Z",
    requestedBy: "builder",
    durationMs: 1_000,
    summary: {
      filesChecked: 1,
      transforms: 1,
      inputs: 0,
      outputs: 1,
      diagnostics: 0,
      errors: 0,
      warnings: 0
    },
    diagnostics: [],
    transforms: [],
    lineage: {
      repoId: "python-repo",
      generatedAt: "2026-07-28T00:00:01.000Z",
      transforms: [],
      nodes: [],
      edges: [],
      diagnostics: []
    },
    logs: [],
    artifact: {
      formatVersion: 1,
      artifactRef: "blob://python",
      sha256: DIGEST,
      sourceDigest: "b".repeat(64),
      sizeBytes: 100,
      mediaType: "application/vnd.foundry.code-build.v1+json+gzip",
      files: 1,
      compiledFiles: 1,
      entrypoints: ["main.py"],
      languages: ["python"],
      queries: [{
        apiName: "pythonScore",
        entrypoint: "main.py",
        functionName: "score",
        runtime: "python"
      }],
      sourceImports: {
        formatVersion: 1,
        sources: [{
          rid: "ri.source.main.weather",
          sourceId: "weather",
          apiName: "weatherApi",
          endpoint: "https://weather.example.test",
          authMode: "none",
          secretNames: [],
          webhooks: []
        }]
      },
      publishedAt: "2026-07-28T00:00:01.000Z"
    }
  };
}

function registry(): DataConnectionRegistryResponse {
  return {
    sources: [{
      id: "weather",
      rid: "ri.source.main.weather",
      status: "ready",
      capabilities: ["use_in_code"],
      codeImport: {
        apiName: "weatherApi",
        allowImport: true,
        enableExports: true,
        certificateChainConfigured: true,
        allowPipelineImport: true
      }
    }]
  } as unknown as DataConnectionRegistryResponse;
}
