#!/usr/bin/env node

import { readFile } from "node:fs/promises";
import process from "node:process";

await loadDotEnv();

const args = parseArgs(process.argv.slice(2));
const objectSetId = required(args["object-set"], "--object-set is required");
const projectId = required(args.project, "--project is required");
const apiBase = (args.api ?? process.env.PLATFORM_API_BASE_URL ?? "http://127.0.0.1:8790").replace(/\/+$/, "");
const apply = args.apply === "true";
const session = await authenticate(apiBase);
const readScope = new URLSearchParams({
  projectId,
  ...(args.resource ? { resourceId: args.resource } : {}),
  ...(args["resource-type"] ? { resourceType: args["resource-type"] } : {}),
  objectIdsLimit: "100"
});
const before = await requestJson(apiBase, `/api/v1/object-sets/saved/${encodeURIComponent(objectSetId)}?${readScope}`, {
  cookie: session.cookie
});
if (!before.ok) throw new Error(`saved ObjectSet lookup returned HTTP ${before.status}: ${JSON.stringify(before.body)}`);
const saved = before.body?.objectSet;
if (!saved?.query || saved.projectId !== projectId) {
  throw new Error("saved ObjectSet is missing its persisted query or does not belong to the requested project");
}

const queryScope = new URLSearchParams({
  projectId,
  ...(saved.query.resourceId ? { resourceId: saved.query.resourceId } : {}),
  ...(saved.query.resourceType ? { resourceType: saved.query.resourceType } : {})
});
const current = await requestJson(apiBase, `/api/v1/object-sets/query?${queryScope}`, {
  method: "POST",
  cookie: session.cookie,
  csrfToken: session.csrfToken,
  body: saved.query
});
if (!current.ok) throw new Error(`current ObjectSet query returned HTTP ${current.status}: ${JSON.stringify(current.body)}`);
if ((current.body?.total ?? 0) === 0 && args["allow-empty"] !== "true") {
  throw new Error("current ObjectSet query is empty; refusing to replace saved membership without --allow-empty true");
}

let refreshed;
if (apply) {
  const savedScope = new URLSearchParams({
    projectId,
    ...(saved.resourceId ? { resourceId: saved.resourceId } : {}),
    ...(saved.resourceType ? { resourceType: saved.resourceType } : {})
  });
  refreshed = await requestJson(apiBase, `/api/v1/object-sets/save?${savedScope}`, {
    method: "POST",
    cookie: session.cookie,
    csrfToken: session.csrfToken,
    body: {
      objectSetId: saved.objectSetId,
      name: saved.name,
      description: saved.description,
      projectId: saved.projectId,
      resourceId: saved.resourceId,
      resourceType: saved.resourceType,
      securityPolicyId: saved.securityPolicyId,
      query: saved.query
    }
  });
  if (!refreshed.ok) throw new Error(`saved ObjectSet refresh returned HTTP ${refreshed.status}: ${JSON.stringify(refreshed.body)}`);
}

console.log(JSON.stringify({
  ok: true,
  kind: "platform_saved_object_set_refresh",
  mode: apply ? "applied" : "dry_run",
  objectSetId,
  projectId,
  before: membershipSummary(before.body),
  current: membershipSummary(current.body),
  ...(refreshed ? { after: membershipSummary(refreshed.body) } : {})
}, null, 2));

function membershipSummary(value) {
  const objectSet = value?.objectSet ?? value;
  return {
    objectSetId: objectSet?.objectSetId,
    objectTypeId: objectSet?.objectTypeId,
    total: objectSet?.total ?? 0,
    returned: value?.records?.length ?? objectSet?.records?.length ?? 0,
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
  if (!value?.trim()) throw new Error(message);
  return value.trim();
}
