import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  DataConnectionConnectorManifest,
  DataConnectionConnectorRequest,
  DataConnectionConnectorResponse
} from "#shared/data-connection";
import { createConnectorServiceClientAdapter } from "./service_client_adapter.js";
import { createDataConnectionConnectorRegistry } from "./registry.js";

describe("connector service client adapter", () => {
  it("adapts an out-of-process connector service runtime to the API connector contract", async () => {
    const adapter = createConnectorServiceClientAdapter({
      manifest: dassaultConnectorManifest(),
      dispatch: fakeDassaultServiceDispatch
    });
    const registry = createDataConnectionConnectorRegistry({ adapters: [adapter] });

    assert.deepEqual(registry.gaps, []);
    assert.equal(adapter.manifest.runtime.placement, "connector_service");

    const catalog = await adapter.catalog("2026-06-01T00:00:00.000Z");
    assert.equal(catalog.sourceTypes[0]?.id, "dassault-3dexperience");
    assert.deepEqual(catalog.agents, []);
    assert.equal(adapter.manifest.runtime.serviceName, "dassault-connector-service");

    const health = await adapter.testConnection?.({
      operation: "testConnection",
      connectorId: "client-spoof",
      sourceTypeId: "source-spoof"
    });
    assert.equal(health?.connectorId, "dassault.3dexperience");
    assert.equal(health?.sourceTypeId, "dassault-3dexperience");
    assert.equal(health?.operation, "testConnection");
    assert.equal(health?.status, "planned");

    const discovered = await adapter.discoverSources?.({
      operation: "discoverSources",
      connectorId: adapter.manifest.id,
      sourceTypeId: adapter.manifest.sourceTypeId,
      query: "part"
    });
    assert.equal(discovered?.operation, "discoverSources");
    assert.equal(discovered?.ok, false);
    assert.equal(discovered?.diagnostics[0]?.code, "dassault.discovery.scaffold");
  });

  it("rejects retired inline connector-service sync artifacts", async () => {
    const manifest = {
      ...dassaultConnectorManifest(),
      operations: ["runSync" as const],
      runtime: {
        ...dassaultConnectorManifest().runtime,
        artifactTransport: "platform_blob_ndjson_v1" as const
      }
    };
    const adapter = createConnectorServiceClientAdapter({
      manifest,
      dispatch: (request) => ({
        ok: true,
        kind: "data_connection_connector_response",
        generatedAt: "2026-08-20T00:00:00.000Z",
        connectorId: request.connectorId,
        sourceTypeId: request.sourceTypeId,
        operation: "runSync",
        diagnostics: [],
        runs: [{
          runId: "run-inline",
          syncId: "sync-inline",
          syncName: "Inline",
          sourceId: "source-inline",
          sourceName: "Inline source",
          status: "completed",
          mode: "batch",
          transactionType: "snapshot",
          target: "Inline",
          dryRun: false,
          rows: 1,
          startedAt: "2026-08-20T00:00:00.000Z",
          finishedAt: "2026-08-20T00:00:01.000Z",
          detail: "completed",
          blockers: [],
          toolNames: [],
          artifacts: [{
            artifactId: "inline-artifact",
            kind: "snapshot_table",
            name: "Inline artifact",
            rows: [["one"]],
            rowCount: 1,
            generatedAt: "2026-08-20T00:00:01.000Z"
          }]
        }]
      })
    });

    await assert.rejects(
      async () => await adapter.sync!.run!({
        operation: "runSync",
        connectorId: manifest.id,
        sourceTypeId: manifest.sourceTypeId,
        syncIds: ["sync-inline"]
      }),
      /retired inline row data/u
    );
  });

  it("blocks connector-service runSync before dispatch until streaming transport is declared", async () => {
    let dispatched = false;
    const manifest = {
      ...dassaultConnectorManifest(),
      operations: ["runSync" as const]
    };
    const adapter = createConnectorServiceClientAdapter({
      manifest,
      dispatch: () => {
        dispatched = true;
        throw new Error("must not dispatch");
      }
    });
    await assert.rejects(
      async () => await adapter.sync!.run!({
        operation: "runSync",
        connectorId: manifest.id,
        sourceTypeId: manifest.sourceTypeId,
        syncIds: ["sync-blocked"]
      }),
      /blocked until it declares the platform_blob_ndjson_v1/u
    );
    assert.equal(dispatched, false);
  });

  it("blocks planned and implicit APPEND contracts before connector-service dispatch", async () => {
    let dispatches = 0;
    const manifest = {
      ...dassaultConnectorManifest(),
      operations: ["planSync" as const, "runSync" as const],
      runtime: {
        ...dassaultConnectorManifest().runtime,
        artifactTransport: "platform_blob_ndjson_v1" as const
      }
    };
    const adapter = createConnectorServiceClientAdapter({
      manifest,
      capabilityContracts: [{
        kind: "batch_sync",
        availability: "available",
        operations: ["planSync", "runSync"],
        workerTypes: ["foundry_worker"],
        targetKinds: ["dataset"],
        transactionTypes: ["snapshot"]
      }, {
        kind: "cdc_sync",
        availability: "planned",
        operations: ["planSync", "runSync"],
        workerTypes: ["foundry_worker"],
        targetKinds: ["stream"],
        transactionTypes: ["append"]
      }],
      dispatch: () => {
        dispatches += 1;
        throw new Error("planned APPEND must not dispatch");
      }
    });

    const plan = await adapter.sync!.plan!({
      operation: "planSync",
      connectorId: manifest.id,
      sourceTypeId: manifest.sourceTypeId,
      objectRefs: ["table:orders"],
      transactionType: "append"
    });
    const run = await adapter.sync!.run!({
      operation: "runSync",
      connectorId: manifest.id,
      sourceTypeId: manifest.sourceTypeId,
      syncIds: ["sync-orders"],
      transactionType: "append"
    });

    assert.equal(plan.ok, false);
    assert.equal(plan.diagnostics[0]?.code, "connector.transaction_type_unsupported");
    assert.equal(run.ok, false);
    assert.equal(run.runs[0]?.status, "blocked");
    assert.match(run.runs[0]?.blockers[0] ?? "", /does not support APPEND/u);
    assert.equal(dispatches, 0);
  });

  it("marks old connector-service sync catalogs blocked before execution", async () => {
    const manifest = {
      ...dassaultConnectorManifest(),
      operations: ["runSync" as const]
    };
    const adapter = createConnectorServiceClientAdapter({
      manifest,
      dispatch: fakeDassaultServiceDispatch,
      catalog: {
        sourceTypes: [],
        sources: [],
        syncs: [{
          id: "sync-old-service",
          sourceId: "source-old-service",
          name: "Old service sync",
          mode: "manual",
          status: "ready",
          target: "Old",
          description: "Old",
          schedule: "manual",
          tools: [],
          blockers: []
        }],
        agents: [],
        webhooks: [],
        governance: { credentialStorage: "test", writebackPolicy: "read-only", audit: [] }
      }
    });
    const catalog = await adapter.catalog("2026-08-20T00:00:00.000Z");
    assert.equal(catalog.syncs[0]?.status, "blocked");
    assert.match(catalog.syncs[0]?.blockers[0] ?? "", /platform_blob_ndjson_v1/u);
  });
});

