#!/usr/bin/env node
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import net from "node:net";

const repoRoot = resolve(fileURLToPath(new URL("../../..", import.meta.url)));
const SYNC_STREAM_MEDIA_TYPE = "application/x-foundry-connector-sync-ndjson";
const runtimeRoot = join(repoRoot, ".codex-runtime", "cad-takeoff");
const sourceRootValue = process.env.CAD_CONNECTOR_SOURCE_ROOT;
if (!sourceRootValue) throw new Error("Set CAD_CONNECTOR_SOURCE_ROOT to an authorized CAD test corpus.");
const sourceRoot = resolve(sourceRootValue);
const artifactRoot = resolve(process.env.CAD_CONNECTOR_ARTIFACT_ROOT ?? join(runtimeRoot, "smoke-artifacts"));
const pythonPath = resolve(process.env.CAD_CONNECTOR_PYTHON_PATH ?? join(runtimeRoot, "python", "Scripts", "python.exe"));
const dwgreadPath = resolve(process.env.CAD_CONNECTOR_DWGREAD_PATH ?? join(runtimeRoot, "libredwg-0.14.8578-win64", "dwgread.exe"));
const bridgePath = resolve(process.env.CAD_CONNECTOR_BRIDGE_PATH ?? join(repoRoot, "apps", "connectors", "python", "cad_bridge", "bridge.py"));
const nativeGeometryPath = resolve(process.env.CAD_NATIVE_GEOMETRY_KERNEL_PATH ?? join(
  runtimeRoot,
  "native-build",
  "Release",
  "foundry-cad-geometry-kernel.exe"
));
const smokeRoot = mkdtempSync(join(tmpdir(), "foundry-cad-connector-smoke-"));
const stdoutPath = join(smokeRoot, "connector.out.log");
const stderrPath = join(smokeRoot, "connector.err.log");
const requiredPaths = [sourceRoot, pythonPath, dwgreadPath, bridgePath, nativeGeometryPath];
for (const path of requiredPaths) {
  if (!existsSync(path)) throw new Error(`CAD smoke required path does not exist: ${path}`);
}

const port = await freePort();
const endpoint = `http://127.0.0.1:${port}`;
const child = spawn(process.execPath, [
  join(repoRoot, "node_modules", "tsx", "dist", "cli.mjs"),
  join(repoRoot, "apps", "connectors", "src", "vendors", "cad_takeoff", "server.ts")
], {
  cwd: repoRoot,
  env: {
    ...process.env,
    CAD_CONNECTOR_SERVICE_HOST: "127.0.0.1",
    CAD_CONNECTOR_SERVICE_PORT: String(port),
    CAD_CONNECTOR_SOURCE_ROOT: sourceRoot,
    CAD_CONNECTOR_ARTIFACT_ROOT: artifactRoot,
    CAD_CONNECTOR_PYTHON_PATH: pythonPath,
    CAD_CONNECTOR_DWGREAD_PATH: dwgreadPath,
    CAD_CONNECTOR_BRIDGE_PATH: bridgePath,
    CAD_NATIVE_GEOMETRY_KERNEL_PATH: nativeGeometryPath,
    CAD_NATIVE_GEOMETRY_REQUIRED: process.env.CAD_NATIVE_GEOMETRY_REQUIRED ?? "1",
    CAD_CONNECTOR_TIMEOUT_MS: process.env.CAD_CONNECTOR_TIMEOUT_MS ?? "300000"
  },
  stdio: ["ignore", "pipe", "pipe"],
  windowsHide: true
});
child.stdout.pipe(createWriteStream(stdoutPath));
child.stderr.pipe(createWriteStream(stderrPath));

