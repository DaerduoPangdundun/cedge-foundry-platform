import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  getSimulationWorkerPendingRecoverySchedulerTimerStatus,
  resetSimulationWorkerPendingRecoverySchedulerTimerForTest,
  startSimulationWorkerPendingRecoverySchedulerTimer,
  stopSimulationWorkerPendingRecoverySchedulerTimer,
  type SimulationWorkerPendingRecoverySchedulerTimerDriver
} from "./simulation_worker_pending_commit_recovery_scheduler_timer.js";

describe("simulation worker pending recovery scheduler timer", () => {
  it("registers one timer handle through an injected driver", () => {
    resetSimulationWorkerPendingRecoverySchedulerTimerForTest();
    const driver = fakeTimerDriver();
    const handle = startSimulationWorkerPendingRecoverySchedulerTimer({
      enabled: true,
      intervalMs: 1000,
      now: clock([T0]),
      stateBackedRunner: async () => {},
      timer: driver
    });

    assert.equal(driver.tasks.length, 1);
    assert.deepEqual(handle.status(), {
      inFlight: false,
      intervalMs: 1000,
      startedAt: T0
    });
  });

  it("returns the active handle when started twice in one process", () => {
    resetSimulationWorkerPendingRecoverySchedulerTimerForTest();
    const driver = fakeTimerDriver();
    const input = {
      enabled: true,
      intervalMs: 1000,
      now: clock([T0]),
      stateBackedRunner: async () => {},
      timer: driver
    };
    const first = startSimulationWorkerPendingRecoverySchedulerTimer(input);
    const second = startSimulationWorkerPendingRecoverySchedulerTimer(input);

    assert.equal(first, second);
    assert.equal(driver.tasks.length, 1);
  });

  it("fires only the state-backed runner with current time", async () => {
    resetSimulationWorkerPendingRecoverySchedulerTimerForTest();
    const driver = fakeTimerDriver();
    const calls: string[] = [];
    startSimulationWorkerPendingRecoverySchedulerTimer({
      enabled: true,
      intervalMs: 1000,
      now: clock([T0, T1]),
      stateBackedRunner: async ({ now }) => {
        calls.push(now);
      },
      timer: driver
    });

    driver.fire(0);
    await flushMicrotasks();

    assert.deepEqual(calls, [T1]);
  });

  it("skips timer fires while a pass is in flight", async () => {
    resetSimulationWorkerPendingRecoverySchedulerTimerForTest();
    const driver = fakeTimerDriver();
    const deferred = createDeferred<void>();
    let calls = 0;
    const handle = startSimulationWorkerPendingRecoverySchedulerTimer({
      enabled: true,
      intervalMs: 1000,
      now: clock([T0, T1, T2, T3]),
      stateBackedRunner: async () => {
        calls += 1;
        await deferred.promise;
      },
      timer: driver
    });

    driver.fire(0);
    driver.fire(0);
    assert.equal(calls, 1);
    assert.equal(handle.status().inFlight, true);

    deferred.resolve();
    await flushMicrotasks();
    assert.equal(handle.status().inFlight, false);
  });

  it("stop prevents later timer fires without cancelling the in-flight pass", async () => {
    resetSimulationWorkerPendingRecoverySchedulerTimerForTest();
    const driver = fakeTimerDriver();
    const deferred = createDeferred<void>();
    let calls = 0;
    const handle = startSimulationWorkerPendingRecoverySchedulerTimer({
      enabled: true,
      intervalMs: 1000,
      now: clock([T0, T1, T2, T3]),
      stateBackedRunner: async () => {
        calls += 1;
        await deferred.promise;
      },
      timer: driver
    });

    driver.fire(0);
    const stopped = stopSimulationWorkerPendingRecoverySchedulerTimer(handle, T2);
    driver.fire(0);
    assert.equal(calls, 1);
    assert.equal(driver.cancelledCount, 1);
    assert.equal(stopped.stoppedAt, T2);

    deferred.resolve();
    await flushMicrotasks();
    assert.equal(handle.status().inFlight, false);
  });

  it("records wrapper rejection without throwing from the timer fire", async () => {
    resetSimulationWorkerPendingRecoverySchedulerTimerForTest();
    const driver = fakeTimerDriver();
    const handle = startSimulationWorkerPendingRecoverySchedulerTimer({
      enabled: true,
      intervalMs: 1000,
      now: clock([T0, T1, T2]),
      stateBackedRunner: async () => {
        throw new Error("wrapper failed");
      },
      timer: driver
    });

    assert.doesNotThrow(() => driver.fire(0));
    await flushMicrotasks();

    assert.equal(getSimulationWorkerPendingRecoverySchedulerTimerStatus(handle).lastError, "wrapper failed");
    assert.equal(handle.status().inFlight, false);
  });
});

const T0 = "2026-06-25T00:00:00.000Z";
const T1 = "2026-06-25T00:00:01.000Z";
const T2 = "2026-06-25T00:00:02.000Z";
const T3 = "2026-06-25T00:00:03.000Z";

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

function createDeferred<T>(): {
  promise: Promise<T>;
  resolve(value: T): void;
} {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((next) => {
    resolve = next;
  });
  return { promise, resolve };
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}
