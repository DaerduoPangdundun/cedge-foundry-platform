import assert from "node:assert/strict";
import test from "node:test";
import {
  MEMORY_SETTINGS_RESOURCE_ID,
  MEMORY_SETTINGS_RESOURCE_KIND,
  upsertPostgresMemorySettings
} from "../domains/platform_persistence_postgres_memory.js";

test("Memory settings write through the resource kernel without the legacy singleton table", async () => {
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
          resource_id: MEMORY_SETTINGS_RESOURCE_ID,
          kind_id: MEMORY_SETTINGS_RESOURCE_KIND,
          project_id: null,
          name: "Memory settings",
          status: "active",
          schema_version: 1,
          revision: 1,
          body: {
            version: "platform-memory-v1",
            updatedAt: "2026-07-17T00:00:00.000Z",
            frozenSnapshotCharLimit: 20000,
            maxEntries: 1000
          },
          metadata: {},
          created_at: "2026-07-17T00:00:00.000Z",
          created_by: null,
          updated_at: "2026-07-17T00:00:00.000Z",
          updated_by: null,
          archived_at: null
        }],
        rowCount: 1
      };
    }
  };

  await upsertPostgresMemorySettings(client as never, {
    kind: "memory-settings.upsert",
    namespace: "foundry-platform",
    organizationId: "org-a",
    spaceId: "space-a",
    projectId: "project-must-not-reach-platform-settings",
    resourceId: "agent-must-not-reach-platform-settings",
    settings: {
      version: "platform-memory-v1",
      updatedAt: "2026-07-17T00:00:00.000Z",
      frozenSnapshotCharLimit: 20000,
      maxEntries: 1000
    }
  } as never);

  const sql = queries.map((query) => query.sql).join("\n");
  const resourceUpsert = queries.find((query) => query.sql.includes("with saved as"));
  assert.match(sql, /insert into platform_resource_kinds/);
  assert.match(sql, /insert into platform_resources/);
  assert.match(sql, /insert into platform_resource_versions/);
  assert.doesNotMatch(sql, /platform_memory_settings/);
  assert.equal(resourceUpsert?.params?.[5], null);
});
