import type {
  SimulationEventsResponse,
  SimulationCapabilitiesResponse,
  SimulationMetricsResponse,
  SimulationProposalEvidenceResponse,
  SimulationRunResponse,
  SimulationStateResponse,
  SimulationTickAdvanceRequest,
  SimulationTickPreviewResponse,
  SimulationTickResponse,
  SimulationTownAdvanceResponse,
  SimulationTownBackgroundAdvanceRequest,
  SimulationTownBackgroundAdvanceResponse,
  SimulationTownBootstrapResponse,
  SimulationTownBootstrapRequest,
  SimulationTownDraftPreviewRequest,
  SimulationTownDraftPreviewResponse,
  SimulationTownResidentDetailResponse,
  SimulationTownResidentsResponse,
  SimulationTownSnapshotResponse,
  SimulationTownStatusResponse,
  SimulationTownWorldResponse,
  SimulationWorkerJobListResponse,
  SimulationWorkerResultListResponse
} from "#shared/simulation";
import {
  isSimulationCapabilitiesResponse,
  isSimulationCommittedTickResponse,
  isSimulationEventsResponse,
  isSimulationMetricsResponse,
  isSimulationRunResponse,
  isSimulationStateResponse,
  isSimulationTickPreviewResponse,
  isSimulationTownAdvanceResponse,
  isSimulationTownBackgroundAdvanceResponse,
  isSimulationTownBootstrapResponse,
  isSimulationTownDraftPreviewResponse,
  isSimulationTownResidentDetailResponse,
  isSimulationTownResidentsResponse,
  isSimulationTownSnapshotResponse,
  isSimulationTownStatusResponse,
  isSimulationTownWorldResponse,
  isSimulationWorkerJobListResponse,
  isSimulationWorkerResultListResponse,
  simulationRunPath,
  simulationRunTickPreviewPath,
  simulationRunTicksPath,
  simulationTownAdvancePath,
  simulationTownBackgroundAdvancePath,
  simulationTownBootstrapPath,
  simulationTownDraftPreviewPath,
  simulationTownResidentDetailPath,
  simulationTownResidentsPath,
  simulationTownSnapshotPath,
  simulationTownStatusPath,
  simulationTownWorldPath,
  simulationWorkerJobsPath,
  simulationWorkerTickResultsPath
} from "#shared/simulation";

import type { SimulationSandboxConfig } from "./simulationSandboxConfig";
import { simulationScopeQuery } from "./simulationSandboxConfig";

export interface SimulationLedgerSnapshot {
  readonly run: SimulationRunResponse;
  readonly state: SimulationStateResponse;
  readonly metrics: SimulationMetricsResponse;
  readonly events: SimulationEventsResponse;
  readonly proposalEvidence?: SimulationProposalEvidenceResponse;
  readonly townResidents?: SimulationTownResidentsResponse;
  readonly townSnapshot?: SimulationTownSnapshotResponse;
  readonly townStatus?: SimulationTownStatusResponse;
  readonly townWorld?: SimulationTownWorldResponse;
  readonly loadedAt: string;
}

export interface SimulationWorkerEvidenceSnapshot {
  readonly jobs: SimulationWorkerJobListResponse;
  readonly loadedAt: string;
  readonly tickResults?: SimulationWorkerResultListResponse;
}

export interface SimulationCapabilitiesSnapshot {
  readonly capabilities: SimulationCapabilitiesResponse;
  readonly loadedAt: string;
}

export interface TownDraftPreviewSnapshot {
  readonly preview: SimulationTownDraftPreviewResponse;
  readonly loadedAt: string;
}

export interface TownWorldSnapshot {
  readonly loadedAt: string;
  readonly world: SimulationTownWorldResponse;
}

export interface TownResidentDetailSnapshot {
  readonly detail: SimulationTownResidentDetailResponse;
  readonly loadedAt: string;
}

export interface SimulationWorkerEvidenceQuery {
  readonly jobsLimit?: number;
  readonly tickIndex?: number;
  readonly tickResultsLimit?: number;
}

export class SimulationApiError extends Error {
  readonly status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = "SimulationApiError";
    this.status = status;
  }
}

