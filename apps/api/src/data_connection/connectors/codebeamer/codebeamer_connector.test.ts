import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { createCodebeamerConnectorAdapter } from "./adapter.js";

const ORIGINAL_SERVICE_URL = process.env.CODEBEAMER_CONNECTOR_SERVICE_URL;
const ORIGINAL_PLATFORM_SERVICE_URL = process.env.PLATFORM_CODEBEAMER_CONNECTOR_SERVICE_URL;

afterEach(() => {
  restoreEnv("CODEBEAMER_CONNECTOR_SERVICE_URL", ORIGINAL_SERVICE_URL);
  restoreEnv("PLATFORM_CODEBEAMER_CONNECTOR_SERVICE_URL", ORIGINAL_PLATFORM_SERVICE_URL);
});

describe("codebeamer data connection connector", () => {
  it("publishes only connector-service capability when no runtime is configured", async () => {
    delete process.env.CODEBEAMER_CONNECTOR_SERVICE_URL;
    delete process.env.PLATFORM_CODEBEAMER_CONNECTOR_SERVICE_URL;
    const connector = createCodebeamerConnectorAdapter({ appRoot: process.cwd() });
    const catalog = await connector.catalog("2026-07-12T00:00:00.000Z");

    assert.equal(connector.manifest.runtime.placement, "connector_service");
    assert.equal(catalog.sourceTypes[0]?.id, "codebeamer-rest");
    assert.deepEqual(catalog.sources, []);
    assert.deepEqual(catalog.syncs, []);
    await assert.rejects(
      () => Promise.resolve(connector.testConnection!({
        operation: "testConnection",
        connectorId: connector.manifest.id,
        sourceTypeId: connector.manifest.sourceTypeId
      })),
      /connector service or registered connector agent is required/
    );
  });

  it("never imports fixture-backed discovery, preview, planning, or run logic", async () => {
    delete process.env.CODEBEAMER_CONNECTOR_SERVICE_URL;
    delete process.env.PLATFORM_CODEBEAMER_CONNECTOR_SERVICE_URL;
    const connector = createCodebeamerConnectorAdapter({ appRoot: "D:/fixture-must-not-be-read" });

    await assert.rejects(
      () => Promise.resolve(connector.sync!.run!({
        operation: "runSync",
        connectorId: connector.manifest.id,
        sourceTypeId: connector.manifest.sourceTypeId,
        syncIds: ["sync-codebeamer-tracker-items"],
        objectRefs: ["tracker:3253"]
      })),
      /platform_blob_ndjson_v1 streaming artifact transport/
    );
  });
});

function restoreEnv(name: string, value: string | undefined): void {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}
