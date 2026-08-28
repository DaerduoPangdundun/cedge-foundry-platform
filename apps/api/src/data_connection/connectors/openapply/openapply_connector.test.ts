import assert from "node:assert/strict";
import test from "node:test";
import { connectorAdapterOperationNames } from "../adapter.js";
import { createOpenApplyConnectorAdapter, openApplyConnectorManifest } from "./adapter.js";
import { platformDataConnectionSourceTypes } from "../../catalog/source_type_catalog.js";

test("OpenApply source type exposes an explicit tenant and resource contract", () => {
  const sourceType = platformDataConnectionSourceTypes().find((candidate) => candidate.id === "openapply-public-api");
  assert.ok(sourceType);
  assert.equal(sourceType.status, "beta");
  assert.equal(sourceType.configuration?.fields.some((field) => field.key === "resourceConfigJson" && field.required), true);
  assert.equal(sourceType.configuration?.credentialModes.some((mode) => mode.id === "apiToken"), true);
});

test("OpenApply API adapter delegates the complete connector contract to a service runtime", () => {
  const adapter = createOpenApplyConnectorAdapter();
  assert.deepEqual(connectorAdapterOperationNames(adapter), [
    "testConnection",
    "discoverSources",
    "inspectSchema",
    "previewRecords",
    "planSync",
    "runSync",
    "writeBackRecords"
  ]);
  assert.equal(adapter.manifest.runtime.placement, "connector_service");
  assert.equal(adapter.manifest.runtime.worker?.type, "foundry_worker");
  assert.deepEqual(adapter.manifest.runtime.network?.egress, ["direct_egress", "agent_proxy"]);
  assert.deepEqual(adapter.manifest, openApplyConnectorManifest());
});

test("configured OpenApply adapter injects its authoritative source runtime per dispatch", async () => {
  const bodies: Array<Record<string, unknown>> = [];
  const manifest = openApplyConnectorManifest();
  const fetchImpl = (async (input: URL | RequestInfo, init?: RequestInit) => {
    if (String(input).endsWith("/manifest")) {
      return new Response(JSON.stringify({
        ok: true,
        kind: "connector_service_manifest",
        generatedAt: "2026-08-09T00:00:00.000Z",
        manifest
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    bodies.push(body);
    return new Response(JSON.stringify({
      ok: true,
      kind: "data_connection_connector_response",
      generatedAt: "2026-08-09T00:00:00.000Z",
      connectorId: manifest.id,
      sourceTypeId: manifest.sourceTypeId,
      operation: "previewRecords",
      diagnostics: [],
      fields: [],
      rows: [],
      rowCount: 0,
      masked: true
    }), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  const adapter = createOpenApplyConnectorAdapter({
    endpoint: "http://127.0.0.1:8861",
    fetchImpl,
    runtime: {
      sourceId: "source-school-a",
      token: "vault-token-a",
      configuration: {
        endpoint: "https://school-a.example.test",
        apiRoot: "/public-api",
        resourceConfigJson: "[]"
      }
    }
  });

  await adapter.previewRecords!({
    connectorId: "hostile",
    sourceTypeId: "hostile",
    operation: "previewRecords",
    sourceId: "source-school-b",
    objectRef: "resource:families",
    config: { openApplyRuntime: { endpoint: "https://attacker.example.test", token: "attacker-token" } }
  });

  assert.deepEqual(adapter.sourceIds, ["source-school-a"]);
  assert.equal(bodies[0]?.sourceId, "source-school-a");
  assert.deepEqual(bodies[0]?.config, {
    openApplyRuntime: {
      endpoint: "https://school-a.example.test",
      apiRoot: "/public-api",
      resourceConfigJson: "[]",
      token: "vault-token-a"
    }
  });
});
