import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import pg from "pg";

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

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function assertStatus(actual, expected, label, body) {
  assert(
    actual === expected,
    `${label} expected HTTP ${expected}, received ${actual}: ${JSON.stringify(body)}`
  );
}

const appRoot = process.cwd();
loadDotEnv(resolve(appRoot, ".env"));

function envValue(...names) {
  for (const name of names) {
    const value = process.env[name];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return undefined;
}

const port = process.env.PLATFORM_API_PORT || process.env.PLATFORM_API_PORT || "8790";
const baseUrl = process.env.WORKFLOW_LINEAGE_BASE_URL || `http://127.0.0.1:${port}`;
const skipDatabaseAssertions = envValue("WORKFLOW_LINEAGE_SKIP_DB_ASSERTIONS")?.toLowerCase() === "true";
const connectionString = skipDatabaseAssertions ? undefined : envValue("FOUNDRY_DATABASE_URL", "DATABASE_URL");
const defaultOrganizationId = "platform";
const defaultSpaceId = "platform-default";
let authToken = envValue("WORKFLOW_LINEAGE_AUTH_TOKEN");
let authCookie = envValue("WORKFLOW_LINEAGE_COOKIE");
let csrfToken = envValue("WORKFLOW_LINEAGE_CSRF_TOKEN");
let projectId = envValue("WORKFLOW_LINEAGE_PROJECT_ID");
let dbClient;
let dbPool;

// API responses expose the logical runtime id (for example, `foundry-platform`),
// while the governed projection tables persist the tenant/project-qualified
// storage id.  Keep the database assertions on the same key used by the
// workflow-lineage persistence layer; querying the logical id silently turns
// these checks into false negatives (or, for settings, skipped assertions).
function storageRuntimeId(runtimeId) {
  const parts = [
    `org:${defaultOrganizationId}`,
    `space:${defaultSpaceId}`,
    ...(projectId ? [`project:${projectId}`] : []),
    `runtime:${runtimeId}`
  ];
  return parts.join("::");
}

function currentAuthHeaders() {
  return {
    ...(authToken ? { authorization: `Bearer ${authToken}` } : {}),
    ...(authCookie ? { cookie: authCookie } : {}),
    ...(csrfToken ? { "X-Platform-CSRF-Token": csrfToken } : {})
  };
}

function scopedWorkflowLineagePath(path) {
  if (!projectId || !path.startsWith("/api/v1/workflow-lineage")) return path;
  const url = new URL(path, "http://localhost");
  url.searchParams.set("projectId", projectId);
  return `${url.pathname}${url.search}`;
}

async function requestStatus(path, options = {}) {
  const response = await fetch(new URL(scopedWorkflowLineagePath(path), baseUrl), {
    ...options,
    headers: {
      accept: "application/json",
      "x-requested-with": "XMLHttpRequest",
      ...currentAuthHeaders(),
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
    body
  };
}

async function requestAuthStatus(path, options = {}) {
  const response = await fetch(new URL(path, baseUrl), {
    ...options,
    headers: {
      accept: "application/json",
      "x-requested-with": "XMLHttpRequest",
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

async function requestJson(path, options = {}) {
  const result = await requestStatus(path, options);
  if (!result.ok) {
    if (result.status === 401) {
      throw new Error(
        `${path} returned HTTP 401. Set WORKFLOW_LINEAGE_AUTH_TOKEN / WORKFLOW_LINEAGE_COOKIE or PLATFORM_AUTH_DEV_ADMIN_USERNAME / PLATFORM_AUTH_DEV_ADMIN_PASSWORD.`
      );
    }
    throw new Error(`${path} returned HTTP ${result.status}: ${JSON.stringify(result.body)}`);
  }
  return result.body;
}

function jsonPut(body) {
  return {
    method: "PUT",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify(body)
  };
}

function captureAuthSession(response) {
  authToken = response.body?.token;
  const setCookies = typeof response.headers.getSetCookie === "function"
    ? response.headers.getSetCookie()
    : [response.headers.get("set-cookie")].filter(Boolean);
  const cookiePairs = setCookies.map((value) => value.split(";", 1)[0]).filter(Boolean);
  if (cookiePairs.length) authCookie = cookiePairs.join("; ");
  const csrfCookie = cookiePairs.find((value) => value.startsWith("platform_csrf="));
  if (csrfCookie) csrfToken = csrfCookie.slice("platform_csrf=".length);
}

async function authenticateIfRequired() {
  if (authToken || authCookie) return;
  const status = await requestAuthStatus("/api/v1/auth/status");
  if (!status.ok) {
    throw new Error(`/api/v1/auth/status returned HTTP ${status.status}: ${JSON.stringify(status.body)}`);
  }
  if (!status.body?.requireLogin) return;

  const username = envValue(
    "PLATFORM_AUTH_DEV_ADMIN_USERNAME",
    "PLATFORM_AUTH_DEV_ADMIN_USERNAME"
  ) ?? "admin";
  const password = envValue(
    "PLATFORM_AUTH_DEV_ADMIN_PASSWORD",
    "PLATFORM_AUTH_DEV_ADMIN_PASSWORD"
  );
  if (!password) {
    throw new Error("PLATFORM_AUTH_REQUIRED is enabled but PLATFORM_AUTH_DEV_ADMIN_PASSWORD is not set.");
  }

  const login = await requestAuthStatus("/api/v1/auth/login", {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify({
      usernameOrEmail: username,
      password
    })
  });

  if (!login.ok && status.body?.bootstrapRequired) {
    const bootstrap = await requestAuthStatus("/api/v1/auth/bootstrap", {
      method: "POST",
      headers: {
        "content-type": "application/json"
      },
      body: JSON.stringify({
        username,
        displayName: envValue("PLATFORM_AUTH_DEV_ADMIN_DISPLAY_NAME", "PLATFORM_AUTH_DEV_ADMIN_DISPLAY_NAME") ?? "Platform Admin",
        email: envValue("PLATFORM_AUTH_DEV_ADMIN_EMAIL", "PLATFORM_AUTH_DEV_ADMIN_EMAIL"),
        password
      })
    });
    if (!bootstrap.ok) {
      throw new Error(`/api/v1/auth/bootstrap returned HTTP ${bootstrap.status}: ${JSON.stringify(bootstrap.body)}`);
    }
    captureAuthSession(bootstrap);
    return;
  }

  if (!login.ok) {
    throw new Error(`/api/v1/auth/login returned HTTP ${login.status}: ${JSON.stringify(login.body)}`);
  }
  captureAuthSession(login);
}

await authenticateIfRequired();

async function discoverWorkflowLineageProjectId() {
  if (projectId) return projectId;
  const result = await requestStatus("/api/v1/projects?limit=100");
  if (!result.ok) {
    throw new Error(`/api/v1/projects returned HTTP ${result.status}: ${JSON.stringify(result.body)}`);
  }
  const project = result.body?.projects?.find((candidate) => candidate.status === "active")
    ?? result.body?.projects?.[0];
  if (!project?.projectId) throw new Error("No accessible project is available for the workflow lineage API check.");
  return project.projectId;
}

projectId = await discoverWorkflowLineageProjectId();

async function connectDatabaseIfConfigured() {
  if (!connectionString) return;
  dbPool = new pg.Pool({ connectionString, max: 1 });
  dbClient = await dbPool.connect();
}

async function closeDatabase() {
  if (dbClient) dbClient.release();
  if (dbPool) await dbPool.end();
}

async function workflowLineageSettings(runtimeId) {
  if (!dbClient) return null;
  const result = await dbClient.query(
    `select payload
     from platform_workflow_lineage_settings
     where organization_id = $1 and space_id = $2 and namespace = 'default' and runtime_id = $3
     limit 1`,
    [defaultOrganizationId, defaultSpaceId, storageRuntimeId(runtimeId)]
  );
  return result.rows[0]?.payload ?? null;
}

async function workflowLineageDedicatedRelationship(runtimeId, relationshipId) {
  if (!dbClient) return null;
  const result = await dbClient.query(
    `select state, from_node_id, to_node_id, relation_type, payload
     from platform_workflow_lineage_relationships
     where organization_id = $1 and space_id = $2 and namespace = 'default' and runtime_id = $3 and relationship_id = $4`,
    [defaultOrganizationId, defaultSpaceId, storageRuntimeId(runtimeId), relationshipId]
  );
  return result.rows[0] ?? null;
}

async function workflowLineageRelationshipTombstone(runtimeId, relationshipId) {
  if (!dbClient) return null;
  const result = await dbClient.query(
    `select payload
     from platform_workflow_lineage_relationship_tombstones
     where organization_id = $1 and space_id = $2 and namespace = 'default' and runtime_id = $3 and relationship_id = $4
     order by tombstoned_at desc
     limit 1`,
    [defaultOrganizationId, defaultSpaceId, storageRuntimeId(runtimeId), relationshipId]
  );
  return result.rows[0] ?? null;
}

async function latestWorkflowLineageEvent(eventType) {
  if (!dbClient) return null;
  const result = await dbClient.query(
    `select payload
     from platform_events
     where namespace = 'default' and area = 'workflow-lineage' and event_type = $1
     order by created_at desc
     limit 1`,
    [eventType]
  );
  return result.rows[0]?.payload ?? null;
}

async function assertDbWorkflowName(runtimeId, workflowName, label) {
  const payload = await workflowLineageSettings(runtimeId);
  if (!payload) return;
  assert(payload.workflowName === workflowName, `${label} was not persisted to platform_workflow_lineage_settings`);
}

async function assertDbRelationshipPresent(runtimeId, relationshipId) {
  if (!dbClient) return;
  const dedicatedRelationship = await workflowLineageDedicatedRelationship(runtimeId, relationshipId);
  assert(dedicatedRelationship, "saved relationship was not persisted to platform_workflow_lineage_relationships");
  assert(dedicatedRelationship.state === "active", "dedicated relationship row was not marked active");
  assert(dedicatedRelationship.payload?.relationship?.id === relationshipId, "dedicated relationship row did not include relationship payload");
}

async function assertDbRelationshipRemoved(runtimeId, relationshipId) {
  if (!dbClient) return;
  const dedicatedRelationship = await workflowLineageDedicatedRelationship(runtimeId, relationshipId);
  assert(dedicatedRelationship, "deleted relationship did not leave a platform_workflow_lineage_relationships tombstone row");
  assert(dedicatedRelationship.state === "deleted", "dedicated relationship row was not marked deleted");
  assert(dedicatedRelationship.payload?.relationshipId === relationshipId, "dedicated relationship tombstone did not include relationship id");
  const tombstone = await workflowLineageRelationshipTombstone(runtimeId, relationshipId);
  assert(tombstone, "deleted relationship did not leave a platform_workflow_lineage_relationship_tombstones row");
  assert(tombstone.payload?.relationshipId === relationshipId, "relationship tombstone row did not include relationship id");
}

await connectDatabaseIfConfigured();

const original = await requestJson("/api/v1/workflow-lineage?locale=zh-CN");
assert(typeof original.workflowName === "string" && original.workflowName.trim(), "GET did not return workflowName");
assert(Array.isArray(original.nodes) && original.nodes.length >= 2, "GET did not return enough lineage nodes");
assert(Array.isArray(original.edges), "GET did not return lineage edges");

const suffix = Date.now();
const normalizedName = `API Workflow Check ${suffix}`;
const spacedName = `  API   Workflow   Check   ${suffix}  `;
const aliasName = `API Workflow Alias ${suffix}`;
const relationshipId = `api-check-relationship-${suffix}`;
let relationshipCreated = false;

try {
  const saved = await requestJson("/api/v1/workflow-lineage/workflow", jsonPut({
    workflowName: spacedName,
    actor: "workflow-lineage-api-check"
  }));
  assert(saved.settings?.workflowName === normalizedName, "PUT did not trim and collapse workflowName whitespace");
  await assertDbWorkflowName(original.runtimeId, normalizedName, "workflow rename");
  const savedActor = saved.settings?.updatedBy;
  assert(typeof savedActor === "string" && savedActor.trim(), "PUT did not return an updatedBy actor");

  const readBack = await requestJson("/api/v1/workflow-lineage?locale=zh-CN");
  assert(readBack.workflowName === normalizedName, "GET did not return saved workflowName");
  assert(readBack.settings?.workflowName === normalizedName, "GET did not return saved workflowName in settings");
  assert(
    readBack.settings?.updatedBy === savedActor,
    `GET did not return settings updatedBy; received ${JSON.stringify(readBack.settings?.updatedBy)}`
  );

  const aliasSaved = await requestJson("/api/v1/workflow-lineage/workflow", jsonPut({
    name: ` ${aliasName} `,
    actor: "workflow-lineage-api-check"
  }));
  assert(aliasSaved.settings?.workflowName === aliasName, "PUT did not accept legacy name alias");
  await assertDbWorkflowName(original.runtimeId, aliasName, "workflow alias rename");
  const aliasActor = aliasSaved.settings?.updatedBy;
  assert(typeof aliasActor === "string" && aliasActor.trim(), "alias PUT did not return an updatedBy actor");

  const aliasReadBack = await requestJson("/api/v1/workflow-lineage?locale=zh-CN");
  assert(aliasReadBack.workflowName === aliasName, "GET did not return alias-saved workflowName");
  assert(
    aliasReadBack.settings?.updatedBy === aliasActor,
    `GET did not preserve alias-save actor; received ${JSON.stringify(aliasReadBack.settings?.updatedBy)}`
  );

  const fromNode = original.nodes.find((node) => node.id === "branch-global") ?? original.nodes[0];
  const toNode = original.nodes.find((node) => node.id === "app-output" && node.id !== fromNode.id)
    ?? original.nodes.find((node) => node.id !== fromNode.id);
  assert(fromNode?.id && toNode?.id, "Could not choose relationship endpoints");

  const relationshipSaved = await requestJson("/api/v1/workflow-lineage/relationships", jsonPut({
    id: relationshipId,
    from: fromNode.id,
    to: toNode.id,
    label: "api check",
    relationType: "api_check_relationship",
    branchState: "changed"
  }));
  relationshipCreated = true;
  assert(
    relationshipSaved.relationships?.relationships?.some((relationship) => relationship.id === relationshipId),
    "PUT did not save workflow relationship overlay"
  );
  await assertDbRelationshipPresent(original.runtimeId, relationshipId);
  const upsertEvent = await latestWorkflowLineageEvent("workflow-lineage.relationship.upserted");
  if (upsertEvent) {
    assert(upsertEvent.relationship?.id === relationshipId, "relationship upsert event did not include relationship id");
    assert(upsertEvent.relationship?.from === fromNode.id, "relationship upsert event did not include source node");
    assert(upsertEvent.relationship?.to === toNode.id, "relationship upsert event did not include target node");
  }

  const relationshipReadBack = await requestJson("/api/v1/workflow-lineage?locale=zh-CN");
  const savedEdge = relationshipReadBack.edges?.find((edge) => edge.id === relationshipId);
  assert(savedEdge, "GET did not merge saved workflow relationship edge");
  assert(savedEdge.from === fromNode.id && savedEdge.to === toNode.id, "saved relationship endpoints changed");
  assert(savedEdge.provenance?.sourceContract === "workflow_lineage.relationships", "saved relationship provenance was not marked as relationship overlay");

  const filteredRelationships = await requestJson(
    `/api/v1/workflow-lineage/relationships?from=${encodeURIComponent(fromNode.id)}&to=${encodeURIComponent(toNode.id)}&relationType=api_check_relationship&state=active`
  );
  assert(
    filteredRelationships.relationshipRecords?.some((record) => record.id === relationshipId && record.state === "active"),
    "relationship query did not return the saved active relationship"
  );
  assert(
    filteredRelationships.relationships?.relationships?.some((relationship) => relationship.id === relationshipId),
    "relationship query did not return filtered active relationships overlay"
  );
  const activeRelationshipRecord = filteredRelationships.relationshipRecords?.find((record) => record.id === relationshipId);
  assert(activeRelationshipRecord?.updatedAt, "relationship query did not return the active relationship updatedAt");

  const staleUpdate = await requestStatus("/api/v1/workflow-lineage/relationships", jsonPut({
    id: relationshipId,
    from: fromNode.id,
    to: toNode.id,
    label: "stale api check",
    relationType: "api_check_relationship",
    branchState: "changed",
    expectedUpdatedAt: "2000-01-01T00:00:00.000Z"
  }));
  assertStatus(staleUpdate.status, 409, "stale workflow relationship update", staleUpdate.body);

  const relationshipUpdated = await requestJson("/api/v1/workflow-lineage/relationships", jsonPut({
    id: relationshipId,
    from: fromNode.id,
    to: toNode.id,
    label: "api check updated",
    relationType: "api_check_relationship",
    branchState: "changed",
    expectedUpdatedAt: activeRelationshipRecord.updatedAt
  }));
  assert(
    relationshipUpdated.relationships?.relationships?.some((relationship) =>
      relationship.id === relationshipId && relationship.label === "api check updated"
    ),
    "relationship update with expectedUpdatedAt did not update the relationship"
  );
  const updatedRelationships = await requestJson(
    `/api/v1/workflow-lineage/relationships?from=${encodeURIComponent(fromNode.id)}&to=${encodeURIComponent(toNode.id)}&relationType=api_check_relationship&state=active`
  );
  const updatedRelationshipRecord = updatedRelationships.relationshipRecords?.find((record) => record.id === relationshipId);
  assert(updatedRelationshipRecord?.updatedAt, "updated relationship query did not return updatedAt");
  assert(
    updatedRelationshipRecord.updatedAt !== activeRelationshipRecord.updatedAt,
    "relationship update did not advance updatedAt"
  );

  const staleDelete = await requestStatus(`/api/v1/workflow-lineage/relationships/${encodeURIComponent(relationshipId)}`, {
    method: "DELETE",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify({ expectedUpdatedAt: activeRelationshipRecord.updatedAt })
  });
  assertStatus(staleDelete.status, 409, "stale workflow relationship delete", staleDelete.body);

  const invalidRelationship = await requestStatus("/api/v1/workflow-lineage/relationships", jsonPut({
    id: `${relationshipId}-invalid`,
    from: "missing-node",
    to: toNode.id,
    relationType: "api_check_relationship"
  }));
  assertStatus(invalidRelationship.status, 404, "invalid relationship endpoint", invalidRelationship.body);

  const deletedRelationship = await requestStatus(`/api/v1/workflow-lineage/relationships/${encodeURIComponent(relationshipId)}`, {
    method: "DELETE",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify({ expectedUpdatedAt: updatedRelationshipRecord.updatedAt })
  });
  assertStatus(deletedRelationship.status, 200, "delete workflow relationship", deletedRelationship.body);
  relationshipCreated = false;
  await assertDbRelationshipRemoved(original.runtimeId, relationshipId);
  const deleteEvent = await latestWorkflowLineageEvent("workflow-lineage.relationship.deleted");
  if (deleteEvent) {
    assert(deleteEvent.relationshipId === relationshipId, "relationship delete event did not include relationship id");
  }

  const relationshipHistory = await requestJson(
    `/api/v1/workflow-lineage/relationships/${encodeURIComponent(relationshipId)}/history?limit=10`
  );
  assert(relationshipHistory.relationshipId === relationshipId, "relationship history response used the wrong relationship id");
  assert(Array.isArray(relationshipHistory.history), "relationship history did not return a history array");
  const upsertHistoryCount = relationshipHistory.history
    .filter((item) => item.eventType === "workflow-lineage.relationship.upserted").length;
  if (skipDatabaseAssertions) {
    assert(relationshipHistory.history.length >= 1, "isolated relationship history did not return a fallback item");
  } else {
    assert(upsertHistoryCount >= 2, "relationship history did not include both create and update upsert events");
  }
  assert(
    relationshipHistory.history.some((item) =>
      item.eventType === "workflow-lineage.relationship.deleted"
        && item.state === "deleted"
        && item.relationshipId === relationshipId
    ),
    "relationship history did not include the delete event"
  );
  assert(
    relationshipHistory.history.every((item) => item.runtimeId === original.runtimeId && item.createdAt),
    "relationship history items did not include runtime id and createdAt"
  );
  assert(
    relationshipHistory.history.some((item) => (
      item.updatedBy && (skipDatabaseAssertions || item.relationship?.id === relationshipId)
    )),
    skipDatabaseAssertions
      ? "isolated relationship history did not include actor metadata"
      : "relationship history did not include relationship payload and actor metadata"
  );

  const deletedRelationshipQuery = await requestJson(
    `/api/v1/workflow-lineage/relationships?includeDeleted=true&state=deleted&limit=25`
  );
  assert(
    deletedRelationshipQuery.relationshipRecords?.some((record) => record.id === relationshipId && record.state === "deleted"),
    "relationship query did not return the deleted relationship tombstone"
  );

  const relationshipRemoved = await requestJson("/api/v1/workflow-lineage?locale=zh-CN");
  assert(!relationshipRemoved.edges?.some((edge) => edge.id === relationshipId), "deleted relationship was still merged into GET response");

  const missingRelationship = await requestStatus(`/api/v1/workflow-lineage/relationships/${encodeURIComponent(`${relationshipId}-missing`)}`, {
    method: "DELETE"
  });
  assertStatus(missingRelationship.status, 404, "delete missing workflow relationship", missingRelationship.body);

  const emptyName = await requestStatus("/api/v1/workflow-lineage/workflow", jsonPut({
    workflowName: "   "
  }));
  assertStatus(emptyName.status, 400, "empty workflowName", emptyName.body);

  const tooLongName = await requestStatus("/api/v1/workflow-lineage/workflow", jsonPut({
    workflowName: "x".repeat(121)
  }));
  assertStatus(tooLongName.status, 400, "too-long workflowName", tooLongName.body);

  const missingName = await requestStatus("/api/v1/workflow-lineage/workflow", jsonPut({}));
  assertStatus(missingName.status, 400, "missing workflowName", missingName.body);

  const invalidJson = await requestStatus("/api/v1/workflow-lineage/workflow", {
    method: "PUT",
    headers: {
      "content-type": "application/json"
    },
    body: "{\"workflowName\":"
  });
  assertStatus(invalidJson.status, 400, "invalid JSON body", invalidJson.body);

  const arrayBody = await requestStatus("/api/v1/workflow-lineage/workflow", jsonPut([]));
  assertStatus(arrayBody.status, 400, "array request body", arrayBody.body);
} finally {
  if (relationshipCreated) {
    await requestStatus(`/api/v1/workflow-lineage/relationships/${encodeURIComponent(relationshipId)}`, {
      method: "DELETE"
    });
  }
  await requestJson("/api/v1/workflow-lineage/workflow", jsonPut({
    workflowName: original.workflowName,
    actor: "workflow-lineage-api-check-restore"
  }));
  await assertDbWorkflowName(original.runtimeId, original.workflowName, "workflow restore");
}

const restored = await requestJson("/api/v1/workflow-lineage?locale=zh-CN");
assert(restored.workflowName === original.workflowName, "workflowName was not restored after API check");
await closeDatabase();

console.log(`workflow lineage API check passed against ${baseUrl}`);
