import assert from "node:assert/strict";
import { after } from "node:test";
import type pg from "pg";
import {
  platformDatabaseUrl,
  PostgresPlatformPersistenceService
} from "../../core/persistence/postgres/platform_persistence_postgres.js";
import { queryPostgresTenant } from "../../core/persistence/postgres/platform_persistence_postgres_tenant.js";
import { createPostgresSimulationStore } from "./postgres_simulation_store.js";
import { runSimulationStoreContractSuite } from "./simulation_store_contract.test.js";

const RUN_POSTGRES_INTEGRATION = process.env.FOUNDRY_SIMULATION_POSTGRES_TEST === "1";
const INTEGRATION_SCOPE = {
  organizationId: "simulation-postgres-contract-org",
  spaceId: "simulation-postgres-contract-space"
};
const INTEGRATION_NAMESPACE = "foundry-platform";

let persistence: PostgresPlatformPersistenceService | undefined;

runSimulationStoreContractSuite({
  name: "postgres simulation store",
  skip: RUN_POSTGRES_INTEGRATION
    ? false
    : "Set FOUNDRY_SIMULATION_POSTGRES_TEST=1 with FOUNDRY_DATABASE_URL or DATABASE_URL to run this PostgreSQL integration gate.",
  scope: INTEGRATION_SCOPE,
  resetStore: async () => {
    const service = await postgresPersistence();
    const pool = postgresPool(service);
    await queryPostgresTenant(pool, INTEGRATION_SCOPE, cleanupRunsSql(), [
      INTEGRATION_SCOPE.organizationId,
      INTEGRATION_SCOPE.spaceId
    ]);
    await queryPostgresTenant(pool, INTEGRATION_SCOPE, cleanupScenariosSql(), [
      INTEGRATION_SCOPE.organizationId,
      INTEGRATION_SCOPE.spaceId
    ]);
    await ensureIntegrationProjects(pool);
  },
  createStore: async () => {
    const service = await postgresPersistence();
    return createPostgresSimulationStore({
      namespace: INTEGRATION_NAMESPACE,
      pool: postgresPool(service),
      ready: () => service.ready()
    });
  }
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
      "FOUNDRY_DATABASE_URL or DATABASE_URL is required for the simulation PostgreSQL integration gate."
    );
    persistence = new PostgresPlatformPersistenceService(process.cwd(), connectionString);
    await persistence.ready();
  }
  return persistence;
}

function postgresPool(service: PostgresPlatformPersistenceService): pg.Pool {
  return (service as unknown as { pool: pg.Pool }).pool;
}

function cleanupRunsSql(): string {
  return `delete from platform_executions
          where organization_id = $1 and space_id = $2
            and namespace = 'foundry-platform'
            and kind_id = 'platform.simulation.run'`;
}

async function ensureIntegrationProjects(pool: pg.Pool): Promise<void> {
  for (const projectId of ["project-one", "project-two"]) {
    await queryPostgresTenant(
      pool,
      INTEGRATION_SCOPE,
      `insert into platform_projects
        (organization_id, space_id, namespace, project_id, name, status, icon, tags, members,
         payload, created_at, created_by, updated_at, updated_by)
       values ($1, $2, $3, $4::text, $4::text, 'active', 'folder-close', '[]'::jsonb, '[]'::jsonb,
               jsonb_build_object('id', $4::text, 'name', $4::text), now(), 'simulation-test', now(), 'simulation-test')
       on conflict (organization_id, space_id, namespace, project_id) do nothing`,
      [INTEGRATION_SCOPE.organizationId, INTEGRATION_SCOPE.spaceId, INTEGRATION_NAMESPACE, projectId]
    );
  }
}

function cleanupScenariosSql(): string {
  return `delete from platform_simulation_scenarios
          where organization_id = $1 and space_id = $2`;
}