let output;
try {
  const health = await waitForJson(`${endpoint}/health`, 60_000);
  const manifest = await requestJson(`${endpoint}/manifest`);
  const connection = await dispatch(endpoint, { operation: "testConnection" });
  const discovery = await dispatch(endpoint, { operation: "discoverSources", limit: 500 });
  const allMode = /^(1|true|yes)$/i.test(process.env.CAD_CONNECTOR_SMOKE_ALL ?? "");
  const repeatExtraction = !allMode || /^(1|true|yes)$/i.test(process.env.CAD_CONNECTOR_SMOKE_REPEAT ?? "");
  const selected = allMode ? [...(discovery.sources ?? [])] : selectSmallestByExtension(discovery.sources ?? []);
  const concurrencySampleRef = (selected.find((source) => source.type === "cad_dxf") ?? selected[0])?.objectRef;
  const faultChecks = await runFaultChecks(endpoint, concurrencySampleRef);
  const drawingChecks = [];
  for (const source of selected) {
    const textRef = source.objectRef.replace(/:table:[a-z_]+$/, ":table:texts");
    const schema = await dispatch(endpoint, { operation: "inspectSchema", objectRef: textRef });
    const preview = await dispatch(endpoint, { operation: "previewRecords", objectRef: textRef, limit: 5 });
    const firstRun = await dispatch(endpoint, {
      operation: "runSync",
      syncIds: ["sync-cad-takeoff-extraction"],
      objectRefs: [source.objectRef],
      dryRun: false,
      transactionType: "snapshot"
    });
    const secondRun = repeatExtraction ? await dispatch(endpoint, {
        operation: "runSync",
        syncIds: ["sync-cad-takeoff-extraction"],
        objectRefs: [source.objectRef],
        dryRun: false,
        transactionType: "snapshot"
      }) : null;
    const run = firstRun.runs?.[0];
    const repeat = secondRun?.runs?.[0];
    const artifact = run?.artifacts?.[0];
    const manifestPath = artifact?.metadata?.manifestPath;
    const expectedArtifactCount = Number(artifact?.metadata?.externalArtifactCount ?? 0);
    let manifestArtifacts = [];
    if (manifestPath && existsSync(manifestPath)) {
      try {
        const manifestJson = JSON.parse(readFileSync(manifestPath, "utf8"));
        if (Array.isArray(manifestJson?.artifacts)) manifestArtifacts = manifestJson.artifacts;
      } catch { manifestArtifacts = []; }
    }
    const artifactChecks = await Promise.all(manifestArtifacts.map(async (entry) => {
      const path = fileUriToPath(entry.uri) ?? (typeof entry.path === "string" ? entry.path : null);
      return {
        table: entry.table ?? "",
        exists: Boolean(path && existsSync(path)),
        bytes: path && existsSync(path) ? statSync(path).size : 0,
        expectedBytes: Number(entry.byteSize ?? 0),
        sha256: path && existsSync(path) ? await sha256File(path) : null,
        expectedSha256: entry.sha256 ?? null
      };
    }));
    const repeatArtifact = repeat?.artifacts?.[0];
    drawingChecks.push({
      source: { name: source.name, type: source.type, bytes: Number(source.metadata?.bytes ?? 0), objectRef: source.objectRef },
      schemaOk: schema.ok === true && (schema.schema?.length ?? 0) > 0,
      previewOk: preview.ok === true,
      previewRows: preview.rows?.length ?? 0,
      previewRowCount: preview.rowCount ?? 0,
      runStatus: run?.status,
      runDetail: run?.detail,
      runBlockers: run?.blockers ?? [],
      rows: run?.rows ?? 0,
      manifestExists: Boolean(manifestPath && existsSync(manifestPath)),
      manifestSha256: artifact?.metadata?.manifestSha256,
      repeatManifestSha256: repeatArtifact?.metadata?.manifestSha256,
      deterministic: repeatExtraction
        ? run?.sourceCursor === repeat?.sourceCursor && artifact?.metadata?.manifestSha256 === repeatArtifact?.metadata?.manifestSha256
        : null,
      artifactChecks,
      artifactsValid: expectedArtifactCount > 0
        && artifactChecks.length === expectedArtifactCount
        && artifactChecks.every((check) => check.exists && check.bytes === check.expectedBytes && check.sha256 === check.expectedSha256),
      diagnostics: [...(schema.diagnostics ?? []), ...(preview.diagnostics ?? [])]
    });
  }
  const ok = health.ok === true &&
    health.status === "ready" &&
    manifest.manifest?.id === "platform.cad-takeoff-open-source" &&
    connection.ok === true &&
    connection.status === "ready" &&
    faultChecks.every((check) => check.ok) &&
    selected.length === (allMode ? (discovery.sources?.length ?? 0) : 2) &&
    drawingChecks.every((check) => check.schemaOk && check.previewOk && check.runStatus === "completed" && check.manifestExists && check.deterministic !== false && check.artifactsValid);
  output = {
    ok,
    kind: "cad_takeoff_connector_service_smoke",
    generatedAt: new Date().toISOString(),
    endpoint,
    mode: allMode ? "full-corpus" : "smoke",
    repeatExtraction,
    sourceRoot,
    artifactRoot,
    health,
    connectorManifest: {
      id: manifest.manifest?.id,
      operations: manifest.manifest?.operations,
      capabilities: manifest.manifest?.capabilities
    },
    connection: {
      ok: connection.ok,
      status: connection.status,
      summary: connection.summary,
      diagnostics: connection.diagnostics
    },
    discovered: {
      count: discovery.sources?.length ?? 0,
      types: Array.from(new Set((discovery.sources ?? []).map((source) => source.type))).sort()
    },
    faultChecks,
    drawingChecks,
    logs: { stdoutPath, stderrPath }
  };
} finally {
  child.kill();
  await onceClosed(child, 5_000);
}

