import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformObjectRecord } from "../../core/runtime/platform_runtime_services.js";
import { platformDatasetKernelMetadata } from "#shared/platform-dataset-kernel";
import {
  queryPlatformObjectRecords,
  traversePlatformObjectLinks
} from "./platform_object_query.js";

describe("platform object query helpers", () => {
  it("filters records by object type, search text, filters, and limit", () => {
    const response = queryPlatformObjectRecords(objectRecords(), {
      objectTypeId: "part",
      query: "pump",
      filters: { state: "released" },
      limit: 1
    });

    assert.equal(response.ok, true);
    assert.equal(response.kind, "object_query");
    assert.equal(response.objectTypeId, "part");
    assert.equal(response.query, "pump");
    assert.equal(response.total, 2);
    assert.deepEqual(response.items.map((record) => record.objectId), ["P-100"]);
    assert.equal(response.kernel?.contractVersion, "2026-06-22");
    assert.deepEqual(response.kernel?.lineage.downstream.map((ref) => ref.datasetId), ["dataset:parts"]);
  });

  it("pages read-only object queries with an opaque cursor", () => {
    const records = Array.from({ length: 205 }, (_, index) => ({
      objectTypeId: "Observation",
      objectId: `observation-${index}`,
      properties: { index }
    }));
    const first = queryPlatformObjectRecords(records, {
      objectTypeId: "Observation",
      limit: 100
    });
    assert.equal(first.page.nextCursor !== null, true);
    assert.equal(first.items.length, 100);
    assert.ok(first.page.nextCursor);

    const second = queryPlatformObjectRecords(records, {
      objectTypeId: "Observation",
      limit: 100,
      cursor: first.page.nextCursor
    });
    assert.equal(second.items.length, 100);
    assert.equal(second.cursor, first.page.nextCursor);
    assert.equal(second.page.nextCursor !== null, true);
    assert.ok(second.page.nextCursor);

    const third = queryPlatformObjectRecords(records, {
      objectTypeId: "Observation",
      limit: 100,
      cursor: second.page.nextCursor
    });
    assert.equal(third.items.length, 5);
    assert.equal(third.page.nextCursor !== null, false);
    assert.equal(third.page.nextCursor, null);
    assert.equal(new Set([...first.items, ...second.items, ...third.items]).size, 205);
  });

  it("filters records with nested relationship expressions", () => {
    const response = queryPlatformObjectRecords(objectRecords(), {
      objectTypeId: "part",
      filterExpression: {
        kind: "group",
        operator: "and",
        clauses: [
          {
            kind: "link",
            linkTypeId: "described-by",
            direction: "outgoing",
            operator: "has"
          },
          {
            kind: "linked_property",
            linkTypeId: "described-by",
            direction: "outgoing",
            linkedObjectTypeId: "document",
            propertyId: "number",
            operator: "equals",
            value: "DOC-2"
          }
        ]
      }
    });

    assert.equal(response.total, 1);
    assert.deepEqual(response.items.map((record) => record.objectId), ["P-100"]);
  });

  it("filters Ontology objects with configured spatial point expressions", () => {
    const records: PlatformObjectRecord[] = [
      {
        objectTypeId: "Asset",
        objectId: "inside",
        properties: { longitude: 103.8, latitude: 1.3 }
      },
      {
        objectTypeId: "Asset",
        objectId: "outside",
        properties: { longitude: 105, latitude: 3 }
      },
      {
        objectTypeId: "Asset",
        objectId: "missing",
        properties: {}
      }
    ];
    const response = queryPlatformObjectRecords(records, {
      objectTypeId: "Asset",
      filterExpression: {
        kind: "spatial_point",
        longitudePropertyId: "longitude",
        latitudePropertyId: "latitude",
        operator: "within_polygon",
        polygon: [[103, 1], [104, 1], [104, 2], [103, 2], [103, 1]]
      }
    });

    assert.equal(response.total, 1);
    assert.deepEqual(response.items.map((record) => record.objectId), ["inside"]);
  });

  it("filters project dataset records by project scope", () => {
    const response = queryPlatformObjectRecords([
      datasetObject("SO-1", "project-one"),
      datasetObject("SO-2", "project-two"),
      {
        objectTypeId: "Sales",
        objectId: "SO-3",
        displayName: "Unbound Sale",
        properties: {
          order_id: "SO-3"
        }
      }
    ], {
      objectTypeId: "Sales",
      query: "SELECT order_id FROM Sales ORDER BY order_id",
      projectId: "project-one"
    });

    assert.equal(response.queryMode, "sql");
    assert.equal(response.total, 1);
    assert.deepEqual(response.rows, [{ order_id: "SO-1" }]);
    assert.deepEqual(response.items.map((record) => record.objectId), ["SO-1"]);
  });

  it("hides project dataset records from unscoped global queries unless scope is all", () => {
    const records = [
      datasetObject("SO-1", "project-one"),
      datasetObject("SO-2", "project-two"),
      {
        objectTypeId: "Sales",
        objectId: "SO-3",
        displayName: "Global Sale",
        properties: {
          order_id: "SO-3"
        }
      }
    ];

    const global = queryPlatformObjectRecords(records, {
      objectTypeId: "Sales",
      query: "SELECT order_id FROM Sales ORDER BY order_id"
    });
    assert.equal(global.total, 1);
    assert.deepEqual(global.rows, [{ order_id: "SO-3" }]);

    const all = queryPlatformObjectRecords(records, {
      objectTypeId: "Sales",
      query: "SELECT order_id FROM Sales ORDER BY order_id",
      scope: "all"
    });
    assert.equal(all.total, 3);
    assert.deepEqual(all.rows, [{ order_id: "SO-1" }, { order_id: "SO-2" }, { order_id: "SO-3" }]);
  });

  it("executes SQL aggregate queries over ontology records", () => {
    const response = queryPlatformObjectRecords(salesRecords(), {
      objectTypeId: "Sales",
      query: "SELECT SUM(units_sold) AS total_units_sold FROM Sale WHERE country = 'United States' AND product_name ILIKE '%standing desk%'",
      limit: 100
    });

    assert.equal(response.queryMode, "sql");
    assert.equal(response.objectTypeId, "Sales");
    assert.equal(response.total, 2);
    assert.deepEqual(response.columns, ["total_units_sold"]);
    assert.deepEqual(response.rows, [{ total_units_sold: 3 }]);
  });

  it("does not ignore unsupported SQL where clauses", () => {
    const response = queryPlatformObjectRecords(salesRecords(), {
      objectTypeId: "Sales",
      query: "SELECT SUM(units_sold) AS total_units_sold FROM Sales WHERE unsupported_fn(product_name) = 'Standing Desk'"
    });

    assert.equal(response.queryMode, "sql");
    assert.equal(response.total, 0);
    assert.deepEqual(response.rows, [{ total_units_sold: 0 }]);
  });

  it("executes SQL projection queries with normalized field names", () => {
    const response = queryPlatformObjectRecords(salesRecords(), {
      query: "SELECT orderId, productName FROM Sales WHERE country = 'United States' LIMIT 1"
    });

    assert.equal(response.queryMode, "sql");
    assert.equal(response.total, 3);
    assert.deepEqual(response.columns, ["orderId", "productName"]);
    assert.deepEqual(response.rows, [{ orderId: "SO-1", productName: "Standing Desk" }]);
  });

  it("executes grouped SQL aggregates with ordering and limits", () => {
    const response = queryPlatformObjectRecords(salesRecords(), {
      query: "SELECT country, SUM(revenue_usd) AS total_revenue, COUNT(*) AS order_count FROM Sales GROUP BY country ORDER BY total_revenue DESC LIMIT 1"
    });

    assert.equal(response.queryMode, "sql");
    assert.equal(response.total, 4);
    assert.deepEqual(response.columns, ["country", "total_revenue", "order_count"]);
    assert.deepEqual(response.rows, [{ country: "United States", total_revenue: 2447, order_count: 3 }]);
  });

  it("executes the quoted grouped aggregation emitted by Object Explorer charts", () => {
    const response = queryPlatformObjectRecords(salesRecords(), {
      objectTypeId: "Sales",
      query: 'SELECT "country" AS value, COUNT(*) AS count FROM "Sales" GROUP BY "country" ORDER BY count DESC LIMIT 20'
    });

    assert.equal(response.queryMode, "sql");
    assert.deepEqual(response.columns, ["value", "count"]);
    assert.deepEqual(response.rows, [
      { value: "United States", count: 3 },
      { value: "Japan", count: 1 }
    ]);
  });

  it("counts populated fields separately from COUNT(*)", () => {
    const response = queryPlatformObjectRecords(salesRecords(), {
      query: "SELECT COUNT(discount_code) AS discount_count, COUNT(*) AS order_count FROM Sales"
    });

    assert.equal(response.queryMode, "sql");
    assert.deepEqual(response.columns, ["discount_count", "order_count"]);
    assert.deepEqual(response.rows, [{ discount_count: 2, order_count: 4 }]);
  });

  it("executes SQL distinct projections and aggregate counts", () => {
    const aggregate = queryPlatformObjectRecords(salesRecords(), {
      query: "SELECT COUNT(DISTINCT customer_segment) AS segment_count, COUNT(DISTINCT country) AS country_count FROM Sales"
    });

    assert.equal(aggregate.queryMode, "sql");
    assert.deepEqual(aggregate.columns, ["segment_count", "country_count"]);
    assert.deepEqual(aggregate.rows, [{ segment_count: 3, country_count: 2 }]);

    const projection = queryPlatformObjectRecords(salesRecords(), {
      query: "SELECT DISTINCT country FROM Sales ORDER BY country"
    });

    assert.equal(projection.queryMode, "sql");
    assert.deepEqual(projection.columns, ["country"]);
    assert.deepEqual(projection.rows, [{ country: "Japan" }, { country: "United States" }]);
  });

  it("orders SQL projection queries before limiting", () => {
    const response = queryPlatformObjectRecords(salesRecords(), {
      query: "SELECT order_id, revenue_usd FROM Sales WHERE country = 'United States' ORDER BY revenue_usd DESC LIMIT 2"
    });

    assert.equal(response.queryMode, "sql");
    assert.deepEqual(response.columns, ["order_id", "revenue_usd"]);
    assert.deepEqual(response.rows, [
      { order_id: "SO-2", revenue_usd: 1098 },
      { order_id: "SO-3", revenue_usd: 800 }
    ]);
    assert.deepEqual(response.items.map((record) => record.objectId), ["SO-2", "SO-3"]);
  });

  it("compares ISO date strings in SQL ranges", () => {
    const response = queryPlatformObjectRecords(salesRecords(), {
      query: "SELECT SUM(revenue_usd) AS total_revenue, SUM(units_sold) AS total_units_sold FROM Sales WHERE order_date >= '2023-12-01' AND order_date < '2024-01-01'"
    });

    assert.equal(response.queryMode, "sql");
    assert.equal(response.total, 3);
    assert.deepEqual(response.columns, ["total_revenue", "total_units_sold"]);
    assert.deepEqual(response.rows, [{ total_revenue: 3147, total_units_sold: 6 }]);
  });

  it("aggregates min and max over non-numeric fields", () => {
    const response = queryPlatformObjectRecords(salesRecords(), {
      query: "SELECT MIN(order_date) AS earliest_date, MAX(order_date) AS latest_date FROM Sales"
    });

    assert.equal(response.queryMode, "sql");
    assert.deepEqual(response.columns, ["earliest_date", "latest_date"]);
    assert.deepEqual(response.rows, [{ earliest_date: "2023-11-30", latest_date: "2023-12-31" }]);
  });

  it("traverses outgoing links with existing and missing targets", () => {
    const response = traversePlatformObjectLinks(objectRecords(), {
      objectTypeId: "part",
      objectId: "P-100",
      linkTypeId: "described-by",
      limit: 2
    });

    assert.equal(response.ok, true);
    assert.equal(response.kind, "object_link_traversal");
    assert.equal(response.direction, "outgoing");
    assert.equal(response.total, 2);
    assert.deepEqual(response.objectIds, ["DOC-1", "DOC-2"]);
    assert.deepEqual(response.missingObjectIds, ["DOC-MISSING"]);
    assert.deepEqual(response.records.map((record) => record.objectId), ["DOC-1", "DOC-2"]);
    assert.equal(response.kernel?.adapters?.[0]?.provider, "object_index");
    assert.deepEqual(response.kernel?.lineage.downstream.map((ref) => ref.datasetId), ["dataset:parts"]);
  });

  it("traverses incoming links without changing existing duplicate semantics", () => {
    const response = traversePlatformObjectLinks(objectRecords(), {
      objectTypeId: "part",
      objectId: "P-100",
      linkTypeId: "references",
      direction: "incoming",
      limit: 1
    });

    assert.equal(response.ok, true);
    assert.equal(response.direction, "incoming");
    assert.equal(response.total, 2);
    assert.deepEqual(response.objectIds, ["DOC-1"]);
    assert.deepEqual(response.missingObjectIds, []);
    assert.deepEqual(response.records.map((record) => record.objectId), ["DOC-1"]);
  });
});

