import assert from "node:assert/strict";
import test from "node:test";
import type { FoundryConfigDraftRecord } from "#shared/foundry-config";
import {
  PostgresMarketplaceCatalogProjectionPersistence,
  upsertPostgresMarketplaceCatalogProjection
} from "../domains/platform_persistence_postgres_marketplace_catalog.js";

test("Marketplace catalog publication uses a tenant lock and current-key upsert", async () => {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      return { rows: [], rowCount: 0 };
    }
  };

  await upsertPostgresMarketplaceCatalogProjection(client as never, {
    kind: "foundry-config.published-draft.upsert",
    namespace: "runtime-a",
    organizationId: "org-a",
    spaceId: "space-a",
    recordId: "record-a",
    updatedAt: "2026-08-02T00:00:00.000Z",
    draft: publishedDraft()
  });

  assert.ok(queries.some((query) => query.sql.includes("pg_advisory_xact_lock")));
  const deleteQuery = queries.find((query) => query.sql.includes("delete from platform_marketplace_catalog_projection"));
  assert.ok(deleteQuery);
  assert.deepEqual(deleteQuery.params, ["org-a", "space-a", "runtime-a", "record-a"]);
  const upsertQuery = queries.find((query) => query.sql.includes("jsonb_to_recordset"));
  assert.ok(upsertQuery);
  assert.match(upsertQuery.sql, /on conflict \(organization_id, space_id, namespace, entry_kind, entry_id\)/u);
  assert.match(upsertQuery.sql, /excluded\.published_at[\s\S]*platform_marketplace_catalog_projection\.published_at/u);
  assert.deepEqual(upsertQuery.params?.slice(0, 3), ["org-a", "space-a", "runtime-a"]);
  const rows = JSON.parse(String(upsertQuery.params?.[3])) as Array<{ entry_id: string }>;
  assert.equal(rows[0]?.entry_id, JSON.stringify(["starter", "1.0.0"]));
  assert.equal(String(upsertQuery.params?.[3]).includes("\\u0000"), false);
});

test("Marketplace catalog projection uses a tenant keyset page and returns the next cursor", async () => {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      if (sql.includes("from platform_marketplace_catalog_projection")) {
        return {
          rows: Array.from({ length: 501 }, (_, index) => ({
            entry_kind: "product",
            entry_id: `product-${String(index).padStart(3, "0")}`,
            source_record_id: `record-${index}`,
            source_draft_id: `draft-${index}`,
            source_published_version: null,
            published_at: "2026-08-02T00:00:00.000Z",
            published_by: "builder",
            payload: {}
          })),
          rowCount: 501
        };
      }
      return { rows: [], rowCount: 0 };
    },
    release: () => undefined
  };
  const persistence = new PostgresMarketplaceCatalogProjectionPersistence(
    { connect: async () => client } as never,
    async () => undefined
  );

  const page = await persistence.listCurrentEntriesPage("runtime-a", {
    organizationId: "org-a",
    spaceId: "space-a",
    limit: 500,
    cursor: { entryKind: "product", entryId: "product-000" }
  });

  assert.equal(page.entries.length, 500);
  assert.deepEqual(page.nextCursor, { entryKind: "product", entryId: "product-499" });
  const pageQuery = queries.find((query) => query.sql.includes("from platform_marketplace_catalog_projection"));
  assert.ok(pageQuery);
  assert.match(pageQuery.sql, /entry_kind > \$4/u);
  assert.match(pageQuery.sql, /order by entry_kind, entry_id/u);
  assert.equal(pageQuery.params?.at(-1), 501);
});

test("Marketplace catalog rebuild bounds large projection payloads by encoded bytes", async () => {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      return { rows: [], rowCount: 0 };
    },
    release: () => undefined
  };
  const persistence = new PostgresMarketplaceCatalogProjectionPersistence(
    { connect: async () => client } as never,
    async () => undefined
  );
  const largeDescription = "x".repeat(3 * 1024 * 1024);

  await persistence.rebuild({
    namespace: "runtime-a",
    organizationId: "org-a",
    spaceId: "space-a",
    records: Array.from({ length: 3 }, (_, index) => ({
      ...publishedDraft(),
      draftId: `store-draft-${index}`,
      payload: {
        marketplaceStore: {
          storeId: `store-${index}`,
          projectId: `project-${index}`,
          name: `Store ${index}`,
          description: `${largeDescription}-${index}`,
          kind: "local",
          owner: "Platform",
          tags: []
        }
      }
    }))
  });

  const writes = queries.filter((item) =>
    item.sql.trimStart().startsWith("insert into platform_marketplace_catalog_projection")
      && item.sql.includes("jsonb_to_recordset")
  );
  assert.deepEqual(writes.map((item) => JSON.parse(String(item.params?.[3])).length), [2, 1]);
  assert.ok(writes.every((item) => Buffer.byteLength(String(item.params?.[3]), "utf8") <= 8 * 1024 * 1024));
});

function publishedDraft(): FoundryConfigDraftRecord {
  return {
    draftId: "catalog-draft",
    kind: "workspace",
    title: "catalog-draft",
    status: "published",
    createdAt: "2026-08-02T00:00:00.000Z",
    updatedAt: "2026-08-02T00:00:00.000Z",
    publishedAt: "2026-08-02T00:00:00.000Z",
    createdBy: "builder",
    publishedBy: "builder",
    payload: {
      marketplaceProduct: {
        productId: "starter",
        storeId: "local-store",
        name: "Starter",
        summary: "Starter",
        description: "Starter product",
        category: "Applications",
        version: "1.0.0",
        releaseChannel: "release",
        icon: "applications",
        tags: [],
        updatedAt: "2026-08-02T00:00:00.000Z",
        builder: "Platform",
        content: {
          ontologyObjects: [],
          actionTypes: [],
          toolboxes: [],
          scenarios: [],
          codeTemplates: [],
          dataSources: []
        },
        inputs: [],
        changelog: []
      }
    },
    notes: []
  };
}
