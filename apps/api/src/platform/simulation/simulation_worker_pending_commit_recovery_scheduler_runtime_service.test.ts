import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  createSimulationWorkerPendingRecoverySchedulerRuntimeService
} from "./simulation_worker_pending_commit_recovery_scheduler_runtime_service.js";
import type {
  SimulationWorkerPendingRecoveryRuntimeTimerConfig
} from "./simulation_worker_pending_commit_recovery_scheduler_runtime_config.js";
import {
  resetSimulationWorkerPendingRecoverySchedulerTimerForTest,
  type SimulationWorkerPendingRecoverySchedulerTimerDriver
} from "./simulation_worker_pending_commit_recovery_scheduler_timer.js";

describe("simulation worker pending recovery scheduler runtime service", () => {
  beforeEach(() => {
    resetSimulationWorkerPendingRecoverySchedulerTimerForTest();
  });

  afterEach(() => {
    resetSimulationWorkerPendingRecoverySchedulerTimerForTest();
  });

  it("does not register a timer when normalized config is disabled", () => {
    const driver = fakeTimerDriver();
    const service = createSimulationWorkerPendingRecoverySchedulerRuntimeService({
      config: runtimeConfig(false, 60000),
      now: clock([T0]),
      stateBackedRunner: async () => {},
      timerDriver: driver
    });

    const status = service.start();

    assert.deepEqual(status, {
      enabled: false,
      intervalMs: 60000,
      state: "disabled"
    });
    assert.equal(driver.tasks.length, 0);
  });

  it("registers through the injected timer driver when enabled", () => {
    const driver = fakeTimerDriver();
    const service = createSimulationWorkerPendingRecoverySchedulerRuntimeService({
      config: runtimeConfig(true, 60000),
      now: clock([T0]),
      stateBackedRunner: async () => {},
      timerDriver: driver
    });

    const status = service.start();

    assert.equal(driver.tasks.length, 1);
    assert.equal(status.enabled, true);
    assert.equal(status.intervalMs, 60000);
    assert.equal(status.state, "started");
    assert.equal(status.timer?.startedAt, T0);
  });

  it("fires the injected state-backed runner through the timer wiring", async () => {
    const driver = fakeTimerDriver();
    const calls: string[] = [];
    createSimulationWorkerPendingRecoverySchedulerRuntimeService({
      config: runtimeConfig(true, 60000),
      now: clock([T0, T1, T2]),
      stateBackedRunner: async ({ now }) => {
        calls.push(now);
      },
      timerDriver: driver
    }).start();

    driver.fire(0);
    await flushMicrotasks();

    assert.deepEqual(calls, [T1]);
  });

  it("returns defensive status snapshots from the composed service", () => {
    const driver = fakeTimerDriver();
    const service = createSimulationWorkerPendingRecoverySchedulerRuntimeService({
      config: runtimeConfig(true, 60000),
      now: clock([T0]),
      stateBackedRunner: async () => {},
      timerDriver: driver
    });

    const started = service.start();
    started.timer!.inFlight = true;

    assert.equal(service.status().timer?.inFlight, false);
  });
});

const T0 = "2026-06-25T00:00:00.000Z";
const T1 = "2026-06-25T00:00:01.000Z";
const T2 = "2026-06-25T00:00:02.000Z";

function runtimeConfig(
  enabled: boolean,
  intervalMs: number
): SimulationWorkerPendingRecoveryRuntimeTimerConfig {
  return {
    enabled,
    intervalMs,
    sources: {
      enabled: "input",
      intervalMs: "input"
    },
    warnings: []
  };
}

interface FakeTimerDriver extends SimulationWorkerPendingRecoverySchedulerTimerDriver {
  cancelledCount: number;
  fire(index: number): void;
  tasks: Array<() => void>;
}

function fakeTimerDriver(): FakeTimerDriver {
  const tasks: Array<() => void> = [];
  let cancelledCount = 0;
  return {
    get cancelledCount() {
      return cancelledCount;
    },
    fire(index) {
      tasks[index]?.();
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

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}
