import type { PlatformObjectFilterExpression } from "#shared/objects";
import {
  WORKSHOP_RESOURCE_TYPE,
  normalizeWorkshopDraftPayload
} from "#shared/workshop";
import type {
  ActionParameterOptionsRequest,
  ActionParameterOptionsResponse,
  ActionAttachmentUploadResponse,
  ActionMediaUploadResponse
} from "#shared/actions";
import type {
  WorkshopBindingsResponse,
  WorkshopDraftPayload,
  WorkshopDocumentSearchRequest,
  WorkshopDocumentSearchResponse,
  WorkshopPublishedAppRollbackRequest,
  WorkshopPublishedAppRollbackResponse,
  WorkshopPublishedAppResponse,
  WorkshopPublishApprovalsResponse,
  WorkshopPublishApprovalRequest,
  WorkshopPublishApprovalResponse,
  WorkshopSharePolicyUpdateRequest,
  WorkshopSharePolicyUpdateResponse,
  WorkshopWidgetRunResponse
} from "#shared/workshop";
import type {
  PlatformApplicationsResponse,
  PlatformApplicationSummary
} from "#shared/applications";
import type { PlatformObjectQueryResponse, PlatformSavedObjectSetResponse } from "#shared/objects";
import { apiFetch, apiGet, apiPost, apiPut } from "../../../shared/api";
import { AbortableSingleFlight } from "../../../shared/abortableSingleFlight";
import { withProjectIdQuery, withProjectResourceQuery } from "../../../shared/project-query";
import type { WorkshopResourceBinding } from "../model";
import { workshopPrincipalHeaders } from "../workshopConfig";
import type {
  ObjectSetSaveResponse,
  WorkshopDraftListResponse,
  WorkshopDraftLoadResponse,
  WorkshopDraftPublishResponse,
  WorkshopDraftSaveResponse
} from "../workshopTypes";

export function workshopResourcePath(path: string, binding: WorkshopResourceBinding): string {
  return withProjectResourceQuery(path, binding.projectId, binding.resourceId, WORKSHOP_RESOURCE_TYPE);
}

const workshopSavedObjectSetFlights = new AbortableSingleFlight<PlatformSavedObjectSetResponse>();

export function loadWorkshopPublishedApps(projectId: string): Promise<PlatformApplicationsResponse> {
  return apiGet<PlatformApplicationsResponse>(withProjectIdQuery("/api/apps?producer=workshop", projectId));
}

export function loadWorkshopDraftRecords(projectId: string): Promise<WorkshopDraftListResponse> {
  return apiGet<WorkshopDraftListResponse>(withProjectIdQuery("/api/workshop/drafts", projectId));
}

export function loadWorkshopBindings(projectId: string, locale: string): Promise<WorkshopBindingsResponse> {
  return apiGet<WorkshopBindingsResponse>(
    withProjectIdQuery(`/api/workshop/bindings?locale=${encodeURIComponent(locale)}`, projectId)
  );
}

export function loadWorkshopDraft(draftId: string, binding: WorkshopResourceBinding): Promise<WorkshopDraftLoadResponse> {
  return apiGet<WorkshopDraftLoadResponse>(
    workshopResourcePath(`/api/workshop/drafts/${encodeURIComponent(draftId)}`, binding)
  );
}

export function saveWorkshopDraftRecord({
  draft,
  draftId,
  binding,
  projectId,
  purpose,
  title
}: {
  draft: WorkshopDraftPayload;
  draftId: string;
  binding: WorkshopResourceBinding | null;
  projectId: string;
  purpose: string;
  title: string;
}): Promise<WorkshopDraftSaveResponse> {
  const requestProjectId = binding?.projectId ?? projectId;
  const path = withProjectResourceQuery(
    `/api/workshop/drafts/${encodeURIComponent(draftId)}`,
    requestProjectId,
    binding?.resourceId ?? null,
    WORKSHOP_RESOURCE_TYPE
  );
  return apiPut<WorkshopDraftSaveResponse>(
    path,
    {
      appId: "workshop",
      projectId: requestProjectId,
      ...(binding ? {
        resourceId: binding.resourceId,
        resourceType: WORKSHOP_RESOURCE_TYPE,
        projectBinding: binding,
        resourceName: title
      } : {
        resourceType: WORKSHOP_RESOURCE_TYPE,
        resourceName: title
      }),
      title,
      purpose,
      draft: normalizeWorkshopDraftPayload(draft)
    }
  );
}

export function publishWorkshopDraft({
  approvalId,
  binding,
  draftId,
  notes
}: {
  approvalId?: string;
  binding: WorkshopResourceBinding;
  draftId: string;
  notes: string;
}): Promise<WorkshopDraftPublishResponse> {
  return apiPost<WorkshopDraftPublishResponse>(
    workshopResourcePath(`/api/workshop/drafts/${encodeURIComponent(draftId)}/publish`, binding),
    {
      notes,
      ...(approvalId ? { approvalId } : {})
    },
    { headers: workshopPrincipalHeaders }
  );
}

