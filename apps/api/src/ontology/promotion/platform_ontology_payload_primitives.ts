import type { LocalizedText } from "#shared/ontology";

export function recordArray(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value)
    ? value.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object" && !Array.isArray(item))
    : [];
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string" && item.trim().length > 0).map((item) => item.trim())
    : [];
}

export function numberValue(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export function localizedText(value: unknown): LocalizedText | undefined {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const text = stringValue(record.default);
  if (!text) return undefined;
  const translations = record.translations && typeof record.translations === "object" && !Array.isArray(record.translations)
    ? Object.fromEntries(Object.entries(record.translations as Record<string, unknown>)
      .filter((entry): entry is [string, string] => typeof entry[1] === "string" && entry[1].trim().length > 0)
      .map(([key, translation]) => [key, translation.trim()]))
    : undefined;
  return translations && Object.keys(translations).length ? { default: text, translations } : { default: text };
}

export function uniqueStrings(values: string[]): string[] {
  return Array.from(new Set(values.filter((item) => item.trim()).map((item) => item.trim())));
}
