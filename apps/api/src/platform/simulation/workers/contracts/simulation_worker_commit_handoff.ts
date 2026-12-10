import type { SimulationRun } from "#shared/simulation";
import type { SimulationTickRunnerOutput } from "../../runtime/simulation_adapters.js";
import {
  simulationWorkerCommittedOutputHashDiagnostic,
  type SimulationWorkerReadyToCommitDecision
} from "../process/simulation_worker_coordinator.js";
import type { SimulationWorkerResultRecord } from "../../stores/simulation_worker_store.js";
import { SimulationServiceError } from "../../contracts/simulation_errors.js";

export interface SimulationWorkerCommitHandoffInput {
  decision: SimulationWorkerReadyToCommitDecision;
  result: SimulationWorkerResultRecord;
  run: Pick<SimulationRun, "currentTick" | "runId">;
}

export interface SimulationWorkerCommitHandoff {
  expectedCurrentTick: number;
  jobId: string;
  outputHash: string;
  resultId: string;
  runId: string;
  runnerOutput: SimulationTickRunnerOutput;
  tickIndex: number;
}

export function prepareSimulationWorkerCommitHandoff(
  input: SimulationWorkerCommitHandoffInput
): SimulationWorkerCommitHandoff {
  assertPendingReadyResult(input.result);
  assertHandoffIdentity(input);
  assertNextTick(input);

  return {
    expectedCurrentTick: input.run.currentTick,
    jobId: input.result.jobId,
    outputHash: input.result.outputHash,
    resultId: input.result.resultId,
    runId: input.result.runId,
    runnerOutput: simulationWorkerRunnerOutputWithCommitEvidence(
      input.decision.runnerOutput,
      input.result.outputHash
    ),
    tickIndex: input.result.tickIndex
  };
}

export function simulationWorkerRunnerOutputWithCommitEvidence(
  runnerOutput: SimulationTickRunnerOutput,
  outputHash: string
): SimulationTickRunnerOutput {
  const diagnostics = runnerOutput.diagnostics.some((diagnostic) => {
    return typeof diagnostic === "object" && diagnostic?.outputHash === outputHash;
  })
    ? [...runnerOutput.diagnostics]
    : [
        ...runnerOutput.diagnostics,
        simulationWorkerCommittedOutputHashDiagnostic(outputHash)
      ];

  return {
    diagnostics,
    events: [...runnerOutput.events],
    metrics: [...runnerOutput.metrics],
    statePatches: [...runnerOutput.statePatches]
  };
}

function assertPendingReadyResult(result: SimulationWorkerResultRecord): void {
  if (result.status !== "pending_commit" || result.decisionKind !== "ready_to_commit") {
    throw new SimulationServiceError("simulation worker result is not pending commit", 409);
  }
}

function assertHandoffIdentity(input: SimulationWorkerCommitHandoffInput): void {
  if (
    input.result.runId !== input.run.runId ||
    input.decision.runId !== input.run.runId ||
    input.result.tickIndex !== input.decision.tickIndex
  ) {
    throw new SimulationServiceError("simulation worker commit handoff identity mismatch", 409);
  }
  if (input.result.outputHash !== input.decision.outputHash) {
    throw new SimulationServiceError("simulation worker commit handoff output hash mismatch", 409);
  }
}

function assertNextTick(input: SimulationWorkerCommitHandoffInput): void {
  if (input.result.tickIndex !== input.run.currentTick + 1) {
    throw new SimulationServiceError("simulation worker commit handoff is not next tick", 409);
  }
}
