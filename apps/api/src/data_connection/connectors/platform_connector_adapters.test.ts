import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { createCodebeamerConnectorAdapter } from "./codebeamer/adapter.js";
import {
  builtInDataConnectionConnectorAdapters,
  createRestApiConnectorAdapter
} from "./built_in.js";
import { createDataConnectionConnectorRegistry } from "./registry.js";
import {
  CREO_BOM_SYNC_ID,
  CREO_MODEL_SYNC_ID,
  CREO_PARAMETER_SYNC_ID,
  CREO_RESULTS_SYNC_ID,
  CREO_SOURCE_ID,
  CREO_SOURCE_TYPE_ID
} from "./creo/creo_connector_config.js";
import {
  MATLAB_CONNECTOR_ID,
  MATLAB_RESULTS_SYNC_ID,
  MATLAB_SOURCE_ID,
  MATLAB_SOURCE_TYPE_ID,
  MATLAB_WORKSPACE_SYNC_ID
} from "./matlab/matlab_connector_config.js";
import { platformDataConnectionSourceTypes } from "../catalog/source_type_catalog.js";

const CODEBEAMER_ENV_KEYS = [
  "PLATFORM_CODEBEAMER_SOURCE_BASE_URL",
  "PLATFORM_CODEBEAMER_SOURCE_BASE_URL",
  "CODEBEAMER_BASE_URL",
  "CB_BASE_URL",
  "PLATFORM_CODEBEAMER_SOURCE_API_ROOT",
  "PLATFORM_CODEBEAMER_SOURCE_API_ROOT",
  "CODEBEAMER_API_ROOT",
  "PLATFORM_CODEBEAMER_SOURCE_USERNAME",
  "PLATFORM_CODEBEAMER_SOURCE_USERNAME",
  "CODEBEAMER_USERNAME",
  "CB_USERNAME",
  "PLATFORM_CODEBEAMER_SOURCE_PASSWORD",
  "PLATFORM_CODEBEAMER_SOURCE_PASSWORD",
  "CODEBEAMER_PASSWORD",
  "CB_PASSWORD",
  "PLATFORM_CODEBEAMER_SOURCE_TOKEN",
  "PLATFORM_CODEBEAMER_SOURCE_TOKEN",
  "CODEBEAMER_TOKEN",
  "CB_TOKEN",
  "PLATFORM_CODEBEAMER_FIXTURE_ROOT",
  "PLATFORM_CODEBEAMER_FIXTURE_ROOT",
  "CODEBEAMER_FIXTURE_ROOT"
];

const MATLAB_ENV_KEYS = [
  "MATLAB_CONNECTOR_SERVICE_URL",
  "PLATFORM_MATLAB_CONNECTOR_SERVICE_URL",
  "MATLAB_CONNECTOR_PUBLIC_ENDPOINT",
  "PLATFORM_MATLAB_CONNECTOR_PUBLIC_ENDPOINT",
  "MATLAB_CONNECTOR_SESSION",
  "PLATFORM_MATLAB_CONNECTOR_SESSION"
];

const CREO_ENV_KEYS = [
  "CREO_CONNECTOR_SERVICE_URL",
  "PLATFORM_CREO_CONNECTOR_SERVICE_URL",
  "CREO_CONNECTOR_PUBLIC_ENDPOINT",
  "PLATFORM_CREO_CONNECTOR_PUBLIC_ENDPOINT",
  "CREO_NATIVE_BRIDGE_PATH",
  "PLATFORM_CREO_NATIVE_BRIDGE_PATH"
];

