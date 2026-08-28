import assert from "node:assert/strict";
import test from "node:test";
import {
  PostgresPlatformResourceKernelPersistence,
  registerPostgresPlatformResourceKind,
  upsertPostgresPlatformResource,
  upsertPostgresPlatformResourceRelation,
  upsertPostgresPlatformResourceRelations,
  upsertPostgresPlatformResources
} from "../domains/platform_persistence_postgres_resource_kernel.js";
import { POSTGRES_JSONB_BATCH_MAX_BYTES } from "../platform_persistence_postgres_jsonb_batches.js";
import { PlatformPersistenceConflictError } from "../../platform_persistence_helpers.js";

test("resource kernel registers kinds as data instead of DDL constraints", async () => {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      return { rows: [], rowCount: 0 };
    }
  };

  await registerPostgresPlatformResourceKind(client as never, {
    organizationId: "org-a",
    spaceId: "space-a",
    namespace: "foundry-platform",
    kindId: "ontology.source-mapping",
    displayName: "Ontology source mapping",
    scope: "project",
    lifecycle: "versioned",
    currentSchemaVersion: 1,
    jsonSchema: { type: "object" }
  });

  assert.ok(queries.some((query) => query.sql.includes("insert into platform_resource_kinds")));
  assert.ok(queries.every((query) => !query.sql.includes("alter table")));
});

test("resource kernel atomically advances the current resource and immutable version", async () => {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      if (!sql.includes("with saved as")) return { rows: [], rowCount: 0 };
      return {
        rows: [{
          organization_id: "org-a",
          space_id: "space-a",
          namespace: "foundry-platform",
          resource_id: "settings",
          kind_id: "platform.aip-control.settings",
          project_id: null,
          name: "AIP Control settings",
          status: "active",
          schema_version: 1,
          revision: "2",
          body: { version: 1 },
          metadata: {},
          created_at: "2026-07-17T00:00:00.000Z",
          created_by: "admin",
          updated_at: "2026-07-17T00:01:00.000Z",
          updated_by: "admin",
          archived_at: null
        }],
        rowCount: 1
      };
    }
  };

  const saved = await upsertPostgresPlatformResource(client as never, {
    organizationId: "org-a",
    spaceId: "space-a",
    namespace: "foundry-platform",
    resourceId: "settings",
    kindId: "platform.aip-control.settings",
    name: "AIP Control settings",
    schemaVersion: 1,
    body: { version: 1 },
    changedAt: "2026-07-17T00:01:00.000Z",
    changedBy: "admin"
  });

  const write = queries.find((query) => query.sql.includes("with saved as"));
  assert.match(write?.sql ?? "", /insert into platform_resources/);
  assert.match(write?.sql ?? "", /\$6::text/);
  assert.match(write?.sql ?? "", /platform_resources\.revision \+ 1/);
  assert.match(write?.sql ?? "", /insert into platform_resource_versions/);
  assert.equal(saved.revision, 2);
  assert.deepEqual(saved.body, { version: 1 });
});

test("resource kernel enforces expectedUpdatedAt inside the current-resource upsert", async () => {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      return { rows: [], rowCount: 0 };
    }
  };

  await assert.rejects(
    () => upsertPostgresPlatformResource(client as never, {
      organizationId: "org-a",
      spaceId: "space-a",
      namespace: "foundry-platform",
      resourceId: "settings",
      kindId: "platform.aip-control.settings",
      name: "AIP Control settings",
      schemaVersion: 1,
      body: { version: 2 },
      changedAt: "2026-07-17T00:02:00.000Z",
      expectedUpdatedAt: "2026-07-17T00:01:00.000Z"
    }),
    PlatformPersistenceConflictError
  );

  const write = queries.find((query) => query.sql.includes("with saved as"));
  assert.match(write?.sql ?? "", /platform_resources\.updated_at = \$15::timestamptz/);
  assert.equal(write?.params?.at(-1), "2026-07-17T00:01:00.000Z");
});

