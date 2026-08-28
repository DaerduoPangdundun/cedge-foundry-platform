import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PipelineBuildScheduleRecord } from "#shared/pipeline";
import { pipelineBuildSchedulesFromUnknown } from "./schedules.js";
import {
  pipelineScheduleAfterBaseline,
  pipelineScheduleDecision
} from "./schedule_execution.js";
import { registry } from "../core/service_test_support.js";

describe("pipeline nested and time compound conditions", () => {
  it("evaluates arbitrarily nested AND/OR leaves and persists dotted condition paths", () => {
    const currentRegistry = registry();
    currentRegistry.syncs[0]!.lastRunAt = "2026-07-31T01:00:00.000Z";
    const schedule = nestedSchedule();
    const baseline = pipelineScheduleDecision(
      schedule,
      currentRegistry,
      "2026-07-31T02:00:00.000Z",
      "2026-07-31T01:00:00.000Z",
      { jobSucceededAtByResourceId: { "job:orders": "2026-07-31T01:30:00.000Z" } }
    );
    assert.equal(baseline.status, "baseline");
    if (baseline.status !== "baseline") throw new Error("expected nested baseline");
    assert.deepEqual(Object.keys(baseline.observedTriggerAtByIndex ?? {}).sort(), ["0", "1.0", "1.1"]);

    const baselined = pipelineScheduleAfterBaseline(
      schedule,
      undefined,
      "2026-07-31T02:00:00.000Z",
      "compound",
      baseline.observedTriggerAtByIndex
    );
    const parsed = pipelineBuildSchedulesFromUnknown([{
      ...baselined,
      trigger: schedule.trigger
    }]);
    assert.equal(parsed[0]!.trigger.kind, "compound");
    assert.deepEqual(parsed[0]!.lastObservedTriggerAtByIndex, baselined.lastObservedTriggerAtByIndex);

    currentRegistry.syncs[0]!.lastRunAt = "2026-07-31T03:00:00.000Z";
    const noDue = pipelineScheduleDecision(
      baselined,
      currentRegistry,
      "2026-07-31T04:00:00.000Z",
      "2026-07-31T01:00:00.000Z",
      { jobSucceededAtByResourceId: { "job:orders": "2026-07-31T01:30:00.000Z" } }
    );
    assert.deepEqual(noDue, { status: "idle" });

    const due = pipelineScheduleDecision(
      baselined,
      currentRegistry,
      "2026-07-31T04:00:00.000Z",
      "2026-07-31T04:00:00.000Z",
      { jobSucceededAtByResourceId: { "job:orders": "2026-07-31T03:30:00.000Z" } }
    );
    assert.equal(due.status, "due");
    if (due.status !== "due") throw new Error("expected nested OR branch to be due");
    assert.equal(due.observedTriggerAtByIndex?.["1.1"], "2026-07-31T03:30:00.000Z");
  });

  it("combines a scheduled time with an event without firing on its initial baseline", () => {
    const currentRegistry = registry();
    const schedule = timeAndJobSchedule();
    const context = { jobSucceededAtByResourceId: { "job:orders": "2026-07-31T03:30:00.000Z" } };
    const baseline = pipelineScheduleDecision(schedule, currentRegistry, "2026-07-31T04:00:00.000Z", undefined, context);
    assert.equal(baseline.status, "baseline");
    if (baseline.status !== "baseline") throw new Error("expected time/event baseline");
    assert.equal(baseline.observedTriggerAtByIndex?.["0"], "2026-07-31T03:00:00.000Z");

    const baselined = pipelineScheduleAfterBaseline(schedule, undefined, "2026-07-31T04:00:00.000Z", "compound", baseline.observedTriggerAtByIndex);
    const timeOnlyFresh = pipelineScheduleDecision(baselined, currentRegistry, "2026-08-01T04:00:00.000Z", undefined, context);
    assert.deepEqual(timeOnlyFresh, { status: "idle" });

    const bothFresh = pipelineScheduleDecision(
      baselined,
      currentRegistry,
      "2026-08-01T04:00:00.000Z",
      undefined,
      { jobSucceededAtByResourceId: { "job:orders": "2026-08-01T03:30:00.000Z" } }
    );
    assert.equal(bothFresh.status, "due");
  });
});

function nestedSchedule(): PipelineBuildScheduleRecord {
  return {
    scheduleId: "schedule-nested",
    targetOutputId: "output:orders",
    targetOutputName: "Orders",
    enabled: true,
    trigger: {
      kind: "compound",
      operator: "and",
      triggers: [
        { kind: "parent_update", parentResourceId: "orders-sync" },
        {
          kind: "compound",
          operator: "or",
          triggers: [
            { kind: "new_logic" },
            { kind: "job_succeeded", jobResourceId: "job:orders" }
          ]
        }
      ]
    },
    createdAt: "2026-07-31T00:00:00.000Z",
    createdBy: "tester",
    updatedAt: "2026-07-31T00:00:00.000Z",
    updatedBy: "tester"
  };
}

function timeAndJobSchedule(): PipelineBuildScheduleRecord {
  return {
    scheduleId: "schedule-time-job",
    targetOutputId: "output:orders",
    targetOutputName: "Orders",
    enabled: true,
    trigger: {
      kind: "compound",
      operator: "and",
      triggers: [
        {
          kind: "time",
          cadence: "daily",
          interval: 1,
          hour: 3,
          minute: 0,
          timezone: "UTC"
        },
        { kind: "job_succeeded", jobResourceId: "job:orders" }
      ]
    },
    createdAt: "2026-07-31T00:00:00.000Z",
    createdBy: "tester",
    updatedAt: "2026-07-31T00:00:00.000Z",
    updatedBy: "tester"
  };
}
