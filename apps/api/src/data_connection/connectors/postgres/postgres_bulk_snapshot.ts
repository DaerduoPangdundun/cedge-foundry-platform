import type { Readable } from "node:stream";
import { to as copyTo } from "pg-copy-streams";
import type { DataConnectionSchemaField, DataConnectionSyncArtifact } from "#shared/data-connection";
import type { DataConnectionConnectorArtifactStore } from "../connector_artifact_store.js";
import {
  estimateRows,
  loadColumns,
  qualifiedPostgresTable,
  quotePostgresIdentifier,
  withPostgresClient,
  type ColumnRow,
  type PostgresTableRef
} from "./postgres_connector_client.js";
import type { PostgresSourceConfig } from "./postgres_connector_config.js";

const DEFAULT_POSTGRES_SNAPSHOT_TIMEOUT_MS = 30 * 60 * 1000;
const MAX_POSTGRES_SNAPSHOT_TIMEOUT_MS = 24 * 60 * 60 * 1000;
export const POSTGRES_COPY_ROW_MAX_BYTES = 8 * 1024 * 1024;
const POSTGRES_SNAPSHOT_LOCK_TIMEOUT_MS = 5_000;

export interface PostgresReferenceSnapshotResult {
  artifact: DataConnectionSyncArtifact;
  estimatedRows: number;
  primaryKeyColumns: string[];
}

export async function writePostgresTableReferenceSnapshot(options: {
  config: PostgresSourceConfig;
  table: PostgresTableRef;
  sourceId: string;
  generatedAt: string;
  artifactStore: DataConnectionConnectorArtifactStore;
  signal?: AbortSignal;
}): Promise<PostgresReferenceSnapshotResult> {
  const timeoutMs = boundedSnapshotTimeout(options.config.snapshotTimeoutMs);
  return withPostgresClient(options.config, async (client) => {
    await client.query("begin transaction isolation level repeatable read read only");
    let copyStream: Readable | undefined;
    try {
      await client.query("select set_config('statement_timeout', $1, true)", [`${timeoutMs}ms`]);
      await client.query("select set_config('lock_timeout', $1, true)", [`${POSTGRES_SNAPSHOT_LOCK_TIMEOUT_MS}ms`]);
      const columns = await loadColumns(client, options.table);
      if (!columns.length) throw new Error(`PostgreSQL table ${tableName(options.table)} has no readable columns.`);
      const primaryKeyColumns = await loadPostgresPrimaryKeyColumns(client, options.table);
      if (!primaryKeyColumns.length) {
        throw new Error(
          `PostgreSQL reference snapshot requires a primary key on ${tableName(options.table)} for stable row identity.`
        );
      }
      const estimatedRows = await estimateRows(client, options.table);
      copyStream = client.query(copyTo(postgresReferenceSnapshotCopySql(options.table, columns, primaryKeyColumns)));
      const artifactId = `${options.sourceId}:${tableName(options.table)}:${options.generatedAt}`;
      const reference = await options.artifactStore.writeRows({
        artifactId,
        rows: postgresCopyJsonRows(copyStream, columns, primaryKeyColumns, options.table, options.signal),
        signal: options.signal,
        maxRowBytes: POSTGRES_COPY_ROW_MAX_BYTES
      });
      await client.query("commit");
      return {
        artifact: {
          artifactId,
          kind: "snapshot_table",
          name: tableName(options.table),
          entityRef: `postgres-table:${options.sourceId}:${options.table.schema}.${options.table.table}`,
          fields: postgresSchemaFields(options.table, columns),
          rowDataReference: reference,
          rowCount: reference.rowCount,
          truncated: false,
          generatedAt: options.generatedAt,
          metadata: {
            completeArtifactWritten: "true",
            storage: "platform_blob_ndjson_rows",
            digestAlgorithm: "sha256",
            estimatedRows: String(estimatedRows),
            primaryKeyColumns: primaryKeyColumns.join(",")
          }
        },
        estimatedRows,
        primaryKeyColumns
      };
    } catch (error) {
      copyStream?.destroy(error instanceof Error ? error : new Error(String(error)));
      await client.query("rollback").catch(() => undefined);
      throw error;
    }
  }, { queryTimeoutMs: timeoutMs });
}

export function postgresReferenceSnapshotCopySql(
  table: PostgresTableRef,
  columns: ColumnRow[],
  primaryKeyColumns: string[]
): string {
  if (!columns.length || !primaryKeyColumns.length) throw new Error("PostgreSQL snapshot COPY requires columns and a primary key.");
  const selectedColumns = columns.map((column) => quotePostgresIdentifier(column.column_name)).join(", ");
  const orderBy = primaryKeyColumns.map(quotePostgresIdentifier).join(", ");
  return `copy (
    select replace(encode(convert_to(row_to_json(source_row)::text, 'UTF8'), 'base64'), E'\\n', '')
    from (
      select ${selectedColumns}
      from ${qualifiedPostgresTable(table)}
      order by ${orderBy}
    ) source_row
  ) to stdout with (format text)`;
}

