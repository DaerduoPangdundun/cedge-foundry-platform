#!/usr/bin/env node

import { readFile, readdir, stat } from "node:fs/promises";
import { existsSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createPlatformApiKeySession, createPlatformAuthenticatedSession, loadPlatformDotEnv, platformSessionRequestJson } from "../../lib/platform_authenticated_api.mjs";
import { StateFileLock } from "../../lib/cad_state_lock.mjs";
import { boundedConcurrentMap, boundedConcurrency } from "../../lib/bounded_worker_pool.mjs";

const API_BASE = (process.env.PLATFORM_API_BASE_URL ?? "http://127.0.0.1:8790").replace(/\/+$/, "");
const PROJECT_ID = process.env.ENGINEERING_COST_PROJECT_ID ?? "project-item-b671ef9a";
const SOURCE_ID = process.env.ENGINEERING_COST_CAD_SOURCE_ID
  ?? "data-connection-project-item-b671ef9a-source-52130ac2-d5d0-4312-9c50-cfd761dc1494";
const CONNECTOR_SUMMARY_SYNC_ID = "sync-cad-takeoff-summary";
const REPORT_DIR = resolve(
  fileURLToPath(new URL("../../..", import.meta.url)),
  ".codex-runtime", "cad-takeoff", "scale-reports"
);

function parseArgs(argv) {
  const parsed = {};
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith("--")) continue;
    const eq = token.indexOf("=");
    if (eq > 2) {
      parsed[token.slice(2, eq)] = token.slice(eq + 1);
      continue;
    }
    const next = argv[index + 1];
    if (next !== undefined && !next.startsWith("--")) {
      parsed[token.slice(2)] = next;
      index += 1;
    } else {
      parsed[token.slice(2)] = "true";
    }
  }
  return parsed;
}

const args = parseArgs(process.argv.slice(2));
const apply = Boolean(args.apply) || /^(1|true|yes)$/i.test(String(args.apply ?? ""));
const resume = !args["no-resume"];
const limit = Number.parseInt(args.limit ?? "", 10);
const includeFilter = String(args.include ?? "");
const concurrency = boundedConcurrency(args.concurrency ?? 2);
const sourceRootValue = args["source-root"] ?? process.env.CAD_CONNECTOR_SOURCE_ROOT;
if (!sourceRootValue) throw new Error("Pass --source-root or set CAD_CONNECTOR_SOURCE_ROOT.");
const sourceRoot = resolve(sourceRootValue);
if (!existsSync(sourceRoot)) throw new Error(`CAD source root does not exist: ${sourceRoot}`);
mkdirSync(REPORT_DIR, { recursive: true });
const statePath = join(REPORT_DIR, "platform-summary-state.json");

let session = null;

await main();

