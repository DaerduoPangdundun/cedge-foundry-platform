import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  registerSimulationWorkerPendingRecoveryRuntimeTimerShutdownHook,
  type SimulationWorkerPendingRecoveryHostLifecycle
} from "./simulation_worker_pending_commit_recovery_scheduler_shutdown_hook.js";
import type {
  SimulationWorkerPendingRecoveryRuntimeTimerWiringStatus
} from "./simulation_worker_pending_commit_recovery_scheduler_runtime_wiring.js";

describe("simulation worker pending recovery runtime timer shutdown hook", () => {
  it("registers exactly one host shutdown callback", () => {
    const host = fakeHostLifecycle();
    registerSimulationWorkerPendingRecoveryRuntimeTimerShutdownHook({
      hostLifecycle: host,
      now: clock([T0]),
      runtimeTimer: fakeRuntimeTimer()
    });

    assert.equal(host.callbacks.length, 1);
  });

  it("registration does not start runtime timer", () => {
    const host = fakeHostLifecycle();
    const runtimeTimer = fakeRuntimeTimer();
    registerSimulationWorkerPendingRecoveryRuntimeTimerShutdownHook({
      hostLifecycle: host,
      now: clock([T0]),
      runtimeTimer
    });

    assert.equal(runtimeTimer.stopCalls.length, 0);
    assert.equal(runtimeTimer.statusCalls, 1);
  });

  it("host shutdown calls runtime timer stop with injected now", () => {
    const host = fakeHostLifecycle();
    const runtimeTimer = fakeRuntimeTimer();
    registerSimulationWorkerPendingRecoveryRuntimeTimerShutdownHook({
      hostLifecycle: host,
      now: clock([T0, T1]),
      runtimeTimer
    });

    host.shutdown(0);

    assert.deepEqual(runtimeTimer.stopCalls, [T1]);
  });

  it("multiple host shutdown events stop only once", () => {
    const host = fakeHostLifecycle();
    const runtimeTimer = fakeRuntimeTimer();
    registerSimulationWorkerPendingRecoveryRuntimeTimerShutdownHook({
      hostLifecycle: host,
      now: clock([T0, T1, T2]),
      runtimeTimer
    });

    host.shutdown(0);
    host.shutdown(0);

    assert.deepEqual(runtimeTimer.stopCalls, [T1]);
    assert.equal(host.unregisterCalls, 1);
  });

  it("unregister prevents later stop", () => {
    const host = fakeHostLifecycle();
    const runtimeTimer = fakeRuntimeTimer();
    const handle = registerSimulationWorkerPendingRecoveryRuntimeTimerShutdownHook({
      hostLifecycle: host,
      now: clock([T0]),
      runtimeTimer
    });

    handle.unregister();
    host.shutdown(0);

    assert.equal(runtimeTimer.stopCalls.length, 0);
    assert.equal(host.unregisterCalls, 1);
  });

  it("keeps unregister idempotent", () => {
    const host = fakeHostLifecycle();
    const handle = registerSimulationWorkerPendingRecoveryRuntimeTimerShutdownHook({
      hostLifecycle: host,
      now: clock([T0]),
      runtimeTimer: fakeRuntimeTimer()
    });

    handle.unregister();
    handle.unregister();

    assert.equal(host.unregisterCalls, 1);
  });

  it("returns defensive status snapshots", () => {
    const host = fakeHostLifecycle();
    const handle = registerSimulationWorkerPendingRecoveryRuntimeTimerShutdownHook({
      hostLifecycle: host,
      now: clock([T0]),
      runtimeTimer: fakeRuntimeTimer()
    });

    const status = handle.status();
    status.runtimeTimer.state = "stopped";

    assert.equal(handle.status().runtimeTimer.state, "started");
  });
});

const T0 = "2026-06-25T00:00:00.000Z";
const T1 = "2026-06-25T00:00:01.000Z";
const T2 = "2026-06-25T00:00:02.000Z";

interface FakeHostLifecycle extends SimulationWorkerPendingRecoveryHostLifecycle {
  callbacks: Array<() => SimulationWorkerPendingRecoveryRuntimeTimerWiringStatus>;
  shutdown(index: number): void;
  unregisterCalls: number;
}

function fakeHostLifecycle(): FakeHostLifecycle {
  const callbacks: Array<() => SimulationWorkerPendingRecoveryRuntimeTimerWiringStatus> = [];
  let unregisterCalls = 0;
  return {
    callbacks,
    registerShutdownHook(callback) {
      callbacks.push(callback);
      return () => {
        unregisterCalls += 1;
      };
    },
    shutdown(index) {
      callbacks[index]?.();
    },
    get unregisterCalls() {
      return unregisterCalls;
    }
  };
}

function fakeRuntimeTimer(): {
  status(): SimulationWorkerPendingRecoveryRuntimeTimerWiringStatus;
  statusCalls: number;
  stop(stoppedAt?: string): SimulationWorkerPendingRecoveryRuntimeTimerWiringStatus;
  stopCalls: Array<string | undefined>;
} {
  const stopCalls: Array<string | undefined> = [];
  let statusCalls = 0;
  return {
    get statusCalls() {
      return statusCalls;
    },
    status() {
      statusCalls += 1;
      return runtimeTimerStatus("started");
    },
    stop(stoppedAt) {
      stopCalls.push(stoppedAt);
      return runtimeTimerStatus("stopped");
    },
    stopCalls
  };
}

function runtimeTimerStatus(
  state: SimulationWorkerPendingRecoveryRuntimeTimerWiringStatus["state"]
): SimulationWorkerPendingRecoveryRuntimeTimerWiringStatus {
  return {
    enabled: true,
    intervalMs: 1000,
    state
  };
}

function clock(values: string[]): () => string {
  let index = 0;
  return () => values[Math.min(index++, values.length - 1)];
}
