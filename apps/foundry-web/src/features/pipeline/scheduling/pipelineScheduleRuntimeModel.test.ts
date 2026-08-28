import { describe, expect, it } from "vitest";
import type { PipelineBuildScheduleRecord } from "#shared/pipeline";
import { pipelineScheduleRuntimeSummary } from "./pipelineScheduleRuntimeModel";

describe("pipelineScheduleRuntimeSummary", () => {
  it("projects persisted scheduler evidence without inventing a run", () => {
    expect(pipelineScheduleRuntimeSummary(schedule())).toEqual({
      status: "never_run",
      nextRunAt: "2026-07-31T03:00:00.000Z"
    });
  });

  it("surfaces the actual last execution outcome", () => {
    expect(pipelineScheduleRuntimeSummary({
      ...schedule(),
      lastRun: {
        runId: "run-1",
        triggerKind: "time",
        status: "failed",
        startedAt: "2026-07-31T02:00:00.000Z",
        finishedAt: "2026-07-31T02:00:01.000Z",
        error: "build failed"
      }
    })).toMatchObject({
      status: "failed",
      statusAt: "2026-07-31T02:00:01.000Z"
    });
  });

  it("does not promise a next run while the schedule is paused", () => {
    expect(pipelineScheduleRuntimeSummary({
      ...schedule(),
      enabled: false
    })).not.toHaveProperty("nextRunAt");
  });
});

function schedule(): PipelineBuildScheduleRecord {
  return {
    scheduleId: "schedule-1",
    targetOutputId: "output:parts",
    targetOutputName: "Parts",
    enabled: true,
    trigger: {
      kind: "time",
      cadence: "hourly",
      interval: 1,
      minute: 0,
      timezone: "UTC"
    },
    nextRunAt: "2026-07-31T03:00:00.000Z",
    createdAt: "2026-07-31T01:00:00.000Z",
    createdBy: "tester",
    updatedAt: "2026-07-31T01:00:00.000Z",
    updatedBy: "tester"
  };
}