async function main() {
  try { await loadPlatformDotEnv(resolve(fileURLToPath(new URL("../../../.env", import.meta.url)))); } catch { /* optional */ }
  const apiKey = process.env.PLATFORM_API_KEY?.trim();
  session = apiKey
    ? createPlatformApiKeySession(API_BASE, apiKey)
    : await createPlatformAuthenticatedSession(API_BASE);
  const registryScope = new URLSearchParams({ projectId: PROJECT_ID });
  const registry = await requestJson(`/api/v1/data-connection/sources?${registryScope}`);
  const source = (registry.sources ?? []).find((candidate) => candidate.id === SOURCE_ID);
  assert(source, `Configured CAD Source ${SOURCE_ID} was not found in project ${PROJECT_ID}.`);
  assert(source.status === "ready" || source.status === "partial", `Configured CAD Source ${SOURCE_ID} is ${source.status}.`);
  const syncs = (registry.syncs ?? []).filter((candidate) => candidate.sourceId === SOURCE_ID);
  const summarySync = syncs.find((candidate) =>
    candidate.connectorSyncId === CONNECTOR_SUMMARY_SYNC_ID || candidate.id === CONNECTOR_SUMMARY_SYNC_ID)
    ?? (source.syncIds ?? []).map((id) => ({ id, connectorSyncId: id.endsWith(`:${CONNECTOR_SUMMARY_SYNC_ID}`) ? CONNECTOR_SUMMARY_SYNC_ID : undefined }))
      .find((candidate) => candidate.connectorSyncId === CONNECTOR_SUMMARY_SYNC_ID || candidate.id === CONNECTOR_SUMMARY_SYNC_ID);
  assert(summarySync, `Configured CAD Source ${SOURCE_ID} has no ${CONNECTOR_SUMMARY_SYNC_ID} binding.`);

  const files = await listDrawings(sourceRoot);
  const selected = files.filter((file) => matchesInclude(file.relativePath)).slice(0, Number.isFinite(limit) && limit > 0 ? limit : files.length);
  if (selected.length === 0) throw new Error(`No DWG/DXF drawings found under ${sourceRoot}.`);
  console.error(`[cad-summary-all] ${selected.length} drawings selected in project ${PROJECT_ID} (mode=${apply ? "apply" : "dry_run"}, resume=${resume ? "on" : "off"}, concurrency=${concurrency})`);

  const state = resume ? await loadState() : { version: 2, entries: {} };
  const stateLock = new StateFileLock(statePath, (message) => console.error(`[cad-summary-all] ${message}`));
  await stateLock.acquire();
  const startedAt = Date.now();
  const results = await boundedConcurrentMap(selected, concurrency, async (file) => {
    return await ingestDrawing(file, summarySync, state);
  }, async (result, _index, completed) => {
    persistState(state, result);
    console.error(`[${completed}/${selected.length}] ${result.skipped ? "skipped" : result.ok ? "ok" : "FAIL"} ${result.drawing}` +
      `${result.ok || result.skipped ? "" : ` :: ${(result.error ?? "unknown").slice(0, 300)}`}`);
  });

  const succeeded = results.filter((result) => result.ok && !result.skipped);
  const failed = results.filter((result) => !result.ok && !result.skipped);
  const skipped = results.filter((result) => result.skipped);
  const report = {
    ok: failed.length === 0,
    kind: "engineering_cost_cad_summary_platform_batch",
    generatedAt: new Date().toISOString(),
    mode: apply ? "apply" : "dry_run",
    projectId: PROJECT_ID,
    sourceId: SOURCE_ID,
    syncId: summarySync.id,
    connectorSyncId: summarySync.connectorSyncId ?? CONNECTOR_SUMMARY_SYNC_ID,
    sourceRoot,
    config: { limit: Number.isFinite(limit) ? limit : null, includeFilter, resume, concurrency },
    aggregate: {
      selected: results.length,
      completed: succeeded.length,
      skipped: skipped.length,
      failed: failed.length,
      totalRows: succeeded.reduce((total, result) => total + (result.mirror?.rowsMirrored ?? 0), 0),
      wallMs: Date.now() - startedAt
    },
    results: results.sort((left, right) => left.drawing.localeCompare(right.drawing)),
    failures: failed.map((result) => ({ drawing: result.drawing, error: result.error }))
  };
  const reportPath = join(REPORT_DIR, `${new Date().toISOString().replace(/[:.]/g, "-")}-platform-summary-report.json`);
  writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  stateLock.release();
  console.log(JSON.stringify({
    ok: report.ok,
    kind: report.kind,
    mode: report.mode,
    aggregate: report.aggregate,
    reportPath,
    failures: report.failures
  }, null, 2));
  if (!report.ok) process.exitCode = 1;
}

