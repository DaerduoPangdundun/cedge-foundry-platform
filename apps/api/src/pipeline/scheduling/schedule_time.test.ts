import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { nextPipelineScheduleTime } from "./schedule_time.js";

describe("pipeline schedule time", () => {
  it("resolves hourly and daily times in the configured timezone", () => {
    assert.equal(nextPipelineScheduleTime({
      kind: "time",
      cadence: "hourly",
      interval: 2,
      minute: 15,
      timezone: "Asia/Shanghai"
    }, "2026-07-31T01:20:00.000Z"), "2026-07-31T03:15:00.000Z");

    assert.equal(nextPipelineScheduleTime({
      kind: "time",
      cadence: "daily",
      interval: 1,
      hour: 9,
      minute: 30,
      timezone: "Asia/Shanghai"
    }, "2026-07-31T01:20:00.000Z"), "2026-07-31T01:30:00.000Z");
  });

  it("advances weekly and monthly calendar schedules without server-local timezone dependence", () => {
    assert.equal(nextPipelineScheduleTime({
      kind: "time",
      cadence: "weekly",
      interval: 1,
      dayOfWeek: 1,
      hour: 8,
      minute: 0,
      timezone: "UTC"
    }, "2026-07-31T12:00:00.000Z"), "2026-08-03T08:00:00.000Z");

    assert.equal(nextPipelineScheduleTime({
      kind: "time",
      cadence: "monthly",
      interval: 2,
      dayOfMonth: 15,
      hour: 10,
      minute: 5,
      timezone: "UTC"
    }, "2026-07-20T12:00:00.000Z"), "2026-09-15T10:05:00.000Z");
  });
});
