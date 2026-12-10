import type { SqlStudioColumn, SqlStudioTable, SqlStudioValue } from "#shared/sql-studio";
import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import {
  sqlIdentifier,
  SqlStudioServiceError
} from "../support/platform_sql_studio_internal.js";

export type SqlFilterValue = SqlStudioValue;
export type SqlPredicateResult = boolean | null;
export type SqlFilterOperandResolver = (operand: string) => SqlFilterValue;
export type SqlCompiledBooleanPredicate = (resolve: SqlFilterOperandResolver) => SqlPredicateResult;

type InvalidFilter = () => SqlStudioServiceError;

export function sqlWherePredicate(
  sql: string,
  table: SqlStudioTable
): (row: Record<string, SqlFilterValue>) => boolean {
  const clause = sqlWhereClause(sql);
  if (!clause) return () => true;
  const predicate = sqlCompileBooleanExpression(clause);
  return (row) => predicate((operand) => sqlTableFilterOperandValue(operand, table, row)) === true;
}

export function sqlWhereClause(
  sql: string,
  stops = ["group\\s+by", "having", "window", "order\\s+by", "limit", "offset"]
): string | null {
  const stopExpression = stops.join("|");
  const match = new RegExp(
    `\\bwhere\\s+([\\s\\S]+?)(?=\\s+\\b(?:${stopExpression})\\b|;?\\s*$)`,
    "iu"
  ).exec(sql);
  return match?.[1]?.trim().replace(/;$/u, "").trim() || null;
}

export function sqlCompileBooleanExpression(
  clause: string,
  invalid: InvalidFilter = unsupportedSqlFilter
): SqlCompiledBooleanPredicate {
  const normalized = stripOuterParentheses(clause.trim(), invalid);
  if (!normalized) throw invalid();

  const orTerms = splitLogicalExpression(normalized, "or", invalid);
  if (orTerms.length > 1) {
    const predicates = orTerms.map((term) => sqlCompileBooleanExpression(term, invalid));
    return (resolve) => sqlOr(predicates.map((predicate) => predicate(resolve)));
  }

  const andTerms = splitLogicalExpression(normalized, "and", invalid);
  if (andTerms.length > 1) {
    const predicates = andTerms.map((term) => sqlCompileBooleanExpression(term, invalid));
    return (resolve) => sqlAnd(predicates.map((predicate) => predicate(resolve)));
  }

  const not = /^not\b\s+([\s\S]+)$/iu.exec(normalized);
  if (not?.[1]) {
    const predicate = sqlCompileBooleanExpression(not[1], invalid);
    return (resolve) => sqlNot(predicate(resolve));
  }

  return compileAtomicPredicate(normalized, invalid);
}

