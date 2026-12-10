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
import {
  assertSqlExecutionBudget,
  assertSqlResultWithinHardLimit
} from "../read/platform_sql_studio_execution_budget.js";
import {
  sqlCompileBooleanExpression,
  sqlFilterLiteralOrUndefined,
  sqlWhereClause,
  type SqlCompiledBooleanPredicate
} from "./platform_sql_studio_filter_sql.js";

type SqlRow = Record<string, SqlStudioValue>;
type JoinKind = "inner" | "left" | "right" | "full" | "cross";

interface JoinRelation {
  alias: string;
  table: SqlStudioTable;
}

interface JoinedRow {
  left: SqlRow | null;
  right: SqlRow | null;
}

interface JoinProjection {
  column: SqlStudioColumn;
  output: SqlStudioColumn;
  relation: JoinRelation;
}

export interface SqlStudioJoinPreview {
  primaryTable: SqlStudioTable;
  result: SqlStudioTable;
}

const MAX_JOIN_ROWS = 100_000;

export function sqlJoinPreviewTable(
  tables: SqlStudioTable[],
  sql: string,
  rowLimit: number | undefined
): SqlStudioJoinPreview | null {
  if (!/\bjoin\b/iu.test(sql)) return null;
  if (/\b(?:group\s+by|having|union|intersect|except)\b/iu.test(sql)) throw unsupportedJoin();
  const spec = parseJoinSpec(sql, tables);
  const joinedRows = executeJoin(spec);
  const wherePredicate = joinWherePredicate(sql, spec);
  const filteredRows = joinedRows.filter(wherePredicate);
  const projections = parseJoinProjections(sql, spec);
  const projectedRows = filteredRows.map((row) => Object.fromEntries(
    projections.map((projection) => [
      projection.output.id,
      relationRow(row, projection.relation, spec)?.[projection.column.id] ?? null
    ])
  ));
  const resultRows = /^\s*select\s+distinct\b/iu.test(sql)
    ? distinctJoinRows(projectedRows)
    : projectedRows;
  const resultTable: SqlStudioTable = {
    ...spec.left.table,
    id: `join_${spec.left.table.id}_${spec.right.table.id}`,
    name: `${spec.left.table.name} join ${spec.right.table.name}`,
    rid: `${spec.left.table.rid}:join:${spec.right.table.rid}`,
    columns: projections.map((projection) => projection.output),
    rows: [],
    rowCount: 0,
    inputs: [spec.left.table.id, spec.right.table.id]
  };
  const orderedRows = orderJoinRows(resultRows, resultTable, sql);
  const offset = paginationValue(sql, "offset") ?? 0;
  const sqlLimit = paginationValue(sql, "limit");
  const limit = sqlLimit === undefined
    ? rowLimit
    : rowLimit === undefined ? sqlLimit : Math.min(rowLimit, sqlLimit);
  assertSqlResultWithinHardLimit(
    Math.max(0, orderedRows.length - offset),
    rowLimit,
    sqlLimit !== undefined
  );
  const rows = orderedRows.slice(offset, limit === undefined ? undefined : offset + limit);
  return {
    primaryTable: spec.left.table,
    result: {
      ...resultTable,
      rows,
      rowCount: rows.length,
      sizeLabel: `${rows.length.toLocaleString()} rows`
    }
  };
}

interface ParsedJoinSpec {
  kind: JoinKind;
  left: JoinRelation;
  right: JoinRelation;
  onClause: string | null;
  onPredicate: SqlCompiledBooleanPredicate | null;
}

