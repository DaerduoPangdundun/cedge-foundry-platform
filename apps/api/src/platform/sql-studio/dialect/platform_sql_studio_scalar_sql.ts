import type {
  SqlStudioColumnType,
  SqlStudioValue
} from "#shared/sql-studio";
import type { SqlStudioServiceError } from "../support/platform_sql_studio_internal.js";
import {
  sqlEvaluateMathFunction,
  sqlMathFunctionName,
  sqlMathFunctionType,
  sqlValidateMathFunctionArguments,
  type SqlMathFunctionName
} from "./platform_sql_studio_math_sql.js";
import {
  sqlEvaluateNullFunction,
  sqlNullFunctionName,
  sqlNullFunctionType,
  sqlValidateNullFunctionArguments,
  type SqlNullFunctionName
} from "./platform_sql_studio_null_sql.js";
import {
  sqlEvaluateHashFunction,
  sqlHashFunctionName,
  sqlHashFunctionType,
  sqlValidateHashFunctionArguments,
  type SqlHashFunctionName
} from "./platform_sql_studio_hash_sql.js";
import {
  sqlEvaluateGeospatialFunction,
  sqlGeospatialFunctionName,
  sqlGeospatialFunctionType,
  sqlValidateGeospatialFunctionArguments,
  type SqlGeospatialFunctionName
} from "./platform_sql_studio_geospatial_sql.js";
import {
  sqlEvaluateStringMetricFunction,
  sqlStringMetricFunctionName,
  sqlStringMetricFunctionType,
  sqlValidateStringMetricFunctionArguments,
  type SqlStringMetricFunctionName
} from "./platform_sql_studio_string_metrics_sql.js";
import {
  sqlEvaluateStringExtensionFunction,
  sqlStringExtensionFunctionName,
  sqlStringExtensionFunctionType,
  sqlValidateStringExtensionFunctionArguments,
  type SqlStringExtensionFunctionName
} from "./platform_sql_studio_string_extension_sql.js";

type InvalidScalarExpression = () => SqlStudioServiceError;

export type SqlScalarFunctionName =
  | SqlGeospatialFunctionName
  | SqlHashFunctionName
  | SqlMathFunctionName
  | SqlNullFunctionName
  | SqlStringMetricFunctionName
  | SqlStringExtensionFunctionName
  | "length"
  | "len"
  | "char_length"
  | "character_length"
  | "lower"
  | "lcase"
  | "upper"
  | "ucase"
  | "concat"
  | "contains"
  | "startswith"
  | "trim"
  | "replace"
  | "substr"
  | "substring"
  | "regexp_extract"
  | "regexp_replace";

const SCALAR_FUNCTIONS = new Set<SqlScalarFunctionName>([
  "length",
  "len",
  "char_length",
  "character_length",
  "lower",
  "lcase",
  "upper",
  "ucase",
  "concat",
  "contains",
  "startswith",
  "trim",
  "replace",
  "substr",
  "substring",
  "regexp_extract",
  "regexp_replace"
]);

export function sqlScalarFunctionName(value: string): SqlScalarFunctionName | null {
  const geospatial = sqlGeospatialFunctionName(value);
  if (geospatial) return geospatial;
  const hash = sqlHashFunctionName(value);
  if (hash) return hash;
  const math = sqlMathFunctionName(value);
  if (math) return math;
  const nullFunction = sqlNullFunctionName(value);
  if (nullFunction) return nullFunction;
  const stringMetric = sqlStringMetricFunctionName(value);
  if (stringMetric) return stringMetric;
  const extension = sqlStringExtensionFunctionName(value);
  if (extension) return extension;
  const normalized = value.toLowerCase() as SqlScalarFunctionName;
  return SCALAR_FUNCTIONS.has(normalized) ? normalized : null;
}

