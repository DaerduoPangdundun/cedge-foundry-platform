import type {
  SqlStudioColumn,
  SqlStudioTable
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

interface InlineSubquery {
  alias: string;
  columnAliases: string[];
  end: number;
  selectSql: string;
  start: number;
}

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

export function sqlSubqueryPreviewTable(
  tables: SqlStudioTable[],
  sql: string,
  rowLimit: number | undefined,
  execute: SqlStudioDataQueryExecutor
): SqlStudioDataQueryPreview | null {
  const relations = findInlineSubqueries(sql);
  if (!relations.length) return null;
  if (new Set(relations.map((relation) => relation.alias)).size !== relations.length) {
    throw unsupportedSubquery();
  }

  const virtualTables = relations.map((relation) => {
    const preview = execute(tables, relation.selectSql, undefined);
    return subqueryVirtualTable(relation, preview);
  });
  const rewrittenSql = rewriteInlineSubqueries(sql, relations);
  const scopedTables = [
    ...virtualTables,
    ...tables.filter((table) => !virtualTables.some((virtualTable) =>
      virtualTable.id === table.id || virtualTable.name === table.name
    ))
  ];
  const preview = execute(scopedTables, rewrittenSql, rowLimit);
  return {
    ...preview,
    primaryTable: tables.find((table) => table.id === preview.inputTableIds[0]) ?? preview.primaryTable,
    result: {
      ...preview.result,
      inputs: preview.inputTableIds
    }
  };
}

function findInlineSubqueries(sql: string): InlineSubquery[] {
  const relations: InlineSubquery[] = [];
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
      if (depth < 0) throw unsupportedSubquery();
      continue;
    }
    if (depth !== 0 || !isRelationKeywordAt(sql, index)) continue;

    const keywordLength = /^from\b/iu.test(sql.slice(index)) ? 4 : 4;
    const start = skipWhitespace(sql, index + keywordLength);
    if (sql[start] !== "(") continue;
    const balanced = readBalancedParentheses(sql, start);
    const selectSql = balanced.content.trim();
    if (!/^(?:select|with)\b/iu.test(selectSql)) throw unsupportedSubquery();
    const suffix = readRelationSuffix(sql, balanced.end, relations.length + 1);
    relations.push({
      alias: suffix.alias,
      columnAliases: suffix.columnAliases,
      end: suffix.end,
      selectSql,
      start
    });
    index = suffix.end - 1;
  }
  if (depth !== 0 || quote) throw unsupportedSubquery();
  return relations;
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
  if (asMatch && !explicitAlias) throw unsupportedSubquery();
  const alias = explicitAlias?.value ?? `subquery_${sequence}`;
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
    if (current === "'" || current === "\"" || current === "`") {
      quote = current;
      continue;
    }
    if (current === "[") {
      quote = "]";
      continue;
    }
    if (current === "(") depth += 1;
    else if (current === ")") {
      depth -= 1;
      if (depth === 0) return { content: sql.slice(start + 1, index), end: index + 1 };
      if (depth < 0) break;
    }
  }
  throw unsupportedSubquery();
}

function parseColumnAliases(value: string): string[] {
  const rawAliases = value.split(",").map((alias) => alias.trim());
  const aliases = rawAliases.map((rawAlias) => {
    const identifier = readIdentifier(rawAlias, 0);
    return identifier?.end === rawAlias.length ? identifier.value : null;
  });
  if (!aliases.length || aliases.some((alias) => !alias) || new Set(aliases).size !== aliases.length) {
    throw unsupportedSubquery();
  }
  return aliases as string[];
}

function subqueryVirtualTable(
  relation: InlineSubquery,
  preview: SqlStudioDataQueryPreview
): SqlStudioTable {
  if (relation.columnAliases.length && relation.columnAliases.length !== preview.result.columns.length) {
    throw unsupportedSubquery();
  }
  const columns = relation.columnAliases.length
    ? preview.result.columns.map((column, index) => ({
      ...column,
      id: relation.columnAliases[index]!,
      label: relation.columnAliases[index]!
    }))
    : preview.result.columns.map((column) => ({ ...column }));
  const rows = relation.columnAliases.length
    ? preview.result.rows.map((row) => Object.fromEntries(preview.result.columns.map((column, index) => [
      relation.columnAliases[index]!,
      row[column.id] ?? null
    ])))
    : preview.result.rows.map((row) => ({ ...row }));
  return {
    id: relation.alias,
    name: relation.alias,
    path: `sql-studio://subquery/${relation.alias}`,
    folder: "raw_data",
    rid: `ri.foundry.sql-studio.subquery.${relation.alias}`,
    columns: columns as SqlStudioColumn[],
    rows,
    createdAt: preview.result.createdAt,
    updatedAt: preview.result.updatedAt,
    rowCount: rows.length,
    sizeLabel: `${rows.length.toLocaleString()} rows`,
    inputs: preview.inputTableIds,
    updatedVia: "SQL Studio subquery"
  };
}

function rewriteInlineSubqueries(sql: string, relations: InlineSubquery[]): string {
  let rewritten = sql;
  for (const relation of [...relations].sort((left, right) => right.start - left.start)) {
    rewritten = `${rewritten.slice(0, relation.start)}${relation.alias}${rewritten.slice(relation.end)}`;
  }
  return rewritten;
}

function skipWhitespace(sql: string, start: number): number {
  let cursor = start;
  while (cursor < sql.length && /\s/u.test(sql[cursor] ?? "")) cursor += 1;
  return cursor;
}

function unsupportedSubquery(): SqlStudioServiceError {
  return new SqlStudioServiceError(
    "SQL Studio cannot execute this inline subquery.",
    400,
    { code: SQL_STUDIO_QUERY_ERROR_CODES.unsupportedQueryShape }
  );
}
