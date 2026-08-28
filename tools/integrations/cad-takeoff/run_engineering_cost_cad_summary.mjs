#!/usr/bin/env node

import { readFile } from "node:fs/promises";
import {
  createPlatformApiKeySession,
  createPlatformAuthenticatedSession,
  loadPlatformDotEnv,
  platformSessionRequestJson
} from "../../lib/platform_authenticated_api.mjs";

const API_BASE = (process.env.PLATFORM_API_BASE_URL ?? "http://127.0.0.1:8790").replace(/\/+$/, "");
const PROJECT_ID = process.env.ENGINEERING_COST_PROJECT_ID ?? "project-item-b671ef9a";
const SOURCE_ID = process.env.ENGINEERING_COST_CAD_SOURCE_ID
  ?? "data-connection-project-item-b671ef9a-source-52130ac2-d5d0-4312-9c50-cfd761dc1494";
const CONNECTOR_SUMMARY_SYNC_ID = "sync-cad-takeoff-summary";
const DEFAULT_DRAWING = "过程回复解疑/8.3/问题2_灭火器点位_独立vs箱自带_覆盖层.dxf";
const apply = process.argv.includes("--apply");
const drawingIndex = process.argv.indexOf("--drawing");
const drawing = drawingIndex >= 0 ? process.argv[drawingIndex + 1]?.trim() : DEFAULT_DRAWING;
if (!drawing) throw new Error("--drawing requires a path relative to the governed CAD source root.");

let session = null;

try { await loadDotEnv(); } catch { /* optional .env */ }
session = process.env.PLATFORM_API_KEY?.trim()
  ? createPlatformApiKeySession(API_BASE, process.env.PLATFORM_API_KEY.trim())
  : await createPlatformAuthenticatedSession(API_BASE);

const scope = new URLSearchParams({ projectId: PROJECT_ID });
const registry = await requestJson(`/api/v1/data-connection/sources?${scope}`);
const source = (registry.sources ?? []).find((candidate) => candidate.id === SOURCE_ID);
assert(source, `Configured CAD Source ${SOURCE_ID} was not found in project ${PROJECT_ID}.`);
assert(source.status === "ready" || source.status === "partial", `Configured CAD Source ${SOURCE_ID} is ${source.status}.`);
const summarySync = (registry.syncs ?? []).find((candidate) =>
  candidate.sourceId === SOURCE_ID
  && (candidate.connectorSyncId === CONNECTOR_SUMMARY_SYNC_ID || candidate.id === CONNECTOR_SUMMARY_SYNC_ID)
 ) ?? (source.syncIds ?? []).map((id) => ({ id, connectorSyncId: id.endsWith(`:${CONNECTOR_SUMMARY_SYNC_ID}`) ? CONNECTOR_SUMMARY_SYNC_ID : undefined }))
   .find((candidate) => candidate.connectorSyncId === CONNECTOR_SUMMARY_SYNC_ID || candidate.id === CONNECTOR_SUMMARY_SYNC_ID);
assert(summarySync, `Configured CAD Source ${SOURCE_ID} has no ${CONNECTOR_SUMMARY_SYNC_ID} binding; source syncIds=${JSON.stringify(source.syncIds ?? [])}; scoped CAD syncs=${JSON.stringify((registry.syncs ?? []).filter((candidate) => candidate.sourceId === SOURCE_ID).map((candidate) => ({ id: candidate.id, connectorSyncId: candidate.connectorSyncId })))}.`);
const objectRef = drawingObjectRef(drawing);
const request = {
  syncIds: [summarySync.id],
  objectRefs: [objectRef],
  transactionType: "snapshot",
  dryRun: !apply,
  requestedBy: "engineering-cost-cad-summary-runner"
};
const plan = await requestJson(`/api/v1/data-connection/syncs/plan?${scope}`, { method: "POST", body: request });
const planned = (plan.plans ?? []).find((candidate) => candidate.syncId === summarySync.id
  || candidate.connectorSyncId === CONNECTOR_SUMMARY_SYNC_ID);
assert(planned && !(planned.blockers ?? []).length, `CAD takeoff summary plan is blocked: ${JSON.stringify(planned?.blockers ?? [])}`);

const report = {
  ok: true,
  kind: "engineering_cost_cad_summary_platform_run",
  mode: apply ? "apply" : "dry_run",
  projectId: PROJECT_ID,
  sourceId: SOURCE_ID,
  syncId: summarySync.id,
  connectorSyncId: summarySync.connectorSyncId ?? CONNECTOR_SUMMARY_SYNC_ID,
  drawing,
  objectRef,
  plan: {
    target: planned.target,
    blockers: planned.blockers ?? []
  },
  run: null,
  mirror: null,
  governedRows: []
};

