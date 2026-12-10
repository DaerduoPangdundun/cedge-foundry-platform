import type { SimulationProjectScope } from "#shared/simulation";
import { SimulationServiceError } from "../../contracts/simulation_errors.js";
import type { SimulationStore } from "../../stores/simulation_store.js";
import type {
  SimulationWorkerResultGetResult,
  SimulationWorkerResultListResult,
  SimulationWorkerResultQueryService
} from "./simulation_worker_result_query_service.js";

export interface SimulationWorkerResultQueryRuntimeHandlerOptions {
  ledger: Pick<SimulationStore, "getRun">;
  queryService: SimulationWorkerResultQueryService;
}

export interface SimulationWorkerResultGetRuntimeInput {
  actor?: string;
  jobId?: string;
  resultId: string;
  runId: string;
  scope?: SimulationProjectScope;
}

export interface SimulationWorkerResultListJobRuntimeInput {
  actor?: string;
  jobId: string;
  limit?: number;
  runId: string;
  scope?: SimulationProjectScope;
}

export interface SimulationWorkerResultListTickRuntimeInput {
  actor?: string;
  limit?: number;
  runId: string;
  scope?: SimulationProjectScope;
  tickIndex: number;
}

export interface SimulationWorkerResultQueryRuntimeHandler {
  getResult(input: SimulationWorkerResultGetRuntimeInput): Promise<SimulationWorkerResultGetResult>;
  listJobResults(input: SimulationWorkerResultListJobRuntimeInput): Promise<SimulationWorkerResultListResult>;
  listTickResults(input: SimulationWorkerResultListTickRuntimeInput): Promise<SimulationWorkerResultListResult>;
}

export function createSimulationWorkerResultQueryRuntimeHandler(
  options: SimulationWorkerResultQueryRuntimeHandlerOptions
): SimulationWorkerResultQueryRuntimeHandler {
  return {
    async getResult(input) {
      const run = await visibleRun(options.ledger, input.runId, input.scope);
      return options.queryService.getResult({
        jobId: input.jobId,
        resultId: input.resultId,
        runId: run.runId,
        scope: run
      });
    },

    async listJobResults(input) {
      const run = await visibleRun(options.ledger, input.runId, input.scope);
      return options.queryService.listJobResults({
        jobId: input.jobId,
        limit: input.limit,
        runId: run.runId,
        scope: run
      });
    },

    async listTickResults(input) {
      const run = await visibleRun(options.ledger, input.runId, input.scope);
      return options.queryService.listTickResults({
        limit: input.limit,
        runId: run.runId,
        scope: run,
        tickIndex: input.tickIndex
      });
    }
  };
}

async function visibleRun(
  ledger: Pick<SimulationStore, "getRun">,
  runId: string,
  scope?: SimulationProjectScope
) {
  const run = await ledger.getRun(runId, scope);
  if (!run) {
    throw new SimulationServiceError("simulation worker result query run not found", 404);
  }
  return run;
}
