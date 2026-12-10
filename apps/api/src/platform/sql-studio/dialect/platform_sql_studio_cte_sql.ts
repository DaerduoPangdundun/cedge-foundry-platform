import type {
  SqlStudioColumn,
  SqlStudioTable
} from "#shared/sql-studio";
import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import {
  sqlIdentifier,
  SqlStudioServiceError
} from "../support/platform_sql_studio_internal.js";

export interface SqlStudioDataQueryPreview {
  primaryTable: SqlStudioTable;
  result: SqlStudioTable;
  inputTableIds: string[];
  isStandalone?: boolean;
}

export type SqlStudioDataQueryExecutor = (
  tables: SqlStudioTable[],
  sql: string,
  rowLimit: number | undefined
) => SqlStudioDataQueryPreview;

interface SqlCteDefinition {
  name: string;
  columnAliases: string[];
  selectSql: string;
}

interface ParsedSqlCtes {
  definitions: SqlCteDefinition[];
  querySql: string;
}

const MAX_CTE_COUNT = 16;

/** Return the actual native CTE parse tree's SELECT leaves for read-only admission. */
export function sqlCteReadQueries(sql: string, depth = 0): string[] {
  if (depth > MAX_CTE_COUNT) throw unsupportedCte();
  const parsed = parseSqlCtes(sql);
  return parsed ? [...parsed.definitions.flatMap(definition => sqlCteReadQueries(definition.selectSql, depth + 1)), parsed.querySql] : [sql];
}

export function sqlCteMainQuery(sql: string): string {
  return parseSqlCtes(sql)?.querySql ?? sql;
}

export function sqlCtePreviewTable(
  tables: SqlStudioTable[],
  sql: string,
  rowLimit: number | undefined,
  execute: SqlStudioDataQueryExecutor
): SqlStudioDataQueryPreview | null {
  const parsed = parseSqlCtes(sql);
  if (!parsed) return null;

  let scopedTables = [...tables];
  const virtualTableIds = new Set<string>();
  for (const definition of parsed.definitions) {
    if (virtualTableIds.has(definition.name)) throw unsupportedCte();
    const preview = execute(scopedTables, definition.selectSql, undefined);
    const virtualTable = cteVirtualTable(definition, preview);
    virtualTableIds.add(virtualTable.id);
    scopedTables = [
      virtualTable,
      ...scopedTables.filter((table) => table.id !== virtualTable.id && table.name !== virtualTable.name)
    ];
  }

  const preview = execute(scopedTables, parsed.querySql, rowLimit);
  return {
    ...preview,
    primaryTable: tables.find((table) => table.id === preview.inputTableIds[0]) ?? preview.primaryTable,
    result: {
      ...preview.result,
      inputs: preview.inputTableIds
    }
  };
}

function parseSqlCtes(sql: string): ParsedSqlCtes | null {
  const withMatch = /^\s*with\b/iu.exec(sql);
  if (!withMatch) return null;
  let cursor = withMatch[0].length;
  cursor = skipWhitespace(sql, cursor);
  if (/^recursive\b/iu.test(sql.slice(cursor))) throw unsupportedCte();

  const definitions: SqlCteDefinition[] = [];
  while (cursor < sql.length) {
    const identifier = readIdentifier(sql, cursor);
    if (!identifier) throw unsupportedCte();
    cursor = skipWhitespace(sql, identifier.end);

    let columnAliases: string[] = [];
    if (sql[cursor] === "(") {
      const aliases = readBalancedParentheses(sql, cursor);
      columnAliases = parseColumnAliases(aliases.content);
      cursor = skipWhitespace(sql, aliases.end);
    }

    const asMatch = /^as\b/iu.exec(sql.slice(cursor));
    if (!asMatch) throw unsupportedCte();
    cursor = skipWhitespace(sql, cursor + asMatch[0].length);
    if (sql[cursor] !== "(") throw unsupportedCte();
    const select = readBalancedParentheses(sql, cursor);
    const selectSql = select.content.trim();
    if (!/^(?:select|with)\b/iu.test(selectSql)) throw unsupportedCte();
    definitions.push({
      name: identifier.value,
      columnAliases,
      selectSql
    });
    if (definitions.length > MAX_CTE_COUNT) throw unsupportedCte();

    cursor = skipWhitespace(sql, select.end);
    if (sql[cursor] !== ",") break;
    cursor = skipWhitespace(sql, cursor + 1);
  }

  const querySql = sql.slice(cursor).trim();
  if (!definitions.length || !/^select\b/iu.test(querySql)) throw unsupportedCte();
  return { definitions, querySql };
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
        if (quote !== "]" && next === quote) {
          index += 1;
        } else {
          quote = null;
        }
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
  throw unsupportedCte();
}

function parseColumnAliases(value: string): string[] {
  const aliases = value.split(",").map((rawAlias) => {
    const identifier = readIdentifier(rawAlias.trim(), 0);
    return identifier?.end === rawAlias.trim().length ? identifier.value : null;
  });
  if (!aliases.length || aliases.some((alias) => !alias)) throw unsupportedCte();
  if (new Set(aliases).size !== aliases.length) throw unsupportedCte();
  return aliases as string[];
}

function cteVirtualTable(
  definition: SqlCteDefinition,
  preview: SqlStudioDataQueryPreview
): SqlStudioTable {
  if (definition.columnAliases.length && definition.columnAliases.length !== preview.result.columns.length) {
    throw unsupportedCte();
  }
  const columns = definition.columnAliases.length
    ? preview.result.columns.map((column, index) => ({
      ...column,
      id: definition.columnAliases[index]!,
      label: definition.columnAliases[index]!
    }))
    : preview.result.columns.map((column) => ({ ...column }));
  const rows = definition.columnAliases.length
    ? preview.result.rows.map((row) => Object.fromEntries(preview.result.columns.map((column, index) => [
      definition.columnAliases[index]!,
      row[column.id] ?? null
    ])))
    : preview.result.rows.map((row) => ({ ...row }));
  return {
    id: definition.name,
    name: definition.name,
    path: `sql-studio://cte/${definition.name}`,
    folder: "raw_data",
    rid: `ri.foundry.sql-studio.cte.${definition.name}`,
    columns: columns as SqlStudioColumn[],
    rows,
    createdAt: preview.result.createdAt,
    updatedAt: preview.result.updatedAt,
    rowCount: rows.length,
    sizeLabel: `${rows.length.toLocaleString()} rows`,
    inputs: preview.inputTableIds,
    updatedVia: "SQL Studio CTE"
  };
}

function skipWhitespace(sql: string, start: number): number {
  let cursor = start;
  while (cursor < sql.length && /\s/u.test(sql[cursor] ?? "")) cursor += 1;
  return cursor;
}

function unsupportedCte(): SqlStudioServiceError {
  return new SqlStudioServiceError(
    "SQL Studio cannot execute this WITH clause.",
    400,
    { code: SQL_STUDIO_QUERY_ERROR_CODES.unsupportedQueryShape }
  );
}
