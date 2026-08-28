import type {
  SimulationWorkerPendingCommitRecoveryBatchOutcome
} from "./simulation_worker_pending_commit_batch_executor.js";
import type {
  SimulationWorkerPendingRecoveryDiagnosticRecord
} from "./simulation_worker_pending_commit_diagnostics.js";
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

export interface SimulationWorkerPendingRecoveryCycleSummary {
  diagnosticCount: number;
  diagnosticSeverityCounts: {
    error: number;
    info: number;
    warning: number;
  };
  dueCount: number;
  executedCount: number;
  executionSkippedByLimit: number;
  plannedCount: number;
  plannedWorkCount: number;
  planSkippedByLimit: number;
  reloadReadyCount: number;
  reloadSkippedCount: number;
  retryApplicationCounts: {
    applied: number;
    deadLetter: number;
    noRetry: number;
    retryLater: number;
    skipped: number;
  };
  terminalRetryStateCounts: {
    completed: number;
    deadLetter: number;
    retryWait: number;
    skipped: number;
  };
}

export interface BuildSimulationWorkerPendingRecoveryCycleSummaryInput {
  diagnostics: SimulationWorkerPendingRecoveryDiagnosticRecord[];
  dueRetryStates: SimulationWorkerPendingRecoveryRetryState[];
  execution: SimulationWorkerPendingCommitRecoveryBatchOutcome;
  planner: SimulationWorkerPendingRecoveryReloadPlannerOutcome;
  reloadOutcomes: SimulationWorkerPendingRecoveryReloadOutcome[];
  retryApplications: SimulationWorkerPendingRecoveryRetryApplicationOutcome[];
}

export function buildSimulationWorkerPendingRecoveryCycleSummary(
  input: BuildSimulationWorkerPendingRecoveryCycleSummaryInput
): SimulationWorkerPendingRecoveryCycleSummary {
  const diagnosticSeverityCounts = { error: 0, info: 0, warning: 0 };
  for (const diagnostic of input.diagnostics) {
    diagnosticSeverityCounts[diagnostic.severity] += 1;
  }

  const retryApplicationCounts = {
    applied: 0,
    deadLetter: 0,
    noRetry: 0,
    retryLater: 0,
    skipped: 0
  };
  const terminalRetryStateCounts = {
    completed: 0,
    deadLetter: 0,
    retryWait: 0,
    skipped: 0
  };
  for (const application of input.retryApplications) {
    if (application.kind === "skipped") {
      retryApplicationCounts.skipped += 1;
      terminalRetryStateCounts.skipped += 1;
      continue;
    }
    retryApplicationCounts.applied += 1;
    if (application.decision.action === "retry_later") retryApplicationCounts.retryLater += 1;
    if (application.decision.action === "dead_letter") retryApplicationCounts.deadLetter += 1;
    if (application.decision.action === "no_retry") retryApplicationCounts.noRetry += 1;
    if (application.state.status === "retry_wait") terminalRetryStateCounts.retryWait += 1;
    if (application.state.status === "dead_letter") terminalRetryStateCounts.deadLetter += 1;
    if (application.state.status === "completed") terminalRetryStateCounts.completed += 1;
  }

  return {
    diagnosticCount: input.diagnostics.length,
    diagnosticSeverityCounts,
    dueCount: input.dueRetryStates.length,
    executedCount: input.execution.executedCount,
    executionSkippedByLimit: input.execution.skippedByLimit,
    plannedCount: input.planner.plannedCount,
    plannedWorkCount: input.planner.workItems.length,
    planSkippedByLimit: input.planner.skippedByLimit,
    reloadReadyCount: input.reloadOutcomes.filter((outcome) => outcome.kind === "ready").length,
    reloadSkippedCount: input.reloadOutcomes.filter((outcome) => outcome.kind !== "ready").length,
    retryApplicationCounts,
    terminalRetryStateCounts
  };
}
