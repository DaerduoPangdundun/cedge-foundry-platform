import type { PlatformObjectRecord } from "#shared/objects";
import type { MapTimelineEventColorStyle } from "../shared/mapTypes";

const defaultTimelinePalette = [
  "#2d72d2",
  "#00a396",
  "#d9822b",
  "#8f398f",
  "#c23030",
  "#5c7080",
  "#6f4bb2",
  "#29a634"
] as const;

export function resolvedMapTimelineEventColorStyle(
  value: unknown
): MapTimelineEventColorStyle {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { mode: "fixed" };
  }
  const record = value as Record<string, unknown>;
  const propertyId = cleanText(record.propertyId);
  if (!propertyId) return { mode: "fixed" };
  if (record.mode === "categorical") {
    const palette = Array.isArray(record.palette)
      ? record.palette.flatMap((candidate) => validHexColor(candidate) ? [candidate] : [])
      : [];
    return {
      mode: "categorical",
      propertyId,
      ...(palette.length ? { palette } : {})
    };
  }
  if (
    record.mode === "continuous"
    && typeof record.min === "number"
    && typeof record.max === "number"
    && Number.isFinite(record.min)
    && Number.isFinite(record.max)
    && record.max > record.min
    && validHexColor(record.startColor)
    && validHexColor(record.endColor)
  ) {
    return {
      mode: "continuous",
      propertyId,
      min: record.min,
      max: record.max,
      startColor: record.startColor,
      endColor: record.endColor
    };
  }
  return { mode: "fixed" };
}

export function mapTimelineEventColor(
  record: PlatformObjectRecord,
  style: MapTimelineEventColorStyle,
  fallbackColor: string
): string {
  if (style.mode === "fixed") return fallbackColor;
  const value = record.properties[style.propertyId];
  if (style.mode === "continuous") {
    if ((typeof value !== "number" && typeof value !== "string") || value === "") {
      return fallbackColor;
    }
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return fallbackColor;
    const ratio = Math.min(1, Math.max(0, (
      numeric - style.min
    ) / (style.max - style.min)));
    return interpolateHex(style.startColor, style.endColor, ratio);
  }
  if (
    typeof value !== "string"
    && typeof value !== "number"
    && typeof value !== "boolean"
  ) return fallbackColor;
  const normalized = String(value).trim();
  if (!normalized) return fallbackColor;
  const palette = style.palette?.filter(validHexColor);
  const resolvedPalette = palette?.length ? palette : defaultTimelinePalette;
  return resolvedPalette[stableHash(normalized) % resolvedPalette.length] ?? fallbackColor;
}

function stableHash(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function cleanText(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function validHexColor(value: unknown): value is string {
  return typeof value === "string" && /^#[0-9a-f]{6}$/iu.test(value);
}

function interpolateHex(start: string, end: string, ratio: number): string {
  const startValue = Number.parseInt(start.slice(1), 16);
  const endValue = Number.parseInt(end.slice(1), 16);
  const channel = (shift: number) => Math.round(
    ((startValue >> shift) & 0xff)
    + ((((endValue >> shift) & 0xff) - ((startValue >> shift) & 0xff)) * ratio)
  );
  return `#${[channel(16), channel(8), channel(0)]
    .map((value) => value.toString(16).padStart(2, "0"))
    .join("")}`;
}
