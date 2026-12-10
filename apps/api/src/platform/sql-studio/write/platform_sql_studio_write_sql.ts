import { randomUUID } from "node:crypto";
import type {
  SqlStudioColumn,
  SqlStudioExecution,
  SqlStudioHistoryItem,
  SqlStudioTable,
  SqlStudioTableFormat,
  SqlStudioValue
} from "#shared/sql-studio";
import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import {
  SqlStudioServiceError,
  type SqlStudioProjectContext,
  type SqlStudioServiceState
} from "../support/platform_sql_studio_internal.js";
import {
  SQL_WRITE_IDENTIFIER,
  sqlAssertRequiredColumnValues,
  sqlCompatibleWriteValue,
  sqlNormalizedWriteIdentifier,
  sqlReadOnlyWriteTargetError,
  sqlResolveManagedWriteTarget,
  sqlSplitTopLevel,
  sqlUnsupportedManagedWrite,
  sqlWriteSchemaMismatch,
  sqlWriteTargetMatches
} from "./platform_sql_studio_write_support.js";
import {
  sqlCreateTableStatement,
  sqlValidateCreateTablePartitions
} from "./platform_sql_studio_create_sql.js";

const MAX_MANAGED_TABLE_ROWS = 10_000;

interface SqlCreateManagedTableSpec {
  kind: "create";
  columns: SqlStudioColumn[];
  replace: boolean;
  targetId: string;
  targetName: string;
  targetPath?: string;
  tableFormat: SqlStudioTableFormat;
  partitionExpressions: string[];
  tableProperties: Record<string, string>;
}

interface SqlInsertManagedTableSpec {
  kind: "insert";
  sourceSql: string;
  targetColumns?: string[];
  targetReference: string;
}

export type SqlManagedWriteSpec = SqlCreateManagedTableSpec | SqlInsertManagedTableSpec;

export interface SqlManagedWriteQueryPreview {
  primaryTable: SqlStudioTable;
  result: SqlStudioTable;
  inputTableIds: string[];
}

export function sqlManagedWriteSpec(sql: string): SqlManagedWriteSpec | null {
  return sqlCreateManagedTableSpec(sql) ?? sqlInsertManagedTableSpec(sql);
}

export function executeSqlManagedWrite(
  project: SqlStudioProjectContext,
  state: SqlStudioServiceState,
  sql: string,
  spec: SqlManagedWriteSpec,
  worksheetId: string | undefined,
  mirrorTables: SqlStudioTable[],
  timing: { now?: () => number; startedAtMs: number },
  executeQuery: (sql: string, rowLimit: number | undefined) => SqlManagedWriteQueryPreview
): SqlStudioExecution {
  const startedAt = new Date(timing.startedAtMs).toISOString();
  const completedAtMs = Math.max(timing.startedAtMs, (timing.now ?? Date.now)());
  const completedAt = new Date(completedAtMs).toISOString();
  const durationMs = completedAtMs - timing.startedAtMs;
  let result: SqlStudioTable;
  let label: string;
  let sourceTableId: string;
  let rowLimit: number;

  if (spec.kind === "create") {
    assertCreateTargetAvailable(spec, state.savedResultTables, mirrorTables);
    result = managedTable(project, spec, completedAt);
    label = "Table created";
    sourceTableId = result.id;
    rowLimit = 0;
  } else {
    const target = sqlResolveManagedWriteTarget(spec.targetReference, state.savedResultTables, mirrorTables);
    const preview = executeQuery(spec.sourceSql, MAX_MANAGED_TABLE_ROWS);
    result = insertedTable(target, spec, preview, completedAt);
    label = "Rows inserted";
    sourceTableId = preview.primaryTable.id;
    rowLimit = preview.result.rows.length;
  }

  state.savedResultTables = [
    result,
    ...state.savedResultTables.filter((table) => table.id !== result.id)
  ];
  const historyItem: SqlStudioHistoryItem = {
    id: `history-${randomUUID()}`,
    label,
    status: "succeeded",
    durationMs,
    startedAt,
    completedAt,
    sql,
    ...(worksheetId ? { worksheetId } : {}),
    sourceTableId,
    resultTableId: result.id
  };
  state.historyItems = [historyItem, ...state.historyItems];
  return {
    id: historyItem.id,
    status: "succeeded",
    sql,
    durationMs,
    startedAt,
    completedAt,
    rowLimit,
    cached: false,
    savedTable: result,
    result
  };
}

function sqlCreateManagedTableSpec(sql: string): SqlCreateManagedTableSpec | null {
  const statement = sqlCreateTableStatement(sql);
  if (!statement?.schemaSql) return null;
  const definitions = sqlSplitTopLevel(statement.schemaSql, ",");
  if (!definitions.length || definitions.length > 256) throw sqlWriteSchemaMismatch("CREATE TABLE requires between 1 and 256 columns.");
  const columns = definitions.map(sqlManagedColumn);
  const normalizedIds = columns.map((column) => column.id.toLowerCase());
  if (new Set(normalizedIds).size !== normalizedIds.length) {
    throw sqlWriteSchemaMismatch("CREATE TABLE column names must be unique.");
  }
  sqlValidateCreateTablePartitions(statement.partitionExpressions, columns);
  return {
    kind: "create",
    replace: statement.replace,
    targetId: statement.targetId,
    targetName: statement.targetName,
    ...(statement.targetPath ? { targetPath: statement.targetPath } : {}),
    tableFormat: statement.tableFormat,
    partitionExpressions: statement.partitionExpressions,
    tableProperties: statement.tableProperties,
    columns
  };
}

