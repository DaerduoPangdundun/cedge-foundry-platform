#!/usr/bin/env node

const baseUrl = normalizeBaseUrl(process.env.CODEBEAMER_BASE_URL ?? process.env.CB_BASE_URL ?? "http://127.0.0.1:8080/cb");
const apiRoot = normalizeApiRoot(process.env.CODEBEAMER_API_ROOT ?? process.env.CB_API_ROOT ?? "/api/v3");
const username = requiredEnvironment("CODEBEAMER_USERNAME", "CB_USERNAME");
const password = requiredEnvironment("CODEBEAMER_PASSWORD", "CB_PASSWORD");
const timeoutMs = positiveInt(process.env.CODEBEAMER_TIMEOUT_MS, 15000);

const result = {
  ok: false,
  baseUrl,
  apiRoot,
  username,
  generatedAt: new Date().toISOString(),
  checks: {}
};

try {
  result.checks.anonymousProjects = await restProbe("/projects?pageSize=1", {});
  result.checks.basicUsersSelf = await restProbe("/users/self", {
    authorization: basicAuth(username, password)
  });
  result.checks.basicProjects = await restProbe("/projects?pageSize=5", {
    authorization: basicAuth(username, password)
  });
  result.checks.formLogin = await formLoginProbe();

  const authenticated = [
    result.checks.basicUsersSelf,
    result.checks.basicProjects,
    result.checks.formLogin?.projects
  ].some((check) => check?.authenticated === true);
  result.ok = authenticated;
  console.log(JSON.stringify(result, null, 2));
  if (!authenticated) process.exitCode = 1;
} catch (error) {
  result.error = error instanceof Error ? error.message : String(error);
  console.error(JSON.stringify(result, null, 2));
  process.exitCode = 1;
}

async function restProbe(path, options) {
  const response = await fetchWithTimeout(restUrl(path), {
    headers: {
      accept: "application/json",
      ...(options.authorization ? { authorization: options.authorization } : {})
    }
  });
  const text = await response.text();
  const body = parseBody(text);
  const collection = Array.isArray(body)
    ? body
    : Array.isArray(body?.items)
      ? body.items
      : Array.isArray(body?.data)
        ? body.data
        : undefined;
  return {
    status: response.status,
    ok: response.ok,
    authenticated: response.ok,
    collectionSize: collection?.length,
    first: summarizeFirst(collection?.[0]),
    error: response.ok ? undefined : summarizeError(body, text)
  };
}

async function formLoginProbe() {
  const cookies = new Map();
  const loginPage = await fetchWithTimeout(pageUrl("/login"), {
    headers: { accept: "text/html" }
  });
  recordCookies(cookies, loginPage.headers.get("set-cookie"));
  const loginHtml = await loginPage.text();
  const csrf = csrfToken(loginHtml);
  const form = new URLSearchParams({
    user: username,
    password,
    targetURL: "/",
    ...(csrf ? { _csrf: csrf } : {})
  });
  const login = await fetchWithTimeout(pageUrl("/login.spr"), {
    method: "POST",
    redirect: "manual",
    headers: {
      accept: "text/html,application/json",
      "content-type": "application/x-www-form-urlencoded",
      ...(cookies.size ? { cookie: cookieHeader(cookies) } : {})
    },
    body: form.toString()
  });
  recordCookies(cookies, login.headers.get("set-cookie"));
  const loginText = await login.text();
  const invalidCredentials = /invalid user credentials/i.test(loginText);
  const projects = await restProbeWithCookies("/projects?pageSize=5", cookies);
  return {
    loginStatus: login.status,
    loginOk: login.ok || (login.status >= 300 && login.status < 400),
    csrf: Boolean(csrf),
    invalidCredentials,
    sessionCookieCount: cookies.size,
    projects
  };
}

async function restProbeWithCookies(path, cookies) {
  const response = await fetchWithTimeout(restUrl(path), {
    headers: {
      accept: "application/json",
      ...(cookies.size ? { cookie: cookieHeader(cookies) } : {})
    }
  });
  const text = await response.text();
  const body = parseBody(text);
  const collection = Array.isArray(body)
    ? body
    : Array.isArray(body?.items)
      ? body.items
      : Array.isArray(body?.data)
        ? body.data
        : undefined;
  return {
    status: response.status,
    ok: response.ok,
    authenticated: response.ok,
    collectionSize: collection?.length,
    first: summarizeFirst(collection?.[0]),
    error: response.ok ? undefined : summarizeError(body, text)
  };
}

async function fetchWithTimeout(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal
    });
  } finally {
    clearTimeout(timer);
  }
}

function summarizeFirst(value) {
  if (!value || typeof value !== "object") return undefined;
  return {
    id: value.id ?? value.uri,
    name: value.name ?? value.label,
    type: value.type ?? value.kind
  };
}

function summarizeError(body, text) {
  if (body && typeof body === "object") {
    return String(body.message ?? body.error ?? JSON.stringify(body)).slice(0, 300);
  }
  return text.slice(0, 300);
}

function parseBody(text) {
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function recordCookies(cookies, setCookie) {
  if (!setCookie) return;
  for (const part of splitSetCookie(setCookie)) {
    const [pair] = part.split(";");
    const index = pair.indexOf("=");
    if (index <= 0) continue;
    cookies.set(pair.slice(0, index).trim(), pair.slice(index + 1).trim());
  }
}

function splitSetCookie(value) {
  return value.split(/,(?=\s*[^;,=\s]+=[^;,]+)/g);
}

function cookieHeader(cookies) {
  return Array.from(cookies.entries())
    .map(([name, value]) => `${name}=${value}`)
    .join("; ");
}

function csrfToken(html) {
  return html.match(/name=["']_csrf["'][^>]*value=["']([^"']+)["']/i)?.[1]
    ?? html.match(/value=["']([^"']+)["'][^>]*name=["']_csrf["']/i)?.[1];
}

function restUrl(path) {
  return `${baseUrl}${apiRoot}${path.startsWith("/") ? path : `/${path}`}`;
}

function pageUrl(path) {
  return `${baseUrl}${path.startsWith("/") ? path : `/${path}`}`;
}

function basicAuth(user, pass) {
  return `Basic ${Buffer.from(`${user}:${pass}`).toString("base64")}`;
}

function normalizeBaseUrl(value) {
  return value.trim().replace(/\/+$/, "");
}

function normalizeApiRoot(value) {
  const trimmed = value.trim();
  return `/${trimmed.replace(/^\/+|\/+$/g, "")}`;
}

function positiveInt(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

function requiredEnvironment(...names) {
  for (const name of names) {
    const value = process.env[name]?.trim();
    if (value) return value;
  }
  throw new Error(`Set one of: ${names.join(", ")}`);
}
