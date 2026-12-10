import { SimulationServiceError } from "../../contracts/simulation_errors.js";
import type { SimulationProjectScope } from "#shared/simulation";
import type {
  SimulationWorkerJobRecord,
  SimulationWorkerJobStatus
} from "../contracts/simulation_worker_job_lifecycle.js";
import type { SimulationWorkerStores } from "../../stores/simulation_worker_store.js";

export const DEFAULT_SIMULATION_WORKER_JOB_QUERY_LIMIT = 50;
export const MAX_SIMULATION_WORKER_JOB_QUERY_LIMIT = 200;

export interface SimulationWorkerJobQueryServiceOptions {
  jobs: Pick<SimulationWorkerStores["jobs"], "getJob" | "listJobs">;
}

export interface SimulationWorkerJobListRequest {
  limit?: number;
  runId: string;
  scope?: SimulationProjectScope;
  scenarioId?: string;
  status?: SimulationWorkerJobStatus | SimulationWorkerJobStatus[];
  tickIndex?: number;
}

export interface SimulationWorkerJobListResult {
  jobs: SimulationWorkerJobRecord[];
  kind: "simulation_worker_jobs";
  limit: number;
  runId: string;
}

export interface SimulationWorkerJobGetRequest {
  jobId: string;
  runId?: string;
  scope?: SimulationProjectScope;
}

export interface SimulationWorkerJobGetResult {
  job: SimulationWorkerJobRecord | null;
  kind: "simulation_worker_job";
}

export interface SimulationWorkerJobQueryService {
  getJob(request: SimulationWorkerJobGetRequest): Promise<SimulationWorkerJobGetResult>;
  listRunJobs(request: SimulationWorkerJobListRequest): Promise<SimulationWorkerJobListResult>;
}

export function createSimulationWorkerJobQueryService(
  options: SimulationWorkerJobQueryServiceOptions
): SimulationWorkerJobQueryService {
  return {
    async getJob(request) {
      const jobId = requiredText(request.jobId, "jobId");
      const expectedRunId = optionalText(request.runId);
      const job = await options.jobs.getJob(jobId, request.scope);
      return {
        job: job && (!expectedRunId || job.runId === expectedRunId) ? job : null,
        kind: "simulation_worker_job"
      };
    },

    async listRunJobs(request) {
      const runId = requiredText(request.runId, "runId");
      const limit = normalizedLimit(request.limit);
      const jobs = await options.jobs.listJobs({
        runId,
        ...(optionalText(request.scenarioId) ? { scenarioId: optionalText(request.scenarioId) } : {}),
        ...(request.status ? { status: request.status } : {}),
        ...(request.tickIndex === undefined ? {} : { tickIndex: normalizedTickIndex(request.tickIndex) })
      }, limit, request.scope);
      return {
        jobs,
        kind: "simulation_worker_jobs",
        limit,
        runId
      };
    }
  };
}

function normalizedLimit(value: number | undefined): number {
  if (value === undefined) return DEFAULT_SIMULATION_WORKER_JOB_QUERY_LIMIT;
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new SimulationServiceError("simulation worker job query limit must be a positive integer", 400);
  }
  return Math.min(value, MAX_SIMULATION_WORKER_JOB_QUERY_LIMIT);
}

function normalizedTickIndex(value: number): number {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new SimulationServiceError("simulation worker job query tickIndex must be a non-negative integer", 400);
  }
  return value;
}

function requiredText(value: string | undefined, field: string): string {
  const text = optionalText(value);
  if (!text) {
    throw new SimulationServiceError(`simulation worker job query ${field} is required`, 400);
  }
  return text;
}

function optionalText(value: string | undefined): string | undefined {
  return value?.trim() || undefined;
}
