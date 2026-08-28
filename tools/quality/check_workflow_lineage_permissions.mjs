import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { randomBytes } from "node:crypto";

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
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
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

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const appRoot = process.cwd();
loadDotEnv(resolve(appRoot, ".env"));

const port = envValue("PLATFORM_API_PORT", "PLATFORM_API_PORT") ?? "8790";
const baseUrl = envValue("WORKFLOW_LINEAGE_BASE_URL") ?? `http://127.0.0.1:${port}`;
const adminUsername = envValue("PLATFORM_AUTH_DEV_ADMIN_USERNAME", "PLATFORM_AUTH_DEV_ADMIN_USERNAME") ?? "admin";
const adminPassword = envValue("PLATFORM_AUTH_DEV_ADMIN_PASSWORD", "PLATFORM_AUTH_DEV_ADMIN_PASSWORD");
let projectId = envValue("WORKFLOW_LINEAGE_PROJECT_ID");

if (!adminPassword) {
  throw new Error("PLATFORM_AUTH_DEV_ADMIN_PASSWORD is required for the workflow lineage permission check.");
}

async function request(path, options = {}) {
  const requestPath = projectId && path.startsWith("/api/v1/workflow-lineage")
    ? (() => {
        const url = new URL(path, "http://localhost");
        url.searchParams.set("projectId", projectId);
        return `${url.pathname}${url.search}`;
      })()
    : path;
  const response = await fetch(new URL(requestPath, baseUrl), {
    ...options,
    headers: {
      accept: "application/json",
      "x-requested-with": "XMLHttpRequest",
      ...(options.body ? { "content-type": "application/json" } : {}),
      ...(options.headers ?? {})
    }
  });
  const text = await response.text();
  let body;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return {
    status: response.status,
    ok: response.ok,
    headers: response.headers,
    body
  };
}

async function login(usernameOrEmail, password) {
  const response = await request("/api/v1/auth/login", {
    method: "POST",
    body: JSON.stringify({ usernameOrEmail, password })
  });
  assert(response.ok, `login failed for ${usernameOrEmail}: HTTP ${response.status}`);
  const token = response.body?.token;
  if (typeof token === "string" && token.trim()) return { authorization: `Bearer ${token}` };
  const setCookies = typeof response.headers.getSetCookie === "function"
    ? response.headers.getSetCookie()
    : [response.headers.get("set-cookie")].filter(Boolean);
  const cookiePairs = setCookies.map((value) => value.split(";", 1)[0]).filter(Boolean);
  const csrfCookie = cookiePairs.find((value) => value.startsWith("platform_csrf="));
  if (cookiePairs.length) {
    return {
      cookie: cookiePairs.join("; "),
      ...(csrfCookie ? { "X-Platform-CSRF-Token": csrfCookie.slice("platform_csrf=".length) } : {})
    };
  }
  throw new Error(`login for ${usernameOrEmail} did not return a bearer token or session cookie`);
}

const suffix = Date.now();
const tempUsername = `wf_lineage_reader_${suffix}`;
const tempPassword = `Wf-${randomBytes(24).toString("base64url")}-Aa1!`;
const tempRelationshipId = `wf-lineage-permission-${suffix}`;
let tempUserId;
let originalWorkflowName;
let tempRelationshipCreated = false;
let tempProjectMembershipCreated = false;

const status = await request("/api/v1/auth/status");
assert(status.ok, `/api/v1/auth/status returned HTTP ${status.status}`);
assert(status.body?.requireLogin === true, "workflow lineage permission check requires /api/v1/auth/status.requireLogin=true");

const adminHeaders = await login(adminUsername, adminPassword);

if (!projectId) {
  const projects = await request("/api/v1/projects?limit=100", { headers: adminHeaders });
  assert(projects.ok, `/api/v1/projects returned HTTP ${projects.status}: ${JSON.stringify(projects.body)}`);
  const project = projects.body?.projects?.find((candidate) => candidate.status === "active")
    ?? projects.body?.projects?.[0];
  assert(project?.projectId, "No accessible project is available for the workflow lineage permission check.");
  projectId = project.projectId;
}

