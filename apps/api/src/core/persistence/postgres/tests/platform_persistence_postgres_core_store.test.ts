import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformPersistenceWriteOperation } from "../../platform_persistence_service.js";
import {
  encodePersistenceRecordCursor,
  PlatformPersistenceConflictError
} from "../../platform_persistence_helpers.js";
import { PostgresPlatformPersistenceService } from "../platform_persistence_postgres.js";

const TEST_TENANT = { organizationId: "platform", spaceId: "platform-default" } as const;

describe("PostgresPlatformPersistenceService governed primitive writes", () => {
  it("reads Dataset Kernel primitives through the dedicated primitive table", async () => {
    const { persistence, queries } = createPersistence({
      queryResult: (sql) => {
        if (sql.includes("from platform_dataset_kernel_primitives")) {
          return {
            rows: [{
              namespace: "foundry",
              area: "dataset-kernel",
              record_type: "platform_storage_kernel.primitive.active_view",
              record_id: "draft-1",
              organization_id: "platform",
              space_id: "platform-default",
              payload: { status: "draft" },
              created_at: "2026-06-13T00:00:00.000Z",
              updated_at: "2026-06-13T00:00:01.000Z"
            }],
            rowCount: 1
          };
        }
        return { rows: [], rowCount: 0 };
      }
    });

    const record = await persistence.getRecord<{ status: string }>({
      ...TEST_TENANT,
      namespace: "foundry",
      area: "dataset-kernel",
      recordType: "platform_storage_kernel.primitive.active_view",
      recordId: "draft-1"
    });
    const records = await persistence.listRecords<{ status: string }>({
      ...TEST_TENANT,
      namespace: "foundry",
      area: "dataset-kernel",
      recordType: "platform_storage_kernel.primitive.active_view",
      payloadTextFilters: [{ path: ["status"], equals: "draft" }]
    });
    assert.equal(record?.recordId, "draft-1");
    assert.equal(records[0]?.payload.status, "draft");
    assert.equal(queries.filter((query) => query.sql.includes("from platform_dataset_kernel_primitives")).length, 2);
    assert.equal(queries.some((query) => query.sql.includes("payload_status = $5")), true);
  });

  it("upserts Dataset Kernel primitives and rejects removed generic key-values", async () => {
    const queries = await runWriteBatch([recordUpsert()]);

    const recordUpserts = queries.filter((query) => query.sql.includes("insert into platform_dataset_kernel_primitives"));
    const recordSummaries = queries.filter((query) => query.sql.includes("insert into platform_record_summary"));
    assert.equal(recordUpserts.length, 1);
    assert.equal(recordSummaries.length, 1);
    assert.match(recordUpserts[0]?.sql ?? "", /on conflict \(organization_id, space_id, namespace, primitive_type, primitive_id\)/);
    assert.match(recordSummaries[0]?.sql ?? "", /platform_record_summary\.records \+ 1/);
    assert.equal(recordUpserts[0]?.params?.[5], JSON.stringify({ status: "draft" }));

    await assert.rejects(() => persistenceValueRead(), /generic key-value persistence has been removed/);
  });

  it("uses keyset cursor predicates for Dataset Kernel primitive pages", async () => {
    const { persistence, queries } = createPersistence({
      queryResult: () => ({ rows: [], rowCount: 0 })
    });

    await persistence.listRecords({
      ...TEST_TENANT,
      namespace: "foundry",
      area: "dataset-kernel",
      recordType: "platform_storage_kernel.primitive.active_view",
      cursor: encodePersistenceRecordCursor({
        updatedAt: "2026-06-13T00:00:01.000Z",
        recordId: "draft-2"
      })
    });
    const recordList = queries.find((query) => query.sql.includes("from platform_dataset_kernel_primitives") && query.sql.includes("order by updated_at desc"));
    assert.match(recordList?.sql ?? "", /updated_at < \$5::timestamptz/);
    assert.match(recordList?.sql ?? "", /primitive_id < \$6/);
    assert.doesNotMatch(recordList?.sql ?? "", /\boffset\b/i);
  });

  it("ignores legacy offset pagination on PostgreSQL Dataset Kernel primitive pages", async () => {
    const { persistence, queries } = createPersistence({
      queryResult: () => ({ rows: [], rowCount: 0 })
    });

    await persistence.listRecords({
      ...TEST_TENANT,
      namespace: "foundry",
      area: "dataset-kernel",
      recordType: "platform_storage_kernel.primitive.active_view",
      offset: 500,
      limit: 20
    });
    const recordList = queries.find((query) => query.sql.includes("from platform_dataset_kernel_primitives") && query.sql.includes("order by updated_at desc"));
    assert.doesNotMatch(recordList?.sql ?? "", /\boffset\b/i);
    assert.equal(recordList?.params?.at(-1), 20);
  });

  it("uses guarded update for expected record writes and rejects conflicts", async () => {
    const queries = await runWriteBatch([recordUpsert({ expected: true })]);
    const updates = queries.filter((query) => query.sql.includes("update platform_dataset_kernel_primitives"));
    const summaryUpdates = queries.filter((query) => query.sql.includes("update platform_record_summary"));
    assert.equal(updates.length, 1);
    assert.equal(summaryUpdates.length, 1);
    assert.match(updates[0]?.sql ?? "", /updated_at = \$7::timestamptz/);
    assert.match(updates[0]?.sql ?? "", /payload->>'status' = \$8/);

    await assert.rejects(
      () => runWriteBatch([recordUpsert({ expected: true })], { expectedUpdateRowCount: 0 }),
      PlatformPersistenceConflictError
    );
  });

  it("rolls back an earlier resource write when a later operation in the batch fails", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes("insert into platform_events")) {
          throw new Error("simulated second operation failure");
        }
        if (sql.includes("returning (xmax::text = '0') as inserted")) {
          return { rows: [{ inserted: true }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined
    };
    const persistence = Object.create(PostgresPlatformPersistenceService.prototype) as any;
    persistence.pool = { connect: async () => client };
    persistence.readyPromise = Promise.resolve();

    await assert.rejects(
      () => persistence.writeBatch([
        recordUpsert(),
        {
          kind: "event.append",
          event: {
            ...TEST_TENANT,
            namespace: "foundry",
            area: "marketplace",
            eventType: "marketplace.resource_installation.test",
            recordId: "installation-1",
            payload: { status: "committed" }
          }
        }
      ]),
      /simulated second operation failure/
    );

    const recordWriteIndex = queries.findIndex((query) =>
      query.sql.includes("insert into platform_dataset_kernel_primitives")
    );
    const eventWriteIndex = queries.findIndex((query) =>
      query.sql.includes("insert into platform_events")
    );
    const rollbackIndex = queries.findIndex((query) => query.sql === "rollback");
    assert.ok(recordWriteIndex >= 0);
    assert.ok(eventWriteIndex > recordWriteIndex);
    assert.ok(rollbackIndex > eventWriteIndex);
    assert.equal(queries.some((query) => query.sql === "commit"), false);
  });
});

