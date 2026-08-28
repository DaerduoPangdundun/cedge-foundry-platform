import { describe, expect, it } from "vitest";
import {
  mapTimeOpacity,
  mapTimeOpacityForSpans,
  resolvedMapOpacityStyle
} from "./mapTimeOpacity";

const style = {
  mode: "time",
  activeOpacity: 1,
  inactiveOpacity: 0.2,
  activeBufferSeconds: 10,
  fadeDurationSeconds: 20,
  hideUntilOccurred: false
} as const;

describe("map time opacity", () => {
  it("uses active buffers and fades only after an event becomes inactive", () => {
    const span = { start: 100_000, end: 120_000 };
    expect(mapTimeOpacity(90_000, span, style, 0.8)).toBe(1);
    expect(mapTimeOpacity(120_000, span, style, 0.8)).toBe(1);
    expect(mapTimeOpacity(140_000, span, style, 0.8)).toBeCloseTo(0.6);
    expect(mapTimeOpacity(160_000, span, style, 0.8)).toBe(0.2);
    expect(mapTimeOpacity(80_000, span, style, 0.8)).toBe(0.2);
  });

  it("hides future events and uses the strongest matching span", () => {
    expect(mapTimeOpacity(90_000, { start: 100_000, end: 100_000 }, {
      ...style,
      hideUntilOccurred: true
    }, 0.8)).toBe(0);
    expect(mapTimeOpacityForSpans(110_000, [
      { start: 0, end: 0 },
      { start: 100_000, end: 120_000 }
    ], style, 0.8)).toBe(1);
    expect(mapTimeOpacityForSpans(110_000, [], style, 0.8)).toBe(0.8);
  });

  it("fails closed to fixed mode for invalid settings", () => {
    expect(resolvedMapOpacityStyle({
      ...style,
      activeOpacity: 2
    })).toEqual({ mode: "fixed" });
    expect(resolvedMapOpacityStyle(style)).toEqual(style);
  });
});
