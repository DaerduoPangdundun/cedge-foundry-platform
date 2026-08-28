import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformPersistenceWriteOperation } from "../../platform_persistence_service.js";
import { encodePersistenceEventCursor } from "../../platform_persistence_helpers.js";
import { PostgresPlatformPersistenceService } from "../platform_persistence_postgres.js";

const TEST_TENANT = { organizationId: "platform", spaceId: "platform-default" } as const;

describe("PostgresPlatformPersistenceService append batching", () => {
  it("uses tenant, payload containment and keyset cursor predicates for governed event pages", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined
    };
    const persistence = Object.create(PostgresPlatformPersistenceService.prototype) as any;
    persistence.pool = { connect: async () => client };
    persistence.readyPromise = Promise.resolve();

    await persistence.listEvents({
      ...TEST_TENANT,
      namespace: "foundry",
      area: "governed-write",
      createdAtTo: "2026-07-21T02:00:00.000Z",
      cursor: encodePersistenceEventCursor({ createdAt: "2026-07-21T01:00:00.000Z", eventId: "event-20" }),
      payloadTextFilters: [
        { path: ["projectId"], equals: "project-one" },
        { path: ["actionTypeId"], equals: "review_vessel" }
      ],
      limit: 50
    });
    const read = queries.find((query) => query.sql.includes("from platform_events"));
    assert.match(read?.sql ?? "", /created_at < \$6::timestamptz/);
    assert.match(read?.sql ?? "", /event_id < \$7/);
    assert.match(read?.sql ?? "", /payload @> \$8::jsonb/);
    assert.match(read?.sql ?? "", /payload @> \$9::jsonb/);
    assert.equal(read?.params?.[7], JSON.stringify({ projectId: "project-one" }));
    assert.equal(read?.params?.[8], JSON.stringify({ actionTypeId: "review_vessel" }));
    assert.equal(read?.params?.[9], 50);
  });

  it("lists transactions through the append helper read path", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes("from platform_transaction_records")) {
          return {
            rows: [{
              transaction_seq: "42",
              organization_id: "platform",
              space_id: "platform-default",
              namespace: "foundry",
              area: "config",
              stream: "workspace",
              transaction_id: "tx-42",
              transaction_type: "UPDATE",
              subject_id: "workspace",
              payload: { version: 42 },
              created_at: "2026-06-13T00:00:00.000Z",
              created_by: "tester"
            }],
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

    const transactions = await persistence.listTransactions({
      ...TEST_TENANT,
      namespace: "foundry",
      area: "config",
      stream: "workspace",
      transactionId: "tx-42",
      subjectId: "workspace",
      afterSeq: 41,
      limit: 25
    });

    const reads = queries.filter((query) => query.sql.includes("from platform_transaction_records"));
    assert.equal(reads.length, 1);
    assert.match(reads[0]?.sql ?? "", /transaction_id = \$7/);
    assert.match(reads[0]?.sql ?? "", /subject_id = \$8/);
    assert.equal(reads[0]?.params?.[5], 41);
    assert.equal(reads[0]?.params?.[6], "tx-42");
    assert.equal(reads[0]?.params?.[7], "workspace");
    assert.equal(reads[0]?.params?.[8], 25);
    assert.equal(transactions[0]?.transactionId, "tx-42");
  });

  it("bulk inserts consecutive events and transactions without reordering writeBatch boundaries", async () => {
    const { queries } = await runWriteBatch([
      eventAppend("event-a", "record-a"),
      eventAppend("event-b", "record-b"),
      transactionAppend("tx-1", "APPEND", { version: 1 }),
      transactionAppend("tx-2", "UPDATE", { version: 2 })
    ]);

    const eventInserts = queries.filter((query) => query.sql.includes("insert into platform_events"));
    const eventSummaries = queries.filter((query) => query.sql.includes("insert into platform_event_summary"));
    const transactionInserts = queries.filter((query) => query.sql.includes("insert into platform_transactions"));
    const transactionPayloadInserts = queries.filter((query) => query.sql.includes("insert into platform_transaction_payload_blobs"));
    assert.equal(eventInserts.length, 1);
    assert.equal(eventSummaries.length, 1);
    assert.equal(transactionInserts.length, 1);
    assert.equal(transactionPayloadInserts.length, 1);
    assert.match(eventInserts[0]?.sql ?? "", /jsonb_to_recordset\(\$1::jsonb\)/);
    assert.match(eventSummaries[0]?.sql ?? "", /events = platform_event_summary\.events \+ excluded\.events/);
    assert.match(transactionInserts[0]?.sql ?? "", /with raw_requested as/);
    assert.match(transactionInserts[0]?.sql ?? "", /jsonb_to_recordset\(\$1::jsonb\)/);
    assert.match(transactionInserts[0]?.sql ?? "", /insert into platform_transaction_idempotency/);
    assert.match(transactionInserts[0]?.sql ?? "", /from platform_transaction_receipts/);
    assert.match(transactionInserts[0]?.sql ?? "", /payload_digest/);
    assert.match(transactionInserts[0]?.sql ?? "", /pg_get_serial_sequence\('platform_transactions', 'transaction_seq'\)/);
    assert.match(transactionInserts[0]?.sql ?? "", /request_rank = 1/);
    assert.match(transactionInserts[0]?.sql ?? "", /on conflict .* do nothing/s);
    assert.match(transactionInserts[0]?.sql ?? "", /join lateral/s);
    assert.match(transactionInserts[0]?.sql ?? "", /saved_rows as materialized/s);
    assert.match(transactionInserts[0]?.sql ?? "", /insert into platform_dataset_kernel_projection_heads/s);
    assert.match(transactionInserts[0]?.sql ?? "", /select distinct on/s);
    assert.match(transactionInserts[0]?.sql ?? "", /excluded\.transaction_seq > platform_dataset_kernel_projection_heads\.transaction_seq/s);
    assert.match(transactionPayloadInserts[0]?.sql ?? "", /platform_transaction_payload_blobs\.payload = excluded\.payload/s);
    assert.match(transactionPayloadInserts[0]?.sql ?? "", /persisted_payloads/s);

    assert.deepEqual(JSON.parse(String(eventInserts[0]?.params?.[0])).map((row: { event_type: string }) => row.event_type), [
      "event-a",
      "event-b"
    ]);
    assert.deepEqual(JSON.parse(String(transactionInserts[0]?.params?.[0])).map((row: { transaction_id: string }) => row.transaction_id), [
      "tx-1",
      "tx-2"
    ]);
  });

  it("rejects conflicting transaction ids after bulk append lookup", async () => {
    await assert.rejects(
      () => runWriteBatch([
        transactionAppend("tx-1", "APPEND", { version: 1 }),
        transactionAppend("tx-2", "UPDATE", { version: 2 })
      ], { conflictTransactionId: "tx-2" }),
      /Conflicting platform transaction id/
    );
  });

  it("rejects transaction payload digest collisions before claiming ledger rows", async () => {
    await assert.rejects(
      () => runWriteBatch([
        transactionAppend("tx-collision-a", "APPEND", { version: 1 }),
        transactionAppend("tx-collision-b", "APPEND", { version: 2 })
      ], { payloadDigestCollision: true }),
      /payload batch contains a digest collision/u
    );
  });

  it("splits append batches by encoded bytes as well as row count", async () => {
    const payload = { text: "x".repeat(3 * 1024 * 1024) };
    const { queries } = await runWriteBatch([
      eventAppend("large-a", "record-a", payload),
      eventAppend("large-b", "record-b", payload),
      eventAppend("large-c", "record-c", payload)
    ]);

    const eventInserts = queries.filter((query) => query.sql.includes("insert into platform_events"));
    assert.equal(eventInserts.length, 2);
    assert.deepEqual(eventInserts.map((query) => (
      JSON.parse(String(query.params?.[0])) as unknown[]
    ).length), [2, 1]);
    assert.ok(eventInserts.every((query) => (
      Buffer.byteLength(String(query.params?.[0]), "utf8") <= 8 * 1024 * 1024
    )));
  });
});

