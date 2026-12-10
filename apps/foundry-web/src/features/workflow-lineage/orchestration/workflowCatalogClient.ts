import type { LogicFunctionVersionsResponse } from "#shared/logic";
import type { WorkflowCatalogPageResponse, WorkflowDraftDefinition, WorkflowDraftResponse, WorkflowVersionResponse } from "#shared/workflow-orchestration";
import type { PlatformAgentPublishedAppsResponse } from "#shared/agents";
import type { PlatformAuthAuthorizationModelResponse } from "#shared/identity";
import { apiGet, apiPost } from "../../../shared/api";

const path = (projectId: string, suffix = "") => `/api/workflows${suffix}?projectId=${encodeURIComponent(projectId)}`;
export const loadWorkflowCatalog = (projectId: string, cursor?: string, signal?: AbortSignal) => apiGet<WorkflowCatalogPageResponse>(`${path(projectId)}&limit=30${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`, { signal });
export const loadWorkflowDraft = (projectId: string, id: string, signal?: AbortSignal) => apiGet<WorkflowDraftResponse>(path(projectId, `/${encodeURIComponent(id)}/draft`), { signal });
export const loadWorkflowVersion = (projectId: string, id: string, version: number, signal?: AbortSignal) => apiGet<WorkflowVersionResponse>(path(projectId, `/${encodeURIComponent(id)}/versions/${version}`), { signal });
export const saveWorkflowDraft = (projectId: string, definition: WorkflowDraftDefinition, revision: number | null) => apiPost<WorkflowDraftResponse>(path(projectId, `/${encodeURIComponent(definition.id)}/draft`), { expectedRevision: revision, definition });
export const publishWorkflowDraft = (projectId: string, id: string, revision: number) => apiPost<WorkflowVersionResponse>(path(projectId, `/${encodeURIComponent(id)}/publish`), { expectedRevision: revision });
export const loadWorkflowAgents = (projectId: string, signal?: AbortSignal) => apiGet<PlatformAgentPublishedAppsResponse>(`/api/agents/apps?projectId=${encodeURIComponent(projectId)}&resourceType=runtime-agent&limit=100`, { signal });
export const loadWorkflowReviewerRoles = (signal?: AbortSignal) => apiGet<PlatformAuthAuthorizationModelResponse>("/api/auth/authorization-model", { signal, suppressAuthRequired: true });

export const loadWorkflowLogicVersions = (projectId: string, functionId: string, signal?: AbortSignal) => apiGet<LogicFunctionVersionsResponse>(`/api/logic/functions/${encodeURIComponent(functionId)}/versions?projectId=${encodeURIComponent(projectId)}`, { signal });
