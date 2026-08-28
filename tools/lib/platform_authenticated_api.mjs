import { readFile } from "node:fs/promises";
import process from "node:process";

export async function loadPlatformDotEnv(filePath) {
  const raw = await readFile(filePath, "utf8");
  for (const line of raw.split(/\r?\n/u)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
    const separator = trimmed.indexOf("=");
    const key = trimmed.slice(0, separator).trim();
    let value = trimmed.slice(separator + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    if (key && process.env[key] === undefined) process.env[key] = value;
  }
}

export async function createPlatformAuthenticatedSession(baseValue) {
  const base = requiredBase(baseValue);
  const status = await platformRequestJson(base, "/api/v1/auth/status");
  if (status.body?.authenticated === true || status.body?.requireLogin === false) {
    return { base, cookie: "", csrfToken: "" };
  }
  const username = process.env.PLATFORM_AUTH_ADMIN_USERNAME ?? process.env.PLATFORM_AUTH_DEV_ADMIN_USERNAME ?? "admin";
  const password = process.env.PLATFORM_AUTH_ADMIN_PASSWORD ?? process.env.PLATFORM_AUTH_DEV_ADMIN_PASSWORD;
  const organizationId = process.env.PLATFORM_AUTH_ADMIN_ORGANIZATION_ID ?? "platform";
  const spaceId = process.env.PLATFORM_AUTH_ADMIN_SPACE_ID ?? "platform-default";
  if (!password) throw new Error("PLATFORM_AUTH_ADMIN_PASSWORD or PLATFORM_AUTH_DEV_ADMIN_PASSWORD is required");
  const endpoint = status.body?.bootstrapRequired ? "/api/v1/auth/bootstrap" : "/api/v1/auth/login";
  const login = await platformRequestJson(base, endpoint, {
    method: "POST",
    headers: {
      Origin: base,
      "Sec-Fetch-Site": "same-origin"
    },
    body: {
      organizationId,
      spaceId,
      usernameOrEmail: username,
      password,
      ...(status.body?.bootstrapRequired ? { username, displayName: process.env.PLATFORM_AUTH_DEV_ADMIN_DISPLAY_NAME ?? "Platform Admin" } : {})
    }
  });
  if (!login.ok) throw new Error(`${endpoint} returned HTTP ${login.status}: ${JSON.stringify(login.body)}`);
  const setCookies = typeof login.headers.getSetCookie === "function" ? login.headers.getSetCookie() : [login.headers.get("set-cookie")].filter(Boolean);
  const pairs = setCookies.map((value) => value.split(";", 1)[0]).filter(Boolean);
  if (!pairs.length) throw new Error("authentication response did not set a session cookie");
  const csrfCookie = pairs.find((value) => value.startsWith("platform_csrf="));
  return {
    base,
    cookie: pairs.join("; "),
    csrfToken: csrfCookie ? decodeURIComponent(csrfCookie.slice("platform_csrf=".length)) : ""
  };
}

export function createPlatformApiKeySession(baseValue, apiKeyValue) {
  const apiKey = typeof apiKeyValue === "string" ? apiKeyValue.trim() : "";
  if (!apiKey) throw new Error("platform service-account API key is required");
  return { base: requiredBase(baseValue), cookie: "", csrfToken: "", authorization: `Bearer ${apiKey}` };
}

export async function platformSessionRequestJson(session, route, options = {}) {
  return platformRequestJson(session.base, route, {
    ...options,
    cookie: session.cookie,
    csrfToken: session.csrfToken,
    authorization: session.authorization
  });
}

export async function platformSessionRequest(session, route, options = {}) {
  const method = options.method ?? "GET";
  return fetch(`${requiredBase(session.base)}${route}`, {
    method,
    headers: {
      ...(options.accept ? { Accept: options.accept } : {}),
      "X-Requested-With": "XMLHttpRequest",
      ...(options.body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(session.cookie ? { Cookie: session.cookie } : {}),
      ...(session.csrfToken && method !== "GET" ? { "X-Platform-CSRF-Token": session.csrfToken } : {}),
      ...(session.authorization ? { Authorization: session.authorization } : {}),
      ...(options.headers ?? {})
    },
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    redirect: "error"
  });
}

export async function platformRequestJson(base, route, options = {}) {
  const method = options.method ?? "GET";
  const response = await fetch(`${requiredBase(base)}${route}`, {
    method,
    headers: {
      Accept: "application/json",
      "X-Requested-With": "XMLHttpRequest",
      ...(options.body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(options.cookie ? { Cookie: options.cookie } : {}),
      ...(options.csrfToken && method !== "GET" ? { "X-Platform-CSRF-Token": options.csrfToken } : {}),
      ...(options.authorization ? { Authorization: options.authorization } : {}),
      ...(options.headers ?? {})
    },
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) })
  });
  const text = await response.text();
  let body;
  try { body = text ? JSON.parse(text) : undefined; } catch { body = { raw: text }; }
  return { ok: response.ok, status: response.status, body, headers: response.headers };
}

function requiredBase(value) {
  if (typeof value !== "string" || !/^https?:\/\/[^/]+/u.test(value.trim())) throw new Error("platform API base URL is invalid");
  return value.trim().replace(/\/+$/, "");
}
