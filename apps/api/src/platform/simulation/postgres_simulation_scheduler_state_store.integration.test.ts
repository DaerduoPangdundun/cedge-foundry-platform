import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import type pg from "pg";
import {
  platformDatabaseUrl,
  PostgresPlatformPersistenceService
} from "../../core/persistence/postgres/platform_persistence_postgres.js";
import { queryPostgresTenant } from "../../core/persistence/postgres/platform_persistence_postgres_tenant.js";
import {
  createPostgresSimulationPendingRecoverySchedulerStateStore
} from "./postgres_simulation_scheduler_state_store.js";

const RUN_POSTGRES_INTEGRATION = process.env.FOUNDRY_SIMULATION_POSTGRES_TEST === "1";
const INTEGRATION_SCOPE = {
  organizationId: "simulation-scheduler-state-postgres-org",
  spaceId: "simulation-scheduler-state-postgres-space"
};

let persistence: PostgresPlatformPersistenceService | undefined;

describe("postgres simulation pending recovery scheduler state store", {
  skip: RUN_POSTGRES_INTEGRATION
    ? false
    : "Set FOUNDRY_SIMULATION_POSTGRES_TEST=1 with FOUNDRY_DATABASE_URL or DATABASE_URL to run this PostgreSQL scheduler state gate."
}, () => {
  it("stores and returns defensive scheduler state snapshots", async () => {
    const service = await postgresPersistence();
    const pool = postgresPool(service);
    await cleanupState(pool);
    const store = createPostgresSimulationPendingRecoverySchedulerStateStore({
      pool,
      ready: () => service.ready(),
      scope: INTEGRATION_SCOPE
    });

    assert.equal(await store.getPendingRecoverySchedulerState(), undefined);

    const saved = await store.putPendingRecoverySchedulerState({
      inProgress: true,
      lastStartedAt: "2026-06-25T00:00:00.000Z",
      updatedAt: "2026-06-25T00:00:00.000Z"
    });
    saved.inProgress = false;

    assert.deepEqual(await store.getPendingRecoverySchedulerState(), {
      inProgress: true,
      lastStartedAt: "2026-06-25T00:00:00.000Z",
      updatedAt: "2026-06-25T00:00:00.000Z"
    });

    assert.deepEqual(await store.putPendingRecoverySchedulerState({
      inProgress: false,
      lastCompletedAt: "2026-06-25T00:01:00.000Z",
      lastStartedAt: "2026-06-25T00:00:00.000Z",
      updatedAt: "2026-06-25T00:01:00.000Z"
    }), {
      inProgress: false,
      lastCompletedAt: "2026-06-25T00:01:00.000Z",
      lastStartedAt: "2026-06-25T00:00:00.000Z",
      updatedAt: "2026-06-25T00:01:00.000Z"
    });
  });
});

after(async () => {
  if (persistence) {
    await postgresPool(persistence).end();
    persistence = undefined;
  }
});

async function postgresPersistence(): Promise<PostgresPlatformPersistenceService> {
  if (!persistence) {
    const connectionString = platformDatabaseUrl();
    assert.ok(
      connectionString,
      "FOUNDRY_DATABASE_URL or DATABASE_URL is required for the simulation scheduler PostgreSQL integration gate."
    );
    persistence = new PostgresPlatformPersistenceService(process.cwd(), connectionString);
    await persistence.ready();
  }
  return persistence;
}

function postgresPool(service: PostgresPlatformPersistenceService): pg.Pool {
  return (service as unknown as { pool: pg.Pool }).pool;
}

async function cleanupState(pool: pg.Pool): Promise<void> {
  await queryPostgresTenant(pool, INTEGRATION_SCOPE, cleanupStateSql(), [
    INTEGRATION_SCOPE.organizationId,
    INTEGRATION_SCOPE.spaceId
  ]);
}

function cleanupStateSql(): string {
  return `delete from platform_simulation_scheduler_state
          where organization_id = $1 and space_id = $2`;
}
