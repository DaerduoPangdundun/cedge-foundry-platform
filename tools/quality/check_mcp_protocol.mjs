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
  const bearerToken = argValue("bearerToken") ?? envValue(
    "PLATFORM_MCP_BEARER_TOKEN",
    "MCP_API_BEARER_TOKEN",
    "PLATFORM_AUTH_API_KEY"
  );
  if (bearerToken) {
    return {
      headers: { authorization: `Bearer ${bearerToken}` },
      authenticated: true,
      credential: "bearer"
    };
  }

  const status = await requestJson(baseUrl, "/api/v1/auth/status");
  if (!status.ok || !status.body?.requireLogin) {
    return { headers: {}, authenticated: !status.body?.requireLogin, credential: "none" };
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
    headers: { cookie: cookieHeaderFromSetCookie(login.headers) },
    authenticated: true,
    credential: "cookie"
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

async function rpc(baseUrl, query, headers, id, method, params) {
  const browserCsrfHeader = headers.authorization ? {} : { "x-requested-with": "XMLHttpRequest" };
  const response = await requestJson(baseUrl, `/api/v1/mcp/rpc${query}`, {
    method: "POST",
    headers: {
      ...headers,
      "content-type": "application/json",
      ...browserCsrfHeader
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id,
      method,
      ...(params ? { params } : {})
    })
  });
  assertCondition(response.ok, `${method} HTTP request failed`, response);
  assertCondition(response.body?.jsonrpc === "2.0", `${method} did not return JSON-RPC 2.0`, response.body);
  assertCondition(!response.body?.error, `${method} returned JSON-RPC error`, response.body);
  return response.body.result;
}

loadDotEnv(resolve(process.cwd(), ".env"));

const host = envValue("PLATFORM_API_HOST") ?? "127.0.0.1";
const port = envValue("PLATFORM_API_PORT") ?? "8790";
const baseUrl = argValue("baseUrl") ?? `http://${host}:${port}`;
const expectTitle = argValue("expectTitle");
const expectKind = argValue("expectKind");
const callFirstObjectQuery = argValue("callFirstObjectQuery") === "true";

try {
  const auth = await authenticate(baseUrl);
  const headers = auth.headers ?? {};
  const query = scopedQuery();

  const initialize = await rpc(baseUrl, query, headers, 1, "initialize", {
    protocolVersion: "2025-11-25",
    clientInfo: {
      name: "foundry-platform-smoke",
      version: "0.1.0"
    },
    capabilities: {}
  });
  assertCondition(initialize?.capabilities?.tools, "initialize did not advertise tools capability", initialize);

  const listed = await rpc(baseUrl, query, headers, 2, "tools/list");
  const tools = Array.isArray(listed?.tools) ? listed.tools : [];
  assertCondition(tools.length > 0, "tools/list returned no tools", listed);
  assertCondition(!tools.some((tool) => tool.name === "platform.echo"), "platform.echo leaked into default MCP protocol tools/list", tools.map((tool) => tool.name));
  if (expectTitle) {
    assertCondition(
      tools.some((tool) => tool.title === expectTitle && (!expectKind || tool.annotations?.kind === expectKind)),
      `expected MCP protocol tool title was not found: ${expectTitle}`,
      tools.map((tool) => ({
        name: tool.name,
        title: tool.title,
        kind: tool.annotations?.kind
      }))
    );
  }

  if (callFirstObjectQuery) {
    const objectQueryTool = tools.find((tool) => tool.annotations?.kind === "ontology_object_query");
    assertCondition(Boolean(objectQueryTool), "no ontology_object_query tool is available for tools/call smoke", tools);
    const callResult = await rpc(baseUrl, query, headers, 3, "tools/call", {
      name: objectQueryTool.name,
      arguments: {
        limit: 1
      }
    });
    assertCondition(Array.isArray(callResult?.content), "tools/call did not return MCP content", callResult);
    assertCondition(!callResult?.isError, "tools/call returned isError", callResult);
    assertCondition(typeof callResult?.structuredContent?.total === "number", "tools/call did not return structuredContent.total", callResult);
    console.log(`called object query tool: ${objectQueryTool.name}`);
  }

  if (auth.credential === "cookie") {
    await requestJson(baseUrl, "/api/v1/auth/logout", {
      method: "POST",
      headers: {
        ...headers,
        "x-requested-with": "XMLHttpRequest"
      }
    });
  }

  console.log("MCP protocol check passed");
  console.log(`baseUrl=${baseUrl}`);
  console.log(`protocolVersion=${initialize.protocolVersion}`);
  console.log(`tools=${tools.length}`);
  if (expectTitle) console.log(`expected title found: ${expectTitle}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
