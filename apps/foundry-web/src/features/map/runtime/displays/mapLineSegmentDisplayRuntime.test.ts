import type maplibregl from "maplibre-gl";
import { describe, expect, it, vi } from "vitest";
import type { MapLayerState } from "../../model/shared/mapTypes";
import { reconcileMapLineSegmentDisplay } from "./mapLineSegmentDisplayRuntime";

describe("map line segment display runtime", () => {
  it("materializes Function-driven stroke widths on each object segment", () => {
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
    const functionSource = {
      type: "function" as const,
      functionId: "route-width",
      version: "1.0.0",
      objectInputId: "routes",
      outputId: "widthByRoute",
      identityPath: "objectId"
    };
    const layer = {
      id: "routes",
      objectType: {
        id: "Route",
        properties: [],
        spatial: {
          pointBindings: [{
            bindingId: "origin",
            longitudePropertyId: "originLongitude",
            latitudePropertyId: "originLatitude"
          }, {
            bindingId: "destination",
            longitudePropertyId: "destinationLongitude",
            latitudePropertyId: "destinationLatitude"
          }]
        }
      },
      records: [{
        objectTypeId: "Route",
        objectId: "route-1",
        displayName: "Route 1",
        properties: {
          originLongitude: 103.8,
          originLatitude: 1.2,
          destinationLongitude: 103.9,
          destinationLatitude: 1.3
        }
      }],
      visible: true,
      color: "#2d72d2"
    } as unknown as MapLayerState;
    const ids = reconcileMapLineSegmentDisplay(map, layer, {
      id: "route-lines",
      type: "line-segment",
      visible: true,
      sourceBindingId: "origin",
      targetBindingId: "destination",
      width: 2,
      widthStyle: { mode: "value", valueSource: functionSource, mapping: "none" },
      strokeStyle: "solid",
      arrows: true,
      zoom: { min: 0, max: 24 }
    }, 1, new Set(), new Map(), {
      "route-width:1.0.0:routes:widthByRoute:objectId": { "route-1": 8 }
    });

    const source = sources.get(ids.source) as {
      data: { features: Array<{ properties: { lineWidth: number } }> };
    };
    expect(source.data.features[0]?.properties.lineWidth).toBe(8);
    expect(runtimeLayers.has(ids.line)).toBe(true);
    expect(runtimeLayers.has(ids.arrows)).toBe(true);
  });
});
