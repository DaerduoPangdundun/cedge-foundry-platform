import pg from "pg";
import { serializedPostgresJsonbValue } from "../platform_persistence_postgres_jsonb_batches.js";
import type {
  SimulationScenarioDeleteOperation,
  SimulationScenarioUpsertOperation
} from "../../../../platform/simulation/stores/simulation_persistence.js";
import { setPostgresTenantContext } from "../platform_persistence_postgres_tenant.js";

export async function upsertPostgresSimulationScenario(
  client: pg.PoolClient,
  operation: SimulationScenarioUpsertOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const scenario = operation.scenario;
  await client.query(
    `insert into platform_simulation_scenarios
      (organization_id, space_id, scenario_id, project_id, resource_id, resource_type,
       profile, status, payload, created_by, created_at, updated_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11::timestamptz, $12::timestamptz)
     on conflict (organization_id, space_id, scenario_id)
     do update set project_id = excluded.project_id,
                   resource_id = excluded.resource_id,
                   resource_type = excluded.resource_type,
                   profile = excluded.profile,
                   status = excluded.status,
                   payload = excluded.payload,
                   created_by = excluded.created_by,
                   created_at = excluded.created_at,
                   updated_at = excluded.updated_at`,
    [
      tenant.organizationId,
      tenant.spaceId,
      scenario.scenarioId,
      scenario.projectId ?? null,
      scenario.resourceId ?? null,
      scenario.resourceType ?? null,
      scenario.profile,
      scenario.status,
      serializedPostgresJsonbValue(scenario, { valueLabel: "Simulation scenario" }).json,
      scenario.createdBy ?? null,
      scenario.createdAt,
      scenario.updatedAt
    ]
  );
}

export async function deletePostgresSimulationScenario(
  client: pg.PoolClient,
  operation: SimulationScenarioDeleteOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const params: unknown[] = [
    tenant.organizationId,
    tenant.spaceId,
    operation.scenarioId,
    operation.projectId,
    operation.resourceId ?? null,
    operation.resourceType ?? null
  ];
  await client.query(
    `delete from platform_simulation_scenarios
     where organization_id = $1
       and space_id = $2
       and scenario_id = $3
       and project_id = $4
       and ($5::text is null or resource_id = $5)
       and ($6::text is null or resource_type = $6)`,
    params
  );
}
