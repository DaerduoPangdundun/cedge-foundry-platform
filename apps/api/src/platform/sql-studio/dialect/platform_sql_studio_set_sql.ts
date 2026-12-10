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
import type {
  SqlStudioDataQueryExecutor,
  SqlStudioDataQueryPreview
} from "./platform_sql_studio_cte_sql.js";

type SqlRow = Record<string, SqlStudioValue>;
type SetOperatorName = "union" | "intersect" | "except";

interface SetOperator {
  all: boolean;
  name: SetOperatorName;
}

interface ParsedSetQuery {
  branches: string[];
  operators: SetOperator[];
  tailSql: string;
}

interface EvaluatedSetBranch {
  preview: SqlStudioDataQueryPreview;
  rows: SqlRow[];
}

const MAX_SET_ROWS = 100_000;

export function sqlSetLimitQuery(sql: string): string {
  return parseSetQuery(sql)?.tailSql ?? sql;
}

export function sqlSetPreviewTable(
  tables: SqlStudioTable[],
  sql: string,
  rowLimit: number | undefined,
  execute: SqlStudioDataQueryExecutor
): SqlStudioDataQueryPreview | null {
  const parsed = parseSetQuery(sql);
  if (!parsed) return null;
  const previews = parsed.branches.map((branch) => execute(tables, branch, undefined));
  const columns = compatibleSetColumns(previews.map((preview) => preview.result.columns));
  const branches = previews.map((preview) => ({
    preview,
    rows: alignSetRows(preview.result, columns)
  }));
  const rows = evaluateSetOperations(branches, parsed.operators);
  const resultTable = setResultTable(branches, columns, rows);
  const orderedRows = orderSetRows(rows, resultTable, parsed.tailSql);
  const offset = paginationValue(parsed.tailSql, "offset") ?? 0;
  const sqlLimit = paginationValue(parsed.tailSql, "limit");
  const limit = sqlLimit === undefined
    ? rowLimit
    : rowLimit === undefined ? sqlLimit : Math.min(rowLimit, sqlLimit);
  const resultRows = orderedRows.slice(offset, limit === undefined ? undefined : offset + limit);
  const inputTableIds = unique(branches.flatMap((branch) => branch.preview.inputTableIds));
  return {
    primaryTable: branches[0]!.preview.primaryTable,
    inputTableIds,
    result: {
      ...resultTable,
      rows: resultRows,
      rowCount: resultRows.length,
      sizeLabel: `${resultRows.length.toLocaleString()} rows`,
      inputs: inputTableIds
    }
  };
}

function parseSetQuery(sql: string): ParsedSetQuery | null {
  const operators = topLevelSetOperators(sql);
  if (!operators.length) return null;
  const branches: string[] = [];
  let cursor = 0;
  for (const operator of operators) {
    const branch = sql.slice(cursor, operator.start).trim();
    if (!/^select\b/iu.test(branch)) throw unsupportedSetQuery();
    branches.push(branch);
    cursor = operator.end;
  }
  let finalBranch = sql.slice(cursor).trim();
  const tailStart = topLevelResultTailStart(finalBranch);
  const tailSql = tailStart === null ? "" : finalBranch.slice(tailStart).trim();
  if (tailStart !== null) finalBranch = finalBranch.slice(0, tailStart).trim();
  if (!/^select\b/iu.test(finalBranch)) throw unsupportedSetQuery();
  branches.push(finalBranch);
  return {
    branches,
    operators: operators.map(({ name, all }) => ({ name, all })),
    tailSql
  };
}

function topLevelSetOperators(sql: string): Array<SetOperator & { start: number; end: number }> {
  const result: Array<SetOperator & { start: number; end: number }> = [];
  scanTopLevelSql(sql, (index) => {
    const match = /^(union|intersect|except)\b(?:\s+(all|distinct)\b)?/iu.exec(sql.slice(index));
    if (!match?.[1]) return null;
    result.push({
      name: match[1].toLowerCase() as SetOperatorName,
      all: match[2]?.toLowerCase() === "all",
      start: index,
      end: index + match[0].length
    });
    return match[0].length;
  });
  return result;
}

