import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  SimulationWorkerPendingCommitRecoveryBatchOutcome
} from "./simulation_worker_pending_commit_batch_executor.js";
import type {
  SimulationWorkerPendingRecoveryDiagnosticRecord
} from "./simulation_worker_pending_commit_diagnostics.js";
import {
  buildSimulationWorkerPendingRecoveryCycleSummary
} from "./simulation_worker_pending_commit_recovery_cycle_summary.js";
import type {
  SimulationWorkerPendingRecoveryReloadOutcome
} from "./simulation_worker_pending_commit_reload.js";
import type {
  SimulationWorkerPendingRecoveryReloadPlannerOutcome
} from "./simulation_worker_pending_commit_reload_planner.js";
import type {
  SimulationWorkerPendingRecoveryRetryApplicationOutcome
} from "./simulation_worker_pending_commit_retry_application.js";
import type {
  SimulationWorkerPendingRecoveryRetryState
} from "./simulation_worker_pending_commit_retry_state.js";
import type {
  SimulationWorkerResultRecord
} from "./simulation_worker_store.js";

describe("simulation worker pending recovery cycle summary", () => {
  it("summarizes empty cycle as zero counts", () => {
    const summary = buildSimulationWorkerPendingRecoveryCycleSummary(summaryInputFixture());

    assert.deepEqual(summary, {
      diagnosticCount: 0,
      diagnosticSeverityCounts: { error: 0, info: 0, warning: 0 },
      dueCount: 0,
      executedCount: 0,
      executionSkippedByLimit: 0,
      plannedCount: 0,
      plannedWorkCount: 0,
      planSkippedByLimit: 0,
      reloadReadyCount: 0,
      reloadSkippedCount: 0,
      retryApplicationCounts: {
        applied: 0,
        deadLetter: 0,
        noRetry: 0,
        retryLater: 0,
        skipped: 0
      },
      terminalRetryStateCounts: {
        completed: 0,
        deadLetter: 0,
        retryWait: 0,
        skipped: 0
      }
    });
  });

  it("summarizes reload ready and reload skipped outcomes", () => {
    const summary = buildSimulationWorkerPendingRecoveryCycleSummary(summaryInputFixture({
      dueRetryStates: [retryStateFixture(), retryStateFixture({ resultId: "result-two" })],
      planner: plannerFixture({
        plannedCount: 1,
        skippedByLimit: 1
      }),
      reloadOutcomes: [
        readyReloadOutcomeFixture(),
        { kind: "missing_result", retryState: retryStateFixture({ resultId: "missing-result" }) }
      ]
    }));

    assert.equal(summary.dueCount, 2);
    assert.equal(summary.reloadReadyCount, 1);
    assert.equal(summary.reloadSkippedCount, 1);
    assert.equal(summary.plannedCount, 1);
    assert.equal(summary.planSkippedByLimit, 1);
  });

  it("summarizes diagnostics by severity", () => {
    const summary = buildSimulationWorkerPendingRecoveryCycleSummary(summaryInputFixture({
      diagnostics: [
        diagnosticFixture({ severity: "info" }),
        diagnosticFixture({ severity: "warning" }),
        diagnosticFixture({ severity: "warning" }),
        diagnosticFixture({ severity: "error" })
      ]
    }));

    assert.deepEqual(summary.diagnosticSeverityCounts, {
      error: 1,
      info: 1,
      warning: 2
    });
    assert.equal(summary.diagnosticCount, 4);
  });

  it("summarizes retry application decisions and resulting states", () => {
    const summary = buildSimulationWorkerPendingRecoveryCycleSummary(summaryInputFixture({
      retryApplications: [
        appliedRetryApplicationFixture("retry_later"),
        appliedRetryApplicationFixture("dead_letter"),
        appliedRetryApplicationFixture("no_retry"),
        {
          diagnostic: diagnosticFixture({ resultId: undefined }),
          kind: "skipped",
          reason: "missing_result_id"
        }
      ]
    }));

    assert.deepEqual(summary.retryApplicationCounts, {
      applied: 3,
      deadLetter: 1,
      noRetry: 1,
      retryLater: 1,
      skipped: 1
    });
    assert.deepEqual(summary.terminalRetryStateCounts, {
      completed: 1,
      deadLetter: 1,
      retryWait: 1,
      skipped: 1
    });
  });

  it("summarizes execution counts and skipped work", () => {
    const summary = buildSimulationWorkerPendingRecoveryCycleSummary(summaryInputFixture({
      execution: executionFixture({
        executedCount: 2,
        plannedCount: 5,
        skippedByLimit: 3
      }),
      planner: plannerFixture({
        workItems: [{ kind: "skip", reason: "not_pending_commit", result: resultRecordFixture() }]
      })
    }));

    assert.equal(summary.executedCount, 2);
    assert.equal(summary.executionSkippedByLimit, 3);
    assert.equal(summary.plannedWorkCount, 1);
  });
});

