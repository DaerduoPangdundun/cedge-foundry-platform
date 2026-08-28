#!/usr/bin/env node

import { readFile } from "node:fs/promises";
import process from "node:process";

await loadDotEnv();

const args = parseArgs(process.argv.slice(2));
const configPath = required(args.config, "--config is required");
const config = JSON.parse(await readFile(configPath, "utf8"));
validateConfig(config);

const apiBase = (args.api ?? process.env.PLATFORM_API_BASE_URL ?? "http://127.0.0.1:8790").replace(/\/+$/, "");
const apply = args.apply === "true";
const session = await authenticate(apiBase);
const queryScope = new URLSearchParams({
  projectId: config.projectId,
  ...(config.query.resourceId ? { resourceId: config.query.resourceId } : {}),
  ...(config.query.resourceType ? { resourceType: config.query.resourceType } : {})
});
const current = await requestJson(apiBase, `/api/v1/object-sets/query?${queryScope}`, {
  method: "POST",
  cookie: session.cookie,
  csrfToken: session.csrfToken,
  body: config.query
});
if (!current.ok) throw new Error(`ObjectSet query returned HTTP ${current.status}: ${JSON.stringify(current.body)}`);
if ((current.body?.total ?? 0) === 0) throw new Error("ObjectSet query is empty; refusing to create a governed saved set.");

let saved;
let alreadyCurrent = false;
if (apply) {
  const saveScope = new URLSearchParams({
    projectId: config.projectId,
    ...(config.resourceId ? { resourceId: config.resourceId } : {}),
    ...(config.resourceType ? { resourceType: config.resourceType } : {})
  });
  const existing = await requestJson(
    apiBase,
    `/api/v1/object-sets/saved/${encodeURIComponent(config.objectSetId)}?${saveScope}`,
    { cookie: session.cookie }
  );
  if (existing.ok && savedContractFailures(existing.body?.objectSet, config).length === 0) {
    alreadyCurrent = true;
    saved = existing;
  } else {
    if (existing.status !== 404 && !existing.ok) {
      throw new Error(`ObjectSet lookup returned HTTP ${existing.status}: ${JSON.stringify(existing.body)}`);
    }
    saved = await requestJson(apiBase, `/api/v1/object-sets/save?${saveScope}`, {
      method: "POST",
      cookie: session.cookie,
      csrfToken: session.csrfToken,
      body: {
        objectSetId: config.objectSetId,
        name: config.name,
        description: config.description,
        securityPolicyId: config.securityPolicyId,
        projectId: config.projectId,
        resourceId: config.resourceId,
        resourceType: config.resourceType,
        query: config.query
      }
    });
    if (!saved.ok) throw new Error(`ObjectSet save returned HTTP ${saved.status}: ${JSON.stringify(saved.body)}`);
    assertSavedContract(saved.body?.objectSet, config);
  }
}

console.log(JSON.stringify({
  ok: true,
  kind: "platform_governed_saved_object_set_deployment",
  mode: apply ? (alreadyCurrent ? "already_current" : "applied") : "dry_run",
  configPath,
  objectSetId: config.objectSetId,
  projectId: config.projectId,
  current: membershipSummary(current.body),
  ...(saved ? { saved: membershipSummary(saved.body) } : {})
}, null, 2));

function validateConfig(value) {
  if (value?.schemaVersion !== "platform.governed-saved-object-set/v1") {
    throw new Error("config schemaVersion must be platform.governed-saved-object-set/v1");
  }
  for (const field of ["objectSetId", "name", "description", "securityPolicyId", "projectId", "resourceId", "resourceType"]) {
    required(value[field], `config.${field} is required`);
  }
  if (!value.query || typeof value.query !== "object") throw new Error("config.query is required");
  if (value.query.projectId !== value.projectId) throw new Error("config.query.projectId must match config.projectId");
  if (value.query.resourceId !== value.resourceId || value.query.resourceType !== value.resourceType) {
    throw new Error("config query scope must match the governed ObjectSet resource scope");
  }
  required(value.query.objectTypeId, "config.query.objectTypeId is required");
  if (!Number.isInteger(value.expectedTotal) || value.expectedTotal <= 0) {
    throw new Error("config.expectedTotal must be a positive integer");
  }
  if (!Array.isArray(value.expectedProviderIds) || value.expectedProviderIds.length === 0) {
    throw new Error("config.expectedProviderIds must contain at least one provider id");
  }
}

function assertSavedContract(objectSet, expected) {
  if (!objectSet) throw new Error("ObjectSet save did not return an objectSet");
  const failures = savedContractFailures(objectSet, expected);
  if (failures.length) throw new Error(`saved ObjectSet contract mismatch: ${failures.join(", ")}`);
}

