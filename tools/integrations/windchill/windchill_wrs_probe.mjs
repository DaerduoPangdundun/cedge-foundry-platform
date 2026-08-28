#!/usr/bin/env node

const DEFAULT_BASE_URL = "http://192.168.200.50";
const DEFAULT_API_ROOT = "/Windchill/servlet/odata";
const DEFAULT_TIMEOUT_MS = 15000;

const config = {
  baseUrl: trimTrailingSlash(envValue(
    "WINDCHILL_BASE_URL",
    "WINDCHILL_URL",
    "PLATFORM_WINDCHILL_SOURCE_BASE_URL",
    "PLATFORM_WINDCHILL_BASE_URL"
  )) ?? DEFAULT_BASE_URL,
  apiRoot: normalizePath(envValue(
    "WINDCHILL_WRS_API_ROOT",
    "PLATFORM_WINDCHILL_WRS_API_ROOT"
  ) ?? DEFAULT_API_ROOT),
  username: envValue(
    "WINDCHILL_USERNAME",
    "PLATFORM_WINDCHILL_SOURCE_USERNAME",
    "PLATFORM_WINDCHILL_USERNAME"
  ),
  password: envValue(
    "WINDCHILL_PASSWORD",
    "PLATFORM_WINDCHILL_SOURCE_PASSWORD",
    "PLATFORM_WINDCHILL_PASSWORD"
  ),
  timeoutMs: positiveInt(envValue("WINDCHILL_TIMEOUT_MS", "PLATFORM_WINDCHILL_SOURCE_TIMEOUT_MS"), DEFAULT_TIMEOUT_MS)
};

const generatedAt = new Date().toISOString();
const checks = [];

checks.push(await probe("windchill.root.anonymous", windchillRootUrl(config), {
  accept: "text/html, */*;q=0.5"
}));

checks.push(await probe("windchill.root.authenticated", windchillRootUrl(config), {
  accept: "text/html, */*;q=0.5",
  authorization: authHeader(config)
}));

checks.push(await probe("windchill.wrs.metadata", windchillUrl(config, "DataAdmin/$metadata"), {
  accept: "application/xml, application/json;q=0.8, */*;q=0.5",
  authorization: authHeader(config)
}));

checks.push(await probe("windchill.wrs.parts", windchillUrl(config, "ProdMgmt/Parts?$top=1"), {
  accept: "application/json, */*;q=0.5",
  authorization: authHeader(config)
}));

const summary = summarize(checks);
const result = {
  ok: summary.ok,
  kind: "windchill_wrs_probe",
  generatedAt,
  target: {
    baseUrl: config.baseUrl,
    apiRoot: config.apiRoot,
    usernameConfigured: Boolean(config.username),
    passwordConfigured: Boolean(config.password),
    timeoutMs: config.timeoutMs
  },
  summary,
  checks
};

console.log(JSON.stringify(result, null, 2));
process.exitCode = result.ok ? 0 : 2;

async function probe(name, url, options) {
  if (options.authorization === undefined && name !== "windchill.root.anonymous") {
    return {
      name,
      url,
      ok: false,
      status: "not_configured",
      diagnosticCode: "windchill.credentials_missing",
      message: "WINDCHILL_USERNAME and WINDCHILL_PASSWORD are required for authenticated Windchill probes."
    };
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), config.timeoutMs);
  try {
    const response = await fetch(url, {
      headers: {
        accept: options.accept,
        ...(options.authorization ? { authorization: options.authorization } : {})
      },
      signal: controller.signal
    });
    const bodyPrefix = await readBodyPrefix(response);
    return {
      name,
      url,
      ok: response.ok,
      status: response.status,
      statusText: response.statusText,
      diagnosticCode: diagnosticCodeForStatus(name, response.status),
      message: messageForStatus(name, response.status, response.statusText),
      contentType: response.headers.get("content-type") ?? undefined,
      bodyPrefix
    };
  } catch (error) {
    return {
      name,
      url,
      ok: false,
      status: error instanceof Error && error.name === "AbortError" ? "timeout" : "request_failed",
      diagnosticCode: error instanceof Error && error.name === "AbortError"
        ? "windchill.connection_timeout"
        : "windchill.connection_failed",
      message: error instanceof Error ? error.message : String(error)
    };
  } finally {
    clearTimeout(timeout);
  }
}

