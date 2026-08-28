import assert from "node:assert/strict";
import test from "node:test";
import {
  ACTION_ATTACHMENT_RESOURCE_KIND,
  ACTION_ATTACHMENT_TENANT_SCOPE_RESOURCE_KIND,
  PostgresPlatformActionAttachmentPersistence,
  attachmentResourceId,
  attachmentTenantResourceId
} from "../domains/platform_persistence_postgres_action_attachments.js";

const scope = { organizationId: "org-a", spaceId: "space-a" };
const namespace = "runtime-a";

test("PostgreSQL action attachments write through the governed Resource Kernel", async () => {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const client = queryClient(queries, (sql, params) => {
    if (sql.includes("select body ->> 'status'")) return { rows: [{ status: "linked" }], rowCount: 1 };
    if (sql.includes("with saved as")) return { rows: [attachmentRow()], rowCount: 1 };
    return { rows: [], rowCount: 0 };
  });
  const persistence = new PostgresPlatformActionAttachmentPersistence(
    { connect: async () => client } as never,
    async () => undefined
  );

  await persistence.upsertAttachment(namespace, scope, {
    recordId: "attachment-a",
    payload: attachmentPayload(),
    createdAt: "2026-08-24T00:00:00.000Z",
    updatedAt: "2026-08-24T00:01:00.000Z"
  }, {
    updatedAt: "2026-08-24T00:00:00.000Z",
    payloadStatus: "linked"
  });

  const kindWrite = queries.find((query) => query.sql.includes("insert into platform_resource_kinds"));
  assert.equal(kindWrite?.params?.[3], ACTION_ATTACHMENT_RESOURCE_KIND);
  const resourceWrite = queries.find((query) => query.sql.includes("with saved as"));
  assert.equal(resourceWrite?.params?.[3], attachmentResourceId("attachment-a"));
  assert.equal(resourceWrite?.params?.[5], "project-a");
  assert.equal(resourceWrite?.params?.at(-1), "2026-08-24T00:00:00.000Z");
  assert.match(resourceWrite?.sql ?? "", /insert into platform_resource_versions/u);
  assert.doesNotMatch(queries.map((query) => query.sql).join("\n"), /platform_records/u);
});

test("PostgreSQL action attachment reads and tenant scans remain tenant scoped", async () => {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const client = queryClient(queries, (sql, params) => {
    if (!sql.includes("select * from platform_resources")) return { rows: [], rowCount: 0 };
    if (params?.includes(ACTION_ATTACHMENT_TENANT_SCOPE_RESOURCE_KIND)) {
      return { rows: [tenantScopeRow()], rowCount: 1 };
    }
    return { rows: [attachmentRow()], rowCount: 1 };
  });
  const persistence = new PostgresPlatformActionAttachmentPersistence(
    { connect: async () => client } as never,
    async () => undefined
  );

  const attachments = await persistence.listAttachments<ReturnType<typeof attachmentPayload>>(
    namespace,
    {
      ...scope,
      limit: 25,
      payloadTextFilters: [
        { path: ["status"], equals: "linked" },
        { path: ["proposalId"], equals: "proposal-a" }
      ]
    }
  );
  const tenants = await persistence.listTenantScopes(namespace, 25);

  assert.equal(attachments[0]?.recordId, "attachment-a");
  assert.equal(attachments[0]?.payload.projectId, "project-a");
  assert.deepEqual(tenants[0]?.payload, {
    organizationId: "org-a",
    spaceId: "space-a",
    registeredAt: "2026-08-24T00:00:00.000Z"
  });
  const attachmentList = queries.find((query) => query.params?.includes(ACTION_ATTACHMENT_RESOURCE_KIND));
  assert.ok(attachmentList?.params?.includes("org-a"));
  assert.ok(attachmentList?.params?.includes("space-a"));
  assert.ok(attachmentList?.params?.some((value) => typeof value === "string" && value.includes('"proposalId":"proposal-a"')));
  const tenantList = queries.find((query) => query.params?.includes(ACTION_ATTACHMENT_TENANT_SCOPE_RESOURCE_KIND));
  assert.ok(tenantList?.params?.includes("platform"));
  assert.ok(tenantList?.params?.includes("platform-default"));
});

test("PostgreSQL action attachment tenant registration uses the system Resource Kernel", async () => {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const client = queryClient(queries, (sql, params) => {
    if (sql.includes("with saved as")) return { rows: [tenantScopeRow()], rowCount: 1 };
    return { rows: [], rowCount: 0 };
  });
  const persistence = new PostgresPlatformActionAttachmentPersistence(
    { connect: async () => client } as never,
    async () => undefined
  );

  await persistence.registerTenantScope(namespace, scope, "2026-08-24T00:00:00.000Z");

  const resourceWrite = queries.find((query) => query.sql.includes("with saved as"));
  assert.equal(resourceWrite?.params?.[0], "platform");
  assert.equal(resourceWrite?.params?.[1], "platform-default");
  assert.equal(resourceWrite?.params?.[3], attachmentTenantResourceId(scope));
  assert.equal(resourceWrite?.params?.[4], ACTION_ATTACHMENT_TENANT_SCOPE_RESOURCE_KIND);
});

function attachmentPayload() {
  return {
    kind: "action_attachment" as const,
    attachmentId: "attachment-a",
    fileName: "inspection.jpg",
    contentType: "image/jpeg",
    sizeBytes: 12,
    sha256: "hash-a",
    blobRef: "blob-a",
    actionTypeId: "InspectVessel",
    parameterId: "photo",
    projectId: "project-a",
    organizationId: "org-a",
    spaceId: "space-a",
    principalId: "user-a",
    uploadedBy: "user-a",
    status: "linked",
    proposalId: "proposal-a",
    createdAt: "2026-08-24T00:00:00.000Z",
    expiresAt: "2026-08-25T00:00:00.000Z"
  };
}

function attachmentRow() {
  return resourceRow({
    resource_id: attachmentResourceId("attachment-a"),
    kind_id: ACTION_ATTACHMENT_RESOURCE_KIND,
    project_id: "project-a",
    name: "inspection.jpg",
    body: attachmentPayload()
  });
}

function tenantScopeRow() {
  return resourceRow({
    organization_id: "platform",
    space_id: "platform-default",
    resource_id: attachmentTenantResourceId(scope),
    kind_id: ACTION_ATTACHMENT_TENANT_SCOPE_RESOURCE_KIND,
    project_id: null,
    name: "org-a/space-a",
    body: {
      ...scope,
      registeredAt: "2026-08-24T00:00:00.000Z"
    }
  });
}

function resourceRow(overrides: Record<string, unknown>) {
  return {
    organization_id: "org-a",
    space_id: "space-a",
    namespace,
    resource_id: "resource-a",
    kind_id: ACTION_ATTACHMENT_RESOURCE_KIND,
    project_id: "project-a",
    name: "resource-a",
    status: "active",
    schema_version: 1,
    revision: "1",
    body: {},
    metadata: {},
    created_at: "2026-08-24T00:00:00.000Z",
    created_by: "user-a",
    updated_at: "2026-08-24T00:01:00.000Z",
    updated_by: "user-a",
    archived_at: null,
    ...overrides
  };
}

function queryClient(
  queries: Array<{ sql: string; params?: unknown[] }>,
  response: (sql: string, params?: unknown[]) => { rows: unknown[]; rowCount: number }
) {
  return {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      return response(sql, params);
    },
    release: () => undefined
  };
}
