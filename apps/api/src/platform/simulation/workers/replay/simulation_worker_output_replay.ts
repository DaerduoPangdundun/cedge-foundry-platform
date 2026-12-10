import type { SimulationRun } from "#shared/simulation";
import type {
  NormalizedSimulationWorkerResultEnvelope
} from "../contracts/simulation_worker_contract.js";
import type {
  SimulationWorkerCoordinatorDecision,
  SimulationWorkerReadyToCommitDecision
} from "../process/simulation_worker_coordinator.js";
import {
  decideSimulationWorkerResult
} from "../process/simulation_worker_coordinator.js";
import type {
  SimulationWorkerResultRecord
} from "../../stores/simulation_worker_store.js";

export interface ResolveSimulationWorkerOutputReplayInput {
  replayedResult: NormalizedSimulationWorkerResultEnvelope;
  result: SimulationWorkerResultRecord;
  run: Pick<SimulationRun, "currentTick" | "runId">;
}

type SimulationWorkerOutputReplayMismatchReason =
  | "job_mismatch"
  | "run_mismatch"
  | "tick_mismatch"
  | "output_hash_mismatch";

export type SimulationWorkerOutputReplayOutcome =
  | {
      decision: SimulationWorkerReadyToCommitDecision;
      kind: "ready";
    }
  | {
      kind: "mismatch";
      reason: SimulationWorkerOutputReplayMismatchReason;
      replayedResult: NormalizedSimulationWorkerResultEnvelope;
      result: SimulationWorkerResultRecord;
    }
  | {
      decision: Exclude<SimulationWorkerCoordinatorDecision, SimulationWorkerReadyToCommitDecision>;
      kind: "not_ready";
    }
  | {
      kind: "skipped";
      reason: "not_pending_commit";
      result: SimulationWorkerResultRecord;
    };

export function resolveSimulationWorkerOutputReplay(
  input: ResolveSimulationWorkerOutputReplayInput
): SimulationWorkerOutputReplayOutcome {
  if (input.result.status !== "pending_commit" || input.result.decisionKind !== "ready_to_commit") {
    return {
      kind: "skipped",
      reason: "not_pending_commit",
      result: input.result
    };
  }

  const mismatch = replayMismatch(input.result, input.replayedResult);
  if (mismatch) {
    return {
      kind: "mismatch",
      reason: mismatch,
      replayedResult: input.replayedResult,
      result: input.result
    };
  }

  const decision = decideSimulationWorkerResult({
    result: input.replayedResult,
    run: input.run
  });
  if (decision.kind !== "ready_to_commit") {
    return {
      decision,
      kind: "not_ready"
    };
  }
  return {
    decision,
    kind: "ready"
  };
}

function replayMismatch(
  result: SimulationWorkerResultRecord,
  replayed: NormalizedSimulationWorkerResultEnvelope
): SimulationWorkerOutputReplayMismatchReason | undefined {
  if (result.jobId !== replayed.jobId) return "job_mismatch";
  if (result.runId !== replayed.runId) return "run_mismatch";
  if (result.tickIndex !== replayed.tickIndex) return "tick_mismatch";
  if (result.outputHash !== replayed.outputHash) return "output_hash_mismatch";
  return undefined;
}
