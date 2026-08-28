import type { useI18n } from "../../../i18n/context";
import {
  logicBlockTechnicalName,
  logicActionBindingLabelKey,
  RUNTIME_DEFAULT_EMBEDDING_FUNCTION_ID,
  type LogicActionBindingKey,
  type LogicActionBindingOption,
  type LogicBlockCategory,
  type LogicBlockOption,
  type LogicInputKey,
  type LogicPreviewRun
} from "./longTurnMemoryLogicDemoModel";

type LongTurnMemoryI18n = ReturnType<typeof useI18n>;

export type LongTurnMemoryLogicBlockGroup = {
  options: LogicBlockOption[];
  section: string;
  sectionKey?: LogicBlockOption["sectionKey"];
};

export type LogicInputProblem = {
  inputKey: LogicInputKey;
  label: string;
  messageKey: "logicProblemInputUnused" | "logicProblemTitleUnused";
};

export function selectVisibleLogicInputOrder(
  logicInputOrder: LogicInputKey[],
  logicMemoryTitleInputAdded: boolean
): LogicInputKey[] {
  return logicInputOrder.filter((input) => input === "memoryText" || logicMemoryTitleInputAdded);
}

export function buildLogicInputProblems({
  logicAssistantAppliedFixes,
  logicInputVariableName,
  logicMemoryTitleInput,
  visibleLogicInputOrder
}: {
  logicAssistantAppliedFixes: Record<LogicInputKey, boolean>;
  logicInputVariableName: string;
  logicMemoryTitleInput: string;
  visibleLogicInputOrder: LogicInputKey[];
}): LogicInputProblem[] {
  return visibleLogicInputOrder.filter((inputKey) => !logicAssistantAppliedFixes[inputKey]).map((inputKey) => {
    const isMemoryText = inputKey === "memoryText";
    return {
      inputKey,
      label: isMemoryText ? logicInputVariableName || "memoryText" : logicMemoryTitleInput || "memoryTitle",
      messageKey: isMemoryText ? "logicProblemInputUnused" : "logicProblemTitleUnused"
    };
  });
}

export function canRunLogicPreview({
  logicMemoryTitleInputAdded,
  logicMemoryTitleRequired,
  logicPreviewMemoryText,
  logicPreviewMemoryTitle
}: {
  logicMemoryTitleInputAdded: boolean;
  logicMemoryTitleRequired: "Required" | "Optional";
  logicPreviewMemoryText: string;
  logicPreviewMemoryTitle: string;
}): boolean {
  return Boolean(
    logicPreviewMemoryText.trim()
    && (!logicMemoryTitleInputAdded || logicPreviewMemoryTitle.trim() || logicMemoryTitleRequired === "Optional")
  );
}

export function logicActionBindingLabel(key: LogicActionBindingKey, i18n: LongTurnMemoryI18n): string {
  return i18n.t(logicActionBindingLabelKey(key));
}

export function logicActionBindingOptions({
  bindingKey,
  embeddingOutputReference,
  i18n,
  logicInputVariableName,
  logicMemoryTitleInput,
  logicMemoryTitleInputAdded,
  logicSelectedFunctionBlock
}: {
  bindingKey: LogicActionBindingKey;
  embeddingOutputReference: string;
  i18n: LongTurnMemoryI18n;
  logicInputVariableName: string;
  logicMemoryTitleInput: string;
  logicMemoryTitleInputAdded: boolean;
  logicSelectedFunctionBlock: LogicBlockOption | null;
}): LogicActionBindingOption[] {
  if (bindingKey === "embedding") {
    return [
      ...(embeddingOutputReference ? [{
        icon: "array" as const,
        id: "embedding-output",
        label: `${logicSelectedFunctionBlock ? logicBlockTechnicalName(logicSelectedFunctionBlock) : RUNTIME_DEFAULT_EMBEDDING_FUNCTION_ID}.embeddings`,
        value: embeddingOutputReference
      }] : []),
      {
        icon: "array" as const,
        id: "array-flatten",
        label: "Array flatten",
        value: "Array flatten"
      }
    ];
  }
  return [{
    icon: "annotation" as const,
    id: bindingKey,
    label: bindingKey === "memoryText"
      ? logicInputVariableName || "memoryText"
      : logicMemoryTitleInputAdded ? logicMemoryTitleInput : "memoryTitle",
    value: bindingKey === "memoryText"
      ? logicInputVariableName || "memoryText"
      : logicMemoryTitleInputAdded ? logicMemoryTitleInput : "memoryTitle"
  }, {
    icon: "function" as const,
    id: "manual",
    label: i18n.t("aipControl.longTurnMemory.logicExpressionManualValue"),
    value: ""
  }];
}

