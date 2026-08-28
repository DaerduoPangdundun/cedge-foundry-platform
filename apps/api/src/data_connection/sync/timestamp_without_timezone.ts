import type {
  DataConnectionSchemaField,
  DataConnectionSyncArtifact,
  DataConnectionSyncConfiguration
} from "#shared/data-connection";

type TimestampWithoutTimezoneConfiguration = NonNullable<
  DataConnectionSyncConfiguration["timestampWithoutTimezone"]
>;

const LOCAL_DATE_TIME_PATTERN = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?$/u;
const OFFSET_OR_ZONE_PATTERN = /(Z|[+-]\d{2}:?\d{2})$/u;

/**
 * Applies the Data Connection timestamp-without-timezone contract to a
 * connector artifact. Only fields whose connector schema explicitly looks
 * like a timestamp/datetime are considered; values that already carry a
 * timezone offset are left untouched.
 */
export function applyDataConnectionTimestampWithoutTimezone(
  artifact: DataConnectionSyncArtifact,
  configuration?: TimestampWithoutTimezoneConfiguration
): DataConnectionSyncArtifact {
  if (!configuration || !artifact.fields?.length || !artifact.rows?.length) return artifact;

  const candidates = artifact.fields
    .map((field, index) => ({ field, index }))
    .filter(({ field }) => isTimestampWithoutTimezoneField(field));
  if (!candidates.length) return artifact;

  let convertedValues = 0;
  const rows = artifact.rows.map((row) => {
    const projected = [...row];
    for (const { index, field } of candidates) {
      const value = row[index] ?? "";
      if (!value || OFFSET_OR_ZONE_PATTERN.test(value.trim())) continue;
      const parsed = parseLocalDateTime(value.trim());
      if (!parsed) continue;
      projected[index] = String(convertLocalDateTime(parsed, configuration));
      convertedValues += 1;
    }
    return projected;
  });
  if (!convertedValues) return artifact;

  const fields = artifact.fields.map((field, index) => {
    if (!candidates.some((candidate) => candidate.index === index)) return field;
    return {
      ...field,
      type: outputFieldType(configuration.mode)
    };
  });
  return {
    ...artifact,
    fields,
    rows,
    metadata: {
      ...(artifact.metadata ?? {}),
      timestampWithoutTimezoneMode: configuration.mode,
      ...(configuration.timezone ? { timestampWithoutTimezoneTimezone: configuration.timezone } : {})
    }
  };
}

export function isValidDataConnectionTimeZone(timeZone: string): boolean {
  const candidate = timeZone.trim();
  if (!candidate) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: candidate }).format();
    return true;
  } catch {
    return false;
  }
}

function isTimestampWithoutTimezoneField(field: DataConnectionSchemaField): boolean {
  const type = field.type.trim().toLowerCase().replace(/[_.-]+/gu, " ");
  return type === "timestamp"
    || type === "datetime"
    || type === "datetime2"
    || type === "localdatetime"
    || type === "timestamp without timezone"
    || type === "timestamp without time zone"
    || type === "datetime without timezone"
    || type === "datetime without time zone";
}

function outputFieldType(mode: TimestampWithoutTimezoneConfiguration["mode"]): string {
  if (mode === "timestamp") return "timestamp";
  if (mode === "long") return "long";
  return "string";
}

interface LocalDateTime {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  millisecond: number;
}

function parseLocalDateTime(value: string): LocalDateTime | null {
  const match = LOCAL_DATE_TIME_PATTERN.exec(value);
  if (!match) return null;
  const [, yearValue, monthValue, dayValue, hourValue, minuteValue, secondValue, fractionValue] = match;
  const year = Number(yearValue);
  const month = Number(monthValue);
  const day = Number(dayValue);
  const hour = Number(hourValue);
  const minute = Number(minuteValue);
  const second = Number(secondValue ?? "0");
  const millisecond = Number((fractionValue ?? "").padEnd(3, "0").slice(0, 3) || "0");
  if (!Number.isInteger(year) || year < 1 || year > 9999
    || month < 1 || month > 12
    || day < 1 || day > daysInMonth(year, month)
    || hour > 23 || minute > 59 || second > 59) {
    throw new Error(`Invalid timestamp without timezone value: ${value}`);
  }
  return { year, month, day, hour, minute, second, millisecond };
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function convertLocalDateTime(
  local: LocalDateTime,
  configuration: TimestampWithoutTimezoneConfiguration
): string {
  if (configuration.mode === "string") {
    return formatLocalDateTime(local);
  }
  const epochMs = localDateTimeToEpochMs(local, configuration.timezone);
  return configuration.mode === "long" ? String(epochMs) : new Date(epochMs).toISOString();
}

function formatLocalDateTime(local: LocalDateTime): string {
  const date = [local.year, local.month, local.day].map((value, index) =>
    index === 0 ? String(value).padStart(4, "0") : String(value).padStart(2, "0")
  ).join("-");
  const time = [local.hour, local.minute, local.second].map((value) => String(value).padStart(2, "0")).join(":");
  return `${date} ${time}${local.millisecond ? `.${String(local.millisecond).padStart(3, "0")}` : ""}`;
}

function localDateTimeToEpochMs(local: LocalDateTime, timeZone: string | undefined): number {
  if (!timeZone || !isValidDataConnectionTimeZone(timeZone)) {
    throw new Error("Timestamp without timezone conversion requires a valid IANA timezone.");
  }
  const utcGuess = Date.UTC(
    local.year,
    local.month - 1,
    local.day,
    local.hour,
    local.minute,
    local.second,
    local.millisecond
  );
  const firstOffset = timeZoneOffsetMs(new Date(utcGuess), timeZone);
  let epochMs = utcGuess - firstOffset;
  const secondOffset = timeZoneOffsetMs(new Date(epochMs), timeZone);
  if (secondOffset !== firstOffset) epochMs = utcGuess - secondOffset;
  if (!sameLocalDateTime(new Date(epochMs), local, timeZone)) {
    throw new Error(`Timestamp without timezone value falls in a nonexistent local time for ${timeZone}.`);
  }
  return epochMs;
}

function timeZoneOffsetMs(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    calendar: "iso8601",
    numberingSystem: "latn",
    hour12: false,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  }).formatToParts(date);
  const values = new Map(parts.map((part) => [part.type, part.value]));
  const hour = Number(values.get("hour"));
  const normalizedHour = hour === 24 ? 0 : hour;
  const rendered = Date.UTC(
    Number(values.get("year")),
    Number(values.get("month")) - 1,
    Number(values.get("day")),
    normalizedHour,
    Number(values.get("minute")),
    Number(values.get("second")),
    date.getUTCMilliseconds()
  );
  return rendered - date.getTime();
}

function sameLocalDateTime(date: Date, local: LocalDateTime, timeZone: string): boolean {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    calendar: "iso8601",
    numberingSystem: "latn",
    hour12: false,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  }).formatToParts(date);
  const values = new Map(parts.map((part) => [part.type, part.value]));
  return Number(values.get("year")) === local.year
    && Number(values.get("month")) === local.month
    && Number(values.get("day")) === local.day
    && (Number(values.get("hour")) % 24) === local.hour
    && Number(values.get("minute")) === local.minute
    && Number(values.get("second")) === local.second
    && date.getUTCMilliseconds() === local.millisecond;
}
