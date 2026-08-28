import type { LogicDraftRecord, LogicFunctionDefinition, LogicRunProblem } from "../../../shared/types";
import { normalizeConditionActionBranchPlacements } from "./action-block-model";
import { normalizeLogicLlmModel, normalizeLogicOutputStructFields, normalizeLogicOutputType } from "./logic-models";
import type { LogicDraftBuilderConfig } from "./logic-models";
import { runInputDraftsFromDefinition } from "./logic-run-utils";

export type LogicDraftSnapshot = {
  version: 1;
  draftId?: string;
  definitionId: string;
  savedAt: string;
  definition: LogicFunctionDefinition;
  draftConfig: LogicDraftBuilderConfig;
  inputDrafts: Record<string, string>;
  validationProblems: LogicRunProblem[];
};

export function draftBuilderConfigFromRecord(
  config: unknown,
  baseConfig: LogicDraftBuilderConfig,
  modelOptions: readonly string[] = []
): LogicDraftBuilderConfig {
  if (!config || typeof config !== "object") return baseConfig;
  const record = config as Partial<LogicDraftBuilderConfig>;
  if (
    typeof record.systemPrompt !== "string" ||
    typeof record.taskPrompt !== "string" ||
    typeof record.model !== "string" ||
    typeof record.evidenceToolEnabled !== "boolean"
  ) {
    return baseConfig;
  }
  const normalized: LogicDraftBuilderConfig = {
    systemPrompt: record.systemPrompt,
    taskPrompt: record.taskPrompt,
    model: normalizeLogicLlmModel(record.model, modelOptions),
    outputType: normalizeLogicOutputType(record.outputType),
    evidenceToolEnabled: record.evidenceToolEnabled
  };
  if (typeof record.outputTypeMenuItemId === "string") {
    normalized.outputTypeMenuItemId = record.outputTypeMenuItemId;
  }
  const outputStructFields = normalizeLogicOutputStructFields(record.outputStructFields);
  if (outputStructFields.length) {
    normalized.outputStructFields = outputStructFields;
  }
  if (typeof record.llmTemperature === "number" && Number.isFinite(record.llmTemperature)) {
    normalized.llmTemperature = record.llmTemperature;
  }
  if (typeof record.llmMaxTokens === "number" && Number.isInteger(record.llmMaxTokens)) {
    normalized.llmMaxTokens = record.llmMaxTokens;
  }
  if (record.llmThinkingMode === "enabled" || record.llmThinkingMode === "disabled") {
    normalized.llmThinkingMode = record.llmThinkingMode;
  }
  return normalized;
}

export function draftSnapshotFromRecord(draft: LogicDraftRecord, draftConfig: LogicDraftBuilderConfig): LogicDraftSnapshot {
  return {
    version: 1,
    draftId: draft.draftId,
    definitionId: draft.definition.id,
    savedAt: draft.updatedAt,
    definition: draft.definition,
    draftConfig,
    inputDrafts: draft.inputDrafts ?? {},
    validationProblems: draft.validationProblems
  };
}

export function draftRunInputDraftsFromDefinition(
  definition: LogicFunctionDefinition,
  savedSnapshot: LogicDraftSnapshot | null = null
): Record<string, string> {
  if (savedSnapshot?.definitionId === definition.id) {
    return {
      ...runInputDraftsFromDefinition(definition),
      ...savedSnapshot.inputDrafts
    };
  }
  const drafts = runInputDraftsFromDefinition(definition);
  for (const input of definition.inputs) {
    if (input.type === "object" && input.objectTypeId) {
      drafts[input.id] = "";
    }
  }
  return drafts;
}

export function normalizeLogicBuilderDraftRecord(draft: LogicDraftRecord): LogicDraftRecord {
  const definition = normalizeConditionActionBranchPlacements(draft.definition);
  return definition === draft.definition ? draft : {
    ...draft,
    title: definition.title,
    definition
  };
}
