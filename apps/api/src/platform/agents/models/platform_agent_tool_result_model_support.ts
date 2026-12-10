// Pure model-result formatting support shared by generic and CAD projections.
import { recordValue } from "../runtime/platform_agent_runtime_values.js";

export interface ToolResultModelBudget {
  maxPayloadChars: number;
  maxStringChars: number;
  maxArrayItems: number;
  maxObjectKeys: number;
  maxDepth: number;
}

export function truncateModelString(value: string, limit: number): string {
  if (value.length <= limit) return value;
  return `${value.slice(0, limit)}\n[truncated ${value.length - limit} chars from tool result preview]`;
}

export function compactToolResultValueForModel(value: unknown, budget: ToolResultModelBudget, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") return truncateModelString(value, budget.maxStringChars);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (depth >= budget.maxDepth) return "[nested tool result preview truncated]";
  if (Array.isArray(value)) {
    const items = value.slice(0, budget.maxArrayItems)
      .map((item) => compactToolResultValueForModel(item, budget, depth + 1));
    if (value.length > budget.maxArrayItems) {
      items.push(`[${value.length - budget.maxArrayItems} more item(s) omitted from tool result preview]`);
    }
    return items;
  }
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>);
    const compacted: Record<string, unknown> = {};
    for (const [key, entryValue] of entries.slice(0, budget.maxObjectKeys)) {
      compacted[key] = compactToolResultValueForModel(entryValue, budget, depth + 1);
    }
    if (entries.length > budget.maxObjectKeys) {
      compacted.__omittedKeys = entries.length - budget.maxObjectKeys;
    }
    return compacted;
  }
  return String(value);
}

export function recordArrayForModel(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value)
    ? value.map(recordValue).filter((item) => Object.keys(item).length > 0)
    : [];
}

export function selectedRecordFields(value: unknown, fields: string[]): Record<string, unknown> {
  const record = recordValue(value);
  return Object.fromEntries(fields.filter((field) => record[field] !== undefined).map((field) => [field, record[field]]));
}

export function jsonCharCount(value: unknown): number {
  try {
    return JSON.stringify(value).length;
  } catch {
    return String(value).length;
  }
}

export function fitToolCallResultToModelBudget(
  payload: Record<string, unknown>,
  budget: ToolResultModelBudget
): Record<string, unknown> {
  if (jsonCharCount(payload) <= budget.maxPayloadChars) return payload;
  const stages = [
    { maxStringChars: 700, maxArrayItems: 10, maxObjectKeys: 24, maxDepth: 5 },
    { maxStringChars: 500, maxArrayItems: 8, maxObjectKeys: 20, maxDepth: 4 },
    { maxStringChars: 320, maxArrayItems: 5, maxObjectKeys: 16, maxDepth: 4 },
    { maxStringChars: 220, maxArrayItems: 3, maxObjectKeys: 12, maxDepth: 3 }
  ];
  for (const stage of stages) {
    const candidate = {
      ...payload,
      resultPreview: compactToolResultValueForModel(payload.resultPreview, {
        ...budget,
        maxStringChars: Math.min(budget.maxStringChars, stage.maxStringChars),
        maxArrayItems: Math.min(budget.maxArrayItems, stage.maxArrayItems),
        maxObjectKeys: Math.min(budget.maxObjectKeys, stage.maxObjectKeys),
        maxDepth: Math.min(budget.maxDepth, stage.maxDepth)
      }),
      sharedEvidenceBudgetApplied: true,
      modelContextPayloadLimit: budget.maxPayloadChars
    };
    if (jsonCharCount(candidate) <= budget.maxPayloadChars) return candidate;
  }
  return {
    ok: payload.ok,
    name: payload.name,
    resultSummary: payload.resultSummary,
    ...(payload.resultRef ? { resultRef: payload.resultRef } : {}),
    resultPreview: "[tool result preview omitted after shared evidence context budget cap]",
    resultPreviewTruncated: true,
    sharedEvidenceBudgetApplied: true,
    modelContextPayloadLimit: budget.maxPayloadChars,
    error: payload.error
  };
}
