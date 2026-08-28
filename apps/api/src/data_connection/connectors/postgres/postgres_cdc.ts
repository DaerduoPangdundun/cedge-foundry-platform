import type { PoolClient } from "pg";
import type { DataConnectionSchemaField, DataConnectionSyncArtifact } from "#shared/data-connection";
import {
  loadColumns,
  withPostgresClient,
  type ColumnRow,
  type PostgresTableRef
} from "./postgres_connector_client.js";
import type { PostgresSourceConfig } from "./postgres_connector_config.js";

export interface PostgresCdcCapability {
  available: boolean;
  blockers: string[];
  confirmedFlushLsn?: string;
  plugin?: string;
  slot: string;
  walLevel: string;
}

interface LogicalChangeRow {
  data: string;
  lsn: string;
}

interface ParsedLogicalChange {
  changeOperation: "insert" | "update" | "delete";
  lsn: string;
  table: PostgresTableRef;
  values: Record<string, string>;
}

export async function postgresCdcCapability(config: PostgresSourceConfig): Promise<PostgresCdcCapability> {
  const slot = config.cdcSlot?.trim() ?? "";
  const schema = config.schema?.trim() ?? "";
  const table = config.table?.trim() ?? "";
  const configurationBlockers = [
    ...(!slot ? ["Configure a pre-provisioned logical decoding slot before enabling PostgreSQL CDC."] : []),
    ...(!schema || !table ? ["Configure one explicit schema and table for this dedicated PostgreSQL CDC slot."] : [])
  ];
  if (configurationBlockers.length) {
    return {
      available: false,
      blockers: configurationBlockers,
      slot,
      walLevel: "unknown"
    };
  }
  return withPostgresClient(config, (client) => inspectPostgresCdcCapability(client, slot, { schema, table }));
}

export async function inspectPostgresCdcCapability(
  client: Pick<PoolClient, "query">,
  slot: string,
  table?: PostgresTableRef
): Promise<PostgresCdcCapability> {
  const wal = await client.query<{ wal_level: string }>("select current_setting('wal_level') as wal_level");
  const walLevel = wal.rows[0]?.wal_level ?? "unknown";
  const result = await client.query<{
    active: boolean;
    confirmed_flush_lsn: string | null;
    database_matches: boolean;
    plugin: string;
  }>(
    `select plugin,
            active,
            database = current_database() as database_matches,
            confirmed_flush_lsn::text as confirmed_flush_lsn
       from pg_replication_slots
      where slot_name = $1`,
    [slot]
  );
  const record = result.rows[0];
  const blockers: string[] = [];
  if (walLevel !== "logical") blockers.push(`PostgreSQL wal_level is ${walLevel}; logical is required.`);
  if (!record) blockers.push(`Logical decoding slot ${slot} does not exist.`);
  if (record && record.plugin !== "test_decoding") {
    blockers.push(`Logical decoding slot ${slot} uses ${record.plugin}; this runtime requires test_decoding.`);
  }
  if (record && !record.database_matches) blockers.push(`Logical decoding slot ${slot} belongs to another database.`);
  if (record?.active) blockers.push(`Logical decoding slot ${slot} is already active in another consumer.`);
  if (table) {
    const identity = await client.query<{ has_primary_key: boolean; replica_identity: string }>(
      `select exists (
                select 1 from pg_index index_definition
                 where index_definition.indrelid = table_definition.oid
                   and index_definition.indisprimary
              ) as has_primary_key,
              table_definition.relreplident as replica_identity
         from pg_class table_definition
         join pg_namespace namespace_definition on namespace_definition.oid = table_definition.relnamespace
        where namespace_definition.nspname = $1
          and table_definition.relname = $2`,
      [table.schema, table.table]
    );
    if (!identity.rows[0]) blockers.push(`CDC table ${table.schema}.${table.table} does not exist.`);
    if (identity.rows[0] && !identity.rows[0].has_primary_key) {
      blockers.push(`CDC table ${table.schema}.${table.table} requires a primary key for stable row identity.`);
    }
    if (identity.rows[0]?.replica_identity === "n") {
      blockers.push(`CDC table ${table.schema}.${table.table} has replica identity NOTHING; deletes cannot be identified.`);
    }
  }
  return {
    available: blockers.length === 0,
    blockers,
    ...(record?.confirmed_flush_lsn ? { confirmedFlushLsn: record.confirmed_flush_lsn } : {}),
    ...(record?.plugin ? { plugin: record.plugin } : {}),
    slot,
    walLevel
  };
}

export async function postgresCdcArtifacts(
  config: PostgresSourceConfig,
  tables: PostgresTableRef[],
  checkpointBefore: string | undefined,
  generatedAt: string
): Promise<{ artifacts: DataConnectionSyncArtifact[]; checkpointAfter: string }> {
  if (!config.cdcSlot) throw new Error("PostgreSQL CDC slot is not configured.");
  const configuredTable = config.schema && config.table ? tableKey({ schema: config.schema, table: config.table }) : "";
  if (tables.length !== 1 || tableKey(tables[0]!) !== configuredTable) {
    throw new Error(`PostgreSQL CDC slot ${config.cdcSlot} is dedicated to ${configuredTable || "one configured table"}; run exactly that table.`);
  }
  return withPostgresClient(config, (client) => postgresCdcBatch(client, {
    batchSize: Math.max(1, Math.min(config.cdcBatchSize ?? 500, 10_000)),
    checkpointBefore,
    generatedAt,
    slot: config.cdcSlot!,
    tables
  }));
}

