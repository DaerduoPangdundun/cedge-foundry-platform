import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { incrementPostgresEventSummary } from "../platform_persistence_postgres_generic_summary.js";
import { POSTGRES_JSONB_BATCH_MAX_BYTES } from "../platform_persistence_postgres_jsonb_batches.js";

describe("PostgreSQL summary batching", () => {
  it("bounds high-cardinality event summary increments by rows and encoded bytes", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return { rows: [], rowCount: 0 };
      }
    } as never;

    await incrementPostgresEventSummary(client, Array.from({ length: 5_001 }, (_, index) => ({
      organizationId: "org-a",
      spaceId: "space-a",
      namespace: "foundry",
      area: "load-test",
      eventType: `event-${index}`,
      events: 1,
      latestCreatedAt: "2026-08-09T00:00:00.000Z"
    })));

    const writes = queries.filter((query) => query.sql.includes("insert into platform_event_summary"));
    assert.deepEqual(writes.map((query) => JSON.parse(String(query.params?.[0])).length), [5_000, 1]);
    assert.ok(writes.every((query) => (
      Buffer.byteLength(String(query.params?.[0]), "utf8") <= POSTGRES_JSONB_BATCH_MAX_BYTES
    )));
  });
});
