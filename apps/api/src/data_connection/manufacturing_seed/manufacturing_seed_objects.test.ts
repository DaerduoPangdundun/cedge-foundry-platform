import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  buildManufacturingSeedObjectRecords,
  MANUFACTURING_DEMO_SENTINEL_OBJECT_TYPE,
  manufacturingSeedObjectProviderRegistry
} from "./manufacturing_seed_objects.js";

describe("manufacturing seed object providers", () => {
  it("publishes the manufacturing object provider registry through a thin facade", () => {
    const registry = manufacturingSeedObjectProviderRegistry();
    const sentinelProvider = registry.providers.find(
      (provider) => provider.objectTypeId === MANUFACTURING_DEMO_SENTINEL_OBJECT_TYPE
    );

    assert.equal(registry.summary.providers, 27);
    assert.equal(sentinelProvider?.dataSourceId, "manufacturing-erp-seed");
    assert.equal(sentinelProvider?.lineage?.dataConnectionSourceId, "source-manufacturing-erp-seed");
  });

  it("materializes local seed records with object links and Data Connection lineage", () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "manufacturing-seed-objects-"));
    try {
      const appRoot = join(tempRoot, "app");
      const seedRoot = join(tempRoot, "foundry_seed", "manufacturing_demo");
      mkdirSync(seedRoot, { recursive: true });
      writeFileSync(
        join(seedRoot, "erp.json"),
        JSON.stringify({
          generatedAt: "2026-05-24T01:02:03.000Z",
          customers: [{ customerId: "CUST-1", name: "Northwind Manufacturing" }],
          materials: [{ materialId: "MAT-1", name: "Widget" }],
          salesOrders: [{ orderId: "SO-1", customerId: "CUST-1" }],
          salesOrderLines: [{
            lineId: "SOL-1",
            orderId: "SO-1",
            customerId: "CUST-1",
            materialId: "MAT-1",
            plantId: "PLANT-1",
            status: "at risk"
          }]
        })
      );
      writeFileSync(
        join(seedRoot, "mes.json"),
        JSON.stringify({
          plants: [{ plantId: "PLANT-1", name: "Plant 1" }]
        })
      );

      const records = buildManufacturingSeedObjectRecords(appRoot);
      const salesOrderLine = records.find((record) => record.objectTypeId === MANUFACTURING_DEMO_SENTINEL_OBJECT_TYPE);

      assert.equal(records.length, 5);
      assert.equal(salesOrderLine?.objectId, "SOL-1");
      assert.deepEqual(salesOrderLine?.links?.["manufacturing-sales-order-line-order"], ["SO-1"]);
      assert.deepEqual(salesOrderLine?.links?.["manufacturing-sales-order-line-customer"], ["CUST-1"]);
      assert.deepEqual(salesOrderLine?.links?.["manufacturing-sales-order-line-material"], ["MAT-1"]);
      assert.deepEqual(salesOrderLine?.links?.["manufacturing-sales-order-line-plant"], ["PLANT-1"]);
      assert.equal(salesOrderLine?.source?.dataConnectionSourceId, "source-manufacturing-erp-seed");
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
