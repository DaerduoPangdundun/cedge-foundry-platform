import type {
  LogicBlockDefinition,
  LogicFunctionDefinition,
  LogicParameterDefinition,
  LogicStructFieldDefinition
} from "#shared/logic";
import {
  isPlatformNumericValueType,
  matchesPlatformNumericValueType,
  normalizeCalculationTemporal,
  normalizePlatformCollectionValue,
  parsePlatformNumericValue
} from "#shared";

export function expectedOutputStructFields(output: LogicParameterDefinition | undefined): LogicStructFieldDefinition[] {
  if (output?.type !== "object" || !Array.isArray(output.structFields)) return [];
  return output.structFields
    .map((field) => ({
      ...field,
      id: field.id.trim(),
      name: field.name.trim() || field.id.trim()
    }))
    .filter((field) => field.id && field.name);
}

export function coerceLlmOutput(
  content: string,
  block: LogicBlockDefinition,
  definition: LogicFunctionDefinition
): unknown {
  const expectedOutput = block.outputKey
    ? definition.outputs.find((output) => output.id === block.outputKey)
    : undefined;
  const structFields = expectedOutputStructFields(expectedOutput);
  switch (expectedOutput?.type) {
    case "object":
    case "action_proposal": {
      const parsed = parseJsonPayload(content);
      if (structFields.length) return coerceStructuredOutput(parsed, structFields, content);
      return parsed ?? { text: content };
    }
    case "boolean": {
      const normalized = content.trim().toLowerCase();
      if (normalized === "true") return true;
      if (normalized === "false") return false;
      return content;
    }
    case "object_set": {
      const parsed = parseJsonPayload(content);
      return Array.isArray(parsed) ? parsed : [];
    }
    case "array":
    case "list":
    case "set":
    case "map":
    case "range": {
      const parsed = parseJsonPayload(content);
      const normalized = normalizePlatformCollectionValue(expectedOutput.type, parsed, expectedOutput);
      return normalized.ok ? normalized.value : content;
    }
    case "number":
    case "double":
    case "float":
    case "integer":
    case "long":
    case "short": {
      const parsed = parsePlatformNumericValue(content.trim(), expectedOutput.type);
      return parsed.ok ? parsed.value : content;
    }
    case "date":
    case "timestamp": {
      const parsed = normalizeCalculationTemporal(expectedOutput.type, content.trim());
      return parsed.ok ? parsed.value : content;
    }
    case "void":
      return null;
    case "string":
    default:
      return content;
  }
}

export function outputTextSummary(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return formatInputSummaryValue(value);
  if (Array.isArray(value)) return `${value.length} item${value.length === 1 ? "" : "s"}`;
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    if (typeof record.text === "string") return formatInputSummaryValue(record.text);
    if (typeof record.summary === "string") return formatInputSummaryValue(record.summary);
    return formatInputSummaryValue(record);
  }
  return String(value);
}

function coerceStructuredOutput(
  parsed: unknown,
  fields: LogicStructFieldDefinition[],
  fallbackText: string
): Record<string, unknown> {
  const source = isRecord(parsed) ? parsed : {};
  return Object.fromEntries(fields.map((field) => {
    const value = source[field.name] ?? source[field.id];
    return [field.name, coerceStructuredFieldValue(value, field, fallbackText)];
  }));
}

function coerceStructuredFieldValue(
  value: unknown,
  field: LogicStructFieldDefinition,
  fallbackText: string
): unknown {
  if (value === undefined || value === null) {
    if (field.type === "void" || field.type === "date" || field.type === "timestamp" || field.type === "range") return null;
    if (field.type === "object_set" || field.type === "array" || field.type === "list" || field.type === "set") return [];
    if (field.type === "map" || field.type === "object" || field.type === "action_proposal") return {};
    if (field.type === "boolean") return false;
    if (isPlatformNumericValueType(field.type)) return 0;
    return "";
  }
  switch (field.type) {
    case "string":
      return typeof value === "string" ? value : outputTextSummary(value) || fallbackText;
    case "number":
    case "double":
    case "float":
    case "integer":
    case "long":
    case "short": {
      if (matchesPlatformNumericValueType(value, field.type)) return value;
      if (typeof value === "string") {
        const parsed = parsePlatformNumericValue(value, field.type);
        if (parsed.ok) return parsed.value;
      }
      return 0;
    }
    case "boolean":
      return typeof value === "boolean" ? value : String(value).toLowerCase() === "true";
    case "object":
    case "action_proposal":
      return isRecord(value) ? value : { value };
    case "object_set":
      return Array.isArray(value) ? value : [];
    case "array":
    case "list":
    case "set":
    case "map":
    case "range": {
      const normalized = normalizePlatformCollectionValue(field.type, value, field);
      return normalized.ok ? normalized.value : field.type === "map" ? {} : field.type === "range" ? null : [];
    }
    case "date":
    case "timestamp": {
      const normalized = normalizeCalculationTemporal(field.type, value);
      return normalized.ok ? normalized.value : null;
    }
    case "media":
      return isRecord(value) ? value : { value };
    case "void":
      return null;
  }
}

function parseJsonPayload(content: string): unknown {
  const trimmed = content.trim();
  const withoutFence = trimmed.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    return JSON.parse(withoutFence);
  } catch {
    return null;
  }
}

function formatInputSummaryValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return text.length > 180 ? `${text.slice(0, 177)}...` : text;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
