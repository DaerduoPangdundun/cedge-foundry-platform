import pg from "pg";
import type { AiScenarioRunRecord } from "#shared/ai";
import type {
  PlatformScenarioRunListFilters,
  PlatformScenarioRunPersistence,
  PlatformScenarioRunUpsertOperation
} from "../../../../platform/scenarios/platform_scenario_run_persistence.js";
import type { PlatformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { platformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { boundedLimit } from "../platform_persistence_postgres_model.js";
import { serializedPostgresJsonbValue } from "../platform_persistence_postgres_jsonb_batches.js";
import {
  queryPostgresTenant
} from "../platform_persistence_postgres_tenant.js";
import {
  AI_SCENARIO_RUN_EXECUTION_KIND,
  aiScenarioRunExecutionId,
  upsertPostgresAiScenarioRunExecution,
  upsertPostgresAiScenarioRunExecutions
} from "./platform_persistence_postgres_scenario_executions.js";

export async function upsertPostgresScenarioRun(
  client: pg.PoolClient,
  operation: PlatformScenarioRunUpsertOperation
): Promise<void> {
  await upsertPostgresAiScenarioRunExecution(client, operation);
}

export async function upsertPostgresScenarioRuns(
  client: pg.PoolClient,
  operations: PlatformScenarioRunUpsertOperation[]
): Promise<void> {
  await upsertPostgresAiScenarioRunExecutions(client, operations);
}

export class PostgresPlatformScenarioRunPersistence implements PlatformScenarioRunPersistence {
  constructor(
    private readonly pool: pg.Pool,
    private readonly ready: () => Promise<void>
  ) {}

  async getRun(namespace: string, runId: string, tenantScope: PlatformTenantScope = {}): Promise<AiScenarioRunRecord | null> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select body
       from platform_execution_records
       where organization_id = $1 and space_id = $2 and namespace = $3
         and execution_id = $4 and kind_id = $5`,
      [tenant.organizationId, tenant.spaceId, namespace, aiScenarioRunExecutionId(runId), AI_SCENARIO_RUN_EXECUTION_KIND]
    );
    return (result.rows[0]?.body as AiScenarioRunRecord | undefined) ?? null;
  }

  async listRuns(namespace: string, limit = 20, filters: PlatformScenarioRunListFilters = {}): Promise<AiScenarioRunRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(filters);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3", `kind_id = '${AI_SCENARIO_RUN_EXECUTION_KIND}'`];
    if (filters.projectId) {
      params.push(filters.projectId);
      where.push(`project_id = $${params.length}`);
    }
    if (filters.resourceId) {
      params.push(filters.resourceId);
      where.push(`resource_id = $${params.length}`);
    }
    if (filters.resourceType) {
      params.push(serializedPostgresJsonbValue(
        { resourceType: filters.resourceType },
        { valueLabel: "scenario run resource filter" }
      ).json);
      where.push(`metadata @> $${params.length}::jsonb`);
    }
    params.push(boundedLimit(limit, 20, 500));
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select body
       from platform_execution_records
       where ${where.join(" and ")}
       order by started_at desc, execution_id desc
       limit $${params.length}`,
      params
    );
    return result.rows.map((row) => row.body as AiScenarioRunRecord);
  }
}
