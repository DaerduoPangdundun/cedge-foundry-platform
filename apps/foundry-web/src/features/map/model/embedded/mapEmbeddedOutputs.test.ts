import { describe, expect, it } from "vitest";
import type { PlatformObjectRecord } from "#shared/objects";
import type { ObjectType } from "../../../../shared/types";
import { defaultMapLayerStyle, type MapLayerState } from "../shared/mapTypes";
import {
  mapEmbeddedObjectFilterPointKeys,
  mapSelectedObjectRecords,
  mapVisibleObjectRecords
} from "./mapEmbeddedOutputs";

const records: PlatformObjectRecord[] = [
  record("vessel-1"),
  record("vessel-2"),
  record("vessel-3")
];
const layer: MapLayerState = {
  id: "vessels",
  name: "Vessels",
  objectType: { id: "Vessel", properties: [] } as unknown as ObjectType,
  records,
  points: records.map((item, index) => ({
    id: `point-${index}`,
    objectTypeId: item.objectTypeId,
    objectId: item.objectId,
    displayName: item.displayName ?? item.objectId,
    bindingId: "position",
    longitude: 103.8 + index,
    latitude: 1.3
  })),
  excludedObjectIds: ["vessel-3"],
  status: "ready",
  visible: true,
  locked: false,
  color: "#2d72d2",
  style: defaultMapLayerStyle
};

describe("embedded Map outputs", () => {
  it("resolves selected records and deduplicates objects selected through multiple bindings", () => {
    expect(mapSelectedObjectRecords([layer], [
      selection("vessel-1", "position"),
      selection("vessel-1", "alternate-position"),
      selection("missing", "position")
    ])).toEqual([records[0]]);
  });

  it("emits only rendered objects inside the viewport", () => {
    expect(mapVisibleObjectRecords({
      bounds: { contains: ([longitude]) => longitude < 105 },
      filteredPointKeys: new Set(["Vessel:vessel-2:position"]),
      layers: [layer],
      zoom: 5
    })).toEqual([records[0]]);
  });

  it("emits no objects from hidden layers or displays outside their zoom range", () => {
    const hiddenLayer = { ...layer, visible: false };
    expect(mapVisibleObjectRecords({
      filteredPointKeys: new Set(),
      layers: [hiddenLayer],
      zoom: 5
    })).toEqual([]);
    const zoomLayer = {
      ...layer,
      style: {
        ...layer.style,
        displays: layer.style.displays.map((display) => (
          "zoom" in display ? { ...display, zoom: { min: 8, max: 12 } } : display
        ))
      }
    };
    expect(mapVisibleObjectRecords({
      filteredPointKeys: new Set(),
      layers: [zoomLayer],
      zoom: 5
    })).toEqual([]);
  });

  it("filters only the bound object type and keeps declared ObjectSet members", () => {
    expect([...mapEmbeddedObjectFilterPointKeys([layer], [{
      objectTypeId: "Vessel",
      objectIds: ["vessel-2"]
    }])]).toEqual([
      "Vessel:vessel-1:position",
      "Vessel:vessel-3:position"
    ]);
    expect(mapEmbeddedObjectFilterPointKeys([layer], [{
      objectTypeId: "Port",
      objectIds: []
    }]).size).toBe(0);
  });

  it("intersects multiple filters for the same object type", () => {
    expect([...mapEmbeddedObjectFilterPointKeys([layer], [
      { objectTypeId: "Vessel", objectIds: ["vessel-1", "vessel-2"] },
      { objectTypeId: "Vessel", objectIds: ["vessel-2", "vessel-3"] }
    ])]).toEqual([
      "Vessel:vessel-1:position",
      "Vessel:vessel-3:position"
    ]);
  });

  it("evaluates object set filter predicates and property presence against loaded records", () => {
    const predicateLayer = {
      ...layer,
      records: records.map((candidate, index) => ({
        ...candidate,
        properties: index === 1
          ? { status: "active", region: "north" }
          : { status: "inactive" }
      }))
    };
    expect([...mapEmbeddedObjectFilterPointKeys([predicateLayer], [{
      objectTypeId: "Vessel",
      propertyPresence: ["region"],
      predicates: [{ propertyId: "status", operator: "equals", value: "active" }]
    }])]).toEqual([
      "Vessel:vessel-1:position",
      "Vessel:vessel-3:position"
    ]);
  });
});

function record(objectId: string): PlatformObjectRecord {
  return {
    objectTypeId: "Vessel",
    objectId,
    displayName: objectId,
    properties: { status: "active" }
  };
}

function selection(objectId: string, bindingId: string) {
  return {
    objectTypeId: "Vessel",
    objectId,
    displayName: objectId,
    bindingId,
    point: {
      id: `${objectId}:${bindingId}`,
      objectTypeId: "Vessel",
      objectId,
      displayName: objectId,
      bindingId,
      longitude: 103.8,
      latitude: 1.3
    }
  };
}