function parseJoinSpec(sql: string, tables: SqlStudioTable[]): ParsedJoinSpec {
  const identifier = "(`[^`]+`|\"[^\"]+\"|\\[[^\\]]+\\]|[A-Za-z_][\\w$.:/-]*)";
  const alias = "((?!(?:left|right|full|inner|cross|outer|join|on|where|order|limit|offset)\\b)[A-Za-z_][\\w$]*)";
  const expression = new RegExp(
    `\\bfrom\\s+${identifier}(?:\\s+(?:as\\s+)?${alias})?\\s+`
    + `(?:(left(?:\\s+outer)?|right(?:\\s+outer)?|full(?:\\s+outer)?|inner|cross)\\s+)?join\\s+`
    + `${identifier}(?:\\s+(?:as\\s+)?${alias})?`
    + `(?:\\s+on\\s+([\\s\\S]+?))?(?=\\s+\\b(?:where|order\\s+by|limit|offset)\\b|;?\\s*$)`,
    "iu"
  );
  const match = expression.exec(sql);
  if (!match?.[1] || !match[4]) throw unsupportedJoin();
  const rawKind = match[3]?.trim().toLowerCase() ?? "inner";
  if (!["inner", "left", "left outer", "right", "right outer", "full", "full outer", "cross"].includes(rawKind)) {
    throw unsupportedJoin();
  }
  const leftTable = resolveTable(match[1], tables);
  const rightTable = resolveTable(match[4], tables);
  const left = { table: leftTable, alias: sqlIdentifier(match[2] ?? leftTable.name) };
  const right = { table: rightTable, alias: sqlIdentifier(match[5] ?? rightTable.name) };
  if (!left.alias || !right.alias || left.alias === right.alias) throw unsupportedJoin();
  const kind: JoinKind = rawKind === "cross"
    ? "cross"
    : rawKind.startsWith("left")
      ? "left"
      : rawKind.startsWith("right")
        ? "right"
        : rawKind.startsWith("full")
          ? "full"
          : "inner";
  const onClause = match[6]?.trim() ?? null;
  if (kind === "cross" ? Boolean(onClause) : !onClause) throw unsupportedJoin();
  const onPredicate = onClause
    ? sqlCompileBooleanExpression(onClause, unsupportedJoin)
    : null;
  return { kind, left, right, onClause, onPredicate };
}

function executeJoin(spec: ParsedJoinSpec): JoinedRow[] {
  const joined: JoinedRow[] = [];
  const matchedRightRows = new Set<number>();
  let comparisons = 0;
  for (const left of spec.left.table.rows) {
    let matched = false;
    for (let rightIndex = 0; rightIndex < spec.right.table.rows.length; rightIndex += 1) {
      assertSqlExecutionBudget(comparisons++);
      const right = spec.right.table.rows[rightIndex]!;
      const row = { left, right };
      if (spec.kind !== "cross" && !joinConditionPredicate(spec.onPredicate!, spec, row)) continue;
      pushJoinedRow(joined, row);
      matched = true;
      matchedRightRows.add(rightIndex);
    }
    if (!matched && (spec.kind === "left" || spec.kind === "full")) {
      pushJoinedRow(joined, { left, right: null });
    }
  }
  if (spec.kind === "right" || spec.kind === "full") {
    for (let rightIndex = 0; rightIndex < spec.right.table.rows.length; rightIndex += 1) {
      assertSqlExecutionBudget(comparisons++);
      if (!matchedRightRows.has(rightIndex)) {
        pushJoinedRow(joined, { left: null, right: spec.right.table.rows[rightIndex]! });
      }
    }
  }
  return joined;
}

function pushJoinedRow(rows: JoinedRow[], row: JoinedRow): void {
  rows.push(row);
  if (rows.length > MAX_JOIN_ROWS) throw unsupportedJoin();
}

function joinConditionPredicate(
  predicate: SqlCompiledBooleanPredicate,
  spec: ParsedJoinSpec,
  row: JoinedRow
): boolean {
  return predicate((operand) => joinOperandValue(operand, spec, row)) === true;
}

function joinWherePredicate(
  sql: string,
  spec: ParsedJoinSpec
): (row: JoinedRow) => boolean {
  const clause = sqlWhereClause(sql, ["order\\s+by", "limit", "offset"]);
  if (!clause) return () => true;
  const predicate = sqlCompileBooleanExpression(clause, unsupportedJoin);
  return (row) => joinConditionPredicate(predicate, spec, row);
}

function joinOperandValue(value: string, spec: ParsedJoinSpec, row: JoinedRow): SqlStudioValue {
  const literal = sqlFilterLiteralOrUndefined(value);
  if (literal !== undefined) return literal;
  const reference = resolveColumnReference(value, spec);
  return relationRow(row, reference.relation, spec)?.[reference.column.id] ?? null;
}

