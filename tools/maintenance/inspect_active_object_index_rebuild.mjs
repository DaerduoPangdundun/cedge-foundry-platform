#!/usr/bin/env node

import { readFile } from "node:fs/promises";

const API_BASE = (process.env.PLATFORM_API_BASE_URL ?? "http://127.0.0.1:8790").replace(/\/+$/, "");
const PROJECT_ID = process.env.PLATFORM_PROJECT_ID?.trim();
if (!PROJECT_ID) throw new Error("PLATFORM_PROJECT_ID is required; maintenance tooling has no demo-project fallback.");
const RUN_WORKER = process.argv.includes("--run-worker");

let cookie = "";
let csrfToken = "";

async function loadDotEnv() {
  const content = await readFile(new URL("../../.env", import.meta.url), "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator <= 0) continue;
    const key = line.slice(0, separator).trim();
    if (process.env[key] !== undefined) continue;
    let value = line.slice(separator + 1).trim();
    if ((value.startsWith("\"") && value.endsWith("\"")) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

function captureCookies(headers) {
  const values = typeof headers.getSetCookie === "function"
    ? headers.getSetCookie()
    : [headers.get("set-cookie")].filter(Boolean);
  const pairs = values.map((value) => value.split(";", 1)[0]).filter(Boolean);
  cookie = pairs.join("; ");
  const csrf = pairs.find((value) => value.startsWith("platform_csrf="));
  csrfToken = csrf ? decodeURIComponent(csrf.slice("platform_csrf=".length)) : "";
}

async function requestJson(path, options = {}, expectedStatuses = [200]) {
  const method = options.method ?? "GET";
  const response = await fetch(`${API_BASE}${path}`, {
    method,
    headers: {
      Accept: "application/json",
      "X-Requested-With": "XMLHttpRequest",
      ...(options.body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(cookie ? { Cookie: cookie } : {}),
      ...(csrfToken && method !== "GET" ? { "X-Platform-CSRF-Token": csrfToken } : {})
    },
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) })
  });
  const text = await response.text();
  const body = text ? JSON.parse(text) : {};
  if (!expectedStatuses.includes(response.status)) {
    throw new Error(`${method} ${path} returned HTTP ${response.status}: ${JSON.stringify(body)}`);
  }
  return { body, headers: response.headers };
}

function query(values) {
  return new URLSearchParams(values).toString();
}

await loadDotEnv();
const username = process.env.PLATFORM_AUTH_ADMIN_USERNAME
  ?? process.env.PLATFORM_AUTH_DEV_ADMIN_USERNAME
  ?? "admin";
const password = process.env.PLATFORM_AUTH_ADMIN_PASSWORD
  ?? process.env.PLATFORM_AUTH_DEV_ADMIN_PASSWORD;
if (!password) throw new Error("Local admin password is missing.");

const login = await requestJson("/api/v1/auth/login", {
  method: "POST",
  body: { usernameOrEmail: username, password }
}, [200, 201]);
captureCookies(login.headers);

const namespace = process.env.PLATFORM_PRESET_ID?.trim() || "foundry-platform";
const activeVersion = (await requestJson(
  `/api/v1/ontology/versions/active?${query({ projectId: PROJECT_ID })}`
)).body.activeVersion;
if (!activeVersion?.versionId) throw new Error("Active Ontology version is unavailable.");

const listJobs = async () => (await requestJson(
  `/api/v1/runtime/persistence/materializations?${query({
    namespace,
    kind: "object_index_rebuild",
    limit: "100"
  })}`
)).body.jobs ?? [];

let jobs = await listJobs();
let activeJob = jobs.filter((job) => job.inputSnapshotId === activeVersion.versionId).at(-1);
let worker;
if (RUN_WORKER && activeJob && (activeJob.status === "queued" || activeJob.status === "running")) {
  worker = (await requestJson(
    "/api/v1/runtime/persistence/materializations/worker/run",
    {
      method: "POST",
      body: {
        namespace,
        workerId: "active-object-index-rebuild-recovery",
        kinds: ["object_index_rebuild"]
      }
    },
    [200, 503]
  )).body;
  jobs = await listJobs();
  activeJob = jobs.filter((job) => job.inputSnapshotId === activeVersion.versionId).at(-1);
}

const registry = (await requestJson(
  `/api/v1/ontology?${query({ projectId: PROJECT_ID })}`
)).body;
const catalog = (await requestJson(
  `/api/v1/ontology/catalog?${query({ projectId: PROJECT_ID })}`
)).body;
const portTrafficStatistic = (registry.objectTypes ?? []).find((item) =>
  item.id === "PortTrafficStatistic"
  && (item.resourceId === "sg-maritime-ontology"
    || item.projectBinding?.resourceId === "sg-maritime-ontology")
);
const objectQuery = (await requestJson(
  `/api/v1/objects/query?${query({ projectId: PROJECT_ID })}`,
  {
    method: "POST",
    body: { objectTypeId: "PortTrafficStatistic", limit: 100 }
  }
).catch((error) => ({ body: { records: [], error: String(error) } }))).body;
const bootstrap = (await requestJson(
  `/api/v1/operational-apps/${encodeURIComponent("workshop:sg-port-call-readiness")}/bootstrap?${query({
    projectId: PROJECT_ID,
    resourceId: "sg-port-call-readiness-workshop",
    resourceType: "runtime-workshop"
  })}`
)).body;
const unavailableObjectTypes = (bootstrap.dependencies ?? [])
  .filter((dependency) => dependency.kind === "ontology_object_type" && dependency.status === "unavailable")
  .map((dependency) => ({ id: dependency.id, diagnostic: dependency.diagnostic }));

console.log(JSON.stringify({
  namespace,
  projectId: PROJECT_ID,
  activeVersionId: activeVersion.versionId,
  activeJob: activeJob
    ? {
        jobId: activeJob.jobId,
        status: activeJob.status,
        inputSnapshotId: activeJob.inputSnapshotId,
        outputSnapshotId: activeJob.output?.snapshotId,
        progress: activeJob.progress,
        diagnostics: activeJob.diagnostics
      }
    : undefined,
  worker: worker
    ? {
        ok: worker.ok,
        claimed: worker.claimed,
        completed: worker.completed,
        failed: worker.failed,
        jobId: worker.job?.jobId,
        status: worker.job?.status
      }
    : undefined,
  verification: {
    objectIndex: registry.objectIndex,
    portTrafficStatistic: {
      objectCount: portTrafficStatistic?.objectCount,
      objectCountStatus: portTrafficStatistic?.objectCountStatus,
      resourceId: portTrafficStatistic?.resourceId ?? portTrafficStatistic?.projectBinding?.resourceId
    },
    queryPage: {
      returned: objectQuery.records?.length,
      hasMore: objectQuery.page?.hasMore
    },
    catalogBlockingHealthIssues: catalog.summary?.blockingHealthIssues,
    catalogHealthIssues: (catalog.healthIssues ?? []).map((issue) => ({
      code: issue.code,
      resourceId: issue.resourceId,
      resourceKind: issue.resourceKind,
      severity: issue.severity,
      blocksPublication: issue.blocksPublication,
      detail: issue.detail,
      evidence: issue.evidence
    })),
    workshopReadiness: bootstrap.readiness,
    unavailableObjectTypes
  }
}, null, 2));