export async function* postgresCopyJsonRows(
  stream: AsyncIterable<Uint8Array>,
  columns: ColumnRow[],
  primaryKeyColumns: string[],
  table: PostgresTableRef,
  signal?: AbortSignal
) {
  let pending = "";
  let rowIndex = 0;
  for await (const chunk of stream) {
    throwIfAborted(signal);
    const bytes = Buffer.isBuffer(chunk)
      ? chunk
      : Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
    let offset = 0;
    let newline = bytes.indexOf(0x0a, offset);
    while (newline >= 0) {
      const segmentBytes = newline - offset;
      assertPostgresCopyPendingBytes(pending.length, segmentBytes, rowIndex);
      const encoded = `${pending}${bytes.toString("ascii", offset, newline)}`.trim();
      pending = "";
      if (encoded) {
        assertPostgresCopyRowBytes(encoded, rowIndex);
        yield postgresReferenceArtifactRow(encoded, columns, primaryKeyColumns, table, rowIndex);
        rowIndex += 1;
      }
      offset = newline + 1;
      newline = bytes.indexOf(0x0a, offset);
    }
    if (offset < bytes.length) {
      const segmentBytes = bytes.length - offset;
      assertPostgresCopyPendingBytes(pending.length, segmentBytes, rowIndex);
      pending += bytes.toString("ascii", offset);
    }
  }
  if (pending.trim()) {
    const encoded = pending.trim();
    assertPostgresCopyRowBytes(encoded, rowIndex);
    yield postgresReferenceArtifactRow(encoded, columns, primaryKeyColumns, table, rowIndex);
  }
}

function assertPostgresCopyPendingBytes(currentBytes: number, nextBytes: number, rowIndex: number): void {
  if (currentBytes + nextBytes > POSTGRES_COPY_ROW_MAX_BYTES) {
    throw new Error(`PostgreSQL snapshot row ${rowIndex} exceeds the ${POSTGRES_COPY_ROW_MAX_BYTES}-byte row budget.`);
  }
}

function assertPostgresCopyRowBytes(encoded: string, rowIndex: number): void {
  if (Buffer.byteLength(encoded, "ascii") > POSTGRES_COPY_ROW_MAX_BYTES) {
    throw new Error(`PostgreSQL snapshot row ${rowIndex} exceeds the ${POSTGRES_COPY_ROW_MAX_BYTES}-byte row budget.`);
  }
}

async function loadPostgresPrimaryKeyColumns(
  client: { query<T>(sql: string, params?: unknown[]): Promise<{ rows: T[] }> },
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

function postgresReferenceArtifactRow(
  encoded: string,
  columns: ColumnRow[],
  primaryKeyColumns: string[],
  table: PostgresTableRef,
  rowIndex: number
) {
  let record: Record<string, unknown>;
  try {
    const decoded = Buffer.from(encoded, "base64").toString("utf8");
    record = JSON.parse(decoded) as Record<string, unknown>;
  } catch (error) {
    throw new Error(
      `PostgreSQL snapshot row ${rowIndex} from ${tableName(table)} is invalid: ${error instanceof Error ? error.message : String(error)}`
    );
  }
  const rowKey = `${tableName(table)}:${primaryKeyColumns
    .map((column) => `${column}=${cellValue(record[column])}`)
    .join("|")}`;
  return {
    row: columns.map((column) => cellValue(record[column.column_name])),
    rowKey
  };
}

function postgresSchemaFields(table: PostgresTableRef, columns: ColumnRow[]): DataConnectionSchemaField[] {
  return columns.map((column, index) => ({
    name: column.column_name,
    type: column.data_type.toUpperCase(),
    origin: tableName(table),
    linked: Math.max(1, (index % 4) + 1),
    nullable: column.is_nullable === "YES",
    sourceField: column.column_name
  }));
}

function cellValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value) ?? String(value);
}

function tableName(table: PostgresTableRef): string {
  return `${table.schema}.${table.table}`;
}

function boundedSnapshotTimeout(value: number | undefined): number {
  const timeout = value ?? DEFAULT_POSTGRES_SNAPSHOT_TIMEOUT_MS;
  if (!Number.isFinite(timeout) || timeout <= 0) throw new Error("PostgreSQL snapshot timeout must be positive.");
  return Math.max(1_000, Math.min(Math.floor(timeout), MAX_POSTGRES_SNAPSHOT_TIMEOUT_MS));
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (!signal?.aborted) return;
  if (signal.reason instanceof Error) throw signal.reason;
  throw new Error("PostgreSQL reference snapshot was canceled.");
}
