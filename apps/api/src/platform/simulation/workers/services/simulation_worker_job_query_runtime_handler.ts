import type { SimulationProjectScope } from "#shared/simulation";
import { SimulationServiceError } from "../../contracts/simulation_errors.js";
import type { SimulationStore } from "../../stores/simulation_store.js";
import type { SimulationWorkerJobStatus } from "../contracts/simulation_worker_job_lifecycle.js";
import type {
  SimulationWorkerJobGetResult,
  SimulationWorkerJobListResult,
  SimulationWorkerJobQueryService
} from "./simulation_worker_job_query_service.js";

export interface SimulationWorkerJobQueryRuntimeHandlerOptions {
  ledger: Pick<SimulationStore, "getRun">;
  queryService: SimulationWorkerJobQueryService;
}

export interface SimulationWorkerJobListRuntimeInput {
  actor?: string;
  limit?: number;
  runId: string;
  scope?: SimulationProjectScope;
  status?: SimulationWorkerJobStatus | SimulationWorkerJobStatus[];
  tickIndex?: number;
}

export interface SimulationWorkerJobGetRuntimeInput {
  actor?: string;
  jobId: string;
  runId: string;
  scope?: SimulationProjectScope;
}

export interface SimulationWorkerJobQueryRuntimeHandler {
  getJob(input: SimulationWorkerJobGetRuntimeInput): Promise<SimulationWorkerJobGetResult>;
  listRunJobs(input: SimulationWorkerJobListRuntimeInput): Promise<SimulationWorkerJobListResult>;
}

export function createSimulationWorkerJobQueryRuntimeHandler(
  options: SimulationWorkerJobQueryRuntimeHandlerOptions
): SimulationWorkerJobQueryRuntimeHandler {
  return {
    async getJob(input) {
      const run = await visibleRun(options.ledger, input.runId, input.scope);
      return options.queryService.getJob({
        jobId: input.jobId,
        runId: run.runId,
        scope: run
      });
    },

    async listRunJobs(input) {
      const run = await visibleRun(options.ledger, input.runId, input.scope);
      return options.queryService.listRunJobs({
        limit: input.limit,
        runId: run.runId,
        scenarioId: run.scenarioId,
        scope: run,
        status: input.status,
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
    throw new SimulationServiceError("simulation worker job query run not found", 404);
  }
  return run;
}