function objectRecords(): PlatformObjectRecord[] {
  return [
    {
      objectTypeId: "part",
      objectId: "P-100",
      displayName: "Pump Housing",
      properties: { number: "P-100", state: "Released", family: "pump", kernel: objectKernel("P-100") },
      links: { "described-by": ["DOC-1", "DOC-2", "DOC-MISSING", "DOC-1"] }
    },
    {
      objectTypeId: "part",
      objectId: "P-101",
      displayName: "Pump Impeller",
      properties: { number: "P-101", state: "Released", family: "pump", kernel: objectKernel("P-101") }
    },
    {
      objectTypeId: "part",
      objectId: "P-102",
      displayName: "Valve Body",
      properties: { number: "P-102", state: "Draft", family: "valve" }
    },
    {
      objectTypeId: "document",
      objectId: "DOC-1",
      displayName: "Pump Housing Spec",
      properties: { number: "DOC-1" },
      links: { references: ["P-100"] }
    },
    {
      objectTypeId: "document",
      objectId: "DOC-2",
      displayName: "Pump Drawing",
      properties: { number: "DOC-2" },
      links: { references: ["P-100"] }
    }
  ];
}

function objectKernel(objectId: string) {
  return platformDatasetKernelMetadata({
    lineage: {
      upstream: [{
        provider: "object_index",
        sourceId: "source-windchill"
      }],
      downstream: [{
        datasetId: "dataset:parts",
        objectTypeId: "part"
      }],
      evidence: [`object-record:${objectId}`]
    }
  });
}

