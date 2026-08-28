#!/usr/bin/env node
import { spawn } from "node:child_process";
import { createWriteStream, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import net from "node:net";

const REPO_ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const DEFAULT_WRS_API_ROOT = "/Windchill/servlet/odata";
const DEFAULT_SYNC_REPEAT = 2;
const SMOKE_PROFILES = [
  {
    syncId: "sync-windchill-parts-bom",
    objectTypeId: "WindchillPart",
    objectQuery: "SELECT number, name, version, state FROM WindchillPart WHERE name ILIKE '%OpenTorque%'",
    expectedObjectTotal: 1
  },
  {
    syncId: "sync-windchill-documents-content",
    objectTypeId: "WindchillDocument",
    objectQuery: "SELECT number, name, version, state FROM WindchillDocument WHERE name ILIKE '%CREO%'",
    minimumObjectTotal: 1
  },
  {
    syncId: "sync-windchill-cad-relationships",
    objectTypeId: "WindchillCadDocument",
    objectQuery: "SELECT number, name, version, state FROM WindchillCadDocument WHERE name ILIKE '%ECAD%'",
    minimumObjectTotal: 1
  },
  {
    syncId: "sync-windchill-change-traceability"
  }
];
const STARTUP_TIMEOUT_MS = positiveInt(process.env.WINDCHILL_SMOKE_STARTUP_TIMEOUT_MS, 90000);
const REQUEST_TIMEOUT_MS = positiveInt(process.env.WINDCHILL_SMOKE_REQUEST_TIMEOUT_MS, 240000);

const generatedAt = new Date().toISOString();
const smokeRoot = mkdtempSync(join(tmpdir(), "foundry-windchill-smoke-"));
const logs = {
  apiOut: join(smokeRoot, "api.out.log"),
  apiErr: join(smokeRoot, "api.err.log")
};

const children = [];
let result;

try {
  const apiPort = await freePort();
  const projectId = requiredProjectId();
  const selectedProfiles = smokeProfiles();
  const requestedSyncIds = selectedProfiles.map((profile) => profile.syncId);
  const syncRepeat = positiveInt(process.env.WINDCHILL_SMOKE_SYNC_REPEAT, DEFAULT_SYNC_REPEAT);
  const smokeDryRun = envBoolean("WINDCHILL_SMOKE_DRY_RUN", true);
  const registryPath = resolve(REPO_ROOT, "docs/connectors/windchill/platform-plugin-registry.example.json");

  const windchillBaseUrl = requiredEnvValue("WINDCHILL_BASE_URL", "PLATFORM_WINDCHILL_SOURCE_BASE_URL");

  const api = startProcess("foundry-api", [
    "apps/api/src/server.ts"
  ], {
    PLATFORM_API_PORT: String(apiPort),
    PLATFORM_API_HOST: "127.0.0.1",
    PLATFORM_PLUGIN_REGISTRY_PATH: registryPath,
    WINDCHILL_PROJECT_IDS: projectId,
    WINDCHILL_BASE_URL: windchillBaseUrl,
    WINDCHILL_USERNAME: requiredEnvValue("WINDCHILL_USERNAME", "PLATFORM_WINDCHILL_SOURCE_USERNAME"),
    WINDCHILL_PASSWORD: requiredEnvValue("WINDCHILL_PASSWORD", "PLATFORM_WINDCHILL_SOURCE_PASSWORD"),
    WINDCHILL_WRS_API_ROOT: envValue("WINDCHILL_WRS_API_ROOT", "PLATFORM_WINDCHILL_WRS_API_ROOT") ?? DEFAULT_WRS_API_ROOT,
    PLATFORM_WINDCHILL_SOURCE_EGRESS_POLICY_ID: "windchill-smoke-direct",
    DATA_CONNECTION_NETWORK_EGRESS_POLICIES_JSON: directEgressPolicyJson(windchillBaseUrl)
  }, logs.apiOut, logs.apiErr);
  children.push(api);

  const apiBase = `http://127.0.0.1:${apiPort}`;
  const apiHealth = await waitForJson(`${apiBase}/api/health`, STARTUP_TIMEOUT_MS);
  const authStatus = await requestJson(`${apiBase}/api/v1/auth/status`);
  const session = await login(apiBase, authStatus);
  const plugins = await requestJson(`${apiBase}/api/v1/runtime/plugins`, { cookie: session.cookie });
  const catalog = await requestJson(`${apiBase}/api/v1/data-connection?projectId=${encodeURIComponent(projectId)}`, { cookie: session.cookie });
  const bindings = resolveWindchillBindings(catalog, selectedProfiles);
  const { sourceId, syncIds, syncIdsByRequestedId, objectRefs } = bindings;
  const sourceSchema = await requestJson(`${apiBase}/api/v1/data-connection/sources/${encodeURIComponent(sourceId)}/schema?projectId=${encodeURIComponent(projectId)}`, {
    cookie: session.cookie
  });
  const sourcePreview = await requestJson(`${apiBase}/api/v1/data-connection/sources/${encodeURIComponent(sourceId)}/preview?projectId=${encodeURIComponent(projectId)}&limit=5`, {
    cookie: session.cookie
  });
  const sourceReadiness = sourceReadinessCheck(sourceSchema, sourcePreview);
  const plan = await requestJson(`${apiBase}/api/v1/data-connection/syncs/plan?projectId=${encodeURIComponent(projectId)}`, {
    method: "POST",
    cookie: session.cookie,
    body: {
      syncIds,
      ...(objectRefs.length ? { objectRefs } : {}),
      dryRun: smokeDryRun
    }
  });
  const runAttempts = [];
  for (let attempt = 0; attempt < syncRepeat; attempt += 1) {
    runAttempts.push(await requestJson(`${apiBase}/api/v1/data-connection/syncs/run?projectId=${encodeURIComponent(projectId)}`, {
      method: "POST",
      cookie: session.cookie,
      body: {
        syncIds,
        dryRun: smokeDryRun
      }
    }));
  }
  const run = runAttempts.at(-1) ?? {};
  const persistedSnapshots = await requestJson(`${apiBase}/api/v1/data-connection/snapshots?projectId=${encodeURIComponent(projectId)}&limit=50`, {
    cookie: session.cookie
  });
  const latestSnapshotIds = latestSnapshotIdsBySyncId(run);
  const objectChecks = await Promise.all(selectedProfiles
    .filter((profile) => profile.objectTypeId && profile.objectQuery)
    .map(async (profile) => {
      const objects = await requestJson(`${apiBase}/api/v1/objects?projectId=${encodeURIComponent(projectId)}&objectTypeId=${encodeURIComponent(profile.objectTypeId)}&q=${encodeURIComponent(profile.objectQuery)}&limit=5`, {
        cookie: session.cookie
      });
      return objectCheck(profile, objects, latestSnapshotIds.get(syncIdsByRequestedId.get(profile.syncId) ?? profile.syncId), smokeDryRun);
    }));

  const runs = Array.isArray(run.runs) ? run.runs : [];
  const planChecks = selectedProfiles.map((profile) => planCheck(profile, plan, syncIdsByRequestedId.get(profile.syncId)));
  const syncRunChecks = selectedProfiles.map((profile) => syncRunCheck(profile, runs, syncIdsByRequestedId.get(profile.syncId)));
  const ok = plan.ok === true &&
    planChecks.every((check) => check.ok) &&
    apiHealth.ok === true &&
    authStatus.persistence?.backend !== "memory" &&
    plugins.registry?.loadedPluginIds?.includes("windchill-connector") &&
    catalog.sources?.some((source) => source.id === sourceId && source.kind === "windchill-wrs") &&
    sourceReadiness.ok &&
    run.summary?.completed === selectedProfiles.length &&
    run.summary?.blocked === 0 &&
      syncRunChecks.every((check) => check.ok) &&
      objectChecks.every((check) => check.ok);

  result = {
    ok,
    kind: "windchill_connector_smoke",
    generatedAt,
    target: {
      apiUrl: apiBase,
      windchillUrl: windchillBaseUrl,
      projectId,
      sourceId,
      requestedSyncIds,
      syncIds,
      objectRefs
    },
    summary: {
      apiOk: apiHealth.ok,
      authBackend: authStatus.persistence?.backend,
      loadedPlugins: plugins.registry?.loadedPluginIds ?? [],
      sourceIds: (catalog.sources ?? []).map((source) => source.id),
      sourceReadiness: withoutOk(sourceReadiness),
      planOk: plan.ok,
      planDiagnostics: planDiagnostics(plan),
      plans: planChecks.map(({ ok: _ok, ...check }) => check),
      syncRepeat,
      dryRun: smokeDryRun,
      syncAttempts: runAttempts.map((attempt) => ({
        completed: attempt.summary?.completed ?? 0,
        blocked: attempt.summary?.blocked ?? 0
      })),
      syncCompleted: run.summary?.completed ?? 0,
      syncBlocked: run.summary?.blocked ?? 0,
      persistedSnapshotCount: Array.isArray(persistedSnapshots.snapshots) ? persistedSnapshots.snapshots.length : 0,
      persistedSnapshotScopes: Array.isArray(persistedSnapshots.snapshots)
        ? persistedSnapshots.snapshots.map((snapshot) => ({
            snapshotId: snapshot.snapshotId,
            syncId: snapshot.syncId,
            sourceId: snapshot.sourceId,
            projectId: snapshot.projectId ?? null,
            resourceId: snapshot.resourceId ?? null,
            artifactRefs: Array.isArray(snapshot.artifacts) ? snapshot.artifacts.map((artifact) => artifact.entityRef ?? null) : []
          }))
        : [],
      runs: syncRunChecks.map(({ ok: _ok, ...check }) => check),
      objectChecks: objectChecks.map(({ ok: _ok, ...check }) => check)
    },
    evidence: {
      registrySource: plugins.registry?.source,
      projectBindings: catalog.sources?.find((source) => source.id === sourceId)?.projectBindings ?? [],
      syncIds: (catalog.syncs ?? []).map((sync) => `${sync.id}:${sync.status}`),
      sourceSchemaSnapshotId: sourceSchema.provenance?.snapshotId ?? null,
      sourcePreviewSnapshotId: sourcePreview.provenance?.snapshotId ?? null,
      sourcePreviewFirstRow: Array.isArray(sourcePreview.rows) ? sourcePreview.rows[0] ?? null : null,
      runMaterialization: Array.isArray(run.runs) ? run.runs.map((entry) => ({
        syncId: entry.syncId,
        projectId: entry.projectId ?? null,
        resourceId: entry.resourceId ?? null,
        targetDatasetId: entry.materialization?.targetDatasetId ?? entry.targetDatasetId ?? null,
        materializationPhase: entry.materialization?.phase ?? null
      })) : [],
      firstObjects: objectChecks.map((check) => check.firstObject)
    },
    logs
  };
} catch (error) {
  result = {
    ok: false,
    kind: "windchill_connector_smoke",
    generatedAt,
    error: error instanceof Error ? error.message : String(error),
    logs
  };
} finally {
  await stopChildren(children);
}

console.log(JSON.stringify(result, null, 2));
process.exitCode = result.ok ? 0 : 2;

async function login(apiBase, authStatus) {
  if (authStatus.bootstrapRequired) {
    throw new Error("Windchill smoke requires the current persistent platform identity and project; auth bootstrap is not allowed.");
  }
  const username = envValue("PLATFORM_SMOKE_USERNAME", "PLATFORM_AUTH_DEV_ADMIN_USERNAME") ?? "admin";
  const password = envValue("PLATFORM_SMOKE_PASSWORD", "PLATFORM_AUTH_DEV_ADMIN_PASSWORD");
  if (!password) throw new Error("PLATFORM_SMOKE_PASSWORD or PLATFORM_AUTH_DEV_ADMIN_PASSWORD is required.");
  const response = await fetch(`${apiBase}/api/v1/auth/login`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-requested-with": "XMLHttpRequest"
    },
    body: JSON.stringify({
      usernameOrEmail: username,
      password
    })
  });
  const body = await readJsonResponse(response);
  if (!response.ok) {
    throw new Error(`Auth login failed: ${response.status} ${JSON.stringify(body)}`);
  }
  return {
    body,
    cookie: cookieHeaderFromResponse(response)
  };
}

