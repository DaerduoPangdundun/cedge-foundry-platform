import assert from "node:assert/strict";
import test from "node:test";

import {
  databasePhysicalStorageMetric,
  normalizeStorageFootprintRelation,
  normalizeStorageFootprintSummary,
  readPostgresStorageFootprint
} from "./check_foundry_platform_db_storage_footprint.mjs";

test("storage footprint summary separates database, user relations, and overhead", () => {
  assert.equal(databasePhysicalStorageMetric, "database_physical_bytes_v1");
  const relations = [{ totalBytes: 600 }, { totalBytes: 300 }];
  const summary = normalizeStorageFootprintSummary({
    database_bytes: 1600,
    user_relation_bytes: 1200,
    current_schema_relation_bytes: 1000,
    other_schema_relation_bytes: 200,
    user_relations: 4,
    current_schema_relations: 3,
    other_schema_relations: 1,
    temp_files: 7,
    temp_bytes: 8192,
    stats_reset: "2026-08-01T00:00:00.000Z"
  }, relations);

  assert.equal(summary.metric, databasePhysicalStorageMetric);
  assert.equal(summary.databaseBytes, 1600);
  assert.equal(summary.userRelationBytes, 1200);
  assert.equal(summary.databaseOverheadBytes, 400);
  assert.equal(summary.userRelationCoverageRatio, 0.75);
  assert.equal(summary.capturedRelationBytes, 900);
  assert.equal(summary.uncapturedUserRelationBytes, 300);
  assert.equal(summary.tempBytes, 8192);
  assert.equal(summary.statsReset, "2026-08-01T00:00:00.000Z");
});

test("storage footprint relation keys other schemas without collisions", () => {
  const current = normalizeStorageFootprintRelation({
    schema_name: "public",
    relation_name: "platform_events",
    relation_kind: "r",
    row_estimate: 10,
    total_bytes: 100
  }, "public", new Map([["platform_events", "core"]]));
  const other = normalizeStorageFootprintRelation({
    schema_name: "extension",
    relation_name: "platform_events",
    relation_kind: "m",
    total_bytes: 50
  }, "public");

  assert.equal(current.table, "platform_events");
  assert.equal(current.area, "core");
  assert.equal(other.table, "extension.platform_events");
  assert.equal(other.area, "other-schema");
  assert.equal(other.relationKind, "materialized-view");
});

test("storage footprint loading is bounded while totals cover every user relation", async () => {
  const queries = [];
  const client = {
    async query(sql, params) {
      queries.push({ sql, params });
      if (sql.includes("database_bytes")) {
        return { rows: [{
          database_bytes: 2000,
          user_relations: 400,
          current_schema_relations: 390,
          other_schema_relations: 10,
          user_relation_bytes: 1500,
          current_schema_relation_bytes: 1400,
          other_schema_relation_bytes: 100
        }] };
      }
      if (sql.includes("relation_name")) {
        return { rows: [{
          schema_name: "public",
          relation_name: "platform_events",
          relation_kind: "r",
          current_schema_name: "public",
          total_bytes: 900
        }] };
      }
      throw new Error(`unexpected SQL: ${sql}`);
    }
  };

  const footprint = await readPostgresStorageFootprint(client, {
    relationLimit: 5000,
    areaByTable: new Map([["platform_events", "core"]])
  });
  assert.equal(footprint.databaseBytes, 2000);
  assert.equal(footprint.userRelations, 400);
  assert.equal(footprint.capturedRelations, 1);
  assert.equal(footprint.relationsTruncated, true);
  assert.equal(footprint.relationLimit, 250);
  assert.equal(footprint.relations[0].area, "core");
  assert.ok(queries.some(({ sql }) => sql.includes("pg_database_size(current_database())")));
  assert.ok(queries.some(({ sql, params }) => sql.includes("limit $1") && params[0] === 250));
});