function topLevelResultTailStart(sql: string): number | null {
  let start: number | null = null;
  scanTopLevelSql(sql, (index) => {
    if (start !== null) return null;
    const match = /^(order\s+by|limit|offset)\b/iu.exec(sql.slice(index));
    if (!match) return null;
    start = index;
    return match[0].length;
  });
  return start;
}

function scanTopLevelSql(sql: string, visit: (index: number) => number | null): void {
  let depth = 0;
  let quote: "'" | "\"" | "`" | "]" | null = null;
  for (let index = 0; index < sql.length; index += 1) {
    const current = sql[index] ?? "";
    const next = sql[index + 1] ?? "";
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
    if (current === "(") {
      depth += 1;
      continue;
    }
    if (current === ")") {
      depth -= 1;
      if (depth < 0) throw unsupportedSetQuery();
      continue;
    }
    if (depth !== 0 || (index > 0 && /[\w$]/u.test(sql[index - 1] ?? ""))) continue;
    const consumed = visit(index);
    if (consumed) index += consumed - 1;
  }
  if (depth !== 0 || quote) throw unsupportedSetQuery();
}

function compatibleSetColumns(columnSets: SqlStudioColumn[][]): SqlStudioColumn[] {
  const first = columnSets[0];
  if (!first?.length || columnSets.some((columns) => columns.length !== first.length)) {
    throw unsupportedSetQuery();
  }
  return first.map((column, index) => {
    const types = columnSets.map((columns) => columns[index]!.type);
    const type = types.every((candidate) => candidate === types[0])
      ? types[0]!
      : types.every((candidate) => candidate === "long" || candidate === "double")
        ? "double"
        : null;
    if (!type) throw unsupportedSetQuery();
    return { ...column, type };
  });
}

function alignSetRows(table: SqlStudioTable, columns: SqlStudioColumn[]): SqlRow[] {
  return table.rows.map((row) => Object.fromEntries(columns.map((column, index) => [
    column.id,
    row[table.columns[index]!.id] ?? null
  ])));
}

function evaluateSetOperations(branches: EvaluatedSetBranch[], operators: SetOperator[]): SqlRow[] {
  const workingBranches = branches.map((branch) => [...branch.rows]);
  const workingOperators = [...operators];
  for (let index = 0; index < workingOperators.length;) {
    const operator = workingOperators[index]!;
    if (operator.name !== "intersect") {
      index += 1;
      continue;
    }
    workingBranches.splice(
      index,
      2,
      applySetOperator(workingBranches[index]!, workingBranches[index + 1]!, operator)
    );
    workingOperators.splice(index, 1);
  }
  let rows = workingBranches[0] ?? [];
  for (let index = 0; index < workingOperators.length; index += 1) {
    rows = applySetOperator(rows, workingBranches[index + 1]!, workingOperators[index]!);
  }
  if (rows.length > MAX_SET_ROWS) throw unsupportedSetQuery();
  return rows;
}

function applySetOperator(left: SqlRow[], right: SqlRow[], operator: SetOperator): SqlRow[] {
  if (operator.name === "union") {
    const rows = [...left, ...right];
    return operator.all ? boundedRows(rows) : uniqueRows(rows);
  }
  const rightCounts = rowCounts(right);
  if (operator.name === "intersect") {
    const matched: SqlRow[] = [];
    const emitted = new Set<string>();
    for (const row of left) {
      const key = rowKey(row);
      const remaining = rightCounts.get(key) ?? 0;
      if (remaining <= 0 || (!operator.all && emitted.has(key))) continue;
      matched.push(row);
      emitted.add(key);
      rightCounts.set(key, remaining - 1);
    }
    return matched;
  }
  const remaining: SqlRow[] = [];
  const emitted = new Set<string>();
  for (const row of left) {
    const key = rowKey(row);
    const count = rightCounts.get(key) ?? 0;
    if (count > 0) {
      rightCounts.set(key, operator.all ? count - 1 : 0);
      continue;
    }
    if (!operator.all && emitted.has(key)) continue;
    remaining.push(row);
    emitted.add(key);
  }
  return remaining;
}

