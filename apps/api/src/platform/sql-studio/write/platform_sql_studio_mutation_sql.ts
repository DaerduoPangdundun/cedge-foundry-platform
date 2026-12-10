import { randomUUID } from "node:crypto";
import type {
  SqlStudioColumn,
  SqlStudioExecution,
  SqlStudioHistoryItem,
  SqlStudioTable,
  SqlStudioValue
} from "#shared/sql-studio";
import type {
  SqlStudioServiceState
} from "../support/platform_sql_studio_internal.js";
import { sqlCompileRowExpression } from "../dialect/platform_sql_studio_expression_sql.js";
import { sqlWherePredicate } from "../dialect/platform_sql_studio_filter_sql.js";
import {
  SQL_WRITE_IDENTIFIER,
  sqlAssertRequiredColumnValues,
  sqlCompatibleWriteValue,
  sqlNormalizedWriteIdentifier,
  sqlResolveManagedWriteTarget,
  sqlSplitTopLevel,
  sqlUnsupportedManagedWrite,
  sqlWriteSchemaMismatch
} from "./platform_sql_studio_write_support.js";

interface SqlUpdateAssignment {
  columnReference: string;
  expressionSql: string;
}

interface SqlUpdateManagedTableSpec {
  kind: "update";
  targetReference: string;
  assignments: SqlUpdateAssignment[];
  whereClause?: string;
}

interface SqlDeleteManagedTableSpec {
  kind: "delete";
  targetReference: string;
  whereClause: string;
}

export type SqlManagedMutationSpec =
  | SqlUpdateManagedTableSpec
  | SqlDeleteManagedTableSpec;

export function sqlManagedMutationSpec(sql: string): SqlManagedMutationSpec | null {
  if (/^\s*update\b/iu.test(sql)) return sqlUpdateSpec(sql);
  if (/^\s*delete\b/iu.test(sql)) return sqlDeleteSpec(sql);
  return null;
}

export function executeSqlManagedMutation(
  state: SqlStudioServiceState,
  sql: string,
  spec: SqlManagedMutationSpec,
  worksheetId: string | undefined,
  mirrorTables: SqlStudioTable[],
  timing: { now?: () => number; startedAtMs: number }
): SqlStudioExecution {
  const target = sqlResolveManagedWriteTarget(
    spec.targetReference,
    state.savedResultTables,
    mirrorTables
  );
  const completedAtMs = Math.max(
    timing.startedAtMs,
    (timing.now ?? Date.now)()
  );
  const completedAt = new Date(completedAtMs).toISOString();
  const startedAt = new Date(timing.startedAtMs).toISOString();
  const durationMs = completedAtMs - timing.startedAtMs;
  const mutation = spec.kind === "update"
    ? updateManagedTable(target, spec, completedAt, completedAtMs)
    : deleteFromManagedTable(target, spec, completedAt);

  state.savedResultTables = [
    mutation.table,
    ...state.savedResultTables.filter((table) => table.id !== mutation.table.id)
  ];
  const historyItem: SqlStudioHistoryItem = {
    id: `history-${randomUUID()}`,
    label: spec.kind === "update" ? "Rows updated" : "Rows deleted",
    status: "succeeded",
    durationMs,
    startedAt,
    completedAt,
    sql,
    ...(worksheetId ? { worksheetId } : {}),
    sourceTableId: target.id,
    resultTableId: target.id
  };
  state.historyItems = [historyItem, ...state.historyItems];
  return {
    id: historyItem.id,
    status: "succeeded",
    sql,
    durationMs,
    startedAt,
    completedAt,
    rowLimit: mutation.affectedRows,
    cached: false,
    savedTable: mutation.table,
    result: mutation.table
  };
}

function sqlUpdateSpec(sql: string): SqlUpdateManagedTableSpec {
  const match = new RegExp(
    String.raw`^\s*update\s+(${SQL_WRITE_IDENTIFIER})\s+set\s+([\s\S]+?)\s*;?\s*$`,
    "iu"
  ).exec(sql);
  if (!match?.[1] || !match[2]) {
    throw sqlUnsupportedManagedWrite(
      "UPDATE requires a managed table and one or more SET assignments."
    );
  }
  const split = splitTopLevelWhere(match[2]);
  const assignments = sqlSplitTopLevel(split.before, ",").map(sqlUpdateAssignment);
  if (!assignments.length) {
    throw sqlWriteSchemaMismatch("UPDATE SET requires at least one assignment.");
  }
  const normalizedColumns = assignments.map((assignment) =>
    assignment.columnReference.toLowerCase()
  );
  if (new Set(normalizedColumns).size !== normalizedColumns.length) {
    throw sqlWriteSchemaMismatch("UPDATE target columns must be unique.");
  }
  return {
    kind: "update",
    targetReference: sqlNormalizedWriteIdentifier(match[1]),
    assignments,
    ...(split.after ? { whereClause: split.after } : {})
  };
}

