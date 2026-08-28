import type { I18nApi, MessageKey } from "../../i18n";
import type { LocalizedText, LogicFunctionDefinition, LogicParameterDefinition, LogicStructFieldDefinition, LogicValueType } from "../../shared/types";
import {
  DEFAULT_LOGIC_LLM_MODEL,
  DEFAULT_LOGIC_OUTPUT_TYPE,
  effectiveLogicLlmModelOptions,
  normalizeLogicLlmModel,
  normalizeLogicOutputStructFields,
  normalizeLogicOutputType
} from "./builder/logic-models";
import type { LogicOutputStructField } from "./builder/logic-models";
import { logicDisplayText } from "./shared/logic-format";

export type LogicFeatureTone = "builder" | "ai" | "embed";
export type LogicMode = "home" | "builder";
export type LogicBuilderStage = "initial" | "semanticSearch" | "useLlm";
export type LogicDraftBuilderConfig = {
  systemPrompt: string;
  taskPrompt: string;
  model: string;
  llmTemperature?: number;
  llmMaxTokens?: number;
  llmThinkingMode?: "enabled" | "disabled";
  outputType: LogicValueType;
  outputTypeMenuItemId?: string;
  outputStructFields?: LogicOutputStructField[];
  evidenceToolEnabled: boolean;
};

export const FORMATTED_HANDBOOK_CONTEXT_BLOCK_ID = "format-semantic-search-results";
export const FORMATTED_HANDBOOK_CONTEXT_OUTPUT_ID = "formattedHandbookContext";

export const logicFeatures: Array<{
  tone: LogicFeatureTone;
  titleKey: "logic.featureNoCodeTitle" | "logic.featureAiTitle" | "logic.featureEmbedTitle";
  descriptionKey: "logic.featureNoCodeDescription" | "logic.featureAiDescription" | "logic.featureEmbedDescription";
}> = [
  {
    tone: "builder",
    titleKey: "logic.featureNoCodeTitle",
    descriptionKey: "logic.featureNoCodeDescription"
  },
  {
    tone: "ai",
    titleKey: "logic.featureAiTitle",
    descriptionKey: "logic.featureAiDescription"
  },
  {
    tone: "embed",
    titleKey: "logic.featureEmbedTitle",
    descriptionKey: "logic.featureEmbedDescription"
  }
];

export const draftLogicFunctionDefinition: LogicFunctionDefinition = {
  id: "logic.draft",
  title: "logic.draftUntitledTitle",
  description: "logic.draftUntitledDescription",
  version: "0.1.0",
  status: "draft",
  inputs: [],
  outputs: [],
  blocks: [],
  toolBindings: [],
  actionBindings: [],
  ontologyBinding: {
    objectTypeIds: [],
    readPolicy: "current_user"
  },
  execution: {
    defaultMode: "read_only",
    allowedModes: ["read_only"],
    reviewPolicy: "none",
    auditLevel: "summary"
  },
  evalSuiteIds: [],
  tags: [],
  updatedAt: "2026-05-17T00:00:00.000Z"
};

export function defaultDraftBuilderConfig(
  i18n: I18nApi,
  modelOptions: readonly string[] = [],
  defaultModel = DEFAULT_LOGIC_LLM_MODEL
): LogicDraftBuilderConfig {
  const effectiveOptions = effectiveLogicLlmModelOptions(modelOptions.length ? modelOptions : [defaultModel]);
  return {
    systemPrompt: "",
    taskPrompt: "",
    model: normalizeLogicLlmModel(defaultModel, effectiveOptions),
    outputType: DEFAULT_LOGIC_OUTPUT_TYPE,
    outputTypeMenuItemId: DEFAULT_LOGIC_OUTPUT_TYPE,
    evidenceToolEnabled: false
  };
}