async function withEnv<T>(
  keys: string[],
  overrides: Record<string, string>,
  run: () => Promise<T>
): Promise<T> {
  const original = new Map(keys.map((key) => [key, process.env[key]]));
  try {
    for (const key of keys) delete process.env[key];
    for (const [key, value] of Object.entries(overrides)) process.env[key] = value;
    return await run();
  } finally {
    for (const key of keys) {
      const value = original.get(key);
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  }
}

describe("platform connector adapters", () => {
  it("keeps priority source types first and includes protocol connectors", () => {
    assert.deepEqual(
      platformDataConnectionSourceTypes().slice(0, 9).map((sourceType) => sourceType.id),
      ["abfs-gen2", "postgresql", "redis", "codebeamer-rest", "windchill-wrs", "oceans-x-weather", "oceans-x-vessel", "rest-api", "act-on-jdbc"]
    );
    assert.deepEqual(
      platformDataConnectionSourceTypes()
        .filter((sourceType) => ["rest-api", "ftp-ftps", "sftp", "smb", "custom-jdbc", "ldap-jdbc"].includes(sourceType.id))
        .map((sourceType) => sourceType.id),
      ["rest-api", "ftp-ftps", "sftp", "smb", "ldap-jdbc", "custom-jdbc"]
    );
    assert.equal(
      platformDataConnectionSourceTypes().find((sourceType) => sourceType.id === "codebeamer-rest")?.iconUrl,
      "/assets/data-connection/codebeamer.svg"
    );
  });

  it("registers Codebeamer only as a connector-service capability without fixture sources", async () => {
    const tempRoot = await mkdtemp(join(tmpdir(), "foundry-platform-codebeamer-"));
    try {
      const scenarioRoot = join(
        tempRoot,
        "cbplgin_for_weichai",
        "codebase",
        "netmarkets",
        "jsp",
        "ext",
        "ai",
        "demo-scripts"
      );
      await mkdir(scenarioRoot, { recursive: true });
      await writeFile(join(scenarioRoot, "scenario-03.json"), "{}");

      await withEnv(CODEBEAMER_ENV_KEYS, { CODEBEAMER_FIXTURE_ROOT: tempRoot }, async () => {
        const connector = createCodebeamerConnectorAdapter({ appRoot: tempRoot });
        const catalog = await connector.catalog("2026-05-30T00:00:00.000Z");

        assert.equal(connector.manifest.runtime.placement, "connector_service");
        assert.equal(catalog.sourceTypes[0]?.id, "codebeamer-rest");
        assert.deepEqual(catalog.sources, []);
        assert.deepEqual(catalog.syncs, []);
        await assert.rejects(
          () => Promise.resolve(connector.discoverSources!({
            operation: "discoverSources",
            connectorId: connector.manifest.id,
            sourceTypeId: connector.manifest.sourceTypeId
          })),
          /connector service or registered connector agent is required/
        );
      });
    } finally {
      await rm(tempRoot, { recursive: true, force: true });
    }
  });

  it("keeps the REST API catalog-only without publishing runtime operations", async () => {
    const connector = createRestApiConnectorAdapter();
    const catalog = await connector.catalog("2026-05-30T00:00:00.000Z");

    assert.equal(connector.manifest.sourceTypeId, "rest-api");
    assert.equal(connector.manifest.status, "beta");
    assert.deepEqual(connector.manifest.operations, []);
    assert.deepEqual(connector.manifest.capabilities, []);
    assert.deepEqual(catalog.sources, []);
    assert.deepEqual(catalog.syncs, []);
    assert.deepEqual(catalog.agents, []);
    assert.deepEqual(catalog.webhooks, []);
  });

  it("registers MATLAB as a built-in heavy connector with catalog metadata", async () => {
    await withEnv(MATLAB_ENV_KEYS, {}, async () => {
      const adapters = builtInDataConnectionConnectorAdapters({ appRoot: process.cwd() });
      const registry = createDataConnectionConnectorRegistry({ adapters });
      const connector = registry.findByConnectorId(MATLAB_CONNECTOR_ID);

      assert.deepEqual(registry.gaps, []);
      assert.ok(connector);
      assert.equal(connector.manifest.sourceTypeId, MATLAB_SOURCE_TYPE_ID);
      assert.equal(connector.manifest.runtime.placement, "connector_service");
      assert.equal(registry.findBySourceTypeId(MATLAB_SOURCE_TYPE_ID), connector);
      assert.equal(registry.operationAdapter(MATLAB_CONNECTOR_ID, "runSync"), connector);

      const catalog = await connector.catalog("2026-06-23T00:00:00.000Z");
      const source = catalog.sources.find((item) => item.id === MATLAB_SOURCE_ID);

      assert.equal(catalog.sourceTypes.find((item) => item.id === MATLAB_SOURCE_TYPE_ID)?.name, "MATLAB Engine");
      assert.equal(source?.kind, MATLAB_SOURCE_TYPE_ID);
      assert.equal(source?.status, "planned");
      assert.deepEqual(source?.syncIds, [MATLAB_WORKSPACE_SYNC_ID, MATLAB_RESULTS_SYNC_ID]);
      assert.deepEqual(catalog.syncs.map((sync) => sync.id), [MATLAB_WORKSPACE_SYNC_ID, MATLAB_RESULTS_SYNC_ID]);
    });
  });

  it("registers Creo as a built-in C++ heavy connector with catalog metadata", async () => {
    await withEnv(CREO_ENV_KEYS, {}, async () => {
      const adapters = builtInDataConnectionConnectorAdapters({ appRoot: process.cwd() });
      const registry = createDataConnectionConnectorRegistry({ adapters });
      const connector = registry.findBySourceTypeId(CREO_SOURCE_TYPE_ID);

      assert.deepEqual(registry.gaps, []);
      assert.ok(connector);
      assert.equal(connector.manifest.id, "platform.creo");
      assert.equal(connector.manifest.runtime.placement, "connector_service");
      assert.equal(registry.operationAdapter("platform.creo", "writeBackRecords"), connector);
      assert.ok(connector.manifest.capabilities.includes("native_cad_bridge"));

      const catalog = await connector.catalog("2026-06-25T00:00:00.000Z");
      const source = catalog.sources.find((item) => item.id === CREO_SOURCE_ID);

      assert.equal(catalog.sourceTypes.find((item) => item.id === CREO_SOURCE_TYPE_ID)?.name, "PTC Creo Parametric");
      assert.equal(source?.kind, CREO_SOURCE_TYPE_ID);
      assert.equal(source?.status, "planned");
      assert.deepEqual(source?.syncIds, [CREO_MODEL_SYNC_ID, CREO_PARAMETER_SYNC_ID, CREO_BOM_SYNC_ID, CREO_RESULTS_SYNC_ID]);
      assert.deepEqual(source?.objectRefs, ["session:active", "model:active", "parameters:active", "features:active", "bom:active", "mass-properties:active", "exports:", "results:"]);
      assert.deepEqual(catalog.syncs.map((sync) => sync.id), [CREO_MODEL_SYNC_ID, CREO_PARAMETER_SYNC_ID, CREO_BOM_SYNC_ID, CREO_RESULTS_SYNC_ID]);

      const discovered = await connector.discoverSources?.({
        operation: "discoverSources",
        connectorId: connector.manifest.id,
        sourceTypeId: connector.manifest.sourceTypeId,
        limit: 20
      });
      assert.deepEqual(discovered?.sources.map((item) => item.objectRef), source?.objectRefs);

      const exportsPreview = await connector.previewRecords?.({
        operation: "previewRecords",
        connectorId: connector.manifest.id,
        sourceTypeId: connector.manifest.sourceTypeId,
        objectRef: "exports:",
        fieldNames: ["Result ID", "Name", "Kind"],
        limit: 5
      });
      assert.deepEqual(exportsPreview?.fields.map((field) => field.name), ["Result ID", "Name", "Kind"]);
      assert.deepEqual(exportsPreview?.rows[0], ["result:export-step", "STEP export", "export_format"]);
    });
  });

  it("keeps source-specific Windchill adapters out of the source-neutral built-in registry", () => {
    const adapters = builtInDataConnectionConnectorAdapters({ appRoot: process.cwd() });
    const registry = createDataConnectionConnectorRegistry({ adapters });

    assert.deepEqual(registry.gaps, []);
    assert.equal(registry.findBySourceTypeId("windchill-wrs"), undefined);
    assert.equal(registry.operationAdapter("platform.windchill", "runSync"), undefined);
  });

  it("does not dispatch REST operations before a real runtime is implemented", async () => {
    const connector = createRestApiConnectorAdapter();
    const registry = createDataConnectionConnectorRegistry({ adapters: [connector] });

    assert.deepEqual(registry.gaps, []);
    assert.deepEqual(connector.manifest.operations, []);
    assert.equal(registry.operationAdapter(connector.manifest.id, "testConnection"), undefined);
    assert.equal(registry.operationAdapter(connector.manifest.id, "discoverSources"), undefined);
    assert.equal(registry.operationAdapter(connector.manifest.id, "inspectSchema"), undefined);
    assert.equal(registry.operationAdapter(connector.manifest.id, "previewRecords"), undefined);
  });
});
