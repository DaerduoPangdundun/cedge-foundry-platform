import type { useI18n } from "../../../i18n/context";
import { compactDateTimeLabel } from "../shared/utils";
import {
  AGENT_MEMORY_LOGIC_BLOCK_OPTIONS,
  logicBlockTechnicalName,
  type LogicActionBindingKey,
  type LogicActionBindingOption,
  type LogicBlockCategory,
  type LogicBlockOption,
  type LogicInputKey,
  type LogicPreviewRun
} from "./longTurnMemoryLogicDemoModel";
import {
  buildLogicActionTypeApiName,
  buildLogicInputProblems,
  canRunLogicPreview,
  filterLogicBlockOptions,
  groupLogicBlockOptions,
  logicActionBindingOptions,
  selectLogicBlockDetailOption,
  selectVisibleLogicInputOrder
} from "./longTurnMemoryLogicDerivedState";

type LongTurnMemoryI18n = ReturnType<typeof useI18n>;

export type LongTurnMemoryLogicWorkspaceModelOptions = {
  i18n: LongTurnMemoryI18n;
  logicActionTypeName: string;
  logicAssistantAppliedFixes: Record<LogicInputKey, boolean>;
  logicBlockCategory: LogicBlockCategory;
  logicBlockPreviewOption: LogicBlockOption | null;
  logicBlockSearch: string;
  logicDebuggerVisible: boolean;
  logicInputOrder: LogicInputKey[];
  logicInputVariableName: string;
  logicInsertedBlock: LogicBlockOption | null;
  logicMemoryTitleInput: string;
  logicMemoryTitleInputAdded: boolean;
  logicMemoryTitleRequired: "Required" | "Optional";
  logicPreviewMemoryText: string;
  logicPreviewMemoryTitle: string;
  logicPreviewOutputValue: string;
  logicPreviewRuns: LogicPreviewRun[];
  logicPublishedAt: string | null;
  logicSelectedFunctionBlock: LogicBlockOption | null;
};

export function buildLongTurnMemoryLogicWorkspaceModel({
  i18n,
  logicActionTypeName,
  logicAssistantAppliedFixes,
  logicBlockCategory,
  logicBlockPreviewOption,
  logicBlockSearch,
  logicDebuggerVisible,
  logicInputOrder,
  logicInputVariableName,
  logicInsertedBlock,
  logicMemoryTitleInput,
  logicMemoryTitleInputAdded,
  logicMemoryTitleRequired,
  logicPreviewMemoryText,
  logicPreviewMemoryTitle,
  logicPreviewOutputValue,
  logicPreviewRuns,
  logicPublishedAt,
  logicSelectedFunctionBlock
}: LongTurnMemoryLogicWorkspaceModelOptions) {
  const latestLogicPreviewRun = logicPreviewRuns[0];
  const visibleLogicInputOrder = selectVisibleLogicInputOrder(logicInputOrder, logicMemoryTitleInputAdded);
  const logicInputProblems = buildLogicInputProblems({
    logicAssistantAppliedFixes,
    logicInputVariableName,
    logicMemoryTitleInput,
    visibleLogicInputOrder
  });
  const logicPreviewCanRun = canRunLogicPreview({
    logicMemoryTitleInputAdded,
    logicMemoryTitleRequired,
    logicPreviewMemoryText,
    logicPreviewMemoryTitle
  });
  const logicPreviewIssueCount = logicInputProblems.length;
  const logicPreviewOutput = logicPreviewOutputValue || latestLogicPreviewRun?.output || i18n.t("aipControl.longTurnMemory.noValueSet");
  const logicDebuggerOpen = logicDebuggerVisible && Boolean(logicPreviewOutputValue || latestLogicPreviewRun);
  const logicPreviewJsonOutput = logicPreviewOutputValue || latestLogicPreviewRun?.output || "";
  const filteredLogicBlockOptions = filterLogicBlockOptions(AGENT_MEMORY_LOGIC_BLOCK_OPTIONS, logicBlockCategory, logicBlockSearch);
  const groupedLogicBlockOptions = groupLogicBlockOptions(filteredLogicBlockOptions);
  const logicBlockDetailOption = selectLogicBlockDetailOption(logicBlockPreviewOption, filteredLogicBlockOptions);
  const logicOutputBlock = logicSelectedFunctionBlock || logicInsertedBlock;
  const embeddingOutputReference = logicSelectedFunctionBlock ? `${logicBlockTechnicalName(logicSelectedFunctionBlock)}.embeddings` : "";
  const createAgentMemorySelected = logicInsertedBlock?.id === "create-agent-memory";
  const logicPublishedTimeLabel = logicPublishedAt ? compactDateTimeLabel(logicPublishedAt) : "";
  const logicActionTypeTitle = logicActionTypeName.trim() || i18n.t("aipControl.longTurnMemory.createAndEmbedAgentMemory");
  const logicActionTypeApiName = buildLogicActionTypeApiName(logicActionTypeTitle);
  const actionBindingOptionsByKey: Record<LogicActionBindingKey, LogicActionBindingOption[]> = {
    memoryText: logicActionBindingOptions({
      bindingKey: "memoryText",
      embeddingOutputReference,
      i18n,
      logicInputVariableName,
      logicMemoryTitleInput,
      logicMemoryTitleInputAdded,
      logicSelectedFunctionBlock
    }),
    embedding: logicActionBindingOptions({
      bindingKey: "embedding",
      embeddingOutputReference,
      i18n,
      logicInputVariableName,
      logicMemoryTitleInput,
      logicMemoryTitleInputAdded,
      logicSelectedFunctionBlock
    }),
    memoryTitle: logicActionBindingOptions({
      bindingKey: "memoryTitle",
      embeddingOutputReference,
      i18n,
      logicInputVariableName,
      logicMemoryTitleInput,
      logicMemoryTitleInputAdded,
      logicSelectedFunctionBlock
    })
  };

  return {
    actionBindingOptionsByKey,
    createAgentMemorySelected,
    embeddingOutputReference,
    groupedLogicBlockOptions,
    latestLogicPreviewRun,
    logicActionTypeApiName,
    logicActionTypeTitle,
    logicBlockDetailOption,
    logicDebuggerOpen,
    logicInputProblems,
    logicOutputBlock,
    logicPreviewCanRun,
    logicPreviewIssueCount,
    logicPreviewJsonOutput,
    logicPreviewOutput,
    logicPublishedTimeLabel,
    visibleLogicInputOrder
  };
}
