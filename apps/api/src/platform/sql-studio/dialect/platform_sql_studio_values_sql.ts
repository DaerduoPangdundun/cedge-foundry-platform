import type {
  SqlStudioColumn,
  SqlStudioColumnType,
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
import { sqlTemporalLiteral } from "./platform_sql_studio_temporal_sql.js";

interface ValuesRelation {
  alias: string;
  columnAliases: string[];
  content: string;
  end: number;
  start: number;
}

interface TypedValue {
  type: SqlStudioColumnType | null;
  value: SqlStudioValue;
}

const MAX_VALUES_COLUMNS = 256;
const MAX_VALUES_ROWS = 10_000;
const RESERVED_ALIAS = new Set([
  "cross",
  "except",
  "full",
  "group",
  "having",
  "inner",
  "intersect",
  "join",
  "left",
  "limit",
  "offset",
  "on",
  "order",
  "right",
  "union",
  "where"
]);

export function sqlValuesPreviewTable(
  tables: SqlStudioTable[],
  sql: string,
  rowLimit: number | undefined,
  execute: SqlStudioDataQueryExecutor
): SqlStudioDataQueryPreview | null {
  const relations = findValuesRelations(sql);
  if (!relations.length) return null;
  if (new Set(relations.map((relation) => relation.alias)).size !== relations.length) {
    throw unsupportedValuesRelation();
  }

  const virtualTables = relations.map((relation) =>
    valuesVirtualTable(relation, tables[0]?.updatedAt ?? "1970-01-01T00:00:00.000Z"));
  const rewrittenSql = rewriteValuesRelations(sql, relations);
  const scopedTables = [
    ...virtualTables,
    ...tables.filter((table) => !virtualTables.some((virtualTable) =>
      virtualTable.id === table.id || virtualTable.name === table.name
    ))
  ];
  const preview = execute(scopedTables, rewrittenSql, rowLimit);
  return {
    ...preview,
    primaryTable: tables.find((table) => table.id === preview.inputTableIds[0])
      ?? preview.primaryTable,
    result: {
      ...preview.result,
      inputs: preview.inputTableIds
    }
  };
}

function findValuesRelations(sql: string): ValuesRelation[] {
  const relations: ValuesRelation[] = [];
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
      if (depth < 0) throw unsupportedValuesRelation();
      continue;
    }
    if (depth !== 0 || !isRelationKeywordAt(sql, index)) continue;

    const relationStart = skipWhitespace(sql, index + 4);
    if (sql[relationStart] !== "(") continue;
    const balanced = readBalancedParentheses(sql, relationStart);
    const content = balanced.content.trim();
    if (!/^values\b/iu.test(content)) continue;
    const suffix = readRelationSuffix(sql, balanced.end, relations.length + 1);
    relations.push({
      alias: suffix.alias,
      columnAliases: suffix.columnAliases,
      content,
      end: suffix.end,
      start: relationStart
    });
    index = suffix.end - 1;
  }
  if (depth !== 0 || quote) throw unsupportedValuesRelation();
  return relations;
}

function valuesVirtualTable(
  relation: ValuesRelation,
  timestamp: string
): SqlStudioTable {
  const parsedRows = parseValuesRows(relation.content);
  const width = parsedRows[0]?.length ?? 0;
  if (!width || width > MAX_VALUES_COLUMNS) throw unsupportedValuesRelation();
  if (relation.columnAliases.length && relation.columnAliases.length !== width) {
    throw unsupportedValuesRelation();
  }
  const columnIds = relation.columnAliases.length
    ? relation.columnAliases
    : Array.from({ length: width }, (_, index) => `col${index + 1}`);
  const columns = columnIds.map((id, index): SqlStudioColumn => ({
    id,
    label: id,
    type: commonColumnType(parsedRows.map((row) => row[index]?.type ?? null))
  }));
  const rows = parsedRows.map((row) => Object.fromEntries(
    columnIds.map((id, index) => [id, row[index]?.value ?? null])
  ));
  return {
    id: relation.alias,
    name: relation.alias,
    path: `sql-studio://values/${relation.alias}`,
    folder: "raw_data",
    rid: `ri.foundry.sql-studio.values.${relation.alias}`,
    columns,
    rows,
    createdAt: timestamp,
    updatedAt: timestamp,
    rowCount: rows.length,
    sizeLabel: `${rows.length.toLocaleString()} rows`,
    inputs: [],
    updatedVia: "SQL Studio VALUES"
  };
}

