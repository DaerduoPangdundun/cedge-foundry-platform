import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type pg from "pg";
import type { PlatformPersistenceStatus } from "../../core/persistence/platform_persistence_primitives.js";
import {
  POSTGRES_SIMULATION_SCHEMA_MODULE,
  POSTGRES_SIMULATION_TABLES
} from "./postgres_simulation_readiness.js";
import {
  createConfiguredPostgresSimulationService,
  createConfiguredPostgresSimulationServiceFromPersistence,
  type ConfiguredPostgresSimulationPersistence
} from "./postgres_simulation_runtime.js";

describe("configured postgres simulation runtime", () => {
  it("includes durable worker fleet telemetry in the PostgreSQL readiness gate", () => {
    assert.deepEqual(
      POSTGRES_SIMULATION_TABLES.filter((table) => table.includes("worker_fleet")),
      [
        "platform_simulation_worker_fleet_observations",
        "platform_simulation_worker_fleet_alert_states",
        "platform_simulation_worker_fleet_alert_events"
      ]
    );
  });

  it("constructs a Postgres-backed simulation service with injected readiness evidence", async () => {
    const readyCalls: string[] = [];
    const simulation = await createConfiguredPostgresSimulationService({
      checkedAt: "2026-06-25T00:00:00.000Z",
      pool: postgresRuntimePool(),
      ready: async () => {
        readyCalls.push("ready");
      },
      status: () => persistenceStatus("ready")
    });
    const capabilities = simulation.capabilities();

    assert.deepEqual(readyCalls, ["ready"]);
    assert.equal(capabilities.adapters.persistence, "external");
    assert.equal(capabilities.readiness.store.status, "ready");
    assert.equal(capabilities.readiness.store.mode, "postgres");
    assert.equal(capabilities.readiness.schema.status, "ready");
    assert.equal(capabilities.readiness.migrations.status, "ready");
    assert.equal(capabilities.readiness.migrations.evidence?.includes(`baseline.filename=${POSTGRES_SIMULATION_SCHEMA_MODULE}`), true);
  });

  it("keeps the configured runtime observable when Postgres readiness fails", async () => {
    const simulation = await createConfiguredPostgresSimulationService({
      checkedAt: "2026-06-25T00:00:00.000Z",
      pool: postgresRuntimePool(),
      ready: async () => {
        throw new Error("postgres offline");
      },
      status: () => persistenceStatus("error")
    });
    const capabilities = simulation.capabilities();

    assert.equal(capabilities.adapters.persistence, "external");
    assert.equal(capabilities.readiness.store.status, "not_ready");
    assert.equal(capabilities.readiness.store.mode, "postgres");
    assert.equal(capabilities.readiness.schema.status, "unknown");
    assert.equal(capabilities.readiness.migrations.status, "unknown");
    assert.equal(capabilities.readiness.store.warnings?.[0], "PostgreSQL readiness hook failed: postgres offline");
  });

  it("constructs from a configured Postgres persistence service facade", async () => {
    const persistence: ConfiguredPostgresSimulationPersistence = {
      postgresPoolForInternalAdapters: () => postgresRuntimePool(),
      ready: async () => undefined,
      status: () => persistenceStatus("ready")
    };
    const simulation = await createConfiguredPostgresSimulationServiceFromPersistence(persistence, {
      checkedAt: "2026-06-25T00:00:00.000Z"
    });
    const capabilities = simulation.capabilities();

    assert.equal(capabilities.adapters.persistence, "external");
    assert.equal(capabilities.readiness.store.mode, "postgres");
    assert.equal(capabilities.readiness.schema.status, "ready");
  });
});

function persistenceStatus(state: PlatformPersistenceStatus["state"]): PlatformPersistenceStatus {
  return {
    enabled: true,
    backend: "postgres",
    state
  };
}

function postgresRuntimePool(): pg.Pool {
  return {
    async query<T extends pg.QueryResultRow = pg.QueryResultRow>(sql: string): Promise<pg.QueryResult<T>> {
      if (sql.includes("platform_schema_baseline")) {
        return queryResult([{
          filename: POSTGRES_SIMULATION_SCHEMA_MODULE,
          status: "applied",
          version: POSTGRES_SIMULATION_SCHEMA_MODULE.replace(/\.sql$/, "")
        } as unknown as T]);
      }
      return queryResult(POSTGRES_SIMULATION_TABLES.map((table) => ({
        table_name: table,
        exists: true,
        row_security: true,
        force_row_security: true
      } as unknown as T)));
    }
  } as unknown as pg.Pool;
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