export function sqlFilterLiteralOrUndefined(value: string): SqlFilterValue | undefined {
  const trimmed = value.trim();
  if (/^null$/iu.test(trimmed)) return null;
  if (/^true$/iu.test(trimmed)) return true;
  if (/^false$/iu.test(trimmed)) return false;
  if (/^-?(?:\d+\.?\d*|\.\d+)$/u.test(trimmed)) return Number(trimmed);
  const quoted = /^(['"])([\s\S]*)\1$/u.exec(trimmed);
  if (quoted?.[2] !== undefined) {
    return quoted[2].replace(quoted[1] === "'" ? /''/gu : /""/gu, quoted[1]);
  }
  return undefined;
}

export function sqlLooksLikeBooleanExpression(value: string): boolean {
  let normalized: string;
  try {
    normalized = stripOuterParentheses(value.trim(), unsupportedSqlFilter);
  } catch {
    return false;
  }
  let depth = 0;
  let quote: "'" | "\"" | "`" | "]" | null = null;
  for (let index = 0; index < normalized.length;) {
    const character = normalized[index] ?? "";
    if (quote) {
      if (quote === "]" ? character === "]" : character === quote) {
        if ((quote === "'" || quote === "\"") && normalized[index + 1] === character) {
          index += 2;
          continue;
        }
        quote = null;
      }
      index += 1;
      continue;
    }
    if (character === "'" || character === "\"" || character === "`") {
      quote = character;
      index += 1;
      continue;
    }
    if (character === "[") {
      quote = "]";
      index += 1;
      continue;
    }
    if (character === "(") depth += 1;
    else if (character === ")") depth -= 1;
    else if (depth === 0 && "<>=!".includes(character)) return true;

    const word = depth === 0
      ? /^[A-Za-z_][A-Za-z_0-9]*/u.exec(normalized.slice(index))?.[0]?.toLowerCase()
      : null;
    if (word && ["and", "or", "not", "in", "between", "like", "is"].includes(word)) return true;
    index += word?.length ?? 1;
  }
  return false;
}

function compileAtomicPredicate(
  condition: string,
  invalid: InvalidFilter
): SqlCompiledBooleanPredicate {
  const isBoolean = /^(.+?)\s+is\s+(not\s+)?(true|false)$/iu.exec(condition);
  if (isBoolean?.[1] && isBoolean[3]) {
    const expected = /^true$/iu.test(isBoolean[3]);
    return (resolve) => {
      const value = resolve(isBoolean[1]!);
      const matches = value === expected;
      return isBoolean[2] ? !matches : matches;
    };
  }

  const isNull = /^(.+?)\s+is\s+(not\s+)?null$/iu.exec(condition);
  if (isNull?.[1]) {
    return (resolve) => isNull[2]
      ? resolve(isNull[1]!) !== null
      : resolve(isNull[1]!) === null;
  }

  const between = /^(.+?)\s+(not\s+)?between\s+(.+?)\s+and\s+(.+)$/iu.exec(condition);
  if (between?.[1] && between[3] && between[4]) {
    return (resolve) => {
      const value = resolve(between[1]!);
      const lower = resolve(between[3]!);
      const upper = resolve(between[4]!);
      if (value === null || lower === null || upper === null) return null;
      const matches = sqlAnd([
        compareValues(value, ">=", lower),
        compareValues(value, "<=", upper)
      ]);
      return between[2] ? sqlNot(matches) : matches;
    };
  }

  const inList = /^(.+?)\s+(not\s+)?in\s*\(([\s\S]*)\)$/iu.exec(condition);
  if (inList?.[1] && inList[3] !== undefined) {
    const operands = splitSqlList(inList[3], invalid);
    if (!operands.length) throw invalid();
    return (resolve) => {
      const value = resolve(inList[1]!);
      const candidates = operands.map(resolve);
      if (value === null) return null;
      const matches = candidates.some((candidate) =>
        candidate !== null && compareValues(value, "=", candidate) === true
      );
      const result: SqlPredicateResult = matches
        ? true
        : candidates.includes(null) ? null : false;
      return inList[2] ? sqlNot(result) : result;
    };
  }

  const like = /^(.+?)\s+(not\s+)?like\s+(.+)$/iu.exec(condition);
  if (like?.[1] && like[3]) {
    return (resolve) => {
      const value = resolve(like[1]!);
      const pattern = resolve(like[3]!);
      if (value === null || pattern === null) return null;
      if (typeof pattern !== "string") throw invalid();
      const expression = likeExpression(pattern);
      const matches = expression.test(String(value));
      return like[2] ? !matches : matches;
    };
  }

  const comparison = /^(.+?)\s*(>=|<=|!=|<>|=|>|<)\s*(.+)$/u.exec(condition);
  if (comparison?.[1] && comparison[2] && comparison[3]) {
    return (resolve) => compareValues(
      resolve(comparison[1]!),
      comparison[2]!,
      resolve(comparison[3]!)
    );
  }

  if (!/^(?:[`"\[]?[A-Za-z_$][\w$]*[`"\]]?\.)?[`"\[]?[A-Za-z_$][\w$]*[`"\]]?$|^(?:true|false)$/iu.test(condition)) {
    throw invalid();
  }
  return (resolve) => {
    const value = resolve(condition);
    if (value === null || typeof value === "boolean") return value;
    throw invalid();
  };
}

export function sqlTableFilterOperandValue(
  operand: string,
  table: SqlStudioTable,
  row: Record<string, SqlFilterValue>
): SqlFilterValue {
  const literal = sqlFilterLiteralOrUndefined(operand);
  if (literal !== undefined) return literal;
  const column = sqlDatasetColumn(operand, table);
  return row[column.id] ?? null;
}

function sqlDatasetColumn(value: string, table: SqlStudioTable): SqlStudioColumn {
  const normalized = value.trim().replace(/[`"\[\]]/gu, "");
  const id = sqlIdentifier(normalized.split(".").at(-1) ?? "");
  if (!id) throw unsupportedSqlFilter();
  const column = table.columns.find((candidate) =>
    candidate.id === id || sqlIdentifier(candidate.label) === id
  );
  if (!column) {
    throw new SqlStudioServiceError(
      `Unknown SQL filter field: ${id || value.trim()}`,
      400,
      { code: SQL_STUDIO_QUERY_ERROR_CODES.unknownField, field: id || value.trim() }
    );
  }
  return column;
}

function splitLogicalExpression(
  value: string,
  keyword: "and" | "or",
  invalid: InvalidFilter
): string[] {
  const parts: string[] = [];
  let start = 0;
  let depth = 0;
  let quote: "'" | "\"" | "`" | "]" | null = null;
  let betweenPending = false;

  for (let index = 0; index < value.length; index += 1) {
    const character = value[index] ?? "";
    if (quote) {
      if (quote === "]" ? character === "]" : character === quote) {
        if ((quote === "'" || quote === "\"") && value[index + 1] === character) {
          index += 1;
        } else {
          quote = null;
        }
      }
      continue;
    }
    if (character === "'" || character === "\"" || character === "`") {
      quote = character;
      continue;
    }
    if (character === "[") {
      quote = "]";
      continue;
    }
    if (character === "(") {
      depth += 1;
      continue;
    }
    if (character === ")") {
      depth -= 1;
      if (depth < 0) throw invalid();
      continue;
    }
    if (depth !== 0 || !isWordBoundary(value[index - 1])) continue;
    const word = /^[A-Za-z]+/u.exec(value.slice(index))?.[0]?.toLowerCase();
    if (!word || !isWordBoundary(value[index + word.length])) continue;
    if (keyword === "and" && word === "between") {
      betweenPending = true;
      index += word.length - 1;
      continue;
    }
    if (word !== keyword) continue;
    if (keyword === "and" && betweenPending) {
      betweenPending = false;
      index += word.length - 1;
      continue;
    }
    const part = value.slice(start, index).trim();
    if (!part) throw invalid();
    parts.push(part);
    start = index + word.length;
    index += word.length - 1;
  }
  if (quote || depth !== 0) throw invalid();
  const remainder = value.slice(start).trim();
  if (!remainder) throw invalid();
  parts.push(remainder);
  return parts;
}

function stripOuterParentheses(value: string, invalid: InvalidFilter): string {
  let current = value;
  while (current.startsWith("(")) {
    const closing = matchingClosingParenthesis(current, invalid);
    if (closing !== current.length - 1) break;
    current = current.slice(1, -1).trim();
  }
  matchingClosingParenthesis(current, invalid, false);
  return current;
}

function matchingClosingParenthesis(
  value: string,
  invalid: InvalidFilter,
  returnFirst = true
): number {
  let depth = 0;
  let firstClosing = -1;
  let quote: "'" | "\"" | "`" | "]" | null = null;
  for (let index = 0; index < value.length; index += 1) {
    const character = value[index] ?? "";
    if (quote) {
      if (quote === "]" ? character === "]" : character === quote) {
        if ((quote === "'" || quote === "\"") && value[index + 1] === character) index += 1;
        else quote = null;
      }
      continue;
    }
    if (character === "'" || character === "\"" || character === "`") quote = character;
    else if (character === "[") quote = "]";
    else if (character === "(") depth += 1;
    else if (character === ")") {
      depth -= 1;
      if (depth < 0) throw invalid();
      if (depth === 0 && firstClosing < 0) firstClosing = index;
    }
  }
  if (quote || depth !== 0) throw invalid();
  return returnFirst ? firstClosing : -1;
}

function splitSqlList(value: string, invalid: InvalidFilter): string[] {
  const items: string[] = [];
  let start = 0;
  let quote: "'" | "\"" | null = null;
  for (let index = 0; index < value.length; index += 1) {
    const character = value[index] ?? "";
    if (quote) {
      if (character === quote) {
        if (value[index + 1] === quote) index += 1;
        else quote = null;
      }
      continue;
    }
    if (character === "'" || character === "\"") quote = character;
    else if (character === ",") {
      const item = value.slice(start, index).trim();
      if (!item) throw invalid();
      items.push(item);
      start = index + 1;
    }
  }
  if (quote) throw invalid();
  const remainder = value.slice(start).trim();
  if (remainder) items.push(remainder);
  else if (items.length) throw invalid();
  return items;
}

function compareValues(
  left: SqlFilterValue,
  operator: string,
  right: SqlFilterValue
): SqlPredicateResult {
  if (left === null || right === null) return null;
  const numeric = typeof left === "number" && typeof right === "number";
  const a: string | number = numeric ? left : String(left);
  const b: string | number = numeric ? right : String(right);
  if (operator === "=") return a === b;
  if (operator === "!=" || operator === "<>") return a !== b;
  if (operator === ">") return a > b;
  if (operator === ">=") return a >= b;
  if (operator === "<") return a < b;
  return a <= b;
}

function sqlAnd(values: SqlPredicateResult[]): SqlPredicateResult {
  if (values.includes(false)) return false;
  return values.includes(null) ? null : true;
}

function sqlOr(values: SqlPredicateResult[]): SqlPredicateResult {
  if (values.includes(true)) return true;
  return values.includes(null) ? null : false;
}

function sqlNot(value: SqlPredicateResult): SqlPredicateResult {
  return value === null ? null : !value;
}

function likeExpression(pattern: string): RegExp {
  const escaped = pattern
    .split(/([%_])/u)
    .map((part) => part === "%" ? ".*" : part === "_" ? "." : escapeRegExp(part))
    .join("");
  return new RegExp(`^${escaped}$`, "iu");
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

function isWordBoundary(value: string | undefined): boolean {
  return !value || !/[\w$]/u.test(value);
}

function unsupportedSqlFilter(): SqlStudioServiceError {
  return new SqlStudioServiceError(
    "SQL Studio preview cannot execute this WHERE clause.",
    400,
    { code: SQL_STUDIO_QUERY_ERROR_CODES.unsupportedFilter }
  );
}