function parseJoinProjections(sql: string, spec: ParsedJoinSpec): JoinProjection[] {
  const selectClause = /^\s*select\s+(?:distinct\s+)?([\s\S]+?)\s+from\s+/iu.exec(sql)?.[1]?.trim();
  if (!selectClause) throw unsupportedJoin();
  const items = splitSqlList(selectClause);
  const projections: JoinProjection[] = [];
  for (const item of items) {
    const trimmed = item.trim();
    const wildcard = /^(?:([A-Za-z_][\w$]*)\.)?\*$/u.exec(trimmed);
    if (wildcard) {
      const relations = wildcard[1]
        ? [resolveRelation(wildcard[1], spec)]
        : [spec.left, spec.right];
      for (const relation of relations) {
        for (const column of relation.table.columns) {
          const duplicated = projections.some((projection) => projection.output.id === column.id)
            || (!wildcard[1] && relation === spec.right && spec.left.table.columns.some((candidate) => candidate.id === column.id));
          const outputId = duplicated ? `${relation.alias}_${column.id}` : column.id;
          projections.push({
            column,
            relation,
            output: { ...column, id: outputId, label: duplicated ? `${relation.alias}.${column.label}` : column.label }
          });
        }
      }
      continue;
    }
    const { expression, alias } = splitAlias(trimmed);
    if (/[()]/u.test(expression)) throw unsupportedJoin();
    const reference = resolveColumnReference(expression, spec);
    const outputId = alias ? sqlIdentifier(alias) : reference.column.id;
    if (!outputId || projections.some((projection) => projection.output.id === outputId)) throw unsupportedJoin();
    projections.push({
      ...reference,
      output: {
        ...reference.column,
        id: outputId,
        label: alias ?? reference.column.label
      }
    });
  }
  if (!projections.length) throw unsupportedJoin();
  return projections;
}

