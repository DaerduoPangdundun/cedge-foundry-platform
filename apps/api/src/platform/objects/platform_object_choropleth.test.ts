import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  PlatformObjectAggregationResponse,
  PlatformObjectRecord
} from "#shared/objects";
import { buildPlatformObjectChoropleth } from "./platform_object_choropleth.js";
import { createStaticObjectService } from "./platform_object_service.js";

describe("platform object Choropleth", () => {
  it("composes exact ObjectSet aggregation with governed region objects", async () => {
    const service = createStaticObjectService(records());
    assert.ok(service.choropleth);
    const response = await service.choropleth({
      factObjectTypeId: "PortCall",
      regionPropertyId: "countryCode",
      regionObjectTypeId: "CountryRegion",
      regionIdentityPropertyId: "isoCode",
      regionShapeBindingId: "boundary",
      value: {
        kind: "standard",
        metric: { operation: "sum", propertyId: "grossTonnage" }
      }
    });

    assert.equal(response.kind, "map_choropleth");
    assert.equal(response.totalObjects, 4);
    assert.deepEqual(response.metricDomain, { min: 30, max: 150 });
    assert.deepEqual(response.regions.map((region) => ({
      key: region.key,
      objectCount: region.objectCount,
      metricValue: region.metricValue,
      regionObjectId: region.regionObjectId,
      geometryType: region.geometry.type
    })), [{
      key: "SG",
      objectCount: 2,
      metricValue: 150,
      regionObjectId: "region-sg",
      geometryType: "Polygon"
    }, {
      key: "MY",
      objectCount: 1,
      metricValue: 30,
      regionObjectId: "region-my",
      geometryType: "Polygon"
    }]);
    assert.deepEqual(response.unmatchedRegionKeys, ["ID"]);
  });

  it("evaluates reusable expressions across ObjectSet aggregations and region properties", async () => {
    const service = createStaticObjectService(records());
    const response = await service.choropleth!({
      factObjectTypeId: "PortCall",
      regionPropertyId: "countryCode",
      regionObjectTypeId: "CountryRegion",
      regionIdentityPropertyId: "isoCode",
      regionShapeBindingId: "boundary",
      value: {
        kind: "expression",
        aggregations: [{
          id: "tonnage",
          metric: { operation: "sum", propertyId: "grossTonnage" }
        }],
        regionProperties: [{ id: "area", propertyId: "areaSquareKm" }],
        expression: {
          kind: "operator",
          operator: "divide",
          args: [
            { kind: "input", path: "aggregations.tonnage" },
            { kind: "input", path: "region.area" }
          ]
        }
      }
    });

    assert.deepEqual(response.metricDomain, { min: 6, max: 15 });
    assert.deepEqual(
      response.regions.map(({ key, metricValue }) => ({ key, metricValue })),
      [{ key: "SG", metricValue: 15 }, { key: "MY", metricValue: 6 }]
    );
  });

  it("fails closed for ambiguous region identities", async () => {
    const duplicate = {
      ...records().find((record) => record.objectId === "region-sg")!,
      objectId: "region-sg-duplicate"
    };
    const service = createStaticObjectService([...records(), duplicate]);
    await assert.rejects(
      () => service.choropleth!({
        factObjectTypeId: "PortCall",
        regionPropertyId: "countryCode",
        regionObjectTypeId: "CountryRegion",
        regionIdentityPropertyId: "isoCode",
        regionShapeBindingId: "boundary",
        value: { kind: "standard", metric: { operation: "count" } }
      }),
      /resolves to more than one region object/
    );
  });

  it("bounds aggregation fanout while preserving declared scheduling order", async () => {
    let active = 0;
    let peak = 0;
    const startOrder: string[] = [];
    const aggregations = Array.from({ length: 8 }, (_, index) => ({
      id: `metric${index}`,
      metric: { operation: "count" as const }
    }));

    const response = await buildPlatformObjectChoropleth({
      factObjectTypeId: "PortCall",
      regionPropertyId: "countryCode",
      regionObjectTypeId: "CountryRegion",
      regionIdentityPropertyId: "isoCode",
      regionShapeBindingId: "boundary",
      value: {
        kind: "expression",
        aggregations,
        regionProperties: [],
        expression: { kind: "input", path: "aggregations.metric0" }
      }
    }, undefined, {
      aggregate: async (request): Promise<PlatformObjectAggregationResponse> => {
        const id = aggregations.find(({ metric }) => metric === request.metric)?.id;
        assert.ok(id);
        startOrder.push(id);
        active += 1;
        peak = Math.max(peak, active);
        await new Promise<void>((resolve) => setTimeout(resolve, 5));
        active -= 1;
        return {
          ok: true,
          kind: "object_aggregation",
          generatedAt: "2026-08-13T00:00:00.000Z",
          objectTypeId: "PortCall",
          groupBy: request.groupBy,
          metric: request.metric,
          totalObjects: 0,
          buckets: []
        };
      },
      query: async () => {
        throw new Error("empty aggregations must not query regions");
      }
    });

    assert.equal(response.totalObjects, 0);
    assert.equal(peak, 4);
    assert.deepEqual(startOrder, aggregations.map(({ id }) => id));
  });
});

function records(): PlatformObjectRecord[] {
  return [
    fact("call-1", "SG", 100),
    fact("call-2", "SG", 50),
    fact("call-3", "MY", 30),
    fact("call-4", "ID", 20),
    region("region-sg", "Singapore", "SG", 10, 103.6, 1.15),
    region("region-my", "Malaysia", "MY", 5, 102, 3)
  ];
}

function fact(
  objectId: string,
  countryCode: string,
  grossTonnage: number
): PlatformObjectRecord {
  return {
    objectTypeId: "PortCall",
    objectId,
    properties: { countryCode, grossTonnage }
  };
}

function region(
  objectId: string,
  displayName: string,
  isoCode: string,
  areaSquareKm: number,
  longitude: number,
  latitude: number
): PlatformObjectRecord {
  return {
    objectTypeId: "CountryRegion",
    objectId,
    displayName,
    properties: {
      isoCode,
      areaSquareKm,
      geometry: {
        type: "Polygon",
        coordinates: [[
          [longitude, latitude],
          [longitude + 0.2, latitude],
          [longitude + 0.2, latitude + 0.2],
          [longitude, latitude + 0.2],
          [longitude, latitude]
        ]]
      }
    },
    spatial: {
      pointBindings: [],
      shapeBindings: [{
        bindingId: "boundary",
        propertyId: "geometry",
        spatialReference: {
          srid: 4326,
          axisOrder: "longitude_latitude"
        }
      }]
    }
  };
}
