import type {
  SimulationWorkerPendingRecoveryDiagnosticRecord,
  SimulationWorkerPendingRecoveryDiagnosticsSink
} from "./simulation_worker_pending_commit_diagnostics.js";
import type {
  SimulationWorkerPendingRecoveryReloadSkip
} from "./simulation_worker_pending_commit_reload_planner.js";

export interface BuildSimulationWorkerPendingRecoveryReloadDiagnosticsInput {
  createdAt: string;
  reloadSkips: SimulationWorkerPendingRecoveryReloadSkip[];
}

export interface RecordSimulationWorkerPendingRecoveryReloadDiagnosticsInput
  extends BuildSimulationWorkerPendingRecoveryReloadDiagnosticsInput {
  sink: SimulationWorkerPendingRecoveryDiagnosticsSink;
}

export function buildSimulationWorkerPendingRecoveryReloadDiagnostics(
  input: BuildSimulationWorkerPendingRecoveryReloadDiagnosticsInput
): SimulationWorkerPendingRecoveryDiagnosticRecord[] {
  return input.reloadSkips.map((skip) => diagnosticFromReloadSkip(skip, input.createdAt));
}

export async function recordSimulationWorkerPendingRecoveryReloadDiagnostics(
  input: RecordSimulationWorkerPendingRecoveryReloadDiagnosticsInput
): Promise<SimulationWorkerPendingRecoveryDiagnosticRecord[]> {
  const records = buildSimulationWorkerPendingRecoveryReloadDiagnostics(input);
  await input.sink.recordPendingRecoveryDiagnostics(records);
  return records;
}

function diagnosticFromReloadSkip(
  skip: SimulationWorkerPendingRecoveryReloadSkip,
  createdAt: string
): SimulationWorkerPendingRecoveryDiagnosticRecord {
  if (skip.reason === "missing_result") {
    return {
      code: "simulation.pending_recovery.reload_skipped.missing_result",
      createdAt,
      details: {
        attemptCount: skip.retryState.attemptCount,
        retryStatus: skip.retryState.status
      },
      executionKind: "reload",
      message: "pending recovery reload skipped: missing_result",
      resultId: skip.retryState.resultId,
      severity: "warning"
    };
  }
  if (skip.reason === "missing_run") {
    return {
      code: "simulation.pending_recovery.reload_skipped.missing_run",
      createdAt,
      details: {
        attemptCount: skip.retryState.attemptCount,
        retryStatus: skip.retryState.status
      },
      executionKind: "reload",
      message: "pending recovery reload skipped: missing_run",
      resultId: skip.result.resultId,
      runId: skip.result.runId,
      severity: "warning",
      tickIndex: skip.result.tickIndex
    };
  }
  return {
    code: "simulation.pending_recovery.reload_skipped.run_mismatch",
    createdAt,
    details: {
      attemptCount: skip.retryState.attemptCount,
      expectedRunId: skip.result.runId,
      loadedRunId: skip.run.runId,
      retryStatus: skip.retryState.status
    },
    executionKind: "reload",
    message: "pending recovery reload skipped: run_mismatch",
    resultId: skip.result.resultId,
    runId: skip.result.runId,
    severity: "error",
    tickIndex: skip.result.tickIndex
  };
}
