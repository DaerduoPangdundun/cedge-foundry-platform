import { describe, expect, it, vi } from "vitest";
import type { LayerSpecification } from "maplibre-gl";
import type { MapOverlayState } from "../../model/overlays/mapOverlays";
import type { MapLayerState } from "../../model/shared/mapTypes";
import {
  reconcileMapLayerOrder,
  savedMapLibreLayerOrder
} from "./useMapLayerOrderRuntime";

const layers = [
  { id: "layer-a" },
  { id: "layer-b" }
] as MapLayerState[];
const overlays = [
  { resourceId: "overlay-a" },
  { resourceId: "overlay-b" }
] as MapOverlayState[];
const styleLayers = [
  { id: "basemap", type: "background" },
  {
    id: "map-object-tile-layer-b-circle",
    type: "circle",
    metadata: { platformMapLayerId: "layer-b" }
  },
  { id: "map-overlay-overlay-b-fill", type: "fill" },
  {
    id: "map-object-tile-layer-a-circle",
    type: "circle",
    metadata: { platformMapLayerId: "layer-a" }
  },
  { id: "map-overlay-overlay-a-fill", type: "fill" },
  {
    id: "map-object-tile-layer-a-symbol",
    type: "symbol",
    metadata: { platformMapLayerId: "layer-a" }
  },
  { id: "map-tools-selection", type: "line" }
] as LayerSpecification[];

describe("savedMapLibreLayerOrder", () => {
  it("turns the saved top-first panel order into MapLibre bottom-first order", () => {
    expect(savedMapLibreLayerOrder(styleLayers, layers, overlays)).toEqual([
      "map-overlay-overlay-b-fill",
      "map-overlay-overlay-a-fill",
      "map-object-tile-layer-b-circle",
      "map-object-tile-layer-a-circle",
      "map-object-tile-layer-a-symbol"
    ]);
  });
});

describe("reconcileMapLayerOrder", () => {
  it("places saved layers below existing foreground tools", () => {
    const moveLayer = vi.fn();
    const map = {
      getStyle: () => ({ version: 8 as const, sources: {}, layers: styleLayers }),
      getLayer: (id: string) => styleLayers.find((layer: { id: string }) => layer.id === id),
      moveLayer
    };

    reconcileMapLayerOrder(map as never, layers, overlays);

    expect(moveLayer.mock.calls).toEqual([
      ["map-overlay-overlay-b-fill", "map-tools-selection"],
      ["map-overlay-overlay-a-fill", "map-tools-selection"],
      ["map-object-tile-layer-b-circle", "map-tools-selection"],
      ["map-object-tile-layer-a-circle", "map-tools-selection"],
      ["map-object-tile-layer-a-symbol", "map-tools-selection"]
    ]);
  });
});
