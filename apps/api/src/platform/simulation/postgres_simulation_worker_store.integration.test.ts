import assert from "node:assert/strict";
import { after } from "node:test";
import type pg from "pg";
import type { SimulationProjectScope } from "#shared/simulation";
import {
  platformDatabaseUrl,
  PostgresPlatformPersistenceService
} from "../../core/persistence/postgres/platform_persistence_postgres.js";
import { queryPostgresTenant } from "../../core/persistence/postgres/platform_persistence_postgres_tenant.js";
import { createPostgresSimulationWorkerStores } from "./postgres_simulation_worker_store.js";
import { runSimulationWorkerStoreContractSuite } from "./simulation_worker_store_contract.test.js";

const RUN_POSTGRES_INTEGRATION = process.env.FOUNDRY_SIMULATION_POSTGRES_TEST === "1";
const INTEGRATION_SCOPE = {
  organizationId: "simulation-worker-postgres-contract-org",
  spaceId: "simulation-worker-postgres-contract-space"
};
const CONTRACT_TENANT_SCOPES: SimulationProjectScope[] = [
  INTEGRATION_SCOPE,
  { organizationId: "org-a", spaceId: "space-a" },
  { organizationId: "org-a", spaceId: "space-a", projectId: "project-a" },
  { organizationId: "org-b", spaceId: "space-b" }
];

let persistence: PostgresPlatformPersistenceService | undefined;

runSimulationWorkerStoreContractSuite({
  createStores: async () => {
    const service = await postgresPersistence();
    return createPostgresSimulationWorkerStores({
      pool: postgresPool(service),
      ready: () => service.ready(),
      scope: INTEGRATION_SCOPE
    });
  },
  name: "postgres simulation",
  resetStores: async () => {
    const service = await postgresPersistence();
    const pool = postgresPool(service);
    for (const scope of CONTRACT_TENANT_SCOPES) {
      const projectId = "projectId" in scope ? scope.projectId : undefined;
      if (projectId) {
        await queryPostgresTenant(pool, scope, cleanupRegistrationsSql(), [
          scope.organizationId,
          scope.spaceId,
          projectId
        ]);
      }
      await queryPostgresTenant(pool, scope, cleanupResultsSql(), [
        scope.organizationId,
        scope.spaceId
      ]);
      await queryPostgresTenant(pool, scope, cleanupJobsSql(), [
        scope.organizationId,
        scope.spaceId
      ]);
      for (const table of [
        "platform_simulation_worker_fleet_alert_events",
        "platform_simulation_worker_fleet_alert_states",
        "platform_simulation_worker_fleet_observations"
      ]) {
        await queryPostgresTenant(pool, scope, `delete from ${table} where organization_id = $1 and space_id = $2`, [
          scope.organizationId,
          scope.spaceId
        ]);
      }
    }
  },
  skip: RUN_POSTGRES_INTEGRATION
    ? false
    : "Set FOUNDRY_SIMULATION_POSTGRES_TEST=1 with FOUNDRY_DATABASE_URL or DATABASE_URL to run this PostgreSQL worker store gate."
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
      "FOUNDRY_DATABASE_URL or DATABASE_URL is required for the simulation worker PostgreSQL integration gate."
    );
    persistence = new PostgresPlatformPersistenceService(process.cwd(), connectionString);
    await persistence.ready();
  }
  return persistence;
}

function postgresPool(service: PostgresPlatformPersistenceService): pg.Pool {
  return (service as unknown as { pool: pg.Pool }).pool;
}

function cleanupResultsSql(): string {
  return `delete from platform_simulation_worker_results
          where organization_id = $1 and space_id = $2`;
}

function cleanupRegistrationsSql(): string {
  return `delete from platform_simulation_worker_registrations
          where organization_id = $1 and space_id = $2 and project_id = $3`;
}

function cleanupJobsSql(): string {
  return `delete from platform_simulation_worker_jobs
          where organization_id = $1 and space_id = $2`;
}
