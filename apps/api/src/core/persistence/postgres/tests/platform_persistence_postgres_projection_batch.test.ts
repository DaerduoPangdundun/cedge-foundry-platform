import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformPersistenceTransaction } from "../../platform_persistence_primitives.js";
import { PostgresPlatformPersistenceService } from "../platform_persistence_postgres.js";
import { readPostgresPlatformPersistenceProjectionHealth } from "../platform_persistence_postgres_projection.js";

describe("PostgresPlatformPersistenceService projection batch claims", () => {
  it("claims lease, reads checkpoint, and reads transaction page through one CTE query", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes("with lease as")) {
          return {
            rows: [{
              lease_organization_id: "platform",
              lease_space_id: "platform-default",
              lease_namespace: "foundry",
              lease_area: "config",
              lease_projection_id: "projection-one",
              lease_stream: "workspace",
              lease_worker_id: "worker-a",
              lease_token: "token-a",
              lease_claimed_at: "2026-06-13T00:00:00.000Z",
              lease_lease_until: "2026-06-13T00:05:00.000Z",
              lease_updated_at: "2026-06-13T00:00:00.000Z",
              checkpoint_organization_id: "platform",
              checkpoint_space_id: "platform-default",
              checkpoint_namespace: "foundry",
              checkpoint_area: "config",
              checkpoint_projection_id: "projection-one",
              checkpoint_stream: "workspace",
              checkpoint_seq: "41",
              checkpoint_snapshot_transaction_id: "tx-41",
              checkpoint_snapshot_at: "2026-06-13T00:00:00.000Z",
              checkpoint_state: { consumed: "tx-41" },
              checkpoint_updated_at: "2026-06-13T00:00:00.000Z",
              transaction_seq: "42",
              organization_id: "platform",
              space_id: "platform-default",
              namespace: "foundry",
              area: "config",
              stream: "workspace",
              transaction_id: "tx-42",
              transaction_type: "UPDATE",
              subject_id: "draft-one",
              payload: { version: 42 },
              created_at: "2026-06-13T00:01:00.000Z",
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

    const batch = await persistence.claimProjectionBatch({
      organizationId: "platform",
      spaceId: "platform-default",
      namespace: "foundry",
      area: "config",
      projectionId: "projection-one",
      stream: "workspace",
      workerId: "worker-a",
      leaseToken: "token-a",
      claimedAt: "2026-06-13T00:00:00.000Z",
      leaseUntil: "2026-06-13T00:05:00.000Z",
      limit: 25
    });

    const cteQueries = queries.filter((query) => query.sql.includes("with lease as"));
    assert.equal(cteQueries.length, 1);
    assert.equal(queries.filter((query) => query.sql.includes("from platform_projection_checkpoints") && !query.sql.includes("with lease as")).length, 0);
    assert.equal(queries.filter((query) => query.sql.includes("from platform_transactions") && !query.sql.includes("with lease as")).length, 0);
    assert.equal(cteQueries[0]?.params?.[10], 25);
    assert.equal(batch?.lease.workerId, "worker-a");
    assert.equal(batch?.checkpoint?.checkpointSeq, 41);
    assert.deepEqual(batch?.transactions.map((transaction: PlatformPersistenceTransaction) => transaction.transactionId), ["tx-42"]);
  });

  it("reads projection health with tenant scope and per-stream latest transaction lookups", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes("with projection_keys as")) {
          return {
            rows: [{
              organization_id: "platform",
              space_id: "platform-default",
              namespace: "foundry",
              area: "config",
              projection_id: "projection-one",
              stream: "workspace",
              checkpoint_seq: "40",
              snapshot_transaction_id: "tx-40",
              snapshot_at: "2026-06-13T00:00:00.000Z",
              checkpoint_updated_at: "2026-06-13T00:01:00.000Z",
              worker_id: "worker-a",
              claimed_at: "2026-06-13T00:02:00.000Z",
              lease_until: "2026-06-13T00:10:00.000Z",
              lease_updated_at: "2026-06-13T00:02:00.000Z",
              latest_transaction_seq: "42",
              latest_transaction_at: "2026-06-13T00:03:00.000Z"
            }],
            rowCount: 1
          };
        }
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined
    };
    const pool = { connect: async () => client };

    const health = await readPostgresPlatformPersistenceProjectionHealth(
      pool as never,
      { enabled: true, backend: "postgres", state: "ready" },
      "2026-06-13T00:04:00.000Z"
    );

    const healthQuery = queries.find((query) => query.sql.includes("with projection_keys as"));
    assert.ok(healthQuery);
    assert.match(healthQuery.sql, /left join lateral/s);
    assert.match(healthQuery.sql, /order by transaction_seq desc/s);
    assert.match(healthQuery.sql, /limit \$3/);
    assert.doesNotMatch(healthQuery.sql, /group by .*platform_transactions/s);
    assert.deepEqual(healthQuery.params, ["platform", "platform-default", 200]);
    assert.equal(health.summary.pendingTransactions, 2);
    assert.equal(health.projections[0]?.status, "lagging");
    assert.equal(health.projections[0]?.lease?.status, "active");
  });

  it("bounds projection health by requested stream scope", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes("with projection_keys as")) {
          return { rows: [], rowCount: 0 };
        }
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined
    };
    const pool = { connect: async () => client };

    await readPostgresPlatformPersistenceProjectionHealth(
      pool as never,
      { enabled: true, backend: "postgres", state: "ready" },
      "2026-06-13T00:04:00.000Z",
      {
        namespace: "foundry",
        area: "config",
        stream: "workspace",
        projectionId: "projection-one",
        limit: 25
      }
    );

    const healthQuery = queries.find((query) => query.sql.includes("with projection_keys as"));
    assert.ok(healthQuery);
    assert.match(healthQuery.sql, /namespace = \$3/);
    assert.match(healthQuery.sql, /area = \$4/);
    assert.match(healthQuery.sql, /stream = \$5/);
    assert.match(healthQuery.sql, /projection_id = \$6/);
    assert.match(healthQuery.sql, /order by namespace, area, stream, projection_id\s+limit \$7/s);
    assert.deepEqual(healthQuery.params, [
      "platform",
      "platform-default",
      "foundry",
      "config",
      "workspace",
      "projection-one",
      25
    ]);
  });
});
