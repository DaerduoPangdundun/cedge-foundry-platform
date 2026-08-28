#!/usr/bin/env node
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync, renameSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import http from "node:http";
import { spawn } from "node:child_process";
import net from "node:net";
import { StateFileLock } from "../../lib/cad_state_lock.mjs";

const repoRoot = resolve(fileURLToPath(new URL("../../..", import.meta.url)));
const runtimeRoot = join(repoRoot, ".codex-runtime", "cad-takeoff");
const args = parseArgs(process.argv.slice(2));
const attachEndpoint = process.env.CAD_SCALE_SERVICE_URL ?? process.env.CAD_CONNECTOR_SERVICE_URL_ATTACH ?? "";
const sourceRootValue = args["source-root"] ?? process.env.CAD_CONNECTOR_SOURCE_ROOT;
if (!sourceRootValue) throw new Error("Pass --source-root or set CAD_CONNECTOR_SOURCE_ROOT.");
const sourceRoot = resolve(sourceRootValue);
const reportDir = resolve(args["report-dir"] ?? join(runtimeRoot, "scale-reports"));
const pythonPath = resolve(process.env.CAD_CONNECTOR_PYTHON_PATH ?? join(runtimeRoot, "python", "Scripts", "python.exe"));
const dwgreadPath = resolve(process.env.CAD_CONNECTOR_DWGREAD_PATH ?? join(runtimeRoot, "libredwg-0.14.8578-win64", "dwgread.exe"));
const bridgePath = resolve(process.env.CAD_CONNECTOR_BRIDGE_PATH ?? join(repoRoot, "apps", "connectors", "python", "cad_bridge", "bridge.py"));
const nativeGeometryPath = resolve(process.env.CAD_NATIVE_GEOMETRY_KERNEL_PATH ?? join(
  runtimeRoot,
  "native-build",
  "Release",
  "foundry-cad-geometry-kernel.exe"
));
const artifactRoot = resolve(args["artifact-root"] ?? process.env.CAD_CONNECTOR_ARTIFACT_ROOT ?? join(reportDir, "artifacts"));
const concurrency = clampInt(args.concurrency ?? 2, 1, 16);
const discoveryLimit = clampInt(args.limit ?? 5000, 1, 200_000);
const includeFilter = args.include ?? "";
const typesFilter = String(args.types ?? "cad_dxf,cad_dwg").split(",").map((value) => value.trim()).filter(Boolean);
const withRepeat = flag(args, "repeat");
const withSummary = flag(args, "with-summary");
const resume = flag(args, "resume");
const quiet = flag(args, "quiet");
const skipPreflight = flag(args, "skip-preflight");
const dispatchTimeoutMs = clampInt(args["timeout-ms"] ?? 900_000, 30_000, 3_600_000);
const streamIdleTimeoutMs = clampInt(args["stream-idle-timeout-ms"] ?? 1_800_000, 30_000, 7_200_000);
const statePath = join(reportDir, "state.json");
const requiredPaths = [sourceRoot];
if (!attachEndpoint) requiredPaths.push(pythonPath, dwgreadPath, bridgePath, nativeGeometryPath);
for (const path of requiredPaths) {
  if (!existsSync(path)) throw new Error(`CAD scale matrix required path does not exist: ${path}`);
}
mkdirSync(reportDir, { recursive: true });
mkdirSync(artifactRoot, { recursive: true });

const state = loadState();
let preflightVerified = false;
const stateLock = new StateFileLock(statePath, (message) => log(message));
await stateLock.acquire();
const endpoint = attachEndpoint || `http://127.0.0.1:${await freePort()}`;
const ownedChild = attachEndpoint ? null : spawnService();
const startedAt = Date.now();

