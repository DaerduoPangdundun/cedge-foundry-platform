import assert from "node:assert/strict";
import test from "node:test";
import { validateConnectorRuntimeContract } from "../../connector_runtime.js";
import {
  createOpenApplyConnectorServiceRuntime,
  openApplyServiceConfigFromEnv,
  type OpenApplyConnectorServiceConfig
} from "./service.js";

const config: OpenApplyConnectorServiceConfig = {
  baseUrl: "https://school.example.test",
  apiRoot: "/public-api",
  token: "secret-token",
  tokenHeader: "Authorization",
  tokenPrefix: "Bearer",
  resources: [{
    id: "families",
    name: "Families",
    path: "/families",
    recordsPath: "data",
    idField: "id",
    updatedAtField: "updatedAt",
    writebackPathTemplate: "/families/{id}",
    writebackFields: ["preferredLanguage"]
  }],
  writebackEnabled: false,
  timeoutMs: 1_000,
  previewLimit: 25,
  syncMaxRecords: 100
};

function requestBase() {
  return { connectorId: "platform.openapply", sourceTypeId: "openapply-public-api" };
}

function mockFetch(calls: Array<{ url: string; init?: RequestInit }>): typeof fetch {
  return (async (input: URL | RequestInfo, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    if (init?.method === "PATCH") {
      return new Response(JSON.stringify({ id: "family-1", updatedAt: "2026-08-08T10:00:00Z" }), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    }
    if (url.endsWith("/families/family-1")) {
      return new Response(JSON.stringify({
        id: "family-1",
        preferredLanguage: "en",
        updatedAt: "2026-08-08T09:00:00Z"
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    return new Response(JSON.stringify({
      data: [{
        id: "family-1",
        parentEmail: "parent@example.test",
        preferredLanguage: "zh-HK",
        updatedAt: "2026-08-08T09:00:00Z"
      }]
    }), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
}

test("OpenApply runtime implements the complete governed connector contract", () => {
  const runtime = createOpenApplyConnectorServiceRuntime({ config, fetch: mockFetch([]) });
  assert.deepEqual(validateConnectorRuntimeContract(runtime), {
    ok: true,
    operations: ["testConnection", "discoverSources", "inspectSchema", "previewRecords", "planSync", "runSync", "writeBackRecords"],
    gaps: []
  });
  assert.equal(runtime.manifest.runtime.placement, "connector_service");
  assert.match(runtime.manifest.governance.writebackPolicy, /Dry-run by default/);
});

test("OpenApply runtime discovers configured resources and produces governed snapshots", async () => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const runtime = createOpenApplyConnectorServiceRuntime({ config, fetch: mockFetch(calls) });

  const health = await runtime.testConnection!({ ...requestBase(), operation: "testConnection" });
  assert.equal(health.ok, true);
  assert.equal(health.status, "ready");

  const discovery = await runtime.discoverSources!({ ...requestBase(), operation: "discoverSources" });
  assert.deepEqual(discovery.sources.map((source) => source.objectRef), ["resource:families"]);

  const schema = await runtime.inspectSchema!({ ...requestBase(), operation: "inspectSchema", objectRef: "resource:families" });
  assert.equal(schema.ok, true);
  assert.ok(schema.schema.some((field) => field.name === "parentEmail"));

  const preview = await runtime.previewRecords!({ ...requestBase(), operation: "previewRecords", objectRef: "resource:families", limit: 10 });
  assert.equal(preview.rowCount, 1);
  assert.equal(preview.masked, true);

  const streamed = await runtime.runSyncStream!({
    ...requestBase(),
    operation: "runSync",
    syncIds: ["sync-openapply-families"],
    objectRefs: ["resource:families"],
    projectId: "project-hk-school",
    dryRun: true
  });
  const sync = streamed.response;
  assert.equal(sync.ok, true);
  assert.equal(sync.runs[0]?.status, "completed");
  assert.deepEqual(sync.runs[0]?.security?.markings, ["personal-data", "student-data", "parent-data"]);
  assert.equal(sync.runs[0]?.artifacts?.[0]?.kind, "snapshot_table");
  assert.equal(sync.runs[0]?.artifacts?.[0]?.rows, undefined);
  const rows = [];
  for await (const row of streamed.artifacts[0]!.rows) rows.push(row);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.rowKey, "family-1");
  assert.equal(calls.every((call) => call.url.startsWith("https://school.example.test/public-api/")), true);
  assert.equal(calls.every((call) => call.init?.redirect === "error"), true);
});

test("OpenApply writeback remains proposal-only until the explicit live gate is enabled", async () => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const runtime = createOpenApplyConnectorServiceRuntime({ config, fetch: mockFetch(calls) });
  const dryRun = await runtime.writeBackRecords!({
    ...requestBase(),
    operation: "writeBackRecords",
    objectRef: "resource:families",
    action: "update",
    records: [{ recordId: "family-1", expectedRevision: "2026-08-08T09:00:00Z", fields: { preferredLanguage: "zh-HK" } }],
    dryRun: true,
    justification: "Admissions staff approved proposal CRMP-001."
  });
  assert.equal(dryRun.ok, true);
  assert.equal(dryRun.writes[0]?.dryRun, true);
  assert.equal(calls.length, 0);

  const live = await runtime.writeBackRecords!({
    ...requestBase(),
    operation: "writeBackRecords",
    objectRef: "resource:families",
    action: "update",
    records: [{ recordId: "family-1", expectedRevision: "2026-08-08T09:00:00Z", fields: { preferredLanguage: "zh-HK" } }],
    dryRun: false,
    justification: "Admissions staff approved proposal CRMP-001."
  });
  assert.equal(live.ok, false);
  assert.match(live.writes[0]?.blockers[0] ?? "", /OPENAPPLY_ENABLE_WRITEBACK/);
  assert.equal(calls.length, 0);
});

test("OpenApply live writeback enforces field allowlists and optimistic concurrency", async () => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const runtime = createOpenApplyConnectorServiceRuntime({
    config: { ...config, writebackEnabled: true },
    fetch: mockFetch(calls)
  });

  const disallowed = await runtime.writeBackRecords!({
    ...requestBase(),
    operation: "writeBackRecords",
    objectRef: "resource:families",
    action: "update",
    records: [{ recordId: "family-1", expectedRevision: "2026-08-08T09:00:00Z", fields: { internalRiskScore: 99 } }],
    dryRun: false,
    justification: "Admissions staff approved proposal CRMP-002."
  });
  assert.equal(disallowed.ok, false);
  assert.match(disallowed.writes[0]?.blockers.join(" ") ?? "", /not approved for writeback/);
  assert.equal(calls.length, 0);

  const stale = await runtime.writeBackRecords!({
    ...requestBase(),
    operation: "writeBackRecords",
    objectRef: "resource:families",
    action: "update",
    records: [{ recordId: "family-1", expectedRevision: "2026-08-08T08:00:00Z", fields: { preferredLanguage: "zh-HK" } }],
    dryRun: false,
    justification: "Admissions staff approved proposal CRMP-003."
  });
  assert.equal(stale.ok, false);
  assert.equal(stale.writes[0]?.currentRevision, "2026-08-08T09:00:00Z");
  assert.equal(calls.filter((call) => call.init?.method === "PATCH").length, 0);

  const current = await runtime.writeBackRecords!({
    ...requestBase(),
    operation: "writeBackRecords",
    objectRef: "resource:families",
    action: "update",
    records: [{ recordId: "family-1", expectedRevision: "2026-08-08T09:00:00Z", fields: { preferredLanguage: "zh-HK" } }],
    dryRun: false,
    justification: "Admissions staff approved proposal CRMP-004."
  });
  assert.equal(current.ok, true);
  assert.equal(current.writes[0]?.currentRevision, "2026-08-08T09:00:00Z");
  assert.equal(calls.filter((call) => call.init?.method === "PATCH").length, 1);
});

test("OpenApply resource paths are tenant-configured and reject absolute URLs", () => {
  assert.throws(() => openApplyServiceConfigFromEnv({
    OPENAPPLY_BASE_URL: "https://school.example.test",
    OPENAPPLY_TOKEN: "token",
    OPENAPPLY_RESOURCE_CONFIG_JSON: JSON.stringify([{ id: "families", name: "Families", path: "https://attacker.example/data" }])
  }), /must be relative/);
});

test("OpenApply request runtimes isolate tenant endpoints, contracts, credentials, and live-write gates", async () => {
  const calls: Array<{ url: string; authorization?: string }> = [];
  const runtime = createOpenApplyConnectorServiceRuntime({
    config: { ...config, baseUrl: undefined, token: undefined, resources: [], writebackEnabled: false },
    fetch: (async (input: URL | RequestInfo, init?: RequestInit) => {
      calls.push({
        url: String(input),
        authorization: new Headers(init?.headers).get("authorization") ?? undefined
      });
      return new Response(JSON.stringify({ data: [{ id: "one" }] }), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    }) as typeof fetch
  });
  const requestConfig = (endpoint: string, token: string, resourceId: string) => ({
    openApplyRuntime: {
      endpoint,
      apiRoot: "/public-api",
      token,
      tokenHeader: "Authorization",
      tokenPrefix: "Bearer",
      resourceConfigJson: JSON.stringify([{
        id: resourceId,
        name: resourceId,
        path: `/${resourceId}`,
        idField: "id",
        updatedAtField: "updatedAt",
        writebackPathTemplate: `/${resourceId}/{id}`,
        writebackFields: ["preferredLanguage"]
      }])
    }
  });

  const first = await runtime.previewRecords!({
    ...requestBase(),
    operation: "previewRecords",
    sourceId: "source-school-a",
    objectRef: "resource:families-a",
    config: requestConfig("https://school-a.example.test", "token-a", "families-a")
  });
  const second = await runtime.previewRecords!({
    ...requestBase(),
    operation: "previewRecords",
    sourceId: "source-school-b",
    objectRef: "resource:families-b",
    config: requestConfig("https://school-b.example.test", "token-b", "families-b")
  });
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  assert.deepEqual(calls.map((call) => call.url), [
    "https://school-a.example.test/public-api/families-a?limit=25&offset=0",
    "https://school-b.example.test/public-api/families-b?limit=25&offset=0"
  ]);
  assert.deepEqual(calls.map((call) => call.authorization), ["Bearer token-a", "Bearer token-b"]);

  const live = await runtime.writeBackRecords!({
    ...requestBase(),
    operation: "writeBackRecords",
    sourceId: "source-school-a",
    objectRef: "resource:families-a",
    action: "update",
    records: [{ recordId: "one", expectedRevision: "1", fields: { preferredLanguage: "zh-HK" } }],
    dryRun: false,
    justification: "Approved",
    config: {
      openApplyRuntime: {
        ...requestConfig("https://school-a.example.test", "token-a", "families-a").openApplyRuntime,
        writebackEnabled: true
      }
    }
  });
  assert.equal(live.ok, false);
  assert.match(live.writes[0]?.blockers.join(" ") ?? "", /OPENAPPLY_ENABLE_WRITEBACK/);
  assert.equal(calls.length, 2);
});
