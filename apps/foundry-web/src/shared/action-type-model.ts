import type { I18nApi, MessageKey } from "../i18n";
import type { PlatformApplicationsResponse, PlatformApplicationSummary } from "#shared/applications";
import type { ActionType } from "./types";
import { firstDefined } from "./utils";

export function actionName(action: ActionType): string {
  return action.name ?? action.title ?? action.id;
}

export function actionKindLabel(action: ActionType, i18n: I18nApi): string {
  const kind = action.actionKind ?? action.operation;
  const keyByKind: Record<string, MessageKey> = {
    function: "actionKind.function",
    object: "actionKind.object",
    create: "actionKind.create",
    update: "actionKind.update",
    delete: "actionKind.delete",
    workflow: "actionKind.workflow"
  };
  return kind && keyByKind[kind] ? i18n.t(keyByKind[kind]) : kind ?? i18n.t("table.kind");
}

export type ActionTypeSourceKind = "runtime_registry" | "foundry_config_draft" | "foundry_config_published_overlay";

export type ActionTypeSourcePresentation = {
  helpKey: MessageKey;
  labelKey: MessageKey;
  status: string;
};

export function actionTypeSourceKind(actionType: ActionType): ActionTypeSourceKind {
  if (actionType.localDraft) return "foundry_config_draft";
  if (actionType.draftStatus === "published") return "foundry_config_published_overlay";
  return actionType.draftId ? "foundry_config_draft" : "runtime_registry";
}

export function actionTypeSourcePresentation(actionType: ActionType): ActionTypeSourcePresentation {
  const sourceKind = actionTypeSourceKind(actionType);
  if (sourceKind === "runtime_registry") {
    return {
      helpKey: "actionDetail.sourceHelp.runtimeRegistry",
      labelKey: "actionDetail.source.runtimeRegistry",
      status: "ready"
    };
  }
  if (sourceKind === "foundry_config_published_overlay") {
    return {
      helpKey: "actionDetail.sourceHelp.foundryConfigPublishedOverlay",
      labelKey: "actionDetail.source.foundryConfigPublishedOverlay",
      status: "warning"
    };
  }
  return {
    helpKey: "actionDetail.sourceHelp.foundryConfigDraft",
    labelKey: "actionDetail.source.foundryConfigDraft",
    status: "draft"
  };
}

export function actionToolboxes(action: ActionType): string[] {
  return firstDefined(action.toolboxes, action.requiredToolboxes) ?? [];
}

export function actionRequiredContext(action: ActionType): string[] {
  return firstDefined(action.requiredContext, action.objectTypes) ?? action.parameters?.map((parameter) => parameter.id) ?? [];
}

export function actionWriteCapable(action: ActionType): boolean | undefined {
  return action.writeCapable ?? (action.executionMode ? action.executionMode === "executor_v0" : undefined);
}

export function actionDryRunSupported(action: ActionType): boolean | undefined {
  return action.dryRunSupported ?? action.validationRules?.some((rule) => rule.phase === "dry_run");
}

export function actionTypeDependentApplications(
  actionType: ActionType,
  applicationRegistry: PlatformApplicationsResponse | null
): PlatformApplicationSummary[] {
  const projectId = actionType.projectId ?? actionType.projectBinding?.projectId;
  return (applicationRegistry?.apps ?? [])
    .filter((application) => (
      application.status !== "archived"
      && application.references.actionTypes.includes(actionType.id)
      && (!projectId || application.projectId === projectId)
    ))
    .sort((left, right) => (
      (right.updatedAt ?? right.publishedAt).localeCompare(left.updatedAt ?? left.publishedAt)
      || left.title.localeCompare(right.title)
    ));
}
