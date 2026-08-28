import { describe, expect, it } from "vitest";
import type { LogicFunctionDefinition, LogicFunctionRunRecord } from "../../../shared/types";
import { functionPerformanceSnapshot } from "./functionPerformanceModel";

describe("Function performance model", () => {
  it("builds an official waterfall, compute overhead, and input guidance from persisted evidence", () => {
    const snapshot = functionPerformanceSnapshot(definition(), [run()]);

    expect(snapshot.fixedOverheadComputeSeconds).toBe(4);
    expect(snapshot.measuredExecutionSeconds).toBe(0.2);
    expect(snapshot.externalCalls).toBe(2);
    expect(snapshot.operations.map((operation) => operation.label)).toEqual([
      "Execute function",
      "Load objects from arguments"
    ]);
    expect(snapshot.operations[1]).toMatchObject({
      offsetPercent: 10,
      widthPercent: 50
    });
    expect(snapshot.guidance.map((item) => item.id)).toEqual([
      "object-set-input",
      "single-object-input"
    ]);
  });

  it("does not synthesize waterfall operations without a persisted run", () => {
    const snapshot = functionPerformanceSnapshot(definition(), []);
    expect(snapshot.operations).toEqual([]);
    expect(snapshot.fixedOverheadComputeSeconds).toBe(0);
    expect(snapshot.measuredExecutionSeconds).toBe(0);
  });
});

function definition(): LogicFunctionDefinition {
  return {
    id: "logic.performance",
    title: { default: "Performance" },
    description: { default: "" },
    version: "1.0.0",
    status: "stable",
    inputs: [{
      id: "aircraft",
      label: { default: "Aircraft" },
      type: "object_set",
      objectTypeId: "aircraft",
      required: true
    }, {
      id: "employee",
      label: { default: "Employee" },
      type: "object",
      objectTypeId: "employee",
      required: true
    }],
    outputs: [],
    blocks: [],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: { objectTypeIds: ["aircraft", "employee"], readPolicy: "current_user" },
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

function run(): LogicFunctionRunRecord {
  return {
    runId: "run-performance",
    functionId: "logic.performance",
    functionVersion: "1.0.0",
    status: "completed",
    mode: "read_only",
    startedAt: "2026-07-28T00:00:00.000Z",
    completedAt: "2026-07-28T00:00:00.200Z",
    input: {},
    outputs: {},
    blocks: [],
    trace: [],
    telemetry: {
      logs: [],
      spans: [{
        spanId: "root",
        name: "foundry.function.execute",
        startedAt: "2026-07-28T00:00:00.000Z",
        completedAt: "2026-07-28T00:00:00.200Z",
        durationMs: 200,
        status: "ok",
        attributes: {}
      }, {
        spanId: "load",
        parentSpanId: "root",
        name: "foundry.function.block.query_objects",
        startedAt: "2026-07-28T00:00:00.020Z",
        completedAt: "2026-07-28T00:00:00.120Z",
        durationMs: 100,
        status: "ok",
        attributes: { "foundry.function.block_kind": "query_objects" }
      }],
      metrics: { executionDurationMs: 200 }
    },
    problems: [],
    proposalRequired: false,
    audit: { toolCalls: 1, actionProposals: 0, llmBlocks: 1 }
  };
}