test("resource kernel upserts governed relations against resource foreign keys", async () => {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      if (!sql.includes("insert into platform_resource_relations")) return { rows: [], rowCount: 0 };
      return {
        rows: [{
          organization_id: "org-a",
          space_id: "space-a",
          namespace: "foundry-platform",
          relation_id: "relation-a",
          relation_kind: "platform.depends-on",
          source_resource_id: "resource-a",
          target_resource_id: "resource-b",
          metadata: { reason: "test" },
          created_at: "2026-07-17T00:00:00.000Z",
          created_by: "admin"
        }],
        rowCount: 1
      };
    }
  };

  const saved = await upsertPostgresPlatformResourceRelation(client as never, {
    organizationId: "org-a",
    spaceId: "space-a",
    namespace: "foundry-platform",
    relationId: "relation-a",
    relationKind: "platform.depends-on",
    sourceResourceId: "resource-a",
    targetResourceId: "resource-b",
    metadata: { reason: "test" },
    createdAt: "2026-07-17T00:00:00.000Z",
    createdBy: "admin"
  });

  const write = queries.find((query) => query.sql.includes("insert into platform_resource_relations"));
  assert.match(write?.sql ?? "", /on conflict \(organization_id, space_id, namespace, relation_id\)/);
  assert.equal(saved.relationId, "relation-a");
  assert.deepEqual(saved.metadata, { reason: "test" });
});

test("resource kernel bounds large resource and relation payloads by encoded bytes", async () => {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      const encodedRows = typeof params?.[0] === "string" && String(params[0]).startsWith("[")
        ? String(params[0])
        : "[]";
      const rows = JSON.parse(encodedRows) as unknown[];
      return { rows: [], rowCount: rows.length };
    }
  };
  const largeValue = "x".repeat(3 * 1024 * 1024);

  await upsertPostgresPlatformResources(client as never, Array.from({ length: 3 }, (_, index) => ({
    organizationId: "org-a",
    spaceId: "space-a",
    namespace: "foundry-platform",
    resourceId: `resource-${index}`,
    kindId: "platform.test.resource",
    name: `Resource ${index}`,
    schemaVersion: 1,
    body: { details: `${largeValue}-${index}` },
    changedAt: "2026-07-17T00:01:00.000Z",
    changedBy: "admin"
  })));
  await upsertPostgresPlatformResourceRelations(client as never, Array.from({ length: 3 }, (_, index) => ({
    organizationId: "org-a",
    spaceId: "space-a",
    namespace: "foundry-platform",
    relationId: `relation-${index}`,
    relationKind: "platform.depends-on",
    sourceResourceId: `resource-${index}`,
    targetResourceId: `resource-${index + 1}`,
    metadata: { details: `${largeValue}-${index}` },
    createdAt: "2026-07-17T00:00:00.000Z",
    createdBy: "admin"
  })));

  const resourceWrites = queries.filter((query) => query.sql.includes("insert into platform_resource_versions"));
  const relationWrites = queries.filter((query) => query.sql.includes("insert into platform_resource_relations"));
  assert.deepEqual(resourceWrites.map((query) => JSON.parse(String(query.params?.[0])).length), [2, 1]);
  assert.deepEqual(relationWrites.map((query) => JSON.parse(String(query.params?.[0])).length), [2, 1]);
  assert.ok([...resourceWrites, ...relationWrites].every((query) =>
    Buffer.byteLength(String(query.params?.[0]), "utf8") <= 8 * 1024 * 1024
  ));
});

test("resource kernel rejects an oversized atomic resource before issuing SQL", async () => {
  let queryCount = 0;
  const client = {
    query: async () => {
      queryCount += 1;
      return { rows: [], rowCount: 0 };
    }
  };

  await assert.rejects(
    () => upsertPostgresPlatformResource(client as never, {
      organizationId: "org-a",
      spaceId: "space-a",
      namespace: "foundry-platform",
      resourceId: "oversized-resource",
      kindId: "platform.test.resource",
      name: "Oversized resource",
      schemaVersion: 1,
      body: { details: "x".repeat(POSTGRES_JSONB_BATCH_MAX_BYTES) },
      changedAt: "2026-08-09T00:00:00.000Z"
    }),
    /JSONB resource body is .* exceeds the 8388608-byte value limit/
  );
  assert.equal(queryCount, 0);
});

