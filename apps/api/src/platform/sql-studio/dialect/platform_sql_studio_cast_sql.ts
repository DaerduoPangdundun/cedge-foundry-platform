import type { SqlStudioColumnType, SqlStudioValue } from "#shared/sql-studio";
import { SqlStudioServiceError } from "../support/platform_sql_studio_internal.js";

type InvalidCastExpression = () => SqlStudioServiceError;
type SqlCastValue = SqlStudioValue;

export interface SqlCastExpression<T> {
  operand: T;
  targetType: SqlStudioColumnType;
  tryCast: boolean;
}

export function sqlParseCastExpression<T>(
  value: string,
  parseOperand: (operand: string) => T,
  invalid: InvalidCastExpression
): SqlCastExpression<T> | null {
  const match = /^(try_cast|cast)\s*\(([\s\S]*)\)$/iu.exec(value.trim());
  if (!match?.[1] || match[2] === undefined) return null;
  const split = splitCastOperandAndType(match[2], invalid);
  return {
    operand: parseOperand(split.operand),
    targetType: sqlCastTargetType(split.type, invalid),
    tryCast: /^try_cast$/iu.test(match[1])
  };
}

export function sqlEvaluateCast(
  value: SqlCastValue,
  sourceType: SqlStudioColumnType,
  targetType: SqlStudioColumnType,
  tryCast: boolean,
  invalid: InvalidCastExpression
): SqlCastValue {
  if (value === null) return null;
  try {
    return castValue(value, sourceType, targetType, invalid);
  } catch (error) {
    if (tryCast && error instanceof SqlStudioServiceError) return null;
    throw error;
  }
}

function castValue(
  value: Exclude<SqlCastValue, null>,
  sourceType: SqlStudioColumnType,
  targetType: SqlStudioColumnType,
  invalid: InvalidCastExpression
): Exclude<SqlCastValue, null> {
  if (targetType === "string") {
    if (sourceType === "timestamp" && typeof value === "number") {
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) throw invalid();
      return date.toISOString().replace("T", " ").replace(/Z$/u, "");
    }
    return typeof value === "object" ? JSON.stringify(value) : String(value);
  }
  if (targetType === "boolean") {
    if (typeof value === "boolean") return value;
    if (typeof value === "number") {
      if (!Number.isFinite(value)) throw invalid();
      return value !== 0;
    }
    if (typeof value !== "string") throw invalid();
    if (/^true$/iu.test(value.trim())) return true;
    if (/^false$/iu.test(value.trim())) return false;
    throw invalid();
  }
  if (targetType === "long") {
    const number = numericCastValue(value, invalid);
    const integer = Math.trunc(number);
    if (!Number.isSafeInteger(integer)) throw invalid();
    return integer;
  }
  if (targetType === "double") {
    return numericCastValue(value, invalid);
  }
  if (targetType === "date") {
    if (sourceType === "date" && typeof value === "string") return value;
    if (sourceType === "timestamp" && typeof value === "number") {
      return isoDate(value, invalid);
    }
    if (typeof value !== "string") throw invalid();
    const timestamp = Date.parse(value.trim());
    if (!Number.isFinite(timestamp)) throw invalid();
    return isoDate(timestamp, invalid);
  }
  if (targetType === "timestamp") {
    if (typeof value === "number") {
      if (!Number.isFinite(value)) throw invalid();
      return value;
    }
    if (typeof value !== "string") throw invalid();
    const timestamp = Date.parse(value.trim());
    if (!Number.isFinite(timestamp)) throw invalid();
    return timestamp;
  }
  throw invalid();
}

function numericCastValue(
  value: Exclude<SqlCastValue, null>,
  invalid: InvalidCastExpression
): number {
  const number = typeof value === "number"
    ? value
    : typeof value === "boolean"
      ? value ? 1 : 0
      : typeof value === "string" ? Number(value.trim()) : Number.NaN;
  if (!Number.isFinite(number) || (typeof value === "string" && !value.trim())) throw invalid();
  return number;
}

function isoDate(timestamp: number, invalid: InvalidCastExpression): string {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) throw invalid();
  return date.toISOString().slice(0, 10);
}

function sqlCastTargetType(
  value: string,
  invalid: InvalidCastExpression
): SqlStudioColumnType {
  const normalized = value.trim().toLowerCase();
  if (["boolean", "bool"].includes(normalized)) return "boolean";
  if (["string", "varchar", "char"].includes(normalized)) return "string";
  if (["byte", "tinyint", "short", "smallint", "int", "integer", "bigint", "long"].includes(normalized)) {
    return "long";
  }
  if (["float", "real", "double"].includes(normalized)) return "double";
  if (normalized === "date") return "date";
  if (normalized === "timestamp") return "timestamp";
  throw invalid();
}

function splitCastOperandAndType(
  value: string,
  invalid: InvalidCastExpression
): { operand: string; type: string } {
  let depth = 0;
  let quote: "'" | "\"" | "`" | "]" | null = null;
  for (let index = 0; index < value.length;) {
    const character = value[index] ?? "";
    if (quote) {
      if (quote === "]" ? character === "]" : character === quote) {
        if ((quote === "'" || quote === "\"") && value[index + 1] === character) {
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
    else if (character === ")") {
      depth -= 1;
      if (depth < 0) throw invalid();
    }
    const keyword = depth === 0 ? /^as\b/iu.exec(value.slice(index))?.[0] : null;
    if (keyword && (index === 0 || /\s/u.test(value[index - 1] ?? ""))) {
      const operand = value.slice(0, index).trim();
      const type = value.slice(index + keyword.length).trim();
      if (!operand || !type || quote || depth !== 0) throw invalid();
      return { operand, type };
    }
    index += 1;
  }
  throw invalid();
}