if (apply) {
  const executed = await requestJson(`/api/v1/data-connection/syncs/run?${scope}`, { method: "POST", body: request });
  const run = (executed.runs ?? []).find((candidate) => candidate.syncId === summarySync.id);
  assert(run?.status === "completed", `CAD takeoff summary run did not complete: ${run?.detail ?? "missing run"}`);
  assert(run.sourceId === SOURCE_ID, `CAD takeoff summary persisted under ${run.sourceId}, expected ${SOURCE_ID}.`);
  assert(run.artifacts?.length === 1 && run.artifacts[0]?.entityRef === "CadTakeoffSummary",
    "CAD takeoff summary did not publish the single platform-ready object contract.");
  assert(run.artifacts[0].truncated === false && run.artifacts[0].rows?.length === run.artifacts[0].rowCount,
    "CAD takeoff summary artifact is incomplete or truncated.");
  report.run = {
    runId: run.runId,
    status: run.status,
    rows: run.rows,
    artifactId: run.artifacts[0].artifactId,
    objectTypeId: run.artifacts[0].entityRef,
    manifestUri: run.artifacts[0].metadata?.manifestUri,
    manifestSha256: run.artifacts[0].metadata?.manifestSha256
  };

  const mirrorResponse = await requestJson(`/api/v1/data-connection/source-mirrors?${new URLSearchParams({
    projectId: PROJECT_ID,
    sourceId: SOURCE_ID,
    targetObjectTypeId: "CadTakeoffSummary",
    limit: "200"
  })}`);
  const mirrors = (mirrorResponse.mirrors ?? []).filter((candidate) => candidate.lastSuccessfulRunId === run.runId);
  assert(mirrors.length === 1, `Expected one committed summary mirror for ${run.runId}; found ${mirrors.length}.`);
  const mirror = mirrors[0];
  assert(mirror.status === "healthy" && mirror.rowsMirrored === run.artifacts[0].rowCount,
    `Summary mirror is not healthy or row-complete: ${mirror.status}/${mirror.rowsMirrored}.`);
  report.mirror = {
    mirrorId: mirror.mirrorId,
    targetDatasetId: mirror.targetDatasetId,
    targetObjectTypeId: mirror.targetObjectTypeId,
    rowsMirrored: mirror.rowsMirrored,
    lastSuccessfulRunId: mirror.lastSuccessfulRunId,
    status: mirror.status
  };

  const governed = await requestJson(`/api/v1/data-connection/mirrored-dataset/query?${new URLSearchParams({
    projectId: PROJECT_ID,
    sourceId: SOURCE_ID,
    mirrorId: mirror.mirrorId,
    targetDatasetId: mirror.targetDatasetId,
    targetObjectTypeId: "CadTakeoffSummary",
    limit: "200"
  })}`);
  assert(governed.governance?.health?.status === "healthy", "Governed takeoff summary dataset is not healthy.");
  assert(governed.rows?.length === run.artifacts[0].rowCount,
    `Governed takeoff summary row parity failed: ${governed.rows?.length ?? 0}/${run.artifacts[0].rowCount}.`);
  report.governedRows = governed.rows.map((row) => ({
    rowId: row.rowId,
    sourcePrimaryKey: row.sourcePrimaryKey,
    active: row.active,
    payload: row.payload
  }));
}

console.log(JSON.stringify(report, null, 2));

function drawingObjectRef(relativePath) {
  const normalized = relativePath.replaceAll("\\", "/").replace(/^\/+/, "");
  return `drawing:${Buffer.from(normalized, "utf8").toString("base64url")}:table:drawings`;
}

async function loadDotEnv() {
  const content = await readFile(new URL("../../../.env", import.meta.url), "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator <= 0) continue;
    const key = line.slice(0, separator).trim();
    if (process.env[key] !== undefined) continue;
    let value = line.slice(separator + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

async function requestJson(path, options = {}, expectedStatuses = [200]) {
  const result = await platformSessionRequestJson(session, path, options);
  if (!expectedStatuses.includes(result.status)) {
    throw new Error(`${options.method ?? "GET"} ${path} returned HTTP ${result.status}: ${result.body?.error ?? result.body?.message ?? "request failed"}`);
  }
  return result.body;
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