function cookieHeaderFromResponse(response) {
  const setCookie = response.headers.get("set-cookie");
  if (!setCookie) return undefined;
  const cookie = setCookie
    .split(/,(?=\s*[^;,=\s]+=[^;,]+)/)
    .map((entry) => entry.split(";")[0]?.trim())
    .filter(Boolean)
    .join("; ");
  return cookie || undefined;
}

function csrfTokenFromCookie(cookie) {
  if (!cookie) return undefined;
  for (const entry of cookie.split(";")) {
    const [rawName, ...rawValue] = entry.trim().split("=");
    if (rawName !== "platform_csrf") continue;
    const value = rawValue.join("=");
    return value ? decodeURIComponent(value) : undefined;
  }
  return undefined;
}

function smokeProfiles() {
  const requested = envList("WINDCHILL_SMOKE_SYNC_IDS");
  const legacy = envValue("WINDCHILL_SMOKE_SYNC_ID");
  const syncIds = requested.length ? requested : legacy ? [legacy] : SMOKE_PROFILES.map((profile) => profile.syncId);
  return syncIds.map((syncId) => {
    const profile = SMOKE_PROFILES.find((candidate) => candidate.syncId === syncId);
    if (profile) return profile;
    return {
      syncId,
      objectTypeId: envValue("WINDCHILL_SMOKE_OBJECT_TYPE_ID"),
      objectQuery: envValue("WINDCHILL_SMOKE_OBJECT_QUERY")
    };
  });
}

