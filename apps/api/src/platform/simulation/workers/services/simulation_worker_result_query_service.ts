import { SimulationServiceError } from "../../contracts/simulation_errors.js";
import type { SimulationProjectScope } from "#shared/simulation";
import type {
  SimulationWorkerResultRecord,
  SimulationWorkerStores
} from "../../stores/simulation_worker_store.js";

export const DEFAULT_SIMULATION_WORKER_RESULT_QUERY_LIMIT = 50;
export const MAX_SIMULATION_WORKER_RESULT_QUERY_LIMIT = 200;

export interface SimulationWorkerResultQueryServiceOptions {
  results: Pick<
    SimulationWorkerStores["results"],
    "getResult" | "listResultsForJob" | "listResultsForTick"
  >;
}

export interface SimulationWorkerResultGetRequest {
  jobId?: string;
  resultId: string;
  runId?: string;
  scope?: SimulationProjectScope;
}

export interface SimulationWorkerResultGetResult {
  kind: "simulation_worker_result";
  result: SimulationWorkerResultRecord | null;
}

export interface SimulationWorkerResultListForJobRequest {
  jobId: string;
  limit?: number;
  runId?: string;
  scope?: SimulationProjectScope;
}

export interface SimulationWorkerResultListForTickRequest {
  limit?: number;
  runId: string;
  scope?: SimulationProjectScope;
  tickIndex: number;
}

export interface SimulationWorkerResultListResult {
  jobId?: string;
  kind: "simulation_worker_results";
  limit: number;
  results: SimulationWorkerResultRecord[];
  runId?: string;
  tickIndex?: number;
}

export interface SimulationWorkerResultQueryService {
  getResult(request: SimulationWorkerResultGetRequest): Promise<SimulationWorkerResultGetResult>;
  listJobResults(request: SimulationWorkerResultListForJobRequest): Promise<SimulationWorkerResultListResult>;
  listTickResults(request: SimulationWorkerResultListForTickRequest): Promise<SimulationWorkerResultListResult>;
}

export function createSimulationWorkerResultQueryService(
  options: SimulationWorkerResultQueryServiceOptions
): SimulationWorkerResultQueryService {
  return {
    async getResult(request) {
      const resultId = requiredText(request.resultId, "resultId");
      const expectedJobId = optionalText(request.jobId);
      const expectedRunId = optionalText(request.runId);
      const result = await options.results.getResult(resultId, request.scope);
      return {
        kind: "simulation_worker_result",
        result: resultMatches(result, {
          jobId: expectedJobId,
          runId: expectedRunId
        }) ? result : null
      };
    },

    async listJobResults(request) {
      const jobId = requiredText(request.jobId, "jobId");
      const runId = optionalText(request.runId);
      const limit = normalizedLimit(request.limit);
      const results = (await options.results.listResultsForJob(jobId, limit, request.scope))
        .filter((result) => !runId || result.runId === runId);
      return {
        jobId,
        kind: "simulation_worker_results",
        limit,
        results,
        ...(runId ? { runId } : {})
      };
    },

    async listTickResults(request) {
      const runId = requiredText(request.runId, "runId");
      const tickIndex = normalizedTickIndex(request.tickIndex);
      const limit = normalizedLimit(request.limit);
      const results = await options.results.listResultsForTick(runId, tickIndex, limit, request.scope);
      return {
        kind: "simulation_worker_results",
        limit,
        results,
        runId,
        tickIndex
      };
    }
  };
}

function resultMatches(
  result: SimulationWorkerResultRecord | null,
  expected: { jobId?: string; runId?: string }
): result is SimulationWorkerResultRecord {
  return !!result
    && (!expected.jobId || result.jobId === expected.jobId)
    && (!expected.runId || result.runId === expected.runId);
}

function normalizedLimit(value: number | undefined): number {
  if (value === undefined) return DEFAULT_SIMULATION_WORKER_RESULT_QUERY_LIMIT;
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new SimulationServiceError("simulation worker result query limit must be a positive integer", 400);
  }
  return Math.min(value, MAX_SIMULATION_WORKER_RESULT_QUERY_LIMIT);
}

function normalizedTickIndex(value: number): number {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new SimulationServiceError("simulation worker result query tickIndex must be a non-negative integer", 400);
  }
  return value;
}

function requiredText(value: string | undefined, field: string): string {
  const text = optionalText(value);
  if (!text) {
    throw new SimulationServiceError(`simulation worker result query ${field} is required`, 400);
  }
  return text;
}

function optionalText(value: string | undefined): string | undefined {
  return value?.trim() || undefined;
}
