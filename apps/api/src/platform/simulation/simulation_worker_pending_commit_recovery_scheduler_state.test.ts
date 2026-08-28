import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  completeSimulationWorkerPendingRecoverySchedulerState,
  createMemorySimulationWorkerPendingRecoverySchedulerStateStore,
  failSimulationWorkerPendingRecoverySchedulerState,
  startSimulationWorkerPendingRecoverySchedulerState,
  type SimulationWorkerPendingRecoverySchedulerState
} from "./simulation_worker_pending_commit_recovery_scheduler_state.js";

describe("simulation worker pending recovery scheduler state", () => {
  it("starts a scheduler pass from empty state", () => {
    assert.deepEqual(startSimulationWorkerPendingRecoverySchedulerState(undefined, T0), {
      inProgress: true,
      lastStartedAt: T0,
      updatedAt: T0
    });
  });

  it("completes a scheduler pass with one-shot runner state update", () => {
    const completed = completeSimulationWorkerPendingRecoverySchedulerState(
      stateFixture({ inProgress: true, lastStartedAt: T0 }),
      {
        lastCompletedAt: T1,
        lastStartedAt: T0
      }
    );

    assert.deepEqual(completed, {
      inProgress: false,
      lastCompletedAt: T1,
      lastStartedAt: T0,
      updatedAt: T1
    });
  });

  it("clears previous errors when starting or completing a pass", () => {
    const started = startSimulationWorkerPendingRecoverySchedulerState(
      stateFixture({ lastError: "previous failure" }),
      T1
    );
    const completed = completeSimulationWorkerPendingRecoverySchedulerState(started, {
      lastCompletedAt: T2
    });

    assert.equal(started.lastError, undefined);
    assert.equal(completed.lastError, undefined);
  });

  it("marks a failed pass without changing last completed time", () => {
    const failed = failSimulationWorkerPendingRecoverySchedulerState(
      stateFixture({
        inProgress: true,
        lastCompletedAt: T0,
        lastStartedAt: T1
      }),
      {
        error: "cycle failed",
        failedAt: T2
      }
    );

    assert.deepEqual(failed, {
      inProgress: false,
      lastCompletedAt: T0,
      lastError: "cycle failed",
      lastStartedAt: T1,
      updatedAt: T2
    });
  });

  it("memory store returns undefined before state is written", async () => {
    const store = createMemorySimulationWorkerPendingRecoverySchedulerStateStore();

    assert.equal(await store.getPendingRecoverySchedulerState(), undefined);
  });

  it("memory store returns defensive copies", async () => {
    const store = createMemorySimulationWorkerPendingRecoverySchedulerStateStore(stateFixture());
    const loaded = await store.getPendingRecoverySchedulerState();
    assert.ok(loaded);
    loaded.lastError = "mutated";

    const reloaded = await store.getPendingRecoverySchedulerState();
    assert.equal(reloaded?.lastError, undefined);
  });

  it("memory store stores defensive copies", async () => {
    const store = createMemorySimulationWorkerPendingRecoverySchedulerStateStore();
    const state = stateFixture();
    await store.putPendingRecoverySchedulerState(state);
    state.lastError = "mutated";

    const loaded = await store.getPendingRecoverySchedulerState();
    assert.equal(loaded?.lastError, undefined);
  });
});

const T0 = "2026-06-25T00:00:00.000Z";
const T1 = "2026-06-25T00:00:01.000Z";
const T2 = "2026-06-25T00:00:02.000Z";

function stateFixture(
  patch: Partial<SimulationWorkerPendingRecoverySchedulerState> = {}
): SimulationWorkerPendingRecoverySchedulerState {
  return {
    inProgress: false,
    updatedAt: T0,
    ...patch
  };
}
