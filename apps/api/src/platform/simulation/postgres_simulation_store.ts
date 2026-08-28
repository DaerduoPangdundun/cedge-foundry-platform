import pg from "pg";
import type {
  SimulationEvent,
  SimulationEventsQuery,
  SimulationMetric,
  SimulationMetricsQuery,
  SimulationObjectState,
  SimulationProjectScope,
  SimulationRun,
  SimulationRunId,
  SimulationScenario,
  SimulationScenarioId,
  SimulationStateQuery
} from "#shared/simulation";
import { writeBatchTransactionGuardStatements } from "../../core/persistence/postgres/platform_persistence_postgres_model.js";
import {
  queryPostgresTenant,
  withPostgresTenantClient
} from "../../core/persistence/postgres/platform_persistence_postgres_tenant.js";
import { platformTenantScope } from "../tenancy/platform_tenant_scope.js";
import type {
  SimulationLedgerCounts,
  SimulationStore,
  SimulationTickCommit
} from "./simulation_store.js";
import {
  SimulationStoreConflictError,
  SimulationStoreNotFoundError
} from "./simulation_store_errors.js";
import {
  appendProjectFilters,
  appendTickFilters,
  clone,
  emptyLedgerCounts,
  scopedProjectWhere
} from "./postgres_simulation_store_helpers.js";
import {
  insertPostgresSimulationEvents,
  insertPostgresSimulationIntents,
  insertPostgresSimulationMetrics,
  insertPostgresSimulationTick,
  upsertPostgresSimulationStates
} from "./postgres_simulation_store_writes.js";
import {
  registerPostgresSimulationRunKind,
  SIMULATION_RUN_EXECUTION_KIND,
  simulationRunExecutionId,
  upsertPostgresSimulationRunExecution
} from "./postgres_simulation_executions.js";

interface PayloadRow<T> extends pg.QueryResultRow {
  payload: T;
}

interface CountRow extends pg.QueryResultRow {
  count: string;
}

interface LedgerCountRow extends pg.QueryResultRow {
  ticks: string;
  intents: string;
  events: string;
  metrics: string;
  states: string;
}

interface CurrentTickRow extends pg.QueryResultRow {
  current_tick: number;
}

export interface PostgresSimulationStoreOptions {
  namespace?: string;
  pool: pg.Pool;
  ready?: () => Promise<void>;
}

export function createPostgresSimulationStore(options: PostgresSimulationStoreOptions): SimulationStore {
  return new PostgresSimulationStore(options);
}

export class PostgresSimulationStore implements SimulationStore {
  private readonly namespace: string;
  private readonly pool: pg.Pool;
  private readonly ready: () => Promise<void>;

  constructor(options: PostgresSimulationStoreOptions) {
    this.namespace = options.namespace?.trim() || "foundry-platform";
    this.pool = options.pool;
    this.ready = options.ready ?? (async () => undefined);
  }

