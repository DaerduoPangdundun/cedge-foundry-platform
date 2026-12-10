import type { PipelineDeploymentScope, PipelineWorkspaceDeployResponse, PipelineWorkspaceState } from "#shared/pipeline";
import type { ScopedPipelineUrl } from "./pipelineApiClient";
import { deployPipelineWorkspaceState } from "./pipelineWorkspaceClient";

const REQUEST_STORAGE_PREFIX = "foundry.pipeline.pending-deploy.v1:";
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const pendingRequests = new Map<string, string | null>();

function targetIds(scope: PipelineDeploymentScope): string[][] {
  const canonicalIds = (ids?: string[]) => [...new Set(ids)].sort();
  return [canonicalIds(scope.outputIds), canonicalIds(scope.joinIds), canonicalIds(scope.unionIds)];
}

function pendingRequestId(key: string): string {
  const memoryId = pendingRequests.get(key);
  if (memoryId) return memoryId;
  let savedId: string | null | undefined;
  if (memoryId === undefined) {
    try {
      savedId = globalThis.sessionStorage?.getItem(key);
    } catch {
      // The in-memory entry can still protect retries in this page.
    }
  }
  const requestId = savedId && UUID_V4.test(savedId) ? savedId : crypto.randomUUID();
  pendingRequests.set(key, requestId);
  try {
    globalThis.sessionStorage?.setItem(key, requestId);
  } catch {
    // Storage can be denied or full.
  }
  return requestId;
}

function clearPendingRequest(key: string, requestId: string): void {
  // A delayed reply for the previous build can arrive after the next build starts.
  if (pendingRequests.get(key) !== requestId) return;
  try {
    const storage = globalThis.sessionStorage;
    if (storage?.getItem(key) === requestId) storage.removeItem(key);
  } catch {
    // Ignore the stored, completed ID for the rest of this page.
    pendingRequests.set(key, null);
    return;
  }
  pendingRequests.delete(key);
}

export async function submitPipelineWorkspaceDeployment(
  scopedPipelineUrl: ScopedPipelineUrl,
  workspace: PipelineWorkspaceState,
  scope?: PipelineDeploymentScope,
  expectedResourceUpdatedAt?: string,
  branch?: { branchName: string; expectedBranchHeadRevisionId: string }
): Promise<PipelineWorkspaceDeployResponse> {
  const { projectId, resourceId, resourceType } = workspace.projectBinding;
  const branchName = branch?.branchName.trim() || "main";
  const mode = scope?.mode ?? "allOutputs";
  const requestedTargets = scope ? targetIds(scope) : undefined;
  // Build All stays the same selection when the draft changes its available targets.
  const selection = mode === "selectedOutputs" ? requestedTargets : [];
  const storageKey = REQUEST_STORAGE_PREFIX + JSON.stringify([projectId, resourceId, branchName, mode, selection]);
  const deploymentRequestId = pendingRequestId(storageKey);
  const response = await deployPipelineWorkspaceState(
    scopedPipelineUrl, workspace, scope, expectedResourceUpdatedAt, branch, deploymentRequestId
  );
  const deployment = response?.deployment;
  if (response?.ok !== true || response.kind !== "pipeline_workspace_deploy" || response.persisted !== true
    || response.deploymentRequestId !== deploymentRequestId
    || response.projectBinding?.projectId !== projectId || response.projectBinding?.resourceId !== resourceId
    || response.projectBinding?.resourceType !== resourceType
    || response.resource?.projectId !== projectId || response.resource?.resourceId !== resourceId
    || response.resource?.resourceType !== resourceType
    || typeof response.resource.updatedAt !== "string" || !response.resource.updatedAt.trim()
    || response.workspace?.projectBinding?.projectId !== projectId || response.workspace.projectBinding.resourceId !== resourceId
    || deployment?.status !== "succeeded" || typeof deployment.executionId !== "string" || !deployment.executionId.trim()
    || (deployment.branchName ?? "main") !== branchName || deployment.scope?.mode !== mode
    || (requestedTargets && JSON.stringify(targetIds(deployment.scope)) !== JSON.stringify(requestedTargets))) {
    throw new Error("Pipeline build did not return a verified deployment response.");
  }
  clearPendingRequest(storageKey, deploymentRequestId);
  return response;
}