export function requestWorkshopPublishApproval({
  binding,
  draftId,
  notes,
  validation
}: {
  binding: WorkshopResourceBinding;
  draftId: string;
  notes?: string;
  validation?: WorkshopPublishApprovalRequest["validation"];
}): Promise<WorkshopPublishApprovalResponse> {
  return apiPost<WorkshopPublishApprovalResponse>(
    workshopResourcePath(`/api/workshop/drafts/${encodeURIComponent(draftId)}/publish-approval`, binding),
    {
      ...(notes ? { notes } : {}),
      ...(validation ? { validation } : {})
    },
    { headers: workshopPrincipalHeaders }
  );
}

export function loadWorkshopPublishApprovals({
  binding,
  draftId
}: {
  binding: WorkshopResourceBinding;
  draftId: string;
}): Promise<WorkshopPublishApprovalsResponse> {
  return apiGet<WorkshopPublishApprovalsResponse>(
    workshopResourcePath(`/api/workshop/drafts/${encodeURIComponent(draftId)}/publish-approval`, binding)
  );
}

export function runWorkshopWidget({
  actionId,
  binding,
  currentObject,
  draftId,
  input,
  widgetId
}: {
  actionId: string;
  binding: WorkshopResourceBinding;
  currentObject?: { objectId: string; objectTypeId: string };
  draftId: string;
  input: Record<string, string>;
  widgetId: string;
}): Promise<WorkshopWidgetRunResponse> {
  return apiPost<WorkshopWidgetRunResponse>(
    workshopResourcePath(`/api/workshop/drafts/${encodeURIComponent(draftId)}/run-widget`, binding),
    {
      widgetId,
      actionId,
      input,
      ...(currentObject ? { currentObject } : {}),
      actor: "workshop-action-form",
      mode: "submit"
    },
    { headers: workshopPrincipalHeaders }
  );
}

export function loadWorkshopActionParameterOptions({
  actionTypeId,
  binding,
  parameterId,
  request
}: {
  actionTypeId: string;
  binding: WorkshopResourceBinding;
  parameterId: string;
  request: ActionParameterOptionsRequest;
}): Promise<ActionParameterOptionsResponse> {
  return apiPost<ActionParameterOptionsResponse>(
    workshopResourcePath(
      `/api/action-types/${encodeURIComponent(actionTypeId)}/parameters/${encodeURIComponent(parameterId)}/options`,
      binding
    ),
    request,
    { headers: workshopPrincipalHeaders }
  );
}

export async function uploadWorkshopActionAttachment({
  actionTypeId,
  binding,
  file,
  parameterId
}: {
  actionTypeId: string;
  binding: WorkshopResourceBinding;
  file: File;
  parameterId: string;
}): Promise<ActionAttachmentUploadResponse> {
  const path = workshopResourcePath(
    `/api/action-types/${encodeURIComponent(actionTypeId)}/parameters/${encodeURIComponent(parameterId)}/attachments`,
    binding
  );
  const response = await apiFetch(path, {
    method: "POST",
    headers: workshopPrincipalHeaders,
    body: multipartFileBody(file)
  });
  if (!response.ok) {
    const body = await response.json().catch(() => undefined) as { error?: string } | undefined;
    throw new Error(body?.error || `Attachment upload failed (${response.status}).`);
  }
  return await response.json() as ActionAttachmentUploadResponse;
}

export async function uploadWorkshopActionMedia({
  actionTypeId,
  binding,
  file,
  parameterId
}: {
  actionTypeId: string;
  binding: WorkshopResourceBinding;
  file: File;
  parameterId: string;
}): Promise<ActionMediaUploadResponse> {
  const path = workshopResourcePath(
    `/api/action-types/${encodeURIComponent(actionTypeId)}/parameters/${encodeURIComponent(parameterId)}/media`,
    binding
  );
  const response = await apiFetch(path, {
    method: "POST",
    headers: workshopPrincipalHeaders,
    body: multipartFileBody(file)
  });
  if (!response.ok) {
    const body = await response.json().catch(() => undefined) as { error?: string } | undefined;
    throw new Error(body?.error || `Media upload failed (${response.status}).`);
  }
  return await response.json() as ActionMediaUploadResponse;
}

function multipartFileBody(file: File): FormData {
  const body = new FormData();
  body.append("file", file, file.name);
  return body;
}

export function loadWorkshopPublishedApp(app: PlatformApplicationSummary): Promise<WorkshopPublishedAppResponse> {
  return apiGet<WorkshopPublishedAppResponse>(
    withProjectResourceQuery(
      `/api/workshop/apps/${encodeURIComponent(app.producerAppId)}`,
      app.projectId,
      app.resourceId,
      WORKSHOP_RESOURCE_TYPE
    )
  );
}

