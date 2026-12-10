import type {
  SqlStudioColumnType,
  SqlStudioValue
} from "#shared/sql-studio";
import type { SqlStudioServiceError } from "../support/platform_sql_studio_internal.js";
import {
  sqlFormatTemporal,
  sqlIsoDate,
  sqlParseTemporalPattern,
  sqlTemporalDateValue,
  sqlTemporalIntegerValue,
  sqlTemporalNumericValue,
  sqlTemporalStringValue,
  sqlValidTimestamp
} from "./platform_sql_studio_temporal_values.js";

type InvalidCalendarExpression = () => SqlStudioServiceError;

export type SqlCalendarFunctionName =
  | "add_months"
  | "dayofweek"
  | "weekday"
  | "dayofyear"
  | "weekofyear"
  | "from_unixtime"
  | "unix_timestamp"
  | "trunc"
  | "from_utc_timestamp"
  | "to_utc_timestamp"
  | "last_day"
  | "next_day"
  | "months_between";

const CALENDAR_FUNCTIONS = new Set<SqlCalendarFunctionName>([
  "add_months",
  "dayofweek",
  "weekday",
  "dayofyear",
  "weekofyear",
  "from_unixtime",
  "unix_timestamp",
  "trunc",
  "from_utc_timestamp",
  "to_utc_timestamp",
  "last_day",
  "next_day",
  "months_between"
]);

const WEEKDAYS = new Map<string, number>([
  ["su", 0],
  ["sun", 0],
  ["sunday", 0],
  ["mo", 1],
  ["mon", 1],
  ["monday", 1],
  ["tu", 2],
  ["tue", 2],
  ["tuesday", 2],
  ["we", 3],
  ["wed", 3],
  ["wednesday", 3],
  ["th", 4],
  ["thu", 4],
  ["thursday", 4],
  ["fr", 5],
  ["fri", 5],
  ["friday", 5],
  ["sa", 6],
  ["sat", 6],
  ["saturday", 6]
]);

export function sqlCalendarFunctionName(value: string): SqlCalendarFunctionName | null {
  const normalized = value.toLowerCase() as SqlCalendarFunctionName;
  return CALENDAR_FUNCTIONS.has(normalized) ? normalized : null;
}

export function sqlEvaluateCalendarFunction(
  name: SqlCalendarFunctionName,
  values: SqlStudioValue[],
  invalid: InvalidCalendarExpression,
  evaluationTimestampMs: number
): SqlStudioValue {
  if (name === "unix_timestamp" && values.length === 0) {
    return Math.trunc(sqlValidTimestamp(evaluationTimestampMs, invalid) / 1_000);
  }
  if (values.some((value) => value === null)) return null;

  if (name === "add_months") {
    return sqlIsoDate(addMonths(
      sqlTemporalDateValue(values[0], invalid),
      sqlTemporalIntegerValue(values[1], invalid)
    ).getTime());
  }
  if (["dayofweek", "weekday", "dayofyear", "weekofyear"].includes(name)) {
    return calendarPart(name, sqlTemporalDateValue(values[0], invalid));
  }
  if (name === "from_unixtime") {
    const timestamp = sqlValidTimestamp(
      sqlTemporalNumericValue(values[0], invalid) * 1_000,
      invalid
    );
    const pattern = values.length === 2
      ? sqlTemporalStringValue(values[1], invalid)
      : "yyyy-MM-dd HH:mm:ss";
    return sqlFormatTemporal(new Date(timestamp), pattern, invalid);
  }
  if (name === "unix_timestamp") {
    const timestamp = values.length === 2
      ? sqlParseTemporalPattern(
        sqlTemporalStringValue(values[0], invalid),
        sqlTemporalStringValue(values[1], invalid),
        invalid
      )
      : sqlTemporalDateValue(values[0], invalid).getTime();
    return Math.trunc(timestamp / 1_000);
  }
  if (name === "trunc") {
    return sqlIsoDate(truncateDate(
      sqlTemporalDateValue(values[0], invalid),
      sqlTemporalStringValue(values[1], invalid),
      invalid
    ).getTime());
  }
  if (name === "from_utc_timestamp" || name === "to_utc_timestamp") {
    const timestamp = sqlTemporalDateValue(values[0], invalid).getTime();
    const zone = sqlTemporalStringValue(values[1], invalid);
    return name === "from_utc_timestamp"
      ? sqlValidTimestamp(timestamp + timeZoneOffsetMs(timestamp, zone, invalid), invalid)
      : wallClockToUtc(timestamp, zone, invalid);
  }
  if (name === "last_day") {
    const date = sqlTemporalDateValue(values[0], invalid);
    return sqlIsoDate(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0));
  }
  if (name === "next_day") {
    return sqlIsoDate(nextWeekday(
      sqlTemporalDateValue(values[0], invalid),
      sqlTemporalStringValue(values[1], invalid),
      invalid
    ).getTime());
  }
  if (name === "months_between") {
    const result = monthsBetween(
      sqlTemporalDateValue(values[0], invalid),
      sqlTemporalDateValue(values[1], invalid)
    );
    const roundOff = values.length < 3 || booleanValue(values[2], invalid);
    return roundOff ? Math.round(result * 100_000_000) / 100_000_000 : result;
  }
  throw invalid();
}

