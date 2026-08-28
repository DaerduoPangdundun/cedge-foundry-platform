import type { ActionTypePreflightResponse } from "#shared/actions";
import { apiGet } from "../../../shared/api";
import { withProjectResourceQuery } from "../../../shared/project-query";
import type { ActionType, Selection } from "../../../shared/types";

export interface ActionPreflightTarget {
  objectTypeId: string;
  objectId: string;
}

export function actionPreflightTargetFromSelection(
  selection: Selection,
  search = typeof window === "undefined" ? "" : window.location.search
): ActionPreflightTarget | null {
  if (selection?.type === "actionType" && isRecord(selection.payload)) {
    const focus = isRecord(selection.payload.operationalFocus) ? selection.payload.operationalFocus : null;
    const target = focus ? actionPreflightTarget(focus.objectTypeId, focus.objectId) : null;
    if (target) return target;
  }
  const params = new URLSearchParams(search);
  return actionPreflightTarget(
    params.get("gothamFocusObjectTypeId"),
    params.get("gothamFocusObjectId")
  );
}

export function actionTypePreflightPath(
  actionType: ActionType,
  target: ActionPreflightTarget | null
): string | null {
  if (!target || actionType.ontology.primaryObjectType !== target.objectTypeId) return null;
  const projectId = actionType.projectId ?? actionType.projectBinding?.projectId;
  if (!projectId) return null;
  const resourceId = actionType.resourceId ?? actionType.projectBinding?.resourceId;
  const resourceType = actionType.resourceType ?? actionType.projectBinding?.resourceType;
  const scopedPath = withProjectResourceQuery(
    `/api/action-types/${encodeURIComponent(actionType.id)}/preflight`,
    projectId,
    resourceId,
    resourceType
  );
  const url = new URL(scopedPath, "http://localhost");
  url.searchParams.set("objectTypeId", target.objectTypeId);
  url.searchParams.set("objectId", target.objectId);
  return `${url.pathname}${url.search}`;
}

export async function loadActionTypePreflight(
  actionType: ActionType,
  target: ActionPreflightTarget,
  signal?: AbortSignal
): Promise<ActionTypePreflightResponse> {
  const path = actionTypePreflightPath(actionType, target);
  if (!path) throw new Error("Action preflight requires a project-scoped target matching the primary object type.");
  return apiGet<ActionTypePreflightResponse>(path, { signal });
}

function actionPreflightTarget(objectTypeId: unknown, objectId: unknown): ActionPreflightTarget | null {
  const normalizedObjectTypeId = typeof objectTypeId === "string" ? objectTypeId.trim() : "";
  const normalizedObjectId = typeof objectId === "string" ? objectId.trim() : "";
  return normalizedObjectTypeId && normalizedObjectId
    ? { objectTypeId: normalizedObjectTypeId, objectId: normalizedObjectId }
    : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
