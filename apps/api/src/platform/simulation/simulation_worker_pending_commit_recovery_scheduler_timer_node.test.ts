import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createNodeSimulationWorkerPendingRecoverySchedulerTimerDriver,
  type SimulationWorkerPendingRecoverySchedulerNodeTimerHost
} from "./simulation_worker_pending_commit_recovery_scheduler_timer_node.js";

describe("node simulation worker pending recovery scheduler timer adapter", () => {
  it("schedules a repeating task with the requested interval", () => {
    const host = fakeNodeTimerHost();
    const driver = createNodeSimulationWorkerPendingRecoverySchedulerTimerDriver(host);

    driver.scheduleRepeatingTask(2500, () => {});

    assert.equal(host.intervals.length, 1);
    assert.equal(host.intervals[0]?.intervalMs, 2500);
  });

  it("exposes a cancellable task handle", () => {
    const host = fakeNodeTimerHost();
    const driver = createNodeSimulationWorkerPendingRecoverySchedulerTimerDriver(host);
    const handle = driver.scheduleRepeatingTask(1000, () => {});

    handle.cancel();

    assert.equal(host.clearCalls, 1);
    assert.equal(host.intervals[0]?.cleared, true);
  });

  it("keeps cancel idempotent", () => {
    const host = fakeNodeTimerHost();
    const driver = createNodeSimulationWorkerPendingRecoverySchedulerTimerDriver(host);
    const handle = driver.scheduleRepeatingTask(1000, () => {});

    handle.cancel();
    handle.cancel();

    assert.equal(host.clearCalls, 1);
  });

  it("prevents later host timer fires after cancel", () => {
    const host = fakeNodeTimerHost();
    const driver = createNodeSimulationWorkerPendingRecoverySchedulerTimerDriver(host);
    let fires = 0;
    const handle = driver.scheduleRepeatingTask(1000, () => {
      fires += 1;
    });

    host.fire(0);
    handle.cancel();
    host.fire(0);

    assert.equal(fires, 1);
  });

  it("does not swallow task errors", () => {
    const host = fakeNodeTimerHost();
    const driver = createNodeSimulationWorkerPendingRecoverySchedulerTimerDriver(host);
    driver.scheduleRepeatingTask(1000, () => {
      throw new Error("task failed");
    });

    assert.throws(() => host.fire(0), /task failed/);
  });

  it("does not start the scheduler facade by itself", () => {
    const host = fakeNodeTimerHost();

    createNodeSimulationWorkerPendingRecoverySchedulerTimerDriver(host);

    assert.equal(host.intervals.length, 0);
  });
});

interface FakeNodeTimerInterval {
  cleared: boolean;
  intervalMs: number;
  task: () => void;
  token: { id: string };
}

interface FakeNodeTimerHost extends SimulationWorkerPendingRecoverySchedulerNodeTimerHost {
  clearCalls: number;
  fire(index: number): void;
  intervals: FakeNodeTimerInterval[];
}

function fakeNodeTimerHost(): FakeNodeTimerHost {
  const intervals: FakeNodeTimerInterval[] = [];
  let clearCalls = 0;
  return {
    clearInterval(handle) {
      clearCalls += 1;
      const interval = intervals.find((entry) => entry.token === handle);
      if (interval) interval.cleared = true;
    },
    get clearCalls() {
      return clearCalls;
    },
    fire(index) {
      const interval = intervals[index];
      if (!interval || interval.cleared) return;
      interval.task();
    },
    intervals,
    setInterval(task, intervalMs) {
      const token = { id: `timer-${intervals.length + 1}` };
      intervals.push({
        cleared: false,
        intervalMs,
        task,
        token
      });
      return token;
    }
  };
}
