import type { WorkshopEventBinding, WorkshopEventEffect, WorkshopVariableSettings, WorkshopVariableType } from "#shared/workshop";
import { widgetPalette } from "./workshopConfig";
import type { I18nApi, MessageKey } from "../../i18n";

const variableTypeMessageKeys: Partial<Record<WorkshopVariableType["kind"], MessageKey>> = {
  string: "workshop.documentSearch.type.string",
  array: "workshop.documentSearch.type.array",
  object_set: "workshop.objectList.objectSet",
  object_set_filter: "workshop.map.objectSetFilter",
};

const operationalRoleMessageKeys: Record<NonNullable<WorkshopVariableSettings["operationalRole"]>, MessageKey> = {
  context: "workshop.operationalRole.context",
  event: "workshop.operationalRole.event",
  risk: "workshop.operationalRole.risk",
  focus: "workshop.operationalRole.focus",
  evidence: "workshop.operationalRole.evidence",
  decision: "workshop.operationalRole.decision",
};

export function workshopWidgetLabel(kind: string, i18n: I18nApi): string {
  const definition = widgetPalette.find((candidate) => candidate.id === kind);
  return definition ? i18n.t(definition.labelKey) : humanizeWorkshopKind(kind);
}

export function workshopVariableTypeLabel(kind: WorkshopVariableType["kind"] | string, i18n: I18nApi): string {
  const key = variableTypeMessageKeys[kind as WorkshopVariableType["kind"]];
  return key ? i18n.t(key) : humanizeWorkshopKind(kind);
}

export function workshopOperationalRoleLabel(
  role: WorkshopVariableSettings["operationalRole"] | string | undefined,
  i18n: I18nApi,
): string {
  const key = role ? operationalRoleMessageKeys[role as NonNullable<WorkshopVariableSettings["operationalRole"]>] : undefined;
  return key ? i18n.t(key) : i18n.t("workshop.unspecified");
}

export function workshopEventTriggerLabel(kind: WorkshopEventBinding["trigger"]["kind"] | string, i18n: I18nApi): string {
  if (kind === "module_load") return i18n.t("workshop.eventModuleLoad");
  if (kind === "widget") return i18n.t("workshop.eventWidget");
  if (kind === "variable_change") return i18n.t("workshop.eventVariableChange");
  if (kind === "overlay_close") return i18n.t("workshop.eventOverlayClose");
  return humanizeWorkshopKind(kind);
}

export function workshopEventEffectLabel(kind: WorkshopEventEffect["kind"] | string, i18n: I18nApi): string {
  if (kind === "set_variable") return i18n.t("workshop.effectSetVariable");
  if (kind === "reset_variable") return i18n.t("workshop.effectResetVariable");
  if (kind === "recompute_variable") return i18n.t("workshop.effectRecomputeVariable");
  if (kind === "navigate_page") return i18n.t("workshop.effectNavigatePage");
  if (kind === "set_overlay_visibility") return i18n.t("workshop.effectSetOverlayVisibility");
  if (kind === "refresh_data") return i18n.t("workshop.effectRefreshData");
  if (kind === "execute_action") return i18n.t("workshop.effectExecuteAction");
  if (kind === "open_resource") return i18n.t("workshop.effectOpenResource");
  if (kind === "open_workshop_module") return i18n.t("workshop.effectOpenWorkshopModule");
  return humanizeWorkshopKind(kind);
}

function humanizeWorkshopKind(kind: string): string {
  return kind
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim()
    .replace(/^./, (first) => first.toUpperCase());
}