async function runWriteBatch(
  operations: PlatformPersistenceWriteOperation[],
  options: { conflictTransactionId?: string; payloadDigestCollision?: boolean } = {}
): Promise<{ queries: Array<{ sql: string; params?: unknown[] }> }> {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      if (sql.includes("persisted_payloads") && params?.[0]) {
        const requested = JSON.parse(String(params[0])) as Array<{
          organization_id: string;
          space_id: string;
          namespace: string;
          payload_digest: string;
        }>;
        const expectedPayloads = new Set(requested.map((row) =>
          `${row.organization_id}\u0000${row.space_id}\u0000${row.namespace}\u0000${row.payload_digest}`
        )).size;
        return {
          rows: [{
            expected_payloads: expectedPayloads,
            persisted_payloads: options.payloadDigestCollision ? expectedPayloads - 1 : expectedPayloads
          }],
          rowCount: 1
        };
      }
      if (sql.includes("with raw_requested as") && params?.[0]) {
        const requested = JSON.parse(String(params[0])) as Array<{
          request_ordinal: number;
          organization_id: string;
          space_id: string;
          namespace: string;
          area: string;
          stream: string;
          transaction_id: string;
          transaction_type: string;
          subject_id: string | null;
          payload: Record<string, unknown>;
          created_at: string;
          created_by: string | null;
        }>;
        return {
          rows: requested.map((row, index) => ({
            request_ordinal: row.request_ordinal ?? index + 1,
            transaction_seq: index + 1,
            organization_id: row.organization_id,
            space_id: row.space_id,
            namespace: row.namespace,
            area: row.area,
            stream: row.stream,
            transaction_id: row.transaction_id,
            transaction_type: row.transaction_id === options.conflictTransactionId ? "DELETE" : row.transaction_type,
            subject_id: row.subject_id,
            payload: row.payload,
            created_at: row.created_at,
            created_by: row.created_by
          })),
          rowCount: requested.length
        };
      }
      return { rows: [], rowCount: 0 };
    },
    release: () => undefined
  };
  const persistence = Object.create(PostgresPlatformPersistenceService.prototype) as any;
  persistence.pool = { connect: async () => client };
  persistence.readyPromise = Promise.resolve();

  await persistence.writeBatch(operations.map((operation) => ({
    ...operation,
    ...TEST_TENANT
  })));
  return { queries };
}

function eventAppend(
  eventType: string,
  recordId: string,
  payload: Record<string, unknown> = { eventType, recordId }
): PlatformPersistenceWriteOperation {
  return {
    kind: "event.append",
    event: {
      ...TEST_TENANT,
      namespace: "foundry",
      area: "audit",
      eventType,
      recordId,
      payload
    }
  };
}

function transactionAppend(
  transactionId: string,
  transactionType: "APPEND" | "UPDATE",
  payload: Record<string, unknown>
): PlatformPersistenceWriteOperation {
  return {
    kind: "transaction.append",
    transaction: {
      ...TEST_TENANT,
      namespace: "foundry",
      area: "config",
      stream: "workspace",
      transactionId,
      transactionType,
      subjectId: "workspace",
      payload,
      createdAt: "2026-06-13T00:00:00.000Z",
      createdBy: "tester"
    }
  };
}
