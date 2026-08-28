import type maplibregl from "maplibre-gl";
import { describe, expect, it, vi } from "vitest";
import type { MapLayerState } from "../../model/shared/mapTypes";
import {
  mapGeoshapeRuntimeIds,
  mapGeoshapeRuntimePrefix,
  reconcileMapGeoshapeDisplay
} from "./mapGeoshapeDisplayRuntime";

describe("map geoshape display runtime", () => {
  it("builds isolated fill and line layers from published object geometry", () => {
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
      id: "port-zones",
      name: "Port zones",
      objectType: {
        id: "PortZone",
        properties: [
          { id: "boundary", label: "Boundary", type: "object" },
          { id: "risk", label: "Risk", type: "double" }
        ],
        spatial: {
          pointBindings: [],
          shapeBindings: [{ bindingId: "boundary-shape", propertyId: "boundary" }]
        }
      },
      records: [{
        objectTypeId: "PortZone",
        objectId: "zone-1",
        displayName: "Anchorage",
        properties: {
          boundary: {
            type: "Polygon",
            coordinates: [[
              [103.8, 1.2],
              [103.9, 1.2],
              [103.9, 1.3],
              [103.8, 1.2]
            ]]
          },
          risk: 50
        }
      }],
      points: [],
      excludedObjectIds: [],
      status: "ready",
      visible: true,
      locked: false,
      color: "#2d72d2",
      style: { opacity: 0.9, displays: [] }
    } as unknown as MapLayerState;
    const display = {
      id: "boundary display",
      type: "geoshape",
      visible: true,
      shapeBindingId: "boundary-shape",
      width: 3,
      widthStyle: {
        mode: "value",
        valueSource: { type: "property", propertyId: "risk" },
        mapping: "scaled",
        inputMin: 0,
        inputMax: 100,
        outputMin: 1,
        outputMax: 9
      },
      strokeStyle: "dashed",
      fill: true,
      zoom: { min: 2, max: 18 },
      loadingMethod: "object"
    } as const;
    const ids = reconcileMapGeoshapeDisplay(
      map,
      layer,
      display,
      0.9,
      new Set(),
      new Set(["PortZone:zone-1:boundary-shape"]),
      new Map()
    );
    expect(ids).toEqual(mapGeoshapeRuntimeIds("port-zones", "boundary display"));
    expect(ids.source.startsWith(mapGeoshapeRuntimePrefix("port-zones"))).toBe(true);
    expect(runtimeLayers.has(ids.fill)).toBe(true);
    expect(runtimeLayers.has(ids.line)).toBe(true);
    const source = sources.get(ids.source) as {
      data: { features: Array<{ geometry: { type: string }; properties: { selected: boolean; lineWidth: number } }> };
    };
    expect(source.data.features[0]).toMatchObject({
      geometry: { type: "Polygon" },
      properties: { selected: true, bindingId: "boundary-shape", lineWidth: 5 }
    });
  });
});
