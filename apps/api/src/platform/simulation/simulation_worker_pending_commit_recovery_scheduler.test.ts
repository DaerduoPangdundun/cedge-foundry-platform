import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  planSimulationWorkerPendingRecoverySchedulerTick
} from "./simulation_worker_pending_commit_recovery_scheduler.js";

describe("simulation worker pending recovery scheduler tick planner", () => {
  it("returns disabled when scheduler is not enabled", () => {
    const decision = planSimulationWorkerPendingRecoverySchedulerTick({
      enabled: false,
      intervalMs: 1000,
      lastCompletedAt: "2026-06-25T00:00:00.000Z",
      now: "2026-06-25T00:00:02.000Z"
    });

    assert.deepEqual(decision, { kind: "disabled" });
  });

  it("returns already_running before checking interval due time", () => {
    const decision = planSimulationWorkerPendingRecoverySchedulerTick({
      enabled: true,
      inProgress: true,
      intervalMs: 1000,
      lastCompletedAt: "2026-06-25T00:00:00.000Z",
      lastStartedAt: "2026-06-25T00:00:01.000Z",
      now: "2026-06-25T00:00:02.000Z"
    });

    assert.deepEqual(decision, {
      kind: "already_running",
      startedAt: "2026-06-25T00:00:01.000Z"
    });
  });

  it("runs once when no previous completion exists", () => {
    const decision = planSimulationWorkerPendingRecoverySchedulerTick({
      enabled: true,
      intervalMs: 1000,
      now: "2026-06-25T00:00:02.000Z"
    });

    assert.deepEqual(decision, {
      kind: "run_once",
      reason: "never_run"
    });
  });

  it("runs once when completed run is older than the interval", () => {
    const decision = planSimulationWorkerPendingRecoverySchedulerTick({
      enabled: true,
      intervalMs: 1000,
      lastCompletedAt: "2026-06-25T00:00:00.000Z",
      now: "2026-06-25T00:00:01.000Z"
    });

    assert.deepEqual(decision, {
      kind: "run_once",
      reason: "interval_due"
    });
  });

  it("waits when interval has not elapsed", () => {
    const decision = planSimulationWorkerPendingRecoverySchedulerTick({
      enabled: true,
      intervalMs: 5000,
      lastCompletedAt: "2026-06-25T00:00:00.000Z",
      now: "2026-06-25T00:00:02.000Z"
    });

    assert.deepEqual(decision, {
      kind: "wait",
      nextRunAt: "2026-06-25T00:00:05.000Z",
      remainingMs: 3000
    });
  });

  it("runs once when interval is nonpositive", () => {
    const decision = planSimulationWorkerPendingRecoverySchedulerTick({
      enabled: true,
      intervalMs: 0,
      lastCompletedAt: "2026-06-25T00:00:00.000Z",
      now: "2026-06-25T00:00:00.000Z"
    });

    assert.deepEqual(decision, {
      kind: "run_once",
      reason: "manual_interval"
    });
  });

  it("rejects invalid timestamps once scheduling needs time arithmetic", () => {
    assert.throws(
      () => planSimulationWorkerPendingRecoverySchedulerTick({
        enabled: true,
        intervalMs: 1000,
        lastCompletedAt: "not-a-timestamp",
        now: "2026-06-25T00:00:00.000Z"
      }),
      /lastCompletedAt must be a valid timestamp/
    );
  });
});
