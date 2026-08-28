import type { ActionTypeDefinition } from "#shared/actions";
import type { PlatformActionRegistryValidationIssue } from "./platform_action_registry_validation.js";

export function validatePlatformActionBranching(
  actionType: ActionTypeDefinition
): PlatformActionRegistryValidationIssue[] {
  const issues: PlatformActionRegistryValidationIssue[] = [];
  if (
    actionType.branching?.webhooks === "enabled"
    && !actionType.effects.some((effect) => effect.kind === "webhook")
  ) {
    issues.push(branchingIssue(
      actionType,
      "webhooks",
      `ActionType ${actionType.id} enables branch webhooks but has no webhook effect.`
    ));
  }
  if (
    actionType.branching?.functionsWithExternalCalls === "enabled"
    && !actionType.effects.some((effect) =>
      effect.kind === "function" && effect.function?.externalCalls !== false
    )
  ) {
    issues.push(branchingIssue(
      actionType,
      "functionsWithExternalCalls",
      `ActionType ${actionType.id} enables external Function calls on branches but has no Function requiring that override.`
    ));
  }
  if (
    actionType.branching?.notifications !== undefined
    && actionType.branching.notifications !== "disabled"
    && !actionType.effects.some((effect) => effect.kind === "notify")
  ) {
    issues.push(branchingIssue(
      actionType,
      "notifications",
      `ActionType ${actionType.id} enables branch notifications but has no notification effect.`
    ));
  }
  return issues;
}
function branchingIssue(
  actionType: ActionTypeDefinition,
  value: string,
  message: string
): PlatformActionRegistryValidationIssue {
  return {
    severity: "warning",
    field: "branching",
    value,
    actionTypeId: actionType.id,
    message
  };
}