function datasetObject(objectId: string, projectId: string): PlatformObjectRecord {
  return {
    objectTypeId: "Sales",
    objectId,
    displayName: objectId,
    properties: {
      order_id: objectId
    },
    source: {
      sourceSystem: "foundry-project-files",
      dataSourceId: `dataset:${projectId}:resource-sales`,
      recordId: objectId
    }
  };
}

function salesRecords(): PlatformObjectRecord[] {
  return [
    {
      objectTypeId: "Sales",
      objectId: "SO-1",
      displayName: "Standing Desk",
      properties: {
        order_id: "SO-1",
        order_date: "2023-12-01",
        country: "United States",
        customer_segment: "Corporate",
        product_name: "Standing Desk",
        discount_code: "VIP",
        units_sold: 1,
        revenue_usd: 549
      }
    },
    {
      objectTypeId: "Sales",
      objectId: "SO-2",
      displayName: "Standing Desk Pro",
      properties: {
        order_id: "SO-2",
        order_date: "2023-12-15",
        country: "United States",
        customer_segment: "Corporate",
        product_name: "Standing Desk Pro",
        units_sold: 2,
        revenue_usd: 1098
      }
    },
    {
      objectTypeId: "Sales",
      objectId: "SO-3",
      displayName: "Office Chair",
      properties: {
        order_id: "SO-3",
        order_date: "2023-11-30",
        country: "United States",
        customer_segment: "Consumer",
        product_name: "Office Chair",
        units_sold: 4,
        revenue_usd: 800
      }
    },
    {
      objectTypeId: "Sales",
      objectId: "SO-4",
      displayName: "Portable Monitor",
      properties: {
        order_id: "SO-4",
        order_date: "2023-12-31",
        country: "Japan",
        customer_segment: "Enterprise",
        product_name: "Portable Monitor",
        discount_code: "JP15",
        units_sold: 3,
        revenue_usd: 1500
      }
    }
  ];
}
