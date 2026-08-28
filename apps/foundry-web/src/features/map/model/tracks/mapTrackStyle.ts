import type { PlatformObjectRecord } from "#shared/objects";
import type { MapTrackColorStyle } from "../shared/mapTypes";
import type { MapTrackPoint } from "./mapTracks";

export function mapTrackTimeSeriesDomain(
  records: readonly PlatformObjectRecord[],
  propertyId: string
): readonly [number, number] | null {
  const values = records.flatMap((record) => (
    record.timeSeries?.properties[propertyId] ?? []
  )).map((sample) => sample.value).filter(Number.isFinite);
  if (!values.length) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  return min === max ? [min, min + 1] : [min, max];
}

export function mapTrackPointColor(
  point: Pick<MapTrackPoint, "values">,
  style: MapTrackColorStyle,
  fallbackColor: string
): string {
  if (style.mode === "fixed") return fallbackColor;
  const value = point.values[style.propertyId];
  if (value === undefined || !Number.isFinite(value)) return fallbackColor;
  const ratio = Math.min(1, Math.max(0, (value - style.min) / (style.max - style.min)));
  return interpolateHex(style.startColor, style.endColor, ratio);
}

export function parseMapTrackColorStyle(value: unknown): MapTrackColorStyle {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { mode: "fixed" };
  const record = value as Record<string, unknown>;
  if (record.mode !== "time-series") return { mode: "fixed" };
  const propertyId = cleanText(record.propertyId);
  if (
    !propertyId
    || typeof record.min !== "number"
    || typeof record.max !== "number"
    || !Number.isFinite(record.min)
    || !Number.isFinite(record.max)
    || record.max <= record.min
  ) {
    return { mode: "fixed" };
  }
  return {
    mode: "time-series",
    propertyId,
    min: record.min,
    max: record.max,
    startColor: validHexColor(record.startColor) ? record.startColor : "#2d72d2",
    endColor: validHexColor(record.endColor) ? record.endColor : "#f29d49"
  };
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

function cleanText(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function validHexColor(value: unknown): value is string {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
}