console.log(JSON.stringify(output, null, 2));
if (!output?.ok) process.exitCode = 1;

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

function dispatchHeaders(extra = {}) {
  return { "content-type": "application/json", ...serviceAuthHeaders(), ...extra };
}

async function dispatch(endpoint, body) {
  if (body.operation === "runSync") return await dispatchSyncStream(endpoint, body);
  return await requestJson(`${endpoint}/dispatch`, {
    method: "POST",
    headers: dispatchHeaders(),
    body: JSON.stringify(connectorRequest(body))
  }, 360_000);
}

async function dispatchSyncStream(endpoint, body) {
  const response = await fetch(`${endpoint}/dispatch`, {
    method: "POST",
    headers: dispatchHeaders({ accept: SYNC_STREAM_MEDIA_TYPE }),
    body: JSON.stringify(connectorRequest(body)),
    signal: AbortSignal.timeout(360_000)
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`/dispatch returned HTTP ${response.status}: ${text.slice(0, 500)}`);
  }
  const text = await response.text();
  const events = text.split(/\r?\n/)
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line));
  const header = events.find((event) => event.kind === "data_connection_connector_sync_stream_header");
  if (!header?.response) throw new Error("sync stream did not start with a header event");
  if (!events.some((event) => event.kind === "data_connection_connector_sync_stream_complete")) {
    throw new Error("sync stream ended without a complete marker");
  }
  const rowsByArtifactId = new Map();
  let currentArtifactId = null;
  for (const event of events) {
    if (event.kind === "data_connection_connector_sync_stream_artifact_start") {
      currentArtifactId = event.artifactId;
      rowsByArtifactId.set(currentArtifactId, []);
    } else if (event.kind === "data_connection_connector_sync_stream_row" && currentArtifactId !== null) {
      rowsByArtifactId.get(currentArtifactId).push(event.value);
    } else if (event.kind === "data_connection_connector_sync_stream_artifact_end") {
      currentArtifactId = null;
    }
  }
  const runs = (header.response.runs ?? []).map((run) => ({
    ...run,
    artifacts: (run.artifacts ?? []).map((artifact) => ({
      ...artifact,
      rows: rowsByArtifactId.get(artifact.artifactId) ?? artifact.rows ?? []
    }))
  }));
  return { ...header.response, runs };
}

