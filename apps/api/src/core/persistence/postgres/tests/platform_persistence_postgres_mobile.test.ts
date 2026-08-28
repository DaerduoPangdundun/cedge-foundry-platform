import assert from "node:assert/strict";
import test from "node:test";
import {
  MOBILE_PUSH_REGISTRATION_RESOURCE_KIND,
  MOBILE_WORKSPACE_PROVISIONING_RESOURCE_KIND,
  PostgresPlatformMobilePersistence,
  mobileWorkspaceProvisioningResourceId
} from "../domains/platform_persistence_postgres_mobile.js";

const tenant = { organizationId: "org-a", spaceId: "space-a" };

test("PostgreSQL mobile provisioning writes atomically through the governed Resource Kernel", async () => {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const client = queryClient(queries, (sql) => {
    if (sql.includes("with saved as")) return { rows: [resourceRow()], rowCount: 1 };
    return { rows: [], rowCount: 0 };
  });
  const persistence = mobilePersistence(client);

  await persistence.commitWorkspaceProvisioning("provisioning-a", {
    payload: {
      provisioningId: "provisioning-a",
      userId: "user-a",
      appId: "mainland-china-shrimp-mobile",
      productId: "mainland-china-shrimp-operations",
      status: "ready"
    },
    createdAt: "2026-08-26T00:00:00.000Z",
    updatedAt: "2026-08-26T00:01:00.000Z"
  }, {
    eventType: "mobile.workspace_provisioning.updated",
    payload: { userId: "user-a", status: "ready" }
  }, tenant);

  const kindWrite = queries.find((query) => query.sql.includes("insert into platform_resource_kinds"));
  assert.equal(kindWrite?.params?.[3], MOBILE_WORKSPACE_PROVISIONING_RESOURCE_KIND);
  const resourceWrite = queries.find((query) => query.sql.includes("with saved as"));
  assert.equal(resourceWrite?.params?.[3], mobileWorkspaceProvisioningResourceId("provisioning-a"));
  assert.equal(resourceWrite?.params?.[5], null);
  assert.match(resourceWrite?.sql ?? "", /insert into platform_resource_versions/u);
  const eventWrite = queries.find((query) => query.sql.includes("insert into platform_events"));
  assert.equal(eventWrite?.params?.[3], "mobile-workspace-provisioning");
  assert.equal(eventWrite?.params?.[4], "mobile.workspace_provisioning.updated");
  assert.doesNotMatch(queries.map((query) => query.sql).join("\n"), /platform_records/u);
});

test("PostgreSQL mobile reads remain tenant scoped and filter push registrations in the kernel", async () => {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const client = queryClient(queries, (sql, params) => {
    if (!sql.includes("select * from platform_resources")) return { rows: [], rowCount: 0 };
    if (params?.includes(MOBILE_PUSH_REGISTRATION_RESOURCE_KIND)) {
      return { rows: [resourceRow({
        resource_id: "mobile-push-registration/registration-a",
        kind_id: MOBILE_PUSH_REGISTRATION_RESOURCE_KIND,
        body: { registrationId: "registration-a", userId: "user-a", status: "active" }
      })], rowCount: 1 };
    }
    return { rows: [resourceRow()], rowCount: 1 };
  });
  const persistence = mobilePersistence(client);

  const provisioning = await persistence.getWorkspaceProvisioning<{ provisioningId: string }>(
    "provisioning-a",
    tenant
  );
  const registrations = await persistence.listPushRegistrations<{ registrationId: string }>(
    "user-a",
    "active",
    tenant,
    25
  );

  assert.equal(provisioning?.payload.provisioningId, "provisioning-a");
  assert.equal(registrations[0]?.payload.registrationId, "registration-a");
  const reads = queries.filter((query) => query.sql.includes("select * from platform_resources"));
  assert.ok(reads.every((query) => query.params?.includes("org-a")));
  assert.ok(reads.every((query) => query.params?.includes("space-a")));
  const pushRead = reads.find((query) => query.params?.includes(MOBILE_PUSH_REGISTRATION_RESOURCE_KIND));
  assert.ok(pushRead?.params?.some((value) => typeof value === "string" && value.includes('"userId":"user-a"')));
  assert.ok(pushRead?.params?.some((value) => typeof value === "string" && value.includes('"status":"active"')));
});

test("PostgreSQL mobile mutation and provisioning locks use the shared advisory lock", async () => {
  const keys: string[] = [];
  const client = queryClient([], () => ({ rows: [], rowCount: 0 }));
  const persistence = new PostgresPlatformMobilePersistence(
    { connect: async () => client } as never,
    async () => undefined,
    async (key, task) => {
      keys.push(key);
      return task();
    }
  );

  assert.equal(await persistence.withMutationLock("mutation-a", async () => "mutation"), "mutation");
  assert.equal(await persistence.withWorkspaceProvisioningLock("workspace-a", async () => "workspace"), "workspace");
  assert.deepEqual(keys, ["mutation-a", "workspace-a"]);
});

function mobilePersistence(client: ReturnType<typeof queryClient>) {
  return new PostgresPlatformMobilePersistence(
    { connect: async () => client } as never,
    async () => undefined,
    async (_key, task) => task()
  );
}

function resourceRow(overrides: Record<string, unknown> = {}) {
  return {
    organization_id: "org-a",
    space_id: "space-a",
    namespace: "platform",
    resource_id: mobileWorkspaceProvisioningResourceId("provisioning-a"),
    kind_id: MOBILE_WORKSPACE_PROVISIONING_RESOURCE_KIND,
    project_id: null,
    name: "provisioning-a",
    status: "active",
    schema_version: 1,
    revision: "1",
    body: { provisioningId: "provisioning-a", userId: "user-a", status: "ready" },
    metadata: {},
    created_at: "2026-08-26T00:00:00.000Z",
    created_by: "user-a",
    updated_at: "2026-08-26T00:01:00.000Z",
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
