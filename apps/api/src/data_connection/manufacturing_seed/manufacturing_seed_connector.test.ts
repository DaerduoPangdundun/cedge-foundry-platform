import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  createManufacturingSeedDataConnectionConnectorAdapter,
  manufacturingSeedOntologyDataSources
} from "./manufacturing_seed_connector.js";

describe("manufacturing seed connector", () => {
  it("publishes ontology data source definitions for every source mapping", async () => {
    const connector = createManufacturingSeedDataConnectionConnectorAdapter({ appRoot: process.cwd() });
    const catalog = await connector.catalog("2026-05-24T00:00:00.000Z");
    const ontologySourceIds = new Set(manufacturingSeedOntologyDataSources().map((source) => source.id));

    assert.equal(connector.manifest.runtime.placement, "api_adapter");
    assert.equal(ontologySourceIds.size, 8);
    for (const source of catalog.sources) {
      assert.equal(source.endpoint, "Managed sample dataset");
      for (const ontologyDataSourceId of source.ontologyDataSources) {
        assert.ok(
          ontologySourceIds.has(ontologyDataSourceId),
          `missing ontology data source definition for ${ontologyDataSourceId}`
        );
      }
    }
  });

  it("returns actionable connector schema and selected preview rows from local seed files", async () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "manufacturing-seed-connector-"));
    try {
      const appRoot = join(tempRoot, "app");
      const seedRoot = join(tempRoot, "foundry_seed", "manufacturing_demo");
      mkdirSync(seedRoot, { recursive: true });
      writeFileSync(
        join(seedRoot, "erp.json"),
        JSON.stringify({
          generatedAt: "2026-05-24T01:02:03.000Z",
          customers: [
            { customerId: "CUST-100", name: "Northwind Manufacturing" },
            { customerId: "CUST-200", name: "Contoso Operations" }
          ]
        })
      );

      const connector = createManufacturingSeedDataConnectionConnectorAdapter({ appRoot });
      const connection = await connector.testConnection?.({
        operation: "testConnection",
        connectorId: connector.manifest.id,
        sourceTypeId: connector.manifest.sourceTypeId
      });
      const schema = await connector.sourceSchema?.("source-manufacturing-erp-seed");
      const preview = await connector.sourcePreview?.("source-manufacturing-erp-seed", {
        fieldNames: ["Record Type", "Customer ID"],
        limit: 1
      });

      assert.deepEqual(connector.manifest.operations, ["testConnection", "discoverSources", "inspectSchema", "previewRecords"]);
      assert.equal(connection?.status, "ready");
      assert.equal(schema?.provenance.actionability, "actionable_snapshot");
      assert.equal(schema?.rowCount, 2);
      assert.deepEqual(preview?.fields.map((field) => field.name), ["Record Type", "Customer ID"]);
      assert.deepEqual(preview?.rows, [["customers", "CUST-100"]]);
      assert.equal(preview?.rowCount, 2);
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it("returns null snapshots for unknown manufacturing seed sources", async () => {
    const connector = createManufacturingSeedDataConnectionConnectorAdapter({ appRoot: process.cwd() });

    assert.equal(await connector.sourceSchema?.("unknown-source"), null);
    assert.equal(await connector.sourcePreview?.("unknown-source"), null);
  });

  it("fails closed when a present manufacturing seed is corrupt", async () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "manufacturing-seed-corrupt-"));
    try {
      const appRoot = join(tempRoot, "app");
      const seedRoot = join(tempRoot, "foundry_seed", "manufacturing_demo");
      mkdirSync(seedRoot, { recursive: true });
      writeFileSync(join(seedRoot, "erp.json"), "{not-json");
      const connector = createManufacturingSeedDataConnectionConnectorAdapter({ appRoot });

      assert.throws(
        () => connector.testConnection!({
          operation: "testConnection",
          connectorId: connector.manifest.id,
          sourceTypeId: connector.manifest.sourceTypeId
        }),
        /JSON/
      );
      assert.throws(
        () => connector.sourceSchema!("source-manufacturing-erp-seed"),
        /JSON/
      );
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
