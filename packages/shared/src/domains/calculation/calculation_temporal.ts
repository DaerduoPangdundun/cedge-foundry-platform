export type CalculationTemporalKind = "date" | "timestamp";

export type CalculationTemporalResult =
  | { ok: true; value: string; epochMilliseconds: number }
  | { ok: false; error: string };

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/u;
const TIMESTAMP_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/u;
const MILLISECONDS_PER_DAY = 86_400_000;

export function parseCalculationDate(value: unknown): CalculationTemporalResult {
  if (typeof value !== "string" || !DATE_PATTERN.test(value)) {
    return { ok: false, error: "Date must use the YYYY-MM-DD format." };
  }
  const epochMilliseconds = Date.parse(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(epochMilliseconds)) {
    return { ok: false, error: `Date is invalid: ${value}.` };
  }
  const normalized = new Date(epochMilliseconds).toISOString().slice(0, 10);
  return normalized === value
    ? { ok: true, value, epochMilliseconds }
    : { ok: false, error: `Date is invalid: ${value}.` };
}

export function parseCalculationTimestamp(value: unknown): CalculationTemporalResult {
  if (typeof value !== "string" || !TIMESTAMP_PATTERN.test(value)) {
    return {
      ok: false,
      error: "Timestamp must be ISO-8601 and include an explicit Z or numeric timezone offset."
    };
  }
  const epochMilliseconds = Date.parse(value);
  if (!Number.isFinite(epochMilliseconds)) {
    return { ok: false, error: `Timestamp is invalid: ${value}.` };
  }
  return {
    ok: true,
    value: new Date(epochMilliseconds).toISOString(),
    epochMilliseconds
  };
}

export function normalizeCalculationTemporal(
  kind: CalculationTemporalKind,
  value: unknown
): CalculationTemporalResult {
  return kind === "date"
    ? parseCalculationDate(value)
    : parseCalculationTimestamp(value);
}

export function calculationDateFromTemporal(value: unknown): CalculationTemporalResult {
  const date = parseCalculationDate(value);
  if (date.ok) return date;
  const timestamp = parseCalculationTimestamp(value);
  if (!timestamp.ok) return timestamp;
  return parseCalculationDate(timestamp.value.slice(0, 10));
}

export function calculationTimestampFromTemporal(value: unknown): CalculationTemporalResult {
  const timestamp = parseCalculationTimestamp(value);
  if (timestamp.ok) return timestamp;
  const date = parseCalculationDate(value);
  if (!date.ok) return date;
  return parseCalculationTimestamp(`${date.value}T00:00:00.000Z`);
}

export function addCalculationDateDays(
  value: unknown,
  days: number
): CalculationTemporalResult {
  const date = parseCalculationDate(value);
  if (!date.ok) return date;
  if (!Number.isSafeInteger(days)) {
    return { ok: false, error: "Date day offsets must be safe integers." };
  }
  return temporalFromEpoch("date", date.epochMilliseconds + days * MILLISECONDS_PER_DAY);
}

export function addCalculationTimestampMilliseconds(
  value: unknown,
  milliseconds: number
): CalculationTemporalResult {
  const timestamp = parseCalculationTimestamp(value);
  if (!timestamp.ok) return timestamp;
  if (!Number.isFinite(milliseconds)) {
    return { ok: false, error: "Timestamp offset must be finite." };
  }
  return temporalFromEpoch("timestamp", timestamp.epochMilliseconds + milliseconds);
}

export function differenceCalculationTemporal(
  kind: CalculationTemporalKind,
  left: unknown,
  right: unknown,
  unitMilliseconds: number
): { ok: true; value: number } | { ok: false; error: string } {
  const leftValue = normalizeCalculationTemporal(kind, left);
  if (!leftValue.ok) return leftValue;
  const rightValue = normalizeCalculationTemporal(kind, right);
  if (!rightValue.ok) return rightValue;
  const difference = (leftValue.epochMilliseconds - rightValue.epochMilliseconds) / unitMilliseconds;
  return Number.isFinite(difference)
    ? { ok: true, value: difference }
    : { ok: false, error: "Temporal difference is not finite." };
}

export function calculationTemporalEpoch(value: unknown): number | null {
  const timestamp = parseCalculationTimestamp(value);
  if (timestamp.ok) return timestamp.epochMilliseconds;
  const date = parseCalculationDate(value);
  return date.ok ? date.epochMilliseconds : null;
}

export function calculationTemporalPart(
  value: unknown,
  part: "year" | "month" | "day" | "hour" | "minute" | "second"
): { ok: true; value: number } | { ok: false; error: string } {
  const parsed = calculationTimestampFromTemporal(value);
  if (!parsed.ok) return parsed;
  const date = new Date(parsed.epochMilliseconds);
  const parts = {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
    hour: date.getUTCHours(),
    minute: date.getUTCMinutes(),
    second: date.getUTCSeconds()
  };
  return { ok: true, value: parts[part] };
}

function temporalFromEpoch(
  kind: CalculationTemporalKind,
  epochMilliseconds: number
): CalculationTemporalResult {
  if (!Number.isFinite(epochMilliseconds)) {
    return { ok: false, error: "Temporal result is outside the supported range." };
  }
  try {
    const timestamp = new Date(epochMilliseconds).toISOString();
    return kind === "date"
      ? parseCalculationDate(timestamp.slice(0, 10))
      : parseCalculationTimestamp(timestamp);
  } catch {
    return { ok: false, error: "Temporal result is outside the supported range." };
  }
}
