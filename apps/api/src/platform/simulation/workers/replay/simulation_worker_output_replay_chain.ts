import type { SimulationRun } from "#shared/simulation";
import type { SimulationWorkerResultRecord } from "../../stores/simulation_worker_store.js";
import {
  resolveSimulationWorkerOutputReplayFromSource,
  type SimulationWorkerOutputReplaySource,
  type SimulationWorkerOutputReplaySourceOutcome
} from "./simulation_worker_output_replay_source.js";

export interface ResolveSimulationWorkerOutputReplaySourceChainInput {
  result: SimulationWorkerResultRecord;
  run: Pick<SimulationRun, "currentTick" | "organizationId" | "runId" | "spaceId">;
  sources: SimulationWorkerOutputReplaySource[];
}

export interface SimulationWorkerOutputReplaySourceChainAttempt {
  errorMessage?: string;
  kind: SimulationWorkerOutputReplaySourceOutcome["kind"];
  reason?: string;
  sourceId: string;
}

type ResolvedSimulationWorkerOutputReplaySourceOutcome = Exclude<
  SimulationWorkerOutputReplaySourceOutcome,
  { kind: "not_found" } | { kind: "source_unavailable" }
>;

export type SimulationWorkerOutputReplaySourceChainOutcome =
  | (ResolvedSimulationWorkerOutputReplaySourceOutcome & {
      attempts: SimulationWorkerOutputReplaySourceChainAttempt[];
    })
  | {
      attempts: SimulationWorkerOutputReplaySourceChainAttempt[];
      kind: "not_found";
    }
  | {
      attempts: SimulationWorkerOutputReplaySourceChainAttempt[];
      kind: "source_unavailable";
    };

export async function resolveSimulationWorkerOutputReplaySourceChain(
  input: ResolveSimulationWorkerOutputReplaySourceChainInput
): Promise<SimulationWorkerOutputReplaySourceChainOutcome> {
  const attempts: SimulationWorkerOutputReplaySourceChainAttempt[] = [];
  let sawUnavailable = false;

  for (const source of input.sources) {
    const outcome = await resolveSimulationWorkerOutputReplayFromSource({
      result: input.result,
      run: input.run,
      source
    });
    attempts.push(attemptFromOutcome(outcome));

    if (outcome.kind === "not_found") {
      continue;
    }
    if (outcome.kind === "source_unavailable") {
      sawUnavailable = true;
      continue;
    }

    return {
      ...outcome,
      attempts
    };
  }

  return {
    attempts,
    kind: sawUnavailable ? "source_unavailable" : "not_found"
  };
}

function attemptFromOutcome(
  outcome: SimulationWorkerOutputReplaySourceOutcome
): SimulationWorkerOutputReplaySourceChainAttempt {
  const attempt: SimulationWorkerOutputReplaySourceChainAttempt = {
    kind: outcome.kind,
    sourceId: outcome.sourceId
  };
  if ("reason" in outcome && typeof outcome.reason === "string") {
    attempt.reason = outcome.reason;
  }
  if (outcome.kind === "invalid_replay") {
    attempt.errorMessage = outcome.errorMessage;
  }
  return attempt;
}
