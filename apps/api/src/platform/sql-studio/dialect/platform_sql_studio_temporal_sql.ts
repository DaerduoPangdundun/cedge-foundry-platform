import type {
  SqlStudioColumnType,
  SqlStudioValue
} from "#shared/sql-studio";
import type { SqlStudioServiceError } from "../support/platform_sql_studio_internal.js";
import {
  sqlCalendarFunctionName,
  sqlCalendarFunctionType,
  sqlEvaluateCalendarFunction,
  sqlValidateCalendarFunctionArguments,
  type SqlCalendarFunctionName
} from "./platform_sql_studio_calendar_sql.js";
import {
  sqlFormatTemporal,
  sqlIsoDate,
  sqlParseDateOnly,
  sqlParseTemporalPattern,
  sqlParseTimestamp,
  sqlTemporalDateValue,
  sqlTemporalIntegerValue,
  sqlTemporalNumericValue,
  sqlTemporalStringValue,
  sqlValidTimestamp
} from "./platform_sql_studio_temporal_values.js";

type InvalidTemporalExpression = () => SqlStudioServiceError;

export type SqlTemporalFunctionName =
  | SqlCalendarFunctionName
  | "current_timestamp"
  | "current_date"
  | "now"
  | "date_add"
  | "date_sub"
  | "date_format"
  | "date_diff"
  | "day"
  | "dayofmonth"
  | "month"
  | "quarter"
  | "year"
  | "hour"
  | "minute"
  | "second"
  | "to_date"
  | "to_timestamp"
  | "timestamp"
  | "date_trunc"
  | "timestamp_seconds"
  | "timestamp_millis"
  | "timestamp_micros"
  | "unix_seconds"
  | "unix_millis"
  | "unix_micros";

const TEMPORAL_FUNCTIONS = new Set<SqlTemporalFunctionName>([
  "current_timestamp",
  "current_date",
  "now",
  "date_add",
  "date_sub",
  "date_format",
  "date_diff",
  "day",
  "dayofmonth",
  "month",
  "quarter",
  "year",
  "hour",
  "minute",
  "second",
  "to_date",
  "to_timestamp",
  "timestamp",
  "date_trunc",
  "timestamp_seconds",
  "timestamp_millis",
  "timestamp_micros",
  "unix_seconds",
  "unix_millis",
  "unix_micros"
]);

export function sqlTemporalFunctionName(value: string): SqlTemporalFunctionName | null {
  const calendar = sqlCalendarFunctionName(value);
  if (calendar) return calendar;
  const normalized = value.toLowerCase() as SqlTemporalFunctionName;
  return TEMPORAL_FUNCTIONS.has(normalized) ? normalized : null;
}

export function sqlTemporalLiteral(
  type: "date" | "timestamp",
  value: string,
  invalid: InvalidTemporalExpression
): SqlStudioValue {
  return type === "date"
    ? sqlIsoDate(sqlParseDateOnly(value, invalid))
    : sqlParseTimestamp(value, invalid);
}

