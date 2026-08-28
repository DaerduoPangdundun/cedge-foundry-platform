import type { PipelinePreviewColumn } from "#shared/pipeline";
import type { PipelineTransformStep } from "../core/pipelineTypes";

export type ParsedJsonRecord = {
  record: Record<string, unknown> | null;
  error?: string;
};

export function parsePipelineJsonObject(value: string): Record<string, unknown> | null {
  const trimmed = value.trim();
  if (!trimmed || trimmed.toLowerCase() === "null") return null;
  try {
    const parsed = JSON.parse(trimmed);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : null;
  } catch {
    return null;
  }
}

function parsedJsonEntriesFromValue(parsed: unknown): ParsedJsonRecord[] {
  if (Array.isArray(parsed)) {
    return parsed.map((item) => item && typeof item === "object" && !Array.isArray(item)
      ? { record: item as Record<string, unknown> }
      : { record: null, error: "Expected a JSON object." });
  }
  return parsed && typeof parsed === "object"
    ? [{ record: parsed as Record<string, unknown> }]
    : [{ record: null, error: "Expected a JSON object." }];
}

export function parsePipelineJsonRecords(value: string): ParsedJsonRecord[] {
  const trimmed = value.trim();
  if (!trimmed) return [];
  try {
    return parsedJsonEntriesFromValue(JSON.parse(trimmed));
  } catch {
    const lines = trimmed.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    if (lines.length <= 1) return [{ record: null, error: "Invalid JSON." }];
    return lines.map((line) => {
      try {
        return parsedJsonEntriesFromValue(JSON.parse(line))[0] ?? { record: null, error: "Invalid JSON." };
      } catch {
        return { record: null, error: "Invalid JSON." };
      }
    });
  }
}

export function normalizePipelineFieldKey(value: string): string {
  return value
    .trim()
    .replace(/[^a-zA-Z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toLowerCase() || "field";
}

export function inferPipelineFieldType(value: unknown): string {
  if (value === null || value === undefined) return "String";
  if (Array.isArray(value)) return "Array";
  if (typeof value === "number") return Number.isInteger(value) ? "Long" : "Double";
  if (typeof value === "boolean") return "Boolean";
  if (typeof value === "object") return "Struct";
  return "String";
}

export function stringifyPipelineFlattenedValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

export function uniquePipelineColumnKey(baseKey: string, columns: PipelinePreviewColumn[]): string {
  const existing = new Set(columns.map((column) => column.key));
  if (!existing.has(baseKey)) return baseKey;
  let suffix = 2;
  while (existing.has(`${baseKey}_${suffix}`)) suffix += 1;
  return `${baseKey}_${suffix}`;
}

export function inferPipelineFlattenFields(
  rows: string[][],
  columnIndex: number,
  configuredFields?: PipelineTransformStep["flattenFields"]
): Array<{ key: string; type: string }> {
  if (configuredFields?.length) return configuredFields;
  const fields = new Map<string, string>();
  rows.forEach((row) => {
    const parsed = parsePipelineJsonObject(row[columnIndex] ?? "");
    if (!parsed) return;
    Object.entries(parsed).forEach(([key, value]) => {
      if (!fields.has(key)) fields.set(key, inferPipelineFieldType(value));
    });
  });
  return Array.from(fields, ([key, type]) => ({ key, type }));
}