export function sqlCalendarFunctionType(
  name: SqlCalendarFunctionName
): SqlStudioColumnType {
  if (["add_months", "trunc", "last_day", "next_day"].includes(name)) return "date";
  if (["from_utc_timestamp", "to_utc_timestamp"].includes(name)) return "timestamp";
  if (name === "from_unixtime") return "string";
  if (name === "months_between") return "double";
  return "long";
}

export function sqlValidateCalendarFunctionArguments(
  name: SqlCalendarFunctionName,
  argumentTypes: SqlStudioColumnType[],
  nullArguments: boolean[],
  invalid: InvalidCalendarExpression
): void {
  const count = argumentTypes.length;
  if (name === "unix_timestamp" && count === 0) return;
  if (name === "from_unixtime" || name === "unix_timestamp") {
    if (count < 1 || count > 2) throw invalid();
    if (name === "from_unixtime") {
      if (!accepts(0, argumentTypes, nullArguments, isNumericType)
        || (count === 2 && !accepts(1, argumentTypes, nullArguments, (type) => type === "string"))) {
        throw invalid();
      }
    } else if (
      !accepts(0, argumentTypes, nullArguments, count === 1
        ? isTemporalOrStringType
        : (type) => type === "string")
      || (count === 2 && !accepts(1, argumentTypes, nullArguments, (type) => type === "string"))
    ) {
      throw invalid();
    }
    return;
  }
  if (name === "months_between") {
    if (count < 2 || count > 3
      || !accepts(0, argumentTypes, nullArguments, isTemporalOrStringType)
      || !accepts(1, argumentTypes, nullArguments, isTemporalOrStringType)
      || (count === 3 && !accepts(2, argumentTypes, nullArguments, (type) => type === "boolean"))) {
      throw invalid();
    }
    return;
  }
  const expected = ["dayofweek", "weekday", "dayofyear", "weekofyear", "last_day"].includes(name)
    ? 1
    : 2;
  if (count !== expected || !accepts(0, argumentTypes, nullArguments, isTemporalType)) {
    throw invalid();
  }
  if (expected === 1) return;
  if (name === "add_months") {
    if (!accepts(1, argumentTypes, nullArguments, isNumericType)) throw invalid();
  } else if (!accepts(1, argumentTypes, nullArguments, (type) => type === "string")) {
    throw invalid();
  }
}

function addMonths(date: Date, amount: number): Date {
  const originalDay = date.getUTCDate();
  const originalLastDay = daysInMonth(date.getUTCFullYear(), date.getUTCMonth());
  const firstOfTarget = new Date(date.getTime());
  firstOfTarget.setUTCDate(1);
  firstOfTarget.setUTCMonth(firstOfTarget.getUTCMonth() + amount);
  const targetLastDay = daysInMonth(firstOfTarget.getUTCFullYear(), firstOfTarget.getUTCMonth());
  firstOfTarget.setUTCDate(originalDay === originalLastDay
    ? targetLastDay
    : Math.min(originalDay, targetLastDay));
  return firstOfTarget;
}

function calendarPart(name: SqlCalendarFunctionName, date: Date): number {
  if (name === "dayofweek") return date.getUTCDay() + 1;
  if (name === "weekday") return (date.getUTCDay() + 6) % 7;
  if (name === "dayofyear") {
    return Math.floor((Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
      - Date.UTC(date.getUTCFullYear(), 0, 1)) / 86_400_000) + 1;
  }
  const thursday = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  thursday.setUTCDate(thursday.getUTCDate() + 3 - (thursday.getUTCDay() + 6) % 7);
  const weekOne = new Date(Date.UTC(thursday.getUTCFullYear(), 0, 4));
  return 1 + Math.round((
    thursday.getTime() - weekOne.getTime()
    - (3 - (weekOne.getUTCDay() + 6) % 7) * 86_400_000
  ) / 604_800_000);
}