function distinctJoinRows(rows: SqlRow[]): SqlRow[] {
  const seen = new Set<string>();
  return rows.filter((row) => {
    const key = JSON.stringify(row);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function resolveColumnReference(
  value: string,
  spec: ParsedJoinSpec
): { column: SqlStudioColumn; relation: JoinRelation } {
  const normalized = value.trim().replace(/[`"\[\]]/gu, "");
  const segments = normalized.split(".");
  if (segments.length > 2 || !segments.at(-1)) throw unsupportedJoin();
  const columnId = sqlIdentifier(segments.at(-1)!);
  if (segments.length === 2) {
    const relation = resolveRelation(segments[0]!, spec);
    const column = resolveColumn(columnId, relation.table);
    return { column, relation };
  }
  const matches = [spec.left, spec.right].flatMap((relation) => {
    const column = relation.table.columns.find((candidate) =>
      candidate.id === columnId || sqlIdentifier(candidate.label) === columnId
    );
    return column ? [{ column, relation }] : [];
  });
  if (matches.length !== 1) throw unsupportedJoin();
  return matches[0]!;
}

function resolveRelation(value: string, spec: ParsedJoinSpec): JoinRelation {
  const id = sqlIdentifier(value);
  const relation = [spec.left, spec.right].find((candidate) =>
    candidate.alias === id
    || sqlIdentifier(candidate.table.id) === id
    || sqlIdentifier(candidate.table.name) === id
  );
  if (!relation) throw unsupportedJoin();
  return relation;
}

function resolveColumn(value: string, table: SqlStudioTable): SqlStudioColumn {
  const column = table.columns.find((candidate) =>
    candidate.id === value || sqlIdentifier(candidate.label) === value
  );
  if (!column) throw unsupportedJoin();
  return column;
}

function resolveTable(value: string, tables: SqlStudioTable[]): SqlStudioTable {
  const identifier = unquote(value).trim().toLowerCase();
  const matches = tables.filter((table) => [table.id, table.name, table.path, table.rid]
    .some((candidate) => candidate.trim().toLowerCase() === identifier));
  if (matches.length !== 1) {
    throw new SqlStudioServiceError(
      `SQL Studio cannot resolve joined data source: ${unquote(value)}`,
      400,
      { code: SQL_STUDIO_QUERY_ERROR_CODES.unknownDataSource }
    );
  }
  return matches[0]!;
}

function orderJoinRows(rows: SqlRow[], table: SqlStudioTable, sql: string): SqlRow[] {
  const clause = /\border\s+by\s+([\s\S]+?)(?=\s+\b(?:limit|offset)\b|;?\s*$)/iu.exec(sql)?.[1]?.trim();
  if (!clause) return rows;
  const terms = splitSqlList(clause).map((value) => {
    const match = /^(.+?)(?:\s+(asc|desc))?(?:\s+nulls\s+(first|last))?$/iu.exec(value);
    if (!match?.[1]) throw unsupportedJoin();
    const id = sqlIdentifier(unquote(match[1].split(".").pop() ?? ""));
    const column = table.columns.find((candidate) => candidate.id === id || sqlIdentifier(candidate.label) === id);
    if (!column) throw unsupportedJoin();
    return {
      id: column.id,
      direction: match[2]?.toLowerCase() === "desc" ? -1 : 1,
      nulls: match[3]?.toLowerCase() ?? (match[2]?.toLowerCase() === "desc" ? "first" : "last")
    };
  });
  return [...rows].sort((left, right) => {
    for (const term of terms) {
      const leftValue = left[term.id];
      const rightValue = right[term.id];
      if (leftValue === rightValue) continue;
      if (leftValue === null) return term.nulls === "first" ? -1 : 1;
      if (rightValue === null) return term.nulls === "first" ? 1 : -1;
      const comparison = typeof leftValue === "number" && typeof rightValue === "number"
        ? leftValue - rightValue
        : String(leftValue).localeCompare(String(rightValue));
      if (comparison) return comparison * term.direction;
    }
    return 0;
  });
}

function paginationValue(sql: string, keyword: "limit" | "offset"): number | undefined {
  const match = new RegExp(`\\b${keyword}\\s+([0-9]+)\\b`, "iu").exec(sql);
  if (!match?.[1]) {
    if (new RegExp(`\\b${keyword}\\b`, "iu").test(sql)) throw unsupportedJoin();
    return undefined;
  }
  const value = Number(match[1]);
  if (!Number.isSafeInteger(value) || value < 0) throw unsupportedJoin();
  return value;
}

function splitAlias(value: string): { expression: string; alias?: string } {
  const explicit = /^([\s\S]+?)\s+as\s+(`[^`]+`|"[^"]+"|\[[^\]]+\]|[A-Za-z_][\w$]*)$/iu.exec(value);
  if (explicit?.[1] && explicit[2]) return { expression: explicit[1].trim(), alias: unquote(explicit[2]) };
  const implicit = /^((?:[A-Za-z_][\w$]*\.)?[A-Za-z_][\w$]*)\s+([A-Za-z_][\w$]*)$/u.exec(value);
  return implicit?.[1] && implicit[2]
    ? { expression: implicit[1], alias: implicit[2] }
    : { expression: value };
}

function splitSqlList(value: string): string[] {
  const items: string[] = [];
  let current = "";
  let quote: "'" | "\"" | "`" | "]" | null = null;
  for (const character of value) {
    if (quote) {
      current += character;
      if (quote === "]" ? character === "]" : character === quote) quote = null;
      continue;
    }
    if (character === "'" || character === "\"" || character === "`") quote = character;
    else if (character === "[") quote = "]";
    if (character === ",") {
      if (!current.trim()) throw unsupportedJoin();
      items.push(current.trim());
      current = "";
    } else current += character;
  }
  if (!current.trim()) throw unsupportedJoin();
  items.push(current.trim());
  return items;
}

function relationRow(row: JoinedRow, relation: JoinRelation, spec: ParsedJoinSpec): SqlRow | null {
  return relation === spec.left ? row.left : row.right;
}

function unquote(value: string): string {
  return value.replace(/^[`"\[]|[`"\]]$/gu, "").trim();
}

function unsupportedJoin(): SqlStudioServiceError {
  return new SqlStudioServiceError(
    "SQL Studio preview cannot execute this JOIN expression.",
    400,
    { code: SQL_STUDIO_QUERY_ERROR_CODES.unsupportedQueryShape }
  );
}
