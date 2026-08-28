import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type pg from "pg";
import type { PlatformPersistenceStatus } from "../../core/persistence/platform_persistence_primitives.js";
import {
  buildPostgresSimulationReadinessEvidence,
  POSTGRES_SIMULATION_SCHEMA_MODULE,
  POSTGRES_SIMULATION_TABLES,
  type PostgresSimulationReadinessQueryExecutor
} from "./postgres_simulation_readiness.js";

describe("postgres simulation readiness evidence", () => {
  it("marks configured PostgreSQL simulation persistence ready when baseline, tables, and RLS are ready", async () => {
    const readiness = await buildPostgresSimulationReadinessEvidence({
      checkedAt: "2026-06-25T00:00:00.000Z",
      pool: postgresReadinessPool(),
      ready: async () => undefined,
      status: () => persistenceStatus("ready")
    });

    assert.equal(readiness.store?.status, "ready");
    assert.equal(readiness.store?.mode, "postgres");
    assert.equal(readiness.schema?.status, "ready");
    assert.equal(readiness.migrations?.status, "ready");
    assert.deepEqual(readiness.schema?.warnings, undefined);
    assert.equal(readiness.migrations?.evidence?.includes(`baseline.filename=${POSTGRES_SIMULATION_SCHEMA_MODULE}`), true);
  });

  it("reports concrete not-ready warnings for missing tables, unforced RLS, and baseline drift", async () => {
    const readiness = await buildPostgresSimulationReadinessEvidence({
      checkedAt: "2026-06-25T00:00:00.000Z",
      pool: postgresReadinessPool({
        baselineStatus: "failed",
        tableOverrides: {
          platform_simulation_metrics: { exists: false },
          platform_simulation_run_cursors: { force_row_security: false },
          platform_simulation_ticks: { row_security: false }
        }
      }),
      status: () => persistenceStatus("error")
    });

    assert.equal(readiness.store?.status, "not_ready");
    assert.equal(readiness.schema?.status, "not_ready");
    assert.equal(readiness.migrations?.status, "not_ready");
    assert.equal(readiness.store?.warnings?.some((warning) => warning.includes("Expected ready state")), true);
    assert.equal(readiness.schema?.warnings?.some((warning) => warning.includes("platform_simulation_metrics")), true);
    assert.equal(readiness.schema?.warnings?.some((warning) => warning.includes("platform_simulation_run_cursors")), true);
    assert.equal(readiness.schema?.warnings?.some((warning) => warning.includes("platform_simulation_ticks")), true);
    assert.deepEqual(readiness.migrations?.warnings, [`${POSTGRES_SIMULATION_SCHEMA_MODULE} is not applied.`]);
  });

  it("does not query schema evidence when the configured readiness hook fails", async () => {
    let queryCount = 0;
    const readiness = await buildPostgresSimulationReadinessEvidence({
      checkedAt: "2026-06-25T00:00:00.000Z",
      pool: {
        async query() {
          queryCount += 1;
          return queryResult([]);
        }
      },
      ready: async () => {
        throw new Error("database unavailable");
      }
    });

    assert.equal(queryCount, 0);
    assert.equal(readiness.store?.status, "not_ready");
    assert.equal(readiness.schema?.status, "unknown");
    assert.equal(readiness.migrations?.status, "unknown");
    assert.equal(readiness.store?.warnings?.[0], "PostgreSQL readiness hook failed: database unavailable");
  });
});

interface TableOverride {
  exists?: boolean;
  row_security?: boolean;
  force_row_security?: boolean;
}

interface ReadinessPoolOptions {
  baselineStatus?: string;
  tableOverrides?: Record<string, TableOverride>;
}

function persistenceStatus(state: PlatformPersistenceStatus["state"]): PlatformPersistenceStatus {
  return {
    enabled: true,
    backend: "postgres",
    state
  };
}

function postgresReadinessPool(options: ReadinessPoolOptions = {}): PostgresSimulationReadinessQueryExecutor {
  return {
    async query<T extends pg.QueryResultRow = pg.QueryResultRow>(sql: string): Promise<pg.QueryResult<T>> {
      if (sql.includes("platform_schema_baseline")) {
        return queryResult([{
          filename: POSTGRES_SIMULATION_SCHEMA_MODULE,
          status: options.baselineStatus ?? "applied",
          version: POSTGRES_SIMULATION_SCHEMA_MODULE.replace(/\.sql$/, "")
        } as unknown as T]);
      }
      return queryResult(POSTGRES_SIMULATION_TABLES.map((table) => ({
        table_name: table,
        exists: true,
        row_security: true,
        force_row_security: true,
        ...(options.tableOverrides?.[table] ?? {})
      } as unknown as T)));
    }
  };
}

function queryResult<T extends pg.QueryResultRow>(rows: T[]): pg.QueryResult<T> {
  return {
    command: "SELECT",
    fields: [],
    oid: 0,
    rowCount: rows.length,
    rows
  };
}