export function filterLogicBlockOptions(
  options: LogicBlockOption[],
  category: LogicBlockCategory,
  search: string
): LogicBlockOption[] {
  return options.filter((option) => {
    const categoryMatches = category === "all" || option.category === category;
    const query = search.trim().toLowerCase();
    const queryTokens = query.split(/\s+/).filter(Boolean);
    const haystack = [
      option.id,
      option.title,
      option.titleKey,
      option.section,
      option.sectionKey,
      option.category,
      option.technicalName
    ].filter(Boolean).join(" ").toLowerCase();
    const queryMatches = !queryTokens.length
      || queryTokens.every((token) => haystack.includes(token))
      || (query.includes("ada") && (option.category === "function" || option.id.includes("rule-metadata") || option.id.includes("edit-rule")));
    return categoryMatches && queryMatches;
  });
}

export function groupLogicBlockOptions(options: LogicBlockOption[]): LongTurnMemoryLogicBlockGroup[] {
  return options.reduce<LongTurnMemoryLogicBlockGroup[]>((groups, option) => {
    const existingGroup = groups.find((group) => group.section === option.section);
    if (existingGroup) {
      existingGroup.options.push(option);
    } else {
      groups.push({ section: option.section, sectionKey: option.sectionKey, options: [option] });
    }
    return groups;
  }, []);
}

export function selectLogicBlockDetailOption(
  logicBlockPreviewOption: LogicBlockOption | null,
  filteredLogicBlockOptions: LogicBlockOption[]
): LogicBlockOption | null {
  return logicBlockPreviewOption && filteredLogicBlockOptions.some((option) => option.id === logicBlockPreviewOption.id)
    ? logicBlockPreviewOption
    : null;
}

export function buildLogicActionTypeApiName(logicActionTypeTitle: string): string {
  return logicActionTypeTitle
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "create-and-embed-agent-memory";
}

export function appendLogicPreviewRun(
  runs: LogicPreviewRun[],
  nextRun: LogicPreviewRun,
  limit = 3
): LogicPreviewRun[] {
  return [nextRun, ...runs].slice(0, limit);
}

export function logicExpressionLabel({
  inputKey,
  logicInputVariableName,
  logicMemoryTitleInput
}: {
  inputKey: LogicInputKey;
  logicInputVariableName: string;
  logicMemoryTitleInput: string;
}): string {
  return inputKey === "memoryText" ? logicInputVariableName || "memoryText" : logicMemoryTitleInput || "memoryTitle";
}

export function moveLogicInputOrder(
  order: LogicInputKey[],
  input: LogicInputKey,
  logicMemoryTitleInputAdded: boolean
): LogicInputKey[] {
  const visibleOrder = order.filter((candidate) => candidate === "memoryText" || logicMemoryTitleInputAdded);
  const visibleIndex = visibleOrder.indexOf(input);
  if (visibleIndex < 0 || visibleOrder.length < 2) {
    return order;
  }
  const swapWith = visibleOrder[visibleIndex === 0 ? 1 : visibleIndex - 1];
  return order.map((candidate) => {
    if (candidate === input) {
      return swapWith;
    }
    if (candidate === swapWith) {
      return input;
    }
    return candidate;
  });
}

export function isLogicFunctionBlock(option: LogicBlockOption): boolean {
  return option.technicalName === RUNTIME_DEFAULT_EMBEDDING_FUNCTION_ID
    || option.id.includes("text-embedding")
    || option.id.includes("semantic-search-function");
}

export function logicInsertedBlockExpression(option: LogicBlockOption): string {
  return option.id === "create-agent-memory" ? "memoryText, memoryTitle" : "memoryText";
}

export function logicActionBindingsForInsertedBlock({
  bindings,
  embeddingOutputReference,
  logicInputVariableName,
  logicMemoryTitleInput,
  logicMemoryTitleInputAdded
}: {
  bindings: Record<LogicActionBindingKey, string>;
  embeddingOutputReference: string;
  logicInputVariableName: string;
  logicMemoryTitleInput: string;
  logicMemoryTitleInputAdded: boolean;
}): Record<LogicActionBindingKey, string> {
  return {
    ...bindings,
    memoryText: logicInputVariableName || "memoryText",
    embedding: bindings.embedding || embeddingOutputReference,
    memoryTitle: logicMemoryTitleInputAdded ? logicMemoryTitleInput : "memoryTitle"
  };
}
