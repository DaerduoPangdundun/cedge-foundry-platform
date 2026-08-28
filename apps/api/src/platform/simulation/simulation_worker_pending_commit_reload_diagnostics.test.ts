import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  SimulationRun
} from "#shared/simulation";
import {
  buildSimulationWorkerPendingRecoveryReloadDiagnostics,
  recordSimulationWorkerPendingRecoveryReloadDiagnostics
} from "./simulation_worker_pending_commit_reload_diagnostics.js";
import type {
  SimulationWorkerPendingRecoveryDiagnosticRecord
} from "./simulation_worker_pending_commit_diagnostics.js";
import type {
  SimulationWorkerPendingRecoveryRetryState
} from "./simulation_worker_pending_commit_retry_state.js";
import type {
  SimulationWorkerPendingRecoveryReloadSkip
} from "./simulation_worker_pending_commit_reload_planner.js";
import type {
  SimulationWorkerResultRecord
} from "./simulation_worker_store.js";

describe("simulation worker pending recovery reload diagnostics", () => {
  it("maps missing_result skip to warning diagnostic with retryState resultId", () => {
    const records = buildSimulationWorkerPendingRecoveryReloadDiagnostics({
      createdAt: T0,
      reloadSkips: [{ kind: "reload_skipped", reason: "missing_result", retryState: retryStateFixture() }]
    });

    assert.equal(records[0].code, "simulation.pending_recovery.reload_skipped.missing_result");
    assert.equal(records[0].executionKind, "reload");
    assert.equal(records[0].resultId, "result-one");
    assert.equal(records[0].severity, "warning");
  });

  it("maps missing_run skip to warning diagnostic with result evidence", () => {
    const result = resultRecordFixture({ resultId: "result-two", tickIndex: 2 });
    const records = buildSimulationWorkerPendingRecoveryReloadDiagnostics({
      createdAt: T0,
      reloadSkips: [{ kind: "reload_skipped", reason: "missing_run", result, retryState: retryStateFixture() }]
    });

    assert.equal(records[0].code, "simulation.pending_recovery.reload_skipped.missing_run");
    assert.equal(records[0].resultId, "result-two");
    assert.equal(records[0].runId, "run-one");
    assert.equal(records[0].tickIndex, 2);
    assert.equal(records[0].severity, "warning");
  });

  it("maps run_mismatch skip to error diagnostic with loaded run evidence", () => {
    const records = buildSimulationWorkerPendingRecoveryReloadDiagnostics({
      createdAt: T0,
      reloadSkips: [{
        kind: "reload_skipped",
        reason: "run_mismatch",
        result: resultRecordFixture({ runId: "run-one" }),
        retryState: retryStateFixture(),
        run: runFixture({ runId: "run-two" })
      }]
    });

    assert.equal(records[0].code, "simulation.pending_recovery.reload_skipped.run_mismatch");
    assert.equal(records[0].severity, "error");
    assert.deepEqual(records[0].details, {
      attemptCount: 1,
      expectedRunId: "run-one",
      loadedRunId: "run-two",
      retryStatus: "retry_wait"
    });
  });

  it("records reload skip diagnostics through injected sink", async () => {
    const recorded: SimulationWorkerPendingRecoveryDiagnosticRecord[] = [];
    const records = await recordSimulationWorkerPendingRecoveryReloadDiagnostics({
      createdAt: T0,
      reloadSkips: [missingResultSkipFixture()],
      sink: {
        async recordPendingRecoveryDiagnostics(recordsToRecord) {
          recorded.push(...recordsToRecord);
        }
      }
    });

    assert.equal(records.length, 1);
    assert.equal(recorded.length, 1);
    assert.equal(recorded[0].executionKind, "reload");
  });
});

const T0 = "2026-06-25T00:00:00.000Z";

function missingResultSkipFixture(): SimulationWorkerPendingRecoveryReloadSkip {
  return {
    kind: "reload_skipped",
    reason: "missing_result",
    retryState: retryStateFixture()
  };
}

function retryStateFixture(
  patch: Partial<SimulationWorkerPendingRecoveryRetryState> = {}
): SimulationWorkerPendingRecoveryRetryState {
  return {
    attemptCount: 1,
    lastDecision: "retry_later",
    lastUpdatedAt: T0,
    nextRetryAt: T0,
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

function runFixture(patch: Partial<SimulationRun> = {}): SimulationRun {
  return {
    clockMode: "manual",
    createdAt: T0,
    currentTick: 0,
    parameters: {},
    runId: "run-one",
    scenarioId: "scenario-one",
    snapshot: { frozenAt: T0 },
    status: "running",
    updatedAt: T0,
    ...patch
  };
}
