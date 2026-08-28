import { describe, expect, it } from "vitest";
import type { PlatformObjectRecord } from "#shared/objects";
import {
  mapTimelineEventColor,
  resolvedMapTimelineEventColorStyle
} from "./mapTimelineEventColor";

const record: PlatformObjectRecord = {
  objectTypeId: "WeatherObservation",
  objectId: "weather-1",
  properties: { forecast: "Thundery showers", rainfall: 25 }
};

describe("timeline event color", () => {
  it("restores only explicit property-backed categorical configuration", () => {
    expect(resolvedMapTimelineEventColorStyle({
      mode: "categorical",
      propertyId: " forecast ",
      palette: ["#112233", "invalid", "#abcdef"]
    })).toEqual({
      mode: "categorical",
      propertyId: "forecast",
      palette: ["#112233", "#abcdef"]
    });
    expect(resolvedMapTimelineEventColorStyle({
      mode: "categorical",
      propertyId: ""
    })).toEqual({ mode: "fixed" });
  });

  it("assigns stable category colors from live object properties", () => {
    const style = {
      mode: "categorical" as const,
      propertyId: "forecast",
      palette: ["#112233", "#abcdef"]
    };
    const first = mapTimelineEventColor(record, style, "#2d72d2");
    expect(["#112233", "#abcdef"]).toContain(first);
    expect(mapTimelineEventColor(record, style, "#2d72d2")).toBe(first);
  });

  it("restores and interpolates governed numeric timeline colors", () => {
    const style = resolvedMapTimelineEventColorStyle({
      mode: "continuous",
      propertyId: " rainfall ",
      min: 0,
      max: 100,
      startColor: "#000000",
      endColor: "#ffffff"
    });
    expect(style).toEqual({
      mode: "continuous",
      propertyId: "rainfall",
      min: 0,
      max: 100,
      startColor: "#000000",
      endColor: "#ffffff"
    });
    expect(mapTimelineEventColor(record, style, "#2d72d2")).toBe("#404040");
    expect(mapTimelineEventColor({
      ...record,
      properties: { rainfall: 200 }
    }, style, "#2d72d2")).toBe("#ffffff");
  });

  it("rejects incomplete numeric timeline color contracts", () => {
    expect(resolvedMapTimelineEventColorStyle({
      mode: "continuous",
      propertyId: "rainfall",
      min: 100,
      max: 0,
      startColor: "#000000",
      endColor: "#ffffff"
    })).toEqual({ mode: "fixed" });
  });

  it("fails closed to the layer color for absent or non-scalar values", () => {
    expect(mapTimelineEventColor(record, {
      mode: "categorical",
      propertyId: "missing"
    }, "#2d72d2")).toBe("#2d72d2");
    expect(mapTimelineEventColor({
      ...record,
      properties: { forecast: ["rain"] }
    }, {
      mode: "categorical",
      propertyId: "forecast"
    }, "#2d72d2")).toBe("#2d72d2");
  });
});
