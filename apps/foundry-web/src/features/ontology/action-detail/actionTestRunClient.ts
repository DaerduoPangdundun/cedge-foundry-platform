import type {
  ActionTestRunEvidenceRecord,
  ActionTestRunExecutionResponse,
  ActionTestRunPlanResponse,
  ActionTestRunRequest
} from "#shared/action-test-runs";
import { apiGet, apiPost } from "../../../shared/api";
import { withProjectResourceQuery } from "../../../shared/project-query";
import type { ActionType } from "../../../shared/types";

export function actionTestRunPlanPath(actionType: ActionType): string | null {
  const projectId = actionType.projectId ?? actionType.projectBinding?.projectId;
  if (!projectId) return null;
  const scopedPath = withProjectResourceQuery(
    `/api/action-types/${encodeURIComponent(actionType.id)}/test-run/plan`,
    projectId,
    actionType.resourceId ?? actionType.projectBinding?.resourceId,
    actionType.resourceType ?? actionType.projectBinding?.resourceType
  );
  return actionType.draftId
    ? `${scopedPath}&draftId=${encodeURIComponent(actionType.draftId)}`
    : scopedPath;
}

export async function planActionTestRun(
  actionType: ActionType,
  request: ActionTestRunRequest,
  signal?: AbortSignal
): Promise<ActionTestRunPlanResponse> {
  const path = actionTestRunPlanPath(actionType);
  if (!path) throw new Error("Action Test Run requires an explicit project scope.");
  return apiPost<ActionTestRunPlanResponse>(path, request, { signal });
}

export async function executeActionTestRun(
  actionType: ActionType,
  request: ActionTestRunRequest,
  signal?: AbortSignal
): Promise<ActionTestRunExecutionResponse> {
  const planPath = actionTestRunPlanPath(actionType);
  if (!planPath) throw new Error("Action Test Run requires an explicit project scope.");
  return apiPost<ActionTestRunExecutionResponse>(
    planPath.replace("/test-run/plan", "/test-run"),
    request,
    { signal }
  );
}

export async function listActionTestRunEvidence(
  actionType: ActionType,
  signal?: AbortSignal
): Promise<ActionTestRunEvidenceRecord[]> {
  const planPath = actionTestRunPlanPath(actionType);
  if (!planPath) throw new Error("Action Test Run evidence requires an explicit project scope.");
  const response = await apiGet<{ records: ActionTestRunEvidenceRecord[] }>(
    planPath.replace("/test-run/plan", "/test-runs"),
    { signal }
  );
  return response.records;
}
