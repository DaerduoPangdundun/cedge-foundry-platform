import {
  executeSimulationWorkerPendingCommitRecoveryWork,
  type ExecuteSimulationWorkerPendingCommitRecoveryWorkInput,
  type SimulationWorkerPendingCommitRecoveryExecutionOutcome
} from "./simulation_worker_pending_commit_executor.js";
import type {
  SimulationWorkerPendingCommitRecoveryWorkItem
} from "./simulation_worker_pending_commit_scheduler.js";
import type {
  SimulationWorkerOutputReplaySource
} from "../replay/simulation_worker_output_replay_source.js";

export type SimulationWorkerPendingCommitRecoveryWorkExecutor = (
  input: ExecuteSimulationWorkerPendingCommitRecoveryWorkInput
) => Promise<SimulationWorkerPendingCommitRecoveryExecutionOutcome>;

export interface ExecuteSimulationWorkerPendingCommitRecoveryBatchInput {
  executor?: SimulationWorkerPendingCommitRecoveryWorkExecutor;
  limit: number;
  maxConcurrency?: number;
  recovery: ExecuteSimulationWorkerPendingCommitRecoveryWorkInput["recovery"];
  sources: SimulationWorkerOutputReplaySource[];
  workItems: SimulationWorkerPendingCommitRecoveryWorkItem[];
}

export interface SimulationWorkerPendingCommitRecoveryBatchOutcome {
  executedCount: number;
  maxConcurrency: number;
  outcomes: SimulationWorkerPendingCommitRecoveryExecutionOutcome[];
  plannedCount: number;
  skippedByLimit: number;
}

export async function executeSimulationWorkerPendingCommitRecoveryBatch(
  input: ExecuteSimulationWorkerPendingCommitRecoveryBatchInput
): Promise<SimulationWorkerPendingCommitRecoveryBatchOutcome> {
  if (input.limit <= 0) {
    return {
      executedCount: 0,
      maxConcurrency: 0,
      outcomes: [],
      plannedCount: input.workItems.length,
      skippedByLimit: input.workItems.length
    };
  }

  const workItems = input.workItems.slice(0, input.limit);
  const maxConcurrency = Math.min(workItems.length, Math.max(1, input.maxConcurrency ?? 1));
  const outcomes = new Array<SimulationWorkerPendingCommitRecoveryExecutionOutcome>(workItems.length);
  const executor = input.executor ?? executeSimulationWorkerPendingCommitRecoveryWork;
  let nextIndex = 0;

  async function executeNext(): Promise<void> {
    while (nextIndex < workItems.length) {
      const index = nextIndex;
      nextIndex += 1;
      outcomes[index] = await executor({
        recovery: input.recovery,
        sources: input.sources,
        work: workItems[index]
      });
    }
  }

  await Promise.all(Array.from({ length: maxConcurrency }, () => executeNext()));
  return {
    executedCount: outcomes.length,
    maxConcurrency,
    outcomes,
    plannedCount: input.workItems.length,
    skippedByLimit: Math.max(0, input.workItems.length - workItems.length)
  };
}
