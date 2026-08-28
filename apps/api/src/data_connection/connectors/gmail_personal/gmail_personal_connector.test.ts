import assert from "node:assert/strict";
import test from "node:test";
import { platformDataConnectionSourceTypes } from "../../catalog/source_type_catalog.js";
import { connectorAdapterOperationNames } from "../adapter.js";
import { createGmailPersonalConnectorAdapter, gmailPersonalConnectorManifest } from "./adapter.js";

test("Gmail personal source type exposes explicit OAuth, label, and evidence controls", () => {
  const sourceType = platformDataConnectionSourceTypes().find((candidate) => candidate.id === "gmail-personal");
  assert.ok(sourceType);
  assert.equal(sourceType.configuration?.fields.some((field) => field.key === "mailScope" && field.defaultValue === "approved_labels"), true);
  assert.equal(sourceType.configuration?.fields.some((field) => field.key === "labelIds" && !field.required), true);
  assert.equal(sourceType.configuration?.fields.some((field) => field.key === "evidencePolicyId" && field.required), true);
  assert.equal(sourceType.configuration?.credentialModes.some((mode) => mode.id === "oauth2RefreshToken"), true);
});

test("Gmail personal API adapter exposes sync and independently gated writeback operations", () => {
  const adapter = createGmailPersonalConnectorAdapter();
  assert.deepEqual(connectorAdapterOperationNames(adapter), [
    "testConnection", "discoverSources", "inspectSchema", "previewRecords", "planSync", "runSync", "writeBackRecords"
  ]);
  assert.match(adapter.manifest.governance.writebackPolicy, /separate process-owned gates/i);
  assert.deepEqual(adapter.manifest, gmailPersonalConnectorManifest());
});

test("configured Gmail adapter replaces caller OAuth runtime values", async () => {
  const bodies: Array<Record<string, unknown>> = [];
  const manifest = gmailPersonalConnectorManifest();
  const adapter = createGmailPersonalConnectorAdapter({
    endpoint: "http://127.0.0.1:8864",
    fetchImpl: connectorFetch(manifest, bodies),
    runtime: {
      sourceId: "source-gmail-a",
      clientSecret: "vault-client-secret",
      refreshToken: "vault-refresh-token",
      configuration: { clientId: "client-a", userId: "me", labelIds: "INBOX" }
    }
  });
  await adapter.discoverSources!({
    connectorId: "caller", sourceTypeId: "caller", operation: "discoverSources",
    sourceId: "source-gmail-b", config: { gmailPersonalRuntime: { refreshToken: "attacker" } }
  });
  assert.deepEqual(adapter.sourceIds, ["source-gmail-a"]);
  assert.equal(bodies[0]?.sourceId, "source-gmail-a");
  assert.deepEqual(bodies[0]?.config, {
    gmailPersonalRuntime: {
      clientId: "client-a", userId: "me", labelIds: "INBOX",
      clientSecret: "vault-client-secret", refreshToken: "vault-refresh-token"
    }
  });
});

function connectorFetch(manifest: ReturnType<typeof gmailPersonalConnectorManifest>, bodies: Array<Record<string, unknown>>): typeof fetch {
  return (async (input: URL | RequestInfo, init?: RequestInit) => {
    if (String(input).endsWith("/manifest")) return new Response(JSON.stringify({ ok: true, kind: "connector_service_manifest", generatedAt: "2026-08-09T00:00:00.000Z", manifest }), { status: 200 });
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    bodies.push(body);
    return new Response(JSON.stringify({ ok: true, kind: "data_connection_connector_response", generatedAt: "2026-08-09T00:00:00.000Z", connectorId: manifest.id, sourceTypeId: manifest.sourceTypeId, operation: "discoverSources", diagnostics: [], sources: [] }), { status: 200 });
  }) as typeof fetch;
}