function syncRunCheck(profile, runs, resolvedSyncId = profile.syncId) {
  const run = runs.find((candidate) => candidate.syncId === resolvedSyncId || candidate.connectorSyncId === resolvedSyncId);
  return {
    ok: run?.status === "completed",
    syncId: profile.syncId,
    resolvedSyncId,
    status: run?.status ?? null,
    rows: run?.rows ?? null,
    blockers: run?.blockers ?? []
  };
}

function planCheck(profile, plan, resolvedSyncId = profile.syncId) {
  const plans = Array.isArray(plan.plans) ? plan.plans : [];
  const syncPlan = plans.find((candidate) => candidate.syncId === resolvedSyncId || candidate.connectorSyncId === resolvedSyncId);
  return {
    ok: Boolean(syncPlan) && !(syncPlan.blockers ?? []).length,
    syncId: profile.syncId,
    resolvedSyncId,
    blockers: syncPlan?.blockers ?? [],
    objectRefs: syncPlan?.objectRefs ?? []
  };
}

function resolveWindchillBindings(catalog, selectedProfiles) {
  const sources = Array.isArray(catalog?.sources)
    ? catalog.sources.filter((source) => source?.kind === "windchill-wrs")
    : [];
  const syncs = Array.isArray(catalog?.syncs) ? catalog.syncs : [];
  const requestedSourceId = envValue("WINDCHILL_SMOKE_SOURCE_ID");
  const sourceCandidates = requestedSourceId
    ? sources.filter((source) => source.id === requestedSourceId)
    : sources;
  const matches = sourceCandidates.map((source) => {
    const sourceSyncs = syncs.filter((sync) => sync?.sourceId === source.id);
    const resolved = selectedProfiles.map((profile) => {
      const candidate = sourceSyncs.find((sync) => syncMatchesRequestedId(sync, profile.syncId));
      return candidate ? { profile, sync: candidate } : null;
    });
    return { source, resolved, complete: resolved.every(Boolean) };
  }).filter((candidate) => candidate.complete);
  if (matches.length !== 1) {
    const diagnostics = sourceCandidates.map((source) => ({
      sourceId: source.id,
      syncIds: syncs.filter((sync) => sync?.sourceId === source.id).map((sync) => sync.id)
    }));
    throw new Error(`Could not resolve one project-scoped Windchill source for requested syncs ${selectedProfiles.map((profile) => profile.syncId).join(", ")}. Set WINDCHILL_SMOKE_SOURCE_ID when multiple sources match. Candidates: ${JSON.stringify(diagnostics)}`);
  }
  const match = matches[0];
  const resolved = match.resolved.map((entry) => entry.sync);
  const syncIdsByRequestedId = new Map(match.resolved.map((entry) => [entry.profile.syncId, entry.sync.id]));
  return {
    sourceId: match.source.id,
    syncIds: resolved.map((sync) => sync.id),
    syncIdsByRequestedId,
    objectRefs: uniqueStrings(resolved.flatMap((sync) => Array.isArray(sync.objectRefs) ? sync.objectRefs : []))
  };
}

