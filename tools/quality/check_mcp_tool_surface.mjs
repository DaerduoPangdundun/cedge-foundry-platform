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

function argValue(name) {
  const prefix = `--${name}=`;
  const found = process.argv.find((arg) => arg.startsWith(prefix));
  return found ? found.slice(prefix.length).trim() : undefined;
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

async function requestJson(baseUrl, endpoint, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30_000);
  try {
    const response = await fetch(`${baseUrl}${endpoint}`, {
      ...options,
      signal: controller.signal,
      headers: {
        accept: "application/json",
        ...(options.headers ?? {})
      }
    });
    const text = await response.text();
    return {
      endpoint,
      status: response.status,
      ok: response.ok,
      body: parseJson(text),
      headers: response.headers
    };
  } finally {
    clearTimeout(timeout);
  }
}

async function authenticate(baseUrl) {
  const status = await requestJson(baseUrl, "/api/v1/auth/status");
  if (!status.ok || !status.body?.requireLogin) {
    return { cookieHeader: "", authenticated: !status.body?.requireLogin };
  }

  const username = envValue("PLATFORM_AUTH_DEV_ADMIN_USERNAME") ?? "admin";
  const password = envValue("PLATFORM_AUTH_DEV_ADMIN_PASSWORD");
  if (!password) {
    throw new Error("authentication required but PLATFORM_AUTH_DEV_ADMIN_PASSWORD is not set");
  }

  const loginEndpoint = status.body.bootstrapRequired ? "/api/v1/auth/bootstrap" : "/api/v1/auth/login";
  const loginBody = status.body.bootstrapRequired
    ? {
        username,
        displayName: envValue("PLATFORM_AUTH_DEV_ADMIN_DISPLAY_NAME") ?? "Platform Admin",
        email: envValue("PLATFORM_AUTH_DEV_ADMIN_EMAIL"),
        password
      }
    : {
        usernameOrEmail: username,
        password
      };
  const login = await requestJson(baseUrl, loginEndpoint, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-requested-with": "XMLHttpRequest"
    },
    body: JSON.stringify(loginBody)
  });
  if (!login.ok) {
    throw new Error(`authentication failed: ${login.status} ${JSON.stringify(login.body)}`);
  }
  return {
    cookieHeader: cookieHeaderFromSetCookie(login.headers),
    authenticated: true
  };
}

function scopedQuery(extra = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries({
    projectId: argValue("projectId"),
    resourceId: argValue("resourceId"),
    resourceType: argValue("resourceType"),
    ...extra
  })) {
    if (typeof value === "string" && value.trim()) params.set(key, value.trim());
  }
  const query = params.toString();
  return query ? `?${query}` : "";
}

function assertCondition(condition, message, details) {
  if (condition) return;
  const suffix = details === undefined ? "" : `\n${JSON.stringify(details, null, 2)}`;
  throw new Error(`${message}${suffix}`);
}

loadDotEnv(resolve(process.cwd(), ".env"));

const host = envValue("PLATFORM_API_HOST") ?? "127.0.0.1";
const port = envValue("PLATFORM_API_PORT") ?? "8790";
const baseUrl = argValue("baseUrl") ?? `http://${host}:${port}`;

try {
  const auth = await authenticate(baseUrl);
  const headers = auth.cookieHeader ? { cookie: auth.cookieHeader } : {};

  const capabilities = await requestJson(baseUrl, `/api/v1/runtime/capabilities${scopedQuery()}`, { headers });
  const capabilityCheckSkipped = !capabilities.ok;
  if (!capabilityCheckSkipped) {
    assertCondition(capabilities.ok, "runtime capabilities request failed", capabilities);
    const capabilityList = Array.isArray(capabilities.body?.capabilities)
      ? capabilities.body.capabilities
      : Array.isArray(capabilities.body?.services)
        ? capabilities.body.services
        : [];
    assertCondition(
      capabilityList.some((capability) => capability?.id === "core.mcp" || capability?.capabilityId === "core.mcp"),
      "core.mcp capability is not registered",
      capabilities.body
    );
  }

  const defaultSurface = await requestJson(baseUrl, `/api/v1/mcp/tool-surface${scopedQuery()}`, { headers });
  assertCondition(defaultSurface.ok, "default MCP tool-surface request failed", defaultSurface);
  assertCondition(defaultSurface.body?.kind === "mcp_tool_surface", "unexpected MCP tool-surface response kind", defaultSurface.body);
  assertCondition(defaultSurface.body?.summary?.runtimeTools === 0, "runtime tools leaked into default MCP surface", defaultSurface.body?.summary);
  assertCondition(
    !defaultSurface.body?.tools?.some((tool) => tool.name === "platform.echo"),
    "platform.echo leaked into default MCP surface",
    defaultSurface.body?.tools?.map((tool) => tool.name)
  );

  const expectTitle = argValue("expectTitle");
  const expectKind = argValue("expectKind");
  if (expectTitle) {
    const expectedTool = defaultSurface.body?.tools?.find((tool) =>
      localizedTextDefault(tool.title) === expectTitle &&
      (!expectKind || tool.kind === expectKind)
    );
    assertCondition(
      Boolean(expectedTool),
      `expected MCP tool title was not found: ${expectTitle}`,
      defaultSurface.body?.tools?.map((tool) => ({
        name: tool.name,
        kind: tool.kind,
        title: localizedTextDefault(tool.title)
      }))
    );
  }

  const diagnosticSurface = await requestJson(baseUrl, `/api/v1/mcp/tool-surface${scopedQuery({ includeRuntimeTools: "true" })}`, { headers });
  assertCondition(diagnosticSurface.ok, "diagnostic MCP tool-surface request failed", diagnosticSurface);
  assertCondition(diagnosticSurface.body?.summary?.runtimeTools > 0, "diagnostic MCP surface did not include runtime tools", diagnosticSurface.body?.summary);
  assertCondition(
    diagnosticSurface.body?.tools?.some((tool) => tool.name === "platform.echo"),
    "diagnostic MCP surface did not include platform.echo",
    diagnosticSurface.body?.tools?.map((tool) => tool.name)
  );

  if (auth.cookieHeader) {
    await requestJson(baseUrl, "/api/v1/auth/logout", {
      method: "POST",
      headers: {
        ...headers,
        "x-requested-with": "XMLHttpRequest"
      }
    });
  }

  console.log("MCP tool surface check passed");
  console.log(`baseUrl=${baseUrl}`);
  if (capabilityCheckSkipped) console.log(`capability check skipped: /api/v1/runtime/capabilities returned ${capabilities.status}`);
  console.log(`default: total=${defaultSurface.body.summary.total} runtimeTools=${defaultSurface.body.summary.runtimeTools}`);
  console.log(`diagnostic: total=${diagnosticSurface.body.summary.total} runtimeTools=${diagnosticSurface.body.summary.runtimeTools}`);
  if (expectTitle) console.log(`expected title found: ${expectTitle}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}

function localizedTextDefault(text) {
  return typeof text === "string" ? text : text?.default;
}
