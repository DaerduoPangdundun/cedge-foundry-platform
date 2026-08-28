import type maplibregl from "maplibre-gl";
import { describe, expect, it, vi } from "vitest";
import type { MapLayerState } from "../../model/shared/mapTypes";
import {
  reconcileMapTrackDisplay,
  trackColorExpression,
  trackStrokeDasharray
} from "./mapTrackDisplayRuntime";

describe("map track display runtime", () => {
  it("colors exact breadcrumb samples from a published time-series property", () => {
    const sources = new Map<string, unknown>();
    const runtimeLayers = new Map<string, unknown>();
    const map = {
      getSource: (id: string) => sources.get(id),
      addSource: (id: string, source: unknown) => sources.set(id, source),
      getLayer: (id: string) => runtimeLayers.get(id),
      addLayer: (layer: { id: string }) => runtimeLayers.set(layer.id, layer),
      setPaintProperty: vi.fn(),
      setLayerZoomRange: vi.fn(),
      setLayoutProperty: vi.fn()
    } as unknown as maplibregl.Map;
    const layer = {
      id: "vessels",
      objectType: {
        id: "Vessel",
        properties: [],
        timeSeriesProperties: [{ propertyId: "speed", valueType: "number" }],
        spatial: {
          pointBindings: [],
          trackBindings: [{
            bindingId: "reported-track",
            latitudeTimeSeriesPropertyId: "latitudeSeries",
            longitudeTimeSeriesPropertyId: "longitudeSeries"
          }]
        }
      },
      records: [{
        objectTypeId: "Vessel",
        objectId: "vessel-1",
        displayName: "Vessel 1",
        properties: {},
        timeSeries: {
          properties: {
            latitudeSeries: [
              { timestamp: "2026-07-28T00:00:00.000Z", value: 1 },
              { timestamp: "2026-07-28T01:00:00.000Z", value: 2 },
              { timestamp: "2026-07-28T02:00:00.000Z", value: 3 }
            ],
            longitudeSeries: [
              { timestamp: "2026-07-28T00:00:00.000Z", value: 103 },
              { timestamp: "2026-07-28T01:00:00.000Z", value: 104 },
              { timestamp: "2026-07-28T02:00:00.000Z", value: 105 }
            ],
            speed: [
              { timestamp: "2026-07-28T00:00:00.000Z", value: 0 },
              { timestamp: "2026-07-28T01:00:00.000Z", value: 10 },
              { timestamp: "2026-07-28T02:00:00.000Z", value: 20 }
            ]
          }
        }
      }],
      points: [],
      visible: true,
      color: "#2d72d2",
      style: { opacity: 0.8, displays: [] }
    } as unknown as MapLayerState;
    const ids = reconcileMapTrackDisplay(
      map,
      layer,
      {
        id: "breadcrumbs",
        type: "track-breadcrumb",
        visible: true,
        trackBindingId: "reported-track",
        interpolationMode: "linear",
        maxTimeGapSeconds: 3600,
        width: 2,
        radius: 4,
        strokeStyle: "dashed",
        color: {
          mode: "time-series",
          propertyId: "speed",
          min: 0,
          max: 10,
          startColor: "#000000",
          endColor: "#ffffff"
        },
        zoom: { min: 0, max: 24 }
      },
      0.8,
      { mode: "fixed" },
      new Set(),
      null,
      {
        start: Date.parse("2026-07-28T00:00:00.000Z"),
        end: Date.parse("2026-07-28T01:00:00.000Z")
      }
    );
    const source = sources.get(ids.source) as {
      data: { features: Array<{ properties: Record<string, unknown> }> };
    };
    expect(source.data.features.map((feature) => feature.properties.color)).toEqual([
      "#000000",
      "#ffffff"
    ]);
    expect(source.data.features.map((feature) => feature.properties.timestamp)).toEqual([
      "2026-07-28T00:00:00.000Z",
      "2026-07-28T01:00:00.000Z"
    ]);
    expect(map.setPaintProperty).toHaveBeenCalledWith(
      ids.breadcrumbs,
      "circle-color",
      trackColorExpression("#2d72d2")
    );
    expect(map.setPaintProperty).toHaveBeenCalledWith(
      ids.line,
      "line-dasharray",
      trackStrokeDasharray("dashed")
    );

    const lineIds = reconcileMapTrackDisplay(
      map,
      layer,
      {
        id: "line",
        type: "track-line",
        visible: true,
        trackBindingId: "reported-track",
        interpolationMode: "linear",
        maxTimeGapSeconds: 3600,
        width: 2,
        radius: 4,
        strokeStyle: "solid",
        color: { mode: "fixed" },
        zoom: { min: 0, max: 24 }
      },
      0.8,
      {
        mode: "time",
        activeOpacity: 1,
        inactiveOpacity: 0.1,
        activeBufferSeconds: 0,
        fadeDurationSeconds: 3600,
        hideUntilOccurred: false
      },
      new Set(),
      Date.parse("2026-07-28T01:30:00.000Z"),
      null
    );
    const lineSource = sources.get(lineIds.source) as {
      data: { features: Array<{ properties: Record<string, unknown> }> };
    };
    expect(lineSource.data.features.map((feature) => feature.properties.timeOpacity)).toEqual([
      0.55,
      1
    ]);
  });
});