function syncMatchesRequestedId(sync, requestedSyncId) {
  return sync?.id === requestedSyncId
    || sync?.connectorSyncId === requestedSyncId
    || (typeof sync?.id === "string" && sync.id.endsWith(`:${requestedSyncId}`));
}

function uniqueStrings(values) {
  return Array.from(new Set(values.map((value) => String(value ?? "").trim()).filter(Boolean)));
}

function planDiagnostics(plan) {
  const diagnostics = Array.isArray(plan.diagnostics) ? plan.diagnostics : [];
  return diagnostics.map((entry) => ({
    severity: entry.severity,
    code: entry.code,
    target: entry.target,
    message: entry.message
  }));
}

function sourceReadinessCheck(schema, preview) {
  const schemaFields = Array.isArray(schema.fields) ? schema.fields.map((field) => field.name) : [];
  const previewFields = Array.isArray(preview.fields) ? preview.fields.map((field) => field.name) : [];
  const previewRows = Array.isArray(preview.rows) ? preview.rows : [];
  return {
    ok: schema.kind === "data_connection_source_schema" &&
      preview.kind === "data_connection_source_preview" &&
      schema.provenance?.provider === "connector_snapshot" &&
      preview.provenance?.provider === "connector_snapshot" &&
      schemaFields.includes("Domain") &&
      schemaFields.includes("Entity Set") &&
      previewFields.includes("Domain") &&
      previewFields.includes("Entity Set") &&
      previewRows.length > 0,
    schemaFieldCount: schemaFields.length,
    previewFieldCount: previewFields.length,
    previewRowCount: previewRows.length,
    schemaProvider: schema.provenance?.provider ?? null,
    previewProvider: preview.provenance?.provider ?? null
  };
}

