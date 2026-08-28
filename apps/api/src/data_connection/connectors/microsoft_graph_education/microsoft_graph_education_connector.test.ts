import assert from "node:assert/strict";
import test from "node:test";
import { connectorAdapterOperationNames } from "../adapter.js";
import { platformDataConnectionSourceTypes } from "../../catalog/source_type_catalog.js";
import {
  createMicrosoftGraphEducationConnectorAdapter,
  microsoftGraphEducationConnectorManifest
} from "./adapter.js";

test("Microsoft Graph education source type requires explicit mailbox and meeting scopes", () => {
  const sourceType = platformDataConnectionSourceTypes().find((candidate) => candidate.id === "microsoft-graph-education");
  assert.ok(sourceType);
  assert.equal(sourceType.configuration?.fields.some((field) => field.key === "mailboxUserIds"), true);
  assert.equal(sourceType.configuration?.fields.some((field) => field.key === "meetingsJson"), true);
  assert.equal(sourceType.configuration?.fields.some((field) => field.key === "evidencePolicyId" && field.required), true);
  assert.equal(sourceType.configuration?.fields.some((field) => field.key === "evidenceRetentionPolicyId" && field.required), true);
  assert.equal(sourceType.configuration?.credentialModes.some((mode) => mode.id === "oauth2ClientCredentials"), true);
});

test("Microsoft Graph education API adapter exposes read-only service operations", () => {
  const adapter = createMicrosoftGraphEducationConnectorAdapter();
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
  assert.deepEqual(adapter.manifest, microsoftGraphEducationConnectorManifest());
});

test("configured Microsoft Graph adapter replaces caller runtime values", async () => {
  const bodies: Array<Record<string, unknown>> = [];
  const manifest = microsoftGraphEducationConnectorManifest();
  const fetchImpl = connectorFetch(manifest, bodies);
  const adapter = createMicrosoftGraphEducationConnectorAdapter({
    endpoint: "http://127.0.0.1:8862",
    fetchImpl,
    runtime: {
      sourceId: "source-graph-a",
      clientSecret: "vault-secret-a",
      configuration: { tenantId: "tenant-a", clientId: "client-a", mailboxUserIds: "admissions-a@school.test" }
    }
  });
  await adapter.discoverSources!({
    connectorId: "caller", sourceTypeId: "caller", operation: "discoverSources",
    sourceId: "source-graph-b", config: { microsoftGraphEducationRuntime: { tenantId: "attacker" } }
  });
  assert.deepEqual(adapter.sourceIds, ["source-graph-a"]);
  assert.equal(bodies[0]?.sourceId, "source-graph-a");
  assert.deepEqual(bodies[0]?.config, {
    microsoftGraphEducationRuntime: {
      tenantId: "tenant-a", clientId: "client-a", mailboxUserIds: "admissions-a@school.test", clientSecret: "vault-secret-a"
    }
  });
});

function connectorFetch(manifest: ReturnType<typeof microsoftGraphEducationConnectorManifest>, bodies: Array<Record<string, unknown>>): typeof fetch {
  return (async (input: URL | RequestInfo, init?: RequestInit) => {
    if (String(input).endsWith("/manifest")) return new Response(JSON.stringify({ ok: true, kind: "connector_service_manifest", generatedAt: "2026-08-09T00:00:00.000Z", manifest }), { status: 200 });
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    bodies.push(body);
    return new Response(JSON.stringify({ ok: true, kind: "data_connection_connector_response", generatedAt: "2026-08-09T00:00:00.000Z", connectorId: manifest.id, sourceTypeId: manifest.sourceTypeId, operation: "discoverSources", diagnostics: [], sources: [] }), { status: 200 });
  }) as typeof fetch;
}
