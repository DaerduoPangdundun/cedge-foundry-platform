import {
  normalizePlatformCollectionValue,
  normalizeCalculationTemporal,
  parsePlatformNumericValue
} from "#shared";
import type { I18nApi } from "../../../i18n";
import type {
  LogicBlockKind,
  LogicBlockRunRecord,
  LogicExecutionMode,
  LogicFunctionDefinition,
  LogicFunctionRunRecord,
  LogicParameterDefinition
} from "../../../shared/types";
import { formatDurationMs, logicDisplayText } from "../shared/logic-format";

export type LogicRunOptions = {
  input?: Record<string, unknown>;
  mode?: LogicExecutionMode;
  dryRun?: boolean;
};

export function runInputDraftsFromDefinition(definition: LogicFunctionDefinition): Record<string, string> {
  return Object.fromEntries(definition.inputs.map((parameter) => [parameter.id, ""]));
}

export function parseRunInput(
  definition: LogicFunctionDefinition,
  drafts: Record<string, string>,
  i18n: I18nApi
): { input: Record<string, unknown>; error?: string } {
  const input: Record<string, unknown> = {};
  for (const parameter of definition.inputs) {
    const label = logicDisplayText(parameter.label, i18n, parameter.id);
    const raw = drafts[parameter.id] ?? "";
    const trimmed = raw.trim();
    if (parameter.type === "void") {
      input[parameter.id] = null;
      continue;
    }
    if (!trimmed) {
      if (parameter.required) {
        return { input: {}, error: i18n.t("logic.inputRequired", { field: label }) };
      }
      continue;
    }
    const parsed = parseRunInputValue(parameter, trimmed);
    if (!parsed.ok) {
      return {
        input: {},
        error: i18n.t("logic.inputInvalidValue", {
          field: label,
          type: valueTypeLabel(parameter.type, i18n)
        })
      };
    }
    input[parameter.id] = parsed.value;
  }
  return { input };
}

function parseRunInputValue(
  parameter: LogicParameterDefinition,
  raw: string
): { ok: true; value: unknown } | { ok: false } {
  switch (parameter.type) {
    case "string":
      return { ok: true, value: raw };
    case "number":
    case "double":
    case "float":
    case "integer":
    case "long":
    case "short":
      return parsePlatformNumericValue(raw, parameter.type);
    case "boolean": {
      const normalized = raw.toLowerCase();
      if (["true", "1", "yes", "y"].includes(normalized)) return { ok: true, value: true };
      if (["false", "0", "no", "n"].includes(normalized)) return { ok: true, value: false };
      return { ok: false };
    }
    case "date":
    case "timestamp": {
      const parsed = normalizeCalculationTemporal(parameter.type, raw);
      return parsed.ok ? { ok: true, value: parsed.value } : { ok: false };
    }
    case "object":
    case "media":
    case "action_proposal": {
      try {
        const value = JSON.parse(raw) as unknown;
        return value && typeof value === "object" && !Array.isArray(value)
          ? { ok: true, value }
          : { ok: false };
      } catch {
        return { ok: false };
      }
    }
    case "object_set": {
      try {
        const value = JSON.parse(raw) as unknown;
        return Array.isArray(value) ? { ok: true, value } : { ok: false };
      } catch {
        return { ok: false };
      }
    }
    case "array":
    case "list":
    case "set":
    case "map":
    case "range": {
      try {
        const value = JSON.parse(raw) as unknown;
        const normalized = normalizePlatformCollectionValue(parameter.type, value, parameter);
        return normalized.ok ? { ok: true, value: normalized.value } : { ok: false };
      } catch {
        return { ok: false };
      }
    }
    case "void":
      return { ok: true, value: null };
  }
}

export function multiLineInput(parameter: LogicParameterDefinition): boolean {
  return parameter.type === "object"
    || parameter.type === "object_set"
    || parameter.type === "action_proposal"
    || parameter.type === "media"
    || ["array", "list", "set", "map", "range"].includes(parameter.type);
}

