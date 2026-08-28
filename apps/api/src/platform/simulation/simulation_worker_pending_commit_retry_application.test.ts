import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  SimulationWorkerPendingRecoveryDiagnosticRecord
} from "./simulation_worker_pending_commit_diagnostics.js";
import {
  applySimulationWorkerPendingRecoveryDiagnosticRetry,
  applySimulationWorkerPendingRecoveryDiagnosticRetryBatch
} from "./simulation_worker_pending_commit_retry_application.js";
import {
  createMemorySimulationWorkerPendingRecoveryRetryStateProvider,
  type SimulationWorkerPendingRecoveryRetryState
} from "./simulation_worker_pending_commit_retry_state.js";

describe("simulation worker pending recovery retry decision application", () => {
  it("applies retry_later decision through provider with incremented attempt", async () => {
    const provider = createMemorySimulationWorkerPendingRecoveryRetryStateProvider([
      retryStateFixture({ attemptCount: 1, status: "retry_wait" })
    ]);
    const outcome = await applySimulationWorkerPendingRecoveryDiagnosticRetry({
      baseDelayMs: 5000,
      diagnostic: diagnosticFixture({ code: "simulation.pending_recovery.replay_blocked.source_unavailable" }),
      maxAttempts: 3,
      now: T1,
      provider
    });

    assert.equal(outcome.kind, "applied");
    assert.equal(outcome.kind === "applied" && outcome.decision.action, "retry_later");
    assert.equal(outcome.kind === "applied" && outcome.state.status, "retry_wait");
    assert.equal(outcome.kind === "applied" && outcome.state.attemptCount, 2);
    assert.equal(outcome.kind === "applied" && outcome.state.nextRetryAt, "2026-06-25T00:01:05.000Z");
  });

  it("applies dead_letter decision without incrementing attempt", async () => {
    const provider = createMemorySimulationWorkerPendingRecoveryRetryStateProvider([
      retryStateFixture({ attemptCount: 2, status: "retry_wait" })
    ]);
    const outcome = await applySimulationWorkerPendingRecoveryDiagnosticRetry({
      baseDelayMs: 1000,
      diagnostic: diagnosticFixture({
        code: "simulation.pending_recovery.reload_skipped.run_mismatch",
        executionKind: "reload",
        severity: "error"
      }),
      maxAttempts: 3,
      now: T1,
      provider
    });

    assert.equal(outcome.kind, "applied");
    assert.equal(outcome.kind === "applied" && outcome.state.status, "dead_letter");
    assert.equal(outcome.kind === "applied" && outcome.state.attemptCount, 2);
    assert.equal(outcome.kind === "applied" && outcome.state.deadLetterReason, "non_recoverable");
  });

  it("applies no_retry decision as completed state", async () => {
    const provider = createMemorySimulationWorkerPendingRecoveryRetryStateProvider([
      retryStateFixture({ attemptCount: 1, status: "retry_wait" })
    ]);
    const outcome = await applySimulationWorkerPendingRecoveryDiagnosticRetry({
      baseDelayMs: 1000,
      diagnostic: diagnosticFixture({
        code: "simulation.pending_recovery.recovered.committed",
        severity: "info"
      }),
      maxAttempts: 3,
      now: T1,
      provider
    });

    assert.equal(outcome.kind, "applied");
    assert.equal(outcome.kind === "applied" && outcome.state.status, "completed");
    assert.equal(outcome.kind === "applied" && outcome.state.nextRetryAt, undefined);
  });

  it("skips diagnostics without resultId without provider writes", async () => {
    let getCount = 0;
    let putCount = 0;
    const outcome = await applySimulationWorkerPendingRecoveryDiagnosticRetry({
      baseDelayMs: 1000,
      diagnostic: diagnosticFixture({
        code: "simulation.pending_recovery.batch_skipped_by_limit",
        executionKind: "batch",
        resultId: undefined
      }),
      maxAttempts: 3,
      now: T1,
      provider: {
        async getRetryState() {
          getCount += 1;
          return undefined;
        },
        async listDueRetryStates() {
          return [];
        },
        async putRetryState(state) {
          putCount += 1;
          return state;
        }
      }
    });

    assert.deepEqual(outcome, {
      diagnostic: diagnosticFixture({
        code: "simulation.pending_recovery.batch_skipped_by_limit",
        executionKind: "batch",
        resultId: undefined
      }),
      kind: "skipped",
      reason: "missing_result_id"
    });
    assert.equal(getCount, 0);
    assert.equal(putCount, 0);
  });

  it("preserves batch order and lets later diagnostics see earlier state", async () => {
    const provider = createMemorySimulationWorkerPendingRecoveryRetryStateProvider();
    const outcomes = await applySimulationWorkerPendingRecoveryDiagnosticRetryBatch({
      baseDelayMs: 1000,
      diagnostics: [
        diagnosticFixture({ resultId: "result-one" }),
        diagnosticFixture({
          code: "simulation.pending_recovery.batch_skipped_by_limit",
          executionKind: "batch",
          resultId: undefined
        }),
        diagnosticFixture({ resultId: "result-one" })
      ],
      maxAttempts: 3,
      now: T1,
      provider
    });
    const stored = await provider.getRetryState("result-one");

    assert.deepEqual(outcomes.map((outcome) => outcome.kind), ["applied", "skipped", "applied"]);
    assert.equal(outcomes[2].kind === "applied" && outcomes[2].existing?.attemptCount, 1);
    assert.equal(stored?.attemptCount, 2);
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
