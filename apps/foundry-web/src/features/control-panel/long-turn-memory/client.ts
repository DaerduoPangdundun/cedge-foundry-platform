import { apiDelete, apiGet, apiPost } from "../../../shared/api";
import type {
  PlatformLongTurnMemoryIndexResponse,
  PlatformLongTurnMemoryDeleteResponse,
  PlatformLongTurnMemoryIngestJobDrainResponse,
  PlatformLongTurnMemoryIngestJobMetricsResponse,
  PlatformLongTurnMemoryIngestJobResponse,
  PlatformLongTurnMemoryIngestJobsResponse,
  PlatformLongTurnMemoryIngestRequest,
  PlatformLongTurnMemoryProjectFilesIngestRequest,
  PlatformLongTurnMemoryProjectFilesIngestResponse,
  PlatformLongTurnMemorySearchResponse,
  PlatformProjectResourceFileListResponse,
  PlatformProjectResourceListResponse
} from "../../../shared/types";

export type LongTurnMemoryScopeInput = {
  projectId: string;
  resourceId?: string;
  resourceType?: string;
  indexId?: string;
};

export function longTurnMemoryScopeQuery(scope: LongTurnMemoryScopeInput): string {
  const params = new URLSearchParams();
  params.set("projectId", scope.projectId.trim());
  if (scope.resourceId?.trim()) params.set("resourceId", scope.resourceId.trim());
  if (scope.resourceType?.trim()) params.set("resourceType", scope.resourceType.trim());
  if (scope.indexId?.trim()) params.set("indexId", scope.indexId.trim());
  return params.toString();
}

export function longTurnMemorySourceMediaUrl(scope: LongTurnMemoryScopeInput, sourceUri: string): string {
  const query = new URLSearchParams(longTurnMemoryScopeQuery(scope));
  query.set("sourceUri", sourceUri);
  return `/api/memory/long-turn/source-media?${query}`;
}

export function listLongTurnMemory(scope: LongTurnMemoryScopeInput): Promise<PlatformLongTurnMemoryIndexResponse> {
  return apiGet<PlatformLongTurnMemoryIndexResponse>(`/api/memory/long-turn?${longTurnMemoryScopeQuery(scope)}`);
}

export function listLongTurnMemoryJobs(
  scope: LongTurnMemoryScopeInput,
  limit = 20
): Promise<PlatformLongTurnMemoryIngestJobsResponse> {
  const query = new URLSearchParams(longTurnMemoryScopeQuery(scope));
  query.set("limit", String(limit));
  return apiGet<PlatformLongTurnMemoryIngestJobsResponse>(`/api/memory/long-turn/ingest-jobs?${query}`);
}

export function getLongTurnMemoryJob(
  scope: LongTurnMemoryScopeInput,
  jobId: string
): Promise<PlatformLongTurnMemoryIngestJobResponse> {
  return apiGet<PlatformLongTurnMemoryIngestJobResponse>(
    `/api/memory/long-turn/ingest-jobs/${encodeURIComponent(jobId)}?${longTurnMemoryScopeQuery(scope)}`
  );
}

export function getLongTurnMemoryMetrics(scope: LongTurnMemoryScopeInput): Promise<PlatformLongTurnMemoryIngestJobMetricsResponse> {
  return apiGet<PlatformLongTurnMemoryIngestJobMetricsResponse>(`/api/memory/long-turn/ingest-jobs/metrics?${longTurnMemoryScopeQuery(scope)}`);
}

export function deleteLongTurnMemoryDataset(
  scope: LongTurnMemoryScopeInput,
  datasetId: string
): Promise<PlatformLongTurnMemoryDeleteResponse> {
  return apiDelete<PlatformLongTurnMemoryDeleteResponse>(
    `/api/memory/long-turn/datasets/${encodeURIComponent(datasetId)}?${longTurnMemoryScopeQuery(scope)}`
  );
}

export function drainLongTurnMemoryJobs(
  scope: LongTurnMemoryScopeInput,
  limit = 1
): Promise<PlatformLongTurnMemoryIngestJobDrainResponse> {
  const query = new URLSearchParams(longTurnMemoryScopeQuery(scope));
  query.set("limit", String(limit));
  return apiPost<PlatformLongTurnMemoryIngestJobDrainResponse>(`/api/memory/long-turn/ingest-jobs/drain?${query}`);
}

export function replayLongTurnMemoryJob(
  scope: LongTurnMemoryScopeInput,
  jobId: string,
  resetProgress = true
): Promise<PlatformLongTurnMemoryIngestJobResponse> {
  return apiPost<PlatformLongTurnMemoryIngestJobResponse>(
    `/api/memory/long-turn/ingest-jobs/${encodeURIComponent(jobId)}/replay?${longTurnMemoryScopeQuery(scope)}`,
    { resetProgress }
  );
}

export function startLongTurnMemoryJob(
  scope: LongTurnMemoryScopeInput,
  request: PlatformLongTurnMemoryIngestRequest
): Promise<PlatformLongTurnMemoryIngestJobResponse> {
  return apiPost<PlatformLongTurnMemoryIngestJobResponse>(
    `/api/memory/long-turn/ingest-jobs?${longTurnMemoryScopeQuery(scope)}`,
    request
  );
}

export function startLongTurnMemoryProjectFilesJob(
  scope: LongTurnMemoryScopeInput,
  request: PlatformLongTurnMemoryProjectFilesIngestRequest
): Promise<PlatformLongTurnMemoryProjectFilesIngestResponse> {
  return apiPost<PlatformLongTurnMemoryProjectFilesIngestResponse>(
    `/api/memory/long-turn/ingest-jobs/from-project-files?${longTurnMemoryScopeQuery(scope)}`,
    request
  );
}

export function listLongTurnProjectResources(
  projectId: string,
  limit = 100,
  cursor?: string,
  signal?: AbortSignal
): Promise<PlatformProjectResourceListResponse> {
  const query = new URLSearchParams({ limit: String(limit), view: "directory" });
  if (cursor) query.set("cursor", cursor);
  return apiGet<PlatformProjectResourceListResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/resources?${query}`,
    { signal }
  );
}

export function listLongTurnProjectResourceFiles(
  projectId: string,
  resourceId: string,
  limit = 100,
  cursor?: string,
  signal?: AbortSignal
): Promise<PlatformProjectResourceFileListResponse> {
  const query = new URLSearchParams({ limit: String(limit) });
  if (cursor) query.set("cursor", cursor);
  return apiGet<PlatformProjectResourceFileListResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/resources/${encodeURIComponent(resourceId)}/files?${query}`,
    { signal }
  );
}

export function searchLongTurnMemory(
  scope: LongTurnMemoryScopeInput,
  queryText: string,
  datasetId?: string,
  limit = 5
): Promise<PlatformLongTurnMemorySearchResponse> {
  const query = new URLSearchParams(longTurnMemoryScopeQuery(scope));
  query.set("q", queryText);
  query.set("limit", String(limit));
  if (datasetId?.trim()) query.set("datasetId", datasetId.trim());
  return apiGet<PlatformLongTurnMemorySearchResponse>(`/api/memory/long-turn/search?${query}`);
}
