import type { WorkshopRuntimeObject } from "../workshopTypes";

const WORKSHOP_PREVIEW_TECHNICAL_PROPERTIES = new Set([
  "active", "contentDigest", "diagnostics", "displayName", "firstSeenAt", "kernel", "lastRunId",
  "latestEventId", "mirrorId", "projectId", "provenance", "resourceId", "resourceType", "rowId",
  "schemaDigest", "schemaVersion", "sourceId", "sourceInstanceId", "sourcePrimaryKey", "targetDatasetId",
  "targetObjectTypeId", "updatedAt",
]);

export function previewPropertyKeys(records: WorkshopRuntimeObject[], limit: number): string[] {
  const keys = [...new Set(records.flatMap((record) => Object.keys(record.properties)))];
  return keys
    .filter((key) => !WORKSHOP_PREVIEW_TECHNICAL_PROPERTIES.has(key))
    .filter((key) => records.some((record) => isPreviewScalar(record.properties[key])))
    .filter((key) => records.some((record) => formatPreviewValue(record.properties[key]) !== record.title))
    .sort((left, right) => previewPropertyScore(left) - previewPropertyScore(right))
    .slice(0, limit);
}

function previewPropertyScore(key: string): number {
  const normalized = key.toLowerCase();
  if (normalized.endsWith("name")) return 0;
  if (normalized.endsWith("id")) return 1;
  if (normalized.includes("status") || normalized.includes("stage") || normalized.includes("priority")) return 2;
  return 3;
}

export function previewPropertyLabel(key: string): string {
  const spaced = key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replaceAll("_", " ");
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function isPreviewScalar(value: unknown): boolean {
  return value == null || ["string", "number", "boolean"].includes(typeof value);
}

export function formatPreviewValue(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "string" || typeof value === "number") return String(value);
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

export function formatPreviewMetricValue(value: unknown, precision?: number): string {
  if (typeof value === "number" && precision !== undefined) {
    return value.toLocaleString(undefined, {
      maximumFractionDigits: precision,
      minimumFractionDigits: precision,
    });
  }
  return formatPreviewValue(value);
}

export function configurationString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

export function configurationStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0)
    : [];
}

export function configurationStringRecord(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).flatMap(([key, label]) => (
    typeof label === "string" && label.trim() ? [[key, label.trim()]] : []
  )));
}

export function configurationNumber(value: unknown, minimum: number, maximum: number): number | undefined {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(maximum, Math.max(minimum, Math.trunc(value)))
    : undefined;
}

export function message(cause: unknown, fallback = "Workshop operation failed."): string {
  return cause instanceof Error ? cause.message : fallback;
}

export function mapActionParameterValues(
  value: unknown,
  actionId: string,
  runtimeValues: Readonly<Record<string, unknown>>,
): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const bindings = (value as Record<string, unknown>)[actionId];
  if (!bindings || typeof bindings !== "object" || Array.isArray(bindings)) return {};
  return Object.fromEntries(Object.entries(bindings).flatMap(([parameterId, variableId]) => {
    if (typeof variableId !== "string" || !variableId.trim()) return [];
    const current = runtimeValues[variableId];
    const text = typeof current === "string"
      ? current.trim()
      : typeof current === "number" || typeof current === "boolean"
        ? String(current)
        : current && typeof current === "object" && !Array.isArray(current)
          && (current as { __workshopTemporalTimestamp?: unknown }).__workshopTemporalTimestamp === true
          && typeof (current as { timestamp?: unknown }).timestamp === "number"
          ? String((current as { timestamp: number }).timestamp)
          : undefined;
    return text ? [[parameterId, text] as const] : [];
  }));
}
