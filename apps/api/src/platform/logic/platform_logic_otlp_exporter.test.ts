import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { LogicFunctionDefinition, LogicFunctionRunRecord } from "#shared/logic";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { createStaticLogicService } from "./platform_logic.js";
import { createOtlpHttpLogicTelemetryExporter } from "./platform_logic_otlp_exporter.js";

describe("Functions OTLP telemetry", () => {
  it("exports logs, traces, and metrics with tenant scope", async () => {
    const requests: Array<{ path: string; body: unknown }> = [];
    const exporter = createOtlpHttpLogicTelemetryExporter({
      endpoint: "https://otel.example/collector",
      headers: { authorization: "Bearer telemetry-token" },
      fetchImpl: (async (input, init) => {
        requests.push({
          path: new URL(String(input)).pathname,
          body: JSON.parse(String(init?.body))
        });
        return new Response(null, { status: 200 });
      }) as typeof fetch
    });
    await exporter.exportRun(runRecord(), {
      organizationId: "org-functions",
      spaceId: "space-functions"
    });
    assert.deepEqual(requests.map((request) => request.path).sort(), [
      "/collector/v1/logs",
      "/collector/v1/metrics",
      "/collector/v1/traces"
    ]);
    assert.match(JSON.stringify(requests), /foundry\.organization\.id/);
    assert.match(JSON.stringify(requests), /org-functions/);
    assert.match(JSON.stringify(requests), /foundry\.function\.execution\.duration/);
  });

  it("requires TLS except for an explicitly enabled local collector", () => {
    assert.throws(
      () => createOtlpHttpLogicTelemetryExporter({ endpoint: "http://otel.example" }),
      /must use HTTPS/
    );
    assert.doesNotThrow(() => createOtlpHttpLogicTelemetryExporter({
      endpoint: "http://127.0.0.1:4318",
      allowInsecureLocalhost: true
    }));
  });

  it("persists a warning without failing a completed Function when export is unavailable", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "foundry-functions-otlp-"));
    try {
      const definition = functionDefinition();
      const logic = createStaticLogicService({
        appRoot,
        storage: { namespace: "functions-otlp" },
        persistence: createMemoryPlatformPersistence(),
        version: "functions-otlp-v1",
        functions: [definition],
        evalSuites: [],
        gaps: [],
        nextActions: [],
        telemetryExporter: {
          exportRun: async () => {
            throw new Error("collector unavailable");
          }
        }
      });
      const response = await logic.runFunction({
        functionId: definition.id,
        input: {},
        mode: "read_only",
        organizationId: "org-functions",
        spaceId: "space-functions"
      });
      assert.equal(response.run.status, "completed");
      assert.ok(response.run.telemetry?.logs.some((log) =>
        log.attributes["foundry.telemetry.export_status"] === "failed"
      ));
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });
});

function runRecord(): LogicFunctionRunRecord {
  return {
    runId: "run-otlp",
    functionId: "logic.telemetry",
    functionVersion: "1.0.0",
    status: "completed",
    mode: "read_only",
    startedAt: "2026-07-28T00:00:00.000Z",
    completedAt: "2026-07-28T00:00:01.000Z",
    input: {},
    outputs: {},
    blocks: [],
    trace: [],
    telemetry: {
      logs: [{
        timestamp: "2026-07-28T00:00:01.000Z",
        severity: "info",
        body: "completed",
        attributes: { "foundry.function.run_id": "run-otlp" }
      }],
      spans: [{
        spanId: "run-otlp:root",
        name: "foundry.function.execute",
        startedAt: "2026-07-28T00:00:00.000Z",
        completedAt: "2026-07-28T00:00:01.000Z",
        durationMs: 1_000,
        status: "ok",
        attributes: { "foundry.function.run_id": "run-otlp" }
      }],
      metrics: { executionDurationMs: 1_000 }
    },
    problems: [],
    proposalRequired: false,
    audit: { toolCalls: 0, actionProposals: 0, llmBlocks: 0 }
  };
}

function functionDefinition(): LogicFunctionDefinition {
  return {
    id: "logic.telemetry",
    title: "Telemetry",
    description: "Telemetry",
    version: "1.0.0",
    status: "stable",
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
      auditLevel: "summary"
    },
    evalSuiteIds: [],
    tags: [],
    updatedAt: "2026-07-28T00:00:00.000Z"
  };
}
