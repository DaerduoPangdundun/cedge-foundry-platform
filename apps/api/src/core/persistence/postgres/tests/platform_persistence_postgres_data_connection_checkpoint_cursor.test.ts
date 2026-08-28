import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PostgresDataConnectionAuditPersistence } from "../domains/platform_persistence_postgres_data_connection.js";

const TEST_TENANT = { organizationId: "org-one", spaceId: "space-one" } as const;

describe("Postgres Data Connection authoritative checkpoint cursor", () => {
  it("resolves one cursor with a bounded distinct aggregate instead of reading checkpoint payloads", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const pool = {
      connect: async () => postgresClient((sql, params) => {
        queries.push({ sql, params });
        return sql.includes("group by 1")
          ? { rows: [{ cursor: "0/16B6A80" }], rowCount: 1 }
          : { rows: [], rowCount: 0 };
      })
    };
    const audit = new PostgresDataConnectionAuditPersistence(pool as never, async () => undefined);

    const resolution = await audit.resolveSourceMirrorCheckpointCursor("runtime-one", {
      ...TEST_TENANT,
      projectId: "project-one",
      sourceId: "source-postgres",
      targetObjectTypeIds: ["table:public.orders", "table:public.orders"]
    });

    assert.deepEqual(resolution, {
      cursor: "0/16B6A80",
      ambiguous: false,
      matchedDistinctCursors: 1
    });
    const aggregate = queries.find((query) => query.sql.includes("group by 1"));
    assert.ok(aggregate);
    assert.match(aggregate.sql, /mode <> 'snapshot'/);
    assert.match(aggregate.sql, /status in \('ready', 'running', 'replay_required'\)/);
    assert.match(aggregate.sql, /target_object_type_id = any\(\$\d+::text\[\]\)/);
    assert.match(aggregate.sql, /limit 2/);
    assert.doesNotMatch(aggregate.sql, /select\s+payload\s*(?:,|from)/i);
    assert.deepEqual(aggregate.params?.at(-1), ["table:public.orders"]);
  });

  it("fails closed when more than one committed cursor is present", async () => {
    const pool = {
      connect: async () => postgresClient((sql) => sql.includes("group by 1")
        ? { rows: [{ cursor: "0/16B6B00" }, { cursor: "0/16B6A80" }], rowCount: 2 }
        : { rows: [], rowCount: 0 })
    };
    const audit = new PostgresDataConnectionAuditPersistence(pool as never, async () => undefined);

    assert.deepEqual(await audit.resolveSourceMirrorCheckpointCursor("runtime-one", {
      ...TEST_TENANT,
      sourceId: "source-postgres"
    }), {
      ambiguous: true,
      matchedDistinctCursors: 2
    });
  });
});

function postgresClient(
  query: (sql: string, params?: unknown[]) => { rows: unknown[]; rowCount: number }
) {
  return {
    query: async (sql: string, params?: unknown[]) => query(sql, params),
    release: () => undefined
  };
}
