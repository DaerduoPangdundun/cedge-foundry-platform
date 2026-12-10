import type { SqlStudioValue } from "#shared/sql-studio";
import type { SqlStudioServiceError } from "../support/platform_sql_studio_internal.js";

export type InvalidTemporalValue = () => SqlStudioServiceError;

export function sqlTemporalDateValue(
  value: SqlStudioValue | undefined,
  invalid: InvalidTemporalValue
): Date {
  const timestamp = typeof value === "number"
    ? value
    : typeof value === "string"
      ? /^\d{4}-\d{2}-\d{2}$/u.test(value)
        ? sqlParseDateOnly(value, invalid)
        : sqlParseTimestamp(value, invalid)
      : NaN;
  const date = new Date(timestamp);
  if (!Number.isFinite(timestamp) || Number.isNaN(date.getTime())) throw invalid();
  return date;
}

export function sqlParseDateOnly(
  value: string,
  invalid: InvalidTemporalValue
): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(value.trim());
  if (!match) throw invalid();
  return checkedUtcTimestamp(
    Number(match[1]),
    Number(match[2]),
    Number(match[3]),
    0,
    0,
    0,
    invalid
  );
}

export function sqlParseTimestamp(
  value: string,
  invalid: InvalidTemporalValue
): number {
  const trimmed = value.trim();
  const match = /^(\d{4}-\d{2}-\d{2})[T\s](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(?:[zZ]|([+-])(\d{2}):(\d{2}))?$/u.exec(trimmed);
  if (!match?.[1] || !match[2] || !match[3]) throw invalid();
  sqlParseDateOnly(match[1], invalid);
  const hour = Number(match[2]);
  const minute = Number(match[3]);
  const second = Number(match[4] ?? "0");
  const offsetHour = Number(match[6] ?? "0");
  const offsetMinute = Number(match[7] ?? "0");
  if (hour > 23 || minute > 59 || second > 59 || offsetHour > 23 || offsetMinute > 59) {
    throw invalid();
  }
  const timestamp = Date.parse(/[zZ]|[+-]\d{2}:\d{2}$/u.test(trimmed)
    ? trimmed
    : `${trimmed.replace(" ", "T")}Z`);
  return sqlValidTimestamp(timestamp, invalid);
}

export function sqlParseTemporalPattern(
  value: string,
  pattern: string,
  invalid: InvalidTemporalValue
): number {
  const tokens = [...pattern.matchAll(/yyyy|MM|dd|HH|mm|ss/gu)];
  let cursor = 0;
  let expression = "^";
  const fields: string[] = [];
  for (const token of tokens) {
    const index = token.index ?? 0;
    expression += escapeRegExp(pattern.slice(cursor, index));
    expression += token[0] === "yyyy" ? "(\\d{4})" : "(\\d{2})";
    fields.push(token[0]);
    cursor = index + token[0].length;
  }
  expression += `${escapeRegExp(pattern.slice(cursor))}$`;
  if (!fields.includes("yyyy") || !fields.includes("MM") || !fields.includes("dd")) throw invalid();
  let match: RegExpExecArray | null;
  try {
    match = new RegExp(expression, "u").exec(value.trim());
  } catch {
    throw invalid();
  }
  if (!match) throw invalid();
  const parts: Record<string, number> = {};
  fields.forEach((field, index) => {
    parts[field] = Number(match![index + 1]);
  });
  return checkedUtcTimestamp(
    parts.yyyy!,
    parts.MM!,
    parts.dd!,
    parts.HH ?? 0,
    parts.mm ?? 0,
    parts.ss ?? 0,
    invalid
  );
}

export function sqlFormatTemporal(
  value: Date,
  pattern: string,
  invalid: InvalidTemporalValue
): string {
  let unsupported = pattern.replace(/yyyy|MM|dd|HH|mm|ss/gu, "");
  unsupported = unsupported.replace(/[-/: .T]/gu, "");
  if (unsupported) throw invalid();
  const replacements: Record<string, string> = {
    yyyy: String(value.getUTCFullYear()).padStart(4, "0"),
    MM: String(value.getUTCMonth() + 1).padStart(2, "0"),
    dd: String(value.getUTCDate()).padStart(2, "0"),
    HH: String(value.getUTCHours()).padStart(2, "0"),
    mm: String(value.getUTCMinutes()).padStart(2, "0"),
    ss: String(value.getUTCSeconds()).padStart(2, "0")
  };
  return pattern.replace(/yyyy|MM|dd|HH|mm|ss/gu, (token) => replacements[token]!);
}

export function sqlTemporalStringValue(
  value: SqlStudioValue | undefined,
  invalid: InvalidTemporalValue
): string {
  if (typeof value !== "string") throw invalid();
  return value;
}

export function sqlTemporalIntegerValue(
  value: SqlStudioValue | undefined,
  invalid: InvalidTemporalValue
): number {
  const number = sqlTemporalNumericValue(value, invalid);
  if (!Number.isSafeInteger(number)) throw invalid();
  return number;
}

export function sqlTemporalNumericValue(
  value: SqlStudioValue | undefined,
  invalid: InvalidTemporalValue
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw invalid();
  return value;
}

export function sqlValidTimestamp(
  value: number,
  invalid: InvalidTemporalValue
): number {
  if (!Number.isFinite(value) || Number.isNaN(new Date(value).getTime())) throw invalid();
  return value;
}

export function sqlIsoDate(timestamp: number): string {
  return new Date(timestamp).toISOString().slice(0, 10);
}

function checkedUtcTimestamp(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  invalid: InvalidTemporalValue
): number {
  if (hour > 23 || minute > 59 || second > 59) throw invalid();
  const timestamp = Date.UTC(year, month - 1, day, hour, minute, second);
  const date = new Date(timestamp);
  if (
    date.getUTCFullYear() !== year
    || date.getUTCMonth() !== month - 1
    || date.getUTCDate() !== day
    || date.getUTCHours() !== hour
    || date.getUTCMinutes() !== minute
    || date.getUTCSeconds() !== second
  ) {
    throw invalid();
  }
  return timestamp;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}
