import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  SimulationWorkerPendingCommitRecoveryBatchOutcome
} from "./simulation_worker_pending_commit_batch_executor.js";
import type {
  SimulationWorkerPendingCommitRecoveryExecutionOutcome
} from "./simulation_worker_pending_commit_executor.js";
import type {
  SimulationWorkerPendingCommitRecoveryWorkItem
} from "./simulation_worker_pending_commit_scheduler.js";
import type { SimulationWorkerResultRecord } from "./simulation_worker_store.js";
import {
  buildSimulationWorkerPendingRecoveryDiagnostics,
  recordSimulationWorkerPendingRecoveryDiagnostics,
  type SimulationWorkerPendingRecoveryDiagnosticRecord
} from "./simulation_worker_pending_commit_diagnostics.js";

describe("simulation worker pending recovery diagnostics", () => {
  it("maps committed recovery outcomes to info diagnostics", () => {
    const records = buildSimulationWorkerPendingRecoveryDiagnostics({
      batch: batchFixture([recoveredOutcomeFixture("committed")]),
      createdAt: T0
    });

    assert.equal(records.length, 1);
    assert.equal(records[0]?.severity, "info");
    assert.equal(records[0]?.code, "simulation.pending_recovery.recovered.committed");
    assert.equal(records[0]?.resultId, "result-one");
  });

  it("maps invalid replay blocks to error diagnostics", () => {
    const records = buildSimulationWorkerPendingRecoveryDiagnostics({
      batch: batchFixture([replayBlockedOutcomeFixture("invalid_replay")]),
      createdAt: T0
    });

    assert.equal(records[0]?.severity, "error");
    assert.equal(records[0]?.code, "simulation.pending_recovery.replay_blocked.invalid_replay");
    assert.equal(records[0]?.details?.replayAttemptCount, 1);
  });

  it("maps waiting work to warning diagnostics", () => {
    const records = buildSimulationWorkerPendingRecoveryDiagnostics({
      batch: batchFixture([notExecutedOutcomeFixture("wait_for_prior_tick")]),
      createdAt: T0
    });

    assert.equal(records[0]?.severity, "warning");
    assert.equal(records[0]?.code, "simulation.pending_recovery.not_executed.wait_for_prior_tick");
  });

  it("adds a batch warning when work was skipped by limit", () => {
    const records = buildSimulationWorkerPendingRecoveryDiagnostics({
      batch: {
        ...batchFixture([notExecutedOutcomeFixture("skip")]),
        plannedCount: 3,
        skippedByLimit: 2
      },
      createdAt: T0
    });

    assert.equal(records.length, 2);
    assert.equal(records[1]?.executionKind, "batch");
    assert.equal(records[1]?.severity, "warning");
    assert.equal(records[1]?.details?.skippedByLimit, 2);
  });

  it("passes records to the injected diagnostics sink", async () => {
    const captured: SimulationWorkerPendingRecoveryDiagnosticRecord[][] = [];

    const records = await recordSimulationWorkerPendingRecoveryDiagnostics({
      batch: batchFixture([recoveredOutcomeFixture("marked_committed")]),
      createdAt: T0,
      sink: {
        async recordPendingRecoveryDiagnostics(recordsToRecord) {
          captured.push(recordsToRecord);
        }
      }
    });

    assert.equal(records[0]?.code, "simulation.pending_recovery.recovered.marked_committed");
    assert.equal(captured.length, 1);
    assert.deepEqual(captured[0], records);
  });
});

const T0 = "2026-06-25T00:00:00.000Z";

function batchFixture(
  outcomes: SimulationWorkerPendingCommitRecoveryExecutionOutcome[]
): SimulationWorkerPendingCommitRecoveryBatchOutcome {
  return {
    executedCount: outcomes.length,
    maxConcurrency: 1,
    outcomes,
    plannedCount: outcomes.length,
    skippedByLimit: 0
  };
}

function recoveredOutcomeFixture(
  recoveryKind: "committed" | "marked_committed"
): SimulationWorkerPendingCommitRecoveryExecutionOutcome {
  const result = resultRecordFixture();
  const work: Extract<
    SimulationWorkerPendingCommitRecoveryWorkItem,
    { kind: "recover_from_ledger_evidence" }
  > = {
    kind: "recover_from_ledger_evidence",
    result,
    run: runFixture()
  };
  return {
    kind: "recovered",
    recovery: recoveryKind === "committed"
      ? {
          kind: "committed",
          result,
          serviceCommit: {} as never
        }
      : {
          kind: "marked_committed",
          result
        },
    work
  };
}

function replayBlockedOutcomeFixture(
  replayKind: "invalid_replay" | "mismatch"
): SimulationWorkerPendingCommitRecoveryExecutionOutcome {
  return {
    kind: "replay_blocked",
    replay: {
      attempts: [{
        errorMessage: replayKind === "invalid_replay" ? "bad replay" : undefined,
        kind: replayKind,
        sourceId: "source-one"
      }],
      errorMessage: replayKind === "invalid_replay" ? "bad replay" : undefined,
      kind: replayKind,
      sourceId: "source-one"
    } as never,
    work: workFixture("replay_then_recover") as Extract<
      SimulationWorkerPendingCommitRecoveryWorkItem,
      { kind: "replay_then_recover" }
    >
  };
}

function notExecutedOutcomeFixture(
  workKind: "skip" | "wait_for_prior_tick"
): SimulationWorkerPendingCommitRecoveryExecutionOutcome {
  return {
    kind: "not_executed",
    work: workFixture(workKind) as Extract<
      SimulationWorkerPendingCommitRecoveryWorkItem,
      { kind: typeof workKind }
    >
  };
}

function workFixture(kind: SimulationWorkerPendingCommitRecoveryWorkItem["kind"]): SimulationWorkerPendingCommitRecoveryWorkItem {
  const result = resultRecordFixture();
  if (kind === "recover_from_ledger_evidence") {
    return {
      kind,
      result,
      run: runFixture()
    };
  }
  if (kind === "replay_then_recover") {
    return {
      kind,
      result,
      run: runFixture()
    };
  }
  if (kind === "wait_for_prior_tick") {
    return {
      currentTick: 0,
      kind,
      result,
      run: runFixture()
    };
  }
  if (kind === "skip") {
    return {
      kind,
      reason: "not_pending_commit",
      result
    };
  }
  throw new Error(`unsupported test work kind: ${kind}`);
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

function runFixture() {
  return {
    clockMode: "manual" as const,
    createdAt: T0,
    currentTick: 0,
    parameters: {},
    runId: "run-one",
    scenarioId: "scenario-one",
    snapshot: { frozenAt: T0 },
    status: "created" as const,
    updatedAt: T0
  };
}
