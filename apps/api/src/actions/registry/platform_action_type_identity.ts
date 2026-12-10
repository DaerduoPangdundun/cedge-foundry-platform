import type {ActionTypeDefinition} from "#shared/actions";

/** One scope identity for registry validation, including the supported legacy binding shape. */
export function duplicateActionTypeIdentities(actionTypes: ActionTypeDefinition[]): Array<{ label: string }> {
  const labels = new Map<string, string>();
  const seen = new Set<string>();
  const duplicates = new Map<string, string>();
  for (const actionType of actionTypes) {
    const key = actionTypeIdentityKey(actionType);
    const label = actionTypeIdentityLabel(actionType);
    labels.set(key, label);
    if (seen.has(key)) duplicates.set(key, label);
    seen.add(key);
  }
  return Array.from(duplicates, ([key, label]) => ({ label: label || labels.get(key) || key }));
}

function actionTypeIdentityKey(actionType: ActionTypeDefinition): string {
  const binding = actionType.projectBinding;
  return [
    actionType.id,
    actionType.projectId ?? binding?.projectId ?? "",
    actionType.resourceId ?? binding?.resourceId ?? "",
    actionType.resourceType ?? binding?.resourceType ?? ""
  ].join("\n");
}

function actionTypeIdentityLabel(actionType: ActionTypeDefinition): string {
  const binding = actionType.projectBinding;
  const scope = [
    actionType.projectId ?? binding?.projectId,
    actionType.resourceId ?? binding?.resourceId,
    actionType.resourceType ?? binding?.resourceType
  ].filter(Boolean).join("/");
  return scope ? `${actionType.id} (${scope})` : actionType.id;
}
