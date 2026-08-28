import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { DataConnectionConnectorAdapter } from "./adapter.js";
import { discoverDataConnectionSourcesFromConnectors } from "./discovery.js";

describe("data connection connector discovery", () => {
  it("keeps a source-type adapter active when no instance adapter is registered", async () => {
    const sourceTypeAdapter = adapter("platform.windchill", "windchill-wrs", ["domain:ProdMgmt"]);
    const response = await discoverDataConnectionSourcesFromConnectors([sourceTypeAdapter], {
      sourceId: "source-windchill-wrs-core",
      sourceTypeId: "windchill-wrs"
    });

    assert.deepEqual(response.sources.map((source) => source.objectRef), ["domain:ProdMgmt"]);
  });

  it("isolates discovery to the matching instance adapter when one is registered", async () => {
    const platform = adapter("platform.postgresql", "postgresql", ["table:public.platform_table"]);
    const instance = adapter("platform.postgresql.instance.one", "postgresql", ["table:public.instance_table"]);
    instance.sourceIds = ["source-instance-one"];
    const response = await discoverDataConnectionSourcesFromConnectors([instance, platform], {
      sourceId: "source-instance-one",
      sourceTypeId: "postgresql"
    });

    assert.deepEqual(response.sources.map((source) => source.objectRef), ["table:public.instance_table"]);
  });
  it("aggregates discoverSources responses with source type and query filtering", async () => {
    const response = await discoverDataConnectionSourcesFromConnectors([
      adapter("postgres.connector", "postgresql", ["orders", "customers"]),
      adapter("windchill.connector", "windchill-wrs", ["parts"])
    ], {
      sourceTypeId: "postgresql",
      query: "order",
      limit: 5,
      projectId: "project-one"
    });

    assert.equal(response.operation, "discoverSources");
    assert.equal(response.connectorId, "data-connection.discovery");
    assert.equal(response.sourceTypeId, "postgresql");
    assert.deepEqual(response.sources.map((source) => source.objectRef), ["orders"]);
  });
});

function adapter(
  connectorId: string,
  sourceTypeId: string,
  refs: string[]
): DataConnectionConnectorAdapter {
  return {
    manifest: {
      id: connectorId,
      sourceTypeId,
      name: connectorId,
      vendor: "test",
      family: "test",
      protocol: "test",
      version: "0.1.0",
      status: "beta",
      capabilities: ["discover_sources"],
      operations: ["discoverSources"],
      auth: { mode: "none", secretRefRequired: false, fields: [] },
      runtime: { placement: "api_adapter", adapterId: connectorId },
      tags: [],
      governance: {
        dataClassification: ["test"],
        networkPolicy: "test",
        writebackPolicy: "read-only",
        auditEvents: ["connector.discoverSources"]
      }
    },
    catalog: () => ({ sourceTypes: [], sources: [], syncs: [], agents: [], webhooks: [], governance: { credentialStorage: "test", writebackPolicy: "read-only", audit: [] } }),
    discoverSources: (request) => ({
      ok: true,
      kind: "data_connection_connector_response",
      generatedAt: "2026-06-01T00:00:00.000Z",
      connectorId: request.connectorId,
      sourceTypeId: request.sourceTypeId,
      operation: "discoverSources",
      diagnostics: [],
      sources: refs.map((ref) => ({
        objectRef: ref,
        name: ref,
        type: sourceTypeId,
        metadata: { projectId: request.projectId ?? "" }
      }))
    })
  };
}