export function sqlEvaluateTemporalFunction(
  name: SqlTemporalFunctionName,
  values: SqlStudioValue[],
  invalid: InvalidTemporalExpression,
  evaluationTimestampMs: number
): SqlStudioValue {
  if (sqlCalendarFunctionName(name)) {
    return sqlEvaluateCalendarFunction(
      name as SqlCalendarFunctionName,
      values,
      invalid,
      evaluationTimestampMs
    );
  }
  if (name === "current_timestamp" || name === "now") {
    return sqlValidTimestamp(evaluationTimestampMs, invalid);
  }
  if (name === "current_date") {
    return sqlIsoDate(sqlValidTimestamp(evaluationTimestampMs, invalid));
  }
  if (values.some((value) => value === null)) return null;

  if (name === "date_add" || name === "date_sub") {
    const date = sqlTemporalDateValue(values[0], invalid);
    const days = sqlTemporalIntegerValue(values[1], invalid) * (name === "date_sub" ? -1 : 1);
    date.setUTCDate(date.getUTCDate() + days);
    return sqlIsoDate(date.getTime());
  }
  if (name === "date_format") {
    return sqlFormatTemporal(
      sqlTemporalDateValue(values[0], invalid),
      sqlTemporalStringValue(values[1], invalid),
      invalid
    );
  }
  if (name === "date_diff") {
    const left = utcDayNumber(values[0], invalid);
    const right = utcDayNumber(values[1], invalid);
    return left - right;
  }
  if (["day", "dayofmonth", "month", "quarter", "year", "hour", "minute", "second"].includes(name)) {
    return temporalPart(name, sqlTemporalDateValue(values[0], invalid));
  }
  if (name === "to_date") {
    const timestamp = values.length === 2
      ? sqlParseTemporalPattern(
        sqlTemporalStringValue(values[0], invalid),
        sqlTemporalStringValue(values[1], invalid),
        invalid
      )
      : sqlTemporalDateValue(values[0], invalid).getTime();
    return sqlIsoDate(timestamp);
  }
  if (name === "to_timestamp" || name === "timestamp") {
    return values.length === 2
      ? sqlParseTemporalPattern(
        sqlTemporalStringValue(values[0], invalid),
        sqlTemporalStringValue(values[1], invalid),
        invalid
      )
      : sqlTemporalDateValue(values[0], invalid).getTime();
  }
  if (name === "date_trunc") {
    return truncateTimestamp(
      sqlTemporalStringValue(values[0], invalid),
      sqlTemporalDateValue(values[1], invalid),
      invalid
    ).getTime();
  }
  if (name === "timestamp_seconds") {
    return sqlValidTimestamp(sqlTemporalNumericValue(values[0], invalid) * 1_000, invalid);
  }
  if (name === "timestamp_millis") {
    return sqlValidTimestamp(sqlTemporalNumericValue(values[0], invalid), invalid);
  }
  if (name === "timestamp_micros") {
    return sqlValidTimestamp(sqlTemporalNumericValue(values[0], invalid) / 1_000, invalid);
  }

  const timestamp = sqlTemporalDateValue(values[0], invalid).getTime();
  const result = name === "unix_seconds"
    ? Math.trunc(timestamp / 1_000)
    : name === "unix_millis"
      ? Math.trunc(timestamp)
      : Math.trunc(timestamp * 1_000);
  if (!Number.isSafeInteger(result)) throw invalid();
  return result;
}

export function sqlTemporalFunctionType(
  name: SqlTemporalFunctionName
): SqlStudioColumnType {
  if (sqlCalendarFunctionName(name)) {
    return sqlCalendarFunctionType(name as SqlCalendarFunctionName);
  }
  if (["current_date", "date_add", "date_sub", "to_date"].includes(name)) return "date";
  if (name === "date_format") return "string";
  if ([
    "to_timestamp",
    "timestamp",
    "current_timestamp",
    "now",
    "date_trunc",
    "timestamp_seconds",
    "timestamp_millis",
    "timestamp_micros"
  ].includes(name)) {
    return "timestamp";
  }
  return "long";
}

