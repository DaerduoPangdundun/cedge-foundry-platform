import { Pool, type PoolClient } from "pg";
import type { DataConnectionStatus } from "#shared/data-connection";
import { assertDataConnectionNetworkEgress } from "#shared/data-connection";
import {
  CONFIGURED_AT_RUNTIME_LABEL,
  publicRuntimeEndpoint
} from "../../catalog/public_connection_metadata.js";
import type { PostgresSourceConfig } from "./postgres_connector_config.js";
import { createDataConnectionAgentProxySocket } from "../../egress/source_network_route.js";

const POSTGRES_SOURCE_LOCK_TIMEOUT_MS = 5_000;

export interface PostgresHealthProbe {
  status: DataConnectionStatus;
  configured: boolean;
  summary: string;
  diagnostics: string[];
  rowCount?: number;
  tableCount?: number;
}

export interface PostgresTableRef {
  schema: string;
  table: string;
}

export interface ColumnRow {
  column_name: string;
  data_type: string;
  is_nullable: "YES" | "NO";
  ordinal_position: number;
}

export function quotePostgresIdentifier(value: string): string {
  return `"${value.replace(/"/g, "\"\"")}"`;
}

export function qualifiedPostgresTable(table: PostgresTableRef): string {
  return `${quotePostgresIdentifier(table.schema)}.${quotePostgresIdentifier(table.table)}`;
}

export async function withPostgresClient<T>(
  config: PostgresSourceConfig,
  fn: (client: PoolClient) => Promise<T>,
  runtime: { queryTimeoutMs?: number } = {}
): Promise<T> {
  if (!config.url) {
    throw new Error("PLATFORM_POSTGRES_SOURCE_URL is not configured.");
  }
  if (!config.networkRoute) throw new Error("PostgreSQL source requires an attached active network egress policy.");
  assertDataConnectionNetworkEgress({
    policy: config.networkRoute.policy,
    binding: config.networkRoute.binding,
    destination: config.networkRoute.destination
  });
  const pool = new Pool({
    connectionString: config.url,
    connectionTimeoutMillis: config.timeoutMs,
    statement_timeout: runtime.queryTimeoutMs ?? config.timeoutMs,
    query_timeout: runtime.queryTimeoutMs ?? config.timeoutMs,
    idleTimeoutMillis: 1000,
    max: 1,
    ...(config.networkRoute.policy.mode === "agent_proxy" ? {
      stream: () => createDataConnectionAgentProxySocket({
        connectorId: "platform.postgresql",
        route: config.networkRoute!
      })
    } : {})
  });
  try {
    const client = await pool.connect();
    try {
      await client.query(
        "select set_config('default_transaction_read_only', 'on', false), set_config('lock_timeout', $1, false)",
        [`${Math.min(POSTGRES_SOURCE_LOCK_TIMEOUT_MS, runtime.queryTimeoutMs ?? config.timeoutMs)}ms`]
      );
      return await fn(client);
    } finally {
      client.release();
    }
  } finally {
    await pool.end().catch(() => undefined);
  }
}

async function configuredTableExists(client: PoolClient, config: PostgresSourceConfig): Promise<boolean> {
  const table = requiredPostgresTable(config);
  const result = await client.query<{ exists: boolean }>(
    `select exists (
      select 1
      from information_schema.tables
      where table_schema = $1
        and table_name = $2
        and table_type = 'BASE TABLE'
    ) as exists`,
    [table.schema, table.table]
  );
  return Boolean(result.rows[0]?.exists);
}

async function tableCount(client: PoolClient, schema: string): Promise<number> {
  const result = await client.query<{ table_count: string }>(
    `select count(*)::text as table_count
     from information_schema.tables
     where table_schema = $1
       and table_type = 'BASE TABLE'`,
    [schema]
  );
  return Number(result.rows[0]?.table_count ?? 0);
}

export async function listPostgresTables(client: PoolClient, schema: string): Promise<PostgresTableRef[]> {
  const result = await client.query<{ table_schema: string; table_name: string }>(
    `select table_schema, table_name
     from information_schema.tables
     where table_schema = $1
       and table_type = 'BASE TABLE'
     order by table_name`,
    [schema]
  );
  return result.rows.map((row) => ({ schema: row.table_schema, table: row.table_name }));
}

/**
 * Returns the planner estimate without forcing an unindexed full-table count.
 * Connector health and previews must stay bounded even when the source owns
 * billions of rows.
 */
export async function estimateRows(client: PoolClient, table: PostgresTableRef): Promise<number> {
  const result = await client.query<{ row_estimate: string }>(
    `select case when cls.relkind = 'p'
              then coalesce(children.row_estimate, 0)
              else greatest(coalesce(stats.n_live_tup, 0)::numeric, greatest(coalesce(cls.reltuples, 0), 0))::bigint
            end::text as row_estimate
     from pg_class cls
     join pg_namespace namespace on namespace.oid = cls.relnamespace
     left join pg_stat_user_tables stats on stats.relid = cls.oid
     left join lateral (
       select coalesce(sum(
                greatest(coalesce(child_stats.n_live_tup, 0)::numeric, greatest(coalesce(child.reltuples, 0), 0))
              ), 0)::bigint as row_estimate
       from pg_inherits
       join pg_class child on child.oid = pg_inherits.inhrelid
       left join pg_stat_user_tables child_stats on child_stats.relid = child.oid
       where pg_inherits.inhparent = cls.oid
     ) children on true
     where namespace.nspname = $1
       and cls.relname = $2
       and cls.relkind in ('r', 'p')`,
    [table.schema, table.table]
  );
  return Number(result.rows[0]?.row_estimate ?? 0);
}

