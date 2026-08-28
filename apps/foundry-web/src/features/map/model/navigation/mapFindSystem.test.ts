import { describe, expect, it } from "vitest";
import type { MapLayerState } from "../shared/mapTypes";
import {
  mapFindObjectSetFilterExpression,
  mapFindResultsFromSystemRecords,
  normalizedMapFindQuery
} from "./mapFindSystem";

function layer(): MapLayerState {
  return {
    id: "vessels",
    name: "Vessels",
    objectType: {
      id: "Vessel",
      primaryKey: "mmsi",
      displayField: "name",
      properties: [
        { id: "status", type: "string" },
        { id: "mmsi", type: "string" },
        { id: "name", type: "string" },
        { id: "speed", type: "double" }
      ]
    } as unknown as MapLayerState["objectType"],
    records: [
      { objectTypeId: "Vessel", objectId: "vessel-one", properties: {} }
    ],
    points: [{
      id: "vessels:position:vessel-one",
      bindingId: "position",
      objectTypeId: "Vessel",
      objectId: "vessel-one",
      displayName: "Jolly Rover",
      longitude: 103.8,
      latitude: 1.2
    }],
    excludedObjectIds: [],
    status: "ready",
    visible: true,
    locked: false,
    color: "#2d72d2",
    style: { opacity: 1, displays: [] }
  };
}

describe("Map system object find", () => {
  it("combines exact layer membership with bounded string-property search", () => {
    expect(mapFindObjectSetFilterExpression(layer(), "  Jolly   Rover ")).toEqual({
      kind: "group",
      operator: "and",
      clauses: [
        { kind: "object_ids", objectIds: ["vessel-one"] },
        {
          kind: "group",
          operator: "or",
          clauses: [
            {
              kind: "property",
              propertyId: "name",
              operator: "contains",
              value: "Jolly Rover"
            },
            {
              kind: "property",
              propertyId: "mmsi",
              operator: "contains",
              value: "Jolly Rover"
            },
            {
              kind: "property",
              propertyId: "status",
              operator: "contains",
              value: "Jolly Rover"
            }
          ]
        }
      ]
    });
  });

  it("projects only identity-validated system records onto existing map points", () => {
    expect(mapFindResultsFromSystemRecords(layer(), [{
      objectTypeId: "Vessel",
      objectId: "vessel-one",
      properties: { name: "Jolly Rover" }
    }])).toHaveLength(1);
    expect(mapFindResultsFromSystemRecords(layer(), [{
      objectTypeId: "Port",
      objectId: "vessel-one",
      properties: { name: "Invented cross-type result" }
    }])).toEqual([]);
  });

  it("derives governed find points from Ontology bindings for tile-only layers", () => {
    const tileLayer = layer();
    tileLayer.records = [];
    tileLayer.points = [];
    tileLayer.membershipMode = "all";
    tileLayer.objectType = {
      ...tileLayer.objectType,
      spatial: {
        pointBindings: [{
          bindingId: "position",
          longitudePropertyId: "longitude",
          latitudePropertyId: "latitude"
        }]
      }
    };

    expect(mapFindResultsFromSystemRecords(tileLayer, [{
      objectTypeId: "Vessel",
      objectId: "vessel-tile",
      displayName: "Tile Vessel",
      properties: { longitude: 103.81, latitude: 1.29 }
    }])).toEqual([{
      objectType: tileLayer.objectType,
      record: {
        objectTypeId: "Vessel",
        objectId: "vessel-tile",
        displayName: "Tile Vessel",
        properties: { longitude: 103.81, latitude: 1.29 }
      },
      point: {
        id: "Vessel:vessel-tile:position",
        objectTypeId: "Vessel",
        objectId: "vessel-tile",
        displayName: "Tile Vessel",
        bindingId: "position",
        longitude: 103.81,
        latitude: 1.29
      }
    }]);
  });

  it("uses typed equality for numeric Ontology properties", () => {
    const filter = mapFindObjectSetFilterExpression(layer(), "12.5");
    expect(JSON.stringify(filter)).toContain(
      JSON.stringify({
        kind: "property",
        propertyId: "speed",
        operator: "equals",
        value: 12.5
      })
    );
  });

  it("normalizes and bounds user search input", () => {
    expect(normalizedMapFindQuery("  VTIS   East ")).toBe("VTIS East");
    expect(normalizedMapFindQuery("x".repeat(250))).toHaveLength(200);
  });
});
