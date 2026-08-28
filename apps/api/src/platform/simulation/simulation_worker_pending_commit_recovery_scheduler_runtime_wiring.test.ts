import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createSimulationWorkerPendingRecoveryRuntimeTimerWiring,
  startSimulationWorkerPendingRecoveryRuntimeTimer
} from "./simulation_worker_pending_commit_recovery_scheduler_runtime_wiring.js";
import {
  resetSimulationWorkerPendingRecoverySchedulerTimerForTest,
  type SimulationWorkerPendingRecoverySchedulerTimerDriver
} from "./simulation_worker_pending_commit_recovery_scheduler_timer.js";

describe("simulation worker pending recovery runtime timer wiring", () => {
  it("does not register a timer when disabled", () => {
    resetSimulationWorkerPendingRecoverySchedulerTimerForTest();
    const driver = fakeTimerDriver();
    const wiring = createSimulationWorkerPendingRecoveryRuntimeTimerWiring({
      enabled: false,
      intervalMs: 1000,
      now: clock([T0]),
      stateBackedRunner: async () => {},
      timerDriver: driver
    });

    assert.deepEqual(wiring.start(), {
      enabled: false,
      intervalMs: 1000,
      state: "disabled"
    });
    assert.equal(driver.tasks.length, 0);
  });

  it("creates without starting the scheduler facade", () => {
    resetSimulationWorkerPendingRecoverySchedulerTimerForTest();
    const driver = fakeTimerDriver();
    const wiring = createSimulationWorkerPendingRecoveryRuntimeTimerWiring({
      enabled: true,
      intervalMs: 1000,
      now: clock([T0]),
      stateBackedRunner: async () => {},
      timerDriver: driver
    });

    assert.deepEqual(wiring.status(), {
      enabled: true,
      intervalMs: 1000,
      state: "disabled"
    });
    assert.equal(driver.tasks.length, 0);
  });

  it("starts exactly one timer handle when enabled", () => {
    resetSimulationWorkerPendingRecoverySchedulerTimerForTest();
    const driver = fakeTimerDriver();
    const wiring = createSimulationWorkerPendingRecoveryRuntimeTimerWiring({
      enabled: true,
      intervalMs: 1000,
      now: clock([T0]),
      stateBackedRunner: async () => {},
      timerDriver: driver
    });

    const status = wiring.start();

    assert.equal(driver.tasks.length, 1);
    assert.equal(status.state, "started");
    assert.equal(status.timer?.startedAt, T0);
  });

  it("keeps repeated start idempotent per wiring instance", () => {
    resetSimulationWorkerPendingRecoverySchedulerTimerForTest();
    const driver = fakeTimerDriver();
    const wiring = createSimulationWorkerPendingRecoveryRuntimeTimerWiring({
      enabled: true,
      intervalMs: 1000,
      now: clock([T0]),
      stateBackedRunner: async () => {},
      timerDriver: driver
    });

    wiring.start();
    wiring.start();

    assert.equal(driver.tasks.length, 1);
  });

  it("stops through the timer facade and keeps stop idempotent", () => {
    resetSimulationWorkerPendingRecoverySchedulerTimerForTest();
    const driver = fakeTimerDriver();
    const wiring = createSimulationWorkerPendingRecoveryRuntimeTimerWiring({
      enabled: true,
      intervalMs: 1000,
      now: clock([T0]),
      stateBackedRunner: async () => {},
      timerDriver: driver
    });

    wiring.start();
    const stopped = wiring.stop(T1);
    const stoppedAgain = wiring.stop(T2);

    assert.equal(driver.cancelledCount, 1);
    assert.equal(stopped.state, "stopped");
    assert.equal(stopped.timer?.stoppedAt, T1);
    assert.equal(stoppedAgain.timer?.stoppedAt, T1);
  });

  it("returns defensive read-only status snapshots", () => {
    resetSimulationWorkerPendingRecoverySchedulerTimerForTest();
    const driver = fakeTimerDriver();
    const wiring = createSimulationWorkerPendingRecoveryRuntimeTimerWiring({
      enabled: true,
      intervalMs: 1000,
      now: clock([T0]),
      stateBackedRunner: async () => {},
      timerDriver: driver
    });

    const first = wiring.start();
    first.timer!.inFlight = true;

    assert.equal(wiring.status().timer?.inFlight, false);
  });

  it("convenience start helper starts explicit enabled wiring", () => {
    resetSimulationWorkerPendingRecoverySchedulerTimerForTest();
    const driver = fakeTimerDriver();
    const wiring = startSimulationWorkerPendingRecoveryRuntimeTimer({
      enabled: true,
      intervalMs: 1000,
      now: clock([T0]),
      stateBackedRunner: async () => {},
      timerDriver: driver
    });

    assert.equal(driver.tasks.length, 1);
    assert.equal(wiring.status().state, "started");
  });
});

const T0 = "2026-06-25T00:00:00.000Z";
const T1 = "2026-06-25T00:00:01.000Z";
const T2 = "2026-06-25T00:00:02.000Z";

interface FakeTimerDriver extends SimulationWorkerPendingRecoverySchedulerTimerDriver {
  cancelledCount: number;
  tasks: Array<() => void>;
}

function fakeTimerDriver(): FakeTimerDriver {
  const tasks: Array<() => void> = [];
  let cancelledCount = 0;
  return {
    get cancelledCount() {
      return cancelledCount;
    },
    scheduleRepeatingTask(_intervalMs, task) {
      tasks.push(task);
      return {
        cancel() {
          cancelledCount += 1;
        }
      };
    },
    tasks
  };
}

function clock(values: string[]): () => string {
  let index = 0;
  return () => values[Math.min(index++, values.length - 1)];
}
