#!/usr/bin/env node
import { parseArgs } from "./matlab_smoke_helpers.mjs";

const args = parseArgs(process.argv.slice(2));

const baseUrl = trimTrailingSlash(
  args["base-url"]
    ?? process.env.MATLAB_SCAFFOLD_SMOKE_BASE_URL
    ?? process.env.PLAYWRIGHT_API_URL
    ?? process.env.PLAYWRIGHT_BASE_URL
    ?? "http://127.0.0.1:8790"
);
const sourceTypeId = args["source-type-id"] ?? "matlab-engine";
const projectId = args["project-id"] ?? process.env.MATLAB_SCAFFOLD_SMOKE_PROJECT_ID ?? process.env.PLATFORM_FOUNDRY_PROJECT_ID;
const username = args.username ?? process.env.PLATFORM_AUTH_DEV_ADMIN_USERNAME ?? "admin";
const password = args.password ?? process.env.PLATFORM_AUTH_DEV_ADMIN_PASSWORD;
const timeoutMs = positiveInt(args.timeoutMs ?? process.env.MATLAB_SCAFFOLD_SMOKE_TIMEOUT_MS, 12000);

try {
  const result = await runSmoke();
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}

async function runSmoke() {
  const health = await requestJson("/api/health", { allowAnonymous: true });
  assert(health.response.ok, `/api/health returned HTTP ${health.response.status}`);
  assert(health.body?.ok === true, "/api/health did not return ok=true");

  const { cookie, authenticated, user } = await authenticateIfRequired();
  const resolvedProjectId = projectId ?? await firstProjectId(cookie);
  assert(resolvedProjectId, "projectId is required; pass --project-id or set MATLAB_SCAFFOLD_SMOKE_PROJECT_ID.");
  const projectQuery = `projectId=${encodeURIComponent(resolvedProjectId)}`;

  const registry = await requestJson(`/api/v1/data-connection?${projectQuery}`, { cookie });
  assert(registry.response.ok, `/api/v1/data-connection returned HTTP ${registry.response.status}: ${stringifyErrorBody(registry.body)}`);
  const matlabType = registry.body.sourceTypes?.find((sourceType) => sourceType.id === sourceTypeId);
  assert(matlabType, `Remote Data Connection registry is missing source type ${sourceTypeId}.`);
  assert(matlabType.capabilities?.includes("Controlled computations"), `${sourceTypeId} is missing Controlled computations capability.`);
  assert(matlabType.capabilities?.includes("Workspace writeback"), `${sourceTypeId} is missing Workspace writeback capability.`);

  const iconUrl = matlabType.iconUrl;
  assert(typeof iconUrl === "string" && iconUrl.startsWith("/"), `${sourceTypeId} iconUrl must be a rooted path.`);
  const icon = await requestRaw(iconUrl, { cookie });
  assert(icon.ok, `${iconUrl} returned HTTP ${icon.status}.`);
  assert((icon.headers.get("content-type") ?? "").toLowerCase().includes("image/"), `${iconUrl} did not return an image content type.`);

  const discover = await requestJson(`/api/v1/data-connection/discover?sourceTypeId=${encodeURIComponent(sourceTypeId)}&limit=10&${projectQuery}`, { cookie });
  assert(discover.response.ok, `/api/v1/data-connection/discover returned HTTP ${discover.response.status}: ${stringifyErrorBody(discover.body)}`);
  assert(discover.body.ok === true, "MATLAB discover response did not return ok=true.");
  const objectRefs = (discover.body.sources ?? []).map((source) => source.objectRef);
  for (const expected of ["workspace:", "computations:", "scripts:", "results:"]) {
    assert(objectRefs.includes(expected), `MATLAB discover response is missing ${expected}.`);
  }

  const computationsObjectRef = encodeURIComponent("computations:");
  const computationsSchema = await requestJson(
    `/api/v1/data-connection/connector-objects/${computationsObjectRef}/schema?sourceTypeId=${encodeURIComponent(sourceTypeId)}&${projectQuery}`,
    { cookie }
  );
  assert(computationsSchema.response.ok, `computations: schema returned HTTP ${computationsSchema.response.status}: ${stringifyErrorBody(computationsSchema.body)}`);
  assert(computationsSchema.body.ok === true, "computations: schema response did not return ok=true.");
  const computationFields = (computationsSchema.body.fields ?? []).map((field) => field.name);
  for (const expected of ["Calculation", "Name", "Input Contract", "Output Contract", "Result Object Ref"]) {
    assert(computationFields.includes(expected), `computations: schema is missing field ${expected}.`);
  }

  const computationsPreview = await requestJson(
    `/api/v1/data-connection/connector-objects/${computationsObjectRef}/preview?sourceTypeId=${encodeURIComponent(sourceTypeId)}&fields=Calculation,Input%20Contract&limit=5&${projectQuery}`,
    { cookie }
  );
  assert(computationsPreview.response.ok, `computations: preview returned HTTP ${computationsPreview.response.status}: ${stringifyErrorBody(computationsPreview.body)}`);
  assert(computationsPreview.body.ok === true, "computations: preview response did not return ok=true.");
  const calculations = (computationsPreview.body.rows ?? []).map((row) => row[0]);
  for (const expected of ["matrix_svd_summary", "linear_system_solve"]) {
    assert(calculations.includes(expected), `computations: preview is missing ${expected}.`);
  }

  const workspaceSchema = await requestJson(
    `/api/v1/data-connection/connector-objects/${encodeURIComponent("workspace:")}/schema?sourceTypeId=${encodeURIComponent(sourceTypeId)}&${projectQuery}`,
    { cookie }
  );
  assert(workspaceSchema.response.ok, `workspace: schema returned HTTP ${workspaceSchema.response.status}: ${stringifyErrorBody(workspaceSchema.body)}`);
  const workspaceFields = (workspaceSchema.body.fields ?? []).map((field) => field.name);
  for (const expected of ["Name", "Class", "Size", "Bytes", "Scope"]) {
    assert(workspaceFields.includes(expected), `workspace: schema is missing field ${expected}.`);
  }

  return {
    ok: true,
    baseUrl,
    authenticated,
    user,
    projectId: resolvedProjectId,
    sourceTypeId,
    icon: {
      url: iconUrl,
      status: icon.status,
      contentType: icon.headers.get("content-type")
    },
    registry: {
      sourceType: matlabType.id,
      name: matlabType.name,
      capabilities: matlabType.capabilities
    },
    discover: {
      objectRefs
    },
    computations: {
      schemaFields: computationFields,
      previewRows: computationsPreview.body.rows
    },
    workspace: {
      schemaFields: workspaceFields
    }
  };
}