try {
  const health = await waitForJson(`${endpoint}/health`, 60_000);
  if (health.ok !== true || health.status !== "ready") {
    throw new Error(`CAD connector service is not ready: ${JSON.stringify(health).slice(0, 400)}`);
  }
  const manifest = await requestJson(`${endpoint}/manifest`);
  if (manifest.manifest?.id !== "platform.cad-takeoff-open-source") {
    throw new Error(`Unexpected connector manifest id: ${manifest.manifest?.id}`);
  }
  const connection = await dispatch({ operation: "testConnection" });
  if (connection.ok !== true) throw new Error(`testConnection failed: ${connection.error?.message ?? connection.summary ?? "unknown"}`);
  const discovery = await dispatch({ operation: "discoverSources", limit: discoveryLimit });
  const discovered = (discovery.sources ?? []).filter((source) => typesFilter.includes(source.type));
  const selected = discovered.filter((source) => matchesInclude(source));
  if (selected.length === 0) throw new Error("No drawings matched the scale matrix filters.");
  const shard = parseShard(args.shard);
  const sharded = shard ? selected.filter((_, index) => index % shard.total === shard.index) : selected;
  if (sharded.length === 0) throw new Error(`Shard ${shard.index + 1}/${shard.total} received no drawings.`);

  log(`cad scale matrix: ${sharded.length}/${discovered.length} drawings selected` +
    `${shard ? ` (shard ${shard.index + 1}/${shard.total})` : ""} (concurrency=${concurrency}, repeat=${withRepeat}, resume=${resume ? "on" : "off"})`);
  const results = [];
  let cursor = 0;
  let completed = 0;
  const workerCount = Math.min(concurrency, sharded.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  async function worker() {
    while (cursor < sharded.length) {
      const source = sharded[cursor++];
      const result = await evaluateDrawing(source);
      results.push(result);
      completed += 1;
      persistState(result);
      log(`[${completed}/${sharded.length}] ${result.skipped ? "skipped" : result.ok ? "ok" : "FAIL"} ${result.relativePath}` +
        `${result.skipped ? "" : ` rows=${result.totalRows} tables=${result.tableCount} ms=${result.elapsedMs}`}` +
        `${result.ok || result.skipped ? "" : ` :: ${result.error?.slice(0, 300)}`}`);
    }
  }

  const succeeded = results.filter((result) => result.ok);
  const failed = results.filter((result) => !result.ok && !result.skipped);
  const skipped = results.filter((result) => result.skipped);
  const rowsByTable = {};
  for (const result of succeeded) {
    for (const table of result.tables ?? []) rowsByTable[table.table] = (rowsByTable[table.table] ?? 0) + table.rowCount;
  }
  const output = {
    ok: failed.length === 0,
    kind: "cad_takeoff_scale_matrix",
    generatedAt: new Date().toISOString(),
    endpoint,
    attached: Boolean(attachEndpoint),
    config: {
      sourceRoot,
      artifactRoot,
      reportDir,
      concurrency,
      discoveryLimit,
      includeFilter,
      typesFilter,
      withRepeat,
      withSummary,
      resume,
      skipPreflight,
      ...(shard ? { shard: { index: shard.index, total: shard.total, selected: sharded.length } } : {})
    },
    connector: {
      id: manifest.manifest?.id,
      operations: manifest.manifest?.operations,
      capabilities: Array.isArray(manifest.manifest?.capabilities) ? manifest.manifest.capabilities.length : 0
    },
    aggregate: {
      selected: sharded.length,
      completed: succeeded.length,
      failed: failed.length,
      skipped: skipped.length,
      totalRows: succeeded.reduce((total, result) => total + result.totalRows, 0),
      totalArtifactsVerified: succeeded.reduce((total, result) => total + (result.tables?.length ?? 0), 0),
      rowsByTable: Object.fromEntries(Object.entries(rowsByTable).sort(([left], [right]) => left.localeCompare(right))),
      extractionMs: succeeded.reduce((total, result) => total + result.elapsedMs, 0),
      wallMs: Date.now() - startedAt
    },
    results: results.sort((left, right) => left.relativePath.localeCompare(right.relativePath)),
    logs: ownedChild ? { stdoutPath: ownedChild.stdoutPath, stderrPath: ownedChild.stderrPath } : {}
  };
  const reportPath = join(reportDir, `${new Date().toISOString().replace(/[:.]/g, "-")}-scale-report.json`);
  writeFileSync(reportPath, `${JSON.stringify(output, null, 2)}\n`);
  log(`aggregate: completed=${output.aggregate.completed} failed=${failed.length} skipped=${skipped.length} rows=${output.aggregate.totalRows} verifiedArtifacts=${output.aggregate.totalArtifactsVerified} wallMs=${output.aggregate.wallMs}`);
  log(`report: ${reportPath}`);
  if (failed.length > 0) {
    log("failures:");
    for (const failure of failed) log(`  - ${failure.relativePath}: ${(failure.error ?? "unknown").slice(0, 400)}`);
  }
  console.log(JSON.stringify({
    ok: output.ok,
    kind: output.kind,
    aggregate: output.aggregate,
    reportPath,
    failures: failed.map((failure) => ({ relativePath: failure.relativePath, error: failure.error }))
  }, null, 2));
  if (!output.ok) process.exitCode = 1;
} finally {
  stateLock.release();
  if (ownedChild) {
    ownedChild.child.kill();
    await onceClosed(ownedChild.child, 5_000);
  }
}

async function evaluateDrawing(source) {
  const relativePath = String(source.metadata?.relativePath ?? source.path ?? source.name);
  const bytes = Number(source.metadata?.bytes ?? 0);
  const key = `${source.type}:${relativePath}`;
  const base = {
    relativePath,
    type: source.type,
    bytes,
    objectRef: source.objectRef,
    ok: false,
    skipped: false,
    error: null,
    schemaFields: 0,
    previewRows: 0,
    runStatus: null,
    sourceCursor: null,
    manifestSha256: null,
    tableCount: 0,
    totalRows: 0,
    tables: [],
    elapsedMs: 0,
    deterministic: null,
    summaryStatus: null
  };
  if (resume) {
    const prior = state.entries[key];
    if (prior?.ok && prior.bytes === bytes) {
      return { ...base, ok: true, skipped: true, manifestSha256: prior.manifestSha256 ?? null };
    }
  }
  const jobStartedAt = Date.now();
  try {
    let schema = null;
    let preview = null;
    if (!skipPreflight || !preflightVerified) {
      const textRef = source.objectRef.replace(/:table:[a-z_]+$/, ":table:texts");
      schema = await dispatch({ operation: "inspectSchema", objectRef: textRef });
      if (schema.ok !== true) throw new Error(`inspectSchema failed: ${describeDispatchError(schema)}`);
      preview = await dispatch({ operation: "previewRecords", objectRef: textRef, limit: 5 });
      if (preview.ok !== true) throw new Error(`previewRecords failed: ${describeDispatchError(preview)}`);
      preflightVerified = true;
    }
    const run = await runExtraction(source.objectRef);
    if (run.status !== "completed") throw new Error(`runSync status ${run.status}: ${(run.blockers ?? []).join("; ") || run.detail || "unknown"}`);
    const manifestInfo = readExtractionManifest(run);
    const artifactChecks = await verifyArtifacts(run, manifestInfo);
    if (run.streamedRowCount > 0 && run.streamedRowCount !== manifestTotal(manifestInfo)) {
      throw new Error(`streamed row total ${run.streamedRowCount} != manifest row total ${manifestTotal(manifestInfo)}`);
    }
    let repeatInfo = null;
    if (withRepeat) {
      const repeat = await runExtraction(source.objectRef);
      if (repeat.status !== "completed") throw new Error(`repeat runSync status ${repeat.status}`);
      repeatInfo = {
        sourceCursorMatches: repeat.sourceCursor === run.sourceCursor,
        manifestSha256Matches: repeat.artifacts?.[0]?.metadata?.manifestSha256 === run.artifacts?.[0]?.metadata?.manifestSha256
      };
      if (!repeatInfo.sourceCursorMatches || !repeatInfo.manifestSha256Matches) {
        throw new Error(`non-deterministic re-extraction: ${JSON.stringify(repeatInfo)}`);
      }
    }
    let summaryStatus = null;
    if (withSummary) {
      const summaryRun = await runSummary(source.objectRef);
      summaryStatus = summaryRun.status;
      if (summaryRun.status !== "completed") throw new Error(`summary runSync status ${summaryRun.status}: ${(summaryRun.blockers ?? []).join("; ")}`);
    }
    return {
      ...base,
      ok: true,
      schemaFields: schema?.schema?.length ?? 0,
      previewRows: preview?.rows?.length ?? 0,
      previewRowCount: preview?.rowCount ?? 0,
      runStatus: run.status,
      sourceCursor: run.sourceCursor ?? null,
      manifestSha256: manifestInfo.sha256,
      tableCount: manifestInfo.tables.length,
      totalRows: manifestTotal(manifestInfo),
      tables: manifestInfo.tables,
      artifactChecks,
      elapsedMs: Date.now() - jobStartedAt,
      deterministic: repeatInfo ? true : null,
      summaryStatus
    };
  } catch (error) {
    return { ...base, ok: false, elapsedMs: Date.now() - jobStartedAt, error: String(error?.message ?? error) };
  }
}

async function runExtraction(objectRef) {
  const stream = await dispatchSyncStream({
    operation: "runSync",
    syncIds: ["sync-cad-takeoff-extraction"],
    objectRefs: [objectRef],
    dryRun: false,
    transactionType: "snapshot"
  });
  const run = stream.response?.runs?.[0];
  if (!run) throw new Error("runSync returned no runs");
  if (stream.error) throw new Error(`sync stream error: ${stream.error}`);
  if (!stream.complete) throw new Error("sync stream ended without a completion marker");
  return { ...run, streamedRowCount: stream.rowsByArtifact.get(run.artifacts?.[0]?.artifactId ?? "") ?? 0 };
}

async function runSummary(objectRef) {
  const stream = await dispatchSyncStream({
    operation: "runSync",
    syncIds: ["sync-cad-takeoff-summary"],
    objectRefs: [objectRef],
    dryRun: false,
    transactionType: "snapshot"
  });
  return stream.response?.runs?.[0] ?? { status: "missing" };
}

async function dispatchSyncStream(body) {
  const payload = JSON.stringify(connectorRequest(body));
  const url = new URL(`${endpoint}/dispatch`);
  return await new Promise((resolveStream, rejectStream) => {
    const request = http.request({
      hostname: url.hostname,
      port: url.port,
      path: url.pathname,
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/x-foundry-connector-sync-ndjson",
        ...serviceAuthHeaders(),
        "content-length": Buffer.byteLength(payload)
      }
    }, (response) => {
      const fail = (message) => {
        response.destroy();
        rejectStream(new Error(message));
      };
      if (response.statusCode !== 200) {
        let errorBody = "";
        response.setEncoding("utf8");
        response.on("data", (chunk) => {
          errorBody += chunk;
          if (errorBody.length >= 500) response.destroy();
        });
        const failStatus = () => rejectStream(new Error(`dispatch returned HTTP ${response.statusCode}: ${errorBody.slice(0, 500)}`));
        response.once("end", failStatus);
        response.once("error", failStatus);
        return;
      }
      const contentType = String(response.headers["content-type"] ?? "");
      if (!contentType.includes("application/x-foundry-connector-sync-ndjson")) {
        fail(`dispatch returned unexpected content-type: ${contentType}`);
        return;
      }
      resolveStream(consumeSyncStream(response));
    });
    request.setTimeout(streamIdleTimeoutMs, () => request.destroy(describeNetworkError(new Error(`sync stream idle beyond ${streamIdleTimeoutMs} ms`))));
    request.once("error", (error) => rejectStream(describeNetworkError(error)));
    request.end(payload);
  });
}