async function rawDispatch(endpoint, body, headers, timeoutMs = 30_000) {
  const response = await fetch(`${endpoint}/dispatch`, {
    method: "POST",
    headers,
    body: typeof body === "string" ? body : JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs)
  });
  const text = await response.text();
  let parsed;
  try { parsed = JSON.parse(text); } catch { parsed = null; }
  return { status: response.status, body: parsed, text: text.slice(0, 500) };
}

async function runFaultChecks(endpoint, concurrencySampleRef) {
  const checks = [];
  const record = (name, ok, detail) => checks.push({ name, ok, detail: String(detail).slice(0, 300) });

  try {
    const outcome = await rawDispatch(endpoint, connectorRequest({
      operation: "runSync",
      syncIds: ["sync-cad-takeoff-extraction"],
      objectRefs: [],
      dryRun: true,
      transactionType: "snapshot"
    }), dispatchHeaders());
    const rejectedAsProtocolViolation = outcome.status === 406 && outcome.body?.error === "streaming_sync_transport_required";
    record("runSync_requires_stream_accept_header", rejectedAsProtocolViolation,
      rejectedAsProtocolViolation ? "rejected with 406 streaming_sync_transport_required" : `unexpected ${outcome.status}: ${outcome.text}`);
  } catch (error) {
    record("runSync_requires_stream_accept_header", false, error);
  }

  try {
    const escapeRef = `drawing:${Buffer.from("../escaped.dwg", "utf8").toString("base64url")}:table:texts`;
    const outcome = await rawDispatch(endpoint, connectorRequest({ operation: "previewRecords", objectRef: escapeRef, limit: 1 }), dispatchHeaders());
    const rejected = outcome.status !== 200 || outcome.body?.ok !== true;
    record("preview_rejects_source_root_escape", rejected,
      rejected ? `rejected (${outcome.status}): ${outcome.body?.error ?? outcome.body?.message ?? ""}` : "escape object ref was served");
  } catch (error) {
    record("preview_rejects_source_root_escape", false, error);
  }

  try {
    const unknownTableRef = `drawing:${Buffer.from("fixture.dxf", "utf8").toString("base64url")}:table:not_a_table`;
    const outcome = await rawDispatch(endpoint, connectorRequest({ operation: "previewRecords", objectRef: unknownTableRef, limit: 1 }), dispatchHeaders());
    const rejected = outcome.status !== 200 || outcome.body?.ok !== true;
    record("preview_rejects_ungoverned_table", rejected,
      rejected ? `rejected (${outcome.status}): ${outcome.body?.error ?? outcome.body?.message ?? ""}` : "unknown table was served");
  } catch (error) {
    record("preview_rejects_ungoverned_table", false, error);
  }

  try {
    const outcome = await rawDispatch(endpoint, '{"broken"', dispatchHeaders());
    const rejected = outcome.status === 400 && outcome.body?.error === "invalid_connector_request";
    record("malformed_body_returns_invalid_connector_request", rejected,
      rejected ? "rejected with 400 invalid_connector_request" : `unexpected ${outcome.status}: ${outcome.text}`);
  } catch (error) {
    record("malformed_body_returns_invalid_connector_request", false, error);
  }

  try {
    const outcome = await dispatch(endpoint, {
      operation: "runSync",
      syncIds: ["sync-cad-takeoff-does-not-exist"],
      objectRefs: [],
      dryRun: true,
      transactionType: "snapshot"
    });
    const runs = Array.isArray(outcome.runs) ? outcome.runs : [];
    const structured = outcome.ok === false || runs.every((run) => run.status === "blocked" && (run.blockers?.length ?? 0) > 0);
    record("unknown_sync_id_fails_structured", structured,
      structured ? `structured blocked run(s): ${runs.map((run) => run.blockers?.[0] ?? "").join(" | ").slice(0, 160)}` : `unexpected ok=${outcome.ok}`);
  } catch (error) {
    record("unknown_sync_id_fails_structured", false, error);
  }

  if (concurrencySampleRef) {
    try {
      const concurrentRequest = {
        operation: "runSync",
        syncIds: ["sync-cad-takeoff-extraction"],
        objectRefs: [concurrencySampleRef],
        dryRun: false,
        transactionType: "snapshot"
      };
      const outcomes = await Promise.allSettled([
        dispatch(endpoint, concurrentRequest),
        dispatch(endpoint, concurrentRequest)
      ]);
      const runs = outcomes
        .filter((outcome) => outcome.status === "fulfilled")
        .map((outcome) => outcome.value.runs?.[0]);
      const bothCompleted = outcomes.every((outcome) => outcome.status === "fulfilled")
        && runs.length === 2
        && runs.every((run) => run?.status === "completed");
      const digests = runs.map((run) => run?.artifacts?.[0]?.metadata?.manifestSha256);
      const deterministic = bothCompleted && digests[0] !== undefined && digests[0] === digests[1];
      record("concurrent_extraction_is_deterministic", deterministic,
        deterministic ? `identical manifest ${String(digests[0]).slice(0, 16)}…` : `statuses=[${outcomes.map((outcome) => outcome.status).join(",")}] digests=[${digests.map((digest) => digest === undefined ? "none" : digest === digests[0] ? "match" : "differs").join(",")}]`);
    } catch (error) {
      record("concurrent_extraction_is_deterministic", false, error);
    }
  }

  return checks;
}