function fakeDassaultServiceDispatch(request: DataConnectionConnectorRequest): DataConnectionConnectorResponse {
  if (request.connectorId !== "dassault.3dexperience" || request.sourceTypeId !== "dassault-3dexperience") {
    return {
      ok: false,
      kind: "data_connection_connector_response",
      generatedAt: "2026-06-01T00:00:00.000Z",
      connectorId: request.connectorId,
      sourceTypeId: request.sourceTypeId,
      operation: "testConnection",
      status: "blocked",
      summary: "Request does not target this connector runtime.",
      diagnostics: [{
        severity: "error",
        code: "connector.request.mismatch",
        message: "Request does not target this connector runtime."
      }]
    };
  }
  switch (request.operation) {
    case "testConnection":
      return {
        ok: false,
        kind: "data_connection_connector_response",
        generatedAt: "2026-06-01T00:00:00.000Z",
        connectorId: request.connectorId,
        sourceTypeId: request.sourceTypeId,
        operation: "testConnection",
        diagnostics: [{
          severity: "warning",
          code: "dassault.runtime.scaffold",
          message: "Dassault connector runtime scaffold is installed; live vendor client is not configured."
        }],
        status: "planned",
        summary: "Dassault runtime scaffold is available but not connected to a live tenant."
      };
    case "discoverSources":
      return {
        ok: false,
        kind: "data_connection_connector_response",
        generatedAt: "2026-06-01T00:00:00.000Z",
        connectorId: request.connectorId,
        sourceTypeId: request.sourceTypeId,
        operation: "discoverSources",
        diagnostics: [{
          severity: "warning",
          code: "dassault.discovery.scaffold",
          message: "Source discovery requires a configured Dassault runtime client."
        }],
        sources: []
      };
    case "inspectSchema":
      return {
        ok: false,
        kind: "data_connection_connector_response",
        generatedAt: "2026-06-01T00:00:00.000Z",
        connectorId: request.connectorId,
        sourceTypeId: request.sourceTypeId,
        operation: "inspectSchema",
        diagnostics: [],
        schema: []
      };
    case "previewRecords":
      return {
        ok: false,
        kind: "data_connection_connector_response",
        generatedAt: "2026-06-01T00:00:00.000Z",
        connectorId: request.connectorId,
        sourceTypeId: request.sourceTypeId,
        operation: "previewRecords",
        diagnostics: [],
        fields: [],
        rows: [],
        rowCount: 0,
        masked: true
      };
    case "planSync":
      return {
        ok: false,
        kind: "data_connection_connector_response",
        generatedAt: "2026-06-01T00:00:00.000Z",
        connectorId: request.connectorId,
        sourceTypeId: request.sourceTypeId,
        operation: "planSync",
        diagnostics: [],
        plans: []
      };
    case "runSync":
      return {
        ok: false,
        kind: "data_connection_connector_response",
        generatedAt: "2026-06-01T00:00:00.000Z",
        connectorId: request.connectorId,
        sourceTypeId: request.sourceTypeId,
        operation: "runSync",
        diagnostics: [],
        runs: []
      };
    case "writeBackRecords":
      return {
        ok: false,
        kind: "data_connection_connector_response",
        generatedAt: "2026-06-01T00:00:00.000Z",
        connectorId: request.connectorId,
        sourceTypeId: request.sourceTypeId,
        operation: "writeBackRecords",
        diagnostics: [],
        action: request.action,
        dryRun: request.dryRun ?? true,
        writes: []
      };
  }
}

function dassaultConnectorManifest(): DataConnectionConnectorManifest {
  return {
    id: "dassault.3dexperience",
    sourceTypeId: "dassault-3dexperience",
    name: "Dassault 3DEXPERIENCE",
    vendor: "Dassault Systemes",
    family: "PLM and manufacturing",
    protocol: "REST/native",
    version: "0.1.0",
    status: "planned",
    capabilities: ["test_connection", "discover_sources"],
    operations: ["testConnection", "discoverSources"],
    auth: {
      mode: "platform_secret",
      secretRefRequired: true,
      fields: []
    },
    runtime: {
      placement: "connector_service",
      adapterId: "dassault.3dexperience",
      serviceName: "dassault-connector-service"
    },
    tags: ["plm", "cad", "manufacturing"],
    governance: {
      dataClassification: ["engineering", "plm"],
      networkPolicy: "Runtime must execute inside an approved network zone with vendor license access.",
      writebackPolicy: "Read-only until governed writeback proposals are separately approved.",
      auditEvents: ["connector.testConnection", "connector.discoverSources"]
    }
  };
}
