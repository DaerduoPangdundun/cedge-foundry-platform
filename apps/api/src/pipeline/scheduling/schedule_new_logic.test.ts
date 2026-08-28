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

describe("pipeline new logic schedule trigger", () => {
  it("baselines the current logic revision and builds only after a later logic update", () => {
    const schedule = logicSchedule();
    const currentRegistry = registry();

    const baseline = pipelineScheduleDecision(
      schedule,
      currentRegistry,
      "2026-07-31T02:00:00.000Z",
      "2026-07-31T01:00:00.000Z"
    );
    assert.deepEqual(baseline, {
      status: "baseline",
      triggerKind: "new_logic",
      observedLogicUpdateAt: "2026-07-31T01:00:00.000Z"
    });
    if (baseline.status !== "baseline") throw new Error("expected a new-logic baseline");

    const baselined = pipelineScheduleAfterBaseline(
      schedule,
      baseline.observedLogicUpdateAt!,
      "2026-07-31T02:00:00.000Z",
      baseline.triggerKind
    );
    assert.equal(baselined.lastObservedLogicUpdateAt, "2026-07-31T01:00:00.000Z");
    assert.deepEqual(
      pipelineScheduleDecision(
        baselined,
        currentRegistry,
        "2026-07-31T02:05:00.000Z",
        "2026-07-31T01:00:00.000Z"
      ),
      { status: "idle" }
    );

    const due = pipelineScheduleDecision(
      baselined,
      currentRegistry,
      "2026-07-31T03:00:00.000Z",
      "2026-07-31T02:30:00.000Z"
    );
    assert.deepEqual(due, {
      status: "due",
      triggerKind: "new_logic",
      observedLogicUpdateAt: "2026-07-31T02:30:00.000Z"
    });
    if (due.status !== "due") throw new Error("expected a due new-logic schedule");

    const run: PipelineBuildScheduleRunRecord = {
      runId: "run-logic",
      triggerKind: "new_logic",
      status: "succeeded",
      startedAt: "2026-07-31T03:00:00.000Z",
      finishedAt: "2026-07-31T03:01:00.000Z",
      observedLogicUpdateAt: due.observedLogicUpdateAt!
    };
    assert.equal(pipelineScheduleAfterRun(baselined, run).lastObservedLogicUpdateAt, "2026-07-31T02:30:00.000Z");
  });

  it("fails closed when the current resource has no logic revision", () => {
    const decision = pipelineScheduleDecision(logicSchedule(), registry(), "2026-07-31T02:00:00.000Z");
    assert.deepEqual(decision, { status: "unavailable" });
  });

  it("round-trips persisted new-logic trigger state without fabricating fields", () => {
    const schedules = pipelineBuildSchedulesFromUnknown([{
      ...logicSchedule(),
      lastObservedLogicUpdateAt: "2026-07-31T01:00:00.000Z",
      lastRun: {
        runId: "run-logic",
        triggerKind: "new_logic",
        status: "succeeded",
        startedAt: "2026-07-31T03:00:00.000Z",
        finishedAt: "2026-07-31T03:01:00.000Z",
        observedLogicUpdateAt: "2026-07-31T02:30:00.000Z"
      }
    }]);
    assert.equal(schedules.length, 1);
    assert.equal(schedules[0]!.trigger.kind, "new_logic");
    assert.equal(schedules[0]!.lastObservedLogicUpdateAt, "2026-07-31T01:00:00.000Z");
    assert.equal(schedules[0]!.lastRun?.observedLogicUpdateAt, "2026-07-31T02:30:00.000Z");
  });
});

function logicSchedule(): PipelineBuildScheduleRecord {
  return {
    scheduleId: "schedule-logic",
    targetOutputId: "output:orders",
    targetOutputName: "Orders",
    enabled: true,
    trigger: { kind: "new_logic" },
    createdAt: "2026-07-31T01:00:00.000Z",
    createdBy: "tester",
    updatedAt: "2026-07-31T01:00:00.000Z",
    updatedBy: "tester"
  };
}