function latestSnapshotIdsBySyncId(run) {
  const snapshots = Array.isArray(run.snapshots) ? run.snapshots : [];
  return new Map(snapshots.map((snapshot) => [snapshot.syncId, snapshot.snapshotId]));
}

function objectCheck(profile, objects, expectedLatestSnapshotId, smokeDryRun = false) {
  const records = Array.isArray(objects.records) ? objects.records : [];
  const objectIds = records.map((record) => record.objectId);
  const uniqueObjectIds = Array.from(new Set(objectIds));
  const first = records[0];
  const objectTotal = objects.total ?? records.length;
  const totalMatchesExpectation = profile.expectedObjectTotal === undefined || objectTotal === profile.expectedObjectTotal;
  const minimumObjectTotal = profile.minimumObjectTotal ?? 1;
  const meetsMinimumObjectTotal = objectTotal >= minimumObjectTotal;
  const snapshotIds = Array.from(new Set(records.map((record) => record.source?.latestSyncSnapshotId).filter(Boolean)));
  const latestSnapshotMatches = !expectedLatestSnapshotId ||
    (snapshotIds.length === 1 && snapshotIds[0] === expectedLatestSnapshotId);
  const dryRunWithoutMaterializedObjects = smokeDryRun && objectTotal === 0;
  return {
    ok: dryRunWithoutMaterializedObjects || (objectIds.length > 0 && objectIds.length === uniqueObjectIds.length && totalMatchesExpectation && meetsMinimumObjectTotal && latestSnapshotMatches),
    skipped: dryRunWithoutMaterializedObjects,
    skipReason: dryRunWithoutMaterializedObjects ? "dry_run_does_not_materialize_object_records" : null,
    syncId: profile.syncId,
    objectTypeId: profile.objectTypeId,
    objectQuery: profile.objectQuery,
    objectTotal,
    expectedObjectTotal: profile.expectedObjectTotal,
    minimumObjectTotal,
    latestSnapshotId: snapshotIds[0] ?? null,
    expectedLatestSnapshotId: expectedLatestSnapshotId ?? null,
    objectIds,
    duplicateObjectIds: objectIds.filter((objectId, index) => objectIds.indexOf(objectId) !== index),
    firstObject: first ? {
      objectId: first.objectId,
      objectTypeId: first.objectTypeId,
      state: first.properties?.state,
      latestSyncSnapshotId: first.source?.latestSyncSnapshotId
    } : null
  };
}

function withoutOk(check) {
  const { ok: _ok, ...rest } = check;
  return rest;
}

