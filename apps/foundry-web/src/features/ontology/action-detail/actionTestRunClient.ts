import type {
  ActionTestRunEvidenceListResponse,
  ActionTestRunExecutionResponse,
  ActionTestRunPlanResponse,
  ActionTestRunRequest
} from "#shared/action-test-runs";
import { apiGet, apiPost } from "../../../shared/api";
import { withProjectResourceQuery } from "../../../shared/project-query";
import type { ActionType } from "../../../shared/types";

export function actionTestRunPlanPath(actionType: ActionType, branchId?: string): string | null {
  if (actionType.localDraft && !actionType.draftId) return null;
  const projectId = actionType.projectId?.trim() || actionType.projectBinding?.projectId?.trim();
  if (!projectId) return null;
  const scopedPath = withProjectResourceQuery(
    `/api/action-types/${encodeURIComponent(actionType.id)}/test-run/plan`,
    projectId,
    actionType.resourceId ?? actionType.projectBinding?.resourceId,
    actionType.resourceType ?? actionType.projectBinding?.resourceType,
    branchId
  );
  const draftId = actionType.draftStatus === "published" ? undefined : actionType.draftId;
  return draftId
    ? `${scopedPath}&draftId=${encodeURIComponent(draftId)}`
    : scopedPath;
}

export async function planActionTestRun(
  planPath: string,
  request: ActionTestRunRequest,
  signal?: AbortSignal
): Promise<ActionTestRunPlanResponse> {
  return apiPost<ActionTestRunPlanResponse>(planPath, request, { signal });
}

export async function executeActionTestRun(
  planPath: string,
  request: ActionTestRunRequest,
  signal?: AbortSignal
): Promise<ActionTestRunExecutionResponse> {
  return apiPost<ActionTestRunExecutionResponse>(
    planPath.replace("/test-run/plan", "/test-run"),
    request,
    { signal }
  );
}

export async function listActionTestRunEvidence(
  planPath: string,
  signal?: AbortSignal
): Promise<ActionTestRunEvidenceListResponse> {
  return apiGet<ActionTestRunEvidenceListResponse>(
    planPath.replace("/test-run/plan", "/test-runs"),
    { signal }
  );
}
