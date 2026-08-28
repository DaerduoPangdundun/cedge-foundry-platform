import type maplibregl from "maplibre-gl";
import { describe, expect, it, vi } from "vitest";
import type { MapOverlayState } from "../../model/overlays/mapOverlays";
import {
  mapOverlayRuntimeIds,
  reconcileMapOverlay,
  removeMapOverlayRuntime
} from "./mapOverlayRuntime";

function mapMock() {
  const sources = new Map<string, unknown>();
  const layers = new Map<string, {
    id: string;
    type: string;
    source?: string;
    minzoom?: number;
    maxzoom?: number;
    "source-layer"?: string;
  }>();
  return {
    sources,
    layers,
    map: {
      getSource: (id: string) => sources.get(id),
      addSource: (id: string, source: unknown) => sources.set(id, source),
      removeSource: (id: string) => sources.delete(id),
      getLayer: (id: string) => layers.get(id),
      addLayer: (layer: { id: string; type: string }) => layers.set(layer.id, layer),
      removeLayer: (id: string) => layers.delete(id),
      setPaintProperty: vi.fn(),
      setLayoutProperty: vi.fn()
    } as unknown as maplibregl.Map
  };
}

describe("map overlay runtime", () => {
  it("creates and updates constrained GeoJSON displays", () => {
    const runtime = mapMock();
    const overlay: MapOverlayState = {
      projectId: "project-one",
      resourceId: "shipping-layer",
      name: "Shipping",
      tags: [],
      visible: true,
      opacity: 0.8,
      source: {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] }
      },
      displays: [
        { id: "area", type: "fill", color: "#2d72d2", opacity: 0.4, minZoom: 0, maxZoom: 24 },
        { id: "border", type: "line", color: "#0055aa", width: 3, opacity: 1, minZoom: 0, maxZoom: 24 }
      ]
    };
    const ids = reconcileMapOverlay(runtime.map, overlay);
    expect(ids).toEqual(mapOverlayRuntimeIds(overlay));
    expect(runtime.sources.has(ids.source)).toBe(true);
    expect(ids.layers.map((id) => runtime.layers.get(id)?.type)).toEqual(["fill", "line"]);
    const fillOpacityCall = vi.mocked(runtime.map.setPaintProperty).mock.calls.find(
      ([layerId, property]) => layerId === ids.layers[0] && property === "fill-opacity"
    );
    expect(fillOpacityCall?.[2]).toBeCloseTo(0.32);
    removeMapOverlayRuntime(runtime.map, overlay);
    expect(runtime.sources.size).toBe(0);
    expect(runtime.layers.size).toBe(0);
  });

  it("creates a raster source and applies instance opacity", () => {
    const runtime = mapMock();
    const overlay: MapOverlayState = {
      projectId: "project-one",
      resourceId: "imagery",
      name: "Imagery",
      tags: [],
      visible: false,
      opacity: 0.5,
      source: {
        type: "raster",
        tiles: ["https://tiles.example.test/{z}/{x}/{y}.png"],
        tileSize: 512,
        minZoom: 0,
        maxZoom: 18
      },
      displays: [{
        id: "raster",
        type: "raster",
        opacity: 0.6,
        sampling: "linear",
        minZoom: 0,
        maxZoom: 24
      }]
    };
    const ids = reconcileMapOverlay(runtime.map, overlay);
    expect(runtime.layers.get(ids.layers[0]!)?.type).toBe("raster");
    expect(runtime.map.setPaintProperty).toHaveBeenCalledWith(
      ids.layers[0],
      "raster-opacity",
      0.3
    );
    expect(runtime.map.setLayoutProperty).toHaveBeenCalledWith(
      ids.layers[0],
      "visibility",
      "none"
    );
  });

  it("creates a constrained MVT vector display with its source layer", () => {
    const runtime = mapMock();
    const overlay: MapOverlayState = {
      projectId: "project-one",
      resourceId: "shipping-lanes",
      name: "Shipping lanes",
      tags: [],
      visible: true,
      opacity: 1,
      source: {
        type: "vector",
        tiles: ["https://tiles.example.test/lanes/{z}/{x}/{y}.pbf"],
        minZoom: 2,
        maxZoom: 16
      },
      displays: [{
        id: "shipping-lanes",
        type: "line",
        sourceLayer: "lanes",
        color: "#137cbd",
        width: 2,
        opacity: 0.9,
        minZoom: 4,
        maxZoom: 14
      }]
    };

    const ids = reconcileMapOverlay(runtime.map, overlay);

    expect(runtime.sources.get(ids.source)).toEqual({
      type: "vector",
      tiles: ["https://tiles.example.test/lanes/{z}/{x}/{y}.pbf"],
      minzoom: 2,
      maxzoom: 16
    });
    expect(runtime.layers.get(ids.layers[0]!)).toMatchObject({
      type: "line",
      "source-layer": "lanes",
      minzoom: 4,
      maxzoom: 14
    });
  });

  it("namespaces Mapbox JSON sources and layers and applies instance opacity", () => {
    const runtime = mapMock();
    const overlay: MapOverlayState = {
      projectId: "project-one",
      resourceId: "advanced-style",
      name: "Advanced style",
      tags: [],
      visible: true,
      opacity: 0.5,
      source: {
        type: "mapbox",
        document: {
          sources: {
            ports: {
              type: "geojson",
              data: { type: "FeatureCollection", features: [] }
            }
          },
          layers: [{
            id: "ports",
            type: "circle",
            source: "ports",
            paint: { "circle-opacity": 0.8 }
          }]
        }
      },
      displays: []
    };

    const ids = reconcileMapOverlay(runtime.map, overlay);

    expect(ids.sources).toHaveLength(1);
    expect(runtime.sources.has(ids.sources[0]!)).toBe(true);
    expect(runtime.layers.get(ids.layers[0]!)).toMatchObject({
      type: "circle",
      source: ids.sources[0]
    });
    expect(runtime.map.setPaintProperty).toHaveBeenCalledWith(
      ids.layers[0],
      "circle-opacity",
      0.4
    );
    removeMapOverlayRuntime(runtime.map, overlay);
    expect(runtime.sources.size).toBe(0);
    expect(runtime.layers.size).toBe(0);
  });
});
