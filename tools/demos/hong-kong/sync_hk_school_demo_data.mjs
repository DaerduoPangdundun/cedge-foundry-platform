import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import process from "node:process";
import {
  createPlatformAuthenticatedSession,
  loadPlatformDotEnv,
  platformSessionRequestJson
} from "../../lib/platform_authenticated_api.mjs";

const apiBase = (process.env.PLATFORM_API_BASE_URL ?? "http://127.0.0.1:8790").replace(/\/+$/u, "");
const assetRoot = resolve(process.cwd(), "apps/foundry-web/public/assets/demo-datasets/hk-school-operations");
const manifest = JSON.parse(await readFile(resolve(assetRoot, "MANIFEST.json"), "utf8"));
const projectId = requiredText(manifest.projectId, "manifest.projectId");
const expectedSourceCount = array(manifest.files).length;
if (!expectedSourceCount) throw new Error("The Hong Kong school manifest must declare at least one governed source file.");

await loadPlatformDotEnv(resolve(process.cwd(), ".env"));
const session = await createPlatformAuthenticatedSession(apiBase);

for (const entry of manifest.files ?? []) {
  const fileName = requiredText(entry.fileName, "manifest.files[].fileName");
  const content = await readFile(resolve(assetRoot, fileName));
  const digest = createHash("sha256").update(content).digest("hex");
  if (digest !== requiredText(entry.sha256, `${fileName}.sha256`)) {
    throw new Error(`${fileName} does not match its governed manifest digest.`);
  }
  const records = JSON.parse(content.toString("utf8"));
  if (!Array.isArray(records) || records.length !== Number(entry.records)) {
    throw new Error(`${fileName} record count differs from its governed manifest.`);
  }
}

let registry = await request(`/api/v1/data-connection?projectId=${encodeURIComponent(projectId)}`);
const existingSources = new Map(array(registry.sources).map((source) => [text(source.id), source]));
for (const entry of manifest.files ?? []) {
  const configuredSourceId = requiredText(entry.sourceId, `${entry.fileName}.sourceId`);
  const resourceId = `data-connection-${projectId}-${configuredSourceId}`;
  const fileName = requiredText(entry.fileName, "manifest.files[].fileName");
  const primaryKey = requiredText(entry.primaryKey, `${fileName}.primaryKey`);
  const configuration = {
    endpoint: process.env.HK_SCHOOL_DEMO_ASSET_ORIGIN || "http://127.0.0.1:5174",
    apiRoot: `/assets/demo-datasets/hk-school-operations/${fileName}`,
    responseFormat: "json",
    paginationMode: "single",
    maxRecords: String(entry.records),
    primaryKeyPaths: primaryKey,
    missingIdentityPolicy: "error",
    timeoutMs: "10000"
  };
  if (existingSources.has(resourceId)) {
    await request(`/api/v1/data-connection/sources/${encodeURIComponent(resourceId)}/configuration?projectId=${encodeURIComponent(projectId)}`, {
      method: "PATCH",
      body: { configuration }
    });
    continue;
  }
  await request(`/api/v1/data-connection/sources?projectId=${encodeURIComponent(projectId)}`, {
    method: "POST",
    body: {
      sourceId: configuredSourceId,
      sourceTypeId: "rest-api",
      name: `${requiredText(entry.recordType, `${fileName}.recordType`)} synthetic demo fixture`,
      description: `Governed synthetic fixture for ${entry.recordType}; contains no real student or parent records.`,
      locationPath: `/Demo/Hong Kong School/${fileName}`,
      connectionMode: "direct",
      egressPolicyId: "policy-hk-school-local-synthetic-fixtures",
      credentialMode: "none",
      configuration
    }
  });
}
registry = await request(`/api/v1/data-connection?projectId=${encodeURIComponent(projectId)}`);
const demoSources = array(registry.sources).filter((source) => text(source.id).includes("source-hk-school-ops-"));
if (demoSources.length !== expectedSourceCount) {
  throw new Error(`Expected ${expectedSourceCount} Hong Kong school demo sources from the manifest, received ${demoSources.length}.`);
}
const syncIds = demoSources.flatMap((source) => array(source.syncIds).map(text).filter(Boolean));
if (syncIds.length !== expectedSourceCount || new Set(syncIds).size !== expectedSourceCount) {
  throw new Error(`Hong Kong demo sources must expose ${expectedSourceCount} unique sync ids.`);
}

const result = await request(`/api/v1/data-connection/syncs/run?projectId=${encodeURIComponent(projectId)}`, {
  method: "POST",
  body: { projectId, syncIds, dryRun: false, requestedBy: "hk-school-demo-data-sync" }
});
const runs = array(result.runs);
if (runs.length !== expectedSourceCount || runs.some((run) => text(run.status) !== "completed" || array(run.blockers).length)) {
  throw new Error(`Hong Kong demo data sync did not complete cleanly: ${JSON.stringify(result.summary)}`);
}
if (runs.some((run) => run.dryRun !== false)) throw new Error("Hong Kong demo data sync must materialize non-dry-run snapshots.");

console.log(JSON.stringify({
  ok: true,
  kind: "hk_school_demo_data_sync",
  projectId,
  manifestVersion: manifest.version,
  summary: result.summary,
  runs: runs.map((run) => ({
    syncId: text(run.syncId),
    runId: text(run.runId),
    rows: Number(run.rows),
    status: text(run.status),
    blockerCount: Array.isArray(run.blockers) ? run.blockers.length : 0
  }))
}, null, 2));

async function request(path, init = {}) {
  const response = await platformSessionRequestJson(session, path, init);
  if (!response.ok) throw new Error(`${init.method ?? "GET"} ${path} failed (${response.status}): ${JSON.stringify(response.body)}`);
  return response.body;
}

function array(value) {
  return Array.isArray(value) ? value : [];
}

function text(value) {
  return typeof value === "string" ? value.trim() : "";
}

function requiredText(value, label) {
  const selected = text(value);
  if (!selected) throw new Error(`${label} is required.`);
  return selected;
}
