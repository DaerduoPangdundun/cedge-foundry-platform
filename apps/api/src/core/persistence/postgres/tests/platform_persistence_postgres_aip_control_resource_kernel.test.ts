import assert from "node:assert/strict";
import test from "node:test";
import {
  AIP_CONTROL_SETTINGS_RESOURCE_ID,
  AIP_CONTROL_SETTINGS_RESOURCE_KIND,
  upsertPostgresAipControlSettings
} from "../domains/platform_persistence_postgres_aip_control.js";

test("AIP Control settings write through the resource kernel without the legacy singleton table", async () => {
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
          resource_id: AIP_CONTROL_SETTINGS_RESOURCE_ID,
          kind_id: AIP_CONTROL_SETTINGS_RESOURCE_KIND,
          project_id: null,
          name: "AIP Control settings",
          status: "active",
          schema_version: 1,
          revision: 1,
          body: { version: 1 },
          metadata: {},
          created_at: "2026-07-17T00:00:00.000Z",
          created_by: "admin",
          updated_at: "2026-07-17T00:00:00.000Z",
          updated_by: "admin",
          archived_at: null
        }],
        rowCount: 1
      };
    }
  };

  await upsertPostgresAipControlSettings(client as never, {
    kind: "aip-control.settings.upsert",
    namespace: "foundry-platform",
    organizationId: "org-a",
    spaceId: "space-a",
    settings: {
      version: 1,
      updatedAt: "2026-07-17T00:00:00.000Z",
      updatedBy: "admin",
      registeredModels: [],
      defaultChatModelId: "chat-default",
      defaultEmbeddingModelId: "embedding-default"
    } as never
  });

  const sql = queries.map((query) => query.sql).join("\n");
  assert.match(sql, /insert into platform_resource_kinds/);
  assert.match(sql, /insert into platform_resources/);
  assert.match(sql, /insert into platform_resource_versions/);
  assert.doesNotMatch(sql, /platform_aip_control_settings/);
});
