import type { WorkflowNativeOperationCatalog, WorkflowNativeOutputRead, WorkflowOperationProjection } from "#shared/workflow-orchestration";
import { apiGet, apiPost } from "../../../shared/api";
import { loadAllProjectResources } from "../../../shared/projectResourcePagination";

export function loadWorkflowNativeCatalog(projectId: string, sourceResourceId: string, branchName: string, signal?: AbortSignal) {
  const query = new URLSearchParams({ projectId, sourceResourceId });
  if (branchName.trim()) query.set("branchName", branchName.trim());
  return apiGet<WorkflowNativeOperationCatalog>(`/api/workflows/native-operations/catalog?${query}`, { signal, dedupe: false });
}

export function loadWorkflowNativeSources(projectId: string, signal?: AbortSignal) {
  return loadAllProjectResources({ projectId, signal, context: "workflow-native-sources", filters: { resourceType: "upload-files", status: "active" }, maxItems: 1000, maxPages: 10 });
}

export function readWorkflowNativeOutput(projectId: string, runId: string, nodeId: string, projection: WorkflowOperationProjection, signal?: AbortSignal) {
  return apiPost<WorkflowNativeOutputRead>(`/api/workflow-runs/${encodeURIComponent(runId)}/nodes/${encodeURIComponent(nodeId)}/native-result?projectId=${encodeURIComponent(projectId)}`, projection, { signal });
}
