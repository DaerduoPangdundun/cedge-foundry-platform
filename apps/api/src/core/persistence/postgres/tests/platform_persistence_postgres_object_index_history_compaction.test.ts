import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { encodePlatformObjectSetMemberCursor } from "../../../../platform/objects/platform_object_index_persistence.js";
import { PostgresPlatformObjectIndexPersistence } from "../domains/platform_persistence_postgres_object_index.js";
import { objectIndexDeltaSquashWithinMutationBudget } from "../domains/platform_persistence_postgres_object_index_compaction_support.js";
import { TRUSTED_OBJECT_INDEX_MAINTENANCE_SECURITY } from "../../../../platform/objects/platform_object_index_security_plan.js";

describe("PostgresPlatformObjectIndexPersistence history and lifecycle", () => {
  it("budgets both deleted and replacement references before delta squash", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return {
          rows: [{
            object_rows: 10,
            provider_rows: 2,
            link_rows: 1,
            existing_object_reference_rows: 990,
            existing_provider_reference_rows: 0,
            existing_link_reference_rows: 0
          }],
          rowCount: 1
        };
      }
    };

    const withinBudget = await objectIndexDeltaSquashWithinMutationBudget(
      client as never,
      { organizationId: "org-one", spaceId: "space-one" },
      "namespace-one",
      "snapshot-latest",
      1_000
    );

    assert.equal(withinBudget, false);
    assert.equal(queries.length, 1);
    assert.deepEqual(queries[0]?.params, [
      "org-one",
      "space-one",
      "namespace-one",
      1_001,
      "snapshot-latest"
    ]);
    for (const table of [
      "platform_object_index_snapshot_object_refs",
      "platform_object_index_snapshot_provider_refs",
      "platform_object_index_snapshot_link_refs"
    ]) {
      assert.match(queries[0]?.sql ?? "", new RegExp(`from ${table}`));
    }
    assert.match(queries[0]?.sql ?? "", /logical_snapshot_id = \$5 limit \$4/);
  });

  it("uses ordinal keyset pagination for ObjectSet member pages", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return {
          rows: sql.includes("from platform_object_set_members")
            ? [
              { collection_kind: "saved_object_set", object_set_id: "set-one", object_type_id: "Part", object_id: "P-101", ordinal: 101 },
              { collection_kind: "saved_object_set", object_set_id: "set-one", object_type_id: "Part", object_id: "P-102", ordinal: 102 },
              { collection_kind: "saved_object_set", object_set_id: "set-one", object_type_id: "Part", object_id: "P-103", ordinal: 103 }
            ]
            : [],
          rowCount: 3
        };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformObjectIndexPersistence({ connect: async () => client } as never, async () => undefined);

    const cursor = encodePlatformObjectSetMemberCursor({ ordinal: 100 });
    const result = await persistence.queryObjectSetMembers("foundry", "saved_object_set", "set-one", {
      organizationId: "platform",
      spaceId: "platform-default",
      limit: 2,
      cursor
    });

    const query = queries.find((item) => item.sql.includes("from platform_object_set_members"));
    assert.ok(query);
    assert.match(query.sql, /ordinal > \$6/);
    assert.match(query.sql, /order by ordinal asc/);
    assert.doesNotMatch(query.sql, /\boffset\b/i);
    assert.equal(query.params?.[5], 100);
    assert.equal(query.params?.[6], 3);
    assert.deepEqual(result.members.map((member) => member.objectId), ["P-101", "P-102"]);
    assert.equal(result.total, 3);
    assert.equal(result.totalMode, "lower_bound");
    assert.equal(result.hasMore, true);
    assert.equal(result.cursor, cursor);
    assert.equal(typeof result.nextCursor, "string");
  });

  it("filters a historical ObjectSet window at the indexed snapshot read boundary", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes("from platform_object_index_snapshots snapshots")) {
          return {
            rows: [{
              payload: { snapshotId: "snapshot-one", indexedAt: "2026-07-20T11:59:00.000Z", totalObjects: 2, totalLinks: 0 },
              snapshot_id: "snapshot-one",
              indexed_at: "2026-07-20T11:59:00.000Z"
            }],
            rowCount: 1
          };
        }
        if (sql.includes("membership_members")) {
          return { rows: [{ membership_members: 12, snapshot_objects: 12, spatially_eligible_objects: 12 }], rowCount: 1 };
        }
        if (sql.includes("with candidates as")) {
          return {
            rows: [{
              collection_kind: "saved_object_set",
              object_set_id: "set-one",
              object_type_id: "Vessel",
              object_id: "vessel-one",
              ordinal: 4,
              payload: { objectTypeId: "Vessel", objectId: "vessel-one", properties: { lon: 179, lat: 1 } },
              grid_column: 0,
              grid_row: 1,
              cluster_count: 12
            }],
            rowCount: 1
          };
        }
        if (sql.includes("join platform_effective_indexed_objects($1, $2, $3, $6) objects")) {
          const row = {
            collection_kind: "saved_object_set",
            object_set_id: "set-one",
            object_type_id: "Vessel",
            object_id: "vessel-one",
            ordinal: 4,
            payload: { objectTypeId: "Vessel", objectId: "vessel-one", properties: { lon: 179, lat: 1 } }
          };
          return { rows: Array.from({ length: 6 }, () => row), rowCount: 6 };
        }
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformObjectIndexPersistence({ connect: async () => client } as never, async () => undefined);

    const result = await persistence.queryObjectSetHistoryWindow("foundry", "saved_object_set", "set-one", {
      security: TRUSTED_OBJECT_INDEX_MAINTENANCE_SECURITY,
      organizationId: "platform",
      spaceId: "platform-default",
      at: "2026-07-20T12:00:00.000Z",
      objectTypeId: "Vessel",
      limit: 10,
      spatialWindow: {
        bounds: { west: 170, south: -10, east: -170, north: 10 },
        longitudePropertyId: "lon",
        latitudePropertyId: "lat",
        targetFeatures: 5
      }
    });

    const spatialQuery = queries.find((item) =>
      item.sql.includes("join platform_effective_indexed_objects($1, $2, $3, $6) objects")
      && item.sql.includes("order by members.ordinal asc")
      && !item.sql.includes("with candidates as"));
    assert.ok(spatialQuery);
    assert.match(spatialQuery.sql, /join platform_indexed_object_spatial_points spatial/);
    assert.match(spatialQuery.sql, /spatial\.longitude_property_id/);
    assert.match(spatialQuery.sql, /spatial\.latitude_property_id/);
    assert.doesNotMatch(spatialQuery.sql, /objects\.payload -> 'properties' ->>/);
    assert.doesNotMatch(spatialQuery.sql, /count\(\*\) over \(\)/);
    assert.match(spatialQuery.sql, /or spatial\.position && st_makeenvelope/);
    assert.doesNotMatch(spatialQuery.sql, /\boffset\b/i);
    assert.equal(spatialQuery.params?.includes("lon"), true);
    assert.equal(spatialQuery.params?.includes("lat"), true);
    assert.equal(spatialQuery.params?.at(-1), 11);
    assert.equal(result.snapshot?.snapshotId, "snapshot-one");
    assert.deepEqual(result.records.map((record) => record.objectId), ["vessel-one"]);
    assert.deepEqual(result.page.members.map((member) => member.objectId), ["vessel-one"]);
    assert.deepEqual(result.spatialDensity, {
      matchedObjects: 6,
      targetFeatures: 5,
      aggregationRequired: true,
      mode: "grid_representatives",
      returnedFeatures: 1,
      grid: { columns: 2, rows: 2 }
    });
    assert.equal(queries.some((item) => item.sql.includes("row_number() over (partition by grid_column, grid_row")), true);
    assert.equal(result.spatialClusters?.[0]?.count, 12);
    assert.deepEqual(result.historyCoverage, {
      membershipMembers: 12,
      snapshotObjects: 12,
      spatiallyEligibleObjects: 12,
      absentObjects: 0,
      snapshotCoverageRatio: 1,
      spatialCoverageRatio: 1,
      state: "available"
    });
  });

  it("compacts stale object index snapshots through bounded skip-locked deletes", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes("is_latest = true")) return { rows: [{ snapshot_id: "snapshot-latest" }], rowCount: 1 };
        if (sql.includes("primitive_type = 'platform_storage_kernel.primitive.active_view'")) return { rows: [{ payload_transaction_id: "snapshot-latest" }], rowCount: 1 };
        if (sql.includes("with ranked_transactions as")) {
          return { rows: [{ payload_transaction_id: "snapshot-old-1" }], rowCount: 1 };
        }
        if (sql.includes("refs.physical_snapshot_id = scanned.snapshot_id")) return { rows: [], rowCount: 0 };
        if (sql.includes("segments.is_storage_segment = true")) return { rows: [], rowCount: 0 };
        if (sql.includes("with recursive ranked as")) return { rows: [{ snapshot_id: "snapshot-old-1" }], rowCount: 1 };
        if (sql.includes("and is_latest = false and is_storage_segment = false") && sql.includes("for update")) {
          return { rows: [{ "?column?": 1 }], rowCount: 1 };
        }
        if (sql.includes("as object_reference_rows") && sql.includes("as object_rows")) {
          return {
            rows: [{
              object_reference_rows: 0,
              provider_reference_rows: 0,
              link_reference_rows: 0,
              object_rows: 10,
              provider_rows: 1,
              link_rows: 2
            }],
            rowCount: 1
          };
        }
        if (sql.includes("set is_storage_segment = true") && sql.includes("sealed_at = null")) return { rows: [], rowCount: 1 };
        if (sql.includes("delete from platform_dataset_kernel_primitives")) {
          return { rows: [{ primitive_type: "platform_storage_kernel.primitive.row_event", deleted: "22" }], rowCount: 1 };
        }
        if (sql.includes("as retained")) return { rows: [{ retained: false }], rowCount: 1 };
        if (sql.includes("delete from platform_object_links")) return { rows: [], rowCount: 2 };
        if (sql.includes("delete from platform_indexed_objects")) return { rows: [], rowCount: 10 };
        if (sql.includes("delete from platform_object_providers")) return { rows: [], rowCount: 1 };
        if (sql.includes("delete from platform_object_index_snapshots")) return { rows: [], rowCount: 1 };
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformObjectIndexPersistence({ connect: async () => client } as never, async () => undefined);

    const result = await persistence.compactSnapshots("foundry", {
      organizationId: "platform",
      spaceId: "platform-default",
      retainSnapshots: 2,
      limit: 5
    });
    const staleSelect = queries.find((item) => item.sql.includes("with recursive ranked as"));
    assert.ok(staleSelect);
    assert.match(staleSelect.sql, /is_latest = false/);
    assert.match(staleSelect.sql, /row_number\(\) over/);
    assert.match(staleSelect.sql, /snapshot_rank > \$5/);
    assert.match(staleSelect.sql, /limit \$6/);
    assert.deepEqual(staleSelect.params, ["platform", "platform-default", "foundry", "snapshot-latest", 1, 1, false]);
    assert.match(staleSelect.sql, /not exists \(\s*select 1 from platform_active_indexed_objects active/);
    assert.match(staleSelect.sql, /\$7::boolean or \(\s*not exists/);
    assert.match(staleSelect.sql, /protected_snapshots as/);
    assert.match(staleSelect.sql, /from protected_snapshots protected/);
    assert.match(staleSelect.sql, /parent\.snapshot_id = protected\.parent_snapshot_id/);
    for (const table of ["platform_object_links", "platform_indexed_objects", "platform_object_providers", "platform_object_index_snapshots"]) {
      const deletions = queries.filter((item) => item.sql.includes(`delete from ${table}`) && String(item.params?.[3] ?? "").startsWith("snapshot-old-"));
      assert.equal(deletions.length, 1, `expected one bounded delete per compaction from ${table}`);
      for (const [index, deletion] of deletions.entries()) {
        assert.match(deletion.sql, /snapshot_id = \$4/);
        assert.equal(deletion.params?.[3], `snapshot-old-${index + 1}`);
      }
    }
    const retirementTransitions = queries.filter((item) => item.sql.includes("set is_storage_segment = true") && item.sql.includes("sealed_at = null"));
    assert.equal(retirementTransitions.length, 1);
    for (const [index, transition] of retirementTransitions.entries()) {
      const firstDeletion = queries.findIndex((item) => item.params?.[3] === `snapshot-old-${index + 1}` && item.sql.includes("delete from platform_object_links"));
      assert.ok(queries.indexOf(transition) < firstDeletion);
    }
    const storageSegmentGc = queries.find((item) => item.sql.includes("refs.physical_snapshot_id = scanned.snapshot_id"));
    assert.ok(storageSegmentGc);
    assert.match(storageSegmentGc.sql, /active\.object_key = scanned\.object_key/);
    assert.match(storageSegmentGc.sql, /limit \$4/);
    const objectDeletion = queries.find((item) => item.sql.includes("delete from platform_indexed_objects") && item.params?.[3] === "snapshot-old-1");
    assert.ok(objectDeletion);
    assert.match(objectDeletion.sql, /snapshot_id = \$4/);
    const primitiveDeletion = queries.find((item) => item.sql.includes("delete from platform_dataset_kernel_primitives"));
    assert.ok(primitiveDeletion);
    assert.match(primitiveDeletion.sql, /locked_events as materialized/);
    assert.match(primitiveDeletion.sql, /for update of primitives skip locked/);
    assert.match(primitiveDeletion.sql, /limit \$5/);
    assert.match(primitiveDeletion.sql, /payload_dataset_id = 'object-index'/);
    assert.match(primitiveDeletion.sql, /payload_source_provider = 'object_index'/);
    assert.match(primitiveDeletion.sql, /update platform_record_summary summary/);
    assert.match(primitiveDeletion.sql, /summary\.records - deleted_counts\.deleted/);
    assert.deepEqual(primitiveDeletion.params?.[3], ["snapshot-old-1"]);
    assert.equal(primitiveDeletion.params?.[4], 25_000);
    assert.equal(queries.filter((item) => item.sql === "begin").length, 5);
    assert.equal(queries.filter((item) => item.sql === "commit").length, 5);
    assert.equal(queries.filter((item) => item.sql.includes("pg_advisory_xact_lock")).length, 5);
    assert.equal(queries.filter((item) => item.sql.includes("set local statement_timeout = '30000ms'")).length, 5);
    const transactionNumber = (query: { sql: string; params?: unknown[] }) =>
      queries.slice(0, queries.indexOf(query) + 1).filter((item) => item.sql === "begin").length;
    assert.notEqual(transactionNumber(storageSegmentGc), transactionNumber(objectDeletion));
    assert.notEqual(transactionNumber(staleSelect), transactionNumber(objectDeletion));
    assert.notEqual(transactionNumber(objectDeletion), transactionNumber(primitiveDeletion));
    assert.deepEqual(result, {
      latestSnapshotId: "snapshot-latest",
      retainedSnapshots: 2,
      staleSnapshotIds: ["snapshot-old-1"],
      stalePrimitiveTransactionIds: ["snapshot-old-1"],
      snapshotRowsDeleted: 1,
      objectRowsDeleted: 10,
      linkRowsDeleted: 2,
      providerRowsDeleted: 1,
      primitiveRowsDeleted: 22,
      referenceRowsWritten: 0,
      providerReferenceRowsWritten: 0,
      linkReferenceRowsWritten: 0,
      storageSegmentsRetained: 0,
      deferredSnapshotIds: [],
      deferredPrimitiveTransactionIds: [],
      deltaSquashDeferred: false,
      mutationRowLimit: 25_000,
      committedTransactions: 5,
      transactionStatementTimeoutMs: 30_000
    });
  });
});
