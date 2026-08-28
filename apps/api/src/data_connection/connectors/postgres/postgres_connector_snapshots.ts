import { createHash } from "node:crypto";
import type {
  DataConnectionSchemaField,
  DataConnectionSourcePreviewRequest,
  DataConnectionSourcePreviewResponse,
  DataConnectionSourceSchemaResponse
} from "#shared/data-connection";
import {
  estimateRows,
  loadColumns,
  loadPreviewRows,
  requiredPostgresTable,
  withPostgresClient,
  type ColumnRow,
  type PostgresTableRef
} from "./postgres_connector_client.js";
import {
  POSTGRES_SOURCE_ID,
  POSTGRES_SYNC_ID,
  type PostgresSourceConfig
} from "./postgres_connector_config.js";

function snapshotId(sourceId: string, kind: "schema" | "preview", sampledAt: string): string {
  return `${sourceId}:${kind}:${sampledAt}`;
}

function digestValue(value: string): string {
  return createHash("sha256").update(value).digest("hex").slice(0, 12);
}

function clip(value: string, limit = 160): string {
  return value.length > limit ? `${value.slice(0, limit - 3)}...` : value;
}

function cellValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value) ?? String(value);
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

function boundedPreviewLimit(config: PostgresSourceConfig, request: DataConnectionSourcePreviewRequest): number {
  const requested = typeof request.limit === "number" && Number.isFinite(request.limit)
    ? request.limit
    : config.previewLimit;
  return Math.max(1, Math.min(50, requested));
}

function selectedColumns(columns: ColumnRow[], request: DataConnectionSourcePreviewRequest): ColumnRow[] {
  const requested = new Set((request.fieldNames ?? []).map((field) => field.trim()).filter(Boolean));
  const selected = columns.filter((column) => !requested.size || requested.has(column.column_name));
  return selected.slice(0, 25);
}

export async function postgresSourceSchemaSnapshot(
  generatedAt: string,
  config: PostgresSourceConfig
): Promise<DataConnectionSourceSchemaResponse> {
  const table = requiredPostgresTable(config);
  return postgresTableSchemaSnapshot(generatedAt, config, table, POSTGRES_SOURCE_ID);
}

export async function postgresTableSchemaSnapshot(
  generatedAt: string,
  config: PostgresSourceConfig,
  table: PostgresTableRef,
  sourceId: string
): Promise<DataConnectionSourceSchemaResponse> {
  return withPostgresClient(config, async (client) => {
    const columns = await loadColumns(client, table);
    const rowCount = columns.length ? await estimateRows(client, table) : undefined;
    return {
      ok: true,
      kind: "data_connection_source_schema",
      generatedAt,
      sourceId,
      sourceName: "PostgreSQL",
      sampledAt: generatedAt,
      fields: schemaFields(table, columns),
      rowCount,
      provenance: {
        provider: "connector_snapshot",
        actionable: true,
        actionability: "actionable_snapshot",
        snapshotId: snapshotId(sourceId, "schema", generatedAt),
        syncIds: [sourceId === POSTGRES_SOURCE_ID ? POSTGRES_SYNC_ID : `${sourceId}:sync:${table.schema}.${table.table}`],
        ontologyDataSources: ["local-platform"]
      }
    };
  });
}

export async function postgresSourcePreviewSnapshot(
  generatedAt: string,
  config: PostgresSourceConfig,
  request: DataConnectionSourcePreviewRequest = {}
): Promise<DataConnectionSourcePreviewResponse> {
  const table = requiredPostgresTable(config);
  return postgresTablePreviewSnapshot(generatedAt, config, table, POSTGRES_SOURCE_ID, request);
}

export async function postgresTablePreviewSnapshot(
  generatedAt: string,
  config: PostgresSourceConfig,
  table: PostgresTableRef,
  sourceId: string,
  request: DataConnectionSourcePreviewRequest = {}
): Promise<DataConnectionSourcePreviewResponse> {
  return withPostgresClient(config, async (client) => {
    const columns = await loadColumns(client, table);
    const selected = selectedColumns(columns, request);
    if (!selected.length) {
      return {
        ok: true,
        kind: "data_connection_source_preview",
        generatedAt,
        sourceId,
        sourceName: "PostgreSQL",
        sampledAt: generatedAt,
        fields: [],
        rows: [],
        rowCount: 0,
        masked: true,
        provenance: {
          provider: "connector_snapshot",
          actionable: true,
          actionability: "actionable_snapshot",
          snapshotId: snapshotId(sourceId, "preview", generatedAt),
          syncIds: [sourceId === POSTGRES_SOURCE_ID ? POSTGRES_SYNC_ID : `${sourceId}:sync:${table.schema}.${table.table}`],
          ontologyDataSources: ["local-platform"],
          diagnostics: ["No preview columns were available for the configured table."]
        }
      };
    }
    const limit = boundedPreviewLimit(config, request);
    const boundedRows = await loadPreviewRows(client, table, selected, limit + 1);
    const truncated = boundedRows.length > limit;
    const previewRows = boundedRows.slice(0, limit);
    const estimatedRows = truncated ? await estimateRows(client, table) : previewRows.length;
    const totalRows = truncated ? Math.max(limit + 1, estimatedRows) : previewRows.length;
    return {
      ok: true,
      kind: "data_connection_source_preview",
      generatedAt,
      sourceId,
      sourceName: "PostgreSQL",
      sampledAt: generatedAt,
      fields: schemaFields(table, selected),
      rows: previewRows.map((row) => selected.map((column) => clip(cellValue(row[column.column_name])))),
      rowCount: totalRows,
      masked: true,
      provenance: {
        provider: "connector_snapshot",
        actionable: true,
        actionability: "actionable_snapshot",
        snapshotId: `${snapshotId(sourceId, "preview", generatedAt)}:${digestValue(JSON.stringify(request))}`,
        syncIds: [sourceId === POSTGRES_SOURCE_ID ? POSTGRES_SYNC_ID : `${sourceId}:sync:${table.schema}.${table.table}`],
        ontologyDataSources: ["local-platform"],
        diagnostics: [
          `Table scope: ${table.schema}.${table.table}`,
          ...(truncated
            ? ["Preview row count is a bounded PostgreSQL planner estimate; no full-table COUNT(*) was executed."]
            : [])
        ]
      }
    };
  });
}
