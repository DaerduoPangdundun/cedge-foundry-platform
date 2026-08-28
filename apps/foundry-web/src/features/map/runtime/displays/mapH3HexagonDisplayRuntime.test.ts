import type maplibregl from "maplibre-gl";
import { latLngToCell } from "h3-js";
import { describe, expect, it, vi } from "vitest";
import type { MapLayerState } from "../../model/shared/mapTypes";
import { mapH3HexagonRuntimeIds, reconcileMapH3HexagonDisplay } from "./mapH3HexagonDisplayRuntime";

describe("map H3 hexagon display runtime", () => {
  it("builds selectable fill and line layers from governed H3 cells", () => {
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
      id: "pond-grid",
      objectType: {
        id: "PondReading",
        properties: [
          { id: "h3Cell", label: "H3 cell", type: "string" },
          { id: "risk", label: "Risk", type: "double" }
        ],
        spatial: {
          pointBindings: [],
          h3Bindings: [{ bindingId: "observation-grid", propertyId: "h3Cell" }]
        }
      },
      records: [{
        objectTypeId: "PondReading",
        objectId: "reading-1",
        displayName: "Pond observation",
        properties: { h3Cell: latLngToCell(1.3, 103.8, 8), risk: 75 }
      }],
      visible: true,
      color: "#2d72d2"
    } as unknown as MapLayerState;
    const display = {
      id: "grid display",
      type: "h3-hexagon",
      visible: true,
      h3BindingId: "observation-grid",
      width: 2,
      widthStyle: {
        mode: "value",
        valueSource: { type: "property", propertyId: "risk" },
        mapping: "none"
      },
      strokeStyle: "solid",
      fill: true,
      zoom: { min: 2, max: 18 }
    } as const;
    const ids = reconcileMapH3HexagonDisplay(
      map,
      layer,
      display,
      0.9,
      new Set(),
      new Set(["PondReading:reading-1:observation-grid"]),
      new Map()
    );
    expect(ids).toEqual(mapH3HexagonRuntimeIds("pond-grid", "grid display"));
    expect(runtimeLayers.has(ids.fill)).toBe(true);
    expect(runtimeLayers.has(ids.line)).toBe(true);
    const source = sources.get(ids.source) as {
      data: { features: Array<{ geometry: { type: string }; properties: { selected: boolean; lineWidth: number } }> };
    };
    expect(source.data.features[0]).toMatchObject({
      geometry: { type: "Polygon" },
      properties: { selected: true, lineWidth: 20 }
    });
  });
});
