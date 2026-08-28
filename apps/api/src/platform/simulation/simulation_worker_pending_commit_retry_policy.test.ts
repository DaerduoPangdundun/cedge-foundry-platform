import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  decideSimulationWorkerPendingRecoveryRetry
} from "./simulation_worker_pending_commit_retry_policy.js";
import type {
  SimulationWorkerPendingRecoveryDiagnosticRecord
} from "./simulation_worker_pending_commit_diagnostics.js";

describe("simulation worker pending recovery retry policy", () => {
  it("maps committed diagnostics to no_retry", () => {
    const decision = decideSimulationWorkerPendingRecoveryRetry({
      attemptCount: 0,
      baseDelayMs: 1000,
      diagnostic: diagnosticFixture({
        code: "simulation.pending_recovery.recovered.committed",
        severity: "info"
      }),
      maxAttempts: 3,
      now: T0
    });

    assert.equal(decision.action, "no_retry");
    assert.equal(decision.reason, "completed");
  });

  it("maps warning diagnostics to retry_later with nextRetryAt", () => {
    const decision = decideSimulationWorkerPendingRecoveryRetry({
      attemptCount: 1,
      baseDelayMs: 5000,
      diagnostic: diagnosticFixture({
        code: "simulation.pending_recovery.replay_blocked.source_unavailable",
        severity: "warning"
      }),
      maxAttempts: 3,
      now: T0
    });

    assert.equal(decision.action, "retry_later");
    assert.equal(decision.action === "retry_later" && decision.reason, "temporary_block");
    assert.equal(decision.action === "retry_later" && decision.nextRetryAt, "2026-06-25T00:00:05.000Z");
  });

  it("maps non-recoverable error diagnostics to dead_letter", () => {
    const decision = decideSimulationWorkerPendingRecoveryRetry({
      attemptCount: 0,
      baseDelayMs: 1000,
      diagnostic: diagnosticFixture({
        code: "simulation.pending_recovery.replay_blocked.invalid_replay",
        severity: "error"
      }),
      maxAttempts: 3,
      now: T0
    });

    assert.equal(decision.action, "dead_letter");
    assert.equal(decision.action === "dead_letter" && decision.reason, "non_recoverable");
  });

  it("maps skip diagnostics to no_retry", () => {
    const decision = decideSimulationWorkerPendingRecoveryRetry({
      attemptCount: 0,
      baseDelayMs: 1000,
      diagnostic: diagnosticFixture({
        code: "simulation.pending_recovery.not_executed.skip",
        severity: "info",
        workKind: "skip"
      }),
      maxAttempts: 3,
      now: T0
    });

    assert.equal(decision.action, "no_retry");
    assert.equal(decision.reason, "skipped");
  });

  it("dead-letters retryable diagnostics after max attempts", () => {
    const decision = decideSimulationWorkerPendingRecoveryRetry({
      attemptCount: 3,
      baseDelayMs: 1000,
      diagnostic: diagnosticFixture({
        code: "simulation.pending_recovery.not_executed.wait_for_prior_tick",
        severity: "warning",
        workKind: "wait_for_prior_tick"
      }),
      maxAttempts: 3,
      now: T0
    });

    assert.equal(decision.action, "dead_letter");
    assert.equal(decision.action === "dead_letter" && decision.reason, "max_attempts_exceeded");
  });

  it("maps batch limit diagnostics to retry_later", () => {
    const decision = decideSimulationWorkerPendingRecoveryRetry({
      attemptCount: 0,
      baseDelayMs: 250,
      diagnostic: diagnosticFixture({
        code: "simulation.pending_recovery.batch_skipped_by_limit",
        executionKind: "batch",
        severity: "warning"
      }),
      maxAttempts: 1,
      now: T0
    });

    assert.equal(decision.action, "retry_later");
    assert.equal(decision.action === "retry_later" && decision.reason, "batch_limit");
  });

  it("maps reload missing evidence diagnostics to waiting_for_evidence", () => {
    const decision = decideSimulationWorkerPendingRecoveryRetry({
      attemptCount: 0,
      baseDelayMs: 1000,
      diagnostic: diagnosticFixture({
        code: "simulation.pending_recovery.reload_skipped.missing_result",
        executionKind: "reload",
        severity: "warning"
      }),
      maxAttempts: 3,
      now: T0
    });

    assert.equal(decision.action, "retry_later");
    assert.equal(decision.action === "retry_later" && decision.reason, "waiting_for_evidence");
  });

  it("maps reload run mismatch diagnostics to dead_letter", () => {
    const decision = decideSimulationWorkerPendingRecoveryRetry({
      attemptCount: 0,
      baseDelayMs: 1000,
      diagnostic: diagnosticFixture({
        code: "simulation.pending_recovery.reload_skipped.run_mismatch",
        executionKind: "reload",
        severity: "error"
      }),
      maxAttempts: 3,
      now: T0
    });

    assert.equal(decision.action, "dead_letter");
    assert.equal(decision.action === "dead_letter" && decision.reason, "non_recoverable");
  });
});

const T0 = "2026-06-25T00:00:00.000Z";

function diagnosticFixture(
  patch: Partial<SimulationWorkerPendingRecoveryDiagnosticRecord> = {}
): SimulationWorkerPendingRecoveryDiagnosticRecord {
  return {
    code: "simulation.pending_recovery.not_executed.wait_for_prior_tick",
    createdAt: T0,
    executionKind: "not_executed",
    message: "pending recovery work not executed",
    resultId: "result-one",
    runId: "run-one",
    severity: "warning",
    tickIndex: 1,
    workKind: "wait_for_prior_tick",
    ...patch
  };
}
