import { describe, expect, it } from "vitest";
import type { MapLayerState } from "../shared/mapTypes";
import {
  mapSearchAroundFunctionEdgeDrawings,
  mapTemplateSearchAroundEdgeDrawings,
  mapTemplateSearchAroundMeasureIds
} from "./mapTemplateSearchAroundDisplay";

describe("Map template Search Around display", () => {
  const searchAround = {
    edges: [{
      id: "route-one",
      source: { objectTypeId: "Vessel", objectId: "vessel-one" },
      target: { objectTypeId: "Port", objectId: "port-one" },
      intermediaries: [{ objectTypeId: "Route", objectId: "route-one" }]
    }],
    measures: [{
      measureId: "speed",
      objects: [{ objectTypeId: "Vessel", objectId: "vessel-one" }]
    }, {
      measureId: "speed",
      objects: [{ objectTypeId: "Vessel", objectId: "vessel-two" }]
    }]
  };

  it("draws an arc only when both endpoint geometries are present", () => {
    const layers = [{
      points: [{
        id: "Vessel:vessel-one",
        objectTypeId: "Vessel",
        objectId: "vessel-one",
        displayName: "Vessel",
        bindingId: "location",
        longitude: 103.8,
        latitude: 1.2
      }, {
        id: "Port:port-one",
        objectTypeId: "Port",
        objectId: "port-one",
        displayName: "Port",
        bindingId: "location",
        longitude: 104,
        latitude: 1.3
      }]
    }] as MapLayerState[];
    expect(mapTemplateSearchAroundEdgeDrawings(searchAround, layers)).toEqual([{
      id: "template-search-around-route-one",
      shape: "line",
      coordinates: [[103.8, 1.2], [104, 1.3]],
      searchAroundEdge: {
        source: { objectTypeId: "Vessel", objectId: "vessel-one" },
        target: { objectTypeId: "Port", objectId: "port-one" },
        intermediaries: [{ objectTypeId: "Route", objectId: "route-one" }]
      }
    }]);
    expect(mapTemplateSearchAroundEdgeDrawings(searchAround, [{
      ...layers[0],
      points: layers[0]!.points.slice(0, 1)
    }] as MapLayerState[])).toEqual([]);
  });

  it("deduplicates requested measure identifiers", () => {
    expect(mapTemplateSearchAroundMeasureIds(searchAround)).toEqual(["speed"]);
  });

  it("draws function edges with governed intermediary identities", () => {
    expect(mapSearchAroundFunctionEdgeDrawings(
      "nearby/vessels",
      {
        objectRids: ["vessel-rid", "port-rid", "route-rid"],
        edges: [{
          sourceObjectRid: "vessel-rid",
          targetObjectRid: "port-rid",
          intermediaryObjectRids: ["route-rid"]
        }],
        measures: []
      },
      [{
        rid: "vessel-rid",
        objectTypeId: "Vessel",
        objectId: "vessel-one"
      }, {
        rid: "port-rid",
        objectTypeId: "Port",
        objectId: "port-one"
      }, {
        rid: "route-rid",
        objectTypeId: "Route",
        objectId: "route-one"
      }],
      [{
        id: "vessel",
        objectTypeId: "Vessel",
        objectId: "vessel-one",
        displayName: "Vessel",
        bindingId: "location",
        longitude: 103.8,
        latitude: 1.2
      }, {
        id: "port",
        objectTypeId: "Port",
        objectId: "port-one",
        displayName: "Port",
        bindingId: "location",
        longitude: 104,
        latitude: 1.3
      }]
    )).toEqual([{
      id: "function-search-around-nearby-vessels-0",
      shape: "line",
      coordinates: [[103.8, 1.2], [104, 1.3]],
      searchAroundEdge: {
        source: { objectTypeId: "Vessel", objectId: "vessel-one" },
        target: { objectTypeId: "Port", objectId: "port-one" },
        intermediaries: [{ objectTypeId: "Route", objectId: "route-one" }]
      }
    }]);
  });
});