async function requestJson(url, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: options.method ?? "GET",
      headers: {
        accept: "application/json",
        ...(options.body ? { "content-type": "application/json", "x-requested-with": "XMLHttpRequest" } : {}),
        ...(options.cookie ? { cookie: options.cookie } : {}),
        ...(options.body && csrfTokenFromCookie(options.cookie)
          ? { "x-platform-csrf-token": csrfTokenFromCookie(options.cookie) }
          : {})
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: controller.signal
    });
    const body = await readJsonResponse(response);
    if (!response.ok) {
      throw new Error(`${options.method ?? "GET"} ${url} failed: ${response.status} ${JSON.stringify(body)}`);
    }
    return body;
  } finally {
    clearTimeout(timeout);
  }
}

async function readJsonResponse(response) {
  const text = await response.text();
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return { raw: text };
  }
}

async function waitForJson(url, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      return await requestJson(url);
    } catch (error) {
      lastError = error;
      await sleep(750);
    }
  }
  throw new Error(`Timed out waiting for ${url}: ${lastError instanceof Error ? lastError.message : String(lastError)}`);
}

function startProcess(name, args, env, stdoutPath, stderrPath) {
  const child = spawn(process.execPath, [tsxCliPath(), ...args], {
    cwd: REPO_ROOT,
    env: {
      ...process.env,
      ...env
    },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true
  });
  child.stdout.pipe(createWriteStream(stdoutPath, { flags: "a" }));
  child.stderr.pipe(createWriteStream(stderrPath, { flags: "a" }));
  child.once("exit", (code, signal) => {
    if (!child.stopping && code !== 0 && signal === null) {
      console.error(`${name} exited with code ${code}; see ${stderrPath}`);
    }
  });
  return child;
}

async function stopChildren(items) {
  await Promise.all(items.map((child) => {
    child.stopping = true;
    return stopProcessTree(child.pid);
  }));
}

function stopProcessTree(pid) {
  if (!pid) return Promise.resolve();
  return new Promise((resolve) => {
    const killer = process.platform === "win32"
      ? spawn("taskkill", ["/pid", String(pid), "/t", "/f"], { windowsHide: true, stdio: "ignore" })
      : spawn("kill", ["-TERM", `-${pid}`], { stdio: "ignore" });
    killer.once("exit", () => resolve());
    killer.once("error", () => resolve());
  });
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => {
        if (address && typeof address === "object") {
          resolve(address.port);
        } else {
          reject(new Error("Could not allocate a local port."));
        }
      });
    });
  });
}

function envValue(...names) {
  for (const name of names) {
    const value = process.env[name]?.trim();
    if (value) return value;
  }
  return undefined;
}

function requiredEnvValue(...names) {
  const value = envValue(...names);
  if (value) return value;
  throw new Error(`Set one of: ${names.join(", ")}`);
}

function directEgressPolicyJson(baseUrl) {
  const url = new URL(baseUrl);
  const protocol = url.protocol === "http:" ? "http" : "https";
  const port = Number(url.port || (protocol === "http" ? 80 : 443));
  return JSON.stringify([{
    kind: "data_connection_network_egress_policy",
    policyId: "windchill-smoke-direct",
    name: "Windchill direct streaming smoke",
    mode: "direct_egress",
    status: "active",
    address: { type: net.isIP(url.hostname) ? "ip" : "dns", value: url.hostname },
    ports: { from: port, to: port },
    protocols: [protocol],
    agentIds: [],
    tcpLevelAllowlisting: true,
    markings: [],
    importers: { actors: [], groups: ["windchill-smoke"] },
    createdAt: new Date().toISOString()
  }]);
}

function requiredProjectId() {
  const projectId = envValue("WINDCHILL_SMOKE_PROJECT_ID", "FOUNDRY_PROJECT_ID");
  if (!projectId) throw new Error("WINDCHILL_SMOKE_PROJECT_ID or FOUNDRY_PROJECT_ID is required; use the current project id.");
  return projectId;
}

function envList(name) {
  return (process.env[name] ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
}

function positiveInt(value, fallback) {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function envBoolean(name, fallback) {
  const value = process.env[name]?.trim().toLowerCase();
  if (!value) return fallback;
  if (["1", "true", "yes", "on"].includes(value)) return true;
  if (["0", "false", "no", "off"].includes(value)) return false;
  return fallback;
}

function tsxCliPath() {
  return resolve(REPO_ROOT, "node_modules/tsx/dist/cli.mjs");
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
