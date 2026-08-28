import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildSimulationWorkerPendingRecoverySchedulerStatus,
  SIMULATION_WORKER_PENDING_RECOVERY_SCHEDULER_STATUS_KIND
} from "./simulation_worker_pending_commit_recovery_scheduler_status.js";

describe("simulation worker pending recovery scheduler status", () => {
  it("builds a stable snapshot with kind, version, and generatedAt", () => {
    const status = buildSimulationWorkerPendingRecoverySchedulerStatus({
      now: () => T0
    });

    assert.equal(status.kind, SIMULATION_WORKER_PENDING_RECOVERY_SCHEDULER_STATUS_KIND);
    assert.equal(status.version, 1);
    assert.equal(status.generatedAt, T0);
  });

  it("includes runtime timer status provider output", () => {
    const status = buildSimulationWorkerPendingRecoverySchedulerStatus({
      now: () => T0,
      runtimeTimerStatus: () => ({
        enabled: true,
        intervalMs: 1000,
        state: "started",
        timer: {
          inFlight: false,
          intervalMs: 1000,
          startedAt: T0
        }
      })
    });

    assert.equal(status.runtimeTimer.status, "available");
    assert.equal(status.runtimeTimer.value?.state, "started");
    assert.equal(status.runtimeTimer.value?.timer?.startedAt, T0);
  });

  it("includes shutdown hook status provider output", () => {
    const status = buildSimulationWorkerPendingRecoverySchedulerStatus({
      now: () => T0,
      shutdownHookStatus: () => ({
        registered: true,
        registeredAt: T0,
        runtimeTimer: {
          enabled: true,
          intervalMs: 1000,
          state: "started"
        }
      })
    });

    assert.equal(status.shutdownHook.status, "available");
    assert.equal(status.shutdownHook.value?.registered, true);
  });

  it("includes process lifecycle static status", () => {
    const status = buildSimulationWorkerPendingRecoverySchedulerStatus({
      now: () => T0,
      processLifecycleStatus: {
        registeredSignals: ["SIGTERM", "SIGINT"],
        source: "process-like"
      }
    });

    assert.equal(status.processLifecycle.status, "available");
    assert.deepEqual(status.processLifecycle.value?.registeredSignals, ["SIGTERM", "SIGINT"]);
  });

  it("returns unavailable sections when providers are missing", () => {
    const status = buildSimulationWorkerPendingRecoverySchedulerStatus({
      now: () => T0
    });

    assert.equal(status.runtimeTimer.status, "unavailable");
    assert.equal(status.shutdownHook.status, "unavailable");
    assert.equal(status.processLifecycle.status, "unavailable");
    assert.deepEqual(status.warnings, [
      "processLifecycle status provider is unavailable",
      "runtimeTimer status provider is unavailable",
      "shutdownHook status provider is unavailable"
    ]);
  });

  it("captures provider errors as warnings", () => {
    const status = buildSimulationWorkerPendingRecoverySchedulerStatus({
      now: () => T0,
      runtimeTimerStatus: () => {
        throw new Error("runtime timer failed");
      }
    });

    assert.equal(status.runtimeTimer.status, "unavailable");
    assert(status.warnings.includes("runtimeTimer status provider failed: runtime timer failed"));
  });

  it("returns defensive snapshots", () => {
    const runtimeTimer = {
      enabled: true,
      intervalMs: 1000,
      state: "started" as const,
      timer: {
        inFlight: false,
        intervalMs: 1000,
        startedAt: T0
      }
    };
    const processLifecycleStatus = {
      registeredSignals: ["SIGTERM"],
      source: "process-like"
    };
    const status = buildSimulationWorkerPendingRecoverySchedulerStatus({
      now: () => T0,
      processLifecycleStatus,
      runtimeTimerStatus: () => runtimeTimer
    });

    runtimeTimer.timer.inFlight = true;
    processLifecycleStatus.registeredSignals.push("SIGINT");

    assert.equal(status.runtimeTimer.value?.timer?.inFlight, false);
    assert.deepEqual(status.processLifecycle.value?.registeredSignals, ["SIGTERM"]);
  });
});

const T0 = "2026-06-25T00:00:00.000Z";