export function sqlValidateTemporalFunctionArguments(
  name: SqlTemporalFunctionName,
  argumentTypes: SqlStudioColumnType[],
  nullArguments: boolean[],
  invalid: InvalidTemporalExpression
): void {
  if (sqlCalendarFunctionName(name)) {
    sqlValidateCalendarFunctionArguments(
      name as SqlCalendarFunctionName,
      argumentTypes,
      nullArguments,
      invalid
    );
    return;
  }
  if (["current_timestamp", "current_date", "now"].includes(name)) {
    if (argumentTypes.length !== 0) throw invalid();
    return;
  }
  const expected = [
    "date_add",
    "date_sub",
    "date_format",
    "date_diff",
    "date_trunc"
  ].includes(name) || (["to_date", "to_timestamp"].includes(name) && argumentTypes.length === 2)
    ? 2
    : 1;
  if (argumentTypes.length !== expected) throw invalid();

  if (name === "date_add" || name === "date_sub") {
    if (!acceptsType(0, argumentTypes, nullArguments, isTemporalType)
      || !acceptsType(1, argumentTypes, nullArguments, isNumericType)) throw invalid();
    return;
  }
  if (name === "date_format") {
    if (!acceptsType(0, argumentTypes, nullArguments, isTemporalType)
      || !acceptsType(1, argumentTypes, nullArguments, (type) => type === "string")) throw invalid();
    return;
  }
  if (name === "date_diff") {
    if (!acceptsType(0, argumentTypes, nullArguments, isTemporalType)
      || !acceptsType(1, argumentTypes, nullArguments, isTemporalType)) throw invalid();
    return;
  }
  if (name === "date_trunc") {
    if (!acceptsType(0, argumentTypes, nullArguments, (type) => type === "string")
      || !acceptsType(1, argumentTypes, nullArguments, (type) => type === "timestamp")) throw invalid();
    return;
  }
  if (["to_date", "to_timestamp", "timestamp"].includes(name)) {
    if (argumentTypes.length === 2) {
      if (name === "timestamp"
        || !acceptsType(0, argumentTypes, nullArguments, (type) => type === "string")
        || !acceptsType(1, argumentTypes, nullArguments, (type) => type === "string")) {
        throw invalid();
      }
      return;
    }
    if (!acceptsType(
      0,
      argumentTypes,
      nullArguments,
      (type) => ["string", "date", "timestamp"].includes(type ?? "")
    )) throw invalid();
    return;
  }
  if (["timestamp_seconds", "timestamp_millis", "timestamp_micros"].includes(name)) {
    if (!acceptsType(0, argumentTypes, nullArguments, isNumericType)) throw invalid();
    return;
  }
  if (!acceptsType(0, argumentTypes, nullArguments, isTemporalType)) throw invalid();
}

function acceptsType(
  index: number,
  argumentTypes: SqlStudioColumnType[],
  nullArguments: boolean[],
  predicate: (type: SqlStudioColumnType | undefined) => boolean
): boolean {
  return nullArguments[index] === true || predicate(argumentTypes[index]);
}

function temporalPart(
  name: SqlTemporalFunctionName,
  value: Date
): number {
  if (name === "day" || name === "dayofmonth") return value.getUTCDate();
  if (name === "month") return value.getUTCMonth() + 1;
  if (name === "quarter") return Math.floor(value.getUTCMonth() / 3) + 1;
  if (name === "year") return value.getUTCFullYear();
  if (name === "hour") return value.getUTCHours();
  if (name === "minute") return value.getUTCMinutes();
  return value.getUTCSeconds();
}

function truncateTimestamp(
  unitValue: string,
  value: Date,
  invalid: InvalidTemporalExpression
): Date {
  const unit = unitValue.toLowerCase();
  if (!["second", "minute", "hour", "day", "week", "month", "quarter", "year"].includes(unit)) {
    throw invalid();
  }
  if (unit === "year") {
    value.setUTCMonth(0, 1);
    value.setUTCHours(0, 0, 0, 0);
  } else if (unit === "quarter") {
    value.setUTCMonth(Math.floor(value.getUTCMonth() / 3) * 3, 1);
    value.setUTCHours(0, 0, 0, 0);
  } else if (unit === "month") {
    value.setUTCDate(1);
    value.setUTCHours(0, 0, 0, 0);
  } else if (unit === "week") {
    const mondayOffset = (value.getUTCDay() + 6) % 7;
    value.setUTCDate(value.getUTCDate() - mondayOffset);
    value.setUTCHours(0, 0, 0, 0);
  } else if (unit === "day") {
    value.setUTCHours(0, 0, 0, 0);
  } else if (unit === "hour") {
    value.setUTCMinutes(0, 0, 0);
  } else if (unit === "minute") {
    value.setUTCSeconds(0, 0);
  } else {
    value.setUTCMilliseconds(0);
  }
  return value;
}

function utcDayNumber(
  value: SqlStudioValue | undefined,
  invalid: InvalidTemporalExpression
): number {
  const date = sqlTemporalDateValue(value, invalid);
  return Math.floor(Date.UTC(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    date.getUTCDate()
  ) / 86_400_000);
}

function isTemporalType(type: SqlStudioColumnType | undefined): boolean {
  return type === "date" || type === "timestamp";
}

function isNumericType(type: SqlStudioColumnType | undefined): boolean {
  return type === "long" || type === "double";
}
