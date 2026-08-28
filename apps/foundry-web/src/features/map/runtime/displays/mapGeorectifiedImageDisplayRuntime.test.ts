import type maplibregl from "maplibre-gl";
import { describe, expect, it, vi } from "vitest";
import type { MapLayerState } from "../../model/shared/mapTypes";
import {
  mapGeorectifiedImageDisplayRuntimePrefix,
  reconcileMapGeorectifiedImageDisplay
} from "./mapGeorectifiedImageDisplayRuntime";

describe("map georectified image display runtime", () => {
  it("renders the governed object image in MapLibre corner order with a selectable hit layer", () => {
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
      id: "aerial-scenes",
      objectType: {
        id: "AerialScene",
        properties: [
          { id: "image_url", type: "string" },
          {
            id: "bounds",
            type: "geoshape",
            typeClasses: [{ kind: "geo", name: "bounds.image_url" }]
          }
        ],
        spatial: {
          pointBindings: [],
          shapeBindings: [{ bindingId: "image-bounds", propertyId: "bounds" }]
        }
      },
      records: [{
        objectTypeId: "AerialScene",
        objectId: "scene-1",
        displayName: "Port aerial",
        properties: {
          image_url: "https://example.com/port.png",
          bounds: {
            type: "Polygon",
            coordinates: [[
              [103.7, 1.2],
              [103.7, 1.3],
              [103.8, 1.3],
              [103.8, 1.2],
              [103.7, 1.2]
            ]]
          }
        }
      }],
      visible: true,
      color: "#2d72d2"
    } as unknown as MapLayerState;
    const display = {
      id: "image-display",
      type: "georectified-image",
      visible: true,
      imageUrlPropertyId: "image_url",
      boundsPropertyId: "bounds",
      shapeBindingId: "image-bounds",
      zoom: { min: 3, max: 18 }
    } as const;

    const runtime = reconcileMapGeorectifiedImageDisplay(
      map,
      layer,
      display,
      0.8,
      new Set(),
      new Set(["AerialScene:scene-1:image-bounds"]),
      new Map()
    );

    const prefix = mapGeorectifiedImageDisplayRuntimePrefix(layer.id, display.id);
    const imageSource = [...sources.entries()].find(([id]) => (
      id.startsWith(prefix) && id.endsWith("-source") && !id.endsWith("hit-source")
    ))?.[1] as { url: string; coordinates: Array<[number, number]> };
    expect(imageSource).toMatchObject({
      type: "image",
      url: "https://example.com/port.png",
      coordinates: [
        [103.7, 1.3],
        [103.8, 1.3],
        [103.8, 1.2],
        [103.7, 1.2]
      ]
    });
    expect(runtimeLayers.has(runtime.hitLayerId)).toBe(true);
    expect(runtime.expectedIds.has(runtime.hitLayerId)).toBe(true);
    const hitSource = sources.get(`${prefix}hit-source`) as {
      data: { features: Array<{ properties: Record<string, unknown> }> };
    };
    expect(hitSource.data.features[0]?.properties).toMatchObject({
      objectId: "scene-1",
      bindingId: "image-bounds",
      selected: true
    });
  });
});
