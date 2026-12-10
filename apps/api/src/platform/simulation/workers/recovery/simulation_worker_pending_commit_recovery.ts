import type {
  SimulationLimits,
  SimulationRun,
  SimulationTick
} from "#shared/simulation";
import type {
  SimulationWorkerReadyToCommitDecision
} from "../process/simulation_worker_coordinator.js";
import {
  prepareSimulationWorkerCommitHandoff
} from "../contracts/simulation_worker_commit_handoff.js";
import type {
  SimulationWorkerResultRecord
} from "../../stores/simulation_worker_store.js";
import {
  commitSimulationWorkerServiceTick,
  type CommitSimulationWorkerServiceTickResult,
  type SimulationWorkerServiceCommitLedgerStore,
  type SimulationWorkerServiceCommitResultStore
} from "../services/simulation_worker_service_commit.js";

export interface RecoverSimulationWorkerPendingCommitInput {
  committedAt: string;
  committedTick?: Pick<SimulationTick, "diagnostics" | "runId" | "tickIndex">;
  completedAt: string;
  limits: SimulationLimits;
  readyDecision?: SimulationWorkerReadyToCommitDecision;
  result: SimulationWorkerResultRecord;
  run: SimulationRun;
  simTime: string;
  startedAt: string;
  stores: {
    ledger: SimulationWorkerServiceCommitLedgerStore;
    results: SimulationWorkerServiceCommitResultStore;
  };
  tickId: string;
}

export type SimulationWorkerPendingCommitRecoveryOutcome =
  | {
      kind: "committed";
      result: SimulationWorkerResultRecord;
      serviceCommit: CommitSimulationWorkerServiceTickResult;
    }
  | {
      kind: "marked_committed";
      result: SimulationWorkerResultRecord;
    }
  | {
      kind: "needs_output_replay";
      reason: "missing_ready_decision";
      result: SimulationWorkerResultRecord;
    }
  | {
      currentTick: number;
      kind: "waiting_for_prior_tick";
      result: SimulationWorkerResultRecord;
    }
  | {
      kind: "skipped";
      reason: "not_pending_commit";
      result: SimulationWorkerResultRecord;
    }
  | {
      committedOutputHash?: string;
      kind: "conflict";
      reason: "hash_mismatch" | "past_tick_without_evidence" | "run_mismatch";
      result: SimulationWorkerResultRecord;
    };

export async function recoverSimulationWorkerPendingCommit(
  input: RecoverSimulationWorkerPendingCommitInput
): Promise<SimulationWorkerPendingCommitRecoveryOutcome> {
  const { result, run } = input;
  if (result.status !== "pending_commit" || result.decisionKind !== "ready_to_commit") {
    return {
      kind: "skipped",
      reason: "not_pending_commit",
      result
    };
  }
  if (result.runId !== run.runId) {
    return {
      kind: "conflict",
      reason: "run_mismatch",
      result
    };
  }
  if (result.tickIndex <= run.currentTick) {
    return recoverPastTick(input);
  }
  if (result.tickIndex > run.currentTick + 1) {
    return {
      currentTick: run.currentTick,
      kind: "waiting_for_prior_tick",
      result
    };
  }
  if (!input.readyDecision) {
    return {
      kind: "needs_output_replay",
      reason: "missing_ready_decision",
      result
    };
  }

  const serviceCommit = await commitSimulationWorkerServiceTick({
    committedAt: input.committedAt,
    completedAt: input.completedAt,
    handoff: prepareSimulationWorkerCommitHandoff({
      decision: input.readyDecision,
      result,
      run
    }),
    ledgerStore: input.stores.ledger,
    limits: input.limits,
    resultStore: input.stores.results,
    run,
    simTime: input.simTime,
    startedAt: input.startedAt,
    tickId: input.tickId
  });
  return {
    kind: "committed",
    result: serviceCommit.committedResult,
    serviceCommit
  };
}

async function recoverPastTick(
  input: RecoverSimulationWorkerPendingCommitInput
): Promise<SimulationWorkerPendingCommitRecoveryOutcome> {
  const committedOutputHash = committedTickOutputHash(input.result, input.committedTick);
  if (!committedOutputHash) {
    return {
      kind: "conflict",
      reason: "past_tick_without_evidence",
      result: input.result
    };
  }
  if (committedOutputHash !== input.result.outputHash) {
    return {
      committedOutputHash,
      kind: "conflict",
      reason: "hash_mismatch",
      result: input.result
    };
  }
  return {
    kind: "marked_committed",
    result: await input.stores.results.markResultCommitted(
      input.result.resultId,
      input.committedAt,
      input.run
    )
  };
}

function committedTickOutputHash(
  result: SimulationWorkerResultRecord,
  tick: Pick<SimulationTick, "diagnostics" | "runId" | "tickIndex"> | undefined
): string | undefined {
  if (!tick || tick.runId !== result.runId || tick.tickIndex !== result.tickIndex) return undefined;
  return tick.diagnostics?.find((diagnostic) => Boolean(diagnostic.outputHash))?.outputHash;
}
