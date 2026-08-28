import assert from "node:assert/strict";
import test from "node:test";
import { connectorAdapterOperationNames } from "../adapter.js";
import { platformDataConnectionSourceTypes } from "../../catalog/source_type_catalog.js";
import { createSchoolKnowledgeConnectorAdapter, schoolKnowledgeConnectorManifest } from "./adapter.js";

test("school knowledge source type exposes a governed document manifest", () => {
  const sourceType = platformDataConnectionSourceTypes().find((candidate) => candidate.id === "school-knowledge-documents");
  assert.ok(sourceType);
  assert.equal(sourceType.status, "beta");
  assert.equal(sourceType.configuration?.fields.some((field) => field.key === "documentsJson" && field.required), true);
  assert.equal(sourceType.configuration?.credentialModes.some((mode) => mode.id === "none"), true);
  assert.equal(sourceType.configuration?.credentialModes.some((mode) => mode.id === "privateToken"), true);
});

test("school knowledge API adapter exposes only read and sync operations", () => {
  const adapter = createSchoolKnowledgeConnectorAdapter();
  assert.deepEqual(connectorAdapterOperationNames(adapter), [
    "testConnection",
    "discoverSources",
    "inspectSchema",
    "previewRecords",
    "planSync",
    "runSync"
  ]);
  assert.equal(adapter.manifest.operations.includes("writeBackRecords"), false);
  assert.equal(adapter.manifest.runtime.placement, "connector_service");
  assert.deepEqual(adapter.manifest, schoolKnowledgeConnectorManifest());
});

test("configured school knowledge adapter replaces caller runtime values", async () => {
  const bodies: Array<Record<string, unknown>> = [];
  const manifest = schoolKnowledgeConnectorManifest();
  const fetchImpl = (async (input: URL | RequestInfo, init?: RequestInit) => {
    if (String(input).endsWith("/manifest")) return new Response(JSON.stringify({ ok: true, kind: "connector_service_manifest", generatedAt: "2026-08-09T00:00:00.000Z", manifest }), { status: 200 });
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    bodies.push(body);
    return new Response(JSON.stringify({ ok: true, kind: "data_connection_connector_response", generatedAt: "2026-08-09T00:00:00.000Z", connectorId: manifest.id, sourceTypeId: manifest.sourceTypeId, operation: "discoverSources", diagnostics: [], sources: [] }), { status: 200 });
  }) as typeof fetch;
  const adapter = createSchoolKnowledgeConnectorAdapter({
    endpoint: "http://127.0.0.1:8863",
    fetchImpl,
    runtime: {
      sourceId: "source-knowledge-a",
      authToken: "vault-token-a",
      configuration: { documentsJson: "[]", credentialOrigin: "https://school-a.example.test" }
    }
  });
  await adapter.discoverSources!({
    connectorId: "caller", sourceTypeId: "caller", operation: "discoverSources",
    sourceId: "source-knowledge-b", config: { schoolKnowledgeRuntime: { documentsJson: "attacker" } }
  });
  assert.deepEqual(adapter.sourceIds, ["source-knowledge-a"]);
  assert.equal(bodies[0]?.sourceId, "source-knowledge-a");
  assert.deepEqual(bodies[0]?.config, {
    schoolKnowledgeRuntime: {
      documentsJson: "[]", credentialOrigin: "https://school-a.example.test", authToken: "vault-token-a"
    }
  });
});
