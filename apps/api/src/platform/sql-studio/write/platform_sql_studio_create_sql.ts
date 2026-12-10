import type {
  SqlStudioColumn,
  SqlStudioTableFormat
} from "#shared/sql-studio";
import { sqlIdentifier } from "../support/platform_sql_studio_internal.js";
import {
  SQL_WRITE_IDENTIFIER,
  sqlNormalizedWriteIdentifier,
  sqlSplitTopLevel,
  sqlUnsupportedManagedWrite,
  sqlWriteSchemaMismatch
} from "./platform_sql_studio_write_support.js";

export interface SqlCreateTableStatement {
  replace: boolean;
  targetId: string;
  targetName: string;
  targetPath?: string;
  schemaSql?: string;
  selectSql?: string;
  tableFormat: SqlStudioTableFormat;
  partitionExpressions: string[];
  tableProperties: Record<string, string>;
}

export function sqlCreateTableStatement(
  sql: string
): SqlCreateTableStatement | null {
  if (!/^\s*create\b/iu.test(sql)) return null;
  const prefix = new RegExp(
    String.raw`^\s*create\s+(or\s+replace\s+)?table\s+(${SQL_WRITE_IDENTIFIER})\s*`,
    "iu"
  ).exec(sql);
  if (!prefix?.[2]) return null;
  const rawTarget = sqlNormalizedWriteIdentifier(prefix[2]);
  const targetName = rawTarget.split("/").filter(Boolean).pop()?.trim() ?? rawTarget;
  const targetId = sqlIdentifier(targetName);
  if (!targetId) {
    throw sqlWriteSchemaMismatch("CREATE TABLE requires a valid target identifier.");
  }
  let remainder = sql.slice(prefix[0].length).trim().replace(/;$/u, "").trim();
  let schemaSql: string | undefined;
  if (remainder.startsWith("(")) {
    const closing = sqlMatchingParenthesis(remainder, 0);
    if (closing < 0) {
      throw sqlWriteSchemaMismatch("CREATE TABLE schema is not terminated.");
    }
    schemaSql = remainder.slice(1, closing).trim();
    remainder = remainder.slice(closing + 1).trim();
  }
  const asIndex = sqlTopLevelKeywordIndex(remainder, "as");
  const optionSql = asIndex < 0 ? remainder : remainder.slice(0, asIndex).trim();
  const selectSql = asIndex < 0
    ? undefined
    : remainder.slice(asIndex + 2).trim();
  if (selectSql && !/^(?:select|with)\b/iu.test(selectSql)) {
    throw sqlUnsupportedManagedWrite(
      "CREATE TABLE AS requires a SELECT query."
    );
  }
  if (!schemaSql && !selectSql) {
    throw sqlUnsupportedManagedWrite(
      "CREATE TABLE requires an explicit schema or AS SELECT."
    );
  }
  if (schemaSql && selectSql) {
    throw sqlUnsupportedManagedWrite(
      "SQL Studio does not combine an explicit CREATE schema with AS SELECT."
    );
  }
  const options = sqlCreateTableOptions(optionSql);
  return {
    replace: Boolean(prefix[1]),
    targetId,
    targetName,
    ...(rawTarget.includes("/") ? { targetPath: rawTarget } : {}),
    ...(schemaSql ? { schemaSql } : {}),
    ...(selectSql ? { selectSql } : {}),
    ...options
  };
}

export function sqlValidateCreateTablePartitions(
  expressions: string[],
  columns: SqlStudioColumn[]
): void {
  const columnIds = new Set(columns.map((column) => column.id.toLowerCase()));
  for (const expression of expressions) {
    const columnReference = sqlPartitionColumnReference(expression);
    if (!columnReference || !columnIds.has(columnReference.toLowerCase())) {
      throw sqlWriteSchemaMismatch(
        `PARTITIONED BY expression ${expression} must reference an existing column using a supported Iceberg transform.`
      );
    }
  }
}

export function sqlPartitionColumnReference(expression: string): string | null {
  const direct = new RegExp(
    String.raw`^\s*(${SQL_WRITE_IDENTIFIER})\s*$`,
    "iu"
  ).exec(expression);
  if (direct?.[1]) return sqlNormalizedWriteIdentifier(direct[1]);

  const temporal = new RegExp(
    String.raw`^\s*(?:years|months|days|hours)\s*\(\s*(${SQL_WRITE_IDENTIFIER})\s*\)\s*$`,
    "iu"
  ).exec(expression);
  if (temporal?.[1]) return sqlNormalizedWriteIdentifier(temporal[1]);

  const numeric = new RegExp(
    String.raw`^\s*(?:bucket|truncate)\s*\(\s*([1-9]\d*)\s*,\s*(${SQL_WRITE_IDENTIFIER})\s*\)\s*$`,
    "iu"
  ).exec(expression);
  return numeric?.[2] ? sqlNormalizedWriteIdentifier(numeric[2]) : null;
}

