import type { MessageKey } from "../../../../../i18n";
import type { LogicDraftBuilderConfig } from "../../logic-models";

export type LogicBlockToolId = "test" | "swap" | "run" | "visibility" | "copy" | "disabled" | "collapse" | "remove";

export type LogicBlockToolState = {
  collapsed: boolean;
  disabled: boolean;
  hidden: boolean;
  removed: boolean;
  swapped: boolean;
};

export type LogicBlockToolSpec = {
  icon: string;
  id: LogicBlockToolId;
  labelKey: MessageKey;
  pressed?: boolean;
  toggle?: boolean;
};

export type LogicBlockToolResult = {
  copySummary?: boolean;
  runPreview?: boolean;
  state: LogicBlockToolState;
  testBlock?: boolean;
  noticeKey: MessageKey;
};

export type CanvasFieldModel = {
  icon?: string;
  labelKey: MessageKey;
  placeholder: string;
  prefix?: string;
  stepped?: boolean;
};

export type TranslateMessage = (key: MessageKey) => string;

export const initialBlockToolState: LogicBlockToolState = {
  collapsed: false,
  disabled: false,
  hidden: false,
  removed: false,
  swapped: false
};

export function applyLogicBlockTool(state: LogicBlockToolState, tool: LogicBlockToolId): LogicBlockToolResult {
  if (tool === "test") {
    return { state, noticeKey: "logic.blockToolTested", testBlock: true };
  }
  if (tool === "run") {
    return { state, noticeKey: "logic.blockToolRunQueued", runPreview: true };
  }
  if (tool === "copy") {
    return { state, noticeKey: "logic.blockToolCopied", copySummary: true };
  }
  if (tool === "swap") {
    return {
      state: { ...state, swapped: !state.swapped },
      noticeKey: "logic.blockToolLayoutSwitched"
    };
  }
  if (tool === "visibility") {
    const hidden = !state.hidden;
    return {
      state: { ...state, hidden },
      noticeKey: hidden ? "logic.blockToolHidden" : "logic.blockToolVisible"
    };
  }
  if (tool === "disabled") {
    const disabled = !state.disabled;
    return {
      state: { ...state, disabled },
      noticeKey: disabled ? "logic.blockToolDisabled" : "logic.blockToolEnabled"
    };
  }
  if (tool === "collapse") {
    const collapsed = !state.collapsed;
    return {
      state: { ...state, collapsed },
      noticeKey: collapsed ? "logic.blockToolCollapsed" : "logic.blockToolExpanded"
    };
  }
  return {
    state: { ...state, removed: true },
    noticeKey: "logic.blockToolRemoved"
  };
}

export function restoreLogicBlock(state: LogicBlockToolState): LogicBlockToolResult {
  return {
    state: { ...state, removed: false },
    noticeKey: "logic.blockToolRestored"
  };
}

export function logicBlockStateClassName(state: LogicBlockToolState) {
  return [
    state.collapsed ? "is-collapsed" : null,
    state.disabled ? "is-disabled" : null,
    state.hidden ? "is-hidden" : null,
    state.swapped ? "is-swapped" : null
  ].filter(Boolean).join(" ");
}

export function buildLogicBlockToolSpecs(state: LogicBlockToolState, includeCollapse = false): LogicBlockToolSpec[] {
  const tools: LogicBlockToolSpec[] = [
    { id: "test", icon: "lab-test", labelKey: "logic.blockToolTest" },
    { id: "swap", icon: "swap-horizontal", labelKey: "logic.blockToolSwap", pressed: state.swapped, toggle: true },
    { id: "run", icon: "play", labelKey: "logic.blockToolRun" },
    {
      id: "visibility",
      icon: state.hidden ? "eye-open" : "eye-off",
      labelKey: state.hidden ? "logic.blockToolShow" : "logic.blockToolHide",
      pressed: state.hidden,
      toggle: true
    },
    { id: "copy", icon: "duplicate", labelKey: "logic.blockToolCopy" },
    {
      id: "disabled",
      icon: state.disabled ? "tick-circle" : "disable",
      labelKey: state.disabled ? "logic.blockToolEnable" : "logic.blockToolDisable",
      pressed: state.disabled,
      toggle: true
    }
  ];
  if (includeCollapse) {
    tools.push({
      id: "collapse",
      icon: state.collapsed ? "chevron-down" : "chevron-up",
      labelKey: state.collapsed ? "logic.blockToolExpand" : "logic.blockToolCollapse",
      pressed: state.collapsed,
      toggle: true
    });
  }
  tools.push({ id: "remove", icon: "cross", labelKey: "logic.blockToolRemove" });
  return tools;
}

