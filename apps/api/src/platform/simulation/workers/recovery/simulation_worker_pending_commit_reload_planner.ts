import type {
  SimulationWorkerPendingRecoveryRetryState
} from "./simulation_worker_pending_commit_retry_state.js";
import type {
  SimulationWorkerPendingRecoveryReloadOutcome
} from "./simulation_worker_pending_commit_reload.js";
import {
  planSimulationWorkerPendingCommitRecoveryBatch,
  type PlanSimulationWorkerPendingCommitRecoveryBatchInput,
  type SimulationWorkerPendingCommitRecoveryWorkItem
} from "./simulation_worker_pending_commit_scheduler.js";
import type {
  SimulationWorkerResultRecord
} from "../../stores/simulation_worker_store.js";
import type {
  SimulationRun
} from "#shared/simulation";

export type SimulationWorkerPendingRecoveryReloadSkip =
  | {
      kind: "reload_skipped";
      reason: "missing_result";
      retryState: SimulationWorkerPendingRecoveryRetryState;
    }
  | {
      kind: "reload_skipped";
      reason: "missing_run";
      result: SimulationWorkerResultRecord;
      retryState: SimulationWorkerPendingRecoveryRetryState;
    }
  | {
      kind: "reload_skipped";
      reason: "run_mismatch";
      result: SimulationWorkerResultRecord;
      retryState: SimulationWorkerPendingRecoveryRetryState;
      run: SimulationRun;
    };

export type SimulationWorkerPendingRecoveryPlanner = (
  input: PlanSimulationWorkerPendingCommitRecoveryBatchInput
) => SimulationWorkerPendingCommitRecoveryWorkItem[];

export interface PlanSimulationWorkerPendingRecoveryReloadOutcomesInput {
  limit: number;
  planner?: SimulationWorkerPendingRecoveryPlanner;
  reloadOutcomes: SimulationWorkerPendingRecoveryReloadOutcome[];
}

export interface SimulationWorkerPendingRecoveryReloadPlannerOutcome {
  plannedCount: number;
  reloadSkips: SimulationWorkerPendingRecoveryReloadSkip[];
  skippedByLimit: number;
  workItems: SimulationWorkerPendingCommitRecoveryWorkItem[];
}

export function planSimulationWorkerPendingRecoveryReloadOutcomes(
  input: PlanSimulationWorkerPendingRecoveryReloadOutcomesInput
): SimulationWorkerPendingRecoveryReloadPlannerOutcome {
  const readyItems = [];
  const reloadSkips: SimulationWorkerPendingRecoveryReloadSkip[] = [];
  for (const outcome of input.reloadOutcomes) {
    if (outcome.kind === "ready") {
      readyItems.push(outcome.item);
      continue;
    }
    reloadSkips.push(reloadSkipFromOutcome(outcome));
  }

  const planner = input.planner ?? planSimulationWorkerPendingCommitRecoveryBatch;
  const workItems = planner({
    items: readyItems,
    limit: input.limit
  });
  return {
    plannedCount: readyItems.length,
    reloadSkips,
    skippedByLimit: Math.max(0, readyItems.length - workItems.length),
    workItems
  };
}

function reloadSkipFromOutcome(
  outcome: Exclude<SimulationWorkerPendingRecoveryReloadOutcome, { kind: "ready" }>
): SimulationWorkerPendingRecoveryReloadSkip {
  if (outcome.kind === "missing_result") {
    return {
      kind: "reload_skipped",
      reason: "missing_result",
      retryState: outcome.retryState
    };
  }
  if (outcome.kind === "missing_run") {
    return {
      kind: "reload_skipped",
      reason: "missing_run",
      result: outcome.result,
      retryState: outcome.retryState
    };
  }
  return {
    kind: "reload_skipped",
    reason: "run_mismatch",
    result: outcome.result,
    retryState: outcome.retryState,
    run: outcome.run
  };
}
