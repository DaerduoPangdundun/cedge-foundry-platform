import type { WriteProposalRequest, WriteProposalResponse } from "#shared/actions";
import type { OntologyResourceBinding } from "#shared/ontology";
import type {
  PlatformObjectAggregationRequest,
  PlatformObjectAggregationResponse,
  PlatformObjectQueryRequest,
  PlatformObjectQueryResponse,
  PlatformObjectRecordResponse
} from "#shared/objects";
import type { PlatformSavedObjectSetResponse } from "#shared/objects";
import { apiGet, apiPost } from "../../../shared/api";
import { withProjectIdQuery, withProjectResourceQuery } from "../../../shared/project-query";
import type { ActionTypeRegistryResponse, PlatformSearchResponse } from "../../../shared/types";

export type ObjectExplorerActionPrincipal = { userId: string; displayName: string };
export type ObjectExplorerPrincipalCursor = { username: string; userId: string };

export function loadObjectExplorerActionPrincipals(input: {
  projectId: string; actionTypeId: string; parameterId: string; objectId: string;
  cursor?: ObjectExplorerPrincipalCursor; signal?: AbortSignal;
}) {
  const { projectId, actionTypeId, parameterId, objectId, cursor, signal } = input;
  const query = new URLSearchParams({ projectId, objectId });
  if (cursor) { query.set("cursorUsername", cursor.username); query.set("cursorUserId", cursor.userId); }
  return apiGet<{ items: ObjectExplorerActionPrincipal[]; page: { nextCursor?: ObjectExplorerPrincipalCursor | null } }>(
    `/api/action-types/${encodeURIComponent(actionTypeId)}/parameters/${encodeURIComponent(parameterId)}/principals?${query}`, { signal }
  );
}

export function loadObjectExplorerActionTypes(projectId: string, signal?: AbortSignal) {
  return apiGet<ActionTypeRegistryResponse>(
    withProjectIdQuery("/api/action-types", projectId),
    signal ? { signal } : undefined
  );
}

export async function saveObjectExplorerActionTarget(
  projectId: string,
  record: { objectTypeId: string; objectId: string },
  resource: Pick<WriteProposalRequest, "resourceId" | "resourceType">
) {
  const response = await apiPost<PlatformSavedObjectSetResponse>(
    withProjectResourceQuery("/api/object-sets/save", projectId, resource.resourceId, resource.resourceType),
    {
      projectId, ...resource,
      name: `${record.objectTypeId} ${record.objectId}`,
      requireNonEmpty: true,
      query: {
        projectId, ...resource, objectTypeId: record.objectTypeId,
        filterExpression: { kind: "object_ids", objectIds: [record.objectId] }, limit: 2
      }
    }
  );
  const set = response.objectSet;
  if (set.projectId !== projectId || set.objectTypeId !== record.objectTypeId
    || set.total !== 1 || set.objectIds.length !== 1 || set.objectIds[0] !== record.objectId) {
    throw new Error("Action target must contain exactly the selected project object.");
  }
  return set.objectSetId;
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

export function queryObjectExplorerObjects(body: PlatformObjectQueryRequest, signal?: AbortSignal) {
  return apiPost<PlatformObjectQueryResponse>(
    withProjectResourceQuery("/api/objects/query", body.projectId, body.resourceId, body.resourceType),
    body,
    signal ? { signal } : undefined
  );
}

export function loadObjectExplorerRecord(
  objectTypeId: string,
  objectId: string,
  projectId?: string,
  signal?: AbortSignal,
  binding?: OntologyResourceBinding
) {
  const path = `/api/objects/${encodeURIComponent(objectTypeId)}/${encodeURIComponent(objectId)}`;
  return apiGet<PlatformObjectRecordResponse>(withProjectResourceQuery(path, projectId, binding?.resourceId, binding?.resourceType),
    signal ? { signal } : undefined);
}

export function searchObjectExplorerPlatform(params: URLSearchParams) {
  return apiGet<PlatformSearchResponse>(`/api/search?${params.toString()}`);
}

export function searchObjectExplorerObjects(params: URLSearchParams) {
  return apiGet<PlatformObjectQueryResponse>(`/api/objects/search?${params.toString()}`);
}

export function aggregateObjectExplorerObjects(body: PlatformObjectAggregationRequest, signal?: AbortSignal) {
  return apiPost<PlatformObjectAggregationResponse>(
    withProjectResourceQuery("/api/objects/aggregate", body.projectId, body.resourceId, body.resourceType),
    body,
    signal ? { signal } : undefined
  );
}
