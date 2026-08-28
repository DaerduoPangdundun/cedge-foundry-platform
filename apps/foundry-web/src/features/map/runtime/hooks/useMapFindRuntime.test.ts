import { describe, expect, it } from "vitest";
import type { MapLayerState } from "../../model/shared/mapTypes";
import { mapFindSources } from "./useMapFindRuntime";

function layer(): MapLayerState {
  return {
    id: "vessels",
    name: "Vessels",
    objectType: {
      id: "Vessel",
      primaryKey: "mmsi",
      displayField: "name",
      properties: [{ id: "name", type: "string" }]
    } as unknown as MapLayerState["objectType"],
    records: [],
    points: [],
    excludedObjectIds: ["removed-vessel"],
    membershipMode: "all",
    status: "ready",
    visible: true,
    locked: false,
    color: "#2d72d2",
    style: { opacity: 1, displays: [] }
  };
}

describe("Map find runtime sources", () => {
  it("keeps all-object exclusions in the governed search ObjectSet", () => {
    expect(mapFindSources([layer()], "Jolly")).toEqual([{
      layerId: "vessels",
      objectTypeId: "Vessel",
      filterExpression: {
        kind: "group",
        operator: "and",
        clauses: [
          {
            kind: "not",
            clause: {
              kind: "object_ids",
              objectIds: ["removed-vessel"]
            }
          },
          {
            kind: "property",
            propertyId: "name",
            operator: "contains",
            value: "Jolly"
          }
        ]
      }
    }]);
  });

  it("fails closed for empty queries and non-ready layers", () => {
    expect(mapFindSources([layer()], " ")).toEqual([]);
    expect(mapFindSources([{ ...layer(), status: "loading" }], "Jolly")).toEqual([]);
  });
});
