import type {
  SimulationEventsQuery,
  SimulationEventsResponse,
  SimulationMetricsQuery,
  SimulationMetricsResponse,
  SimulationStateQuery,
  SimulationStateResponse
} from "#shared/simulation";
import {
  isSimulationEventsResponse,
  isSimulationMetricsResponse,
  isSimulationStateResponse
} from "#shared/simulation";
import { apiGet } from "../../../shared/api";
import {
  setOptionalNumber,
  setOptionalText,
  type ScopedSimulationUrl
} from "./simulationClientUrl";

export class SimulationLedgerReadClientError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SimulationLedgerReadClientError";
  }
}

export async function loadSimulationEvents(
  scopedSimulationUrl: ScopedSimulationUrl,
  runId: string,
  query: SimulationEventsQuery = {}
): Promise<SimulationEventsResponse> {
  const path = scopedSimulationUrl(simulationEventsPath(runId, query));
  return eventsResponse(await apiGet<SimulationEventsResponse>(path), path);
}

export async function loadSimulationMetrics(
  scopedSimulationUrl: ScopedSimulationUrl,
  runId: string,
  query: SimulationMetricsQuery = {}
): Promise<SimulationMetricsResponse> {
  const path = scopedSimulationUrl(simulationMetricsPath(runId, query));
  return metricsResponse(await apiGet<SimulationMetricsResponse>(path), path);
}

export async function loadSimulationState(
  scopedSimulationUrl: ScopedSimulationUrl,
  runId: string,
  query: SimulationStateQuery = {}
): Promise<SimulationStateResponse> {
  const path = scopedSimulationUrl(simulationStatePath(runId, query));
  return stateResponse(await apiGet<SimulationStateResponse>(path), path);
}

export function simulationEventsPath(runId: string, query: SimulationEventsQuery = {}): string {
  const params = new URLSearchParams();
  setOptionalNumber(params, "fromTick", query.fromTick);
  setOptionalNumber(params, "toTick", query.toTick);
  setOptionalNumber(params, "limit", query.limit);
  setOptionalText(params, "eventType", query.eventType);
  return ledgerReadPath(runId, "events", params);
}

export function simulationMetricsPath(runId: string, query: SimulationMetricsQuery = {}): string {
  const params = new URLSearchParams();
  setOptionalNumber(params, "fromTick", query.fromTick);
  setOptionalNumber(params, "toTick", query.toTick);
  setOptionalNumber(params, "limit", query.limit);
  setOptionalText(params, "metricKey", query.metricKey);
  setOptionalText(params, "scopeType", query.scopeType);
  setOptionalText(params, "scopeId", query.scopeId);
  return ledgerReadPath(runId, "metrics", params);
}

export function simulationStatePath(runId: string, query: SimulationStateQuery = {}): string {
  const params = new URLSearchParams();
  setOptionalText(params, "objectTypeId", query.objectTypeId);
  setOptionalText(params, "objectId", query.objectId);
  setOptionalNumber(params, "limit", query.limit);
  return ledgerReadPath(runId, "state", params);
}

function ledgerReadPath(runId: string, resource: "events" | "metrics" | "state", params: URLSearchParams): string {
  const suffix = params.toString();
  return `/api/simulation-runs/${encodeURIComponent(runId)}/${resource}${suffix ? `?${suffix}` : ""}`;
}

function eventsResponse(response: SimulationEventsResponse, path: string): SimulationEventsResponse {
  if (!isSimulationEventsResponse(response)) {
    throw new SimulationLedgerReadClientError(`simulation ledger client received non-events response: ${path}`);
  }
  return response;
}

function metricsResponse(response: SimulationMetricsResponse, path: string): SimulationMetricsResponse {
  if (!isSimulationMetricsResponse(response)) {
    throw new SimulationLedgerReadClientError(`simulation ledger client received non-metrics response: ${path}`);
  }
  return response;
}

function stateResponse(response: SimulationStateResponse, path: string): SimulationStateResponse {
  if (!isSimulationStateResponse(response)) {
    throw new SimulationLedgerReadClientError(`simulation ledger client received non-state response: ${path}`);
  }
  return response;
}