function sqlInsertManagedTableSpec(sql: string): SqlInsertManagedTableSpec | null {
  if (!/^\s*insert\s+into\b/iu.test(sql)) return null;
  const match = new RegExp(
    String.raw`^\s*insert\s+into\s+(${SQL_WRITE_IDENTIFIER})(?:\s*\(([^)]*)\))?\s+([\s\S]+?)\s*;?\s*$`,
    "iu"
  ).exec(sql);
  if (!match?.[1] || !match[3]?.trim()) return null;
  const targetColumns = match[2]?.trim()
    ? sqlSplitTopLevel(match[2], ",").map((column) => sqlNormalizedWriteIdentifier(column))
    : undefined;
  if (targetColumns && (
    !targetColumns.length
    || new Set(targetColumns.map((column) => column.toLowerCase())).size !== targetColumns.length
  )) {
    throw sqlWriteSchemaMismatch("INSERT target columns must be non-empty and unique.");
  }
  const source = match[3].trim().replace(/;$/u, "").trim();
  if (/^values\b/iu.test(source)) {
    const aliasColumns = targetColumns?.length
      ? targetColumns
      : undefined;
    const rowWidth = valuesRowWidth(source);
    const generatedColumns = aliasColumns ?? Array.from({ length: rowWidth }, (_, index) => `col${index + 1}`);
    return {
      kind: "insert",
      targetReference: sqlNormalizedWriteIdentifier(match[1]),
      ...(targetColumns ? { targetColumns } : {}),
      sourceSql: `SELECT * FROM (${source}) AS __sql_studio_insert(${generatedColumns.join(", ")})`
    };
  }
  if (!/^(?:select|with)\b/iu.test(source)) {
    throw sqlUnsupportedManagedWrite("INSERT INTO supports VALUES or a SELECT query.");
  }
  return {
    kind: "insert",
    targetReference: sqlNormalizedWriteIdentifier(match[1]),
    ...(targetColumns ? { targetColumns } : {}),
    sourceSql: source
  };
}

export function sqlManagedColumn(definition: string): SqlStudioColumn {
  const match = new RegExp(
    String.raw`^\s*(${SQL_WRITE_IDENTIFIER})\s+([A-Za-z]+)(?:\s*\(\s*\d+\s*(?:,\s*\d+\s*)?\))?(?:\s+comment\s+'((?:''|[^'])*)')?\s*$`,
    "iu"
  ).exec(definition);
  if (!match?.[1] || !match[2]) {
    throw sqlWriteSchemaMismatch(`Unsupported CREATE TABLE column definition: ${definition.trim()}`);
  }
  const id = sqlNormalizedWriteIdentifier(match[1]);
  return {
    id,
    label: id,
    type: sqlManagedColumnType(match[2]),
    nullable: true,
    ...(match[3] !== undefined ? { comment: match[3].replace(/''/gu, "'") } : {})
  };
}

export function sqlManagedColumnType(type: string): SqlStudioColumn["type"] {
  const normalized = type.toLowerCase();
  if (normalized === "boolean") return "boolean";
  if (["byte", "tinyint", "short", "smallint", "int", "integer", "long", "bigint"].includes(normalized)) return "long";
  if (["float", "double", "decimal", "number", "numeric"].includes(normalized)) return "double";
  if (normalized === "date") return "date";
  if (["timestamp", "timestamp_ntz", "datetime"].includes(normalized)) return "timestamp";
  if (["string", "varchar", "char"].includes(normalized)) return "string";
  throw sqlWriteSchemaMismatch(`CREATE TABLE type ${type} is not supported by the managed SQL table runtime.`);
}

function managedTable(
  project: SqlStudioProjectContext,
  spec: SqlCreateManagedTableSpec,
  updatedAt: string
): SqlStudioTable {
  return {
    id: spec.targetId,
    name: spec.targetName,
    path: spec.targetPath ?? `${project.path}/analytics_tables/${spec.targetName}`,
    folder: "analytics_tables",
    rid: `ri.foundry.main.dataset.${spec.targetId}`,
    columns: spec.columns.map((column) => ({ ...column })),
    rows: [],
    createdAt: updatedAt,
    updatedAt,
    rowCount: 0,
    sizeLabel: "0 rows",
    tableFormat: spec.tableFormat,
    partitionExpressions: [...spec.partitionExpressions],
    partitionFields: spec.partitionExpressions.map((expression) => ({ expression })),
    tableProperties: { ...spec.tableProperties },
    inputs: [],
    updatedVia: "SQL Studio CREATE TABLE"
  };
}

