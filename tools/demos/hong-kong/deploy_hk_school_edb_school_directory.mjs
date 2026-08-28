#!/usr/bin/env node

import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import process from "node:process";
import {
  createPlatformAuthenticatedSession,
  loadPlatformDotEnv,
  platformSessionRequestJson
} from "../../lib/platform_authenticated_api.mjs";

const apply = process.argv.includes("--apply");
const apiBase = (process.env.PLATFORM_API_BASE_URL ?? "http://127.0.0.1:8790").replace(/\/+$/u, "");
const configPath = resolve(process.cwd(), option("--config") || "docs/data-connections/hk-school-edb-school-location.json");
const config = JSON.parse(await readFile(configPath, "utf8"));
const projectId = required(config.projectId, "config.projectId");
const sourceId = required(config.sourceId, "config.sourceId");
const resourceId = `data-connection-${projectId}-${sourceId}`;
const validation = record(config.validation);

await loadPlatformDotEnv(resolve(process.cwd(), ".env"));
const session = await createPlatformAuthenticatedSession(apiBase);
let registry = await request(`/api/v1/data-connection?projectId=${encodeURIComponent(projectId)}`);
let source = records(registry.sources).find((item) => text(item.id) === resourceId);
const plan = {
  ok: true,
  kind: "hk_school_edb_school_directory_deployment",
  mode: apply ? "apply" : "plan",
  projectId,
  sourceId: resourceId,
  sourceTypeId: config.sourceTypeId,
  existing: Boolean(source),
  sourceContract: config.sourceContract,
  governance: config.governance,
  validation,
  willPublish: false,
  willWriteBack: false
};

if (!apply) {
  console.log(JSON.stringify(plan, null, 2));
  process.exit(0);
}

if (!source) {
  await request(`/api/v1/data-connection/sources?projectId=${encodeURIComponent(projectId)}`, {
    method: "POST",
    body: {
      sourceId,
      sourceTypeId: required(config.sourceTypeId, "config.sourceTypeId"),
      name: required(config.name, "config.name"),
      description: required(config.description, "config.description"),
      locationPath: required(config.locationPath, "config.locationPath"),
      connectionMode: required(config.connectionMode, "config.connectionMode"),
      egressPolicyId: required(config.egressPolicyId, "config.egressPolicyId"),
      credentialMode: required(config.credentialMode, "config.credentialMode"),
      configuration: stringRecord(config.configuration)
    }
  });
} else {
  await request(`/api/v1/data-connection/sources/${encodeURIComponent(resourceId)}/configuration?projectId=${encodeURIComponent(projectId)}`, {
    method: "PATCH",
    body: { configuration: stringRecord(config.configuration) }
  });
}

const operation = await request(`/api/v1/data-connection/operations?projectId=${encodeURIComponent(projectId)}`, {
  method: "POST",
  body: { operationType: "test_source", targetId: resourceId }
});
if (text(operation.operation?.status) !== "completed") {
  throw new Error(`EDB school directory connection test failed: ${JSON.stringify(operation.operation)}`);
}

registry = await request(`/api/v1/data-connection?projectId=${encodeURIComponent(projectId)}`);
source = records(registry.sources).find((item) => text(item.id) === resourceId);
if (!source) throw new Error("EDB school directory source was not projected after deployment.");
const syncId = records(registry.syncs).find((item) => text(item.sourceId) === resourceId)?.id
  ?? records(source.syncIds).map(text).find(Boolean);
if (!syncId) throw new Error("EDB school directory source did not expose a snapshot sync.");

const sync = await request(`/api/v1/data-connection/syncs/run?projectId=${encodeURIComponent(projectId)}`, {
  method: "POST",
  body: { projectId, syncIds: [syncId], dryRun: false, requestedBy: "hk-school-edb-directory-deployer" }
});
const run = records(sync.runs)[0];
if (!run || text(run.status) !== "completed" || Number(run.rows) < 1) {
  throw new Error(`EDB school directory sync did not complete: ${JSON.stringify(sync.summary ?? sync)}`);
}
const minimumRows = Number(validation.minimumRows || 1);
const maximumRows = Number(validation.maximumRows || Number.MAX_SAFE_INTEGER);
if (Number(run.rows) < minimumRows || Number(run.rows) > maximumRows) {
  throw new Error(`EDB directory row count ${Number(run.rows)} is outside the governed range ${minimumRows}-${maximumRows}.`);
}
const mirrorRuns = await request(`/api/v1/data-connection/source-mirror-runs?projectId=${encodeURIComponent(projectId)}&limit=500`);
const mirrorRun = records(mirrorRuns.runs ?? mirrorRuns.items)
  .filter((item) => text(item.sourceId) === resourceId && text(item.status) === "completed")
  .sort((left, right) => timestamp(right.finishedAt ?? right.watermark) - timestamp(left.finishedAt ?? left.watermark))[0];
if (!mirrorRun || Number(mirrorRun.rowsMirrored) !== Number(run.rows)) {
  throw new Error("EDB school directory completed sync was not persisted to the governed mirror.");
}

const requiredColumns = Array.isArray(validation.requiredColumns)
  ? validation.requiredColumns.map(text).filter(Boolean)
  : ["SCHOOL NO.", "ENGLISH CATEGORY", "ENGLISH NAME", "DISTRICT", "SCHOOL LEVEL"];

console.log(JSON.stringify({
  ...plan,
  source: { id: resourceId, name: text(source.name), status: text(source.status), syncId },
  connectionTest: { operationId: text(operation.operation?.operationId), status: text(operation.operation?.status) },
  sync: {
    runId: text(run.runId),
    status: text(run.status),
    rows: Number(run.rows),
    resourceId: text(mirrorRun.resourceId),
    targetDatasetId: text(mirrorRun.targetDatasetId),
    schemaDigest: text(mirrorRun.schemaDigest),
    bytesMirrored: Number(mirrorRun.bytesMirrored)
  },
  schema: {
    requiredColumns,
    primaryKeyPath: "SCHOOL NO.",
    verifiedByCompletedConnectorSnapshot: true
  }
}, null, 2));

async function request(path, options = {}) {
  const response = await platformSessionRequestJson(session, path, {
    ...(options.method ? { method: options.method } : {}),
    ...(options.body !== undefined ? { body: options.body } : {})
  });
  if (!response.ok) throw new Error(`${options.method ?? "GET"} ${path} returned HTTP ${response.status}: ${JSON.stringify(response.body)}`);
  return record(response.body);
}
function required(value, label) { const result = text(value); if (!result) throw new Error(`${label} is required.`); return result; }
function text(value) { return typeof value === "string" ? value.trim() : ""; }
function record(value) { return value && typeof value === "object" && !Array.isArray(value) ? value : {}; }
function records(value) { return Array.isArray(value) ? value.map(record).filter((item) => Object.keys(item).length) : []; }
function stringRecord(value) { return Object.fromEntries(Object.entries(record(value)).map(([key, item]) => [key, String(item)])); }
function timestamp(value) { const parsed = Date.parse(text(value)); return Number.isFinite(parsed) ? parsed : 0; }
function option(name) { const index = process.argv.indexOf(name); return index >= 0 ? text(process.argv[index + 1]) : ""; }