async function readBodyPrefix(response) {
  try {
    const text = await response.text();
    return text.slice(0, 300);
  } catch {
    return undefined;
  }
}

function summarize(items) {
  const rootAuth = items.find((item) => item.name === "windchill.root.authenticated");
  const wrsMetadata = items.find((item) => item.name === "windchill.wrs.metadata");
  const wrsParts = items.find((item) => item.name === "windchill.wrs.parts");
  if (wrsMetadata?.ok && wrsParts?.ok) {
    return {
      ok: true,
      code: "windchill.wrs_ready",
      message: "Windchill WRS/OData metadata and Parts probes are reachable with configured credentials."
    };
  }
  if (rootAuth?.ok && (wrsMetadata?.status === 503 || wrsParts?.status === 503)) {
    return {
      ok: false,
      code: "windchill.wrs_unavailable",
      message: "Windchill HTTP and credentials are usable, but WRS/OData returned 503 Service Unavailable."
    };
  }
  if (rootAuth?.status === 401 || rootAuth?.status === 403 || wrsMetadata?.status === 401 || wrsMetadata?.status === 403) {
    return {
      ok: false,
      code: "windchill.authentication_failed",
      message: "Windchill rejected the configured credentials."
    };
  }
  const failed = items.find((item) => !item.ok && item.name !== "windchill.root.anonymous");
  return {
    ok: false,
    code: failed?.diagnosticCode ?? "windchill.connection_failed",
    message: failed?.message ?? "Windchill WRS probe did not complete successfully."
  };
}

function diagnosticCodeForStatus(name, status) {
  if (status >= 200 && status < 300) return "windchill.ok";
  if (status === 401 || status === 403) return name === "windchill.root.anonymous"
    ? "windchill.authentication_required"
    : "windchill.authentication_failed";
  if (status === 503) return "windchill.wrs_unavailable";
  if (status === 404) return "windchill.endpoint_not_found";
  if (status >= 500) return "windchill.server_error";
  if (status >= 400) return "windchill.request_failed";
  return "windchill.unexpected_status";
}

function messageForStatus(name, status, statusText) {
  if (status >= 200 && status < 300) return `${name} returned HTTP ${status}.`;
  return `${name} returned HTTP ${status}${statusText ? ` ${statusText}` : ""}.`;
}

function windchillUrl(input, path) {
  return `${input.baseUrl}${windchillApiRoot(input)}/${path.replace(/^\/+/, "")}`;
}

function windchillRootUrl(input) {
  return `${input.baseUrl}${input.baseUrl.match(/\/Windchill$/i) ? "" : "/Windchill"}/`;
}

function windchillApiRoot(input) {
  if (input.baseUrl.match(/\/Windchill$/i) && input.apiRoot.match(/^\/Windchill(?:\/|$)/i)) {
    return input.apiRoot.replace(/^\/Windchill/i, "") || "/";
  }
  return input.apiRoot;
}

function authHeader(input) {
  if (!input.username || !input.password) return undefined;
  return `Basic ${Buffer.from(`${input.username}:${input.password}`).toString("base64")}`;
}

function envValue(...names) {
  for (const name of names) {
    const value = process.env[name]?.trim();
    if (value) return value;
  }
  return undefined;
}

function trimTrailingSlash(value) {
  return value?.replace(/\/$/, "");
}

function normalizePath(value) {
  const path = value.trim();
  return path.startsWith("/") ? path.replace(/\/$/, "") : `/${path.replace(/\/$/, "")}`;
}

function positiveInt(value, fallback) {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}
