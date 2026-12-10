import type pg from "pg";
import type { SimulationReadinessDescriptorPatch } from "#shared/simulation";
import type { PlatformPersistenceStatus } from "../../../core/persistence/platform_persistence_primitives.js";

export const POSTGRES_SIMULATION_SCHEMA_MODULE = "72_execution_kernel_logic_convergence.sql";
// The fresh-database baseline absorbs the convergence module into Control Planes.
const POSTGRES_CONSOLIDATED_CONTROL_PLANES = "^30_base_database_control_planes_[0-9a-f]{12}\\.sql$";

export const POSTGRES_SIMULATION_TABLES = [
  "platform_simulation_scenarios",
  "platform_simulation_run_cursors",
  "platform_simulation_ticks",
  "platform_simulation_action_intents",
  "platform_simulation_events",
  "platform_simulation_metrics",
  "platform_simulation_object_states",
  "platform_simulation_worker_jobs",
  "platform_simulation_worker_registrations",
  "platform_simulation_worker_fleet_observations",
  "platform_simulation_worker_fleet_alert_states",
  "platform_simulation_worker_fleet_alert_events",
  "platform_simulation_worker_output_replays",
  "platform_simulation_worker_results",
  "platform_simulation_retry_state",
  "platform_simulation_scheduler_state"
] as const;

export interface PostgresSimulationReadinessQueryExecutor {
  query<T extends pg.QueryResultRow = pg.QueryResultRow>(
    sql: string,
    values?: unknown[]
  ): Promise<pg.QueryResult<T>>;
}

export interface PostgresSimulationReadinessOptions {
  checkedAt?: string;
  pool: PostgresSimulationReadinessQueryExecutor;
  ready?: () => Promise<void>;
  status?: () => PlatformPersistenceStatus;
}

interface BaselineRow extends pg.QueryResultRow {
  filename: string;
  status: string;
  version: string;
}