async function consumeSyncStream(response) {
  const result = { response: null, rowsByArtifact: new Map(), complete: false, error: null };
  let buffer = "";
  let activeArtifact = null;
  let settled = false;
  await new Promise((resolveConsumption, rejectConsumption) => {
    const settle = (callback) => {
      if (settled) return;
      settled = true;
      callback();
    };
    response.setEncoding("utf8");
    const handleLine = (line) => {
      if (!line) return;
      let event;
      try {
        event = JSON.parse(line);
      } catch (error) {
        throw new Error(`sync stream produced invalid JSON: ${String(error)}`);
      }
      if (event.kind === "data_connection_connector_sync_stream_header") {
        result.response = event.response;
      } else if (event.kind === "data_connection_connector_sync_stream_artifact_start") {
        activeArtifact = event.artifactId;
      } else if (event.kind === "data_connection_connector_sync_stream_row") {
        if (activeArtifact) result.rowsByArtifact.set(activeArtifact, (result.rowsByArtifact.get(activeArtifact) ?? 0) + 1);
      } else if (event.kind === "data_connection_connector_sync_stream_artifact_end") {
        activeArtifact = null;
      } else if (event.kind === "data_connection_connector_sync_stream_complete") {
        result.complete = true;
      } else if (event.kind === "data_connection_connector_sync_stream_error") {
        result.error = event.message ?? "unknown sync stream failure";
      }
    };
    response.on("data", (chunk) => {
      buffer += chunk;
      let newline;
      while ((newline = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        try {
          handleLine(line);
        } catch (error) {
          response.destroy();
          settle(() => rejectConsumption(error));
          return;
        }
      }
    });
    response.once("error", (error) => settle(() => rejectConsumption(describeNetworkError(error))));
    response.once("end", () => settle(() => resolveConsumption()));
    response.once("close", () => settle(() => resolveConsumption()));
  });
  if (result.response === null && !result.error) throw new Error("sync stream ended before a header was delivered");
  return result;
}

function describeDispatchError(response) {
  const parts = [];
  if (response?.error?.code) parts.push(String(response.error.code));
  if (response?.error?.message) parts.push(String(response.error.message));
  if (Array.isArray(response?.diagnostics) && response.diagnostics.length) {
    parts.push(response.diagnostics.map((item) => String(item?.message ?? item)).join("; ").slice(0, 300));
  }
  return parts.length ? parts.join(" | ") : JSON.stringify(response).slice(0, 300);
}

function describeNetworkError(error) {
  const cause = error?.cause ?? null;
  const detail = cause instanceof Error ? cause.message : typeof cause === "object" && cause ? JSON.stringify(cause).slice(0, 300) : null;
  const label = error?.code ?? error?.name ?? "network_error";
  return new Error(detail ? `${label}: ${detail}` : String(error?.message ?? error));
}

function readExtractionManifest(run) {
  const artifact = run.artifacts?.[0];
  const manifestPath = artifact?.metadata?.manifestPath;
  if (!manifestPath || !existsSync(manifestPath)) throw new Error(`extraction manifest missing on disk: ${manifestPath ?? "none"}`);
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  const declaredCount = Number(artifact?.metadata?.externalArtifactCount ?? 0);
  const diskArtifacts = Array.isArray(manifest.artifacts) ? manifest.artifacts : [];
  if (declaredCount > 0 && diskArtifacts.length !== declaredCount) {
    throw new Error(`artifact count mismatch: declared=${declaredCount} manifest=${diskArtifacts.length}`);
  }
  return {
    path: manifestPath,
    uri: artifact?.metadata?.manifestUri ?? null,
    sha256: artifact?.metadata?.manifestSha256 ?? null,
    sourceSha256: manifest.source?.sha256 ?? run.sourceCursor ?? null,
    backend: manifest.parser?.backend ?? null,
    diagnostics: manifest.diagnostics ?? [],
    tables: diskArtifacts
      .filter((entry) => entry.kind === "snapshot_table")
      .map((entry) => ({
        table: entry.table,
        rowCount: Number(entry.rowCount ?? 0),
        byteSize: Number(entry.byteSize ?? 0),
        sha256: entry.sha256,
        uri: entry.uri
      }))
      .sort((left, right) => left.table.localeCompare(right.table))
  };
}

function manifestTotal(manifestInfo) {
  return manifestInfo.tables.reduce((total, table) => total + table.rowCount, 0);
}

async function verifyArtifacts(run, manifestInfo) {
  const declaredTotal = Number(run.rows ?? 0);
  const manifestTotalRows = manifestTotal(manifestInfo);
  if (declaredTotal > 0 && manifestTotalRows !== declaredTotal) {
    throw new Error(`run row total ${declaredTotal} != manifest row total ${manifestTotalRows}`);
  }
  const checks = [];
  for (const entry of manifestInfo.tables) {
    if (!entry.uri || !entry.uri.startsWith("file:")) throw new Error(`table artifact has no file uri: ${entry.table}`);
    const path = fileURLToPath(entry.uri);
    if (!existsSync(path)) throw new Error(`table artifact missing on disk: ${path}`);
    const actualBytes = statSync(path).size;
    const actualSha256 = await sha256File(path);
    if (actualBytes !== entry.byteSize) throw new Error(`artifact byte mismatch (${entry.table}): ${actualBytes} != ${entry.byteSize}`);
    if (actualSha256 !== entry.sha256) throw new Error(`artifact sha mismatch (${entry.table})`);
    checks.push({ table: entry.table, rowCount: entry.rowCount, bytes: actualBytes, sha256: actualSha256, ok: true });
  }
  return checks;
}

function persistState(result) {
  if (result.skipped) return;
  const key = `${result.type}:${result.relativePath}`;
  if (result.ok) {
    state.entries[key] = {
      ok: true,
      bytes: result.bytes,
      manifestSha256: result.manifestSha256,
      totalRows: result.totalRows,
      at: new Date().toISOString()
    };
  } else {
    delete state.entries[key];
  }
  const temporary = `${statePath}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(state, null, 2)}\n`);
  renameSync(temporary, statePath);
}