function parseValuesRows(content: string): TypedValue[][] {
  let cursor = /^values\b/iu.exec(content)?.[0].length ?? 0;
  const rows: TypedValue[][] = [];
  while (cursor < content.length) {
    cursor = skipWhitespace(content, cursor);
    if (content[cursor] !== "(") throw unsupportedValuesRelation();
    const balanced = readBalancedParentheses(content, cursor);
    const expressions = splitSqlList(balanced.content);
    if (!expressions.length) throw unsupportedValuesRelation();
    rows.push(expressions.map(parseValuesLiteral));
    if (rows.length > MAX_VALUES_ROWS) throw unsupportedValuesRelation();
    cursor = skipWhitespace(content, balanced.end);
    if (cursor === content.length) break;
    if (content[cursor] !== ",") throw unsupportedValuesRelation();
    cursor += 1;
  }
  const width = rows[0]?.length ?? 0;
  if (!rows.length || rows.some((row) => row.length !== width)) {
    throw unsupportedValuesRelation();
  }
  return rows;
}

function parseValuesLiteral(expression: string): TypedValue {
  const value = expression.trim();
  if (/^null$/iu.test(value)) return { type: null, value: null };
  if (/^true$/iu.test(value)) return { type: "boolean", value: true };
  if (/^false$/iu.test(value)) return { type: "boolean", value: false };
  if (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/iu.test(value)) {
    const number = Number(value);
    if (!Number.isFinite(number) || (Number.isInteger(number) && !Number.isSafeInteger(number))) {
      throw unsupportedValuesRelation();
    }
    return { type: Number.isInteger(number) ? "long" : "double", value: number };
  }
  const string = /^(['"])([\s\S]*)\1$/u.exec(value);
  if (string?.[2] !== undefined) {
    return {
      type: "string",
      value: string[2].replace(string[1] === "'" ? /''/gu : /""/gu, string[1])
    };
  }
  const temporal = /^(date|timestamp(?:_ntz)?)\s+'((?:''|[^'])*)'$/iu.exec(value);
  if (temporal?.[1] && temporal[2] !== undefined) {
    const type = temporal[1].toLowerCase() === "date" ? "date" : "timestamp";
    return {
      type,
      value: sqlTemporalLiteral(
        type,
        temporal[2].replace(/''/gu, "'"),
        unsupportedValuesRelation
      )
    };
  }
  throw unsupportedValuesRelation();
}

function commonColumnType(types: Array<SqlStudioColumnType | null>): SqlStudioColumnType {
  const present = [...new Set(types.filter((type): type is SqlStudioColumnType => type !== null))];
  if (!present.length) return "string";
  if (present.length === 1) return present[0]!;
  if (present.every((type) => type === "long" || type === "double")) return "double";
  throw unsupportedValuesRelation();
}

function rewriteValuesRelations(sql: string, relations: ValuesRelation[]): string {
  let rewritten = sql;
  for (const relation of [...relations].sort((left, right) => right.start - left.start)) {
    rewritten = `${rewritten.slice(0, relation.start)}${relation.alias}${rewritten.slice(relation.end)}`;
  }
  return rewritten;
}

function isRelationKeywordAt(sql: string, index: number): boolean {
  if (index > 0 && /[\w$]/u.test(sql[index - 1] ?? "")) return false;
  return /^(?:from|join)\b/iu.test(sql.slice(index));
}