function truncateDate(
  date: Date,
  formatValue: string,
  invalid: InvalidCalendarExpression
): Date {
  const format = formatValue.trim().toLowerCase();
  date.setUTCHours(0, 0, 0, 0);
  if (["year", "yyyy", "yy"].includes(format)) {
    date.setUTCMonth(0, 1);
  } else if (["quarter", "q"].includes(format)) {
    date.setUTCMonth(Math.floor(date.getUTCMonth() / 3) * 3, 1);
  } else if (["month", "mon", "mm"].includes(format)) {
    date.setUTCDate(1);
  } else if (["week", "wk"].includes(format)) {
    date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
  } else {
    throw invalid();
  }
  return date;
}

function nextWeekday(
  date: Date,
  weekdayValue: string,
  invalid: InvalidCalendarExpression
): Date {
  const target = WEEKDAYS.get(weekdayValue.trim().toLowerCase());
  if (target === undefined) throw invalid();
  const difference = (target - date.getUTCDay() + 7) % 7 || 7;
  date.setUTCDate(date.getUTCDate() + difference);
  return date;
}

function monthsBetween(left: Date, right: Date): number {
  const wholeMonths = (left.getUTCFullYear() - right.getUTCFullYear()) * 12
    + left.getUTCMonth() - right.getUTCMonth();
  const bothMonthEnd = left.getUTCDate() === daysInMonth(left.getUTCFullYear(), left.getUTCMonth())
    && right.getUTCDate() === daysInMonth(right.getUTCFullYear(), right.getUTCMonth());
  if (left.getUTCDate() === right.getUTCDate() || bothMonthEnd) return wholeMonths;
  const leftSeconds = left.getUTCHours() * 3_600 + left.getUTCMinutes() * 60 + left.getUTCSeconds();
  const rightSeconds = right.getUTCHours() * 3_600 + right.getUTCMinutes() * 60 + right.getUTCSeconds();
  return wholeMonths + (left.getUTCDate() - right.getUTCDate()) / 31
    + (leftSeconds - rightSeconds) / (31 * 86_400);
}

function wallClockToUtc(
  wallClockTimestamp: number,
  zone: string,
  invalid: InvalidCalendarExpression
): number {
  let instant = wallClockTimestamp;
  for (let iteration = 0; iteration < 3; iteration += 1) {
    instant = wallClockTimestamp - timeZoneOffsetMs(instant, zone, invalid);
  }
  return sqlValidTimestamp(instant, invalid);
}

function timeZoneOffsetMs(
  timestamp: number,
  zone: string,
  invalid: InvalidCalendarExpression
): number {
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit"
    });
  } catch {
    throw invalid();
  }
  const parts = Object.fromEntries(
    formatter.formatToParts(new Date(timestamp))
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, Number(part.value)])
  );
  const zonedClock = Date.UTC(
    parts.year!,
    parts.month! - 1,
    parts.day!,
    parts.hour!,
    parts.minute!,
    parts.second!
  );
  return zonedClock - Math.trunc(timestamp / 1_000) * 1_000;
}

function daysInMonth(year: number, zeroBasedMonth: number): number {
  return new Date(Date.UTC(year, zeroBasedMonth + 1, 0)).getUTCDate();
}

function booleanValue(
  value: SqlStudioValue | undefined,
  invalid: InvalidCalendarExpression
): boolean {
  if (typeof value !== "boolean") throw invalid();
  return value;
}

function accepts(
  index: number,
  argumentTypes: SqlStudioColumnType[],
  nullArguments: boolean[],
  predicate: (type: SqlStudioColumnType | undefined) => boolean
): boolean {
  return nullArguments[index] === true || predicate(argumentTypes[index]);
}

function isTemporalType(type: SqlStudioColumnType | undefined): boolean {
  return type === "date" || type === "timestamp";
}

function isTemporalOrStringType(type: SqlStudioColumnType | undefined): boolean {
  return isTemporalType(type) || type === "string";
}

function isNumericType(type: SqlStudioColumnType | undefined): boolean {
  return type === "long" || type === "double";
}