export async function fetchSimulationWorkerEvidenceSnapshot(
  config: SimulationSandboxConfig,
  signal?: AbortSignal,
  query: SimulationWorkerEvidenceQuery = {}
): Promise<SimulationWorkerEvidenceSnapshot> {
  if (!config.runId) {
    throw new SimulationApiError("missing simulation runId");
  }

  const jobsPath = simulationApiPath(config, simulationWorkerJobsPath(config.runId, {
    limit: query.jobsLimit ?? 20
  }));
  const tickResultsPath = query.tickIndex === undefined ? undefined : simulationApiPath(
    config,
    simulationWorkerTickResultsPath(config.runId, query.tickIndex, {
      limit: query.tickResultsLimit ?? 20
    })
  );

  const [jobs, tickResults] = await Promise.all([
    fetchJson<SimulationWorkerJobListResponse>(jobsPath, signal),
    tickResultsPath ? fetchJson<SimulationWorkerResultListResponse>(tickResultsPath, signal) : undefined
  ]);

  return {
    jobs: workerJobListResponse(jobs, jobsPath),
    loadedAt: new Date().toISOString(),
    ...(tickResultsPath && tickResults ? { tickResults: workerResultListResponse(tickResults, tickResultsPath) } : {})
  };
}

export async function fetchSimulationLedgerSnapshot(
  config: SimulationSandboxConfig,
  signal?: AbortSignal
): Promise<SimulationLedgerSnapshot> {
  if (!config.runId) {
    throw new SimulationApiError("missing simulation runId");
  }

  const runPath = simulationApiPath(config, simulationRunPath(config.runId));
  const statePath = simulationApiPath(config, `/simulation-runs/${encodeURIComponent(config.runId)}/state`, { limit: "100" });
  const metricsPath = simulationApiPath(config, `/simulation-runs/${encodeURIComponent(config.runId)}/metrics`, { limit: "100" });
  const eventsPath = simulationApiPath(config, `/simulation-runs/${encodeURIComponent(config.runId)}/events`, { limit: "20" });
  const proposalEvidencePath = simulationApiPath(config, `/simulation-runs/${encodeURIComponent(config.runId)}/proposal-evidence`, {
    eventType: "town.policy.recommendation",
    limit: "20"
  });

  const [run, state, metrics, events, proposalEvidence] = await Promise.all([
    fetchJson<SimulationRunResponse>(runPath, signal),
    fetchJson<SimulationStateResponse>(statePath, signal),
    fetchJson<SimulationMetricsResponse>(metricsPath, signal),
    fetchJson<SimulationEventsResponse>(eventsPath, signal),
    fetchJson<SimulationProposalEvidenceResponse>(proposalEvidencePath, signal)
  ]);

  return {
    run: runResponse(run, runPath),
    state: stateResponse(state, statePath),
    metrics: metricsResponse(metrics, metricsPath),
    events: eventsResponse(events, eventsPath),
    proposalEvidence,
    loadedAt: new Date().toISOString()
  };
}

