import type {
  RecoverSimulationWorkerPendingCommitInput,
  SimulationWorkerPendingCommitRecoveryOutcome
} from "./simulation_worker_pending_commit_recovery.js";
import {
  recoverSimulationWorkerPendingCommit
} from "./simulation_worker_pending_commit_recovery.js";
import type {
  SimulationWorkerPendingCommitRecoveryWorkItem
} from "./simulation_worker_pending_commit_scheduler.js";
import {
  resolveSimulationWorkerOutputReplaySourceChain,
  type SimulationWorkerOutputReplaySourceChainOutcome
} from "../replay/simulation_worker_output_replay_chain.js";
import type {
  SimulationWorkerOutputReplaySource
} from "../replay/simulation_worker_output_replay_source.js";

type ReplayWorkItem = Extract<
  SimulationWorkerPendingCommitRecoveryWorkItem,
  { kind: "replay_then_recover" }
>;
type LedgerRecoveryWorkItem = Extract<
  SimulationWorkerPendingCommitRecoveryWorkItem,
  { kind: "recover_from_ledger_evidence" }
>;
type ExecutableWorkItem = ReplayWorkItem | LedgerRecoveryWorkItem;
type NonExecutableWorkItem = Exclude<SimulationWorkerPendingCommitRecoveryWorkItem, ExecutableWorkItem>;
type ReadyReplayOutcome = Extract<SimulationWorkerOutputReplaySourceChainOutcome, { kind: "ready" }>;
type BlockedReplayOutcome = Exclude<SimulationWorkerOutputReplaySourceChainOutcome, ReadyReplayOutcome>;

export interface ExecuteSimulationWorkerPendingCommitRecoveryWorkInput {
  recovery: Omit<RecoverSimulationWorkerPendingCommitInput, "committedTick" | "readyDecision" | "result" | "run">;
  sources: SimulationWorkerOutputReplaySource[];
  work: SimulationWorkerPendingCommitRecoveryWorkItem;
}

export type SimulationWorkerPendingCommitRecoveryExecutionOutcome =
  | {
      kind: "recovered";
      recovery: SimulationWorkerPendingCommitRecoveryOutcome;
      replay?: ReadyReplayOutcome;
      work: ExecutableWorkItem;
    }
  | {
      kind: "replay_blocked";
      replay: BlockedReplayOutcome;
      work: ReplayWorkItem;
    }
  | {
      kind: "not_executed";
      work: NonExecutableWorkItem;
    };

export async function executeSimulationWorkerPendingCommitRecoveryWork(
  input: ExecuteSimulationWorkerPendingCommitRecoveryWorkInput
): Promise<SimulationWorkerPendingCommitRecoveryExecutionOutcome> {
  const { work } = input;
  if (work.kind === "replay_then_recover") {
    return executeReplayThenRecover(input, work);
  }
  if (work.kind === "recover_from_ledger_evidence") {
    return {
      kind: "recovered",
      recovery: await recoverSimulationWorkerPendingCommit({
        ...input.recovery,
        committedTick: work.committedTick,
        result: work.result,
        run: work.run
      }),
      work
    };
  }
  return {
    kind: "not_executed",
    work
  };
}

async function executeReplayThenRecover(
  input: ExecuteSimulationWorkerPendingCommitRecoveryWorkInput,
  work: ReplayWorkItem
): Promise<SimulationWorkerPendingCommitRecoveryExecutionOutcome> {
  const replay = await resolveSimulationWorkerOutputReplaySourceChain({
    result: work.result,
    run: work.run,
    sources: input.sources
  });
  if (replay.kind !== "ready") {
    return {
      kind: "replay_blocked",
      replay,
      work
    };
  }
  return {
    kind: "recovered",
    recovery: await recoverSimulationWorkerPendingCommit({
      ...input.recovery,
      readyDecision: replay.decision,
      result: work.result,
      run: work.run
    }),
    replay,
    work
  };
}