function savedContractFailures(objectSet, expected) {
  if (!objectSet) return ["missing objectSet"];
  const providerIds = [...(objectSet.lineage?.providerIds ?? [])].sort();
  const expectedProviders = [...expected.expectedProviderIds].sort();
  return [
    objectSet.objectSetId !== expected.objectSetId ? `id=${objectSet.objectSetId}` : "",
    objectSet.objectTypeId !== expected.query.objectTypeId ? `objectType=${objectSet.objectTypeId}` : "",
    objectSet.total !== expected.expectedTotal ? `total=${objectSet.total}` : "",
    objectSet.objectIdsTotal !== expected.expectedTotal ? `objectIdsTotal=${objectSet.objectIdsTotal}` : "",
    objectSet.objectIdsTotalMode !== "exact" ? `totalMode=${objectSet.objectIdsTotalMode}` : "",
    JSON.stringify(providerIds) !== JSON.stringify(expectedProviders) ? `providers=${JSON.stringify(providerIds)}` : ""
  ].filter(Boolean);
}

function membershipSummary(body) {
  const objectSet = body?.objectSet ?? body;
  return {
    objectSetId: objectSet?.objectSetId,
    objectTypeId: objectSet?.objectTypeId,
    total: objectSet?.total,
    returned: objectSet?.returned ?? body?.records?.length,
    objectIdsTotal: objectSet?.objectIdsTotal,
    objectIdsTotalMode: objectSet?.objectIdsTotalMode,
    membershipVersion: objectSet?.membershipVersion,
    providerIds: objectSet?.lineage?.providerIds ?? []
  };
}

async function authenticate(base) {
  const status = await requestJson(base, "/api/v1/auth/status");
  if (!status.body?.requireLogin) return { cookie: "", csrfToken: "" };
  const username = process.env.PLATFORM_AUTH_ADMIN_USERNAME
    ?? process.env.PLATFORM_AUTH_DEV_ADMIN_USERNAME
    ?? "admin";
  const password = process.env.PLATFORM_AUTH_ADMIN_PASSWORD
    ?? process.env.PLATFORM_AUTH_DEV_ADMIN_PASSWORD;
  if (!password) throw new Error("A local platform admin password is required in .env.");
  const endpoint = status.body.bootstrapRequired ? "/api/v1/auth/bootstrap" : "/api/v1/auth/login";
  const body = status.body.bootstrapRequired
    ? { username, displayName: "Platform Admin", password }
    : { usernameOrEmail: username, password };
  const response = await requestJson(base, endpoint, { method: "POST", body });
  if (!response.ok) throw new Error(`authentication returned HTTP ${response.status}`);
  const cookies = typeof response.headers.getSetCookie === "function"
    ? response.headers.getSetCookie()
    : [response.headers.get("set-cookie")].filter(Boolean);
  const pairs = cookies.map((value) => value.split(";", 1)[0]).filter(Boolean);
  const csrf = pairs.find((value) => value.startsWith("platform_csrf="));
  return {
    cookie: pairs.join("; "),
    csrfToken: csrf ? decodeURIComponent(csrf.slice("platform_csrf=".length)) : ""
  };
}

async function requestJson(base, route, options = {}) {
  const method = options.method ?? "GET";
  const response = await fetch(`${base}${route}`, {
    method,
    headers: {
      Accept: "application/json",
      "X-Requested-With": "XMLHttpRequest",
      ...(options.body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(options.cookie ? { Cookie: options.cookie } : {}),
      ...(options.csrfToken && method !== "GET" ? { "X-Platform-CSRF-Token": options.csrfToken } : {})
    },
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) })
  });
  const text = await response.text();
  let body;
  try { body = text ? JSON.parse(text) : {}; } catch { body = { error: "non-JSON response" }; }
  return { ok: response.ok, status: response.status, body, headers: response.headers };
}

async function loadDotEnv() {
  let content = "";
  try { content = await readFile(new URL("../../.env", import.meta.url), "utf8"); } catch { return; }
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator <= 0) continue;
    const key = line.slice(0, separator).trim();
    if (process.env[key] !== undefined) continue;
    let value = line.slice(separator + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    process.env[key] = value;
  }
}

function parseArgs(values) {
  const parsed = {};
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index];
    if (!value?.startsWith("--")) continue;
    parsed[value.slice(2)] = values[index + 1]?.startsWith("--") ? "true" : values[++index] ?? "true";
  }
  return parsed;
}

function required(value, message) {
  if (typeof value !== "string" || !value.trim()) throw new Error(message);
  return value.trim();
}