export async function fetchTownStatusLedgerSnapshot(
  config: SimulationSandboxConfig,
  signal?: AbortSignal
): Promise<SimulationLedgerSnapshot> {
  if (!config.runId) {
    throw new SimulationApiError("missing simulation runId");
  }

  const path = simulationApiPath(config, simulationTownStatusPath(config.runId), {
    eventLimit: "50",
    metricLimit: "200",
    recommendationLimit: "20",
    stateLimit: "200"
  });
  const snapshotPath = simulationApiPath(config, simulationTownSnapshotPath(config.runId), {
    eventLimit: "50",
    metricLimit: "200",
    recommendationLimit: "20",
    residentLimit: "200",
    stateLimit: "200"
  });
  const worldPath = simulationApiPath(config, simulationTownWorldPath(config.runId), {
    eventLimit: "50",
    metricLimit: "200",
    recommendationLimit: "20",
    residentLimit: "200",
    stateLimit: "200"
  });
  const townSnapshot = await fetchJson<SimulationTownSnapshotResponse>(snapshotPath, signal)
    .then((response) => townSnapshotResponse(response, snapshotPath))
    .catch((error) => {
      if (!(error instanceof SimulationApiError) || error.status !== 404) throw error;
      return undefined;
    });
  const townWorld = townSnapshot?.townWorld ?? await fetchJson<SimulationTownWorldResponse>(worldPath, signal)
    .then((response) => townWorldResponse(response, worldPath))
    .catch((error) => {
      if (!(error instanceof SimulationApiError) || error.status !== 404) throw error;
      return undefined;
    });
  const checkedTownStatus = townSnapshot?.townStatus ?? townStatusResponse(
    await fetchJson<SimulationTownStatusResponse>(path, signal),
    path
  );
  const townResidents = townSnapshot?.townResidents ?? await fetchTownResidents(config, signal);
  return {
    run: checkedTownStatus.run,
    state: checkedTownStatus.state,
    metrics: checkedTownStatus.metrics,
    events: checkedTownStatus.events,
    proposalEvidence: checkedTownStatus.proposalEvidence,
    townResidents,
    ...(townSnapshot ? { townSnapshot } : {}),
    townStatus: checkedTownStatus,
    ...(townWorld ? { townWorld } : {}),
    loadedAt: new Date().toISOString()
  };
}

export async function fetchTownResidents(
  config: SimulationSandboxConfig,
  signal?: AbortSignal
): Promise<SimulationTownResidentsResponse> {
  if (!config.runId) {
    throw new SimulationApiError("missing simulation runId");
  }

  const path = simulationApiPath(config, simulationTownResidentsPath(config.runId), {
    limit: "200"
  });
  return townResidentsResponse(await fetchJson<SimulationTownResidentsResponse>(path, signal), path);
}

export async function fetchTownResidentDetailSnapshot(
  config: SimulationSandboxConfig,
  residentId: string,
  signal?: AbortSignal
): Promise<TownResidentDetailSnapshot> {
  if (!config.runId) {
    throw new SimulationApiError("missing simulation runId");
  }

  const path = simulationApiPath(config, simulationTownResidentDetailPath(config.runId, residentId), {
    eventLimit: "20",
    metricLimit: "200",
    recommendationLimit: "20",
    residentLimit: "200",
    stateLimit: "200"
  });
  return {
    detail: townResidentDetailResponse(await fetchJson<SimulationTownResidentDetailResponse>(path, signal), path),
    loadedAt: new Date().toISOString()
  };
}

export async function fetchTownWorldSnapshot(
  config: SimulationSandboxConfig,
  signal?: AbortSignal
): Promise<TownWorldSnapshot> {
  if (!config.runId) {
    throw new SimulationApiError("missing simulation runId");
  }

  const path = simulationApiPath(config, simulationTownWorldPath(config.runId), {
    eventLimit: "50",
    metricLimit: "200",
    recommendationLimit: "20",
    residentLimit: "200",
    stateLimit: "200"
  });
  return {
    loadedAt: new Date().toISOString(),
    world: townWorldResponse(await fetchJson<SimulationTownWorldResponse>(path, signal), path)
  };
}

export async function advanceTownSimulationRun(
  config: SimulationSandboxConfig,
  signal?: AbortSignal,
  request: SimulationTickAdvanceRequest = {}
): Promise<SimulationTownAdvanceResponse> {
  if (!config.runId) {
    throw new SimulationApiError("missing simulation runId");
  }

  const path = simulationApiPath(config, simulationTownAdvancePath(config.runId));
  return townAdvanceResponse(await fetchJson<SimulationTownAdvanceResponse>(path, signal, {
    method: "POST",
    body: JSON.stringify(request)
  }), path);
}

export async function requestTownBackgroundAdvance(
  config: SimulationSandboxConfig,
  signal?: AbortSignal,
  request: SimulationTownBackgroundAdvanceRequest = {}
): Promise<SimulationTownBackgroundAdvanceResponse> {
  if (!config.runId) {
    throw new SimulationApiError("missing simulation runId");
  }

  const path = simulationApiPath(config, simulationTownBackgroundAdvancePath(config.runId));
  return townBackgroundAdvanceResponse(await fetchJson<SimulationTownBackgroundAdvanceResponse>(path, signal, {
    method: "POST",
    body: JSON.stringify(request)
  }), path);
}