function sqlCreateTableOptions(value: string): Pick<
  SqlCreateTableStatement,
  "tableFormat" | "partitionExpressions" | "tableProperties"
> {
  let remainder = value.trim();
  let tableFormat: SqlStudioTableFormat = "iceberg";
  const using = /^using\s+([A-Za-z]+)\b/iu.exec(remainder);
  if (using?.[1]) {
    const candidate = using[1].toLowerCase();
    if (!["iceberg", "parquet", "avro"].includes(candidate)) {
      throw sqlWriteSchemaMismatch(
        `CREATE TABLE format ${using[1]} is not supported.`
      );
    }
    tableFormat = candidate as SqlStudioTableFormat;
    remainder = remainder.slice(using[0].length).trim();
  }

  let partitionExpressions: string[] = [];
  const partitionPrefix = /^partitioned\s+by\s*/iu.exec(remainder);
  if (partitionPrefix) {
    const partitionBody = remainder.slice(partitionPrefix[0].length);
    if (!partitionBody.startsWith("(")) {
      throw sqlWriteSchemaMismatch("PARTITIONED BY requires parentheses.");
    }
    const closing = sqlMatchingParenthesis(partitionBody, 0);
    if (closing < 0) {
      throw sqlWriteSchemaMismatch("PARTITIONED BY is not terminated.");
    }
    partitionExpressions = sqlSplitTopLevel(
      partitionBody.slice(1, closing),
      ","
    );
    if (!partitionExpressions.length || partitionExpressions.length > 32) {
      throw sqlWriteSchemaMismatch(
        "PARTITIONED BY requires between 1 and 32 expressions."
      );
    }
    remainder = partitionBody.slice(closing + 1).trim();
  }

  let tableProperties: Record<string, string> = {};
  const propertiesPrefix = /^tblproperties\s*/iu.exec(remainder);
  if (propertiesPrefix) {
    const propertiesBody = remainder.slice(propertiesPrefix[0].length);
    if (!propertiesBody.startsWith("(")) {
      throw sqlWriteSchemaMismatch("TBLPROPERTIES requires parentheses.");
    }
    const closing = sqlMatchingParenthesis(propertiesBody, 0);
    if (closing < 0) {
      throw sqlWriteSchemaMismatch("TBLPROPERTIES is not terminated.");
    }
    tableProperties = sqlTableProperties(
      propertiesBody.slice(1, closing)
    );
    remainder = propertiesBody.slice(closing + 1).trim();
  }
  if (remainder) {
    throw sqlUnsupportedManagedWrite(
      `Unsupported CREATE TABLE options: ${remainder}`
    );
  }
  if (
    tableFormat !== "iceberg"
    && (partitionExpressions.length || Object.keys(tableProperties).length)
  ) {
    throw sqlWriteSchemaMismatch(
      "PARTITIONED BY and TBLPROPERTIES require an Iceberg table."
    );
  }
  return { tableFormat, partitionExpressions, tableProperties };
}

export function sqlTableProperties(value: string): Record<string, string> {
  const items = sqlSplitTopLevel(value, ",");
  if (!items.length || items.length > 64) {
    throw sqlWriteSchemaMismatch(
      "TBLPROPERTIES requires between 1 and 64 entries."
    );
  }
  const entries = items.map((item) => {
    const match = /^\s*'((?:''|[^'])+)'\s*=\s*'((?:''|[^'])*)'\s*$/u.exec(item);
    if (!match?.[1] || match[2] === undefined) {
      throw sqlWriteSchemaMismatch(
        `Invalid TBLPROPERTIES entry: ${item.trim()}`
      );
    }
    return [
      match[1].replace(/''/gu, "'"),
      match[2].replace(/''/gu, "'")
    ] as const;
  });
  if (new Set(entries.map(([key]) => key)).size !== entries.length) {
    throw sqlWriteSchemaMismatch("TBLPROPERTIES keys must be unique.");
  }
  return Object.fromEntries(entries);
}

function sqlMatchingParenthesis(value: string, openIndex: number): number {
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

function sqlTopLevelKeywordIndex(value: string, keyword: string): number {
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
    else if (current === "(") depth += 1;
    else if (current === ")") depth -= 1;
    if (
      depth === 0
      && value.slice(index, index + keyword.length).toLowerCase() === keyword
      && (index === 0 || !/[\w$]/u.test(value[index - 1]!))
      && !/[\w$]/u.test(value[index + keyword.length] ?? "")
    ) return index;
  }
  return -1;
}
