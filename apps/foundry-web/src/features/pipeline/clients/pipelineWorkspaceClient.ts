import type {
  PipelineBuildScheduleMutationRequest,
  PipelineBuildScheduleMutationResponse,
  PipelineBuildSchedulesResponse,
  PipelineDeploymentScope,
  PipelineEventReplaySourceApprovalRequest,
  PipelineEventReplaySourceApprovalResponse,
  PipelineEventReplaySourceGovernanceResponse,
  PipelineEventReplaySourceOnboardRequest,
  PipelineEventReplaySourceOnboardResponse,
  PipelineVersionControlMutationRequest,
  PipelineVersionControlMutationResponse,
  PipelineVersionControlResponse,
  PipelineWorkspaceDeployResponse,
  PipelineWorkspaceResponse,
  PipelineWorkspaceSaveRequest,
  PipelineWorkspaceState
} from "#shared/pipeline";
import { apiGet, apiPost } from "../../../shared/api";
import type { ScopedPipelineUrl } from "./pipelineApiClient";

export function loadPipelineWorkspace(
  scopedPipelineUrl: ScopedPipelineUrl,
  signal?: AbortSignal
): Promise<PipelineWorkspaceResponse> {
  return apiGet<PipelineWorkspaceResponse>(scopedPipelineUrl("/api/pipeline/workspace"), { signal });
}

export function savePipelineWorkspaceState(
  scopedPipelineUrl: ScopedPipelineUrl,
  request: PipelineWorkspaceSaveRequest
): Promise<PipelineWorkspaceResponse> {
  return apiPost<PipelineWorkspaceResponse>(scopedPipelineUrl("/api/pipeline/workspace"), request);
}

export function loadPipelineBuildSchedulesState(
  scopedPipelineUrl: ScopedPipelineUrl,
  signal?: AbortSignal
): Promise<PipelineBuildSchedulesResponse> {
  const path = scopedPipelineUrl("/api/pipeline/schedules");
  return signal
    ? apiGet<PipelineBuildSchedulesResponse>(path, { signal })
    : apiGet<PipelineBuildSchedulesResponse>(path);
}

export function mutatePipelineBuildScheduleState(
  scopedPipelineUrl: ScopedPipelineUrl,
  request: PipelineBuildScheduleMutationRequest
): Promise<PipelineBuildScheduleMutationResponse> {
  return apiPost<PipelineBuildScheduleMutationResponse>(
    scopedPipelineUrl("/api/pipeline/schedules"),
    request
  );
}

export function loadPipelineVersionControlState(
  scopedPipelineUrl: ScopedPipelineUrl
): Promise<PipelineVersionControlResponse> {
  return apiGet<PipelineVersionControlResponse>(scopedPipelineUrl("/api/pipeline/version-control"));
}

export function mutatePipelineVersionControlState(
  scopedPipelineUrl: ScopedPipelineUrl,
  request: PipelineVersionControlMutationRequest
): Promise<PipelineVersionControlMutationResponse> {
  return apiPost<PipelineVersionControlMutationResponse>(
    scopedPipelineUrl("/api/pipeline/version-control"),
    request
  );
}

export function deployPipelineWorkspaceState(
  scopedPipelineUrl: ScopedPipelineUrl,
  workspace: PipelineWorkspaceState,
  scope?: PipelineDeploymentScope,
  expectedResourceUpdatedAt?: string,
  branch?: {
    branchName: string;
    expectedBranchHeadRevisionId: string;
  },
  deploymentRequestId?: string
): Promise<PipelineWorkspaceDeployResponse> {
  return apiPost<PipelineWorkspaceDeployResponse>(scopedPipelineUrl("/api/pipeline/deploy"), {
    ...(expectedResourceUpdatedAt ? { expectedResourceUpdatedAt } : {}),
    ...branch,
    workspace,
    ...(scope ? { scope } : {}),
    ...(deploymentRequestId ? { deploymentRequestId } : {})
  }, {
    suppressAuthRequired: true
  });
}

export function materializePipelineMappingBlueprintState(
  scopedPipelineUrl: ScopedPipelineUrl,
  draftId: string
): Promise<PipelineWorkspaceResponse> {
  return apiPost<PipelineWorkspaceResponse>(scopedPipelineUrl("/api/pipeline/mapping-blueprints/materialize"), { draftId }, {
    suppressAuthRequired: true
  });
}

export function onboardPipelineEventReplaySourceState(
  scopedPipelineUrl: ScopedPipelineUrl,
  request: PipelineEventReplaySourceOnboardRequest
): Promise<PipelineEventReplaySourceOnboardResponse> {
  return apiPost<PipelineEventReplaySourceOnboardResponse>(
    scopedPipelineUrl("/api/pipeline/event-replay-sources/onboard"),
    request,
    { suppressAuthRequired: true }
  );
}

export function requestPipelineEventReplaySourceApprovalState(
  scopedPipelineUrl: ScopedPipelineUrl,
  request: PipelineEventReplaySourceApprovalRequest
): Promise<PipelineEventReplaySourceApprovalResponse> {
  return apiPost<PipelineEventReplaySourceApprovalResponse>(
    scopedPipelineUrl("/api/pipeline/event-replay-sources/approval-requests"),
    request,
    { suppressAuthRequired: true }
  );
}

export function loadPipelineEventReplaySourceGovernanceState(
  scopedPipelineUrl: ScopedPipelineUrl,
  signal?: AbortSignal
): Promise<PipelineEventReplaySourceGovernanceResponse> {
  const path = scopedPipelineUrl("/api/pipeline/event-replay-sources/governance");
  return signal
    ? apiGet<PipelineEventReplaySourceGovernanceResponse>(path, { signal })
    : apiGet<PipelineEventReplaySourceGovernanceResponse>(path);
}
