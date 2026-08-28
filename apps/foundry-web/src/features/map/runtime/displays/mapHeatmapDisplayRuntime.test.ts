import type maplibregl from "maplibre-gl";
import { describe, expect, it, vi } from "vitest";
import type { MapLayerState } from "../../model/shared/mapTypes";
import {
  heatmapColorExpression,
  heatmapWeightExpression,
  mapHeatmapRuntimeIds,
  mapHeatmapRuntimePrefix,
  mapHeatmapNormalizedWeight,
  reconcileMapHeatmapDisplay
} from "./mapHeatmapDisplayRuntime";

describe("map heatmap display runtime", () => {
  it("normalizes a numeric property and creates an isolated heatmap layer", () => {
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
      id: "reporting-points",
      objectType: {
        id: "ReportingPoint",
        properties: [{ id: "traffic", type: "double" }],
        spatial: {
          pointBindings: [{
            bindingId: "position",
            longitudePropertyId: "longitude",
            latitudePropertyId: "latitude"
          }]
        }
      },
      records: [
        { objectTypeId: "ReportingPoint", objectId: "low", properties: { traffic: 10 } },
        { objectTypeId: "ReportingPoint", objectId: "high", properties: { traffic: 30 } }
      ],
      points: [{
        id: "ReportingPoint:low:position",
        objectTypeId: "ReportingPoint",
        objectId: "low",
        displayName: "Low",
        bindingId: "position",
        longitude: 103.8,
        latitude: 1.3
      }, {
        id: "ReportingPoint:high:position",
        objectTypeId: "ReportingPoint",
        objectId: "high",
        displayName: "High",
        bindingId: "position",
        longitude: 103.9,
        latitude: 1.4
      }],
      visible: true,
      style: { opacity: 0.8, displays: [] }
    } as unknown as MapLayerState;
    const display = {
      id: "traffic density",
      type: "heatmap",
      visible: true,
      intensity: 1.4,
      radius: 30,
      weightPropertyId: "traffic",
      zoom: { min: 3, max: 18 }
    } as const;
    const ids = reconcileMapHeatmapDisplay(
      map,
      layer,
      display,
      [10, 30],
      new Set(["ReportingPoint:low:position"]),
      new Set(),
      null,
      new Map([["high", 0.5]])
    );
    expect(ids).toEqual(mapHeatmapRuntimeIds("reporting-points", "traffic density"));
    expect(ids.source.startsWith(mapHeatmapRuntimePrefix("reporting-points"))).toBe(true);
    const source = sources.get(ids.source) as {
      data: { features: Array<{ properties: Record<string, unknown> }> };
    };
    expect(source.data.features.map((feature) => feature.properties)).toEqual([
      expect.objectContaining({ weight: 0, filtered: true }),
      expect.objectContaining({ weight: 1, timeOpacity: 0.5 })
    ]);
    expect(runtimeLayers.has(ids.layer)).toBe(true);
  });

  it("uses the selected-time position from an Ontology track geometry source", () => {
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
              { timestamp: "2026-07-28T01:00:00.000Z", value: 2 }
            ],
            longitudeSeries: [
              { timestamp: "2026-07-28T00:00:00.000Z", value: 103 },
              { timestamp: "2026-07-28T01:00:00.000Z", value: 104 }
            ]
          }
        }
      }],
      points: [],
      visible: true,
      style: { opacity: 0.8, displays: [] }
    } as unknown as MapLayerState;
    const display = {
      id: "vessel-density",
      type: "heatmap",
      visible: true,
      intensity: 1,
      radius: 24,
      geometrySource: {
        type: "track",
        bindingId: "reported-track",
        interpolationMode: "linear",
        maxTimeGapSeconds: 3600
      },
      zoom: { min: 0, max: 24 }
    } as const;
    const ids = reconcileMapHeatmapDisplay(
      map,
      layer,
      display,
      undefined,
      new Set(),
      new Set(),
      Date.parse("2026-07-28T00:30:00.000Z"),
      new Map()
    );
    const source = sources.get(ids.source) as {
      data: { features: Array<{ geometry: { coordinates: number[] } }> };
    };
    expect(source.data.features[0]?.geometry.coordinates).toEqual([103.5, 1.5]);
  });

  it("publishes deterministic MapLibre weight and color expressions", () => {
    expect(heatmapWeightExpression()).toContain("case");
    expect(JSON.stringify(heatmapColorExpression())).toContain("heatmap-density");
  });

  it("fails closed while a configured system domain is unavailable", () => {
    expect(mapHeatmapNormalizedWeight(12, undefined)).toBe(0);
    expect(mapHeatmapNormalizedWeight("invalid", [0, 20])).toBe(0);
    expect(mapHeatmapNormalizedWeight(undefined, undefined)).toBe(1);
  });
});