function loadState() {
  if (existsSync(statePath)) {
    try {
      const parsed = JSON.parse(readFileSync(statePath, "utf8"));
      if (parsed && typeof parsed === "object" && parsed.entries && typeof parsed.entries === "object") return parsed;
      console.error(`cad scale matrix: state file at ${statePath} has an unexpected shape; starting from a fresh resume state.`);
    } catch (error) {
      const quarantine = `${statePath}.corrupt-${Date.now()}`;
      try { renameSync(statePath, quarantine); } catch { /* best effort */ }
      console.error(`cad scale matrix: state file at ${statePath} is not valid JSON (${error instanceof Error ? error.message : error}); quarantined to ${quarantine}. Resume will restart from scratch.`);
    }
  }
  return { version: 1, entries: {} };
}

function matchesInclude(source) {
  if (!includeFilter) return true;
  const haystack = String(source.metadata?.relativePath ?? source.path ?? source.name);
  if (includeFilter.startsWith("re:")) {
    return new RegExp(includeFilter.slice(3), "i").test(haystack);
  }
  return haystack.toLowerCase().includes(includeFilter.toLowerCase());
}

function spawnService() {
  const smokeRoot = join(reportDir, "service-logs");
  mkdirSync(smokeRoot, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const stdoutPath = join(smokeRoot, `connector-${stamp}.out.log`);
  const stderrPath = join(smokeRoot, `connector-${stamp}.err.log`);
  const child = spawn(process.execPath, [
    join(repoRoot, "node_modules", "tsx", "dist", "cli.mjs"),
    join(repoRoot, "apps", "connectors", "src", "vendors", "cad_takeoff", "server.ts")
  ], {
    cwd: repoRoot,
    env: {
      ...process.env,
      CAD_CONNECTOR_SERVICE_HOST: "127.0.0.1",
      CAD_CONNECTOR_SERVICE_PORT: String(new URL(endpoint).port),
      CAD_CONNECTOR_SOURCE_ROOT: sourceRoot,
      CAD_CONNECTOR_ARTIFACT_ROOT: artifactRoot,
      CAD_CONNECTOR_PYTHON_PATH: pythonPath,
      CAD_CONNECTOR_DWGREAD_PATH: dwgreadPath,
      CAD_CONNECTOR_BRIDGE_PATH: bridgePath,
      CAD_NATIVE_GEOMETRY_KERNEL_PATH: nativeGeometryPath,
      CAD_NATIVE_GEOMETRY_REQUIRED: process.env.CAD_NATIVE_GEOMETRY_REQUIRED ?? "1",
      CAD_CONNECTOR_TIMEOUT_MS: process.env.CAD_CONNECTOR_TIMEOUT_MS ?? String(Math.min(dispatchTimeoutMs, 900_000)),
      CAD_CONNECTOR_PREVIEW_LIMIT: process.env.CAD_CONNECTOR_PREVIEW_LIMIT ?? "20",
      CAD_CONNECTOR_MAX_FILES: process.env.CAD_CONNECTOR_MAX_FILES ?? "100000",
      PYTHONUTF8: "1"
    },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true
  });
  child.stdout.pipe(createWriteStream(stdoutPath));
  child.stderr.pipe(createWriteStream(stderrPath));
  return { child, stdoutPath, stderrPath };
}

function connectorRequest(body) {
  return {
    connectorId: "platform.cad-takeoff-open-source",
    sourceTypeId: "cad-drawing-open-source",
    ...body
  };
}

function serviceAuthHeaders() {
  const token = process.env.CAD_CONNECTOR_SERVICE_TOKEN ?? process.env.PLATFORM_CAD_CONNECTOR_SERVICE_TOKEN;
  return token?.trim() ? { authorization: `Bearer ${token.trim()}` } : {};
}

async function dispatch(body) {
  return await requestJson(`${endpoint}/dispatch`, {
    method: "POST",
    headers: { "content-type": "application/json", ...serviceAuthHeaders() },
    body: JSON.stringify(connectorRequest(body))
  }, dispatchTimeoutMs);
}

async function requestJson(url, options = {}, timeoutMs = 60_000) {
  const response = await fetch(url, {
    ...options,
    headers: { ...(options.headers ?? {}), ...serviceAuthHeaders() },
    signal: AbortSignal.timeout(timeoutMs)
  });
  const text = await response.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    throw new Error(`${url} returned non-JSON (${response.status}): ${text.slice(0, 500)}`);
  }
  if (!response.ok) throw new Error(`${url} returned HTTP ${response.status}: ${JSON.stringify(body).slice(0, 1000)}`);
  return body;
}

