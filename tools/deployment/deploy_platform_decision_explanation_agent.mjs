import { readFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";

const root = path.resolve(import.meta.dirname, "..", "..");
await loadDotEnv(path.join(root, ".env"));
const args = parseArgs(process.argv.slice(2));
const configPath = path.resolve(root, required(args.config, "--config is required"));
const apply = args.apply === "true";
const apiBase = (args.api ?? process.env.PLATFORM_API_BASE_URL ?? "http://127.0.0.1:8790").replace(/\/$/, "");
const config = JSON.parse(await readFile(configPath, "utf8"));
validateConfig(config);
const session = await authenticate(apiBase);
const projectQuery = new URLSearchParams({ projectId: config.projectId, resourceType: "runtime-agent", limit: "100" });
const listed = await requestJson(apiBase, `/api/v1/agents?${projectQuery}`, { cookie: session.cookie });
if (!listed.ok) throw new Error(`agent registry returned HTTP ${listed.status}: ${JSON.stringify(listed.body)}`);
const matches = (listed.body?.agents ?? []).filter((agent) => agent.name === config.name);
if (matches.length > 1) throw new Error(`multiple Agents named '${config.name}' exist in project '${config.projectId}'`);
const existing = matches[0];
const desired = desiredContract(config);
const current = existing ? currentContract(existing) : null;
if (!apply) {
  console.log(JSON.stringify({
    ok: true,
    mode: "dry_run",
    action: !existing ? "create_and_publish" : equalJson(current, desired) && existing.status === "published" ? "already_current" : "update_and_publish",
    ...(existing ? agentSummary(existing) : {}),
    desired: { name: config.name, model: config.model, variables: config.variables.length, tools: config.toolBindings.length, governance: config.governance }
  }, null, 2));
  process.exit(0);
}

let agent = existing;
if (!agent) {
  const resources = await requestJson(apiBase, `/api/v1/projects/${encodeURIComponent(config.projectId)}/resources?limit=200`, { cookie: session.cookie });
  if (!resources.ok) throw new Error(`project resource list returned HTTP ${resources.status}: ${JSON.stringify(resources.body)}`);
  const resourceMatches = (resources.body?.resources ?? []).filter((resource) => (
    resource.resourceType === "runtime-agent" && resource.name === config.resourceName
  ));
  if (resourceMatches.length > 1) throw new Error(`multiple runtime-agent resources named '${config.resourceName}' exist`);
  let resource = resourceMatches[0];
  if (!resource) {
    const createdResource = await requestJson(apiBase, `/api/v1/projects/${encodeURIComponent(config.projectId)}/resources`, {
      method: "POST",
      cookie: session.cookie,
      csrfToken: session.csrfToken,
      body: {
        name: config.resourceName,
        kind: "workspace",
        resourceType: "runtime-agent",
        icon: "chat",
        status: "draft",
        section: "agentStudio",
        metadata: { source: "decision-explanation-agent-deployer", schemaVersion: config.schemaVersion }
      }
    });
    if (!createdResource.ok) throw new Error(`runtime-agent resource create returned HTTP ${createdResource.status}: ${JSON.stringify(createdResource.body)}`);
    resource = createdResource.body?.resource;
  }
  if (!resource?.resourceId) throw new Error("runtime-agent project resource did not return resourceId");
  const createQuery = new URLSearchParams({ projectId: config.projectId, resourceId: resource.resourceId, resourceType: "runtime-agent" });
  const created = await requestJson(apiBase, `/api/v1/agents?${createQuery}`, {
    method: "POST",
    cookie: session.cookie,
    csrfToken: session.csrfToken,
    body: {
      projectId: config.projectId,
      resourceId: resource.resourceId,
      resourceType: "runtime-agent",
      projectBinding: { projectId: config.projectId, resourceId: resource.resourceId, resourceType: "runtime-agent" },
      name: config.name,
      description: config.description,
      agentType: "standard",
      model: config.model,
      instructions: config.instructions,
      toolBindings: config.toolBindings,
      publishSettings: config.publishSettings
    }
  });
  if (!created.ok) throw new Error(`agent create returned HTTP ${created.status}: ${JSON.stringify(created.body)}`);
  agent = created.body?.draft;
}
if (!agent?.agentId || !agent?.resourceId) throw new Error("agent create/list did not return a scoped Agent identity");
const scope = {
  projectId: config.projectId,
  resourceId: agent.resourceId,
  resourceType: "runtime-agent",
  projectBinding: { projectId: config.projectId, resourceId: agent.resourceId, resourceType: "runtime-agent" }
};
if (!equalJson(currentContract(agent), desired) || agent.status !== "published") {
  const query = new URLSearchParams({ projectId: config.projectId, resourceId: agent.resourceId, resourceType: "runtime-agent" });
  const updated = await requestJson(apiBase, `/api/v1/agents/${encodeURIComponent(agent.agentId)}/draft?${query}`, {
    method: "PUT",
    cookie: session.cookie,
    csrfToken: session.csrfToken,
    body: {
      ...scope,
      name: config.name,
      description: config.description,
      model: config.model,
      temperature: config.temperature,
      instructions: config.instructions,
      variables: config.variables,
      toolNames: config.toolBindings.map((binding) => binding.toolName),
      toolBindings: config.toolBindings,
      objectSetIds: config.objectSetIds,
      governance: config.governance,
      publishSettings: config.publishSettings
    }
  });
  if (!updated.ok || updated.body?.validation?.ok === false) {
    throw new Error(`agent update failed: ${JSON.stringify(updated.body)}`);
  }
  agent = updated.body.draft;
  const published = await requestJson(apiBase, `/api/v1/agents/${encodeURIComponent(agent.agentId)}/publish?${query}`, {
    method: "POST",
    cookie: session.cookie,
    csrfToken: session.csrfToken,
    body: { ...scope, publishSettings: config.publishSettings }
  });
  if (!published.ok || published.body?.validation?.ok === false) {
    throw new Error(`agent publish failed: ${JSON.stringify(published.body)}`);
  }
  agent = published.body.draft;
}
console.log(JSON.stringify({ ok: true, mode: "apply", action: existing ? "reconciled" : "created", ...agentSummary(agent) }, null, 2));

function desiredContract(config) {
  return {
    name: config.name,
    description: config.description,
    model: config.model,
    temperature: config.temperature,
    instructions: config.instructions,
    variables: config.variables,
    toolBindings: config.toolBindings,
    objectSetIds: config.objectSetIds,
    governance: config.governance,
    publishSettings: normalizedPublishSettings(config.publishSettings)
  };
}

function currentContract(agent) {
  return {
    name: agent.name,
    description: agent.description,
    model: agent.model,
    temperature: agent.temperature,
    instructions: agent.instructions,
    variables: agent.variables ?? [],
    toolBindings: agent.toolBindings ?? [],
    objectSetIds: agent.objectSetIds ?? [],
    governance: agent.governance,
    publishSettings: normalizedPublishSettings(agent.publishSettings)
  };
}

function normalizedPublishSettings(settings = {}) {
  return {
    function: settings.function,
    ...(Array.isArray(settings.knowledgeSources) && settings.knowledgeSources.length ? { knowledgeSources: settings.knowledgeSources } : {}),
    ...(Array.isArray(settings.retrievalContexts) && settings.retrievalContexts.length ? { retrievalContexts: settings.retrievalContexts } : {})
  };
}

function agentSummary(agent) {
  return {
    agentId: agent.agentId,
    resourceId: agent.resourceId,
    resourceType: agent.resourceType,
    status: agent.status,
    version: agent.version,
    model: agent.model,
    citationsRequired: agent.governance?.citationsRequired,
    toolCount: agent.toolBindings?.length ?? 0
  };
}

function validateConfig(config) {
  if (config.schemaVersion !== "platform.decision-explanation-agent/v1") throw new Error("unsupported config schemaVersion");
  for (const field of ["projectId", "resourceName", "name", "description", "model", "instructions"]) required(config[field], `${field} is required`);
  if (config.temperature !== 0) throw new Error("Decision Explanation Agent temperature must be 0");
  if (!Array.isArray(config.variables) || config.variables.length !== 1 || config.variables[0]?.name !== "decisionContext" || config.variables[0]?.llmVisible !== true) {
    throw new Error("config must declare exactly one LLM-visible decisionContext variable");
  }
  if (!Array.isArray(config.toolBindings) || config.toolBindings.length !== 0) throw new Error("Decision Explanation Agent must not bind tools");
  if (!Array.isArray(config.objectSetIds) || config.objectSetIds.length !== 0) throw new Error("Decision Explanation Agent must not bind implicit ObjectSets");
  if (config.governance?.citationsRequired !== true || config.governance?.approvalRequiredForWrites !== true) throw new Error("citation and write-approval governance must fail closed");
  if (config.publishSettings?.function?.enabled !== false) throw new Error("Decision Explanation Agent Function publication must remain disabled");
}

function equalJson(left, right) { return canonicalJson(left) === canonicalJson(right); }

function canonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  return `{${Object.keys(value).filter((key) => value[key] !== undefined).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
}

async function authenticate(base) {
  const status = await requestJson(base, "/api/v1/auth/status");
  if (status.body?.authenticated === true) return {};
  const username = process.env.PLATFORM_AUTH_ADMIN_USERNAME ?? process.env.PLATFORM_AUTH_DEV_ADMIN_USERNAME ?? "admin";
  const password = process.env.PLATFORM_AUTH_ADMIN_PASSWORD ?? process.env.PLATFORM_AUTH_DEV_ADMIN_PASSWORD;
  if (!password) throw new Error("PLATFORM_AUTH_ADMIN_PASSWORD or PLATFORM_AUTH_DEV_ADMIN_PASSWORD is required");
  const endpoint = status.body?.bootstrapRequired ? "/api/v1/auth/bootstrap" : "/api/v1/auth/login";
  const login = await requestJson(base, endpoint, { method: "POST", body: { usernameOrEmail: username, password, ...(status.body?.bootstrapRequired ? { username, displayName: "Platform Admin" } : {}) } });
  if (!login.ok) throw new Error(`${endpoint} returned HTTP ${login.status}`);
  const setCookies = typeof login.headers.getSetCookie === "function" ? login.headers.getSetCookie() : [login.headers.get("set-cookie")].filter(Boolean);
  const pairs = setCookies.map((value) => value.split(";", 1)[0]).filter(Boolean);
  const csrfCookie = pairs.find((value) => value.startsWith("platform_csrf="));
  if (!pairs.length) throw new Error("authentication response did not set a session cookie");
  return { cookie: pairs.join("; "), csrfToken: csrfCookie ? decodeURIComponent(csrfCookie.slice("platform_csrf=".length)) : undefined };
}

async function requestJson(base, route, options = {}) {
  const response = await fetch(`${base}${route}`, {
    method: options.method ?? "GET",
    headers: {
      Accept: "application/json",
      "X-Requested-With": "XMLHttpRequest",
      ...(options.body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(options.cookie ? { Cookie: options.cookie } : {}),
      ...(options.csrfToken && options.method && options.method !== "GET" ? { "X-Platform-CSRF-Token": options.csrfToken } : {})
    },
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) })
  });
  const text = await response.text();
  let body;
  try { body = text ? JSON.parse(text) : undefined; } catch { body = { raw: text }; }
  return { ok: response.ok, status: response.status, body, headers: response.headers };
}

function parseArgs(values) {
  const parsed = {};
  for (let index = 0; index < values.length; index += 2) {
    const key = values[index]?.replace(/^--/, "");
    const value = values[index + 1];
    if (!key || value === undefined) throw new Error(`invalid argument: ${values[index] ?? ""}`);
    parsed[key] = value;
  }
  return parsed;
}

function required(value, message) {
  if (typeof value !== "string" || !value.trim()) throw new Error(message);
  return value.trim();
}

async function loadDotEnv(filePath) {
  const raw = await readFile(filePath, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
    const [name, ...rest] = trimmed.split("=");
    const key = name.trim();
    if (!key || process.env[key] !== undefined) continue;
    let value = rest.join("=").trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    process.env[key] = value;
  }
}
