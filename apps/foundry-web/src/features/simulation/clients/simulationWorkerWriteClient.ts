import type {
  SimulationWorkerCallbackResponse,
  SimulationWorkerClaimRequest,
  SimulationWorkerClaimResponse,
  SimulationWorkerJobEnqueueRequest,
  SimulationWorkerJobEnqueueResponse,
  SimulationWorkerLeaseHeaders,
  SimulationWorkerResultEnvelope
} from "#shared/simulation";
import {
  SIMULATION_WORKER_OWNER_HEADER,
  SIMULATION_WORKER_TOKEN_HEADER,
  isSimulationWorkerCallbackResponse,
  isSimulationWorkerClaimResponse,
  isSimulationWorkerJobEnqueueResponse,
  simulationWorkerCallbackPath as sharedSimulationWorkerCallbackPath,
  simulationWorkerClaimPath as sharedSimulationWorkerClaimPath,
  simulationWorkerJobEnqueuePath as sharedSimulationWorkerJobEnqueuePath
} from "#shared/simulation";
import { apiPost } from "../../../shared/api";
import {
  type ScopedSimulationUrl
} from "./simulationClientUrl";

export type {
  SimulationWorkerClaimRequest,
  SimulationWorkerJobEnqueueRequest,
  SimulationWorkerLeaseHeaders as SimulationWorkerCallbackHeaders
};

export class SimulationWorkerWriteClientError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SimulationWorkerWriteClientError";
  }
}

export async function enqueueSimulationWorkerJob(
  scopedSimulationUrl: ScopedSimulationUrl,
  runId: string,
  request: SimulationWorkerJobEnqueueRequest = {}
): Promise<SimulationWorkerJobEnqueueResponse> {
  const path = scopedSimulationUrl(simulationWorkerJobEnqueuePath(runId));
  return workerJobEnqueueResponse(await apiPost<SimulationWorkerJobEnqueueResponse>(
    path,
    request
  ), path);
}

export async function claimSimulationWorkerJob(
  scopedSimulationUrl: ScopedSimulationUrl,
  request: SimulationWorkerClaimRequest = {},
  headers: SimulationWorkerLeaseHeaders = {}
): Promise<SimulationWorkerClaimResponse> {
  const path = scopedSimulationUrl(simulationWorkerClaimPath());
  return workerClaimResponse(await apiPost<SimulationWorkerClaimResponse>(
    path,
    request,
    { headers: workerHeaders(headers) }
  ), path);
}

export async function submitSimulationWorkerCallback(
  scopedSimulationUrl: ScopedSimulationUrl,
  runId: string,
  jobId: string,
  tickIndex: number,
  result: SimulationWorkerResultEnvelope,
  headers: SimulationWorkerLeaseHeaders = {}
): Promise<SimulationWorkerCallbackResponse> {
  const path = scopedSimulationUrl(simulationWorkerCallbackPath(runId, jobId, tickIndex));
  return workerCallbackResponse(await apiPost<SimulationWorkerCallbackResponse>(
    path,
    result,
    { headers: workerHeaders(headers) }
  ), path);
}

export function simulationWorkerJobEnqueuePath(runId: string): string {
  return sharedSimulationWorkerJobEnqueuePath(runId);
}

export function simulationWorkerClaimPath(): string {
  return sharedSimulationWorkerClaimPath();
}

export function simulationWorkerCallbackPath(runId: string, jobId: string, tickIndex: number): string {
  return sharedSimulationWorkerCallbackPath(runId, jobId, tickIndex);
}

function workerHeaders(headers: SimulationWorkerLeaseHeaders): Record<string, string> {
  const result: Record<string, string> = {};
  setOptionalTextHeader(result, SIMULATION_WORKER_OWNER_HEADER, headers.leaseOwner);
  setOptionalTextHeader(result, SIMULATION_WORKER_TOKEN_HEADER, headers.leaseToken);
  return result;
}

function setOptionalTextHeader(headers: Record<string, string>, name: string, value: string | undefined): void {
  const text = value?.trim();
  if (text) headers[name] = text;
}

function workerJobEnqueueResponse(
  response: SimulationWorkerJobEnqueueResponse,
  path: string
): SimulationWorkerJobEnqueueResponse {
  if (!isSimulationWorkerJobEnqueueResponse(response)) {
    throw new SimulationWorkerWriteClientError(`simulation worker write client received non-enqueue response: ${path}`);
  }
  return response;
}

function workerClaimResponse(response: SimulationWorkerClaimResponse, path: string): SimulationWorkerClaimResponse {
  if (!isSimulationWorkerClaimResponse(response)) {
    throw new SimulationWorkerWriteClientError(`simulation worker write client received non-claim response: ${path}`);
  }
  return response;
}

function workerCallbackResponse(
  response: SimulationWorkerCallbackResponse,
  path: string
): SimulationWorkerCallbackResponse {
  if (!isSimulationWorkerCallbackResponse(response)) {
    throw new SimulationWorkerWriteClientError(`simulation worker write client received non-callback response: ${path}`);
  }
  return response;
}