export function buildSemanticSearchFields(configured: boolean, t: TranslateMessage, objectSetLabel = t("logic.projectObjects")): CanvasFieldModel[] {
  return [
    {
      icon: "cube",
      labelKey: "logic.objectSet",
      placeholder: configured ? objectSetLabel : t("logic.selectVariable")
    },
    {
      labelKey: "logic.propertyToSearch",
      placeholder: configured ? t("logic.embedding") : t("logic.selectObjectSet")
    },
    {
      icon: "citation",
      labelKey: "logic.numberReturnedObjects",
      placeholder: configured ? "10" : t("logic.selectVariableOrValue"),
      prefix: configured ? t("logic.integer") : undefined,
      stepped: configured
    },
    {
      icon: "citation",
      labelKey: "logic.query",
      placeholder: configured ? "reportText" : t("logic.selectVariableOrValue")
    }
  ];
}

export function buildFormattedSearchOutputFields(t: TranslateMessage): CanvasFieldModel[] {
  return [
    { icon: "citation", labelKey: "logic.extractedText", placeholder: t("logic.extractedText") },
    {
      icon: "citation",
      labelKey: "logic.maximumNumberObjects",
      placeholder: "10",
      prefix: t("logic.integer"),
      stepped: true
    },
    { icon: "citation", labelKey: "logic.separator", placeholder: t("logic.newLineCharacter") }
  ];
}

export function buildSemanticSearchSummary(configured: boolean, t: TranslateMessage, objectSetLabel = t("logic.projectObjects")) {
  const blockLabel = t("logic.semanticSearch");
  return [
    blockLabel,
    `${t("logic.objectSet")}: ${configured ? objectSetLabel : t("logic.selectVariable")}`,
    `${t("logic.propertyToSearch")}: ${configured ? t("logic.embedding") : t("logic.selectObjectSet")}`,
    `${t("logic.numberReturnedObjects")}: ${configured ? "10" : t("logic.selectVariableOrValue")}`,
    `${t("logic.query")}: ${configured ? "reportText" : t("logic.selectVariableOrValue")}`
  ].join("\n");
}

export function buildFormattedSearchOutputSummary(t: TranslateMessage) {
  const blockLabel = t("logic.findRelevantPartsFormatted");
  return [
    blockLabel,
    `${t("logic.includeObjectSetRid")}: ${t("logic.noValueSet")}`,
    `${t("logic.extractedText")}: ${t("logic.extractedText")}`,
    `${t("logic.maximumNumberObjects")}: 10`,
    `${t("logic.separator")}: ${t("logic.newLineCharacter")}`
  ].join("\n");
}

export function buildUseLlmSummary(
  config: LogicDraftBuilderConfig,
  blockLabel: string,
  t: TranslateMessage,
  systemPromptFallback = t("logic.noValueSet")
) {
  const systemPromptSummary = config.systemPrompt.trim() || systemPromptFallback;
  return [
    blockLabel,
    `${t("logic.systemPrompt")}: ${systemPromptSummary}`,
    `${t("logic.tools")}: ${config.evidenceToolEnabled ? "search.evidence" : t("logic.noValueSet")}`,
    `${t("logic.taskPrompt")}: ${config.taskPrompt.trim() || t("logic.noValueSet")}`,
    `${t("logic.model")}: ${config.model}`
  ].join("\n");
}
