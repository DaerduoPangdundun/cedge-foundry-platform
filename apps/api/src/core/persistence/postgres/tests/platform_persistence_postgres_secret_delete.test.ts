import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type pg from "pg";
import { applyPostgresWriteOperation } from "../platform_persistence_postgres_write_operation_dispatch.js";

describe("PostgreSQL platform secret delete write operation", () => {
  it("routes the delete through the tenant-scoped write transaction", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return { rows: [], rowCount: sql.includes("delete from platform_secrets") ? 1 : 1 };
      }
    } as unknown as pg.PoolClient;

    await applyPostgresWriteOperation(client, {
      kind: "platform-secret.delete",
      namespace: "foundry",
      ref: "aip-control:platform:model:test:api-key",
      organizationId: "org-a",
      spaceId: "space-a"
    });

    assert.match(queries[0]?.sql ?? "", /set_config\('foundry\.organization_id'/u);
    assert.match(queries[1]?.sql ?? "", /delete from platform_secrets/u);
    assert.deepEqual(queries[1]?.params, [
      "org-a",
      "space-a",
      "foundry",
      "aip-control:platform:model:test:api-key"
    ]);
  });

  it("fails closed when the expected secret does not exist", async () => {
    const client = {
      query: async (sql: string) => ({ rows: [], rowCount: sql.includes("delete from platform_secrets") ? 0 : 1 })
    } as unknown as pg.PoolClient;

    await assert.rejects(
      applyPostgresWriteOperation(client, {
        kind: "platform-secret.delete",
        namespace: "foundry",
        organizationId: "org-a",
        spaceId: "space-a",
        ref: "missing-secret"
      }),
      /platform secret was not found: missing-secret/u
    );
  });
});