const T0 = "2026-06-25T00:00:00.000Z";

function summaryInputFixture(patch: Partial<{
  diagnostics: SimulationWorkerPendingRecoveryDiagnosticRecord[];
  dueRetryStates: SimulationWorkerPendingRecoveryRetryState[];
  execution: SimulationWorkerPendingCommitRecoveryBatchOutcome;
  planner: SimulationWorkerPendingRecoveryReloadPlannerOutcome;
  reloadOutcomes: SimulationWorkerPendingRecoveryReloadOutcome[];
  retryApplications: SimulationWorkerPendingRecoveryRetryApplicationOutcome[];
}> = {}): Parameters<typeof buildSimulationWorkerPendingRecoveryCycleSummary>[0] {
  return {
    diagnostics: [],
    dueRetryStates: [],
    execution: executionFixture(),
    planner: plannerFixture(),
    reloadOutcomes: [],
    retryApplications: [],
    ...patch
  };
}

function executionFixture(
  patch: Partial<SimulationWorkerPendingCommitRecoveryBatchOutcome> = {}
): SimulationWorkerPendingCommitRecoveryBatchOutcome {
  return {
    executedCount: 0,
    maxConcurrency: 0,
    outcomes: [],
    plannedCount: 0,
    skippedByLimit: 0,
    ...patch
  };
}

function plannerFixture(
  patch: Partial<SimulationWorkerPendingRecoveryReloadPlannerOutcome> = {}
): SimulationWorkerPendingRecoveryReloadPlannerOutcome {
  return {
    plannedCount: 0,
    reloadSkips: [],
    skippedByLimit: 0,
    workItems: [],
    ...patch
  };
}

function readyReloadOutcomeFixture(): SimulationWorkerPendingRecoveryReloadOutcome {
  return {
    item: {
      result: resultRecordFixture()
    },
    kind: "ready",
    retryState: retryStateFixture()
  };
}

function appliedRetryApplicationFixture(
  action: "dead_letter" | "no_retry" | "retry_later"
): SimulationWorkerPendingRecoveryRetryApplicationOutcome {
  const diagnostic = diagnosticFixture();
  if (action === "dead_letter") {
    return {
      decision: { action, diagnostic, reason: "non_recoverable" },
      diagnostic,
      kind: "applied",
      state: retryStateFixture({ deadLetterReason: "non_recoverable", status: "dead_letter" })
    };
  }
  if (action === "no_retry") {
    return {
      decision: { action, diagnostic, reason: "completed" },
      diagnostic,
      kind: "applied",
      state: retryStateFixture({ status: "completed" })
    };
  }
  return {
    decision: {
      action,
      diagnostic,
      nextRetryAt: "2026-06-25T00:01:00.000Z",
      reason: "temporary_block"
    },
    diagnostic,
    kind: "applied",
    state: retryStateFixture({ nextRetryAt: "2026-06-25T00:01:00.000Z", status: "retry_wait" })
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

function retryStateFixture(
  patch: Partial<SimulationWorkerPendingRecoveryRetryState> = {}
): SimulationWorkerPendingRecoveryRetryState {
  return {
    attemptCount: 1,
    lastUpdatedAt: T0,
    resultId: "result-one",
    status: "retry_wait",
    ...patch
  };
}

function resultRecordFixture(patch: Partial<SimulationWorkerResultRecord> = {}): SimulationWorkerResultRecord {
  return {
    createdAt: T0,
    decisionKind: "ready_to_commit",
    diagnostics: [],
    jobId: "job-one",
    outputHash: "sha256:output-one",
    resultId: "result-one",
    runId: "run-one",
    status: "pending_commit",
    tickIndex: 1,
    workerVersion: "worker-test",
    ...patch
  };
}
