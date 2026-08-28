import { describe, expect, it } from "vitest";
import {
  defaultMapLayerStyle,
  type MapLayerState
} from "../../model/shared/mapTypes";
import type { MapTimeBinding } from "../../model/time/mapTime";
import {
  mapTimeDomainKey,
  mapTimeDomainSources,
  mapTimeExtentFromSystemDomains
} from "./useMapTimeExtentRuntime";

const diamond = {
  id: "observations:reported",
  layerId: "observations",
  objectTypeId: "Observation",
  displayId: "reported",
  shape: "diamond",
  timeProperty: { id: "observedAt", type: "timestamp" }
} as MapTimeBinding;

const bar = {
  id: "voyages:window",
  layerId: "voyages",
  objectTypeId: "Voyage",
  displayId: "window",
  shape: "bar",
  startProperty: { id: "startsOn", type: "date" },
  endProperty: { id: "endsOn", type: "date" }
} as MapTimeBinding;

function layer(
  id: string,
  objectTypeId: string,
  objectIds: string[]
): MapLayerState {
  return {
    id,
    name: id,
    objectType: {
      id: objectTypeId,
      properties: []
    } as unknown as MapLayerState["objectType"],
    records: objectIds.map((objectId) => ({ objectId })) as MapLayerState["records"],
    points: [],
    excludedObjectIds: [],
    status: "ready",
    visible: true,
    locked: false,
    color: "#2d72d2",
    style: defaultMapLayerStyle
  };
}

const layers = [
  layer("observations", "Observation", ["observation-one"]),
  layer("voyages", "Voyage", ["voyage-one"])
];

describe("Map system time extent", () => {
  it("discovers typed Ontology time properties with exact layer membership", () => {
    expect(mapTimeDomainSources([diamond, diamond, bar], layers)).toEqual([
      {
        layerId: "observations",
        objectTypeId: "Observation",
        propertyId: "observedAt",
        valueType: "timestamp",
        filterExpression: {
          kind: "object_ids",
          objectIds: ["observation-one"]
        }
      },
      {
        layerId: "voyages",
        objectTypeId: "Voyage",
        propertyId: "startsOn",
        valueType: "date",
        filterExpression: {
          kind: "object_ids",
          objectIds: ["voyage-one"]
        }
      },
      {
        layerId: "voyages",
        objectTypeId: "Voyage",
        propertyId: "endsOn",
        valueType: "date",
        filterExpression: {
          kind: "object_ids",
          objectIds: ["voyage-one"]
        }
      }
    ]);
  });

  it("combines system event domains with the projected track display extent", () => {
    const domains = new Map([
      [mapTimeDomainKey({
        layerId: "observations",
        objectTypeId: "Observation",
        propertyId: "observedAt",
        valueType: "timestamp"
      }), [
        "2026-07-02T00:00:00.000Z",
        "2026-07-20T00:00:00.000Z"
      ] as const],
      [mapTimeDomainKey({
        layerId: "voyages",
        objectTypeId: "Voyage",
        propertyId: "startsOn",
        valueType: "date"
      }), ["2026-07-01", "2026-07-10"] as const],
      [mapTimeDomainKey({
        layerId: "voyages",
        objectTypeId: "Voyage",
        propertyId: "endsOn",
        valueType: "date"
      }), ["2026-07-05", "2026-07-25"] as const]
    ]);

    expect(mapTimeExtentFromSystemDomains(
      [diamond, bar],
      domains,
      {
        start: Date.parse("2026-06-30T12:00:00.000Z"),
        end: Date.parse("2026-07-21T12:00:00.000Z")
      }
    )).toEqual({
      start: Date.parse("2026-06-30T12:00:00.000Z"),
      end: Date.parse("2026-07-25T00:00:00.000Z")
    });
  });

  it("fails closed when no system or projected range is valid", () => {
    expect(mapTimeExtentFromSystemDomains([diamond], new Map(), null)).toBeNull();
  });
});
