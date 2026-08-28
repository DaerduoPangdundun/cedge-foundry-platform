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
const configPath = resolve(process.cwd(), "docs/data-connections/hk-school-official-public-knowledge.json");
const config = JSON.parse(await readFile(configPath, "utf8"));
const projectId = requiredText(config.projectId, "config.projectId");
const sourceId = requiredText(config.sourceId, "config.sourceId");
const resourceId = `data-connection-${projectId}-${sourceId}`;
const sourceConfiguration = {
  ...record(config.configuration),
  documentsJson: JSON.stringify(array(config.documents))
};

await loadPlatformDotEnv(resolve(process.cwd(), ".env"));
const session = await createPlatformAuthenticatedSession(apiBase);
let registry = await request(`/api/v1/data-connection?projectId=${encodeURIComponent(projectId)}`);
let source = array(registry.sources).find((candidate) => text(candidate.id) === resourceId);

const plan = {
  ok: true,
  kind: "hk_school_official_knowledge_deployment",
  mode: apply ? "apply" : "plan",
  projectId,
  sourceId: resourceId,
  sourceTypeId: config.sourceTypeId,
  documents: array(config.documents).length,
  authorities: [...new Set(array(config.documents).map((document) => text(document.authority)).filter(Boolean))],
  existing: Boolean(source),
  willCreate: apply && !source,
  willUpdateConfiguration: apply && Boolean(source),
  willTestConnection: apply,
  willRunSync: apply,
  willPublish: false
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
      sourceTypeId: requiredText(config.sourceTypeId, "config.sourceTypeId"),
      name: requiredText(config.name, "config.name"),
      description: requiredText(config.description, "config.description"),
      locationPath: requiredText(config.locationPath, "config.locationPath"),
      connectionMode: requiredText(config.connectionMode, "config.connectionMode"),
      egressPolicyId: requiredText(config.egressPolicyId, "config.egressPolicyId"),
      credentialMode: requiredText(config.credentialMode, "config.credentialMode"),
      configuration: sourceConfiguration
    }
  });
} else {
  await request(`/api/v1/data-connection/sources/${encodeURIComponent(resourceId)}/configuration?projectId=${encodeURIComponent(projectId)}`, {
    method: "PATCH",
    body: { configuration: sourceConfiguration }
  });
}

const operation = await request(`/api/v1/data-connection/operations?projectId=${encodeURIComponent(projectId)}`, {
  method: "POST",
  body: { operationType: "test_source", targetId: resourceId }
});
if (text(operation.operation?.status) !== "completed") {
  throw new Error(`Official knowledge source connection test failed: ${JSON.stringify(operation.operation)}`);
}

registry = await request(`/api/v1/data-connection?projectId=${encodeURIComponent(projectId)}`);
source = array(registry.sources).find((candidate) => text(candidate.id) === resourceId);
if (!source) throw new Error("Official knowledge source was not projected after deployment.");
const syncIds = array(source.syncIds).map(text).filter(Boolean);
if (syncIds.length !== array(config.documents).length || new Set(syncIds).size !== syncIds.length) {
  throw new Error(`Official knowledge source must expose one unique sync per document, received ${syncIds.length}.`);
}
const sync = await request(`/api/v1/data-connection/syncs/run?projectId=${encodeURIComponent(projectId)}`, {
  method: "POST",
  body: { projectId, syncIds, dryRun: false, requestedBy: "hk-school-official-knowledge-deployer" }
});
const runs = array(sync.runs);
if (runs.length !== syncIds.length || runs.some((run) => text(run.status) !== "completed" || Number(run.rows) < 1)) {
  throw new Error(`Official knowledge sync did not complete: ${JSON.stringify(sync.summary)}`);
}

console.log(JSON.stringify({
  ...plan,
  source: {
    id: text(source.id),
    name: text(source.name),
    status: text(source.status),
    syncIds
  },
  connectionTest: {
    operationId: text(operation.operation?.operationId),
    status: text(operation.operation?.status),
    detail: text(operation.operation?.detail)
  },
  sync: {
    requested: syncIds.length,
    completed: runs.filter((run) => text(run.status) === "completed").length,
    rows: runs.reduce((total, run) => total + Number(run.rows || 0), 0),
    runs: runs.map((run) => ({
      runId: text(run.runId),
      syncId: text(run.syncId),
      status: text(run.status),
      rows: Number(run.rows || 0),
      blockers: array(run.blockers)
    }))
  }
}, null, 2));

async function request(path, init = {}) {
  const response = await platformSessionRequestJson(session, path, init);
  if (!response.ok) throw new Error(`${init.method ?? "GET"} ${path} failed (${response.status}): ${JSON.stringify(response.body)}`);
  return response.body;
}

function array(value) {
  return Array.isArray(value) ? value : [];
}

function record(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function text(value) {
  return typeof value === "string" ? value.trim() : "";
}

function requiredText(value, label) {
  const selected = text(value);
  if (!selected) throw new Error(`${label} is required.`);
  return selected;
}
