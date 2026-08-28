import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createSimulationWorkerPendingRecoveryProcessSignalLifecycle,
  DEFAULT_SIMULATION_WORKER_PENDING_RECOVERY_PROCESS_SIGNALS,
  type SimulationWorkerPendingRecoveryProcessLike,
  type SimulationWorkerPendingRecoveryProcessSignal
} from "./simulation_worker_pending_commit_recovery_scheduler_process_lifecycle.js";
import type {
  SimulationWorkerPendingRecoveryRuntimeTimerWiringStatus
} from "./simulation_worker_pending_commit_recovery_scheduler_runtime_wiring.js";

describe("simulation worker pending recovery process signal lifecycle", () => {
  it("registers default SIGTERM and SIGINT listeners", () => {
    const processLike = fakeProcessLike();
    const lifecycle = createSimulationWorkerPendingRecoveryProcessSignalLifecycle({ processLike });

    lifecycle.registerShutdownHook(() => runtimeTimerStatus());

    assert.deepEqual(processLike.registeredSignals(), [...DEFAULT_SIMULATION_WORKER_PENDING_RECOVERY_PROCESS_SIGNALS]);
  });

  it("calls shutdown callback once when one signal is triggered", () => {
    const processLike = fakeProcessLike();
    const lifecycle = createSimulationWorkerPendingRecoveryProcessSignalLifecycle({ processLike });
    let calls = 0;
    lifecycle.registerShutdownHook(() => {
      calls += 1;
      return runtimeTimerStatus();
    });

    processLike.emit("SIGTERM");

    assert.equal(calls, 1);
  });

  it("calls shutdown callback once when multiple signals are triggered", () => {
    const processLike = fakeProcessLike();
    const lifecycle = createSimulationWorkerPendingRecoveryProcessSignalLifecycle({ processLike });
    let calls = 0;
    lifecycle.registerShutdownHook(() => {
      calls += 1;
      return runtimeTimerStatus();
    });

    processLike.emit("SIGTERM");
    processLike.emit("SIGINT");

    assert.equal(calls, 1);
  });

  it("unregisters all listeners after a signal", () => {
    const processLike = fakeProcessLike();
    const lifecycle = createSimulationWorkerPendingRecoveryProcessSignalLifecycle({ processLike });
    lifecycle.registerShutdownHook(() => runtimeTimerStatus());

    processLike.emit("SIGTERM");

    assert.deepEqual(processLike.registeredSignals(), []);
    assert.deepEqual(processLike.offSignals, ["SIGTERM", "SIGINT"]);
  });

  it("manual unregister removes all listeners", () => {
    const processLike = fakeProcessLike();
    const lifecycle = createSimulationWorkerPendingRecoveryProcessSignalLifecycle({ processLike });
    const unregister = lifecycle.registerShutdownHook(() => runtimeTimerStatus());

    unregister();

    assert.deepEqual(processLike.registeredSignals(), []);
    assert.deepEqual(processLike.offSignals, ["SIGTERM", "SIGINT"]);
  });

  it("keeps manual unregister idempotent", () => {
    const processLike = fakeProcessLike();
    const lifecycle = createSimulationWorkerPendingRecoveryProcessSignalLifecycle({ processLike });
    const unregister = lifecycle.registerShutdownHook(() => runtimeTimerStatus());

    unregister();
    unregister();

    assert.deepEqual(processLike.offSignals, ["SIGTERM", "SIGINT"]);
  });

  it("respects custom signals and removes duplicates", () => {
    const processLike = fakeProcessLike();
    const lifecycle = createSimulationWorkerPendingRecoveryProcessSignalLifecycle({
      processLike,
      signals: ["SIGUSR2", "SIGUSR2", "SIGTERM"]
    });

    lifecycle.registerShutdownHook(() => runtimeTimerStatus());

    assert.deepEqual(processLike.registeredSignals(), ["SIGUSR2", "SIGTERM"]);
  });
});

interface FakeProcessLike extends SimulationWorkerPendingRecoveryProcessLike {
  emit(signal: SimulationWorkerPendingRecoveryProcessSignal): void;
  offSignals: SimulationWorkerPendingRecoveryProcessSignal[];
  registeredSignals(): SimulationWorkerPendingRecoveryProcessSignal[];
}

function fakeProcessLike(): FakeProcessLike {
  const listeners = new Map<SimulationWorkerPendingRecoveryProcessSignal, Set<() => void>>();
  const offSignals: SimulationWorkerPendingRecoveryProcessSignal[] = [];
  return {
    emit(signal) {
      for (const listener of listeners.get(signal) ?? []) {
        listener();
      }
    },
    off(signal, listener) {
      offSignals.push(signal);
      listeners.get(signal)?.delete(listener);
      if (listeners.get(signal)?.size === 0) {
        listeners.delete(signal);
      }
    },
    offSignals,
    on(signal, listener) {
      const signalListeners = listeners.get(signal) ?? new Set<() => void>();
      signalListeners.add(listener);
      listeners.set(signal, signalListeners);
    },
    registeredSignals() {
      return [...listeners.keys()];
    }
  };
}

function runtimeTimerStatus(): SimulationWorkerPendingRecoveryRuntimeTimerWiringStatus {
  return {
    enabled: true,
    intervalMs: 1000,
    state: "stopped"
  };
}