async function runWriteBatch(
  operations: PlatformPersistenceWriteOperation[],
  options: { expectedUpdateRowCount?: number } = {}
): Promise<Array<{ sql: string; params?: unknown[] }>> {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      if (sql.includes("returning (xmax::text = '0') as inserted")) {
        return {
          rows: [{ inserted: true }],
          rowCount: 1
        };
      }
      return {
        rows: [],
        rowCount: sql.includes("update platform_dataset_kernel_primitives") ? options.expectedUpdateRowCount ?? 1 : 0
      };
    },
    release: () => undefined
  };
  const persistence = Object.create(PostgresPlatformPersistenceService.prototype) as any;
  persistence.pool = { connect: async () => client };
  persistence.readyPromise = Promise.resolve();

  await persistence.writeBatch(operations);
  return queries;
}

function createPersistence(options: {
  queryResult: (sql: string, params?: unknown[]) => { rows: unknown[]; rowCount: number };
}): {
  persistence: PostgresPlatformPersistenceService;
  queries: Array<{ sql: string; params?: unknown[] }>;
} {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      if (sql.includes("set_config")) {
        return { rows: [], rowCount: 0 };
      }
      return options.queryResult(sql, params);
    },
    release: () => undefined
  };
  const persistence = Object.create(PostgresPlatformPersistenceService.prototype) as PostgresPlatformPersistenceService;
  (persistence as any).pool = { connect: async () => client };
  (persistence as any).readyPromise = Promise.resolve();
  return { persistence, queries };
}

function recordUpsert(options: { expected?: boolean } = {}): PlatformPersistenceWriteOperation {
  return {
    kind: "record.upsert",
    record: {
      ...TEST_TENANT,
      namespace: "foundry",
      area: "dataset-kernel",
      recordType: "platform_storage_kernel.primitive.active_view",
      recordId: "draft-1",
      payload: { status: "draft" },
      createdAt: "2026-06-13T00:00:00.000Z",
      updatedAt: "2026-06-13T00:00:01.000Z"
    },
    ...(options.expected
      ? {
          expected: {
            updatedAt: "2026-06-13T00:00:00.000Z",
            payloadStatus: "draft"
          }
        }
      : {})
  };
}

async function persistenceValueRead(): Promise<unknown> {
  const { persistence } = createPersistence({ queryResult: () => ({ rows: [], rowCount: 0 }) });
  return persistence.getValue({ ...TEST_TENANT, namespace: "foundry", area: "settings", key: "feature" });
}