function readRelationSuffix(
  sql: string,
  start: number,
  sequence: number
): { alias: string; columnAliases: string[]; end: number } {
  let cursor = skipWhitespace(sql, start);
  const asMatch = /^as\b/iu.exec(sql.slice(cursor));
  if (asMatch) cursor = skipWhitespace(sql, cursor + asMatch[0].length);
  const identifier = readIdentifier(sql, cursor);
  const explicitAlias = identifier && !RESERVED_ALIAS.has(identifier.value)
    ? identifier
    : null;
  if (asMatch && !explicitAlias) throw unsupportedValuesRelation();
  const alias = explicitAlias?.value ?? `values_${sequence}`;
  const aliasEnd = explicitAlias?.end ?? start;
  cursor = explicitAlias ? skipWhitespace(sql, aliasEnd) : start;

  let columnAliases: string[] = [];
  let end = aliasEnd;
  if (explicitAlias && sql[cursor] === "(") {
    const aliases = readBalancedParentheses(sql, cursor);
    columnAliases = parseColumnAliases(aliases.content);
    end = aliases.end;
  }
  return { alias, columnAliases, end };
}

function parseColumnAliases(value: string): string[] {
  const aliases = splitSqlList(value).map((rawAlias) => {
    const identifier = readIdentifier(rawAlias, 0);
    return identifier?.end === rawAlias.length ? identifier.value : null;
  });
  if (!aliases.length || aliases.some((alias) => !alias) || new Set(aliases).size !== aliases.length) {
    throw unsupportedValuesRelation();
  }
  return aliases as string[];
}

function readIdentifier(sql: string, start: number): { value: string; end: number } | null {
  const match = /^(`[^`]+`|"[^"]+"|\[[^\]]+\]|[A-Za-z_][\w$]*)/u.exec(sql.slice(start));
  if (!match?.[0]) return null;
  const raw = match[0].replace(/^[`"\[]|[`"\]]$/gu, "").trim();
  const value = sqlIdentifier(raw);
  return value ? { value, end: start + match[0].length } : null;
}

function readBalancedParentheses(sql: string, start: number): { content: string; end: number } {
  let depth = 0;
  let quote: "'" | "\"" | "`" | "]" | null = null;
  for (let index = start; index < sql.length; index += 1) {
    const current = sql[index] ?? "";
    const next = sql[index + 1] ?? "";
    if (quote) {
      if (quote === "]" ? current === "]" : current === quote) {
        if (quote !== "]" && next === quote) index += 1;
        else quote = null;
      }
      continue;
    }
    if (current === "'" || current === "\"" || current === "`") quote = current;
    else if (current === "[") quote = "]";
    else if (current === "(") depth += 1;
    else if (current === ")") {
      depth -= 1;
      if (depth === 0) return { content: sql.slice(start + 1, index), end: index + 1 };
      if (depth < 0) break;
    }
  }
  throw unsupportedValuesRelation();
}

function splitSqlList(value: string): string[] {
  const items: string[] = [];
  let depth = 0;
  let start = 0;
  let quote: "'" | "\"" | "`" | "]" | null = null;
  for (let index = 0; index < value.length; index += 1) {
    const current = value[index] ?? "";
    const next = value[index + 1] ?? "";
    if (quote) {
      if (quote === "]" ? current === "]" : current === quote) {
        if (quote !== "]" && next === quote) index += 1;
        else quote = null;
      }
      continue;
    }
    if (current === "'" || current === "\"" || current === "`") quote = current;
    else if (current === "[") quote = "]";
    else if (current === "(") depth += 1;
    else if (current === ")") depth -= 1;
    else if (current === "," && depth === 0) {
      const item = value.slice(start, index).trim();
      if (!item) throw unsupportedValuesRelation();
      items.push(item);
      start = index + 1;
    }
    if (depth < 0) throw unsupportedValuesRelation();
  }
  if (quote || depth !== 0) throw unsupportedValuesRelation();
  const remainder = value.slice(start).trim();
  if (!remainder) {
    if (items.length) throw unsupportedValuesRelation();
    return [];
  }
  items.push(remainder);
  return items;
}

function skipWhitespace(sql: string, start: number): number {
  let cursor = start;
  while (cursor < sql.length && /\s/u.test(sql[cursor] ?? "")) cursor += 1;
  return cursor;
}

function unsupportedValuesRelation(): SqlStudioServiceError {
  return new SqlStudioServiceError(
    "SQL Studio cannot execute this VALUES relation.",
    400,
    { code: SQL_STUDIO_QUERY_ERROR_CODES.unsupportedQueryShape }
  );
}
