import type { SimulationProjectScope } from "#shared/simulation";
import { SimulationServiceError } from "../../contracts/simulation_errors.js";
import type { SimulationStore } from "../../stores/simulation_store.js";
import {
  resolveSimulationWorkerOutputReplaySourceChain,
  type SimulationWorkerOutputReplaySourceChainOutcome
} from "../replay/simulation_worker_output_replay_chain.js";
import type {
  SimulationWorkerOutputReplaySource
} from "../replay/simulation_worker_output_replay_source.js";
import type {
  SimulationWorkerResultRecord,
  SimulationWorkerResultStore
} from "../../stores/simulation_worker_store.js";

export interface SimulationWorkerOutputReplayQueryRuntimeHandlerOptions {
  ledger: Pick<SimulationStore, "getRun">;
  results: Pick<SimulationWorkerResultStore, "getResult">;
  sources: SimulationWorkerOutputReplaySource[];
}

export interface SimulationWorkerOutputReplayQueryRuntimeInput {
  actor?: string;
  resultId: string;
  runId: string;
  scope?: SimulationProjectScope;
}

export interface SimulationWorkerOutputReplayQueryRuntimeResult {
  kind: "simulation_worker_output_replay";
  outcome: SimulationWorkerOutputReplaySourceChainOutcome;
  resultId: string;
  runId: string;
}

export interface SimulationWorkerOutputReplayQueryRuntimeHandler {
  resolveResultReplay(
    input: SimulationWorkerOutputReplayQueryRuntimeInput
  ): Promise<SimulationWorkerOutputReplayQueryRuntimeResult>;
}

export function createSimulationWorkerOutputReplayQueryRuntimeHandler(
  options: SimulationWorkerOutputReplayQueryRuntimeHandlerOptions
): SimulationWorkerOutputReplayQueryRuntimeHandler {
  return {
    async resolveResultReplay(input) {
      const runId = requiredText(input.runId, "runId");
      const resultId = requiredText(input.resultId, "resultId");
      const run = await options.ledger.getRun(runId, input.scope);
      if (!run) {
        throw new SimulationServiceError("simulation worker output replay query run not found", 404);
      }

      const result = await visibleResult(options.results, resultId, run.runId, run);
      const outcome = await resolveSimulationWorkerOutputReplaySourceChain({
        result,
        run,
        sources: options.sources
      });
      return {
        kind: "simulation_worker_output_replay",
        outcome,
        resultId: result.resultId,
        runId: run.runId
      };
    }
  };
}

async function visibleResult(
  results: Pick<SimulationWorkerResultStore, "getResult">,
  resultId: string,
  runId: string,
  scope?: SimulationProjectScope
): Promise<SimulationWorkerResultRecord> {
  const result = await results.getResult(resultId, scope);
  if (!result || result.runId !== runId) {
    throw new SimulationServiceError("simulation worker output replay query result not found", 404);
  }
  return result;
}

function requiredText(value: string | undefined, field: string): string {
  const text = value?.trim();
  if (!text) {
    throw new SimulationServiceError(`simulation worker output replay query ${field} is required`, 400);
  }
  return text;
}
