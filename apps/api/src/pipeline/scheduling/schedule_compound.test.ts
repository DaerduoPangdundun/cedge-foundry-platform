import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PipelineBuildScheduleRecord, PipelineBuildScheduleRunRecord } from "#shared/pipeline";
import { pipelineBuildSchedulesFromUnknown } from "./schedules.js";
import {
  pipelineScheduleAfterBaseline,
  pipelineScheduleAfterRun,
  pipelineScheduleDecision
} from "./schedule_execution.js";
import { registry } from "../core/service_test_support.js";

describe("pipeline compound schedule triggers", () => {
  it("requires both governed events for AND and preserves the first event until the second arrives", () => {
    const currentRegistry = registry();
    currentRegistry.syncs[0]!.lastRunAt = "2026-07-31T01:00:00.000Z";
    const schedule = compoundSchedule("and");
    const baseline = pipelineScheduleDecision(schedule, currentRegistry, "2026-07-31T02:00:00.000Z", "2026-07-31T01:00:00.000Z");
    assert.equal(baseline.status, "baseline");
    if (baseline.status !== "baseline") throw new Error("expected compound baseline");
    const baselined = pipelineScheduleAfterBaseline(
      schedule,
      undefined,
      "2026-07-31T02:00:00.000Z",
      baseline.triggerKind,
      baseline.observedTriggerAtByIndex
    );

    currentRegistry.syncs[0]!.lastRunAt = "2026-07-31T02:30:00.000Z";
    assert.deepEqual(
      pipelineScheduleDecision(baselined, currentRegistry, "2026-07-31T03:00:00.000Z", "2026-07-31T01:00:00.000Z"),
      { status: "idle" }
    );

    const due = pipelineScheduleDecision(baselined, currentRegistry, "2026-07-31T03:00:00.000Z", "2026-07-31T02:30:00.000Z");
    assert.equal(due.status, "due");
    if (due.status !== "due") throw new Error("expected compound AND due");
    const run: PipelineBuildScheduleRunRecord = {
      runId: "run-compound-and",
      triggerKind: "compound",
      status: "succeeded",
      startedAt: "2026-07-31T03:00:00.000Z",
      finishedAt: "2026-07-31T03:01:00.000Z",
      observedTriggerAtByIndex: due.observedTriggerAtByIndex
    };
    assert.deepEqual(pipelineScheduleAfterRun(baselined, run).lastObservedTriggerAtByIndex, {
      "0": "2026-07-31T02:30:00.000Z",
      "1": "2026-07-31T02:30:00.000Z"
    });
  });

  it("fires OR when either governed event advances", () => {
    const currentRegistry = registry();
    currentRegistry.syncs[0]!.lastRunAt = "2026-07-31T01:00:00.000Z";
    const schedule = compoundSchedule("or");
    const baseline = pipelineScheduleDecision(schedule, currentRegistry, "2026-07-31T02:00:00.000Z", "2026-07-31T01:00:00.000Z");
    if (baseline.status !== "baseline") throw new Error("expected compound baseline");
    const baselined = pipelineScheduleAfterBaseline(schedule, undefined, "2026-07-31T02:00:00.000Z", "compound", baseline.observedTriggerAtByIndex);
    const due = pipelineScheduleDecision(baselined, currentRegistry, "2026-07-31T03:00:00.000Z", "2026-07-31T02:00:00.000Z");
    assert.equal(due.status, "due");
    assert.equal(due.triggerKind, "compound");
  });

  it("fails closed when an event has no governed timestamp", () => {
    const currentRegistry = registry();
    currentRegistry.syncs[0]!.lastRunAt = undefined;
    assert.deepEqual(
      pipelineScheduleDecision(compoundSchedule("and"), currentRegistry, "2026-07-31T02:00:00.000Z"),
      { status: "unavailable" }
    );
  });

  it("round-trips compound trigger and per-condition observations", () => {
    const parsed = pipelineBuildSchedulesFromUnknown([{
      ...compoundSchedule("and"),
      lastObservedTriggerAtByIndex: {
        "0": "2026-07-31T01:00:00.000Z",
        "1": "2026-07-31T01:00:00.000Z"
      },
      lastRun: {
        runId: "run-compound",
        triggerKind: "compound",
        status: "succeeded",
        startedAt: "2026-07-31T02:00:00.000Z",
        finishedAt: "2026-07-31T02:01:00.000Z",
        observedTriggerAtByIndex: {
          "0": "2026-07-31T02:00:00.000Z",
          "1": "2026-07-31T02:00:00.000Z"
        }
      }
    }]);
    assert.equal(parsed[0]!.trigger.kind, "compound");
    assert.equal(parsed[0]!.trigger.operator, "and");
    assert.deepEqual(parsed[0]!.lastObservedTriggerAtByIndex, {
      "0": "2026-07-31T01:00:00.000Z",
      "1": "2026-07-31T01:00:00.000Z"
    });
    assert.deepEqual(parsed[0]!.lastRun?.observedTriggerAtByIndex, {
      "0": "2026-07-31T02:00:00.000Z",
      "1": "2026-07-31T02:00:00.000Z"
    });
  });
});

function compoundSchedule(operator: "and" | "or"): PipelineBuildScheduleRecord {
  return {
    scheduleId: `schedule-compound-${operator}`,
    targetOutputId: "output:orders",
    targetOutputName: "Orders",
    enabled: true,
    trigger: {
      kind: "compound",
      operator,
      triggers: [
        { kind: "parent_update", parentResourceId: "orders-sync" },
        { kind: "new_logic" }
      ]
    },
    createdAt: "2026-07-31T01:00:00.000Z",
    createdBy: "tester",
    updatedAt: "2026-07-31T01:00:00.000Z",
    updatedBy: "tester"
  };
}
