import type { ActionParameter } from "../../../../../shared/types";
import type { ConditionVariableFieldOption, ConditionVariableOption } from "./control-flow-shared";

const ACTION_LITERAL_BINDING_PREFIX = "literal:";

export type ActionBindingSelection = {
  field: ConditionVariableFieldOption | null;
  literalValue: string | null;
  option: ConditionVariableOption | null;
};

export function rankActionBindingOptions(
  options: ConditionVariableOption[],
  parameter: ActionParameter
): ConditionVariableOption[] {
  return options
    .map((option, index) => ({
      index,
      option,
      score: actionBindingOptionScore(option, parameter)
    }))
    .sort((left, right) => right.score - left.score || left.index - right.index)
    .map(({ option }) => option);
}

export function resolveActionBindingSelection(value: string, options: ConditionVariableOption[]): ActionBindingSelection {
  const literalValue = decodeActionLiteralBinding(value);
  if (literalValue !== null) {
    return { field: null, literalValue, option: null };
  }
  const exactOption = options.find((option) => option.id === value) ?? null;
  if (exactOption) {
    return { field: null, literalValue: null, option: exactOption };
  }
  for (const option of options) {
    const prefix = `${option.id}.`;
    if (!value.startsWith(prefix)) continue;
    const fieldId = value.slice(prefix.length);
    const field = option.fields?.find((candidate) => candidate.id === fieldId || candidate.label === fieldId) ?? null;
    if (field) {
      return { field, literalValue: null, option };
    }
  }
  return { field: null, literalValue: null, option: null };
}

export function sourceMatchesActionQuery(option: ConditionVariableOption, query: string): boolean {
  return (
    option.id.toLowerCase().includes(query) ||
    option.label.toLowerCase().includes(query) ||
    option.detail.toLowerCase().includes(query) ||
    (option.matchKeys ?? []).some((key) => key.toLowerCase().includes(query)) ||
    (option.fields ?? []).some((field) =>
      field.id.toLowerCase().includes(query) ||
      field.label.toLowerCase().includes(query) ||
      (field.matchKeys ?? []).some((key) => key.toLowerCase().includes(query))
    )
  );
}

export function encodeActionLiteralBinding(rawValue: string, type: string | undefined): string {
  return `${ACTION_LITERAL_BINDING_PREFIX}${JSON.stringify(coerceActionLiteralValue(rawValue, type))}`;
}

export function actionBindingValueForTypedInput(
  rawValue: string,
  type: string | undefined,
  options: ConditionVariableOption[]
): string {
  return exactActionBindingReference(rawValue, options) ?? encodeActionLiteralBinding(rawValue, type);
}

export function decodeActionLiteralBinding(value: string): string | null {
  if (!value.startsWith(ACTION_LITERAL_BINDING_PREFIX)) return null;
  const encoded = value.slice(ACTION_LITERAL_BINDING_PREFIX.length);
  try {
    const parsed = JSON.parse(encoded) as unknown;
    if (parsed === null || parsed === undefined) return "";
    return typeof parsed === "string" ? parsed : JSON.stringify(parsed);
  } catch {
    return encoded;
  }
}

export function formatActionLiteralPreview(rawValue: string, type: string | undefined): string {
  const value = coerceActionLiteralValue(rawValue, type);
  return typeof value === "string" ? value : JSON.stringify(value);
}

function exactActionBindingReference(rawValue: string, options: ConditionVariableOption[]): string | null {
  const normalized = rawValue.trim().toLowerCase();
  if (!normalized) return null;
  for (const option of options) {
    if (exactTextMatch(normalized, option.id, option.label, ...(option.matchKeys ?? []))) return option.id;
    for (const field of option.fields ?? []) {
      const fieldRef = `${option.id}.${field.id}`;
      const labelRef = `${option.label}.${field.label}`;
      if (exactTextMatch(normalized, fieldRef, labelRef, field.id, field.label, ...(field.matchKeys ?? []))) {
        return fieldRef;
      }
    }
  }
  return null;
}

function exactTextMatch(normalized: string, ...values: Array<string | undefined>): boolean {
  return values.some((value) => value?.trim().toLowerCase() === normalized);
}

function actionBindingOptionScore(option: ConditionVariableOption, parameter: ActionParameter): number {
  const parameterKeys = bindingNameKeys(parameter.id, parameter.label);
  const optionKeys = bindingNameKeys(
    option.id,
    option.label,
    option.detail,
    ...(option.matchKeys ?? []),
    ...(option.fields ?? []).flatMap((field) => [field.id, field.label, ...(field.matchKeys ?? [])])
  );
  const optionTailKeys = bindingNameKeys(option.id.split(".").at(-1), option.label);
  const fieldKeys = (option.fields ?? []).flatMap((field) => bindingNameKeys(field.id, field.label, ...(field.matchKeys ?? [])));
  let best = 0;
  for (const parameterKey of parameterKeys) {
    for (const optionKey of optionKeys) {
      if (!parameterKey || !optionKey) continue;
      if (fieldKeys.includes(parameterKey)) best = Math.max(best, 130);
      if (optionTailKeys.includes(parameterKey)) best = Math.max(best, 120);
      if (optionKey === parameterKey) best = Math.max(best, 100);
      if (parameterKey.length >= 8 && optionKey.endsWith(parameterKey)) best = Math.max(best, 80);
      if (parameterKey.length >= 8 && optionKey.includes(parameterKey)) best = Math.max(best, 70);
    }
  }
  return best;
}

function coerceActionLiteralValue(rawValue: string, type: string | undefined): unknown {
  const trimmed = rawValue.trim();
  if (type === "number") {
    const value = Number(trimmed);
    return Number.isFinite(value) ? value : trimmed;
  }
  if (type === "boolean") {
    const normalized = trimmed.toLowerCase();
    if (["true", "1", "yes", "y"].includes(normalized)) return true;
    if (["false", "0", "no", "n"].includes(normalized)) return false;
    return trimmed;
  }
  if (type === "array" && trimmed.startsWith("[") && trimmed.endsWith("]")) {
    try {
      return JSON.parse(trimmed) as unknown;
    } catch {
      return trimmed;
    }
  }
  return trimmed;
}

function bindingNameKeys(...values: Array<string | undefined>): string[] {
  return [
    ...new Set(values.flatMap((value) => {
      const normalized = normalizeBindingName(value ?? "");
      const tail = normalizeBindingName((value ?? "").split(".").at(-1) ?? "");
      return [normalized, tail].filter(Boolean);
    }))
  ];
}

function normalizeBindingName(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "");
}
