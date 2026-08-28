import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PostgresPlatformObjectIndexPersistence } from "../domains/platform_persistence_postgres_object_index.js";
import { readConsolidatedBaselineModule } from "./schema_test_support.js";

const martinTileSchema = readConsolidatedBaselineModule("81_database_hardening.sql");
const objectSecurityRlsSchema = readConsolidatedBaselineModule("zz_object_security_rls.sql");

describe("Postgres Object Tile persistence", () => {
  it("computes coverage from exact ObjectSet membership in the tenant snapshot", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const persistence = persistenceWithQuery(queries, (sql) => sql.includes("with selected_set")
      ? {
          rows: [{
            object_set_exists: true,
            object_set_members: 4,
            indexed_objects: 4,
            spatial_objects: 3,
            spatial_features: 3
          }],
          rowCount: 1
        }
      : { rows: [], rowCount: 0 });

    const coverage = await persistence.getObjectSetTileCoverage(
      "foundry",
      "set-vessels",
      ["position"],
      { organizationId: "org-one", spaceId: "space-one" },
      { kind: "object_security_disabled", reason: "trusted_maintenance" }
    );
    assert.deepEqual(coverage, {
      objectSetMembers: 4,
      indexedObjects: 4,
      spatialObjects: 3,
      spatialFeatures: 3,
      state: "partial"
    });
    const query = queries.find(({ sql }) => sql.includes("with selected_set"));
    assert.ok(query);
    assert.match(query.sql, /platform_object_set_members/);
    assert.match(query.sql, /platform_active_indexed_object_spatial_points/);
    assert.match(query.sql, /platform_active_indexed_object_spatial_shapes/);
    assert.match(query.sql, /union all/);
    assert.match(query.sql, /collection_kind = 'object_set'/);
    assert.match(query.sql, /join platform_active_indexed_objects_view object_record/);
    assert.doesNotMatch(query.sql, /latest_object_index_snapshot_id/);
    assert.match(query.sql, /point\.binding_id = any\(\$5::text\[\]\)/);
    assert.match(query.sql, /shape\.binding_id = any\(\$5::text\[\]\)/);
    assert.deepEqual(query.params, [
      "org-one",
      "space-one",
      "foundry",
      "set-vessels",
      ["position"]
    ]);
  });

  it("publishes ObjectSet MVT through the governed Martin function source", () => {
    assert.match(martinTileSchema, /function platform_object_set_points\s*\(/i);
    assert.match(martinTileSchema, /query_params json/i);
    assert.match(martinTileSchema, /set_config\('foundry\.organization_id'/i);
    assert.match(martinTileSchema, /set_config\('foundry\.space_id'/i);
    assert.match(objectSecurityRlsSchema, /securityContextDigest/i);
    assert.match(objectSecurityRlsSchema, /set_config\('foundry\.object_security_plan'/i);
    assert.match(martinTileSchema, /platform_object_set_members/i);
    assert.match(martinTileSchema, /platform_indexed_object_spatial_points/i);
    assert.match(martinTileSchema, /platform_indexed_object_spatial_shapes/i);
    assert.match(martinTileSchema, /st_asmvtgeom/i);
    assert.match(martinTileSchema, /st_asmvt\(candidates, 'objects'/i);
    assert.doesNotMatch(martinTileSchema, /security definer/i);
  });
});

function persistenceWithQuery(
  queries: Array<{ sql: string; params?: unknown[] }>,
  result: (sql: string) => { rows: unknown[]; rowCount: number }
): PostgresPlatformObjectIndexPersistence {
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      return result(sql);
    },
    release: () => undefined
  };
  return new PostgresPlatformObjectIndexPersistence({
    connect: async () => client
  } as never, async () => undefined);
}
