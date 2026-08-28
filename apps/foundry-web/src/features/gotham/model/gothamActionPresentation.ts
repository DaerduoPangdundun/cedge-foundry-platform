import type { PlatformOperationalApplicationDecisionAction } from "#shared/applications";

type GothamActionIdentity = Pick<PlatformOperationalApplicationDecisionAction, "actionTypeId" | "label">;

export function gothamActionDisplayLabel(
  actions: readonly GothamActionIdentity[],
  actionTypeId: string
): string {
  const normalizedActionTypeId = actionTypeId.trim();
  if (!normalizedActionTypeId) return actionTypeId;
  const action = actions.find((candidate) => candidate.actionTypeId === normalizedActionTypeId);
  const label = action?.label.trim();
  return label || normalizedActionTypeId;
}
