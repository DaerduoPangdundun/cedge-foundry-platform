import assert from "node:assert/strict";
import test from "node:test";
import type { MarketplaceConnectedHub } from "#shared/marketplace";
import {
  MARKETPLACE_CONNECTED_HUB_RESOURCE_KIND,
  PostgresMarketplaceConnectedHubPersistence,
  connectedHubResourceId,
} from "../domains/platform_persistence_postgres_marketplace_connected_hubs.js";

test("connected hubs persist through the governed versioned Resource Kernel with atomic concurrency", async () => {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      if (!sql.includes("with saved as")) return { rows: [], rowCount: 0 };
      return { rows: [resourceRow(hub())], rowCount: 1 };
    },
    release: () => undefined,
  };
  let readyCalls = 0;
  const persistence = new PostgresMarketplaceConnectedHubPersistence(
    { connect: async () => client } as never,
    async () => { readyCalls += 1; },
  );

  await persistence.upsertHub("runtime-a", hub(), {
    createdAt: "2026-08-14T00:00:00.000Z",
    updatedAt: "2026-08-14T00:01:00.000Z",
    expectedUpdatedAt: "2026-08-14T00:00:00.000Z",
  }, { organizationId: "org-a", spaceId: "space-a" });

  assert.equal(readyCalls, 1);
  const kindWrite = queries.find((query) => query.sql.includes("insert into platform_resource_kinds"));
  assert.equal(kindWrite?.params?.[3], MARKETPLACE_CONNECTED_HUB_RESOURCE_KIND);
  const resourceWrite = queries.find((query) => query.sql.includes("with saved as"));
  assert.equal(resourceWrite?.params?.[3], connectedHubResourceId("hub-a"));
  assert.equal(resourceWrite?.params?.at(-1), "2026-08-14T00:00:00.000Z");
  assert.match(resourceWrite?.sql ?? "", /insert into platform_resource_versions/);
});

test("connected hub reads are tenant-scoped and kind-filtered", async () => {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const row = resourceRow(hub());
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      if (sql.includes("from platform_resources")) return { rows: [row], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    },
    release: () => undefined,
  };
  const persistence = new PostgresMarketplaceConnectedHubPersistence(
    { connect: async () => client } as never,
    async () => undefined,
  );

  const hubs = await persistence.listHubs("runtime-a", {
    organizationId: "org-a",
    spaceId: "space-a",
  });
  const stored = await persistence.getHub("runtime-a", "hub-a", {
    organizationId: "org-a",
    spaceId: "space-a",
  });

  assert.deepEqual(hubs.map((item) => item.payload.hubId), ["hub-a"]);
  assert.equal(stored?.payload.hubId, "hub-a");
  const listQuery = queries.find((query) => query.sql.includes("kind_id ="));
  assert.ok(listQuery?.params?.includes("org-a"));
  assert.ok(listQuery?.params?.includes("space-a"));
  assert.ok(listQuery?.params?.includes(MARKETPLACE_CONNECTED_HUB_RESOURCE_KIND));
});

function hub(): MarketplaceConnectedHub {
  return {
    hubId: "hub-a",
    name: "Apollo",
    hubUrl: "https://hub.example.com",
    apolloSpaceId: "space-a",
    clientId: "client-a",
    clientSecretRef: "marketplace:connected-hub:hub-a:client-secret",
    connection: { status: "valid", checkedAt: "2026-08-14T00:01:00.000Z" },
    publishingStoreIds: ["store-a"],
    thirdPartyInstallationsEnabled: false,
    installationPolicy: {
      deniedResourceKinds: [],
      spaceRestriction: { mode: "any" },
      organizationMarkingIds: [],
      mandatoryMarkingIds: [],
    },
    updatedAt: "2026-08-14T00:01:00.000Z",
    updatedBy: "admin",
  };
}

function resourceRow(value: MarketplaceConnectedHub) {
  return {
    organization_id: "org-a",
    space_id: "space-a",
    namespace: "runtime-a",
    resource_id: connectedHubResourceId(value.hubId),
    kind_id: MARKETPLACE_CONNECTED_HUB_RESOURCE_KIND,
    project_id: null,
    name: value.name,
    status: "active",
    schema_version: 1,
    revision: "2",
    body: value,
    metadata: {},
    created_at: "2026-08-14T00:00:00.000Z",
    created_by: "admin",
    updated_at: "2026-08-14T00:01:00.000Z",
    updated_by: "admin",
    archived_at: null,
  };
}