export async function postgresCdcBatch(
  client: Pick<PoolClient, "query">,
  options: {
    batchSize: number;
    checkpointBefore?: string;
    generatedAt: string;
    slot: string;
    tables: PostgresTableRef[];
  }
): Promise<{ artifacts: DataConnectionSyncArtifact[]; checkpointAfter: string }> {
  const capability = await inspectPostgresCdcCapability(client, options.slot);
  if (!capability.available) throw new Error(capability.blockers.join(" "));
  if (options.checkpointBefore) {
    const shouldAdvance = await client.query<{ should_advance: boolean }>(
      `select $2::pg_lsn > confirmed_flush_lsn as should_advance
         from pg_replication_slots
        where slot_name = $1`,
      [options.slot, options.checkpointBefore]
    );
    if (shouldAdvance.rows[0]?.should_advance) {
      await client.query("select pg_replication_slot_advance($1, $2::pg_lsn)", [options.slot, options.checkpointBefore]);
    }
  }
  const changes = await client.query<LogicalChangeRow>(
    `select lsn::text as lsn, data
       from pg_logical_slot_peek_changes($1, null, $2, 'include-xids', '0', 'skip-empty-xacts', '1')`,
    [options.slot, options.batchSize]
  );
  const tableSet = new Set(options.tables.map(tableKey));
  const parsed = changes.rows
    .map(parseTestDecodingChange)
    .filter((change): change is ParsedLogicalChange => Boolean(change) && tableSet.has(tableKey(change!.table)));
  const artifacts: DataConnectionSyncArtifact[] = [];
  for (const table of options.tables) {
    const tableChanges = parsed.filter((change) => tableKey(change.table) === tableKey(table));
    if (!tableChanges.length) continue;
    const columns = await loadColumns(client as PoolClient, table);
    const primaryKeys = await loadPrimaryKeyColumns(client, table);
    const fields = schemaFields(table, columns);
    artifacts.push({
      artifactId: `postgres-cdc:${options.slot}:${table.schema}.${table.table}:${tableChanges.at(-1)!.lsn}`,
      kind: "change_events",
      name: `${table.schema}.${table.table}`,
      entityRef: `table:${table.schema}.${table.table}`,
      fields,
      rows: tableChanges.map((change) => fields.map((field) => change.values[field.sourceField ?? field.name] ?? "")),
      rowCount: tableChanges.length,
      truncated: changes.rows.length >= options.batchSize,
      generatedAt: options.generatedAt,
      changeOperations: tableChanges.map((change) => change.changeOperation),
      rowKeys: tableChanges.map((change) => sourceRowKey(table, primaryKeys, change.values)),
      metadata: {
        cdcSlot: options.slot,
        outputPlugin: "test_decoding",
        checkpointAfter: tableChanges.at(-1)!.lsn
      }
    });
  }
  return {
    artifacts,
    checkpointAfter: changes.rows.at(-1)?.lsn
      ?? options.checkpointBefore
      ?? capability.confirmedFlushLsn
      ?? "0/0"
  };
}

export function parseTestDecodingChange(row: LogicalChangeRow): ParsedLogicalChange | null {
  const match = /^table ([^.\s]+)\.([^:]+): (INSERT|UPDATE|DELETE): (.*)$/.exec(row.data.trim());
  if (!match) return null;
  const operation = match[3]!.toLowerCase() as ParsedLogicalChange["changeOperation"];
  const tuple = operation === "update" && match[4]!.includes(" new-tuple:")
    ? match[4]!.split(" new-tuple:").at(-1)!
    : match[4]!;
  const values: Record<string, string> = {};
  const fieldPattern = /([A-Za-z_][A-Za-z0-9_]*)\[[^\]]+\]:(NULL|'(?:''|[^'])*'|[^\s]+)/g;
  for (const field of tuple.matchAll(fieldPattern)) {
    const raw = field[2]!;
    values[field[1]!] = raw === "NULL"
      ? ""
      : raw.startsWith("'") ? raw.slice(1, -1).replaceAll("''", "'") : raw;
  }
  return {
    changeOperation: operation,
    lsn: row.lsn,
    table: { schema: match[1]!, table: match[2]! },
    values
  };
}

async function loadPrimaryKeyColumns(
  client: Pick<PoolClient, "query">,
  table: PostgresTableRef
): Promise<string[]> {
  const result = await client.query<{ column_name: string }>(
    `select attribute.attname as column_name
       from pg_index index_definition
       join pg_class table_definition on table_definition.oid = index_definition.indrelid
       join pg_namespace namespace_definition on namespace_definition.oid = table_definition.relnamespace
       join unnest(index_definition.indkey) with ordinality as key(attribute_number, position) on true
       join pg_attribute attribute on attribute.attrelid = table_definition.oid and attribute.attnum = key.attribute_number
      where index_definition.indisprimary
        and namespace_definition.nspname = $1
        and table_definition.relname = $2
      order by key.position`,
    [table.schema, table.table]
  );
  return result.rows.map((row) => row.column_name);
}

function sourceRowKey(table: PostgresTableRef, primaryKeys: string[], values: Record<string, string>): string {
  if (!primaryKeys.length) {
    throw new Error(`PostgreSQL CDC requires a primary key on ${table.schema}.${table.table}.`);
  }
  const key = primaryKeys.map((column) => `${column}=${values[column] ?? ""}`).join("|");
  return `${table.schema}.${table.table}:${key}`;
}

function schemaFields(table: PostgresTableRef, columns: ColumnRow[]): DataConnectionSchemaField[] {
  return columns.map((column, index) => ({
    name: column.column_name,
    type: column.data_type.toUpperCase(),
    origin: `${table.schema}.${table.table}`,
    linked: Math.max(1, (index % 4) + 1),
    nullable: column.is_nullable === "YES",
    sourceField: column.column_name
  }));
}

function tableKey(table: PostgresTableRef): string {
  return `${table.schema}.${table.table}`;
}
