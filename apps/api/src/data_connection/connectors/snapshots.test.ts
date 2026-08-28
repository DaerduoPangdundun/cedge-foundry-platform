import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  DataConnectionConnectorInspectSchemaRequest,
  DataConnectionConnectorPreviewRecordsRequest
} from "#shared/data-connection";
import type { DataConnectionConnectorAdapter } from "./adapter.js";
import {
  dataConnectionObjectPreviewSnapshotFromConnectors,
  dataConnectionObjectSchemaSnapshotFromConnectors,
  dataConnectionSourcePreviewSnapshotFromConnectors,
  dataConnectionSourceSchemaSnapshotFromConnectors
} from "./snapshots.js";

describe("data connection connector snapshots", () => {
  it("prefers standard connector operations over legacy snapshot callbacks", async () => {
    const inspected: DataConnectionConnectorInspectSchemaRequest[] = [];
    const previewed: DataConnectionConnectorPreviewRecordsRequest[] = [];
    const adapter: DataConnectionConnectorAdapter = {
      manifest: manifest(),
      catalog: () => ({
        sourceTypes: [],
        sources: [],
        syncs: [],
        agents: [],
        webhooks: [],
        governance: { credentialStorage: "test", writebackPolicy: "read-only", audit: [] }
      }),
      sourceSchema: () => {
        throw new Error("legacy sourceSchema must not be called when inspectSchema is available");
      },
      sourcePreview: () => {
        throw new Error("legacy sourcePreview must not be called when previewRecords is available");
      },
      inspectSchema: (request) => {
        inspected.push(request);
        return {
          ok: true,
          kind: "data_connection_connector_response",
          generatedAt: "2026-06-01T00:00:00.000Z",
          connectorId: request.connectorId,
          sourceTypeId: request.sourceTypeId,
          operation: "inspectSchema",
          diagnostics: [],
          schema: [{ name: "partNumber", type: "CHAR", origin: "vendor", linked: 1 }],
          rowCount: 12
        };
      },
      previewRecords: (request) => {
        previewed.push(request);
        return {
          ok: true,
          kind: "data_connection_connector_response",
          generatedAt: "2026-06-01T00:00:00.000Z",
          connectorId: request.connectorId,
          sourceTypeId: request.sourceTypeId,
          operation: "previewRecords",
          diagnostics: [],
          fields: [{ name: "partNumber", type: "CHAR", origin: "vendor", linked: 1 }],
          rows: [["PN-100"]],
          rowCount: 1,
          masked: true
        };
      }
    };

    const schema = await dataConnectionSourceSchemaSnapshotFromConnectors([adapter], "source-heavy");
    const preview = await dataConnectionSourcePreviewSnapshotFromConnectors([adapter], "source-heavy", {
      fieldNames: ["partNumber"],
      limit: 1
    });

    assert.equal(inspected[0]?.objectRef, "source-heavy");
    assert.equal(previewed[0]?.objectRef, "source-heavy");
    assert.deepEqual(previewed[0]?.fieldNames, ["partNumber"]);
    assert.equal(schema?.provenance.provider, "connector_snapshot");
    assert.equal(schema?.fields[0]?.name, "partNumber");
    assert.deepEqual(preview?.rows, [["PN-100"]]);
  });

  it("loads connector object schema and preview by source type id", async () => {
    const inspected: DataConnectionConnectorInspectSchemaRequest[] = [];
    const previewed: DataConnectionConnectorPreviewRecordsRequest[] = [];
    const adapter: DataConnectionConnectorAdapter = {
      manifest: manifest(),
      catalog: () => ({
        sourceTypes: [],
        sources: [],
        syncs: [],
        agents: [],
        webhooks: [],
        governance: { credentialStorage: "test", writebackPolicy: "read-only", audit: [] }
      }),
      inspectSchema: (request) => {
        inspected.push(request);
        return {
          ok: true,
          kind: "data_connection_connector_response",
          generatedAt: "2026-06-01T00:00:00.000Z",
          connectorId: request.connectorId,
          sourceTypeId: request.sourceTypeId,
          operation: "inspectSchema",
          diagnostics: [],
          schema: [{ name: "Item ID", type: "CHAR", origin: "Codebeamer", linked: 1 }]
        };
      },
      previewRecords: (request) => {
        previewed.push(request);
        return {
          ok: true,
          kind: "data_connection_connector_response",
          generatedAt: "2026-06-01T00:00:00.000Z",
          connectorId: request.connectorId,
          sourceTypeId: request.sourceTypeId,
          operation: "previewRecords",
          diagnostics: [],
          fields: [{ name: "Item ID", type: "CHAR", origin: "Codebeamer", linked: 1 }],
          rows: [["1518"]],
          rowCount: 1,
          masked: true
        };
      }
    };

    const schema = await dataConnectionObjectSchemaSnapshotFromConnectors([adapter], "tracker:4322", "heavy-source");
    const preview = await dataConnectionObjectPreviewSnapshotFromConnectors([adapter], "tracker:4322", {
      fieldNames: ["Item ID"],
      limit: 1
    }, "heavy-source");

    assert.equal(inspected[0]?.objectRef, "tracker:4322");
    assert.equal(previewed[0]?.objectRef, "tracker:4322");
    assert.deepEqual(previewed[0]?.fieldNames, ["Item ID"]);
    assert.equal(schema?.sourceId, "tracker:4322");
    assert.deepEqual(preview?.rows, [["1518"]]);
  });

  it("resolves a project-scoped source id to the connector source id", async () => {
    const inspected: DataConnectionConnectorInspectSchemaRequest[] = [];
    const previewed: DataConnectionConnectorPreviewRecordsRequest[] = [];
    const adapter: DataConnectionConnectorAdapter = {
      manifest: manifest(),
      sourceIds: ["source-heavy-canonical", "project-source-heavy"],
      catalog: () => ({
        sourceTypes: [],
        sources: [{
          id: "source-heavy-canonical",
          name: "Heavy",
          kind: "heavy-source",
          status: "ready",
          runtime: "external_http",
          system: "Heavy",
          description: "",
          owner: "platform",
          authMode: "local_runtime",
          ontologyDataSources: [],
          capabilities: [],
          syncIds: [],
          agentIds: [],
          webhookIds: [],
          health: { configured: true, summary: "ready", diagnostics: [] }
        }],
        syncs: [],
        agents: [],
        webhooks: [],
        governance: { credentialStorage: "test", writebackPolicy: "read-only", audit: [] }
      }),
      inspectSchema: (request) => {
        inspected.push(request);
        return {
          ok: true,
          kind: "data_connection_connector_response",
          generatedAt: "2026-06-01T00:00:00.000Z",
          connectorId: request.connectorId,
          sourceTypeId: request.sourceTypeId,
          operation: "inspectSchema",
          diagnostics: [],
          schema: [{ name: "partNumber", type: "CHAR", origin: "vendor", linked: 1 }]
        };
      },
      previewRecords: (request) => {
        previewed.push(request);
        return {
          ok: true,
          kind: "data_connection_connector_response",
          generatedAt: "2026-06-01T00:00:00.000Z",
          connectorId: request.connectorId,
          sourceTypeId: request.sourceTypeId,
          operation: "previewRecords",
          fields: [{ name: "partNumber", type: "CHAR", origin: "vendor", linked: 1 }],
          rows: [["PN-100"]],
          rowCount: 1,
          masked: true,
          diagnostics: []
        };
      }
    };

    const schema = await dataConnectionSourceSchemaSnapshotFromConnectors([adapter], "project-source-heavy");
    const preview = await dataConnectionSourcePreviewSnapshotFromConnectors([adapter], "project-source-heavy", { limit: 1 });

    assert.equal(inspected[0]?.objectRef, "source-heavy-canonical");
    assert.equal(previewed[0]?.objectRef, "source-heavy-canonical");
    assert.equal(schema?.sourceId, "project-source-heavy");
    assert.equal(preview?.sourceId, "project-source-heavy");
  });
});

function manifest(): DataConnectionConnectorAdapter["manifest"] {
  return {
    id: "heavy.connector",
    sourceTypeId: "heavy-source",
    name: "Heavy connector",
    vendor: "Heavy Vendor",
    family: "PLM",
    protocol: "vendor-sdk",
    version: "0.1.0",
    status: "beta",
    capabilities: ["inspect_schema", "preview_records"],
    operations: ["inspectSchema", "previewRecords"],
    auth: { mode: "local_runtime", secretRefRequired: true, fields: [] },
    runtime: {
      placement: "connector_service",
      adapterId: "heavy.connector",
      serviceName: "heavy-connector-runtime"
    },
    tags: ["heavy"],
    governance: {
      dataClassification: ["engineering"],
      networkPolicy: "Vendor runtime network.",
      writebackPolicy: "Read-only.",
      auditEvents: ["connector.inspectSchema", "connector.previewRecords"]
    }
  };
}
