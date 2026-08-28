#!/usr/bin/env node

import { readFile } from "node:fs/promises";

const apiBase = (process.env.PLATFORM_API_BASE_URL ?? "http://127.0.0.1:8790").replace(/\/+$/, "");
const limit = Math.min(200, Math.max(1, Number.parseInt(valueAfter("--limit") ?? "30", 10) || 30));
let cookie = "";
let csrfToken = "";

function valueAfter(flag) {
  const index = process.argv.indexOf(flag);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

async function loadDotEnv() {
  let content;
  try {
    content = await readFile(new URL("../../.env", import.meta.url), "utf8");
  } catch {
    return;
  }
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

function captureCookies(headers) {
  const values = typeof headers.getSetCookie === "function"
    ? headers.getSetCookie()
    : [headers.get("set-cookie")].filter(Boolean);
  const pairs = values.map((value) => value.split(";", 1)[0]).filter(Boolean);
  if (!pairs.length) return;
  cookie = pairs.join("; ");
  const csrf = pairs.find((value) => value.startsWith("platform_csrf="));
  if (csrf) csrfToken = decodeURIComponent(csrf.slice("platform_csrf=".length));
}

async function requestJson(path, options = {}) {
  const method = options.method ?? "GET";
  const response = await fetch(`${apiBase}${path}`, {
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
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`${method} ${path} returned HTTP ${response.status}: ${body.error ?? "request failed"}`);
  captureCookies(response.headers);
  return body;
}

function mebibytes(bytes) {
  return Math.round((bytes / 1_048_576) * 10) / 10;
}

function compactSample(sample) {
  return {
    sampledAt: sample.sampledAt,
    uptimeSeconds: Math.round(sample.uptimeSeconds),
    rssMiB: mebibytes(sample.rssBytes),
    heapUsedMiB: mebibytes(sample.heapUsedBytes),
    heapTotalMiB: mebibytes(sample.heapTotalBytes),
    externalMiB: mebibytes(sample.externalBytes),
    arrayBuffersMiB: mebibytes(sample.arrayBuffersBytes),
    eventLoopLagMs: sample.eventLoopLagMs
  };
}

function compactRequest(request) {
  return {
    requestId: request.requestId,
    method: request.method,
    pathname: request.pathname,
    startedAt: request.startedAt,
    durationMs: request.durationMs,
    ...(request.statusCode === undefined ? {} : { statusCode: request.statusCode }),
    ...(request.rssDeltaBytes === undefined ? {} : { rssDeltaMiB: mebibytes(request.rssDeltaBytes) }),
    ...(request.heapUsedDeltaBytes === undefined ? {} : { heapUsedDeltaMiB: mebibytes(request.heapUsedDeltaBytes) })
  };
}

await loadDotEnv();
const status = await requestJson("/api/v1/auth/status");
if (status.requireLogin) {
  const username = process.env.PLATFORM_AUTH_ADMIN_USERNAME ?? process.env.PLATFORM_AUTH_DEV_ADMIN_USERNAME ?? "admin";
  const password = process.env.PLATFORM_AUTH_ADMIN_PASSWORD ?? process.env.PLATFORM_AUTH_DEV_ADMIN_PASSWORD;
  if (!password) throw new Error("A local platform admin password is required in .env.");
  const endpoint = status.bootstrapRequired ? "/api/v1/auth/bootstrap" : "/api/v1/auth/login";
  await requestJson(endpoint, {
    method: "POST",
    body: status.bootstrapRequired
      ? { username, displayName: "Platform Admin", password }
      : { usernameOrEmail: username, password }
  });
}

try {
  const diagnostics = await requestJson(`/api/v1/runtime/diagnostics?limit=${limit}`);
  process.stdout.write(`${JSON.stringify({
    ok: true,
    status: diagnostics.status,
    generatedAt: diagnostics.generatedAt,
    current: compactSample(diagnostics.current),
    samples: diagnostics.samples.map(compactSample),
    requestContext: {
      activeRequests: (diagnostics.requestContext?.activeRequests ?? []).map(compactRequest),
      recentHighCostRequests: (diagnostics.requestContext?.recentHighCostRequests ?? []).map(compactRequest)
    }
  }, null, 2)}\n`);
} finally {
  if (cookie) await requestJson("/api/v1/auth/logout", { method: "POST" }).catch(() => undefined);
}
