import { describe, expect, it } from "vitest";
import type { ObjectType } from "../../../../shared/types";
import { defaultMapLayerStyle, type MapLayerState } from "../shared/mapTypes";
import { mapViewportAutoZoomPoints, mapViewportAutoZoomSignature } from "./mapViewportAutoZoom";

function layer(): MapLayerState {
  return {
    id: "vessels",
    name: "Vessels",
    objectType: { id: "Vessel", properties: [] } as unknown as ObjectType,
    records: [
      { objectTypeId: "Vessel", objectId: "v1", properties: {} },
      { objectTypeId: "Vessel", objectId: "v2", properties: {} }
    ],
    points: [
      { id: "p1", objectTypeId: "Vessel", objectId: "v1", displayName: "V1", bindingId: "position", longitude: 103.8, latitude: 1.2 },
      { id: "p2", objectTypeId: "Vessel", objectId: "v2", displayName: "V2", bindingId: "position", longitude: 104.2, latitude: 1.4 }
    ],
    excludedObjectIds: [],
    status: "ready",
    visible: true,
    locked: false,
    color: "#2d72d2",
    style: defaultMapLayerStyle
  };
}

describe("Map viewport auto zoom", () => {
  it("targets only the configured object set", () => {
    expect(mapViewportAutoZoomPoints({
      layers: [layer()],
      mode: "objectSet",
      selectedTime: null,
      targets: [{ objectId: "v2", objectTypeId: "Vessel" }]
    })).toEqual([[104.2, 1.4]]);
  });

  it("uses rendered points for all-objects mode and excludes filtered points", () => {
    expect(mapViewportAutoZoomPoints({
      excludedPointKeys: new Set(["Vessel:v1:position"]),
      layers: [layer()],
      mode: "allObjects",
      selectedTime: null
    })).toEqual([[104.2, 1.4]]);
  });

  it("does not fit objects excluded by the layer runtime", () => {
    const excluded = layer();
    excluded.excludedObjectIds = ["v2"];
    expect(mapViewportAutoZoomPoints({
      layers: [excluded],
      mode: "allObjects",
      selectedTime: null
    })).toEqual([[103.8, 1.2]]);
  });

  it("keeps the target signature order independent", () => {
    expect(mapViewportAutoZoomSignature([[104.2, 1.4], [103.8, 1.2]])).toBe(
      mapViewportAutoZoomSignature([[103.8, 1.2], [104.2, 1.4]])
    );
  });
});