export async function fetchSimulationCapabilitiesSnapshot(
  config: Pick<SimulationSandboxConfig, "apiBasePath" | "projectId" | "resourceId" | "resourceType">,
  signal?: AbortSignal
): Promise<SimulationCapabilitiesSnapshot> {
  const path = simulationApiPath(config, "/simulations/capabilities");
  return {
    capabilities: capabilitiesResponse(await fetchJson<SimulationCapabilitiesResponse>(path, signal), path),
    loadedAt: new Date().toISOString()
  };
}

export async function fetchTownDraftPreviewSnapshot(
  config: SimulationSandboxConfig,
  signal?: AbortSignal
): Promise<TownDraftPreviewSnapshot> {
  const path = simulationApiPath(config, simulationTownDraftPreviewPath());
  const body = townDraftPreviewRequestBody(config);
  return {
    preview: townDraftPreviewResponse(await fetchJson<SimulationTownDraftPreviewResponse>(path, signal, {
      method: "POST",
      body: JSON.stringify(body)
    }), path),
    loadedAt: new Date().toISOString()
  };
}

export async function bootstrapTownSimulationRun(
  config: SimulationSandboxConfig,
  signal?: AbortSignal
): Promise<SimulationTownBootstrapResponse> {
  const path = simulationApiPath(config, simulationTownBootstrapPath());
  const body = townBootstrapRequestBody(config);
  return townBootstrapResponse(await fetchJson<SimulationTownBootstrapResponse>(path, signal, {
    method: "POST",
    body: JSON.stringify(body)
  }), path);
}

export async function advanceSimulationRunTick(
  config: SimulationSandboxConfig,
  signal?: AbortSignal,
  request: SimulationTickAdvanceRequest = {}
): Promise<SimulationTickResponse> {
  if (!config.runId) {
    throw new SimulationApiError("missing simulation runId");
  }

  const path = simulationApiPath(config, simulationRunTicksPath(config.runId));
  return committedTickResponse(await fetchJson<SimulationTickResponse>(path, signal, {
    method: "POST",
    body: JSON.stringify(request)
  }), path);
}

export async function previewSimulationRunTick(
  config: SimulationSandboxConfig,
  signal?: AbortSignal,
  request: SimulationTickAdvanceRequest = {}
): Promise<SimulationTickPreviewResponse> {
  if (!config.runId) {
    throw new SimulationApiError("missing simulation runId");
  }

  const path = simulationApiPath(config, simulationRunTickPreviewPath(config.runId));
  return previewTickResponse(await fetchJson<SimulationTickPreviewResponse>(path, signal, {
    method: "POST",
    body: JSON.stringify(request)
  }), path);
}

export function simulationApiPath(
  config: Pick<SimulationSandboxConfig, "apiBasePath" | "projectId" | "resourceId" | "resourceType">,
  path: string,
  query: Record<string, string> = {}
): string {
  const normalized = simulationApiRelativePath(path);
  const params = new URLSearchParams(simulationScopeQuery(config));
  for (const [key, value] of new URLSearchParams(normalized.query).entries()) {
    params.set(key, value);
  }
  for (const [key, value] of Object.entries(query)) {
    params.set(key, value);
  }
  const queryText = params.toString();
  return `${config.apiBasePath}${normalized.path}${queryText ? `?${queryText}` : ""}`;
}

function simulationApiRelativePath(path: string): { path: string; query: string } {
  const [rawPath, query = ""] = path.split("?", 2);
  return {
    path: rawPath.startsWith("/api/") ? rawPath.slice("/api".length) : rawPath,
    query
  };
}

function townDraftPreviewRequestBody(config: SimulationSandboxConfig): SimulationTownDraftPreviewRequest {
  return {
    ...(config.ontologyVersion ? { ontologyVersion: config.ontologyVersion } : {}),
    ...(config.savedObjectSetId ? { savedObjectSetId: config.savedObjectSetId } : {})
  };
}

