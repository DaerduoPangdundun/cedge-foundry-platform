import type { MapOpacityStyle } from "../shared/mapTypes";
import type { MapTimeExtent } from "./mapTime";

export const defaultMapTimeOpacityStyle: Extract<MapOpacityStyle, { mode: "time" }> = {
  mode: "time",
  activeOpacity: 1,
  inactiveOpacity: 0.15,
  activeBufferSeconds: 0,
  fadeDurationSeconds: 300,
  hideUntilOccurred: false
};

export function resolvedMapOpacityStyle(
  value: MapOpacityStyle | undefined
): MapOpacityStyle {
  if (!value || value.mode === "fixed") return { mode: "fixed" };
  if (
    !validOpacity(value.activeOpacity)
    || !validOpacity(value.inactiveOpacity)
    || !validDuration(value.activeBufferSeconds)
    || !validDuration(value.fadeDurationSeconds)
  ) {
    return { mode: "fixed" };
  }
  return {
    mode: "time",
    activeOpacity: value.activeOpacity,
    inactiveOpacity: value.inactiveOpacity,
    activeBufferSeconds: value.activeBufferSeconds,
    fadeDurationSeconds: value.fadeDurationSeconds,
    hideUntilOccurred: value.hideUntilOccurred === true
  };
}

export function mapTimeOpacity(
  selectedTime: number | null,
  span: MapTimeExtent | null,
  style: MapOpacityStyle,
  fixedOpacity: number
): number {
  if (
    style.mode === "fixed"
    || selectedTime === null
    || !Number.isFinite(selectedTime)
    || !span
  ) {
    return fixedOpacity;
  }
  if (style.hideUntilOccurred && selectedTime < span.start) return 0;
  const bufferMs = style.activeBufferSeconds * 1000;
  const activeStart = span.start - bufferMs;
  const activeEnd = span.end + bufferMs;
  if (selectedTime >= activeStart && selectedTime <= activeEnd) {
    return style.activeOpacity;
  }
  if (selectedTime < activeStart || style.fadeDurationSeconds === 0) {
    return style.inactiveOpacity;
  }
  const fadeDurationMs = style.fadeDurationSeconds * 1000;
  const ratio = Math.min(1, Math.max(0, (selectedTime - activeEnd) / fadeDurationMs));
  if (ratio >= 1) return style.inactiveOpacity;
  return style.activeOpacity
    + ((style.inactiveOpacity - style.activeOpacity) * ratio);
}

export function mapTimeOpacityForSpans(
  selectedTime: number | null,
  spans: readonly MapTimeExtent[],
  style: MapOpacityStyle,
  fixedOpacity: number
): number {
  if (!spans.length) return fixedOpacity;
  return Math.max(...spans.map((span) => (
    mapTimeOpacity(selectedTime, span, style, fixedOpacity)
  )));
}

function validOpacity(value: number): boolean {
  return Number.isFinite(value) && value >= 0 && value <= 1;
}

function validDuration(value: number): boolean {
  return Number.isFinite(value) && value >= 0 && value <= 31_536_000;
}