async function ingestDrawing(file, summarySync, state) {
  const base = {
    drawing: file.relativePath,
    bytes: file.bytes,
    modifiedAtMs: file.modifiedAtMs,
    objectRef: null,
    ok: false,
    skipped: false,
    error: null,
    rows: 0,
    mirror: null
  };
  if (resume) {
    const prior = state.entries[file.relativePath];
    if (prior?.ok && prior.bytes === file.bytes && prior.modifiedAtMs === file.modifiedAtMs) {
      return { ...base, ok: true, skipped: true, rows: prior.rows ?? 0 };
    }
  }
  const objectRef = `drawing:${Buffer.from(file.relativePath.replaceAll("\\", "/"), "utf8").toString("base64url")}:table:drawings`;
  const scope = new URLSearchParams({ projectId: PROJECT_ID });
  const request = {
    syncIds: [summarySync.id],
    objectRefs: [objectRef],
    transactionType: "snapshot",
    dryRun: !apply,
    requestedBy: "engineering-cost-cad-summary-batch-runner"
  };
  try {
    const plan = await requestJson(`/api/v1/data-connection/syncs/plan?${scope}`, { method: "POST", body: request });
    const planned = (plan.plans ?? []).find((candidate) => candidate.syncId === summarySync.id
      || candidate.connectorSyncId === CONNECTOR_SUMMARY_SYNC_ID);
    assert(planned, `Plan missing for ${file.relativePath}.`);
    assert(!(planned.blockers ?? []).length, `Summary plan blocked: ${JSON.stringify(planned.blockers ?? [])}.`);
    if (!apply) {
      return { ...base, objectRef, ok: true, rows: planned.rowCount ?? planned.target?.rowCount ?? 0 };
    }
    const executed = await requestJson(`/api/v1/data-connection/syncs/run?${scope}`, { method: "POST", body: request });
    const run = (executed.runs ?? []).find((candidate) => candidate.syncId === summarySync.id);
    assert(run?.status === "completed", `Run did not complete: ${run?.detail ?? "missing run"}.`);
    assert(run.sourceId === SOURCE_ID, `Summary persisted under ${run.sourceId}, expected ${SOURCE_ID}.`);
    assert(run.artifacts?.length === 1 && run.artifacts[0]?.entityRef === "CadTakeoffSummary",
      "Summary did not publish the single platform-ready object contract.");
    assert(run.artifacts[0].truncated === false && run.artifacts[0].rows?.length === run.artifacts[0].rowCount,
      "Summary artifact is incomplete or truncated.");
    const mirrorResponse = await requestJson(`/api/v1/data-connection/source-mirrors?${new URLSearchParams({
      projectId: PROJECT_ID,
      sourceId: SOURCE_ID,
      targetObjectTypeId: "CadTakeoffSummary",
      limit: "200"
    })}`);
    const mirrors = (mirrorResponse.mirrors ?? []).filter((candidate) => candidate.lastSuccessfulRunId === run.runId);
    assert(mirrors.length === 1, `Expected one committed summary mirror; found ${mirrors.length}.`);
    const mirror = mirrors[0];
    assert(mirror.status === "healthy" && mirror.rowsMirrored === run.artifacts[0].rowCount,
      `Mirror not healthy or row-incomplete: ${mirror.status}/${mirror.rowsMirrored}.`);
    return {
      ...base,
      objectRef,
      ok: true,
      rows: run.artifacts[0].rowCount,
      runId: run.runId,
      manifestSha256: run.artifacts[0].metadata?.manifestSha256 ?? null,
      mirror: {
        mirrorId: mirror.mirrorId,
        status: mirror.status,
        rowsMirrored: mirror.rowsMirrored
      }
    };
  } catch (error) {
    return { ...base, objectRef, ok: false, error: String(error?.message ?? error) };
  }
}

async function listDrawings(root) {
  const files = [];
  async function walk(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (entry.name.startsWith(".")) continue;
      const fullPath = join(directory, entry.name);
      if (entry.isDirectory()) {
        await walk(fullPath);
        continue;
      }
      if (!/\.(dxf|dwg)$/iu.test(entry.name)) continue;
      const info = await stat(fullPath);
      files.push({
        relativePath: relative(root, fullPath).replaceAll("\\", "/"),
        bytes: info.size,
        modifiedAtMs: Math.trunc(info.mtimeMs)
      });
    }
  }
  await walk(root);
  return files.sort((left, right) => left.relativePath.localeCompare(right.relativePath));
}

function matchesInclude(relativePath) {
  if (!includeFilter) return true;
  return relativePath.toLowerCase().includes(includeFilter.toLowerCase());
}

async function loadState() {
  if (!existsSync(statePath)) return { version: 2, entries: {} };
  try {
    const parsed = JSON.parse(await readFile(statePath, "utf8"));
    if (parsed?.version === 2 && parsed.entries && typeof parsed.entries === "object") return parsed;
  } catch {
    // fall through to a fresh state
  }
  return { version: 2, entries: {} };
}

function persistState(state, result) {
  if (result.skipped) return;
  if (result.ok) {
    state.entries[result.drawing] = {
      ok: true,
      bytes: result.bytes,
      modifiedAtMs: result.modifiedAtMs,
      rows: result.rows,
      at: new Date().toISOString()
    };
  } else {
    delete state.entries[result.drawing];
  }
  const temporary = `${statePath}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(state, null, 2)}\n`);
  renameSync(temporary, statePath);
}

async function requestJson(path, options = {}, expectedStatuses = [200]) {
  const result = await platformSessionRequestJson(session, path, options);
  if (!expectedStatuses.includes(result.status)) {
    const body = result.body ?? {};
    throw new Error(`${options.method ?? "GET"} ${path} returned HTTP ${result.status}: ${body.error ?? body.message ?? JSON.stringify(body).slice(0, 300)}`);
  }
  return result.body;
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
