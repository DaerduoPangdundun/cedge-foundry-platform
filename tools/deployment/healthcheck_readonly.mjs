import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

function loadDotEnv(path) {
  if (!existsSync(path)) return;

  const raw = readFileSync(path, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const separator = trimmed.indexOf("=");
    if (separator === -1) continue;
    const key = trimmed.slice(0, separator).trim();
    let value = trimmed.slice(separator + 1).trim();
    if ((value.startsWith("\"") && value.endsWith("\"")) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    process.env[key] ??= value;
  }
}

function envValue(...names) {
  for (const name of names) {
    const value = process.env[name];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return undefined;
}

function parseJson(text) {
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return text;
  }
}

function cookieHeaderFromSetCookie(headers) {
  const rawCookies = typeof headers.getSetCookie === "function"
    ? headers.getSetCookie()
    : [headers.get("set-cookie")].filter(Boolean);
  return rawCookies
    .map((cookie) => cookie.split(";")[0]?.trim())
    .filter(Boolean)
    .join("; ");
}

async function requestStatus(url, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30_000);
  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: {
        accept: "application/json",
        ...(options.headers ?? {})
      }
    });
    const text = await response.text();
    const body = parseJson(text);
    return {
      endpoint: new URL(url).pathname,
      status: response.status,
      ok: response.ok,
      body,
      headers: response.headers
    };
  } finally {
    clearTimeout(timeout);
  }
}

async function authenticate(baseUrl) {
  const status = await requestStatus(`${baseUrl}/api/v1/auth/status`);
  if (!status.ok || !status.body?.requireLogin) {
    return {
      status,
      authenticated: !status.body?.requireLogin,
      cookieHeader: ""
    };
  }

  const username = envValue("PLATFORM_AUTH_DEV_ADMIN_USERNAME", "PLATFORM_AUTH_DEV_ADMIN_USERNAME") ?? "admin";
  const password = envValue("PLATFORM_AUTH_DEV_ADMIN_PASSWORD", "PLATFORM_AUTH_DEV_ADMIN_PASSWORD");
  if (!password) {
    return {
      status,
      authenticated: false,
      cookieHeader: "",
      error: "authentication required but PLATFORM_AUTH_DEV_ADMIN_PASSWORD is not set"
    };
  }

  const loginEndpoint = status.body.bootstrapRequired ? "/api/v1/auth/bootstrap" : "/api/v1/auth/login";
  const loginBody = status.body.bootstrapRequired
    ? {
        username,
        displayName: envValue("PLATFORM_AUTH_DEV_ADMIN_DISPLAY_NAME", "PLATFORM_AUTH_DEV_ADMIN_DISPLAY_NAME") ?? "Platform Admin",
        email: envValue("PLATFORM_AUTH_DEV_ADMIN_EMAIL", "PLATFORM_AUTH_DEV_ADMIN_EMAIL"),
        password
      }
    : {
        usernameOrEmail: username,
        password
      };
  const login = await requestStatus(`${baseUrl}${loginEndpoint}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-requested-with": "XMLHttpRequest"
    },
    body: JSON.stringify(loginBody)
  });
  return {
    status,
    login,
    authenticated: login.ok,
    cookieHeader: login.ok ? cookieHeaderFromSetCookie(login.headers) : "",
    error: login.ok ? undefined : `authentication failed with ${login.status}`
  };
}

loadDotEnv(resolve(process.cwd(), ".env"));

const port = process.env.PLATFORM_API_PORT || process.env.PLATFORM_API_PORT || "8790";
const host = process.env.PLATFORM_API_HOST || process.env.PLATFORM_API_HOST || "127.0.0.1";
const baseUrl = `http://${host}:${port}`;
const baseEndpoints = [
  "/api/health",
  "/api/v1/runtime",
  "/api/v1/projects",
  "/api/v1/toolboxes"
];

try {
  const auth = await authenticate(baseUrl);
  const cookieHeaders = auth.cookieHeader
    ? { cookie: auth.cookieHeader }
    : {};
  const checks = [];
  for (const endpoint of baseEndpoints) {
    checks.push(await requestStatus(`${baseUrl}${endpoint}`, { headers: cookieHeaders }));
  }
  const projectsCheck = checks.find((check) => check.endpoint === "/api/v1/projects");
  const healthcheckProjectId = envValue("PLATFORM_HEALTHCHECK_PROJECT_ID")
    ?? firstProjectId(projectsCheck?.body);
  if (healthcheckProjectId) {
    checks.push(await requestStatus(
      `${baseUrl}/api/v1/runtime/capabilities?projectId=${encodeURIComponent(healthcheckProjectId)}`,
      { headers: cookieHeaders }
    ));
  } else {
    checks.push({
      endpoint: "/api/v1/runtime/capabilities",
      status: 0,
      ok: false,
      body: { error: "runtime capabilities check requires at least one project or PLATFORM_HEALTHCHECK_PROJECT_ID" }
    });
  }
  if (auth.cookieHeader) {
    await requestStatus(`${baseUrl}/api/v1/auth/logout`, {
      method: "POST",
      headers: cookieHeaders
    });
  }
  const failed = checks.filter((check) => !check.ok);
  if (auth.error) {
    failed.push({
      endpoint: auth.login?.endpoint ?? auth.status.endpoint,
      status: auth.login?.status ?? auth.status.status,
      ok: false,
      body: {
        error: auth.error,
        status: auth.status.body
      }
    });
  }
  console.log(JSON.stringify({
    ok: failed.length === 0,
    baseUrl,
    mode: "readonly",
    auth: {
      required: Boolean(auth.status.body?.requireLogin),
      authenticated: auth.authenticated,
      bootstrapRequired: Boolean(auth.status.body?.bootstrapRequired)
    },
    generatedAt: new Date().toISOString(),
    checks: checks.map((check) => ({
      endpoint: check.endpoint,
      status: check.status,
      ok: check.ok,
      kind: check.body && typeof check.body === "object" ? check.body.kind ?? null : null
    })),
    failures: failed.map((check) => ({
      endpoint: check.endpoint,
      status: check.status,
      body: check.body
    }))
  }, null, 2));
  if (failed.length) process.exitCode = 1;
} catch (error) {
  console.error(JSON.stringify({
    ok: false,
    baseUrl,
    mode: "readonly",
    error: error instanceof Error ? error.message : String(error)
  }, null, 2));
  process.exitCode = 1;
}

function firstProjectId(body) {
  if (!body || typeof body !== "object" || !Array.isArray(body.projects)) return undefined;
  for (const project of body.projects) {
    if (project && typeof project === "object" && typeof project.projectId === "string" && project.projectId.trim()) {
      return project.projectId.trim();
    }
  }
  return undefined;
}
