import { describe, expect, it } from "vitest";
import type { MapLayerState } from "../../model/shared/mapTypes";
import { mapChoroplethSourcesForLayers } from "./useMapChoroplethRuntime";

describe("Map Choropleth runtime", () => {
  it("builds the server request from the governed layer ObjectSet", () => {
    const layer = {
      id: "port-calls",
      visible: true,
      status: "ready",
      membershipMode: "explicit",
      excludedObjectIds: [],
      records: [
        { objectTypeId: "PortCall", objectId: "call-one", properties: {} },
        { objectTypeId: "PortCall", objectId: "call-two", properties: {} }
      ],
      objectType: { id: "PortCall" },
      style: {
        opacity: 0.8,
        displays: [{
          id: "country-volume",
          type: "choropleth",
          visible: true,
          regionPropertyId: "countryCode",
          regionObjectTypeId: "CountryRegion",
          regionIdentityPropertyId: "isoCode",
          regionShapeBindingId: "boundary",
          value: {
            kind: "standard",
            metric: { operation: "sum", propertyId: "grossTonnage" }
          },
          startColor: "#d6e4ff",
          endColor: "#0f4c81",
          noDataColor: "#d8e1e8",
          strokeColor: "#ffffff",
          width: 1
        }]
      }
    } as unknown as MapLayerState;

    expect(mapChoroplethSourcesForLayers([layer])).toMatchObject([{
      key: "port-calls:country-volume",
      request: {
        factObjectTypeId: "PortCall",
        factFilterExpression: {
          kind: "object_ids",
          objectIds: ["call-one", "call-two"]
        },
        regionPropertyId: "countryCode",
        regionObjectTypeId: "CountryRegion",
        regionIdentityPropertyId: "isoCode",
        regionShapeBindingId: "boundary",
        value: {
          kind: "standard",
          metric: { operation: "sum", propertyId: "grossTonnage" }
        },
        limit: 100
      }
    }]);
  });

  it("does not send hidden or empty explicit layers to the system API", () => {
    const base = {
      id: "empty",
      visible: true,
      status: "ready",
      membershipMode: "explicit",
      records: [],
      objectType: { id: "PortCall" },
      style: { opacity: 1, displays: [] }
    } as unknown as MapLayerState;
    expect(mapChoroplethSourcesForLayers([base])).toEqual([]);
  });
});
