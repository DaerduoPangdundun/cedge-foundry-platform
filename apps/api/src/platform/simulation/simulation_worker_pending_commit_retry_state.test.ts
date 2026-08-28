import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  applySimulationWorkerPendingRecoveryRetryDecision,
  createMemorySimulationWorkerPendingRecoveryRetryStateProvider,
  listDueSimulationWorkerPendingRecoveryRetryStates,
  type SimulationWorkerPendingRecoveryRetryState
} from "./simulation_worker_pending_commit_retry_state.js";
import type {
  SimulationWorkerPendingRecoveryRetryDecision
} from "./simulation_worker_pending_commit_retry_policy.js";
import type {
  SimulationWorkerPendingRecoveryDiagnosticRecord
} from "./simulation_worker_pending_commit_diagnostics.js";

describe("simulation worker pending recovery retry state", () => {
  it("memory provider returns undefined for missing state", async () => {
    const provider = createMemorySimulationWorkerPendingRecoveryRetryStateProvider();

    assert.equal(await provider.getRetryState("missing"), undefined);
  });

  it("stores retry_later decisions with incremented attempt count and nextRetryAt", async () => {
    const provider = createMemorySimulationWorkerPendingRecoveryRetryStateProvider([
      retryStateFixture({ attemptCount: 1 })
    ]);
    const existing = await provider.getRetryState("result-one");
    const state = applySimulationWorkerPendingRecoveryRetryDecision({
      decision: decisionFixture({
        action: "retry_later",
        nextRetryAt: "2026-06-25T00:05:00.000Z",
        reason: "temporary_block"
      }),
      existing,
      now: T1
    });
    const stored = await provider.putRetryState(state);

    assert.equal(stored.status, "retry_wait");
    assert.equal(stored.attemptCount, 2);
    assert.equal(stored.nextRetryAt, "2026-06-25T00:05:00.000Z");
    assert.equal(stored.lastDiagnosticCode, "simulation.pending_recovery.replay_blocked.source_unavailable");
  });

  it("stores dead_letter decisions without incrementing attempts", () => {
    const state = applySimulationWorkerPendingRecoveryRetryDecision({
      decision: decisionFixture({
        action: "dead_letter",
        reason: "non_recoverable"
      }),
      existing: retryStateFixture({ attemptCount: 2 }),
      now: T1
    });

    assert.equal(state.status, "dead_letter");
    assert.equal(state.attemptCount, 2);
    assert.equal(state.deadLetterReason, "non_recoverable");
    assert.equal(state.nextRetryAt, undefined);
  });

  it("stores no_retry decisions as completed state", () => {
    const state = applySimulationWorkerPendingRecoveryRetryDecision({
      decision: decisionFixture({
        action: "no_retry",
        reason: "completed"
      }),
      existing: retryStateFixture({
        attemptCount: 2,
        nextRetryAt: "2026-06-25T00:05:00.000Z",
        status: "retry_wait"
      }),
      now: T1
    });

    assert.equal(state.status, "completed");
    assert.equal(state.attemptCount, 2);
    assert.equal(state.nextRetryAt, undefined);
  });

  it("returns defensive copies from the memory provider", async () => {
    const provider = createMemorySimulationWorkerPendingRecoveryRetryStateProvider();
    const stored = await provider.putRetryState(retryStateFixture());
    stored.attemptCount = 99;

    const loaded = await provider.getRetryState("result-one");
    assert.equal(loaded?.attemptCount, 0);
    if (loaded) loaded.attemptCount = 44;

    const reloaded = await provider.getRetryState("result-one");
    assert.equal(reloaded?.attemptCount, 0);
  });

  it("lists due retry states by nextRetryAt and result id", async () => {
    const due = listDueSimulationWorkerPendingRecoveryRetryStates([
      retryStateFixture({
        nextRetryAt: "2026-06-25T00:03:00.000Z",
        resultId: "result-three",
        status: "retry_wait"
      }),
      retryStateFixture({
        nextRetryAt: "2026-06-25T00:02:00.000Z",
        resultId: "result-two",
        status: "retry_wait"
      }),
      retryStateFixture({
        nextRetryAt: "2026-06-25T00:02:00.000Z",
        resultId: "result-one",
        status: "retry_wait"
      }),
      retryStateFixture({
        nextRetryAt: "2026-06-25T00:01:00.000Z",
        resultId: "result-dead",
        status: "dead_letter"
      }),
      retryStateFixture({
        nextRetryAt: "2026-06-25T00:05:00.000Z",
        resultId: "result-later",
        status: "retry_wait"
      })
    ], "2026-06-25T00:03:00.000Z", 2);

    assert.deepEqual(due.map((state) => state.resultId), ["result-one", "result-two"]);
  });

  it("memory provider lists due retry states and returns defensive copies", async () => {
    const provider = createMemorySimulationWorkerPendingRecoveryRetryStateProvider([
      retryStateFixture({
        nextRetryAt: "2026-06-25T00:00:30.000Z",
        resultId: "result-one",
        status: "retry_wait"
      })
    ]);
    const due = await provider.listDueRetryStates(T1, 10);
    due[0].attemptCount = 99;

    const loaded = await provider.getRetryState("result-one");
    assert.equal(loaded?.attemptCount, 0);
  });

  it("isolates the same result id across tenant scopes", async () => {
    const provider = createMemorySimulationWorkerPendingRecoveryRetryStateProvider();
    const tenantA = { organizationId: "org-a", spaceId: "space-a" };
    const tenantB = { organizationId: "org-b", spaceId: "space-b" };

    await provider.putRetryState(retryStateFixture({ attemptCount: 1, status: "retry_wait", nextRetryAt: T0 }), tenantA);
    await provider.putRetryState(retryStateFixture({ attemptCount: 2, status: "retry_wait", nextRetryAt: T0 }), tenantB);

    assert.equal((await provider.getRetryState("result-one", tenantA))?.attemptCount, 1);
    assert.equal((await provider.getRetryState("result-one", tenantB))?.attemptCount, 2);
    assert.deepEqual((await provider.listDueRetryStates(T1, 10, tenantA)).map((state) => state.attemptCount), [1]);
    assert.deepEqual((await provider.listDueRetryStates(T1, 10, tenantB)).map((state) => state.attemptCount), [2]);
  });
});