function townBootstrapRequestBody(config: SimulationSandboxConfig): SimulationTownBootstrapRequest {
  return {
    ...(config.ontologyVersion ? { ontologyVersion: config.ontologyVersion } : {}),
    ...(config.requireReady === undefined ? {} : { requireReady: config.requireReady }),
    ...(config.savedObjectSetId ? { savedObjectSetId: config.savedObjectSetId } : {}),
    ...(config.snapshotId ? { snapshotId: config.snapshotId } : {})
  };
}

async function fetchJson<T>(path: string, signal?: AbortSignal, init: RequestInit = {}): Promise<T> {
  const response = await fetch(path, {
    ...init,
    credentials: init.credentials ?? "same-origin",
    headers: simulationApiHeaders({
      Accept: "application/json",
      ...(init.body === undefined ? {} : { "Content-Type": "application/json" }),
      ...headersRecord(init.headers)
    }),
    signal
  });

  if (!response.ok) {
    throw new SimulationApiError(await apiFailureMessage(response, path), response.status);
  }

  return await response.json() as T;
}

async function apiFailureMessage(response: Response, path: string): Promise<string> {
  const fallback = `simulation API request failed: ${path}`;
  try {
    const body = await response.json() as unknown;
    const detail = apiFailureDetail(body);
    return detail ? `${fallback} (${response.status}: ${detail})` : `${fallback} (${response.status})`;
  } catch {
    return `${fallback} (${response.status})`;
  }
}

function apiFailureDetail(body: unknown): string | undefined {
  if (typeof body !== "object" || body === null) return undefined;
  const record = body as Record<string, unknown>;
  const error = typeof record.error === "string" ? record.error : undefined;
  const warning = typeof record.warning === "string" ? record.warning : undefined;
  if (error && warning) return `${error}; ${warning}`;
  return error ?? warning;
}

function simulationApiHeaders(headers?: HeadersInit): Record<string, string> {
  const result = headersRecord(headers);
  if (!hasHeader(result, "X-Requested-With")) {
    result["X-Requested-With"] = "XMLHttpRequest";
  }
  const csrfToken = platformCsrfToken();
  if (csrfToken && !hasHeader(result, "X-Platform-CSRF-Token")) {
    result["X-Platform-CSRF-Token"] = csrfToken;
  }
  return result;
}

function headersRecord(headers?: HeadersInit): Record<string, string> {
  if (!headers) return {};
  const result: Record<string, string> = {};
  new Headers(headers).forEach((value, key) => {
    result[key] = value;
  });
  return result;
}

function hasHeader(headers: Record<string, string>, name: string): boolean {
  const normalized = name.toLowerCase();
  return Object.keys(headers).some((key) => key.toLowerCase() === normalized);
}

function platformCsrfToken(): string | undefined {
  if (typeof document === "undefined") return undefined;
  for (const cookie of document.cookie.split(";")) {
    const [rawName, ...rawValue] = cookie.split("=");
    if (rawName.trim() !== "platform_csrf") continue;
    try {
      return decodeURIComponent(rawValue.join("=").trim());
    } catch {
      return rawValue.join("=").trim();
    }
  }
  return undefined;
}

function committedTickResponse(response: SimulationTickResponse, path: string): SimulationTickResponse {
  if (!isSimulationCommittedTickResponse(response)) {
    throw new SimulationApiError(`simulation API returned non-committed tick response: ${path}`);
  }
  return response;
}

function capabilitiesResponse(response: SimulationCapabilitiesResponse, path: string): SimulationCapabilitiesResponse {
  if (!isSimulationCapabilitiesResponse(response)) {
    throw new SimulationApiError(`simulation API returned non-capabilities response: ${path}`);
  }
  return response;
}

function townDraftPreviewResponse(
  response: SimulationTownDraftPreviewResponse,
  path: string
): SimulationTownDraftPreviewResponse {
  if (!isSimulationTownDraftPreviewResponse(response)) {
    throw new SimulationApiError(`simulation API returned non-town-draft-preview response: ${path}`);
  }
  return response;
}

function previewTickResponse(response: SimulationTickPreviewResponse, path: string): SimulationTickPreviewResponse {
  if (!isSimulationTickPreviewResponse(response)) {
    throw new SimulationApiError(`simulation API returned non-preview tick response: ${path}`);
  }
  return response;
}