interface TableReadinessRow extends pg.QueryResultRow {
  table_name: string;
  exists: boolean;
  row_security: boolean;
  force_row_security: boolean;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function cleanWarnings(warnings: Array<string | undefined>): string[] | undefined {
  const matched = warnings.filter((warning): warning is string => Boolean(warning));
  return matched.length ? matched : undefined;
}

function evidence(...items: string[]): string[] {
  return items;
}

function failedPostgresReadiness(
  checkedAt: string,
  error: unknown
): SimulationReadinessDescriptorPatch {
  const message = errorMessage(error);
  return {
    store: {
      status: "not_ready",
      mode: "postgres",
      details: "Configured PostgreSQL simulation store did not pass its readiness hook.",
      evidence: evidence(`checkedAt=${checkedAt}`),
      warnings: [`PostgreSQL readiness hook failed: ${message}`]
    },
    schema: {
      status: "unknown",
      mode: "postgres",
      details: "Schema readiness was not checked because the configured store was not ready.",
      evidence: evidence(`checkedAt=${checkedAt}`)
    },
    migrations: {
      status: "unknown",
      mode: "platform_schema_baseline",
      details: "Migration readiness was not checked because the configured store was not ready.",
      evidence: evidence(`checkedAt=${checkedAt}`)
    }
  };
}

export async function buildPostgresSimulationReadinessEvidence(
  options: PostgresSimulationReadinessOptions
): Promise<SimulationReadinessDescriptorPatch> {
  const checkedAt = options.checkedAt ?? new Date().toISOString();
  try {
    await options.ready?.();
  } catch (error) {
    return failedPostgresReadiness(checkedAt, error);
  }

  const status = options.status?.();
  const baseline = await readSimulationBaselineRow(options.pool);
  const tables = await readSimulationTableReadiness(options.pool);
  const missingTables = tables
    .filter((row) => !row.exists)
    .map((row) => row.table_name);
  const tablesWithoutRowSecurity = tables
    .filter((row) => row.exists && !row.row_security)
    .map((row) => row.table_name);
  const tablesWithoutForcedRowSecurity = tables
    .filter((row) => row.exists && !row.force_row_security)
    .map((row) => row.table_name);
  const tableCount = `${tables.length - missingTables.length}/${POSTGRES_SIMULATION_TABLES.length}`;
  const baselineApplied = baseline?.status === "applied";
  const schemaReady =
    missingTables.length === 0 &&
    tablesWithoutRowSecurity.length === 0 &&
    tablesWithoutForcedRowSecurity.length === 0;
  const storeReady = !status || (status.backend === "postgres" && status.state === "ready");

  return {
    store: {
      status: storeReady ? "ready" : "not_ready",
      mode: "postgres",
      details: storeReady
        ? "Configured PostgreSQL simulation store readiness hook completed."
        : "Configured persistence status is not ready for PostgreSQL simulation.",
      evidence: evidence(
        `checkedAt=${checkedAt}`,
        status ? `persistence.backend=${status.backend}` : "persistence.status=not_supplied",
        status ? `persistence.state=${status.state}` : "persistence.state=not_supplied"
      ),
      warnings: cleanWarnings([
        status && status.backend !== "postgres" ? `Expected postgres backend, received ${status.backend}.` : undefined,
        status && status.state !== "ready" ? `Expected ready state, received ${status.state}.` : undefined
      ])
    },
    schema: {
      status: schemaReady ? "ready" : "not_ready",
      mode: "postgres",
      details: schemaReady
        ? "Simulation PostgreSQL tables exist with row-level security enabled and forced."
        : "Simulation PostgreSQL schema is missing tables or row-level security enforcement.",
      evidence: evidence(
        `checkedAt=${checkedAt}`,
        `simulationTables=${tableCount}`,
        "rls=enabled_and_forced"
      ),
      warnings: cleanWarnings([
        missingTables.length ? `Missing simulation tables: ${missingTables.join(", ")}.` : undefined,
        tablesWithoutRowSecurity.length ? `RLS is not enabled on: ${tablesWithoutRowSecurity.join(", ")}.` : undefined,
        tablesWithoutForcedRowSecurity.length ? `RLS is not forced on: ${tablesWithoutForcedRowSecurity.join(", ")}.` : undefined
      ])
    },
    migrations: {
      status: baselineApplied ? "ready" : "not_ready",
      mode: "platform_schema_baseline",
      details: baselineApplied
        ? "Simulation schema baseline module is applied in platform_schema_baseline."
        : "Simulation schema baseline module is missing or not applied.",
      evidence: evidence(
        `checkedAt=${checkedAt}`,
        `baseline.filename=${baseline?.filename ?? "missing"}`,
        baseline ? `baseline.status=${baseline.status}` : "baseline.status=missing"
      ),
      warnings: baselineApplied ? undefined : [baseline
        ? `${baseline.filename} is not applied.`
        : "The simulation convergence module or its consolidated baseline is missing."]
    }
  };
}

async function readSimulationBaselineRow(
  pool: PostgresSimulationReadinessQueryExecutor
): Promise<BaselineRow | undefined> {
  const result = await pool.query<BaselineRow>(
    `select version, filename, status
     from platform_schema_baseline
     where filename = version || '.sql' and (filename = $1 or filename ~ $2)
     order by (filename <> $1) desc, started_at desc, version desc
     limit 1`,
    [POSTGRES_SIMULATION_SCHEMA_MODULE, POSTGRES_CONSOLIDATED_CONTROL_PLANES]
  );
  return result.rows[0];
}

async function readSimulationTableReadiness(
  pool: PostgresSimulationReadinessQueryExecutor
): Promise<TableReadinessRow[]> {
  const result = await pool.query<TableReadinessRow>(
    `with expected(table_name) as (
       select unnest($1::text[])
     )
     select expected.table_name,
            c.oid is not null as exists,
            coalesce(c.relrowsecurity, false) as row_security,
            coalesce(c.relforcerowsecurity, false) as force_row_security
     from expected
     left join pg_class c on c.oid = to_regclass(expected.table_name)
     order by expected.table_name`,
    [[...POSTGRES_SIMULATION_TABLES]]
  );
  return result.rows;
}