async function authenticateIfRequired() {
  const status = await requestJson("/api/v1/auth/status", { allowAnonymous: true });
  if (!status.response.ok || !status.body?.requireLogin) {
    return { cookie: "", authenticated: false, user: undefined };
  }
  assert(password, "Remote auth requires a password; pass --password or set PLATFORM_AUTH_DEV_ADMIN_PASSWORD.");
  const loginPath = status.body.bootstrapRequired ? "/api/v1/auth/bootstrap" : "/api/v1/auth/login";
  assert(!status.body.bootstrapRequired, "Remote auth bootstrap is required; create the admin user before running this smoke.");
  const login = await requestJson(loginPath, {
    method: "POST",
    body: {
      usernameOrEmail: username,
      password
    },
    includeCsrfHeader: true,
    allowAnonymous: true
  });
  assert(login.response.ok && login.body?.ok === true, `${loginPath} returned HTTP ${login.response.status}: ${stringifyErrorBody(login.body)}`);
  const cookie = cookieHeader(login.response.headers);
  const session = await requestJson("/api/v1/auth/session", { cookie });
  assert(session.response.ok && session.body?.authenticated === true, "/api/v1/auth/session did not confirm authentication.");
  return {
    cookie,
    authenticated: true,
    user: session.body.user?.username
  };
}

async function firstProjectId(cookie) {
  const projects = await requestJson("/api/v1/projects", { cookie });
  if (!projects.response.ok) return undefined;
  return projects.body.projects?.find((project) => project.status === "active")?.projectId
    ?? projects.body.projects?.[0]?.projectId;
}

async function requestJson(path, options = {}) {
  const response = await requestRaw(path, {
    ...options,
    headers: {
      ...(options.includeCsrfHeader ? { "x-requested-with": "XMLHttpRequest" } : {}),
      ...(options.body ? { "content-type": "application/json" } : {}),
      ...(options.headers ?? {})
    }
  });
  const text = await response.text();
  let body;
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    body = { raw: text };
  }
  return { response, body };
}

async function requestRaw(path, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers = {
      ...(options.cookie ? { cookie: options.cookie } : {}),
      ...(options.headers ?? {})
    };
    return await fetch(`${baseUrl}${path}`, {
      method: options.method ?? "GET",
      headers,
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: controller.signal
    });
  } finally {
    clearTimeout(timeout);
  }
}

function cookieHeader(headers) {
  return (headers.get("set-cookie") ?? "")
    .split(",")
    .map((part) => part.split(";")[0].trim())
    .filter(Boolean)
    .join("; ");
}

function positiveInt(value, fallback) {
  const parsed = Number.parseInt(String(value ?? ""), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function trimTrailingSlash(value) {
  return String(value ?? "").trim().replace(/\/+$/, "");
}

function stringifyErrorBody(body) {
  try {
    return JSON.stringify(body);
  } catch {
    return String(body);
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
