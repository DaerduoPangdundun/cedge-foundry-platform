import type { WriteProposalRequest, WriteProposalResponse } from "#shared/actions";
import type {
  PlatformObjectAggregationResponse,
  PlatformObjectQueryResponse,
  PlatformObjectRecordResponse
} from "#shared/objects";
import { apiGet, apiPost } from "../../../shared/api";
import { withProjectIdQuery, withProjectResourceQuery } from "../../../shared/project-query";
import type { ActionTypeRegistryResponse, PlatformSearchResponse } from "../../../shared/types";

export function loadObjectExplorerActionTypes(projectId: string, signal?: AbortSignal) {
  return apiGet<ActionTypeRegistryResponse>(
    withProjectIdQuery("/api/action-types", projectId),
    signal ? { signal } : undefined
  );
}

export function submitObjectExplorerProposal(
  projectId: string,
  request: WriteProposalRequest
) {
  return apiPost<WriteProposalResponse>(
    withProjectResourceQuery(
      "/api/proposals",
      projectId,
      request.resourceId,
      request.resourceType
    ),
    request
  );
}

export function queryObjectExplorerObjects(body: Record<string, unknown>, projectId?: string) {
  const params = new URLSearchParams();
  if (projectId) params.set("projectId", projectId);
  return apiPost<PlatformObjectQueryResponse>(
    `/api/objects/query${params.size ? `?${params.toString()}` : ""}`,
    body
  );
}

export function loadObjectExplorerRecord(
  objectTypeId: string,
  objectId: string,
  projectId?: string,
  signal?: AbortSignal
) {
  const params = new URLSearchParams();
  if (projectId) params.set("projectId", projectId);
  return apiGet<PlatformObjectRecordResponse>(
    `/api/objects/${encodeURIComponent(objectTypeId)}`
      + `/${encodeURIComponent(objectId)}`
      + `${params.size ? `?${params.toString()}` : ""}`,
    signal ? { signal } : undefined
  );
}

export function searchObjectExplorerPlatform(params: URLSearchParams) {
  return apiGet<PlatformSearchResponse>(`/api/search?${params.toString()}`);
}

export function searchObjectExplorerObjects(params: URLSearchParams) {
  return apiGet<PlatformObjectQueryResponse>(`/api/objects/search?${params.toString()}`);
}

export function aggregateObjectExplorerObjects(body: Record<string, unknown>, projectId?: string) {
  const params = new URLSearchParams();
  if (projectId) params.set("projectId", projectId);
  return apiPost<PlatformObjectAggregationResponse>(
    `/api/objects/aggregate${params.size ? `?${params.toString()}` : ""}`,
    body
  );
}