function orderSetRows(rows: SqlRow[], table: SqlStudioTable, sql: string): SqlRow[] {
  const clause = /^order\s+by\s+([\s\S]+?)(?=\s+\b(?:limit|offset)\b|;?\s*$)/iu.exec(sql)?.[1]?.trim();
  if (!clause) {
    if (/\border\s+by\b/iu.test(sql)) throw unsupportedSetQuery();
    return rows;
  }
  const terms = clause.split(",").map((rawTerm) => {
    const match = /^(.+?)(?:\s+(asc|desc))?(?:\s+nulls\s+(first|last))?$/iu.exec(rawTerm.trim());
    const id = match?.[1] ? sqlIdentifier(match[1].replace(/^[`"\[]|[`"\]]$/gu, "")) : "";
    const column = table.columns.find((candidate) =>
      candidate.id === id || sqlIdentifier(candidate.label) === id
    );
    if (!match || !column) throw unsupportedSetQuery();
    return {
      column,
      direction: match[2]?.toLowerCase() === "desc" ? -1 : 1,
      nulls: match[3]?.toLowerCase() ?? (match[2]?.toLowerCase() === "desc" ? "first" : "last")
    };
  });
  return [...rows].sort((left, right) => {
    for (const term of terms) {
      const leftValue = left[term.column.id];
      const rightValue = right[term.column.id];
      if (leftValue === rightValue) continue;
      if (leftValue === null) return term.nulls === "first" ? -1 : 1;
      if (rightValue === null) return term.nulls === "first" ? 1 : -1;
      const comparison = typeof leftValue === "number" && typeof rightValue === "number"
        ? leftValue - rightValue
        : String(leftValue).localeCompare(String(rightValue));
      if (comparison !== 0) return comparison * term.direction;
    }
    return 0;
  });
}

function setResultTable(
  branches: EvaluatedSetBranch[],
  columns: SqlStudioColumn[],
  rows: SqlRow[]
): SqlStudioTable {
  const first = branches[0]!.preview.result;
  return {
    ...first,
    id: `set_${first.id}`,
    name: "Set query result",
    path: "sql-studio://set-result",
    rid: "ri.foundry.sql-studio.set-result",
    columns,
    rows,
    rowCount: rows.length,
    sizeLabel: `${rows.length.toLocaleString()} rows`,
    updatedVia: "SQL Studio set operation"
  };
}

function paginationValue(sql: string, clause: "limit" | "offset"): number | undefined {
  const match = new RegExp(`\\b${clause}\\s+([0-9]+)\\b`, "iu").exec(sql);
  if (!match?.[1]) {
    if (new RegExp(`\\b${clause}\\b`, "iu").test(sql)) throw unsupportedSetQuery();
    return undefined;
  }
  const value = Number(match[1]);
  if (!Number.isSafeInteger(value) || value < 0) throw unsupportedSetQuery();
  return value;
}

function rowCounts(rows: SqlRow[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const key = rowKey(row);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

function uniqueRows(rows: SqlRow[]): SqlRow[] {
  const seen = new Set<string>();
  return rows.filter((row) => {
    const key = rowKey(row);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function boundedRows(rows: SqlRow[]): SqlRow[] {
  if (rows.length > MAX_SET_ROWS) throw unsupportedSetQuery();
  return rows;
}

function rowKey(row: SqlRow): string {
  return JSON.stringify(row);
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

function unsupportedSetQuery(): SqlStudioServiceError {
  return new SqlStudioServiceError(
    "SQL Studio cannot execute this set query.",
    400,
    { code: SQL_STUDIO_QUERY_ERROR_CODES.unsupportedQueryShape }
  );
}
