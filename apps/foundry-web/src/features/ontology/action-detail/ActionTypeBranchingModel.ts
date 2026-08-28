import type { ActionBranchingPolicy } from "#shared/actions";
import type { ActionType } from "../../../shared/types";

export type GovernedActionBranchingPolicy = Required<ActionBranchingPolicy>;

export interface ActionBranchingCapabilities {
  webhooks: number;
  notifications: number;
  functionsWithExternalCalls: number;
  functionsWithUnknownExternalCalls: number;
  schedules: number;
}
export const DEFAULT_ACTION_BRANCHING_POLICY: GovernedActionBranchingPolicy = {
  webhooks: "disabled",
  functionsWithExternalCalls: "blocked",
  notifications: "disabled"
};

export function editableActionBranchingPolicy(actionType: ActionType): GovernedActionBranchingPolicy {
  return {
    webhooks: actionType.branching?.webhooks === "enabled" ? "enabled" : "disabled",
    functionsWithExternalCalls: actionType.branching?.functionsWithExternalCalls === "enabled"
      ? "enabled"
      : "blocked",
    notifications: actionType.branching?.notifications === "branch_owner"
      || actionType.branching?.notifications === "default_recipients"
      ? actionType.branching.notifications
      : "disabled"
  };
}

export function actionBranchingCapabilities(actionType: ActionType): ActionBranchingCapabilities {
  const effects = actionType.effects ?? [];
  return {
    webhooks: effects.filter((effect) => effect.kind === "webhook").length,
    notifications: effects.filter((effect) => effect.kind === "notify").length,
    functionsWithExternalCalls: effects.filter((effect) =>
      effect.kind === "function" && effect.function?.externalCalls === true
    ).length,
    functionsWithUnknownExternalCalls: effects.filter((effect) =>
      effect.kind === "function" && effect.function?.externalCalls !== false
        && effect.function?.externalCalls !== true
    ).length,
    schedules: effects.filter((effect) => effect.kind === "schedule").length
  };
}

export function actionBranchingHasExternalRisk(policy: GovernedActionBranchingPolicy): boolean {
  return policy.webhooks === "enabled"
    || policy.functionsWithExternalCalls === "enabled"
    || policy.notifications === "default_recipients";
}
