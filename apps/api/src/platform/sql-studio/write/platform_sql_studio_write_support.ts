import type {
  SqlStudioColumn,
  SqlStudioTable,
  SqlStudioValue
} from "#shared/sql-studio";
import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import {
  sqlIdentifier,
  SqlStudioServiceError
} from "../support/platform_sql_studio_internal.js";

export const SQL_WRITE_IDENTIFIER =
  '(?:`[^`]+`|"[^"]+"|\\[[^\\]]+\\]|[A-Za-z_][\\w$]*)';

export function sqlResolveManagedWriteTarget(
  reference: string,
  managedTables: SqlStudioTable[],
  mirrorTables: SqlStudioTable[]
): SqlStudioTable {
  const target = managedTables.find((table) =>
    sqlWriteTargetMatches(table, sqlIdentifier(reference), reference)
  );
  if (target) {
    if ((target.tableFormat ?? "iceberg") !== "iceberg") {
      throw sqlReadOnlyWriteTargetError(
        reference,
        target,
        "Only Iceberg tables support INSERT, UPDATE, and DELETE.",
        SQL_STUDIO_QUERY_ERROR_CODES.writeFormatReadOnly
      );
    }
    return target;
  }
  const readOnly = mirrorTables.find((table) =>
    sqlWriteTargetMatches(table, sqlIdentifier(reference), reference)
  );
  if (readOnly) {
    throw sqlReadOnlyWriteTargetError(
      reference,
      readOnly,
      `Table ${reference} is not a SQL Studio-managed write target.`
    );
  }
  throw new SqlStudioServiceError(
    `SQL Studio cannot resolve write target ${reference}.`,
    400,
    { code: SQL_STUDIO_QUERY_ERROR_CODES.unknownDataSource }
  );
}

export function sqlResolveManagedAlterTarget(
  reference: string,
  managedTables: SqlStudioTable[],
  mirrorTables: SqlStudioTable[]
): SqlStudioTable {
  const target = managedTables.find((table) =>
    sqlWriteTargetMatches(table, sqlIdentifier(reference), reference)
  );
  if (target) {
    if ((target.tableFormat ?? "iceberg") !== "iceberg") {
      throw sqlReadOnlyWriteTargetError(
        reference,
        target,
        "Only Iceberg tables support ALTER TABLE.",
        SQL_STUDIO_QUERY_ERROR_CODES.alterFormatReadOnly
      );
    }
    return target;
  }
  const readOnly = mirrorTables.find((table) =>
    sqlWriteTargetMatches(table, sqlIdentifier(reference), reference)
  );
  if (readOnly) {
    throw sqlReadOnlyWriteTargetError(
      reference,
      readOnly,
      `Table ${reference} is not a SQL Studio-managed alteration target.`
    );
  }
  throw new SqlStudioServiceError(
    `SQL Studio cannot resolve alteration target ${reference}.`,
    400,
    { code: SQL_STUDIO_QUERY_ERROR_CODES.unknownDataSource }
  );
}

export function sqlReadOnlyWriteTargetError(
  reference: string,
  table: SqlStudioTable,
  message = `Table ${reference} is read-only in SQL Studio.`,
  code: string = SQL_STUDIO_QUERY_ERROR_CODES.writeTargetReadOnly
): SqlStudioServiceError {
  return new SqlStudioServiceError(
    message,
    400,
    {
      code,
      tableId: table.id
    }
  );
}

export function sqlWriteTargetMatches(
  table: SqlStudioTable,
  id: string,
  name: string,
  path?: string
): boolean {
  const references = [table.id, table.name, table.path, table.rid]
    .map((value) => value.toLowerCase());
  return references.includes(id.toLowerCase())
    || references.includes(name.toLowerCase())
    || Boolean(path && references.includes(path.toLowerCase()));
}

export function sqlCompatibleWriteValue(
  target: SqlStudioColumn["type"],
  source: SqlStudioColumn["type"],
  values: SqlStudioValue[]
): boolean {
  if (values.every((value) => value === null)) return true;
  return target === source || (target === "double" && source === "long");
}

export function sqlAssertRequiredColumnValues(
  columns: SqlStudioColumn[],
  rows: Array<Record<string, SqlStudioValue>>,
  operation: "INSERT" | "UPDATE"
): void {
  for (const column of columns) {
    if (column.nullable !== false) continue;
    if (rows.some((row) => row[column.id] === null || row[column.id] === undefined)) {
      throw sqlWriteSchemaMismatch(
        `${operation} cannot write NULL to required column ${column.id}.`
      );
    }
  }
}

export function sqlNormalizedWriteIdentifier(value: string): string {
  return value.trim().replace(/^[`"\[]|[`"\]]$/gu, "").trim();
}

export function sqlSplitTopLevel(value: string, delimiter: string): string[] {
  const parts: string[] = [];
  let start = 0;
  let depth = 0;
  let quote: "'" | "\"" | "`" | "]" | null = null;
  for (let index = 0; index < value.length; index += 1) {
    const current = value[index]!;
    const next = value[index + 1];
    if (quote) {
      if (quote === "]" ? current === "]" : current === quote) {
        if (quote !== "]" && next === quote) index += 1;
        else quote = null;
      }
      continue;
    }
    if (current === "'" || current === "\"" || current === "`") quote = current;
    else if (current === "[") quote = "]";
    else if (current === "(" || current === "<") depth += 1;
    else if (current === ")" || current === ">") depth -= 1;
    else if (current === delimiter && depth === 0) {
      parts.push(value.slice(start, index).trim());
      start = index + 1;
    }
  }
  parts.push(value.slice(start).trim());
  return parts.filter(Boolean);
}

export function sqlUnsupportedManagedWrite(message: string): SqlStudioServiceError {
  return new SqlStudioServiceError(
    message,
    400,
    { code: SQL_STUDIO_QUERY_ERROR_CODES.unsupportedStatement }
  );
}

export function sqlWriteSchemaMismatch(message: string): SqlStudioServiceError {
  return new SqlStudioServiceError(
    message,
    400,
    { code: SQL_STUDIO_QUERY_ERROR_CODES.writeSchemaMismatch }
  );
}
