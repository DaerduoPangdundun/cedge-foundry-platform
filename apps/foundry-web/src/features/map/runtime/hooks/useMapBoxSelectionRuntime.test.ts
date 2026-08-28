import { describe, expect, it } from "vitest";
import {
  defaultMapLayerStyle,
  type MapLayerState
} from "../../model/shared/mapTypes";
import { mapLayerRuntimeId } from "../../model/data/mapData";
import { mapBoxSelectableLayerIds } from "./useMapBoxSelectionRuntime";

describe("Map box selection runtime", () => {
  it("queries selectable object, object-tile, and annotation layers", () => {
    const visiblePointLayerId = mapLayerRuntimeId("visible", "points");
    const layerIds = new Set([
      visiblePointLayerId,
      "visible-tile-circle",
      "locked-tile-circle",
      "map-tools-annotation-point"
    ]);
    const map = {
      getLayer: (id: string) => layerIds.has(id) ? { id } : undefined,
      getStyle: () => ({
        layers: [{
          id: "visible-tile-circle",
          metadata: {
            platformMapLayerId: "visible",
            platformObjectTile: true
          }
        }, {
          id: "locked-tile-circle",
          metadata: {
            platformMapLayerId: "locked",
            platformObjectTile: true
          }
        }, {
          id: "visible-choropleth",
          metadata: {
            platformMapLayerId: "visible",
            platformChoropleth: true
          }
        }]
      })
    };

    expect(mapBoxSelectableLayerIds(
      map as Parameters<typeof mapBoxSelectableLayerIds>[0],
      [layer("visible", false), layer("locked", true)]
    )).toEqual([
      visiblePointLayerId,
      "visible-tile-circle",
      "map-tools-annotation-point"
    ]);
  });
});

function layer(id: string, locked: boolean): MapLayerState {
  return {
    id,
    name: id,
    objectType: { id: "Vessel" } as MapLayerState["objectType"],
    records: [],
    points: [],
    excludedObjectIds: [],
    visible: true,
    locked,
    color: "#2d72d2",
    style: defaultMapLayerStyle,
    status: "ready"
  };
}
