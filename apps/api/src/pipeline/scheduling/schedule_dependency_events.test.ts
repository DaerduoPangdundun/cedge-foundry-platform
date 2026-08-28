import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PipelineBuildScheduleRecord } from "#shared/pipeline";
import { mutatePipelineBuildSchedules, pipelineBuildSchedulesFromUnknown } from "./schedules.js";
import {
  pipelineScheduleAfterBaseline,
  pipelineScheduleAfterRun,
  pipelineScheduleDecision
} from "./schedule_execution.js";
import { registry } from "../core/service_test_support.js";

describe("pipeline dependency event triggers", () => {
  it("uses a persisted successful job timestamp and remains unavailable without it", () => {
    const schedule = eventSchedule({ kind: "job_succeeded", jobResourceId: "output:orders" });
    const currentRegistry = registry();
    assert.deepEqual(
      pipelineScheduleDecision(schedule, currentRegistry, "2026-08-01T02:00:00.000Z"),
      { status: "unavailable" }
    );
    const baseline = pipelineScheduleDecision(
      schedule,
      currentRegistry,
      "2026-08-01T02:00:00.000Z",
      undefined,
      { jobSucceededAtByResourceId: { "output:orders": "2026-08-01T01:00:00.000Z" } }
    );
    assert.equal(baseline.status, "baseline");
    if (baseline.status !== "baseline") throw new Error("expected job baseline");
    const baselined = pipelineScheduleAfterBaseline(
      schedule,
      baseline.observedEventAt,
      "2026-08-01T02:00:00.000Z",
      baseline.triggerKind
    );
    const due = pipelineScheduleDecision(
      baselined,
      currentRegistry,
      "2026-08-01T03:00:00.000Z",
      undefined,
      { jobSucceededAtByResourceId: { "output:orders": "2026-08-01T02:30:00.000Z" } }
    );
    assert.equal(due.status, "due");
    if (due.status !== "due") throw new Error("expected job due");
    const afterRun = pipelineScheduleAfterRun(baselined, {
      runId: "run-job",
      triggerKind: due.triggerKind,
      status: "succeeded",
      startedAt: "2026-08-01T03:00:00.000Z",
      finishedAt: "2026-08-01T03:01:00.000Z",
      observedEventAt: due.observedEventAt
    });
    assert.equal(afterRun.lastObservedEventAt, "2026-08-01T02:30:00.000Z");
  });

  it("fires from another schedule's successful run and fails closed when that run is absent", () => {
    const schedule = eventSchedule({ kind: "schedule_succeeded", scheduleId: "schedule-upstream" });
    const currentRegistry = registry();
    assert.deepEqual(
      pipelineScheduleDecision(schedule, currentRegistry, "2026-08-01T02:00:00.000Z", undefined, {
        scheduleSucceededAtById: {}
      }),
      { status: "unavailable" }
    );
    const baseline = pipelineScheduleDecision(schedule, currentRegistry, "2026-08-01T02:00:00.000Z", undefined, {
      scheduleSucceededAtById: { "schedule-upstream": "2026-08-01T01:00:00.000Z" }
    });
    assert.equal(baseline.status, "baseline");
    if (baseline.status !== "baseline") throw new Error("expected schedule baseline");
    const baselined = pipelineScheduleAfterBaseline(
      schedule,
      baseline.observedEventAt,
      "2026-08-01T02:00:00.000Z",
      baseline.triggerKind
    );
    assert.equal(
      pipelineScheduleDecision(baselined, currentRegistry, "2026-08-01T03:00:00.000Z", undefined, {
        scheduleSucceededAtById: { "schedule-upstream": "2026-08-01T01:00:00.000Z" }
      }).status,
      "idle"
    );
    assert.equal(
      pipelineScheduleDecision(baselined, currentRegistry, "2026-08-01T03:00:00.000Z", undefined, {
        scheduleSucceededAtById: { "schedule-upstream": "2026-08-01T02:15:00.000Z" }
      }).status,
      "due"
    );
  });

  it("round-trips dependency event evidence and rejects self-referential schedules", () => {
    const schedule = eventSchedule({ kind: "schedule_succeeded", scheduleId: "schedule-upstream" });
    const parsed = pipelineBuildSchedulesFromUnknown([{
      ...schedule,
      lastObservedEventAt: "2026-08-01T01:00:00.000Z",
      lastRun: {
        runId: "run-schedule",
        triggerKind: "schedule_succeeded",
        status: "succeeded",
        startedAt: "2026-08-01T02:00:00.000Z",
        finishedAt: "2026-08-01T02:01:00.000Z",
        observedEventAt: "2026-08-01T01:00:00.000Z"
      }
    }]);
    assert.equal(parsed[0]!.trigger.kind, "schedule_succeeded");
    assert.equal(parsed[0]!.lastObservedEventAt, "2026-08-01T01:00:00.000Z");
    assert.throws(
      () => mutatePipelineBuildSchedules([], {
        operation: "create",
        enabled: true,
        targetOutputId: "output:orders",
        trigger: { kind: "schedule_succeeded", scheduleId: "schedule-self" }
      }, {
        actor: "tester",
        outputs: [{ id: "output:orders", targetName: "Orders" }],
        parentResourceIds: [],
        scheduleId: "schedule-self"
      }),
      /cannot wait for itself/
    );
  });
});

function eventSchedule(trigger: PipelineBuildScheduleRecord["trigger"]): PipelineBuildScheduleRecord {
  return {
    scheduleId: "schedule-dependent",
    targetOutputId: "output:orders",
    targetOutputName: "Orders",
    enabled: true,
    trigger,
    createdAt: "2026-08-01T00:00:00.000Z",
    createdBy: "tester",
    updatedAt: "2026-08-01T00:00:00.000Z",
    updatedBy: "tester"
  };
}