export function updateWorkshopSharePolicy({
  binding,
  draftId,
  request
}: {
  binding: WorkshopResourceBinding;
  draftId: string;
  request: WorkshopSharePolicyUpdateRequest;
}): Promise<WorkshopSharePolicyUpdateResponse> {
  return apiPut<WorkshopSharePolicyUpdateResponse>(
    workshopResourcePath(`/api/workshop/apps/${encodeURIComponent(draftId)}/share-policy`, binding),
    request,
    { headers: workshopPrincipalHeaders }
  );
}

export function rollbackWorkshopPublishedApp({
  binding,
  draftId,
  request
}: {
  binding: WorkshopResourceBinding;
  draftId: string;
  request: WorkshopPublishedAppRollbackRequest;
}): Promise<WorkshopPublishedAppRollbackResponse> {
  return apiPost<WorkshopPublishedAppRollbackResponse>(
    workshopResourcePath(`/api/workshop/apps/${encodeURIComponent(draftId)}/rollback`, binding),
    request,
    { headers: workshopPrincipalHeaders }
  );
}

export function searchWorkshopDocuments({
  binding,
  request
}: {
  binding: WorkshopResourceBinding;
  request: WorkshopDocumentSearchRequest;
}): Promise<WorkshopDocumentSearchResponse> {
  return apiPost<WorkshopDocumentSearchResponse>(
    workshopResourcePath("/api/workshop/document-search", binding),
    request,
    { headers: workshopPrincipalHeaders }
  );
}

export function saveWorkshopObjectSet({
  binding,
  description,
  name,
  objectTypeId
}: {
  binding: WorkshopResourceBinding;
  description: string;
  name: string;
  objectTypeId: string;
}): Promise<ObjectSetSaveResponse> {
  return apiPost<ObjectSetSaveResponse>(
    withProjectIdQuery("/api/object-sets/save", binding.projectId),
    {
      name,
      description,
      owner: "workshop",
      projectId: binding.projectId,
      resourceId: binding.resourceId,
      resourceType: WORKSHOP_RESOURCE_TYPE,
      query: {
        objectTypeId,
        limit: 100,
        projectId: binding.projectId
      },
      securityPolicyId: "workshop-default"
    },
    { headers: workshopPrincipalHeaders }
  );
}

export function loadWorkshopSavedObjectSet({
  binding,
  objectSetId,
  objectIdsLimit = 100,
  signal
}: {
  binding: WorkshopResourceBinding;
  objectSetId: string;
  objectIdsLimit?: number;
  signal?: AbortSignal;
}): Promise<PlatformSavedObjectSetResponse> {
  const path = workshopResourcePath(
    `/api/object-sets/saved/${encodeURIComponent(objectSetId)}?objectIdsLimit=${Math.max(1, Math.min(100, Math.floor(objectIdsLimit)))}`,
    binding
  );
  return workshopSavedObjectSetFlights.run(
    path,
    (flightSignal) => apiGet<PlatformSavedObjectSetResponse>(path, { signal: flightSignal }),
    signal
  );
}

export function loadWorkshopValidatedDraftObjectType({
  objectTypeId,
  projectId,
  signal
}: {
  objectTypeId: string;
  projectId: string;
  signal?: AbortSignal;
}): Promise<PlatformObjectQueryResponse> {
  return apiPost<PlatformObjectQueryResponse>(
    withProjectIdQuery("/api/objects/query-page?includeDrafts=true", projectId),
    { projectId, objectTypeId, limit: 2_000 },
    { signal }
  );
}

export function loadWorkshopLiveObjectType({ objectTypeId, projectId, cursor, filterExpression, signal }: {
  objectTypeId: string; projectId: string; cursor?: string; filterExpression?: PlatformObjectFilterExpression; signal?: AbortSignal;
}): Promise<PlatformObjectQueryResponse> {
  return apiPost<PlatformObjectQueryResponse>(
    withProjectIdQuery("/api/objects/query-page", projectId),
    { projectId, objectTypeId, limit: 200, ...(cursor ? { cursor } : {}), ...(filterExpression ? { filterExpression } : {}) }, { signal },
  );
}

export async function loadWorkshopCanonicalObjectType({
  objectTypeId,
  projectId,
  signal
}: {
  objectTypeId: string;
  projectId: string;
  signal?: AbortSignal;
}): Promise<PlatformObjectQueryResponse> {
  try {
    return await loadWorkshopValidatedDraftObjectType({ objectTypeId, projectId, signal });
  } catch (previewError) {
    if (signal?.aborted) throw previewError;
    try {
      return await apiPost<PlatformObjectQueryResponse>(
        withProjectIdQuery("/api/objects/query-page", projectId),
        { projectId, objectTypeId, limit: 2_000 },
        { signal }
      );
    } catch (storageError) {
      if (signal?.aborted) throw storageError;
      throw new Error(
        `Object type ${objectTypeId} is unavailable in the project preview and published object storage.`,
        { cause: { previewError, storageError } }
      );
    }
  }
}
