import type {
  SimulationRunnerDiagnostic,
  SimulationRun,
  SimulationTick
} from "#shared/simulation";
import type { SimulationTickRunnerOutput } from "../../runtime/simulation_adapters.js";
import {
  type NormalizedSimulationWorkerResultEnvelope,
  simulationWorkerResultToTickRunnerOutput
} from "../contracts/simulation_worker_contract.js";

export type SimulationWorkerCoordinatorDecision =
  | SimulationWorkerReadyToCommitDecision
  | SimulationWorkerAlreadyCommittedDecision
  | SimulationWorkerConflictDecision
  | SimulationWorkerNotReadyDecision
  | SimulationWorkerFailedResultDecision;

export interface SimulationWorkerCoordinatorInput {
  committedTick?: Pick<SimulationTick, "runId" | "tickIndex" | "diagnostics">;
  result: NormalizedSimulationWorkerResultEnvelope;
  run: Pick<SimulationRun, "runId" | "currentTick">;
}

export interface SimulationWorkerReadyToCommitDecision {
  kind: "ready_to_commit";
  outputHash: string;
  runnerOutput: SimulationTickRunnerOutput;
  runId: string;
  tickIndex: number;
}

export interface SimulationWorkerAlreadyCommittedDecision {
  kind: "already_committed";
  outputHash: string;
  runId: string;
  tickIndex: number;
}

export interface SimulationWorkerConflictDecision {
  kind: "conflict";
  committedOutputHash?: string;
  outputHash: string;
  reason: "hash_mismatch" | "past_tick_without_evidence" | "run_mismatch";
  runId: string;
  tickIndex: number;
}

export interface SimulationWorkerNotReadyDecision {
  kind: "not_ready";
  currentTick: number;
  outputHash: string;
  reason: "future_tick";
  runId: string;
  tickIndex: number;
}

export interface SimulationWorkerFailedResultDecision {
  kind: "failed_result";
  outputHash: string;
  runnerOutput: SimulationTickRunnerOutput;
  runId: string;
  tickIndex: number;
}

export function decideSimulationWorkerResult(input: SimulationWorkerCoordinatorInput): SimulationWorkerCoordinatorDecision {
  const { result, run } = input;
  if (result.runId !== run.runId) {
    return conflictDecision(result, "run_mismatch");
  }
  if (result.status === "failed") {
    return {
      kind: "failed_result",
      outputHash: result.outputHash,
      runnerOutput: simulationWorkerResultToTickRunnerOutput(result),
      runId: result.runId,
      tickIndex: result.tickIndex
    };
  }
  if (result.tickIndex === run.currentTick + 1) {
    return {
      kind: "ready_to_commit",
      outputHash: result.outputHash,
      runnerOutput: simulationWorkerResultToTickRunnerOutput(result),
      runId: result.runId,
      tickIndex: result.tickIndex
    };
  }
  if (result.tickIndex > run.currentTick + 1) {
    return {
      kind: "not_ready",
      currentTick: run.currentTick,
      outputHash: result.outputHash,
      reason: "future_tick",
      runId: result.runId,
      tickIndex: result.tickIndex
    };
  }
  return decisionForPastTick(result, input.committedTick);
}

function decisionForPastTick(
  result: NormalizedSimulationWorkerResultEnvelope,
  committedTick: Pick<SimulationTick, "runId" | "tickIndex" | "diagnostics"> | undefined
): SimulationWorkerCoordinatorDecision {
  const committedOutputHash = committedTickOutputHash(result, committedTick);
  if (!committedOutputHash) {
    return conflictDecision(result, "past_tick_without_evidence");
  }
  if (committedOutputHash === result.outputHash) {
    return {
      kind: "already_committed",
      outputHash: result.outputHash,
      runId: result.runId,
      tickIndex: result.tickIndex
    };
  }
  return conflictDecision(result, "hash_mismatch", committedOutputHash);
}

function committedTickOutputHash(
  result: NormalizedSimulationWorkerResultEnvelope,
  tick: Pick<SimulationTick, "runId" | "tickIndex" | "diagnostics"> | undefined
): string | undefined {
  if (!tick || tick.runId !== result.runId || tick.tickIndex !== result.tickIndex) return undefined;
  return tick?.diagnostics?.find((diagnostic) => Boolean(diagnostic.outputHash))?.outputHash;
}

function conflictDecision(
  result: NormalizedSimulationWorkerResultEnvelope,
  reason: SimulationWorkerConflictDecision["reason"],
  committedOutputHash?: string
): SimulationWorkerConflictDecision {
  return {
    kind: "conflict",
    ...(committedOutputHash ? { committedOutputHash } : {}),
    outputHash: result.outputHash,
    reason,
    runId: result.runId,
    tickIndex: result.tickIndex
  };
}

export function simulationWorkerCommittedOutputHashDiagnostic(outputHash: string): SimulationRunnerDiagnostic {
  return {
    severity: "info",
    code: "worker.output_hash",
    message: "worker result committed",
    source: "worker",
    outputHash
  };
}
