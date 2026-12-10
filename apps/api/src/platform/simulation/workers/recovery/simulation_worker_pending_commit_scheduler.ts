import type {
  SimulationRun,
  SimulationTick
} from "#shared/simulation";
import type { SimulationWorkerResultRecord } from "../../stores/simulation_worker_store.js";

type PendingRecoveryRunEvidence = SimulationRun;
type PendingRecoveryCommittedTickEvidence = Pick<SimulationTick, "diagnostics" | "runId" | "tickIndex">;

export interface SimulationWorkerPendingCommitSchedulerItem {
  committedTick?: PendingRecoveryCommittedTickEvidence;
  result: SimulationWorkerResultRecord;
  run?: PendingRecoveryRunEvidence;
}

export interface PlanSimulationWorkerPendingCommitRecoveryBatchInput {
  items: SimulationWorkerPendingCommitSchedulerItem[];
  limit: number;
}

export type SimulationWorkerPendingCommitRecoveryWorkItem =
  | {
      kind: "replay_then_recover";
      result: SimulationWorkerResultRecord;
      run: PendingRecoveryRunEvidence;
    }
  | {
      committedTick?: PendingRecoveryCommittedTickEvidence;
      kind: "recover_from_ledger_evidence";
      result: SimulationWorkerResultRecord;
      run: PendingRecoveryRunEvidence;
    }
  | {
      currentTick: number;
      kind: "wait_for_prior_tick";
      result: SimulationWorkerResultRecord;
      run: PendingRecoveryRunEvidence;
    }
  | {
      kind: "missing_run_evidence";
      result: SimulationWorkerResultRecord;
    }
  | {
      kind: "conflict";
      reason: "run_mismatch";
      result: SimulationWorkerResultRecord;
      run: PendingRecoveryRunEvidence;
    }
  | {
      kind: "skip";
      reason: "not_pending_commit";
      result: SimulationWorkerResultRecord;
    };

export function planSimulationWorkerPendingCommitRecoveryBatch(
  input: PlanSimulationWorkerPendingCommitRecoveryBatchInput
): SimulationWorkerPendingCommitRecoveryWorkItem[] {
  if (input.limit <= 0) return [];
  return input.items
    .slice(0, input.limit)
    .map((item) => planSimulationWorkerPendingCommitRecoveryItem(item));
}

export function planSimulationWorkerPendingCommitRecoveryItem(
  item: SimulationWorkerPendingCommitSchedulerItem
): SimulationWorkerPendingCommitRecoveryWorkItem {
  const { result, run } = item;
  if (result.status !== "pending_commit" || result.decisionKind !== "ready_to_commit") {
    return {
      kind: "skip",
      reason: "not_pending_commit",
      result
    };
  }
  if (!run) {
    return {
      kind: "missing_run_evidence",
      result
    };
  }
  if (result.runId !== run.runId) {
    return {
      kind: "conflict",
      reason: "run_mismatch",
      result,
      run
    };
  }
  if (result.tickIndex <= run.currentTick) {
    return {
      ...(item.committedTick ? { committedTick: item.committedTick } : {}),
      kind: "recover_from_ledger_evidence",
      result,
      run
    };
  }
  if (result.tickIndex > run.currentTick + 1) {
    return {
      currentTick: run.currentTick,
      kind: "wait_for_prior_tick",
      result,
      run
    };
  }
  return {
    kind: "replay_then_recover",
    result,
    run
  };
}
