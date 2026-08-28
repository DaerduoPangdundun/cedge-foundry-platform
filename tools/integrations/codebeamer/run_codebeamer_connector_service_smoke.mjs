#!/usr/bin/env node

const serviceUrl = normalizeUrl(process.env.CODEBEAMER_CONNECTOR_SERVICE_URL ?? process.env.PLATFORM_CODEBEAMER_CONNECTOR_SERVICE_URL ?? "http://127.0.0.1:8891");
const requireReady = truthy(process.env.CODEBEAMER_SMOKE_REQUIRE_READY);
const trackerRef = process.env.CODEBEAMER_SMOKE_TRACKER_REF ?? "tracker:3538";
const recordId = process.env.CODEBEAMER_SMOKE_RECORD_ID ?? "1552";
const expectedRevision = process.env.CODEBEAMER_SMOKE_EXPECTED_REVISION ?? "0";
const stamp = new Date().toISOString().replace(/[-:.TZ]/g, "").slice(0, 14);

const connectorId = "platform.codebeamer";
const sourceTypeId = "codebeamer-rest";

const result = {
  ok: false,
  serviceUrl,
  generatedAt: new Date().toISOString(),
  checks: {}
};

try {
  const health = await getJson("/health");
  result.checks.health = {
    ok: Boolean(health.ok),
    status: health.status,
    connectorId: health.connectorId,
    operations: health.operations
  };
  assert(health.ok, "connector service health is not ready");
  assert(health.connectorId === connectorId, `unexpected connector id: ${health.connectorId}`);
  assert(Array.isArray(health.operations) && health.operations.includes("writeBackRecords"), "connector service does not expose writeBackRecords");

  const manifest = await getJson("/manifest");
  result.checks.manifest = {
    ok: Boolean(manifest.ok),
    sourceTypeId: manifest.manifest?.sourceTypeId,
    placement: manifest.manifest?.runtime?.placement
  };
  assert(manifest.ok, "connector service manifest request failed");
  assert(manifest.manifest?.sourceTypeId === sourceTypeId, `unexpected source type id: ${manifest.manifest?.sourceTypeId}`);
  assert(manifest.manifest?.runtime?.placement === "connector_service", "Codebeamer runtime is not hosted as a connector service");

  const connection = await dispatch({
    operation: "testConnection",
    connectorId,
    sourceTypeId
  });
  result.checks.testConnection = {
    ok: Boolean(connection.ok),
    status: connection.status,
    summary: connection.summary,
    diagnostics: connection.diagnostics ?? []
  };
  if (requireReady) {
    assert(connection.ok, `testConnection is not ready: ${connection.summary ?? "no summary"}`);
  }

  const dryRun = await dispatch({
    operation: "writeBackRecords",
    connectorId,
    sourceTypeId,
    objectRef: trackerRef,
    action: "update",
    dryRun: true,
    records: [{
      recordId,
      expectedRevision,
      fields: {
        Name: `Codex connector service dry-run smoke ${stamp}`
      }
    }],
    justification: `Codex connector service smoke ${stamp}`
  });
  const firstWrite = dryRun.writes?.[0];
  result.checks.writebackDryRun = {
    ok: Boolean(dryRun.ok),
    dryRun: dryRun.dryRun,
    status: firstWrite?.status,
    detail: firstWrite?.detail,
    blockers: firstWrite?.blockers ?? [],
    diagnostics: dryRun.diagnostics ?? []
  };
  assert(dryRun.ok, `writeBackRecords dry-run failed: ${(firstWrite?.blockers ?? []).join("; ") || dryRun.diagnostics?.[0]?.message || "no detail"}`);
  assert(dryRun.dryRun === true, "writeBackRecords smoke must remain dry-run");
  assert(firstWrite?.status === "completed", `writeBackRecords dry-run did not complete: ${firstWrite?.status}`);

  result.ok = true;
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  result.error = error instanceof Error ? error.message : String(error);
  console.error(JSON.stringify(result, null, 2));
  process.exitCode = 1;
}

async function getJson(path) {
  const response = await fetch(`${serviceUrl}${path}`);
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`GET ${path} failed with HTTP ${response.status}`);
  return body;
}

async function dispatch(body) {
  const response = await fetch(`${serviceUrl}/dispatch`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`POST /dispatch ${body.operation} failed with HTTP ${response.status}`);
  return payload;
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function normalizeUrl(value) {
  return value.trim().replace(/\/+$/, "");
}

function truthy(value) {
  return /^(1|true|yes|on)$/i.test(value ?? "");
}
