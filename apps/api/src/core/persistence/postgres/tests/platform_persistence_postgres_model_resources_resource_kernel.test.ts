import assert from "node:assert/strict";
import test from "node:test";
import {
  MODEL_RESOURCE_REGISTRY_RESOURCE_ID,
  MODEL_RESOURCE_REGISTRY_RESOURCE_KIND,
  upsertPostgresModelResourceRegistry
} from "../domains/platform_persistence_postgres_model_resources.js";

test("Model resource registry writes through the resource kernel without the legacy singleton table", async () => {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const registry = {
    version: 1 as const,
    generatedAt: "2026-07-17T00:00:00.000Z",
    assets: [],
    endpoints: [],
    bindings: [],
    vectorIndexes: []
  };
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      if (!sql.includes("with saved as")) return { rows: [], rowCount: 0 };
      return {
        rows: [{
          organization_id: "org-a",
          space_id: "space-a",
          namespace: "foundry-platform",
          resource_id: MODEL_RESOURCE_REGISTRY_RESOURCE_ID,
          kind_id: MODEL_RESOURCE_REGISTRY_RESOURCE_KIND,
          project_id: null,
          name: "Model resource registry",
          status: "active",
          schema_version: 1,
          revision: 1,
          body: registry,
          metadata: {},
          created_at: registry.generatedAt,
          created_by: null,
          updated_at: registry.generatedAt,
          updated_by: null,
          archived_at: null
        }],
        rowCount: 1
      };
    }
  };

  await upsertPostgresModelResourceRegistry(client as never, {
    kind: "model-resource-registry.upsert",
    namespace: "foundry-platform",
    organizationId: "org-a",
    spaceId: "space-a",
    registry
  });

  const sql = queries.map((query) => query.sql).join("\n");
  assert.match(sql, /insert into platform_resource_kinds/);
  assert.match(sql, /insert into platform_resources/);
  assert.match(sql, /insert into platform_resource_versions/);
  assert.doesNotMatch(sql, /platform_model_resource_registries/);
});