export function draftBuilderConfigFromRecord(
  config: unknown,
  modelOptions: readonly string[] = []
): LogicDraftBuilderConfig | null {
  if (!config || typeof config !== "object") return null;
  const record = config as Partial<LogicDraftBuilderConfig>;
  if (
    typeof record.systemPrompt !== "string" ||
    typeof record.taskPrompt !== "string" ||
    typeof record.model !== "string" ||
    typeof record.evidenceToolEnabled !== "boolean"
  ) {
    return null;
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

export function draftBuilderConfigFromDefinition(
  definition: LogicFunctionDefinition,
  baseConfig: LogicDraftBuilderConfig,
  modelOptions: readonly string[] = []
): LogicDraftBuilderConfig {
  const llmBlock = definition.blocks.find((block) => block.kind === "use_llm" || block.id === "use-llm");
  const outputKey = llmBlock?.outputKey ?? definition.outputs[0]?.id;
  const output = definition.outputs.find((item) => item.id === outputKey) ?? definition.outputs[0];
  const outputType = normalizeLogicOutputType(output?.type ?? baseConfig.outputType);
  const outputStructFields = normalizeLogicOutputStructFields(output?.structFields);
  return {
    ...baseConfig,
    systemPrompt: plainLocalizedText(llmBlock?.prompt) || baseConfig.systemPrompt,
    taskPrompt: plainLocalizedText(definition.description) || baseConfig.taskPrompt,
    model: normalizeLogicLlmModel(llmBlock?.model ?? baseConfig.model, modelOptions),
    ...(llmBlock?.llmConfiguration?.temperature !== undefined
      ? { llmTemperature: llmBlock.llmConfiguration.temperature }
      : {}),
    ...(llmBlock?.llmConfiguration?.maxTokens !== undefined
      ? { llmMaxTokens: llmBlock.llmConfiguration.maxTokens }
      : {}),
    ...(llmBlock?.llmConfiguration?.thinkingMode !== undefined
      ? { llmThinkingMode: llmBlock.llmConfiguration.thinkingMode }
      : {}),
    outputType,
    outputTypeMenuItemId: outputStructFields.length && outputType === "object" ? "struct" : outputType,
    ...(outputStructFields.length ? { outputStructFields } : {}),
    evidenceToolEnabled: definition.toolBindings.some((binding) => binding.toolName === "search.evidence") ||
      definition.blocks.some((block) => block.id === "semantic-search" && block.toolName === "search.evidence")
  };
}

function plainLocalizedText(value: LocalizedText | undefined): string {
  if (!value) return "";
  return typeof value === "string" ? value : value.default;
}

export function builderStageFromDraftDefinition(definition: LogicFunctionDefinition): LogicBuilderStage {
  if (definition.blocks.some((block) => block.kind === "use_llm" || block.id === "use-llm")) return "useLlm";
  if (definition.blocks.some((block) => block.id === "semantic-search")) return "semanticSearch";
  return "initial";
}

export function localizeDraftDefinition(definition: LogicFunctionDefinition, i18n: I18nApi): LogicFunctionDefinition {
  const draftTitleKey: MessageKey =
    "logic.draftUntitledTitle";
  const draftDescriptionKey: MessageKey =
    definition.id === "logic.draft.use_llm"
      ? "logic.draftUseLlmDescription"
      : definition.id === "logic.draft.semantic_search"
      ? "logic.draftSemanticDescription"
      : "logic.draftUntitledDescription";

  return {
    ...definition,
    title: localizeDraftTemplateText(definition.title, draftTitleKey, i18n),
    description: localizeDraftTemplateText(definition.description, draftDescriptionKey, i18n),
    inputs: definition.inputs.map((input) =>
      input.id === "reportText" ? { ...input, description: i18n.t("logic.reportTextDescription") } : input
    ),
    outputs: definition.outputs.map((output) => {
      if (output.id === "semanticSearch") {
        return {
          ...output,
          label: i18n.t("logic.semanticSearch"),
          description: i18n.t("logic.semanticSearchDescription")
        };
      }
      if (output.id === FORMATTED_HANDBOOK_CONTEXT_OUTPUT_ID) {
        return {
          ...output,
          label: localizeDraftTemplateText(output.label, "logic.findRelevantPartsFormatted", i18n),
          description: localizeDraftTemplateText(output.description ?? "logic.formattedHandbookContextDescription", "logic.formattedHandbookContextDescription", i18n)
        };
      }
      if (output.id === "llmAnswer") {
        return {
          ...output,
          label: i18n.t("logic.useLlm"),
          description: i18n.t("logic.useLlmDescription")
        };
      }
      return output;
    }),
    blocks: definition.blocks.map((block) => {
      if (block.id === "semantic-search") {
        return { ...block, label: localizeDraftTemplateText(block.label, "logic.semanticSearch", i18n) };
      }
      if (block.id === FORMATTED_HANDBOOK_CONTEXT_BLOCK_ID) {
        return { ...block, label: localizeDraftTemplateText(block.label, "logic.findRelevantPartsFormatted", i18n) };
      }
      if (block.id === "use-llm") {
        return { ...block, label: localizeDraftTemplateText(block.label, "logic.useLlm", i18n) };
      }
      return block;
    })
  };
}

function localizeDraftTemplateText(value: LocalizedText, templateKey: MessageKey, i18n: I18nApi): LocalizedText {
  if (typeof value !== "string") return value;
  if (isDraftTemplateTextKey(value)) return i18n.t(value);
  if (value === templateKey) return i18n.t(templateKey);
  return value;
}

function isDraftTemplateTextKey(value: string): value is MessageKey {
  return (
    value === "logic.draftUntitledTitle" ||
    value === "logic.draftUntitledDescription" ||
    value === "logic.draftSemanticDescription" ||
    value === "logic.draftUseLlmDescription" ||
    value === "logic.formattedHandbookContextDescription" ||
    value === "logic.findRelevantPartsFormatted"
  );
}

export function applyDraftBuilderConfig(
  definition: LogicFunctionDefinition,
  config: LogicDraftBuilderConfig,
  i18n: I18nApi
): LogicFunctionDefinition {
  if (!definition.blocks.some((block) => block.id === "use-llm")) return definition;
  const evidenceBinding = {
    toolName: "search.evidence",
    toolboxId: "core.search",
    permission: "read" as const,
    reason: i18n.t("logic.toolsDescription")
  };
  const existingToolBindings = definition.toolBindings.filter((binding) => binding.toolName !== "search.evidence");
  const useLlmOutputKey = definition.blocks.find((block) => block.kind === "use_llm" || block.id === "use-llm")?.outputKey ?? "llmAnswer";
  return {
    ...definition,
    description: config.taskPrompt.trim() || definition.description,
    outputs: definition.outputs.map((output) =>
      output.id === useLlmOutputKey || output.id === "llmAnswer"
        ? configuredUseLlmOutput(output, config)
        : output
    ),
    blocks: definition.blocks.map((block) => {
      if (block.id === "semantic-search") {
        const queryRef = block.inputBindings?.query
          ?? block.inputRefs?.[0]
          ?? definition.inputs[0]?.id;
        return {
          ...block,
          toolName: config.evidenceToolEnabled ? "search.evidence" : undefined,
          functionId: config.evidenceToolEnabled ? "search.evidence" : undefined,
          inputBindings: config.evidenceToolEnabled && queryRef
            ? {
              query: queryRef,
              limit: block.inputBindings?.limit ?? "literal:8"
            }
            : undefined
        };
      }
      if (block.id === FORMATTED_HANDBOOK_CONTEXT_BLOCK_ID) {
        return {
          ...block,
          inputRefs: ["semanticSearch"],
          outputKey: FORMATTED_HANDBOOK_CONTEXT_OUTPUT_ID
        };
      }
      if (block.id === "use-llm") {
        const hasSemanticSearch = definition.blocks.some((item) => item.id === "semantic-search");
        const hasFormattedHandbookContext = definition.blocks.some((item) => item.id === FORMATTED_HANDBOOK_CONTEXT_BLOCK_ID);
        const llmConfiguration = {
          ...(config.llmTemperature !== undefined ? { temperature: config.llmTemperature } : {}),
          ...(config.llmMaxTokens !== undefined ? { maxTokens: config.llmMaxTokens } : {}),
          ...(config.llmThinkingMode !== undefined ? { thinkingMode: config.llmThinkingMode } : {})
        };
        return {
          ...block,
          inputRefs: [
            ...definition.inputs.map((input) => input.id),
            ...(hasFormattedHandbookContext ? [FORMATTED_HANDBOOK_CONTEXT_OUTPUT_ID] : hasSemanticSearch ? ["semanticSearch"] : [])
          ],
          model: config.model,
          llmConfiguration: Object.keys(llmConfiguration).length ? llmConfiguration : undefined,
          prompt: config.systemPrompt.trim()
        };
      }
      return block;
    }),
    toolBindings: config.evidenceToolEnabled ? [...existingToolBindings, evidenceBinding] : existingToolBindings
  };
}

function configuredUseLlmOutput(
  output: LogicParameterDefinition,
  config: LogicDraftBuilderConfig
): LogicParameterDefinition {
  const nextOutput: LogicParameterDefinition = { ...output, type: config.outputType };
  const structFields = configuredStructFields(config);
  if (structFields.length) {
    nextOutput.structFields = structFields;
  } else {
    delete nextOutput.structFields;
  }
  return nextOutput;
}

function configuredStructFields(config: LogicDraftBuilderConfig): LogicStructFieldDefinition[] {
  if (config.outputType !== "object" || config.outputTypeMenuItemId !== "struct") return [];
  return (config.outputStructFields ?? [])
    .map((field): LogicStructFieldDefinition => ({
      id: field.id,
      name: field.name.trim() || field.id,
      type: field.type,
      required: true
    }))
    .filter((field) => field.name.trim().length > 0);
}

export function filterLogicFunctions(
  functions: readonly LogicFunctionDefinition[],
  combinedQuery: string,
  i18n: I18nApi
): LogicFunctionDefinition[] {
  return functions.filter(isAipLogicAuthoredFunction).filter((definition) =>
    matchesLogicQuery(
      combinedQuery,
      definition.id,
      logicDisplayText(definition.title, i18n, definition.id),
      definition.title,
      logicDisplayText(definition.description, i18n),
      definition.description,
      definition.status,
      definition.tags,
      definition.blocks.map((block) => logicDisplayText(block.label, i18n, block.id)),
      definition.blocks.map((block) => block.label),
      definition.ontologyBinding.objectTypeIds
    )
  );
}

export function resolveActiveLogicFunction(
  functions: readonly LogicFunctionDefinition[],
  filteredFunctions: readonly LogicFunctionDefinition[],
  activeFunctionId: string | null
): LogicFunctionDefinition | null {
  const authoredFunctions = functions.filter(isAipLogicAuthoredFunction);
  const authoredFilteredFunctions = filteredFunctions.filter(isAipLogicAuthoredFunction);
  return (
    authoredFilteredFunctions.find((definition) => definition.id === activeFunctionId) ??
    authoredFunctions.find((definition) => definition.id === activeFunctionId) ??
    authoredFilteredFunctions[0] ??
    authoredFunctions[0] ??
    null
  );
}

export function isAipLogicAuthoredFunction(definition: LogicFunctionDefinition): boolean {
  if (definition.source?.kind === "sql_studio" || definition.source?.kind === "code_repository") {
    return false;
  }
  return definition.runtime?.kind === undefined || definition.runtime.kind === "aip_logic";
}

function matchesLogicQuery(query: string, ...values: unknown[]): boolean {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return true;
  return values.some((value) => {
    if (value === undefined || value === null) return false;
    return JSON.stringify(value).toLowerCase().includes(normalized);
  });
}
