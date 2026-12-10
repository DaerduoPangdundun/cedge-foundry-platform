import { ontologyResourceBinding } from "#shared/ontology";
import type { PlatformObjectQueryRequest, PlatformObjectQueryResponse } from "#shared/objects";
import { apiGet, apiPost } from "./api";
import type { ObjectType } from "./types";

export function ontologyRecordPreviewScope(objectType: ObjectType, projectId?: string | null, branchId = "main") {
  const { resourceId, resourceType } = ontologyResourceBinding(objectType);
  const objectProjectId = objectType.projectBinding?.projectId ?? objectType.projectId;
  return {
    projectId: projectId?.trim() || null,
    branchId,
    objectTypeId: objectType.id,
    includeDrafts: Boolean(projectId && objectProjectId === projectId && (branchId !== "main" || objectType.localDraft)),
    resourceId,
    resourceType: resourceId ? resourceType : undefined
  };
}

export type ObjectRecordPreviewScope = ReturnType<typeof ontologyRecordPreviewScope>;

export type ObjectRecordPreviewRequest = { path: string; body?: PlatformObjectQueryRequest };

export function objectRecordPreviewRequest(scope: ObjectRecordPreviewScope, query: string): ObjectRecordPreviewRequest | null {
  const { branchId, includeDrafts, projectId, objectTypeId, resourceId, resourceType } = scope;
  if (!projectId || !objectTypeId) return null;
  const text = query.trim();
  const binding = { ...(resourceId ? { resourceId } : {}), ...(resourceType ? { resourceType } : {}) };
  if (includeDrafts) {
    const params = new URLSearchParams({ includeDrafts: "true", branchId });
    return {
      path: `/api/objects/query-page?${params.toString()}`,
      body: { objectTypeId, projectId, limit: 8, ...binding, ...(text ? { query: text } : {}) }
    };
  }
  const params = new URLSearchParams({ objectTypeId, projectId, limit: "8", ...binding });
  if (text) params.set("q", text);
  return { path: `/api/objects?${params.toString()}` };
}

export function loadObjectRecordPreview(request: ObjectRecordPreviewRequest, signal: AbortSignal) {
  return request.body
    ? apiPost<PlatformObjectQueryResponse>(request.path, request.body, { signal })
    : apiGet<PlatformObjectQueryResponse>(request.path, { signal });
}