export async function loadColumns(client: PoolClient, table: PostgresTableRef): Promise<ColumnRow[]> {
  const result = await client.query<ColumnRow>(
    `select column_name, data_type, is_nullable, ordinal_position
     from information_schema.columns
     where table_schema = $1
       and table_name = $2
     order by ordinal_position`,
    [table.schema, table.table]
  );
  return result.rows;
}

export async function loadPreviewRows(
  client: PoolClient,
  table: PostgresTableRef,
  columns: ColumnRow[],
  limit: number
): Promise<Array<Record<string, unknown>>> {
  const columnSql = columns.map((column) => quotePostgresIdentifier(column.column_name)).join(", ");
  const result = await client.query<Record<string, unknown>>(
    `select ${columnSql} from ${qualifiedPostgresTable(table)} limit $1`,
    [limit]
  );
  return result.rows;
}

export async function postgresHealth(config: PostgresSourceConfig): Promise<PostgresHealthProbe> {
  const publicEndpoint = publicRuntimeEndpoint(config.publicEndpoint);
  if (!config.url) {
    return {
      status: "blocked",
      configured: false,
      summary: "PostgreSQL source URL is not configured.",
      diagnostics: ["Set PLATFORM_POSTGRES_SOURCE_URL to enable the PostgreSQL connector."]
    };
  }
  if (!config.schema) {
    return {
      status: "blocked",
      configured: false,
      summary: "PostgreSQL source schema is not configured.",
      diagnostics: ["Configure an explicit PostgreSQL schema before discovery."]
    };
  }
  if (!config.networkRoute) {
    return {
      status: "blocked",
      configured: false,
      summary: "No active network route is configured for this PostgreSQL source.",
      diagnostics: ["Configure a network egress policy for the source host and port, then test the connection again."]
    };
  }
  try {
    return await withPostgresClient(config, async (client) => {
      await client.query("select 1");
      if (!config.table) {
        const tables = await tableCount(client, config.schema!);
        return {
          status: "ready",
          configured: true,
          tableCount: tables,
          summary: publicEndpoint === CONFIGURED_AT_RUNTIME_LABEL
            ? `Connector runtime is reachable; ${tables} table(s) are discoverable.`
            : `Connected to ${publicEndpoint}; ${tables} table(s) in schema ${config.schema}.`,
          diagnostics: [`Schema scope: ${config.schema}`]
        };
      }
      const exists = await configuredTableExists(client, config);
      const table = requiredPostgresTable(config);
      const tables = await tableCount(client, table.schema);
      if (!exists) {
        return {
          status: "partial",
          configured: true,
          tableCount: tables,
          summary: publicEndpoint === CONFIGURED_AT_RUNTIME_LABEL
            ? "Connector runtime is reachable; configured table was not found."
            : `Connected to ${publicEndpoint}; scoped table ${table.schema}.${table.table} was not found.`,
          diagnostics: [
            `Schema ${table.schema} contains ${tables} base table(s).`,
            "Create the scoped table or set PLATFORM_POSTGRES_SOURCE_SCHEMA and PLATFORM_POSTGRES_SOURCE_TABLE."
          ]
        };
      }
      const rows = await estimateRows(client, table);
      return {
        status: "ready",
        configured: true,
        rowCount: rows,
        tableCount: tables,
        summary: publicEndpoint === CONFIGURED_AT_RUNTIME_LABEL
          ? "Connector runtime is reachable; scoped table preview is available."
          : `Connected to ${publicEndpoint}; approximately ${rows} rows in ${table.schema}.${table.table}.`,
        diagnostics: [
          `Schema scope: ${table.schema}`,
          `Table scope: ${table.table}`,
          "Row count is a bounded PostgreSQL planner estimate; no full-table COUNT(*) was executed."
        ]
      };
    });
  } catch (error) {
    return {
      status: "blocked",
      configured: false,
      summary: publicEndpoint === CONFIGURED_AT_RUNTIME_LABEL
        ? "Connector endpoint is configured but not reachable through the selected path."
        : `PostgreSQL endpoint is configured but not reachable: ${publicEndpoint}.`,
      diagnostics: [error instanceof Error ? error.message : String(error)]
    };
  }
}

export function requiredPostgresTable(config: PostgresSourceConfig): PostgresTableRef {
  if (!config.schema || !config.table) {
    throw new Error("PLATFORM_POSTGRES_SOURCE_SCHEMA and PLATFORM_POSTGRES_SOURCE_TABLE are required.");
  }
  return { schema: config.schema, table: config.table };
}