try {
  const anonymousRead = await request("/api/v1/workflow-lineage?locale=zh-CN");
  assert(anonymousRead.status === 401, `anonymous workflow lineage GET expected HTTP 401, got ${anonymousRead.status}`);

  const createUser = await request("/api/v1/auth/users", {
    method: "POST",
    headers: adminHeaders,
    body: JSON.stringify({
      username: tempUsername,
      displayName: "Workflow Lineage Reader Probe",
      password: tempPassword,
      roles: ["operator"],
      permissions: []
    })
  });
  assert(createUser.ok, `create temp operator user returned HTTP ${createUser.status}: ${JSON.stringify(createUser.body)}`);
  tempUserId = createUser.body?.user?.userId;
  assert(typeof tempUserId === "string" && tempUserId.trim(), "create temp operator user did not return userId");

  // Project-scoped reads are governed by project membership.  The temporary
  // operator role is intentionally not a global bypass, so grant the probe a
  // viewer membership before asserting read access and remove it in finally.
  const projectMembership = await request(
    `/api/v1/projects/${encodeURIComponent(projectId)}/members/${encodeURIComponent(tempUserId)}`,
    {
      method: "PUT",
      headers: adminHeaders,
      body: JSON.stringify({ role: "viewer" })
    }
  );
  assert(
    projectMembership.ok,
    `grant temp operator project viewer membership returned HTTP ${projectMembership.status}: ${JSON.stringify(projectMembership.body)}`
  );
  tempProjectMembershipCreated = true;

  const readerHeaders = await login(tempUsername, tempPassword);
  const readerRead = await request("/api/v1/workflow-lineage?locale=zh-CN", { headers: readerHeaders });
  assert(readerRead.ok, `operator workflow lineage GET expected HTTP 200, got ${readerRead.status}`);
  originalWorkflowName = readerRead.body?.workflowName;
  assert(typeof originalWorkflowName === "string" && originalWorkflowName.trim(), "workflow lineage GET did not return workflowName");
  assert(Array.isArray(readerRead.body?.nodes) && readerRead.body.nodes.length >= 2, "workflow lineage GET did not return enough nodes");

  const fromNode = readerRead.body.nodes.find((node) => node.id === "branch-global") ?? readerRead.body.nodes[0];
  const toNode = readerRead.body.nodes.find((node) => node.id === "app-output" && node.id !== fromNode.id)
    ?? readerRead.body.nodes.find((node) => node.id !== fromNode.id);
  assert(fromNode?.id && toNode?.id, "could not choose relationship endpoints for permission check");

  const adminRelationshipWrite = await request("/api/v1/workflow-lineage/relationships", {
    method: "PUT",
    headers: adminHeaders,
    body: JSON.stringify({
      id: tempRelationshipId,
      from: fromNode.id,
      to: toNode.id,
      label: "permission check",
      relationType: "permission_check_relationship",
      branchState: "changed"
    })
  });
  assert(
    adminRelationshipWrite.ok,
    `admin workflow lineage relationship PUT expected HTTP 200, got ${adminRelationshipWrite.status}: ${JSON.stringify(adminRelationshipWrite.body)}`
  );
  tempRelationshipCreated = true;

  const anonymousHistory = await request(`/api/v1/workflow-lineage/relationships/${encodeURIComponent(tempRelationshipId)}/history?limit=5`);
  assert(anonymousHistory.status === 401, `anonymous workflow lineage relationship history GET expected HTTP 401, got ${anonymousHistory.status}`);

  const readerHistory = await request(
    `/api/v1/workflow-lineage/relationships/${encodeURIComponent(tempRelationshipId)}/history?limit=5`,
    { headers: readerHeaders }
  );
  assert(readerHistory.ok, `operator workflow lineage relationship history GET expected HTTP 200, got ${readerHistory.status}`);
  assert(
    readerHistory.body?.history?.some((item) =>
      item.eventType === "workflow-lineage.relationship.upserted"
        && item.relationshipId === tempRelationshipId
        && item.relationship?.id === tempRelationshipId
    ),
    "operator relationship history GET did not return the created relationship audit item"
  );

  const readerWrite = await request("/api/v1/workflow-lineage/workflow", {
    method: "PUT",
    headers: readerHeaders,
    body: JSON.stringify({ workflowName: `Reader Unauthorized ${suffix}` })
  });
  assert(readerWrite.status === 403, `operator workflow lineage PUT expected HTTP 403, got ${readerWrite.status}`);

  const adminWriteName = `Admin Permission Probe ${suffix}`;
  const adminWrite = await request("/api/v1/workflow-lineage/workflow", {
    method: "PUT",
    headers: adminHeaders,
    body: JSON.stringify({ workflowName: adminWriteName })
  });
  assert(adminWrite.ok, `admin workflow lineage PUT expected HTTP 200, got ${adminWrite.status}`);

  const adminRead = await request("/api/v1/workflow-lineage?locale=zh-CN", { headers: adminHeaders });
  assert(adminRead.body?.workflowName === adminWriteName, "admin workflow lineage PUT was not visible through authenticated GET");
} finally {
  if (tempRelationshipCreated) {
    await request(`/api/v1/workflow-lineage/relationships/${encodeURIComponent(tempRelationshipId)}`, {
      method: "DELETE",
      headers: adminHeaders
    });
  }
  if (originalWorkflowName) {
    await request("/api/v1/workflow-lineage/workflow", {
      method: "PUT",
      headers: adminHeaders,
      body: JSON.stringify({ workflowName: originalWorkflowName, actor: "workflow-lineage-permission-check-restore" })
    });
  }
  if (tempProjectMembershipCreated && tempUserId) {
    await request(
      `/api/v1/projects/${encodeURIComponent(projectId)}/members/${encodeURIComponent(tempUserId)}`,
      {
        method: "DELETE",
        headers: adminHeaders,
        body: JSON.stringify({ reason: "workflow-lineage-permission-check-cleanup" })
      }
    );
  }
  if (tempUserId) {
    await request(`/api/v1/auth/users/${encodeURIComponent(tempUserId)}`, {
      method: "PATCH",
      headers: adminHeaders,
      body: JSON.stringify({ status: "disabled" })
    });
  }
}

console.log(`workflow lineage permission check passed against ${baseUrl}`);
