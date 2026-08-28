import assert from "node:assert/strict";
import test from "node:test";

import {
  defaultObjectIndexDeltaHealthThresholds,
  loadObjectIndexDeltaHealth,
  normalizeObjectIndexDeltaHealth,
  objectIndexDeltaTablesPresent,
  objectIndexStorageWatchTables
} from "./check_foundry_platform_db_storage_object_index.mjs";

test("Object Index delta storage watch list covers physical and active routing tables", () => {
  const names = new Set(objectIndexStorageWatchTables.map(({ table }) => table));
  assert.deepEqual(names, new Set([
    "platform_object_index_snapshots",
    "platform_object_index_snapshot_object_refs",
    "platform_indexed_objects",
    "platform_object_providers",
    "platform_object_links",
    "platform_active_indexed_objects",
    "platform_active_object_providers",
    "platform_active_object_links",
    "platform_materialization_jobs"
  ]));
  assert.equal(
    objectIndexDeltaTablesPresent(objectIndexStorageWatchTables.map(({ table }) => ({ table, present: true }))),
    true
  );
  assert.equal(
    objectIndexDeltaTablesPresent(objectIndexStorageWatchTables.slice(1).map(({ table }) => ({ table, present: true }))),
    false
  );
});

test("Object Index delta health accepts a shallow consistent active snapshot", () => {
  const health = normalizeObjectIndexDeltaHealth({
    latest_namespaces: 2,
    delta_namespaces: 1,
    max_delta_depth: 3,
    physical_objects: 120,
    active_objects: 100,
    physical_providers: 10,
    active_providers: 10,
    physical_links: 20,
    active_links: 20
  });

  assert.equal(health.status, "ok");
  assert.equal(health.objectAmplificationRatio, 1.2);
  assert.deepEqual(health.reasons, []);
});

test("Object Index delta health makes locator and lineage corruption critical", () => {
  const health = normalizeObjectIndexDeltaHealth({
    max_delta_depth: 4,
    chain_mismatch_namespaces: 1,
    latest_total_mismatch_namespaces: 2,
    dangling_object_locators: 3,
    dangling_provider_locators: 1,
    dangling_link_locators: 2,
    dangling_snapshot_object_refs: 4,
    reference_coverage_mismatch_namespaces: 1
  });

  assert.equal(health.status, "critical");
  assert.deepEqual(health.reasons, [
    "dangling_object_locators",
    "dangling_provider_locators",
    "dangling_link_locators",
    "dangling_snapshot_object_references",
    "snapshot_reference_coverage_mismatch",
    "latest_snapshot_total_mismatch",
    "delta_chain_depth_mismatch"
  ]);
});

test("Object Index delta health warns before squash and escalates runaway amplification", () => {
  const warning = normalizeObjectIndexDeltaHealth({
    max_delta_depth: defaultObjectIndexDeltaHealthThresholds.warnDeltaDepth,
    warning_depth_namespaces: 1,
    stale_compactions: 1,
    recent_failed_compactions: 1,
    orphan_storage_segments: 2,
    stale_storage_segment_gc: 1,
    storage_segments_with_objects: 3,
    unscanned_storage_segments: 1,
    oldest_storage_segment_gc_scanned_at: "2026-08-09T00:00:00.000Z",
    physical_objects: 399,
    active_objects: 100
  });
  assert.equal(warning.status, "attention");
  assert.deepEqual(warning.reasons, [
    "delta_depth_nears_squash_threshold",
    "stale_object_index_compaction",
    "recent_failed_object_index_compaction",
    "orphan_object_index_storage_segments",
    "stale_object_index_storage_segment_gc"
  ]);
  assert.equal(warning.storageSegmentsWithObjects, 3);
  assert.equal(warning.unscannedStorageSegments, 1);
  assert.equal(warning.staleStorageSegmentGc, 1);
  assert.equal(warning.oldestStorageSegmentGcScannedAt, "2026-08-09T00:00:00.000Z");

  const critical = normalizeObjectIndexDeltaHealth({
    physical_objects: 1600,
    active_objects: 100
  });
  assert.equal(critical.status, "critical");
  assert.deepEqual(critical.reasons, ["object_storage_amplification_critical"]);
});

test("Object Index delta candidate output is bounded and explains repair priority", async () => {
  const queries = [];
  const client = {
    async query(sql, values) {
      queries.push({ sql, values });
      if (sql.includes("object_index_delta_health_summary")) {
        return {
          rows: [{
            latest_namespaces: 1,
            delta_namespaces: 1,
            max_delta_depth: 16,
            warning_depth_namespaces: 1,
            squash_due_namespaces: 1,
            physical_objects: 11,
            active_objects: 10,
            physical_providers: 1,
            active_providers: 1,
            physical_links: 2,
            active_links: 2
          }]
        };
      }
      if (sql.includes("object_index_delta_health_candidates")) {
        return {
          rows: [{
            organization_id: "org",
            space_id: "space",
            namespace: "ontology",
            snapshot_id: "snapshot-16",
            delta_depth: 16,
            total_objects: 10,
            active_objects: 9,
            total_links: 2,
            active_links: 2,
            generated_at: "2026-08-10T00:00:00.000Z"
          }]
        };
      }
      throw new Error(`unexpected query: ${sql}`);
    }
  };

  const health = await loadObjectIndexDeltaHealth(client, 7);
  assert.equal(health.status, "attention");
  assert.deepEqual(health.candidates[0].reasons, [
    "delta_squash_due",
    "latest_snapshot_total_mismatch"
  ]);
  assert.deepEqual(queries[0].values, [12, 16, 32, 900]);
  assert.deepEqual(queries[1].values, [12, 7]);
  assert.match(queries[0].sql, /not exists[\s\S]+platform_indexed_objects/);
  assert.match(queries[0].sql, /chain_mismatch_namespaces/);
  assert.match(queries[0].sql, /reference_coverage_mismatch_namespaces/);
  assert.match(queries[0].sql, /dangling_snapshot_object_refs/);
  assert.match(queries[0].sql, /orphan_storage_segments/);
  assert.match(queries[0].sql, /stale_storage_segment_gc/);
  assert.match(queries[0].sql, /storageGcScannedAt/);
  assert.match(queries[1].sql, /snapshots\.indexed_at as generated_at/);
  assert.match(queries[1].sql, /limit \$2::integer/);
});
