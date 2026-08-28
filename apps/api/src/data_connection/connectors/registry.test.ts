import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  DataConnectionConnectorManifest,
  DataConnectionConnectorTestConnectionResponse
} from "#shared/data-connection";
import type { DataConnectionConnectorAdapter } from "./adapter.js";
import { createDataConnectionConnectorRegistry } from "./registry.js";

describe("data connection connector registry", () => {
  it("indexes adapters by connector id and source type", () => {
    const adapter = connectorAdapter("dassault-runtime", "dassault-3dexperience");
    const registry = createDataConnectionConnectorRegistry({ adapters: [adapter] });

    assert.equal(registry.findByConnectorId("dassault-runtime"), adapter);
    assert.equal(registry.findBySourceTypeId("dassault-3dexperience"), adapter);
    assert.equal(registry.manifests[0]?.runtime.placement, "connector_service");
  });

  it("routes only implemented and declared operations", () => {
    const adapter = connectorAdapter("windchill-runtime", "windchill-wrs");
    const registry = createDataConnectionConnectorRegistry({ adapters: [adapter] });

    assert.equal(registry.operationAdapter("windchill-runtime", "testConnection"), adapter);
    assert.equal(registry.operationAdapter("windchill-runtime", "runSync"), undefined);
  });

  it("records gaps for duplicate source types and incomplete adapters", () => {
    const complete = connectorAdapter("windchill-one", "windchill-wrs");
    const duplicate = connectorAdapter("windchill-two", "windchill-wrs");
    const incomplete = connectorAdapter("dassault-one", "dassault-3dexperience", ["testConnection", "discoverSources"]);
    const registry = createDataConnectionConnectorRegistry({ adapters: [complete, duplicate, incomplete] });

    assert.deepEqual(registry.gaps, [
      "Connector source type windchill-wrs has multiple runtime adapters; first adapter is active.",
      "Connector dassault-one declares discoverSources but the adapter does not implement it."
    ]);
  });
});

function connectorAdapter(
  connectorId: string,
  sourceTypeId: string,
  operations: DataConnectionConnectorManifest["operations"] = ["testConnection"]
): DataConnectionConnectorAdapter {
  return {
    manifest: connectorManifest(connectorId, sourceTypeId, operations),
    catalog: () => ({
      sourceTypes: [],
      sources: [],
      syncs: [],
      agents: [],
      webhooks: [],
      governance: {
        credentialStorage: "test",
        writebackPolicy: "read-only",
        audit: []
      }
    }),
    testConnection: (request): DataConnectionConnectorTestConnectionResponse => ({
      ok: true,
      kind: "data_connection_connector_response",
      generatedAt: "2026-06-13T00:00:00.000Z",
      connectorId: request.connectorId,
      sourceTypeId: request.sourceTypeId,
      operation: "testConnection",
      diagnostics: [],
      status: "ready",
      summary: "Connector runtime is reachable."
    })
  };
}

function connectorManifest(
  connectorId: string,
  sourceTypeId: string,
  operations: DataConnectionConnectorManifest["operations"]
): DataConnectionConnectorManifest {
  return {
    id: connectorId,
    sourceTypeId,
    name: connectorId,
    vendor: "Test",
    family: "PLM",
    protocol: "REST",
    version: "0.1.0",
    status: "experimental",
    capabilities: ["test_connection"],
    operations,
    auth: {
      mode: "platform_secret",
      secretRefRequired: true,
      fields: []
    },
    runtime: {
      placement: "connector_service",
      adapterId: connectorId,
      serviceName: `${connectorId}-service`
    },
    tags: ["test"],
    governance: {
      dataClassification: ["engineering"],
      networkPolicy: "test network policy",
      writebackPolicy: "read-only",
      auditEvents: ["connector.testConnection"]
    }
  };
}
