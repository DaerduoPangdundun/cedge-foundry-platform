import { describe, expect, it, vi } from "vitest";
import { mapCategoricalColor } from "../../model/layers/mapLayerStyle";
import {
  absoluteMapObjectTileUrlTemplate,
  mapObjectTileColorExpression,
  mapObjectTileIconExpression,
  mapObjectTileRotationExpression,
  removeStaleObjectTileRuntime,
  updateMapObjectTileSelectionState
} from "./useMapObjectTileRuntime";
import type { MapResolvedPointDisplay } from "../../model/displays/mapDisplays";
import type { MapSelection } from "../../model/shared/mapTypes";

describe("absoluteMapObjectTileUrlTemplate", () => {
  it("resolves API tile templates for MapLibre workers", () => {
    expect(absoluteMapObjectTileUrlTemplate(
      "/api/object-tiles/object-set%3Aone/bindings/{z}/{x}/{y}.mvt?projectId=project-one",
      "http://127.0.0.1:5174"
    )).toBe(
      "http://127.0.0.1:5174/api/object-tiles/object-set%3Aone/bindings/{z}/{x}/{y}.mvt?projectId=project-one"
    );
  });

  it("preserves absolute provider URLs", () => {
    expect(absoluteMapObjectTileUrlTemplate(
      "https://tiles.example.test/objects/{z}/{x}/{y}.mvt",
      "http://127.0.0.1:5174"
    )).toBe("https://tiles.example.test/objects/{z}/{x}/{y}.mvt");
  });

  it("uses the same official categorical mappings for tiles and objects", () => {
    const automatic = {
      mode: "categorical",
      valueSource: { type: "property", propertyId: "vesselType" },
      mapping: "automatic"
    } as const;
    expect(mapObjectTileColorExpression(
      automatic,
      "#000000",
      { Cargo: 12, Tanker: 4 }
    )).toEqual([
      "match",
      ["to-string", ["get", "vesselType"]],
      "Cargo",
      mapCategoricalColor("Cargo", automatic, "#000000"),
      "Tanker",
      mapCategoricalColor("Tanker", automatic, "#000000"),
      "#000000"
    ]);

    expect(mapObjectTileColorExpression({
      ...automatic,
      mapping: "manual",
      manualColors: { Cargo: "#123456" }
    }, "#000000", { Cargo: 12 })).toEqual([
      "match",
      ["to-string", ["get", "vesselType"]],
      "Cargo",
      "#123456",
      "#000000"
    ]);

    expect(mapObjectTileColorExpression({
      ...automatic,
      mapping: "none"
    }, "#000000", { "#abcdef": 2, invalid: 1 })).toEqual([
      "match",
      ["to-string", ["get", "vesselType"]],
      "#abcdef",
      "#abcdef",
      "invalid",
      "#000000",
      "#000000"
    ]);
  });

  it("uses the governed automatic domain for high-scale Object Tile gradients", () => {
    expect(mapObjectTileColorExpression({
      mode: "continuous",
      valueSource: { type: "property", propertyId: "oxygen" },
      domainMode: "automatic",
      min: 0,
      max: 1,
      startColor: "#000000",
      endColor: "#ffffff"
    }, "#ff0000", undefined, [5.6, 8.4])).toEqual([
      "interpolate",
      ["linear"],
      ["to-number", ["get", "oxygen"]],
      5.6,
      "#000000",
      8.4,
      "#ffffff"
    ]);
  });

  it("renders official fixed and property-driven tile icons with rotation", () => {
    const display = {
      id: "icon-1",
      type: "icon",
      visible: true,
      radius: 8,
      radiusStyle: { mode: "fixed" },
      shape: "none",
      iconSource: { type: "fixed", icon: "ship" },
      rotation: { mode: "fixed", degrees: 45 },
      zoom: { min: 0, max: 24 },
      loadingMethod: "tile",
      label: {
        visibility: "hidden",
        presentation: "minimal",
        rows: [{ type: "display-name" }],
        enableHeader: false,
        showMissingData: false,
        zoom: { min: 0, max: 24 }
      },
      cluster: {
        enabled: false,
        radius: 50,
        maxZoom: 14,
        aggregation: "count",
        colorByValue: false,
        radiusByValue: true
      }
    } satisfies MapResolvedPointDisplay;
    expect(mapObjectTileIconExpression(display, "cube")).toBe("⚓");
    expect(mapObjectTileRotationExpression(display)).toBe(45);
    expect(mapObjectTileIconExpression({
      ...display,
      iconSource: { type: "property", propertyId: "markerIcon" }
    }, "cube")).toEqual([
      "match",
      ["to-string", ["get", "markerIcon"]],
      "arrow-up",
      "▲",
      "circle",
      "●",
      "diamond",
      "◆",
      "map-marker",
      "●",
      "ship",
      "⚓",
      "star",
      "★",
      "●"
    ]);
    expect(mapObjectTileRotationExpression({
      ...display,
      rotation: {
        mode: "value",
        valueSource: { type: "property", propertyId: "heading" },
        mapping: "none"
      }
    })).toEqual(["coalesce", ["to-number", ["get", "heading"]], 0]);
  });

  it("updates only the changed tile feature-state selection", () => {
    const setFeatureState = vi.fn();
    const map = { setFeatureState } as unknown as Parameters<
      typeof updateMapObjectTileSelectionState
    >[0];
    const previous = new Map<string, Set<string>>();
    const selections = [tileSelection("vessel-one")];

    updateMapObjectTileSelectionState(
      map,
      "vessel-source",
      "objects",
      "Vessel",
      selections,
      previous
    );
    expect(setFeatureState).toHaveBeenCalledTimes(1);
    expect(setFeatureState).toHaveBeenLastCalledWith(
      {
        source: "vessel-source",
        sourceLayer: "objects",
        id: "vessel-one"
      },
      { selected: true }
    );

    setFeatureState.mockClear();
    updateMapObjectTileSelectionState(
      map,
      "vessel-source",
      "objects",
      "Vessel",
      selections,
      previous
    );
    expect(setFeatureState).not.toHaveBeenCalled();

    updateMapObjectTileSelectionState(
      map,
      "vessel-source",
      "objects",
      "Vessel",
      [tileSelection("vessel-two")],
      previous
    );
    expect(setFeatureState.mock.calls).toEqual([
      [
        {
          source: "vessel-source",
          sourceLayer: "objects",
          id: "vessel-one"
        },
        { selected: false }
      ],
      [
        {
          source: "vessel-source",
          sourceLayer: "objects",
          id: "vessel-two"
        },
        { selected: true }
      ]
    ]);
  });

  it("treats a MapLibre instance without a loaded style as already cleaned up", () => {
    const map = {
      getStyle: vi.fn(() => undefined)
    } as unknown as Parameters<typeof removeStaleObjectTileRuntime>[0];

    expect(() => removeStaleObjectTileRuntime(
      map,
      new Set(),
      new Set()
    )).not.toThrow();
    expect(map.getStyle).toHaveBeenCalledTimes(1);
  });
});

function tileSelection(objectId: string): MapSelection {
  return {
    objectTypeId: "Vessel",
    objectId,
    displayName: objectId,
    bindingId: "position",
    point: {
      id: `Vessel:${objectId}:position`,
      objectTypeId: "Vessel",
      objectId,
      bindingId: "position",
      displayName: objectId,
      longitude: 103.8,
      latitude: 1.3
    },
    renderSource: "tile"
  };
}