async function waitForJson(url, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      return await requestJson(url, {}, Math.min(5_000, timeoutMs));
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 250));
  }
  throw lastError ?? new Error(`Timed out waiting for ${url}`);
}

function sha256File(path) {
  const hash = createHash("sha256");
  const stats = statSync(path);
  if (!stats.size) return hash.digest("hex");
  const stream = createReadStream(path);
  return new Promise((resolveHash, reject) => {
    stream.on("data", (chunk) => hash.update(chunk));
    stream.once("error", reject);
    stream.once("end", () => resolveHash(hash.digest("hex")));
  });
}

function freePort() {
  return new Promise((resolvePort, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close();
        reject(new Error("Could not allocate scale matrix port."));
        return;
      }
      const port = address.port;
      server.close((error) => (error ? reject(error) : resolvePort(port)));
    });
  });
}

function onceClosed(child, timeoutMs) {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  return new Promise((resolveClose) => {
    const timer = setTimeout(resolveClose, timeoutMs);
    child.once("close", () => {
      clearTimeout(timer);
      resolveClose();
    });
  });
}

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

function flag(name, key) {
  const value = name[key];
  return value === true || /^(1|true|yes)$/i.test(String(value ?? ""));
}

function parseShard(value) {
  if (!value) return null;
  const match = /^(\d+)\/(\d+)$/.exec(String(value).trim());
  if (!match) throw new Error(`--shard expects the form index/total, received: ${value}`);
  const index = Number.parseInt(match[1], 10);
  const total = Number.parseInt(match[2], 10);
  if (!Number.isFinite(index) || !Number.isFinite(total) || total < 1 || index < 0 || index >= total) {
    throw new Error(`--shard out of range: ${value}`);
  }
  return { index, total };
}

function clampInt(value, minimum, maximum) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return minimum;
  return Math.min(Math.max(parsed, minimum), maximum);
}

function log(message) {
  if (quiet) return;
  console.error(`[cad-scale] ${message}`);
}