export function valueTypeLabel(type: LogicParameterDefinition["type"], i18n: I18nApi): string {
  switch (type) {
    case "string":
      return i18n.t("logic.string");
    case "number":
      return i18n.t("logic.valueTypeNumber");
    case "double":
      return i18n.t("logic.valueTypeDouble");
    case "float":
      return i18n.t("logic.valueTypeFloat");
    case "integer":
      return i18n.t("logic.valueTypeInteger");
    case "long":
      return i18n.t("logic.valueTypeLong");
    case "short":
      return i18n.t("logic.valueTypeShort");
    case "boolean":
      return i18n.t("logic.valueTypeBoolean");
    case "date":
      return i18n.t("logic.valueTypeDate");
    case "timestamp":
      return i18n.t("logic.valueTypeTimestamp");
    case "media":
      return i18n.t("logic.valueTypeMediaReference");
    case "object":
      return i18n.t("logic.object");
    case "object_set":
      return i18n.t("logic.valueTypeObjectSet");
    case "array":
      return i18n.t("logic.valueTypeArray");
    case "list":
      return i18n.t("logic.valueTypeList");
    case "set":
      return i18n.t("logic.valueTypeSet");
    case "map":
      return i18n.t("logic.valueTypeMap");
    case "range":
      return i18n.t("logic.valueTypeRange");
    case "action_proposal":
      return i18n.t("logic.valueTypeActionProposal");
    case "void":
      return i18n.t("logic.valueTypeVoid");
  }
}

export function blockIcon(kind: LogicBlockKind): string {
  switch (kind) {
    case "use_llm":
      return "data-lineage";
    case "synthesize_speech":
      return "volume-up";
    case "apply_action":
      return "clean";
    case "execute_function":
      return "function";
    case "condition":
      return "fork";
    case "loop":
      return "repeat";
    case "array_to_list":
      return "panel-table";
    case "create_array":
      return "panel-table";
    case "create_variable":
      return "variable";
    case "query_objects":
      return "search";
  }
}

export function blockStatusIcon(status: LogicBlockRunRecord["status"]): string {
  switch (status) {
    case "completed":
      return "tick-circle";
    case "proposed":
      return "document";
    case "skipped":
      return "disable";
    case "blocked":
      return "blocked-person";
    case "failed":
      return "error";
  }
}

export function buildTaskPrompt(definition: LogicFunctionDefinition, input: LogicParameterDefinition | null, i18n: I18nApi): string {
  const firstInput = input ? input.id : i18n.t("logic.input");
  const labelSeparator = i18n.locale === "zh-CN" || i18n.locale === "ja-JP" ? "：" : ": ";
  return [
    i18n.t("logic.taskPromptGeneratedIntro"),
    `${input ? logicDisplayText(input.label, i18n, input.id) : i18n.t("logic.input")}${labelSeparator}${firstInput}`,
    "",
    logicDisplayText(definition.description, i18n, definition.id)
  ].join("\n");
}

export function modeLabel(mode: LogicExecutionMode): string {
  return mode.replaceAll("_", " ");
}

function formatInputValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  return JSON.stringify(value);
}

export function primaryRunOutput(run: LogicFunctionRunRecord, definition?: LogicFunctionDefinition): unknown {
  if (definition) {
    const declaredOutputIds = definition.outputs.map((output) => output.id).filter((id) => id in run.outputs);
    if (declaredOutputIds.length === 1) return run.outputs[declaredOutputIds[0]];
    if (declaredOutputIds.length > 1) {
      return Object.fromEntries(declaredOutputIds.map((id) => [id, run.outputs[id]]));
    }
  }
  const values = Object.values(run.outputs);
  if (values.length === 1) return values[0];
  if (values.length > 1) return run.outputs;
  return run.blocks.at(-1)?.outputPreview ?? null;
}

export function primaryRunInputPreview(run: LogicFunctionRunRecord, definition: LogicFunctionDefinition, i18n: I18nApi): string {
  const firstInput = definition.inputs.find((input) => run.input[input.id] !== undefined) ?? definition.inputs[0];
  if (!firstInput) return run.runId.slice(0, 8);
  const label = logicDisplayText(firstInput.label, i18n, firstInput.id);
  const value = formatInputValue(run.input[firstInput.id]);
  return `${label}: ${value.length > 42 ? `${value.slice(0, 39)}...` : value}`;
}

export function formatRunDuration(run: LogicFunctionRunRecord): string {
  const start = Date.parse(run.startedAt);
  const end = Date.parse(run.completedAt ?? run.startedAt);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return "0.3s";
  return `${Math.max(0.3, (end - start) / 1000).toFixed(2)}s`;
}

export function buildTraceTicks(run: LogicFunctionRunRecord | null): string[] {
  const durationMs = run
    ? Math.max(600, Date.parse(run.completedAt ?? run.startedAt) - Date.parse(run.startedAt))
    : 6000;
  const step = durationMs / 6;
  return Array.from({ length: 7 }, (_, index) => formatDurationMs(index * step));
}
