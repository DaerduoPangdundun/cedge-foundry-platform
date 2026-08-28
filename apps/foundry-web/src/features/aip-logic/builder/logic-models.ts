import {
  effectivePlatformLlmModelOptions,
  normalizePlatformLlmModel
} from "../../../shared/aip-model-settings";
import type { LogicValueType } from "../../../shared/types";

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

export type LogicOutputStructField = {
  id: string;
  name: string;
  type: LogicValueType;
};

export const DEFAULT_LOGIC_LLM_MODEL = "";

export const LOGIC_LLM_MODEL_OPTIONS = [] as const;

export const DEFAULT_LOGIC_OUTPUT_TYPE: LogicValueType = "string";

export const LOGIC_OUTPUT_VALUE_TYPES: readonly LogicValueType[] = [
  "string",
  "number",
  "boolean",
  "date",
  "timestamp",
  "double",
  "float",
  "integer",
  "long",
  "short",
  "array",
  "list",
  "set",
  "map",
  "range",
  "object",
  "object_set",
  "action_proposal",
  "void"
];

export function effectiveLogicLlmModelOptions(modelOptions: readonly string[] | undefined): string[] {
  return effectivePlatformLlmModelOptions(modelOptions);
}

export function normalizeLogicLlmModel(
  model: string | undefined,
  modelOptions: readonly string[] = LOGIC_LLM_MODEL_OPTIONS
): string {
  return normalizePlatformLlmModel(model, modelOptions);
}

export function normalizeLogicOutputType(type: unknown): LogicValueType {
  return typeof type === "string" && LOGIC_OUTPUT_VALUE_TYPES.includes(type as LogicValueType)
    ? type as LogicValueType
    : DEFAULT_LOGIC_OUTPUT_TYPE;
}

export function normalizeLogicOutputStructFields(fields: unknown): LogicOutputStructField[] {
  if (!Array.isArray(fields)) return [];
  return fields.slice(0, 24).flatMap((field, index) => {
    if (!field || typeof field !== "object" || Array.isArray(field)) return [];
    const record = field as Partial<LogicOutputStructField>;
    return [{
      id: typeof record.id === "string" && record.id.trim() ? record.id : `field-${index + 1}`,
      name: typeof record.name === "string" ? record.name : "",
      type: normalizeLogicOutputType(record.type)
    }];
  });
}