function selectSmallestByExtension(sources) {
  return ["cad_dxf", "cad_dwg"].flatMap((type) => {
    const candidates = sources.filter((source) => source.type === type);
    candidates.sort((left, right) => Number(left.metadata?.bytes ?? Number.MAX_SAFE_INTEGER) - Number(right.metadata?.bytes ?? Number.MAX_SAFE_INTEGER));
    return candidates.slice(0, 1);
  });
}

function fileUriToPath(uri) {
  if (typeof uri !== "string" || !uri.startsWith("file:")) return null;
  return fileURLToPath(uri);
}

function sha256File(path) {
  const hash = createHash("sha256");
  const data = statSync(path).size ? createReadStream(path) : null;
  if (!data) return hash.digest("hex");
  return new Promise((resolveHash, reject) => {
    data.on("data", (chunk) => hash.update(chunk));
    data.once("error", reject);
    data.once("end", () => resolveHash(hash.digest("hex")));
  });
}

async function requestJson(url, options = {}, timeoutMs = 60_000) {
  const response = await fetch(url, {
    ...options,
    headers: { ...(options.headers ?? {}), ...serviceAuthHeaders() },
    signal: AbortSignal.timeout(timeoutMs)
  });
  const text = await response.text();
  let body;
  try { body = JSON.parse(text); } catch { throw new Error(`${url} returned non-JSON (${response.status}): ${text.slice(0, 500)}`); }
  if (!response.ok) throw new Error(`${url} returned HTTP ${response.status}: ${JSON.stringify(body).slice(0, 1000)}`);
  return body;
}

async function waitForJson(url, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try { return await requestJson(url, {}, Math.min(5_000, timeoutMs)); } catch (error) { lastError = error; }
    await new Promise((resolveWait) => setTimeout(resolveWait, 250));
  }
  throw lastError ?? new Error(`Timed out waiting for ${url}`);
}

function freePort() {
  return new Promise((resolvePort, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close();
        reject(new Error("Could not allocate smoke port."));
        return;
      }
      const port = address.port;
      server.close((error) => error ? reject(error) : resolvePort(port));
    });
  });
}

function onceClosed(child, timeoutMs) {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  return new Promise((resolveClose) => {
    const timer = setTimeout(resolveClose, timeoutMs);
    child.once("close", () => { clearTimeout(timer); resolveClose(); });
  });
}