  async listScenarios(scope: SimulationProjectScope = {}, limit?: number): Promise<SimulationScenario[]> {
    const tenant = platformTenantScope(scope);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId];
    const where = scopedProjectWhere(scope, params);
    const limitClause = typeof limit === "number" ? `\n       limit $${params.push(Math.max(0, limit))}` : "";
    const result = await this.query<PayloadRow<SimulationScenario>>(
      scope,
      `select payload
       from platform_simulation_scenarios
       where ${where.join(" and ")}
       order by updated_at desc, scenario_id desc${limitClause}`,
      params
    );
    return result.rows.map((row) => clone(row.payload));
  }

  async getScenario(
    scenarioId: SimulationScenarioId,
    scope: SimulationProjectScope = {}
  ): Promise<SimulationScenario | null> {
    const tenant = platformTenantScope(scope);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, scenarioId];
    const where = ["organization_id = $1", "space_id = $2", "scenario_id = $3"];
    appendProjectFilters(where, params, scope);
    const result = await this.query<PayloadRow<SimulationScenario>>(
      scope,
      `select payload
       from platform_simulation_scenarios
       where ${where.join(" and ")}`,
      params
    );
    return clone(result.rows[0]?.payload ?? null);
  }

  async createScenario(scenario: SimulationScenario): Promise<void> {
    await this.withClient(scenario, async (client, tenant) => {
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
          JSON.stringify(scenario),
          scenario.createdBy ?? null,
          scenario.createdAt,
          scenario.updatedAt
        ]
      );
    });
  }

  async countRunsForScenario(
    scenarioId: SimulationScenarioId,
    scope: SimulationProjectScope = {}
  ): Promise<number> {
    const tenant = platformTenantScope(scope);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, this.namespace, scenarioId];
    const where = [
      "cursor.organization_id = $1",
      "cursor.space_id = $2",
      "cursor.namespace = $3",
      "cursor.scenario_id = $4",
      `execution.kind_id = '${SIMULATION_RUN_EXECUTION_KIND}'`
    ];
    appendRunExecutionScopeFilters(where, params, scope);
    const result = await this.query<CountRow>(
      scope,
      `select count(*)::text as count
       from platform_simulation_run_cursors cursor
       join platform_execution_records execution
         on execution.organization_id = cursor.organization_id
        and execution.space_id = cursor.space_id
        and execution.namespace = cursor.namespace
        and execution.execution_id = cursor.execution_id
       where ${where.join(" and ")}`,
      params
    );
    return Number(result.rows[0]?.count ?? 0);
  }

  async listRuns(
    scenarioId: SimulationScenarioId,
    scope: SimulationProjectScope = {},
    limit?: number
  ): Promise<SimulationRun[]> {
    const tenant = platformTenantScope(scope);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, this.namespace, scenarioId];
    const where = [
      "cursor.organization_id = $1",
      "cursor.space_id = $2",
      "cursor.namespace = $3",
      "cursor.scenario_id = $4",
      `execution.kind_id = '${SIMULATION_RUN_EXECUTION_KIND}'`
    ];
    appendRunExecutionScopeFilters(where, params, scope);
    const limitClause = typeof limit === "number" ? `\n       limit $${params.push(Math.max(0, limit))}` : "";
    const result = await this.query<PayloadRow<SimulationRun>>(
      scope,
      `select execution.body as payload
       from platform_simulation_run_cursors cursor
       join platform_execution_records execution
         on execution.organization_id = cursor.organization_id
        and execution.space_id = cursor.space_id
        and execution.namespace = cursor.namespace
        and execution.execution_id = cursor.execution_id
       where ${where.join(" and ")}
       order by cursor.updated_at desc, cursor.run_id desc${limitClause}`,
      params
    );
    return result.rows.map((row) => clone(row.payload));
  }

  async getRun(runId: SimulationRunId, scope: SimulationProjectScope = {}): Promise<SimulationRun | null> {
    const tenant = platformTenantScope(scope);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, this.namespace, simulationRunExecutionId(runId)];
    const where = [
      "organization_id = $1",
      "space_id = $2",
      "namespace = $3",
      "execution_id = $4",
      `kind_id = '${SIMULATION_RUN_EXECUTION_KIND}'`
    ];
    appendRunExecutionScopeFilters(where, params, scope, "");
    const result = await this.query<PayloadRow<SimulationRun>>(
      scope,
      `select body as payload
       from platform_execution_records
       where ${where.join(" and ")}`,
      params
    );
    return clone(result.rows[0]?.payload ?? null);
  }

  async createRun(run: SimulationRun): Promise<void> {
    await this.withClient(run, async (client, tenant) => {
      await client.query("begin");
      try {
        for (const statement of writeBatchTransactionGuardStatements()) {
          await client.query(statement);
        }
        await registerPostgresSimulationRunKind(client, this.namespace, tenant);
        await upsertPostgresSimulationRunExecution(client, run, this.namespace);
        const cursor = await client.query(
          `insert into platform_simulation_run_cursors
            (organization_id, space_id, run_id, namespace, execution_id, scenario_id, clock_mode, current_tick, updated_at)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9::timestamptz)
           on conflict (organization_id, space_id, run_id)
           do update set scenario_id = excluded.scenario_id,
                         clock_mode = excluded.clock_mode,
                         current_tick = excluded.current_tick,
                         updated_at = excluded.updated_at
           where platform_simulation_run_cursors.namespace = excluded.namespace
             and platform_simulation_run_cursors.execution_id = excluded.execution_id`,
          [
            tenant.organizationId,
            tenant.spaceId,
            run.runId,
            this.namespace,
            simulationRunExecutionId(run.runId),
            run.scenarioId,
            run.clockMode,
            run.currentTick,
            run.updatedAt
          ]
        );
        if (cursor.rowCount !== 1) {
          throw new SimulationStoreConflictError();
        }
        await client.query("commit");
      } catch (error) {
        await client.query("rollback").catch(() => undefined);
        throw error;
      }
    });
  }

  async ledgerCounts(runId: SimulationRunId, scope: SimulationProjectScope = {}): Promise<SimulationLedgerCounts> {
    if (!(await this.runVisible(runId, scope))) return emptyLedgerCounts();
    const tenant = platformTenantScope(scope);
    const result = await this.query<LedgerCountRow>(
      scope,
      `select
         (select count(*)::text from platform_simulation_ticks
          where organization_id = $1 and space_id = $2 and run_id = $3) as ticks,
         (select count(*)::text from platform_simulation_action_intents
          where organization_id = $1 and space_id = $2 and run_id = $3) as intents,
         (select count(*)::text from platform_simulation_events
          where organization_id = $1 and space_id = $2 and run_id = $3) as events,
         (select count(*)::text from platform_simulation_metrics
          where organization_id = $1 and space_id = $2 and run_id = $3) as metrics,
         (select count(*)::text from platform_simulation_object_states
          where organization_id = $1 and space_id = $2 and run_id = $3) as states`,
      [tenant.organizationId, tenant.spaceId, runId]
    );
    const row = result.rows[0];
    return {
      ticks: Number(row?.ticks ?? 0),
      intents: Number(row?.intents ?? 0),
      events: Number(row?.events ?? 0),
      metrics: Number(row?.metrics ?? 0),
      states: Number(row?.states ?? 0)
    };
  }

  async hasState(
    runId: SimulationRunId,
    objectTypeId: string,
    objectId: string,
    scope: SimulationProjectScope = {}
  ): Promise<boolean> {
    if (!(await this.runVisible(runId, scope))) return false;
    const tenant = platformTenantScope(scope);
    const result = await this.query(
      scope,
      `select 1
       from platform_simulation_object_states
       where organization_id = $1 and space_id = $2 and run_id = $3
         and object_type_id = $4 and object_id = $5
       limit 1`,
      [tenant.organizationId, tenant.spaceId, runId, objectTypeId, objectId]
    );
    return (result.rowCount ?? 0) > 0;
  }

  async commitTick(commit: SimulationTickCommit): Promise<void> {
    await this.withClient(commit.run, async (client, tenant) => {
      await client.query("begin");
      try {
        for (const statement of writeBatchTransactionGuardStatements()) {
          await client.query(statement);
        }
        const current = await client.query<CurrentTickRow>(
          `select current_tick
           from platform_simulation_run_cursors
           where organization_id = $1 and space_id = $2 and run_id = $3 and namespace = $4
           for update`,
          [tenant.organizationId, tenant.spaceId, commit.run.runId, this.namespace]
        );
        const currentTick = current.rows[0]?.current_tick;
        if (currentTick === undefined) {
          throw new SimulationStoreNotFoundError();
        }
        if (currentTick !== commit.expectedCurrentTick || commit.tick.tickIndex <= currentTick) {
          throw new SimulationStoreConflictError();
        }
        await insertPostgresSimulationTick(client, tenant.organizationId, tenant.spaceId, commit);
        await insertPostgresSimulationIntents(client, tenant.organizationId, tenant.spaceId, commit.intents);
        await insertPostgresSimulationEvents(client, tenant.organizationId, tenant.spaceId, commit.events);
        await insertPostgresSimulationMetrics(client, tenant.organizationId, tenant.spaceId, commit.metrics);
        await upsertPostgresSimulationStates(client, tenant.organizationId, tenant.spaceId, commit.states);
        await upsertPostgresSimulationRunExecution(client, commit.run, this.namespace);
        await client.query(
          `update platform_simulation_run_cursors
           set current_tick = $5,
               clock_mode = $6,
               updated_at = $7::timestamptz
           where organization_id = $1 and space_id = $2 and run_id = $3 and namespace = $4`,
          [
            tenant.organizationId,
            tenant.spaceId,
            commit.run.runId,
            this.namespace,
            commit.run.currentTick,
            commit.run.clockMode,
            commit.run.updatedAt
          ]
        );
        await client.query("commit");
      } catch (error) {
        await client.query("rollback").catch(() => undefined);
        throw error;
      }
    });
  }

  async listEvents(
    runId: SimulationRunId,
    query: SimulationEventsQuery,
    limit: number,
    scope: SimulationProjectScope = {}
  ): Promise<SimulationEvent[]> {
    if (!(await this.runVisible(runId, scope))) return [];
    const tenant = platformTenantScope(scope);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, runId];
    const where = ["organization_id = $1", "space_id = $2", "run_id = $3"];
    appendTickFilters(where, params, query);
    if (query.eventType) {
      params.push(query.eventType);
      where.push(`event_type = $${params.length}`);
    }
    params.push(limit);
    const result = await this.query<PayloadRow<SimulationEvent>>(
      scope,
      `select payload
       from (
         select payload, tick_index, event_index
         from platform_simulation_events
         where ${where.join(" and ")}
         order by tick_index desc, event_index desc
         limit $${params.length}
       ) page
       order by tick_index asc, event_index asc`,
      params
    );
    return result.rows.map((row) => clone(row.payload));
  }

  async listMetrics(
    runId: SimulationRunId,
    query: SimulationMetricsQuery,
    limit: number,
    scope: SimulationProjectScope = {}
  ): Promise<SimulationMetric[]> {
    if (!(await this.runVisible(runId, scope))) return [];
    const tenant = platformTenantScope(scope);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, runId];
    const where = ["organization_id = $1", "space_id = $2", "run_id = $3"];
    appendTickFilters(where, params, query);
    if (query.metricKey) {
      params.push(query.metricKey);
      where.push(`metric_key = $${params.length}`);
    }
    if (query.scopeType) {
      params.push(query.scopeType);
      where.push(`scope_type = $${params.length}`);
    }
    if (query.scopeId) {
      params.push(query.scopeId);
      where.push(`scope_id = $${params.length}`);
    }
    params.push(limit);
    const result = await this.query<PayloadRow<SimulationMetric>>(
      scope,
      `select payload
       from (
         select payload, tick_index, metric_id
         from platform_simulation_metrics
         where ${where.join(" and ")}
         order by tick_index desc, metric_id desc
         limit $${params.length}
       ) page
       order by tick_index asc, metric_id asc`,
      params
    );
    return result.rows.map((row) => clone(row.payload));
  }

  async listState(
    runId: SimulationRunId,
    query: SimulationStateQuery,
    limit: number,
    scope: SimulationProjectScope = {}
  ): Promise<SimulationObjectState[]> {
    if (!(await this.runVisible(runId, scope))) return [];
    const tenant = platformTenantScope(scope);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, runId];
    const where = ["organization_id = $1", "space_id = $2", "run_id = $3"];
    if (query.objectTypeId) {
      params.push(query.objectTypeId);
      where.push(`object_type_id = $${params.length}`);
    }
    if (query.objectId) {
      params.push(query.objectId);
      where.push(`object_id = $${params.length}`);
    }
    params.push(limit);
    const result = await this.query<PayloadRow<SimulationObjectState>>(
      scope,
      `select payload
       from platform_simulation_object_states
       where ${where.join(" and ")}
       order by updated_at desc, object_type_id asc, object_id asc
       limit $${params.length}`,
      params
    );
    return result.rows.map((row) => clone(row.payload));
  }

  private async query<T extends pg.QueryResultRow>(
    scope: SimulationProjectScope,
    sql: string,
    params: unknown[] = []
  ): Promise<pg.QueryResult<T>> {
    await this.ready();
    return queryPostgresTenant<T>(this.pool, scope, sql, params);
  }

  private async withClient<T>(
    scope: SimulationProjectScope,
    task: (client: pg.PoolClient, tenant: { organizationId: string; spaceId: string }) => Promise<T>
  ): Promise<T> {
    await this.ready();
    return withPostgresTenantClient(this.pool, scope, task);
  }

  private async runVisible(runId: SimulationRunId, scope: SimulationProjectScope): Promise<boolean> {
    const tenant = platformTenantScope(scope);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, this.namespace, simulationRunExecutionId(runId)];
    const where = [
      "organization_id = $1",
      "space_id = $2",
      "namespace = $3",
      "execution_id = $4",
      `kind_id = '${SIMULATION_RUN_EXECUTION_KIND}'`
    ];
    appendRunExecutionScopeFilters(where, params, scope, "");
    const result = await this.query(
      scope,
      `select 1
       from platform_executions
       where ${where.join(" and ")}
       limit 1`,
      params
    );
    return (result.rowCount ?? 0) > 0;
  }
}

function appendRunExecutionScopeFilters(
  where: string[],
  params: unknown[],
  scope: SimulationProjectScope,
  alias = "execution"
): void {
  const column = (name: string): string => alias ? `${alias}.${name}` : name;
  if (scope.projectId) {
    params.push(scope.projectId);
    where.push(`${column("project_id")} = $${params.length}`);
  }
  if (scope.resourceId) {
    params.push(scope.resourceId);
    where.push(`${column("resource_id")} = $${params.length}`);
  }
  if (scope.resourceType) {
    params.push(JSON.stringify({ resourceType: scope.resourceType }));
    where.push(`${column("metadata")} @> $${params.length}::jsonb`);
  }
}
