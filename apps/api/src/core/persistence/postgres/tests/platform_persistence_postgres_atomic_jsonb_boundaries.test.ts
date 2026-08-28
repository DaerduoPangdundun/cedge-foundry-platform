import assert from "node:assert/strict";
import { test } from "node:test";
import {
  appendPostgresEvent,
  appendPostgresTransaction
} from "../platform_persistence_postgres_append.js";
import { upsertPostgresRecord } from "../platform_persistence_postgres_core_store.js";
import { setPostgresProjectionCheckpoint } from "../platform_persistence_postgres_projection.js";

const oversizedText = "x".repeat(8 * 1024 * 1024);

test("core PostgreSQL atomic writes reject oversized JSONB before tenant or SQL queries", async () => {
  const queries: string[] = [];
  const client = {
    query: async (sql: string) => {
      queries.push(sql);
      return { rows: [], rowCount: 0 };
    }
  } as never;

  await assert.rejects(
    () => appendPostgresEvent(client, {
      namespace: "foundry",
      area: "audit",
      eventType: "oversized",
      payload: { text: oversizedText }
    }),
    /JSONB platform event .* exceeds the 8388608-byte value limit/
  );
  await assert.rejects(
    () => appendPostgresTransaction(client, {
      namespace: "foundry",
      area: "config",
      stream: "workspace",
      transactionId: "oversized",
      transactionType: "UPDATE",
      payload: { text: oversizedText },
      createdAt: "2026-08-09T00:00:00.000Z"
    }),
    /JSONB platform transaction .* exceeds the 8388608-byte value limit/
  );
  await assert.rejects(
    () => upsertPostgresRecord(client, {
      namespace: "foundry",
      area: "dataset-kernel",
      recordType: "platform_storage_kernel.primitive.active_view",
      recordId: "oversized",
      payload: { text: oversizedText },
      createdAt: "2026-08-09T00:00:00.000Z",
      updatedAt: "2026-08-09T00:00:00.000Z"
    }),
    /JSONB Dataset Kernel primitive .* exceeds the 8388608-byte value limit/
  );
  await assert.rejects(
    () => setPostgresProjectionCheckpoint(client, {
      namespace: "foundry",
      area: "projection",
      projectionId: "oversized",
      stream: "main",
      checkpointSeq: 1,
      state: { text: oversizedText },
      updatedAt: "2026-08-09T00:00:00.000Z"
    }),
    /JSONB projection checkpoint .* exceeds the 8388608-byte value limit/
  );

  assert.deepEqual(queries, []);
});
