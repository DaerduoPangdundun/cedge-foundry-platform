import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformPersistenceWriteOperation } from "../../platform_persistence_service.js";
import { PostgresPlatformPersistenceService } from "../platform_persistence_postgres.js";

const TEST_TENANT = { organizationId: "platform", spaceId: "platform-default" } as const;

describe("PostgresPlatformPersistenceService ObjectSet member materialization", () => {
  it("materializes indexed ObjectSet members in bounded keyset batches", async () => {
    const previousBatchSize = process.env.PLATFORM_OBJECT_SET_MEMBER_MATERIALIZATION_BATCH_SIZE;
    process.env.PLATFORM_OBJECT_SET_MEMBER_MATERIALIZATION_BATCH_SIZE = "100";
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    let batchCalls = 0;
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes("from platform_object_index_snapshots")) {
          return { rows: [{ snapshot_id: "snapshot-1" }], rowCount: 1 };
        }
        if (sql.includes("with batch as")) {
          batchCalls += 1;
          return {
            rows: batchCalls === 1
              ? Array.from({ length: 100 }, (_, index) => ({
                object_id: `P-${String(index).padStart(3, "0")}`,
                updated_at: `2026-06-13T00:00:${String(99 - index).padStart(2, "0")}.000Z`
              }))
              : [{
                object_id: "P-100",
                updated_at: "2026-06-13T00:00:00.000Z"
              }],
            rowCount: batchCalls === 1 ? 100 : 1
          };
        }
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined
    };
    try {
      const persistence = Object.create(PostgresPlatformPersistenceService.prototype) as any;
      persistence.pool = { connect: async () => client };
      persistence.readyPromise = Promise.resolve();

      await persistence.writeBatch([replaceMembersOperation()]);
    } finally {
      restoreEnv("PLATFORM_OBJECT_SET_MEMBER_MATERIALIZATION_BATCH_SIZE", previousBatchSize);
    }

    const batches = queries.filter((query) => query.sql.includes("with batch as"));
    assert.equal(batches.length, 2);
    assert.match(batches[0]?.sql ?? "", /from platform_active_indexed_objects_view/);
    assert.doesNotMatch(batches[0]?.sql ?? "", /snapshot_id\s*=/);
    assert.doesNotMatch(batches[0]?.sql ?? "", /platform_object_index_snapshots/);
    assert.match(batches[0]?.sql ?? "", /limit \$7/);
    assert.match(batches[0]?.sql ?? "", /\(\$6 \+ row_number\(\) over \(order by updated_at desc, object_id desc\) - 1\)::integer/);
    assert.doesNotMatch(batches[0]?.sql ?? "", /updated_at < \$6/);
    assert.equal(batches[0]?.params?.[5], 0);
    assert.equal(batches[0]?.params?.[6], 100);
    assert.match(batches[1]?.sql ?? "", /updated_at < \$6::timestamptz/);
    assert.match(batches[1]?.sql ?? "", /updated_at = \$6::timestamptz and object_id < \$7/);
    assert.match(batches[1]?.sql ?? "", /limit \$9/);
    assert.equal(batches[1]?.params?.[5], "2026-06-13T00:00:00.000Z");
    assert.equal(batches[1]?.params?.[6], "P-099");
    assert.equal(batches[1]?.params?.[7], 100);
    assert.equal(batches[1]?.params?.[8], 100);
    const update = queries.find((query) => query.sql.includes("update platform_object_sets"));
    assert.ok(update);
    assert.equal(update.params?.[4], 101);
    assert.match(update.sql, /set total = \$5::integer/);
    assert.match(update.sql, /'objectIdsTotalMode', 'exact'/);
    assert.match(update.sql, /'objectIdsHasMore'/);
  });

  it("applies indexed object query filters when materializing ObjectSet members", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes("from platform_object_index_snapshots")) {
          return { rows: [{ snapshot_id: "snapshot-1" }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined
    };
    const persistence = Object.create(PostgresPlatformPersistenceService.prototype) as any;
    persistence.pool = { connect: async () => client };
    persistence.readyPromise = Promise.resolve();

    await persistence.writeBatch([{
      ...replaceMembersOperation(),
      query: {
        objectTypeId: "WindchillPart",
        providerId: "data-connection.windchill.artifact.WindchillPart",
        query: "OpenTorque_100%",
        filters: { state: "In Work", locationId: ["SEAE", "WJFP", "SEAE"] },
        projectId: "demo-manufacturing-ops",
        resourceId: "windchill-source"
      }
    }]);

    const batch = queries.find((query) => query.sql.includes("with batch as"));
    assert.match(batch?.sql ?? "", /from platform_active_indexed_objects_view/);
    assert.doesNotMatch(batch?.sql ?? "", /snapshot_id\s*=/);
    assert.doesNotMatch(batch?.sql ?? "", /platform_object_index_snapshots/);
    assert.match(batch?.sql ?? "", /object_type_id = \$6/);
    assert.match(batch?.sql ?? "", /provider_id = \$7/);
    assert.match(batch?.sql ?? "", /search_text ~ \$8/);
    assert.match(batch?.sql ?? "", /property_text ->> \$9 = \$10/);
    assert.match(batch?.sql ?? "", /property_text ->> \$11 = any\(\$12::text\[\]\)/);
    assert.match(batch?.sql ?? "", /data_source_id = \$13/);
    assert.equal(batch?.params?.[5], "WindchillPart");
    assert.equal(batch?.params?.[6], "data-connection.windchill.artifact.WindchillPart");
    assert.equal(batch?.params?.[7], "(^|[^[:alnum:]_.])opentorque_100%($|[^[:alnum:]_.])");
    assert.equal(batch?.params?.[8], "state");
    assert.equal(batch?.params?.[9], "in work");
    assert.equal(batch?.params?.[10], "locationId");
    assert.deepEqual(batch?.params?.[11], ["seae", "wjfp"]);
    assert.equal(batch?.params?.[12], "dataset:demo-manufacturing-ops:windchill-source");
  });

  it("promotes a query-materialized Saved ObjectSet to exact governed membership", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes("from platform_object_index_snapshots")) {
          return { rows: [{ snapshot_id: "snapshot-exact" }], rowCount: 1 };
        }
        if (sql.includes("with batch as")) {
          return {
            rows: [{ object_id: "P-001", updated_at: "2026-06-13T00:00:00.000Z" }],
            rowCount: 1
          };
        }
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined
    };
    const persistence = Object.create(PostgresPlatformPersistenceService.prototype) as any;
    persistence.pool = { connect: async () => client };
    persistence.readyPromise = Promise.resolve();

    await persistence.writeBatch([{
      ...replaceMembersOperation(),
      collectionKind: "saved_object_set",
      objectSetId: "saved-object-set:parts",
      query: { objectTypeId: "Part", projectId: "project-one" }
    }]);

    const update = queries.find((query) => query.sql.includes("update platform_saved_object_sets"));
    assert.ok(update);
    assert.equal(queries.some((query) => query.sql.includes("update platform_object_sets")), false);
    assert.equal(update.params?.[5], 1);
    assert.match(String(update.params?.[6]), /^membership-v3:[a-f0-9]{64}$/);
    assert.match(update.sql, /set total = \$6::integer/);
    assert.match(update.sql, /membership_version = \$7::text/);
    assert.match(update.sql, /'objectIdsTotalMode', 'exact'/);
    assert.match(update.sql, /'objectIdsHasMore'/);
  });
});

function restoreEnv(name: string, value: string | undefined): void {
  if (value === undefined) {
    delete process.env[name];
    return;
  }
  process.env[name] = value;
}

function replaceMembersOperation(): PlatformPersistenceWriteOperation {
  return {
    ...TEST_TENANT,
    kind: "object-set-members.replace-from-query",
    namespace: "foundry",
    collectionKind: "object_set",
    objectSetId: "object-set:parts",
    query: {
      security: {
        kind: "object_security_disabled",
        reason: "trusted_maintenance"
      }
    }
  };
}