const T0 = "2026-06-25T00:00:00.000Z";
const T1 = "2026-06-25T00:01:00.000Z";

function retryStateFixture(
  patch: Partial<SimulationWorkerPendingRecoveryRetryState> = {}
): SimulationWorkerPendingRecoveryRetryState {
  return {
    attemptCount: 0,
    lastUpdatedAt: T0,
    resultId: "result-one",
    status: "pending",
    ...patch
  };
}

function decisionFixture(
  patch: Partial<SimulationWorkerPendingRecoveryRetryDecision>
): SimulationWorkerPendingRecoveryRetryDecision {
  if (patch.action === "no_retry") {
    return {
      action: "no_retry",
      diagnostic: diagnosticFixture(),
      reason: patch.reason === "skipped" ? "skipped" : "completed"
    };
  }
  if (patch.action === "dead_letter") {
    return {
      action: "dead_letter",
      diagnostic: diagnosticFixture(),
      reason: patch.reason === "max_attempts_exceeded" ? "max_attempts_exceeded" : "non_recoverable"
    };
  }
  return {
    action: "retry_later",
    diagnostic: diagnosticFixture(),
    nextRetryAt: patch.action === "retry_later" && patch.nextRetryAt ? patch.nextRetryAt : T1,
    reason: patch.action === "retry_later" && patch.reason ? patch.reason : "temporary_block"
  };
}

function diagnosticFixture(
  patch: Partial<SimulationWorkerPendingRecoveryDiagnosticRecord> = {}
): SimulationWorkerPendingRecoveryDiagnosticRecord {
  return {
    code: "simulation.pending_recovery.replay_blocked.source_unavailable",
    createdAt: T0,
    executionKind: "replay_blocked",
    message: "source unavailable",
    resultId: "result-one",
    runId: "run-one",
    severity: "warning",
    tickIndex: 1,
    workKind: "replay_then_recover",
    ...patch
  };
}