export function sqlEvaluateScalarFunction(
  name: SqlScalarFunctionName,
  values: SqlStudioValue[],
  invalid: InvalidScalarExpression
): SqlStudioValue {
  if (sqlGeospatialFunctionName(name)) {
    return sqlEvaluateGeospatialFunction(
      name as SqlGeospatialFunctionName,
      values,
      invalid
    );
  }
  if (sqlHashFunctionName(name)) {
    return sqlEvaluateHashFunction(name as SqlHashFunctionName, values, invalid);
  }
  if (sqlMathFunctionName(name)) {
    return sqlEvaluateMathFunction(name as SqlMathFunctionName, values, invalid);
  }
  if (sqlNullFunctionName(name)) {
    return sqlEvaluateNullFunction(name as SqlNullFunctionName, values, invalid);
  }
  if (sqlStringMetricFunctionName(name)) {
    return sqlEvaluateStringMetricFunction(name as SqlStringMetricFunctionName, values, invalid);
  }
  if (sqlStringExtensionFunctionName(name)) {
    return sqlEvaluateStringExtensionFunction(name as SqlStringExtensionFunctionName, values, invalid);
  }
  if (values.some((value) => value === null)) return null;

  if (name === "concat") return values.map(String).join("");
  if (name === "lower" || name === "lcase") return stringValue(values[0], invalid).toLowerCase();
  if (name === "upper" || name === "ucase") return stringValue(values[0], invalid).toUpperCase();
  if (["length", "len", "char_length", "character_length"].includes(name)) {
    return [...stringValue(values[0], invalid)].length;
  }
  if (name === "contains") {
    return stringValue(values[0], invalid).includes(stringValue(values[1], invalid));
  }
  if (name === "startswith") {
    return stringValue(values[0], invalid).startsWith(stringValue(values[1], invalid));
  }
  if (name === "trim") return stringValue(values[0], invalid).trim();
  if (name === "replace") {
    return stringValue(values[0], invalid).replaceAll(
      stringValue(values[1], invalid),
      stringValue(values[2], invalid)
    );
  }
  if (name === "substr" || name === "substring") {
    return substringValue(values, invalid);
  }
  if (name === "regexp_extract") {
    const source = stringValue(values[0], invalid);
    const expression = regularExpression(values[1], false, invalid);
    return expression.exec(source)?.[0] ?? "";
  }
  if (name === "regexp_replace") {
    return stringValue(values[0], invalid).replace(
      regularExpression(values[1], true, invalid),
      stringValue(values[2], invalid)
    );
  }

  throw invalid();
}

export function sqlScalarFunctionType(
  name: SqlScalarFunctionName,
  argumentTypes: SqlStudioColumnType[]
): SqlStudioColumnType {
  if (sqlGeospatialFunctionName(name)) {
    return sqlGeospatialFunctionType(name as SqlGeospatialFunctionName);
  }
  if (sqlHashFunctionName(name)) {
    return sqlHashFunctionType(name as SqlHashFunctionName);
  }
  if (sqlMathFunctionName(name)) {
    return sqlMathFunctionType(name as SqlMathFunctionName, argumentTypes);
  }
  if (sqlNullFunctionName(name)) {
    return sqlNullFunctionType(name as SqlNullFunctionName, argumentTypes);
  }
  if (sqlStringMetricFunctionName(name)) {
    return sqlStringMetricFunctionType(name as SqlStringMetricFunctionName);
  }
  if (sqlStringExtensionFunctionName(name)) {
    return sqlStringExtensionFunctionType(name as SqlStringExtensionFunctionName, argumentTypes);
  }
  if (["contains", "startswith"].includes(name)) return "boolean";
  if (["length", "len", "char_length", "character_length"].includes(name)) {
    return "long";
  }
  if ([
    "lower",
    "lcase",
    "upper",
    "ucase",
    "concat",
    "trim",
    "replace",
    "substr",
    "substring",
    "regexp_extract",
    "regexp_replace"
  ].includes(name)) {
    return "string";
  }
  return argumentTypes[0] ?? "string";
}

