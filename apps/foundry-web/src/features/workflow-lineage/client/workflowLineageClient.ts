import type {
  WorkflowLineageRelationshipDeleteRequest,
  WorkflowLineageRelationshipHistoryResponse,
  WorkflowLineageRelationshipSaveRequest,
  WorkflowLineageRunHistoryQuery,
  WorkflowLineageRunHistoryResponse,
  WorkflowLineageRelationshipsResponse,
  WorkflowLineageResponse,
  WorkflowLineageSecurityAnalysisResponse,
  WorkflowLineageSettingsResponse,
  WorkflowLineageSettingsSaveRequest
} from "#shared/workflow-lineage";
import type { LogicFunctionRunResponse } from "#shared/logic";
import type { PlatformProjectPrincipalDirectoryResponse, PlatformProjectResourceListResponse } from "#shared/projects";
import { apiDelete, apiGet, apiPut } from "../../../shared/api";
import { withProjectIdQuery } from "../../../shared/project-query";

export function loadWorkflowLineage(
  projectId: string | null,
  locale: string,
  artifactResourceId?: string
): Promise<WorkflowLineageResponse> {
  const params = new URLSearchParams({ locale });
  if (artifactResourceId) params.set("artifactResourceId", artifactResourceId);
  return apiGet<WorkflowLineageResponse>(
    withProjectIdQuery(`/api/workflow-lineage?${params}`, projectId)
  );
}

export function searchWorkflowLineageDatasets(
  projectId: string,
  query: string,
  signal: AbortSignal
): Promise<PlatformProjectResourceListResponse> {
  const params = new URLSearchParams({ limit: "6", resourceType: "dataset", status: "active", view: "directory" });
  if (query) params.set("query", query);
  return apiGet<PlatformProjectResourceListResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/resources?${params}`,
    { retry: false, signal }
  );
}

export function loadWorkflowLineageRunHistory(
  projectId: string | null,
  query: WorkflowLineageRunHistoryQuery = {},
  signal?: AbortSignal
): Promise<WorkflowLineageRunHistoryResponse> {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === "") continue;
    params.set(key, String(value));
  }
  const path = `/api/workflow-lineage/run-history${params.toString() ? `?${params.toString()}` : ""}`;
  return apiGet<WorkflowLineageRunHistoryResponse>(withProjectIdQuery(path, projectId), { signal });
}

/**
 * Workflow Lineage only exposes details for the governed source currently
 * present in its run-history contract. Reuse the Logic detail route so the
 * same project, tenant, and visibility checks apply to the full trace.
 */
export function loadWorkflowLineageLogicRunDetail(
  projectId: string | null,
  runId: string,
  signal?: AbortSignal
): Promise<LogicFunctionRunResponse> {
  return apiGet<LogicFunctionRunResponse>(
    withProjectIdQuery(`/api/logic/runs/${encodeURIComponent(runId)}`, projectId),
    { signal }
  );
}

export function loadWorkflowLineageSettings(
  projectId: string | null,
  locale: string
): Promise<WorkflowLineageSettingsResponse> {
  return apiGet<WorkflowLineageSettingsResponse>(
    withProjectIdQuery(`/api/workflow-lineage/workflow?locale=${encodeURIComponent(locale)}`, projectId)
  );
}

export function loadWorkflowLineageSecurityPrincipals(
  projectId: string,
  search = ""
): Promise<PlatformProjectPrincipalDirectoryResponse> {
  const params = new URLSearchParams({
    projectId,
    limit: "50"
  });
  if (search.trim()) params.set("search", search.trim());
  return apiGet<PlatformProjectPrincipalDirectoryResponse>(
    `/api/workflow-lineage/security/principals?${params.toString()}`
  );
}

export function loadWorkflowLineageSecurityAnalysis(
  projectId: string,
  principalId: string,
  locale: string
): Promise<WorkflowLineageSecurityAnalysisResponse> {
  const params = new URLSearchParams({
    projectId,
    principalId,
    locale
  });
  return apiGet<WorkflowLineageSecurityAnalysisResponse>(
    `/api/workflow-lineage/security/analysis?${params.toString()}`
  );
}

export function saveWorkflowLineageSettings(
  projectId: string | null,
  request: WorkflowLineageSettingsSaveRequest,
  locale?: string
): Promise<WorkflowLineageSettingsResponse> {
  const path = "/api/workflow-lineage/workflow";
  return apiPut<WorkflowLineageSettingsResponse>(
    withProjectIdQuery(locale ? `${path}?${new URLSearchParams({ locale })}` : path, projectId),
    request
  );
}

export function saveWorkflowLineageRelationship(
  projectId: string | null,
  request: WorkflowLineageRelationshipSaveRequest
): Promise<WorkflowLineageRelationshipsResponse> {
  return apiPut<WorkflowLineageRelationshipsResponse>(
    withProjectIdQuery("/api/workflow-lineage/relationships", projectId),
    request
  );
}

export function deleteWorkflowLineageRelationship(
  projectId: string | null,
  relationshipId: string,
  request?: WorkflowLineageRelationshipDeleteRequest
): Promise<WorkflowLineageRelationshipsResponse> {
  return apiDelete<WorkflowLineageRelationshipsResponse>(
    withProjectIdQuery(
      `/api/workflow-lineage/relationships/${encodeURIComponent(relationshipId)}`,
      projectId
    ),
    request
  );
}

export function loadWorkflowLineageRelationshipHistory(
  projectId: string | null,
  relationshipId: string,
  limit = 20
): Promise<WorkflowLineageRelationshipHistoryResponse> {
  const boundedLimit = Math.max(1, Math.min(100, Math.trunc(limit)));
  return apiGet<WorkflowLineageRelationshipHistoryResponse>(
    withProjectIdQuery(
      `/api/workflow-lineage/relationships/${encodeURIComponent(relationshipId)}/history?limit=${boundedLimit}`,
      projectId
    )
  );
}
