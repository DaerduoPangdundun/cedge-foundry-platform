import type {
  SimulationWorkerJobListResponse,
  SimulationWorkerJobRecord,
  SimulationWorkerJobResponse,
  SimulationWorkerJobListQuery,
  SimulationWorkerOutputReplayResponse,
  SimulationWorkerQueryJobStatus,
  SimulationWorkerQueryResultStatus,
  SimulationWorkerResultListResponse,
  SimulationWorkerResultListQuery,
  SimulationWorkerResultRecord,
  SimulationWorkerResultResponse
} from "#shared/simulation";
import {
  isSimulationWorkerJobListResponse,
  isSimulationWorkerJobResponse,
  isSimulationWorkerOutputReplayResponse,
  isSimulationWorkerResultListResponse,
  isSimulationWorkerResultResponse,
  simulationWorkerJobPath as sharedSimulationWorkerJobPath,
  simulationWorkerJobResultsPath as sharedSimulationWorkerJobResultsPath,
  simulationWorkerJobsPath as sharedSimulationWorkerJobsPath,
  simulationWorkerOutputReplayPath as sharedSimulationWorkerOutputReplayPath,
  simulationWorkerResultPath as sharedSimulationWorkerResultPath,
  simulationWorkerTickResultsPath as sharedSimulationWorkerTickResultsPath
} from "#shared/simulation";
import { apiGet } from "../../../shared/api";
import {
  type ScopedSimulationUrl
} from "./simulationClientUrl";

export type {
  SimulationWorkerJobListResponse,
  SimulationWorkerJobRecord,
  SimulationWorkerJobListQuery,
  SimulationWorkerJobResponse,
  SimulationWorkerOutputReplayResponse,
  SimulationWorkerResultListResponse,
  SimulationWorkerResultListQuery,
  SimulationWorkerResultRecord,
  SimulationWorkerResultResponse
};

export type SimulationWorkerJobStatus =
  SimulationWorkerQueryJobStatus;

export type SimulationWorkerResultStatus =
  SimulationWorkerQueryResultStatus;

export class SimulationWorkerQueryClientError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SimulationWorkerQueryClientError";
  }
}

export async function loadSimulationWorkerJobs(
  scopedSimulationUrl: ScopedSimulationUrl,
  runId: string,
  query: SimulationWorkerJobListQuery = {}
): Promise<SimulationWorkerJobListResponse> {
  const path = scopedSimulationUrl(simulationWorkerJobsPath(runId, query));
  return workerJobListResponse(await apiGet<SimulationWorkerJobListResponse>(path), path);
}

export async function loadSimulationWorkerJob(
  scopedSimulationUrl: ScopedSimulationUrl,
  runId: string,
  jobId: string
): Promise<SimulationWorkerJobResponse> {
  const path = scopedSimulationUrl(simulationWorkerJobPath(runId, jobId));
  return workerJobResponse(await apiGet<SimulationWorkerJobResponse>(path), path);
}

export async function loadSimulationWorkerJobResults(
  scopedSimulationUrl: ScopedSimulationUrl,
  runId: string,
  jobId: string,
  query: SimulationWorkerResultListQuery = {}
): Promise<SimulationWorkerResultListResponse> {
  const path = scopedSimulationUrl(simulationWorkerJobResultsPath(runId, jobId, query));
  return workerResultListResponse(await apiGet<SimulationWorkerResultListResponse>(path), path);
}

export async function loadSimulationWorkerTickResults(
  scopedSimulationUrl: ScopedSimulationUrl,
  runId: string,
  tickIndex: number,
  query: SimulationWorkerResultListQuery = {}
): Promise<SimulationWorkerResultListResponse> {
  const path = scopedSimulationUrl(simulationWorkerTickResultsPath(runId, tickIndex, query));
  return workerResultListResponse(await apiGet<SimulationWorkerResultListResponse>(path), path);
}

export async function loadSimulationWorkerResult(
  scopedSimulationUrl: ScopedSimulationUrl,
  runId: string,
  resultId: string
): Promise<SimulationWorkerResultResponse> {
  const path = scopedSimulationUrl(simulationWorkerResultPath(runId, resultId));
  return workerResultResponse(await apiGet<SimulationWorkerResultResponse>(path), path);
}

export async function loadSimulationWorkerOutputReplay(
  scopedSimulationUrl: ScopedSimulationUrl,
  runId: string,
  resultId: string
): Promise<SimulationWorkerOutputReplayResponse> {
  const path = scopedSimulationUrl(simulationWorkerOutputReplayPath(runId, resultId));
  return workerOutputReplayResponse(await apiGet<SimulationWorkerOutputReplayResponse>(path), path);
}

export function simulationWorkerJobsPath(
  runId: string,
  query: SimulationWorkerJobListQuery = {}
): string {
  return sharedSimulationWorkerJobsPath(runId, query);
}

export function simulationWorkerJobPath(runId: string, jobId: string): string {
  return sharedSimulationWorkerJobPath(runId, jobId);
}

export function simulationWorkerJobResultsPath(
  runId: string,
  jobId: string,
  query: SimulationWorkerResultListQuery = {}
): string {
  return sharedSimulationWorkerJobResultsPath(runId, jobId, query);
}

export function simulationWorkerTickResultsPath(
  runId: string,
  tickIndex: number,
  query: SimulationWorkerResultListQuery = {}
): string {
  return sharedSimulationWorkerTickResultsPath(runId, tickIndex, query);
}

export function simulationWorkerResultPath(runId: string, resultId: string): string {
  return sharedSimulationWorkerResultPath(runId, resultId);
}

export function simulationWorkerOutputReplayPath(runId: string, resultId: string): string {
  return sharedSimulationWorkerOutputReplayPath(runId, resultId);
}

function workerJobListResponse(response: SimulationWorkerJobListResponse, path: string): SimulationWorkerJobListResponse {
  if (!isSimulationWorkerJobListResponse(response)) {
    throw new SimulationWorkerQueryClientError(`simulation worker query client received non-job-list response: ${path}`);
  }
  return response;
}

function workerJobResponse(response: SimulationWorkerJobResponse, path: string): SimulationWorkerJobResponse {
  if (!isSimulationWorkerJobResponse(response)) {
    throw new SimulationWorkerQueryClientError(`simulation worker query client received non-job response: ${path}`);
  }
  return response;
}

function workerResultListResponse(response: SimulationWorkerResultListResponse, path: string): SimulationWorkerResultListResponse {
  if (!isSimulationWorkerResultListResponse(response)) {
    throw new SimulationWorkerQueryClientError(`simulation worker query client received non-result-list response: ${path}`);
  }
  return response;
}

function workerResultResponse(response: SimulationWorkerResultResponse, path: string): SimulationWorkerResultResponse {
  if (!isSimulationWorkerResultResponse(response)) {
    throw new SimulationWorkerQueryClientError(`simulation worker query client received non-result response: ${path}`);
  }
  return response;
}

function workerOutputReplayResponse(response: SimulationWorkerOutputReplayResponse, path: string): SimulationWorkerOutputReplayResponse {
  if (!isSimulationWorkerOutputReplayResponse(response)) {
    throw new SimulationWorkerQueryClientError(`simulation worker query client received non-output-replay response: ${path}`);
  }
  return response;
}
