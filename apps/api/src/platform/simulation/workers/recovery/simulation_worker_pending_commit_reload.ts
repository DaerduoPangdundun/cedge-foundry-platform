import type {
  SimulationRun,
  SimulationProjectScope,
  SimulationTick
} from "#shared/simulation";
import type {
  SimulationWorkerPendingCommitSchedulerItem
} from "./simulation_worker_pending_commit_scheduler.js";
import type {
  SimulationWorkerPendingRecoveryRetryState
} from "./simulation_worker_pending_commit_retry_state.js";
import type {
  SimulationWorkerResultRecord,
  SimulationWorkerResultStore
} from "../../stores/simulation_worker_store.js";
import type {
  SimulationStore
} from "../../stores/simulation_store.js";

type PendingRecoveryCommittedTickEvidence = Pick<SimulationTick, "diagnostics" | "runId" | "tickIndex">;

export interface SimulationWorkerPendingRecoveryCommittedTickStore {
  getCommittedTick(
    runId: string,
    tickIndex: number,
    scope?: SimulationProjectScope
  ): Promise<PendingRecoveryCommittedTickEvidence | undefined>;
}

export interface ReloadSimulationWorkerPendingRecoveryItemInput {
  stores: {
    committedTicks?: SimulationWorkerPendingRecoveryCommittedTickStore;
    results: Pick<SimulationWorkerResultStore, "getResult">;
    runs: Pick<SimulationStore, "getRun">;
  };
  retryState: SimulationWorkerPendingRecoveryRetryState;
  scope?: SimulationProjectScope;
}

export interface ReloadSimulationWorkerPendingRecoveryBatchInput {
  retryStates: SimulationWorkerPendingRecoveryRetryState[];
  scope?: SimulationProjectScope;
  stores: ReloadSimulationWorkerPendingRecoveryItemInput["stores"];
}

export type SimulationWorkerPendingRecoveryReloadOutcome =
  | {
      item: SimulationWorkerPendingCommitSchedulerItem;
      kind: "ready";
      retryState: SimulationWorkerPendingRecoveryRetryState;
    }
  | {
      kind: "missing_result";
      retryState: SimulationWorkerPendingRecoveryRetryState;
    }
  | {
      kind: "missing_run";
      result: SimulationWorkerResultRecord;
      retryState: SimulationWorkerPendingRecoveryRetryState;
    }
  | {
      kind: "run_mismatch";
      result: SimulationWorkerResultRecord;
      retryState: SimulationWorkerPendingRecoveryRetryState;
      run: SimulationRun;
    };

export async function reloadSimulationWorkerPendingRecoveryItem(
  input: ReloadSimulationWorkerPendingRecoveryItemInput
): Promise<SimulationWorkerPendingRecoveryReloadOutcome> {
  const result = await input.stores.results.getResult(input.retryState.resultId, input.scope);
  if (!result) {
    return {
      kind: "missing_result",
      retryState: input.retryState
    };
  }
  const run = await input.stores.runs.getRun(result.runId, input.scope);
  if (!run) {
    return {
      kind: "missing_run",
      result,
      retryState: input.retryState
    };
  }
  if (run.runId !== result.runId) {
    return {
      kind: "run_mismatch",
      result,
      retryState: input.retryState,
      run
    };
  }
  const committedTick = await maybeLoadCommittedTick(input.stores.committedTicks, result, run, input.scope);
  return {
    item: {
      ...(committedTick ? { committedTick } : {}),
      result,
      run
    },
    kind: "ready",
    retryState: input.retryState
  };
}

export async function reloadSimulationWorkerPendingRecoveryBatch(
  input: ReloadSimulationWorkerPendingRecoveryBatchInput
): Promise<SimulationWorkerPendingRecoveryReloadOutcome[]> {
  const outcomes: SimulationWorkerPendingRecoveryReloadOutcome[] = [];
  for (const retryState of input.retryStates) {
    outcomes.push(await reloadSimulationWorkerPendingRecoveryItem({
      retryState,
      stores: input.stores,
      ...(input.scope ? { scope: input.scope } : {})
    }));
  }
  return outcomes;
}

async function maybeLoadCommittedTick(
  committedTicks: SimulationWorkerPendingRecoveryCommittedTickStore | undefined,
  result: SimulationWorkerResultRecord,
  run: SimulationRun,
  scope?: SimulationProjectScope
): Promise<PendingRecoveryCommittedTickEvidence | undefined> {
  if (!committedTicks || result.tickIndex > run.currentTick) return undefined;
  return committedTicks.getCommittedTick(result.runId, result.tickIndex, scope);
}