function sqlDeleteSpec(sql: string): SqlDeleteManagedTableSpec {
  const match = new RegExp(
    String.raw`^\s*delete\s+from\s+(${SQL_WRITE_IDENTIFIER})\s+([\s\S]+?)\s*;?\s*$`,
    "iu"
  ).exec(sql);
  if (!match?.[1] || !match[2]) {
    throw sqlUnsupportedManagedWrite(
      "DELETE requires FROM, a managed table, and a WHERE condition."
    );
  }
  const split = splitTopLevelWhere(match[2]);
  if (split.before || !split.after) {
    throw sqlUnsupportedManagedWrite(
      "DELETE FROM requires a WHERE condition."
    );
  }
  return {
    kind: "delete",
    targetReference: sqlNormalizedWriteIdentifier(match[1]),
    whereClause: split.after
  };
}

function sqlUpdateAssignment(value: string): SqlUpdateAssignment {
  const match = new RegExp(
    String.raw`^\s*(${SQL_WRITE_IDENTIFIER})\s*=\s*([\s\S]+?)\s*$`,
    "iu"
  ).exec(value);
  if (!match?.[1] || !match[2]?.trim()) {
    throw sqlWriteSchemaMismatch(
      `Unsupported UPDATE assignment: ${value.trim()}`
    );
  }
  return {
    columnReference: sqlNormalizedWriteIdentifier(match[1]),
    expressionSql: match[2].trim()
  };
}

function updateManagedTable(
  target: SqlStudioTable,
  spec: SqlUpdateManagedTableSpec,
  updatedAt: string,
  evaluationTimestampMs: number
): { table: SqlStudioTable; affectedRows: number } {
  const predicate = spec.whereClause
    ? sqlWherePredicate(`SELECT * FROM __target WHERE ${spec.whereClause}`, target)
    : () => true;
  const assignments = spec.assignments.map((assignment) => {
    const column = resolveTargetColumn(target, assignment.columnReference);
    const expression = sqlCompileRowExpression(
      target,
      assignment.expressionSql,
      evaluationTimestampMs
    );
    return { column, expression };
  });
  const affected = target.rows.filter(predicate);
  for (const assignment of assignments) {
    const values = affected.map((row) => assignment.expression.evaluate(row));
    if (!sqlCompatibleWriteValue(
      assignment.column.type,
      assignment.expression.type,
      values
    )) {
      throw sqlWriteSchemaMismatch(
        `UPDATE expression (${assignment.expression.type}) is incompatible with `
        + `${assignment.column.id} (${assignment.column.type}).`
      );
    }
  }
  const affectedRows = new Set(affected);
  const rows = target.rows.map((sourceRow) => {
    if (!affectedRows.has(sourceRow)) return { ...sourceRow };
    const row: Record<string, SqlStudioValue> = { ...sourceRow };
    for (const assignment of assignments) {
      row[assignment.column.id] = assignment.expression.evaluate(sourceRow);
    }
    return row;
  });
  sqlAssertRequiredColumnValues(target.columns, rows, "UPDATE");
  return {
    affectedRows: affected.length,
    table: {
      ...target,
      rows,
      updatedAt,
      rowCount: rows.length,
      sizeLabel: `${rows.length.toLocaleString()} rows`,
      updatedVia: "SQL Studio UPDATE"
    }
  };
}

function deleteFromManagedTable(
  target: SqlStudioTable,
  spec: SqlDeleteManagedTableSpec,
  updatedAt: string
): { table: SqlStudioTable; affectedRows: number } {
  const predicate = sqlWherePredicate(
    `SELECT * FROM __target WHERE ${spec.whereClause}`,
    target
  );
  const rows = target.rows
    .filter((row) => !predicate(row))
    .map((row) => ({ ...row }));
  return {
    affectedRows: target.rows.length - rows.length,
    table: {
      ...target,
      rows,
      updatedAt,
      rowCount: rows.length,
      sizeLabel: `${rows.length.toLocaleString()} rows`,
      updatedVia: "SQL Studio DELETE"
    }
  };
}

function resolveTargetColumn(
  target: SqlStudioTable,
  reference: string
): SqlStudioColumn {
  const normalized = reference.toLowerCase();
  const column = target.columns.find((candidate) =>
    candidate.id.toLowerCase() === normalized
    || candidate.label.toLowerCase() === normalized
  );
  if (!column) {
    throw sqlWriteSchemaMismatch(
      `UPDATE target column ${reference} does not exist.`
    );
  }
  return column;
}

function splitTopLevelWhere(value: string): { before: string; after?: string } {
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
    if (current === "'" || current === "\"" || current === "`") {
      quote = current;
      continue;
    }
    if (current === "[") {
      quote = "]";
      continue;
    }
    if (current === "(") depth += 1;
    else if (current === ")") depth -= 1;
    if (
      depth === 0
      && /^where\b/iu.test(value.slice(index))
      && (index === 0 || /\s/u.test(value[index - 1]!))
    ) {
      const before = value.slice(0, index).trim();
      const after = value.slice(index + 5).trim().replace(/;$/u, "").trim();
      if (!after) throw sqlUnsupportedManagedWrite("WHERE requires a condition.");
      return { before, after };
    }
  }
  return { before: value.trim().replace(/;$/u, "").trim() };
}