test("resource kernel uses bounded keyset pages for resources, versions, and relations", async () => {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const resourceRows = ["resource-a", "resource-b"].map((resourceId, index) => ({
    organization_id: "org-a",
    space_id: "space-a",
    namespace: "foundry-platform",
    resource_id: resourceId,
    kind_id: "platform.test.resource",
    project_id: null,
    name: resourceId,
    status: "active",
    schema_version: 1,
    revision: "2",
    body: { resourceId },
    metadata: {},
    created_at: "2026-07-17T00:00:00.000Z",
    created_by: null,
    updated_at: `2026-07-17T00:0${2 - index}:00.000Z`,
    updated_by: null,
    archived_at: null
  }));
  const versionRows = [2, 1].map((revision) => ({
    organization_id: "org-a",
    space_id: "space-a",
    namespace: "foundry-platform",
    resource_id: "resource-a",
    revision: String(revision),
    kind_id: "platform.test.resource",
    project_id: null,
    name: "resource-a",
    status: "active",
    schema_version: 1,
    body: { revision },
    metadata: {},
    change_kind: revision === 1 ? "created" : "updated",
    changed_at: `2026-07-17T00:0${revision}:00.000Z`,
    changed_by: null
  }));
  const relationRows = ["resource-b", "resource-c"].map((targetResourceId) => ({
    organization_id: "org-a",
    space_id: "space-a",
    namespace: "foundry-platform",
    relation_id: `relation-${targetResourceId}`,
    relation_kind: "platform.depends-on",
    source_resource_id: "resource-a",
    target_resource_id: targetResourceId,
    metadata: {},
    created_at: "2026-07-17T00:00:00.000Z",
    created_by: null
  }));
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      if (sql.includes("from platform_resource_versions")) return { rows: versionRows, rowCount: 2 };
      if (sql.includes("from platform_resource_relations")) return { rows: relationRows, rowCount: 2 };
      if (sql.includes("from platform_resources")) return { rows: resourceRows, rowCount: 2 };
      return { rows: [], rowCount: 0 };
    },
    release: () => undefined
  };
  const persistence = new PostgresPlatformResourceKernelPersistence({
    connect: async () => client
  } as never, async () => undefined);

  const resources = await persistence.listResources({
    organizationId: "org-a",
    spaceId: "space-a",
    namespace: "foundry-platform",
    kindId: "platform.test.resource",
    bodyContains: { resourceType: "runtime-workshop" },
    limit: 1
  });
  const versions = await persistence.listResourceVersions(
    "foundry-platform",
    "resource-a",
    { organizationId: "org-a", spaceId: "space-a", limit: 1 }
  );
  const relations = await persistence.listRelations({
    organizationId: "org-a",
    spaceId: "space-a",
    namespace: "foundry-platform",
    resourceId: "resource-a",
    direction: "outgoing",
    limit: 1
  });

  assert.equal(resources.resources.length, 1);
  assert.deepEqual(resources.nextCursor, {
    updatedAt: "2026-07-17T00:02:00.000Z",
    resourceId: "resource-a"
  });
  assert.equal(versions.versions[0]?.revision, 2);
  assert.deepEqual(versions.nextCursor, { revision: 2 });
  assert.equal(relations.relations[0]?.targetResourceId, "resource-b");
  assert.deepEqual(relations.nextCursor, {
    relationKind: "platform.depends-on",
    otherResourceId: "resource-b"
  });
  assert.ok(queries.some((query) => query.sql.includes("order by updated_at desc, resource_id asc")));
  assert.ok(queries.some((query) => query.sql.includes("body @>") && query.params?.includes('{"resourceType":"runtime-workshop"}')));
  assert.ok(queries.some((query) => query.sql.includes("order by revision desc")));
  assert.ok(queries.some((query) => query.sql.includes("order by relation_kind asc, target_resource_id asc")));
});
