import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PostgresDataConnectionMirrorDatasetPersistence } from "../domains/platform_persistence_postgres_data_connection.js";

describe("Postgres immutable mirror generation reads", () => {
  it("reads only the active generation head with a bounded keyset page", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const pool = {
      connect: async () => ({
        query: async (sql: string, params?: unknown[]) => {
          queries.push({ sql, params });
          if (sql.startsWith("set local")) return { rows: [], rowCount: 0 };
          return {
            rows: [resultRow("row-a", "2026-08-20T00:00:01.000Z"), resultRow("row-b", "2026-08-20T00:00:00.000Z")],
            rowCount: 2
          };
        },
        release: () => undefined
      })
    };
    const store = new PostgresDataConnectionMirrorDatasetPersistence(pool as never, async () => undefined);

    const page = await store.listRowsPage("runtime-one", {
      activeOnly: true,
      limit: 1,
      cursor: { updatedAt: "2026-08-20T00:00:02.000Z", rowId: "row-0" },
      filters: { organizationId: "org-one", spaceId: "space-one", mirrorId: "mirror-one" }
    });

    const query = queries.find((entry) => entry.sql.includes("platform_data_connection_mirror_generation_rows"));
    assert.ok(query);
    assert.match(query.sql, /join platform_data_connection_mirror_heads/u);
    assert.match(query.sql, /generation_rows\.generation_id = heads\.active_generation_id/u);
    assert.doesNotMatch(query.sql, /platform_data_connection_mirrored_dataset_rows/u);
    assert.doesNotMatch(query.sql, /count\(\*\)/u);
    assert.equal(query.params?.at(-1), 2);
    assert.deepEqual(page.rows.map((row) => row.rowId), ["row-a"]);
    assert.deepEqual(page.nextCursor, { updatedAt: "2026-08-20T00:00:01.000Z", rowId: "row-a" });
  });

  it("reads event history only from published or retired generations", async () => {
    const queries: string[] = [];
    const event = {
      eventId: "event-one",
      rowId: "row-one",
      mirrorId: "mirror-one",
      runId: "run-one",
      sourceId: "source-one",
      sourcePrimaryKey: "one",
      operation: "upsert" as const,
      contentDigest: "sha256:one",
      payload: { id: "one" },
      committedAt: "2026-08-20T00:00:00.000Z",
      ingestedAt: "2026-08-20T00:00:00.000Z",
      diagnostics: [],
      provenance: { provider: "source_mirror", registryVersion: "test", sourceSystem: "rest" }
    };
    const pool = {
      connect: async () => ({
        query: async (sql: string) => {
          queries.push(sql);
          return sql.startsWith("set local")
            ? { rows: [], rowCount: 0 }
            : { rows: [{ event_payload: event }], rowCount: 1 };
        },
        release: () => undefined
      })
    };
    const store = new PostgresDataConnectionMirrorDatasetPersistence(pool as never, async () => undefined);

    const events = await store.listRowEvents("runtime-one", 10, {
      organizationId: "org-one",
      spaceId: "space-one",
      mirrorId: "mirror-one"
    });

    const query = queries.find((sql) => sql.includes("platform_data_connection_mirror_generation_events"));
    assert.ok(query);
    assert.match(query, /generations\.status in \('published', 'retired'\)/u);
    assert.doesNotMatch(query, /platform_data_connection_mirrored_dataset_row_events/u);
    assert.deepEqual(events.map((entry) => entry.eventId), ["event-one"]);
  });
});

function resultRow(rowId: string, updatedAt: string) {
  return {
    mirror_id: "mirror-one",
    row_id: rowId,
    source_id: "source-one",
    source_primary_key: rowId,
    content_digest: `sha256:${rowId}`,
    row_payload: { id: rowId },
    search_text: rowId,
    latest_event_id: `event:${rowId}`,
    last_run_id: "run-one",
    active: true,
    first_seen_at: updatedAt,
    updated_at: updatedAt,
    deleted_at: null,
    security: null,
    diagnostics: [],
    provenance: { provider: "source_mirror", registryVersion: "test", sourceSystem: "rest" }
  };
}
