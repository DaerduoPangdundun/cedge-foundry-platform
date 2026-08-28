import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import type pg from "pg";
import {
  platformDatabaseUrl,
  PostgresPlatformPersistenceService
} from "../../core/persistence/postgres/platform_persistence_postgres.js";
import { queryPostgresTenant } from "../../core/persistence/postgres/platform_persistence_postgres_tenant.js";
import {
  createPostgresSimulationWorkerPendingRecoveryRetryStateProvider
} from "./postgres_simulation_retry_state_provider.js";
import type {
  SimulationWorkerPendingRecoveryRetryState
} from "./simulation_worker_pending_commit_retry_state.js";

const RUN_POSTGRES_INTEGRATION = process.env.FOUNDRY_SIMULATION_POSTGRES_TEST === "1";
const INTEGRATION_SCOPE = {
  organizationId: "simulation-retry-state-postgres-org",
  spaceId: "simulation-retry-state-postgres-space"
};

let persistence: PostgresPlatformPersistenceService | undefined;

describe("postgres simulation pending recovery retry state provider", {
  skip: RUN_POSTGRES_INTEGRATION
    ? false
    : "Set FOUNDRY_SIMULATION_POSTGRES_TEST=1 with FOUNDRY_DATABASE_URL or DATABASE_URL to run this PostgreSQL retry state gate."
}, () => {
  it("stores, returns, and lists due retry state snapshots", async () => {
    const service = await postgresPersistence();
    const pool = postgresPool(service);
    await cleanupState(pool);
    const provider = createPostgresSimulationWorkerPendingRecoveryRetryStateProvider({
      pool,
      ready: () => service.ready(),
      scope: INTEGRATION_SCOPE
    });

    assert.equal(await provider.getRetryState("missing"), undefined);

    const saved = await provider.putRetryState(retryStateFixture({
      nextRetryAt: "2026-06-25T00:02:00.000Z",
      resultId: "result-two",
      status: "retry_wait"
    }));
    saved.attemptCount = 99;

    await provider.putRetryState(retryStateFixture({
      nextRetryAt: "2026-06-25T00:01:00.000Z",
      resultId: "result-one",
      status: "retry_wait"
    }));
    await provider.putRetryState(retryStateFixture({
      nextRetryAt: "2026-06-25T00:05:00.000Z",
      resultId: "result-later",
      status: "retry_wait"
    }));

    assert.equal((await provider.getRetryState("result-two"))?.attemptCount, 1);
    const due = await provider.listDueRetryStates("2026-06-25T00:03:00.000Z", 10);
    assert.deepEqual(due.map((state) => state.resultId), ["result-one", "result-two"]);

    assert.deepEqual(await provider.listDueRetryStates("2026-06-25T00:03:00.000Z", 0), []);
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
      "FOUNDRY_DATABASE_URL or DATABASE_URL is required for the simulation retry PostgreSQL integration gate."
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
  return `delete from platform_simulation_retry_state
          where organization_id = $1 and space_id = $2`;
}

const T0 = "2026-06-25T00:00:00.000Z";

function retryStateFixture(
  patch: Partial<SimulationWorkerPendingRecoveryRetryState> = {}
): SimulationWorkerPendingRecoveryRetryState {
  return {
    attemptCount: 1,
    lastDecision: "retry_later",
    lastDiagnosticCode: "simulation.pending_recovery.replay_blocked.source_unavailable",
    lastUpdatedAt: T0,
    resultId: "result-one",
    status: "pending",
    ...patch
  };
}