function eventsResponse(response: SimulationEventsResponse, path: string): SimulationEventsResponse {
  if (!isSimulationEventsResponse(response)) {
    throw new SimulationApiError(`simulation API returned non-events ledger response: ${path}`);
  }
  return response;
}

function metricsResponse(response: SimulationMetricsResponse, path: string): SimulationMetricsResponse {
  if (!isSimulationMetricsResponse(response)) {
    throw new SimulationApiError(`simulation API returned non-metrics ledger response: ${path}`);
  }
  return response;
}

function stateResponse(response: SimulationStateResponse, path: string): SimulationStateResponse {
  if (!isSimulationStateResponse(response)) {
    throw new SimulationApiError(`simulation API returned non-state ledger response: ${path}`);
  }
  return response;
}

function runResponse(response: SimulationRunResponse, path: string): SimulationRunResponse {
  if (!isSimulationRunResponse(response)) {
    throw new SimulationApiError(`simulation API returned non-run response: ${path}`);
  }
  return response;
}

function townBootstrapResponse(response: SimulationTownBootstrapResponse, path: string): SimulationTownBootstrapResponse {
  if (!isSimulationTownBootstrapResponse(response)) {
    throw new SimulationApiError(`simulation API returned non-town-bootstrap response: ${path}`);
  }
  return response;
}

function townStatusResponse(response: SimulationTownStatusResponse, path: string): SimulationTownStatusResponse {
  if (!isSimulationTownStatusResponse(response)) {
    throw new SimulationApiError(`simulation API returned non-town-status response: ${path}`);
  }
  return response;
}

function townResidentsResponse(response: SimulationTownResidentsResponse, path: string): SimulationTownResidentsResponse {
  if (!isSimulationTownResidentsResponse(response)) {
    throw new SimulationApiError(`simulation API returned non-town-residents response: ${path}`);
  }
  return response;
}

function townResidentDetailResponse(
  response: SimulationTownResidentDetailResponse,
  path: string
): SimulationTownResidentDetailResponse {
  if (!isSimulationTownResidentDetailResponse(response)) {
    throw new SimulationApiError(`simulation API returned non-town-resident-detail response: ${path}`);
  }
  return response;
}

function townSnapshotResponse(response: SimulationTownSnapshotResponse, path: string): SimulationTownSnapshotResponse {
  if (!isSimulationTownSnapshotResponse(response)) {
    throw new SimulationApiError(`simulation API returned non-town-snapshot response: ${path}`);
  }
  return response;
}

function townWorldResponse(response: SimulationTownWorldResponse, path: string): SimulationTownWorldResponse {
  if (!isSimulationTownWorldResponse(response)) {
    throw new SimulationApiError(`simulation API returned non-town-world response: ${path}`);
  }
  return response;
}

function townAdvanceResponse(response: SimulationTownAdvanceResponse, path: string): SimulationTownAdvanceResponse {
  if (!isSimulationTownAdvanceResponse(response)) {
    throw new SimulationApiError(`simulation API returned non-town-advance response: ${path}`);
  }
  return response;
}

function townBackgroundAdvanceResponse(
  response: SimulationTownBackgroundAdvanceResponse,
  path: string
): SimulationTownBackgroundAdvanceResponse {
  if (!isSimulationTownBackgroundAdvanceResponse(response)) {
    throw new SimulationApiError(`simulation API returned non-town-background-advance response: ${path}`);
  }
  return response;
}

function workerJobListResponse(response: SimulationWorkerJobListResponse, path: string): SimulationWorkerJobListResponse {
  if (!isSimulationWorkerJobListResponse(response)) {
    throw new SimulationApiError(`simulation API returned non-worker-jobs response: ${path}`);
  }
  return response;
}

function workerResultListResponse(response: SimulationWorkerResultListResponse, path: string): SimulationWorkerResultListResponse {
  if (!isSimulationWorkerResultListResponse(response)) {
    throw new SimulationApiError(`simulation API returned non-worker-results response: ${path}`);
  }
  return response;
}