function insertedTable(
  target: SqlStudioTable,
  spec: SqlInsertManagedTableSpec,
  preview: SqlManagedWriteQueryPreview,
  updatedAt: string
): SqlStudioTable {
  const targetColumns = spec.targetColumns?.map((id) => (
    target.columns.find((column) => column.id.toLowerCase() === id.toLowerCase())
  )) ?? target.columns;
  if (targetColumns.some((column) => !column)) {
    const missing = spec.targetColumns?.find((id) => !target.columns.some((column) => column.id.toLowerCase() === id.toLowerCase()));
    throw sqlWriteSchemaMismatch(`INSERT target column ${missing ?? "unknown"} does not exist.`);
  }
  const resolvedTargetColumns = targetColumns as SqlStudioColumn[];
  if (resolvedTargetColumns.length !== preview.result.columns.length) {
    throw sqlWriteSchemaMismatch(
      `INSERT source has ${preview.result.columns.length} columns but the target mapping requires ${resolvedTargetColumns.length}.`
    );
  }
  resolvedTargetColumns.forEach((targetColumn, index) => {
    const sourceColumn = preview.result.columns[index]!;
    const sourceValues = preview.result.rows.map((row) => row[sourceColumn.id] ?? null);
    if (!sqlCompatibleWriteValue(targetColumn.type, sourceColumn.type, sourceValues)) {
      throw sqlWriteSchemaMismatch(
        `INSERT source column ${sourceColumn.id} (${sourceColumn.type}) is incompatible with ${targetColumn.id} (${targetColumn.type}).`
      );
    }
  });
  if (target.rows.length + preview.result.rows.length > MAX_MANAGED_TABLE_ROWS) {
    throw sqlWriteSchemaMismatch(`Managed SQL tables are limited to ${MAX_MANAGED_TABLE_ROWS.toLocaleString()} rows.`);
  }
  const insertedRows = preview.result.rows.map((sourceRow) => {
    const row: Record<string, SqlStudioValue> = Object.fromEntries(target.columns.map((column) => [column.id, null]));
    resolvedTargetColumns.forEach((targetColumn, index) => {
      const sourceColumn = preview.result.columns[index]!;
      row[targetColumn.id] = sourceRow[sourceColumn.id] ?? null;
    });
    return row;
  });
  sqlAssertRequiredColumnValues(target.columns, insertedRows, "INSERT");
  const rows = [...target.rows.map((row) => ({ ...row })), ...insertedRows];
  const inputs = [...new Set([
    ...(target.inputs ?? []),
    ...preview.inputTableIds.filter((input) => input !== target.id)
  ])];
  return {
    ...target,
    rows,
    updatedAt,
    rowCount: rows.length,
    sizeLabel: `${rows.length.toLocaleString()} rows`,
    inputs,
    updatedVia: "SQL Studio INSERT"
  };
}

function assertCreateTargetAvailable(
  spec: SqlCreateManagedTableSpec,
  managedTables: SqlStudioTable[],
  mirrorTables: SqlStudioTable[]
): void {
  const existing = [...managedTables, ...mirrorTables].find((table) =>
    sqlWriteTargetMatches(table, spec.targetId, spec.targetName, spec.targetPath)
  );
  if (!existing) return;
  const isManaged = managedTables.includes(existing);
  if (isManaged && spec.replace) return;
  if (!isManaged) {
    throw sqlReadOnlyWriteTargetError(
      spec.targetName,
      existing,
      `Table ${spec.targetName} is not a SQL Studio-managed write target.`
    );
  }
  throw new SqlStudioServiceError(
    `Table ${spec.targetName} already exists.`,
    409,
    { code: SQL_STUDIO_QUERY_ERROR_CODES.writeConflict, tableId: existing.id }
  );
}

function valuesRowWidth(source: string): number {
  const body = source.replace(/^values\b/iu, "").trim();
  if (!body.startsWith("(")) throw sqlWriteSchemaMismatch("INSERT VALUES requires parenthesized rows.");
  const firstClose = matchingParen(body, 0);
  if (firstClose < 0) throw sqlWriteSchemaMismatch("INSERT VALUES contains an unterminated row.");
  const width = sqlSplitTopLevel(body.slice(1, firstClose), ",").length;
  if (!width) throw sqlWriteSchemaMismatch("INSERT VALUES rows cannot be empty.");
  return width;
}

function matchingParen(value: string, openIndex: number): number {
  let depth = 0;
  let quote: "'" | "\"" | "`" | null = null;
  for (let index = openIndex; index < value.length; index += 1) {
    const current = value[index]!;
    const next = value[index + 1];
    if (quote) {
      if (current === quote) {
        if (next === quote) index += 1;
        else quote = null;
      }
      continue;
    }
    if (current === "'" || current === "\"" || current === "`") quote = current;
    else if (current === "(") depth += 1;
    else if (current === ")" && --depth === 0) return index;
  }
  return -1;
}