export function sqlValidateScalarFunctionArguments(
  name: SqlScalarFunctionName,
  argumentTypes: SqlStudioColumnType[],
  invalid: InvalidScalarExpression
): void {
  if (sqlGeospatialFunctionName(name)) {
    sqlValidateGeospatialFunctionArguments(
      name as SqlGeospatialFunctionName,
      argumentTypes,
      invalid
    );
    return;
  }
  if (sqlHashFunctionName(name)) {
    sqlValidateHashFunctionArguments(name as SqlHashFunctionName, argumentTypes, invalid);
    return;
  }
  if (sqlMathFunctionName(name)) {
    sqlValidateMathFunctionArguments(name as SqlMathFunctionName, argumentTypes, invalid);
    return;
  }
  if (sqlNullFunctionName(name)) {
    sqlValidateNullFunctionArguments(name as SqlNullFunctionName, argumentTypes, invalid);
    return;
  }
  if (sqlStringMetricFunctionName(name)) {
    sqlValidateStringMetricFunctionArguments(
      name as SqlStringMetricFunctionName,
      argumentTypes,
      invalid
    );
    return;
  }
  if (sqlStringExtensionFunctionName(name)) {
    sqlValidateStringExtensionFunctionArguments(
      name as SqlStringExtensionFunctionName,
      argumentTypes,
      invalid
    );
    return;
  }
  const count = argumentTypes.length;
  const exactCount = scalarFunctionArgumentCount(name);
  if (exactCount !== null && count !== exactCount) throw invalid();
  if (name === "concat" && count < 1) throw invalid();

  if ([
    "length",
    "len",
    "char_length",
    "character_length",
    "lower",
    "lcase",
    "upper",
    "ucase",
    "contains",
    "startswith",
    "trim",
    "replace",
    "substr",
    "substring",
    "regexp_extract",
    "regexp_replace"
  ].includes(name)) {
    const stringArgumentCount = ["substr", "substring"].includes(name) ? 1 : argumentTypes.length;
    if (argumentTypes.slice(0, stringArgumentCount).some((type) => type !== "string")) throw invalid();
  }
  if (["substr", "substring"].includes(name)
    && (!isNumericType(argumentTypes[1]!) || !isNumericType(argumentTypes[2]!))) {
    throw invalid();
  }
}

function scalarFunctionArgumentCount(name: SqlScalarFunctionName): number | null {
  if (["contains", "startswith", "regexp_extract"].includes(name)) {
    return 2;
  }
  if (["replace", "substr", "substring", "regexp_replace"].includes(name)) return 3;
  if (name === "concat") return null;
  return 1;
}

function substringValue(
  values: SqlStudioValue[],
  invalid: InvalidScalarExpression
): string {
  const source = stringValue(values[0], invalid);
  const position = integerValue(values[1], invalid);
  const length = integerValue(values[2], invalid);
  if (length < 0) throw invalid();
  const characters = [...source];
  const start = position > 0
    ? position - 1
    : position < 0 ? Math.max(0, characters.length + position) : 0;
  return characters.slice(start, start + length).join("");
}

function regularExpression(
  value: SqlStudioValue | undefined,
  global: boolean,
  invalid: InvalidScalarExpression
): RegExp {
  try {
    return new RegExp(stringValue(value, invalid), global ? "gu" : "u");
  } catch {
    throw invalid();
  }
}

function stringValue(
  value: SqlStudioValue | undefined,
  invalid: InvalidScalarExpression
): string {
  if (typeof value !== "string") throw invalid();
  return value;
}

function integerValue(
  value: SqlStudioValue | undefined,
  invalid: InvalidScalarExpression
): number {
  const number = numericValue(value, invalid);
  if (!Number.isSafeInteger(number)) throw invalid();
  return number;
}

function numericValue(
  value: SqlStudioValue | undefined,
  invalid: InvalidScalarExpression
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw invalid();
  return value;
}

function isNumericType(type: SqlStudioColumnType): boolean {
  return type === "long" || type === "double";
}
