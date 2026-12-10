import type {
  SqlStudioColumnType,
  SqlStudioValue
} from "#shared/sql-studio";
import type { SqlStudioServiceError } from "../support/platform_sql_studio_internal.js";

type InvalidStringMetricExpression = () => SqlStudioServiceError;

export type SqlStringMetricFunctionName =
  | "bit_length"
  | "char"
  | "chr"
  | "format_number"
  | "luhn_check"
  | "octet_length"
  | "position";

const STRING_METRIC_FUNCTIONS = new Set<SqlStringMetricFunctionName>([
  "bit_length",
  "char",
  "chr",
  "format_number",
  "luhn_check",
  "octet_length",
  "position"
]);

export function sqlStringMetricFunctionName(
  value: string
): SqlStringMetricFunctionName | null {
  const normalized = value.toLowerCase() as SqlStringMetricFunctionName;
  return STRING_METRIC_FUNCTIONS.has(normalized) ? normalized : null;
}

export function sqlEvaluateStringMetricFunction(
  name: SqlStringMetricFunctionName,
  values: SqlStudioValue[],
  invalid: InvalidStringMetricExpression
): SqlStudioValue {
  if (values.some((value) => value === null)) return null;
  if (name === "char" || name === "chr") {
    const code = integerValue(values[0], invalid);
    const leastSignificantByte = ((code % 256) + 256) % 256;
    return String.fromCodePoint(leastSignificantByte);
  }
  if (name === "format_number") {
    return formatNumber(
      numericValue(values[0], invalid),
      values[1],
      invalid
    );
  }

  const source = stringValue(values[0], invalid);
  if (name === "bit_length") return Buffer.byteLength(source, "utf8") * 8;
  if (name === "octet_length") return Buffer.byteLength(source, "utf8");
  if (name === "luhn_check") return luhnCheck(source);
  return codePointPosition(
    stringValue(values[1], invalid),
    source
  );
}

export function sqlStringMetricFunctionType(
  name: SqlStringMetricFunctionName
): SqlStudioColumnType {
  if (name === "bit_length" || name === "octet_length" || name === "position") {
    return "long";
  }
  if (name === "luhn_check") return "boolean";
  return "string";
}

export function sqlValidateStringMetricFunctionArguments(
  name: SqlStringMetricFunctionName,
  argumentTypes: SqlStudioColumnType[],
  invalid: InvalidStringMetricExpression
): void {
  const expectedCount = name === "position" || name === "format_number" ? 2 : 1;
  if (argumentTypes.length !== expectedCount) throw invalid();
  if (name === "char" || name === "chr") {
    if (!isNumericType(argumentTypes[0]!)) throw invalid();
    return;
  }
  if (name === "format_number") {
    if (!isNumericType(argumentTypes[0]!)) throw invalid();
    if (!isNumericType(argumentTypes[1]!) && argumentTypes[1] !== "string") throw invalid();
    return;
  }
  if (argumentTypes.some((type) => type !== "string")) throw invalid();
}

function formatNumber(
  value: number,
  placesOrPattern: SqlStudioValue | undefined,
  invalid: InvalidStringMetricExpression
): string {
  if (typeof placesOrPattern === "number") {
    if (!Number.isSafeInteger(placesOrPattern) || placesOrPattern < 0 || placesOrPattern > 20) {
      throw invalid();
    }
    return new Intl.NumberFormat("en-US", {
      minimumFractionDigits: placesOrPattern,
      maximumFractionDigits: placesOrPattern,
      useGrouping: true
    }).format(value);
  }
  const pattern = stringValue(placesOrPattern, invalid);
  const match = /^([^0#.,]*)([0#,]+)(?:\.([0#]+))?([^0#.,]*)$/u.exec(pattern);
  if (!match || /\.\.|,,|^$/u.test(match[2]!)) throw invalid();
  const integerPattern = match[2]!;
  const fractionPattern = match[3] ?? "";
  const minimumIntegerDigits = Math.max(1, [...integerPattern].filter((part) => part === "0").length);
  const minimumFractionDigits = [...fractionPattern].filter((part) => part === "0").length;
  const maximumFractionDigits = fractionPattern.length;
  if (minimumIntegerDigits > 21 || maximumFractionDigits > 20) throw invalid();
  const formatted = new Intl.NumberFormat("en-US", {
    minimumIntegerDigits,
    minimumFractionDigits,
    maximumFractionDigits,
    useGrouping: integerPattern.includes(",")
  }).format(value);
  return `${match[1] ?? ""}${formatted}${match[4] ?? ""}`;
}

function luhnCheck(value: string): boolean {
  if (!/^\d+$/u.test(value)) return false;
  let sum = 0;
  let doubleDigit = false;
  for (let index = value.length - 1; index >= 0; index -= 1) {
    let digit = Number(value[index]);
    if (doubleDigit) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    doubleDigit = !doubleDigit;
  }
  return sum % 10 === 0;
}

function codePointPosition(haystack: string, needle: string): number {
  const source = [...haystack];
  const target = [...needle];
  if (!target.length) return 1;
  for (let index = 0; index <= source.length - target.length; index += 1) {
    if (target.every((character, offset) => source[index + offset] === character)) {
      return index + 1;
    }
  }
  return 0;
}

function stringValue(
  value: SqlStudioValue | undefined,
  invalid: InvalidStringMetricExpression
): string {
  if (typeof value !== "string") throw invalid();
  return value;
}

function numericValue(
  value: SqlStudioValue | undefined,
  invalid: InvalidStringMetricExpression
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw invalid();
  return value;
}

function integerValue(
  value: SqlStudioValue | undefined,
  invalid: InvalidStringMetricExpression
): number {
  const number = numericValue(value, invalid);
  if (!Number.isSafeInteger(number)) throw invalid();
  return number;
}

function isNumericType(type: SqlStudioColumnType): boolean {
  return type === "long" || type === "double";
}
