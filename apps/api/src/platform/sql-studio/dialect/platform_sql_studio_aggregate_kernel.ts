import type {
  SqlStudioColumn,
  SqlStudioValue
} from "#shared/sql-studio";
import { sqlApproxCountDistinctEvaluate } from "./platform_sql_studio_approx_distinct_sql.js";
import type { SqlPercentileAggregateFunctionName } from "./platform_sql_studio_percentile_aggregate_sql.js";

export type SqlValueAggregateFunctionName =
  | "count"
  | "approx_count_distinct"
  | "sum"
  | "avg"
  | "mean"
  | "min"
  | "max"
  | "count_if"
  | "bool_and"
  | "bool_or"
  | "every"
  | "bit_and"
  | "bit_or"
  | "bit_xor"
  | "stddev"
  | "stddev_pop"
  | "stddev_samp"
  | "variance"
  | "var_pop"
  | "var_samp"
  | "skewness"
  | "collect_set"
  | "collect_list";

export type SqlSelectorAggregateFunctionName =
  | "min_by"
  | "max_by"
  | "first"
  | "last";

export type SqlBivariateAggregateFunctionName =
  | "corr"
  | "covar_pop"
  | "covar_samp"
  | "regr_slope"
  | "regr_intercept";

export type SqlAggregateFunctionName =
  | SqlValueAggregateFunctionName
  | SqlSelectorAggregateFunctionName
  | SqlBivariateAggregateFunctionName
  | SqlPercentileAggregateFunctionName;

type InvalidAggregate = () => Error;

export const SQL_AGGREGATE_FUNCTION_NAMES = [
  "count",
  "approx_count_distinct",
  "sum",
  "avg",
  "mean",
  "min",
  "max",
  "count_if",
  "bool_and",
  "bool_or",
  "every",
  "bit_and",
  "bit_or",
  "bit_xor",
  "stddev",
  "stddev_pop",
  "stddev_samp",
  "variance",
  "var_pop",
  "var_samp",
  "skewness",
  "collect_set",
  "collect_list",
  "percentile",
  "percentile_approx",
  "approx_percentile",
  "min_by",
  "max_by",
  "first",
  "last",
  "corr",
  "covar_pop",
  "covar_samp",
  "regr_slope",
  "regr_intercept"
] as const satisfies readonly SqlAggregateFunctionName[];

const AGGREGATE_FUNCTION_PATTERN = SQL_AGGREGATE_FUNCTION_NAMES.join("|");

export interface SqlAggregateInput {
  name: SqlValueAggregateFunctionName;
  values: SqlStudioValue[];
  rowCount: number;
  distinct?: boolean;
  relativeSd?: number;
}

const NUMERIC_AGGREGATES = new Set<SqlValueAggregateFunctionName>([
  "sum",
  "avg",
  "mean",
  "stddev",
  "stddev_pop",
  "stddev_samp",
  "variance",
  "var_pop",
  "var_samp",
  "skewness"
]);

const INTEGER_AGGREGATES = new Set<SqlValueAggregateFunctionName>([
  "bit_and",
  "bit_or",
  "bit_xor"
]);

const SAMPLE_STATISTICS = new Set<SqlValueAggregateFunctionName>([
  "stddev",
  "stddev_samp",
  "variance",
  "var_samp"
]);

export function sqlAggregateEvaluate(
  input: SqlAggregateInput,
  invalid: InvalidAggregate
): SqlStudioValue {
  if (input.name === "approx_count_distinct") {
    return sqlApproxCountDistinctEvaluate({
      values: input.values,
      ...(input.relativeSd !== undefined ? { relativeSd: input.relativeSd } : {})
    }, invalid);
  }
  const nonNullValues = input.values.filter(
    (value): value is Exclude<SqlStudioValue, null> => value !== null
  );
  const values = input.distinct ? distinctValues(nonNullValues) : nonNullValues;

  if (input.name === "count") return input.values.length ? values.length : input.rowCount;
  if (input.name === "count_if") {
    return nonNullValues.filter((value) => booleanValue(value, invalid)).length;
  }
  if (input.name === "bool_and" || input.name === "every") {
    return nonNullValues.length
      ? nonNullValues.every((value) => booleanValue(value, invalid))
      : null;
  }
  if (input.name === "bool_or") {
    return nonNullValues.length
      ? nonNullValues.some((value) => booleanValue(value, invalid))
      : null;
  }
  if (input.name === "collect_list") return [...nonNullValues];
  if (input.name === "collect_set") return distinctValues(nonNullValues);
  if (!values.length) return null;
  if (INTEGER_AGGREGATES.has(input.name)) {
    const integers = values.map((value) => integerValue(value, invalid));
    const result = integers.slice(1).reduce((total, value) => {
      if (input.name === "bit_and") return total & value;
      if (input.name === "bit_or") return total | value;
      return total ^ value;
    }, integers[0]!);
    const numericResult = Number(result);
    if (!Number.isSafeInteger(numericResult)) throw invalid();
    return numericResult;
  }
  if (NUMERIC_AGGREGATES.has(input.name)) {
    const numbers = values.map((value) => numericValue(value, invalid));
    if (input.name === "sum") return numbers.reduce((total, value) => total + value, 0);
    const mean = numbers.reduce((total, value) => total + value, 0) / numbers.length;
    if (input.name === "avg" || input.name === "mean") return mean;
    if (input.name === "skewness") {
      const secondMoment = numbers.reduce(
        (total, value) => total + ((value - mean) ** 2),
        0
      );
      if (secondMoment === 0) return null;
      const thirdMoment = numbers.reduce(
        (total, value) => total + ((value - mean) ** 3),
        0
      );
      return Math.sqrt(numbers.length)
        * thirdMoment
        / Math.sqrt(secondMoment ** 3);
    }
    const sample = SAMPLE_STATISTICS.has(input.name);
    if (sample && numbers.length < 2) return null;
    const divisor = sample ? numbers.length - 1 : numbers.length;
    const variance = numbers.reduce(
      (total, value) => total + ((value - mean) ** 2),
      0
    ) / divisor;
    return input.name.startsWith("stddev") ? Math.sqrt(variance) : variance;
  }
  return values.reduce((selected, value) => {
    const comparison = compareValues(value, selected);
    return input.name === "min"
      ? comparison < 0 ? value : selected
      : comparison > 0 ? value : selected;
  });
}

export function sqlAggregateOutputType(
  name: SqlAggregateFunctionName,
  source: SqlStudioColumn | null
): SqlStudioColumn["type"] {
  if (
    name === "count"
    || name === "count_if"
    || name === "approx_count_distinct"
  ) return "long";
  if (name === "bool_and" || name === "bool_or" || name === "every") return "boolean";
  if (name === "collect_set" || name === "collect_list") return "array";
  if (name === "percentile") return "double";
  if (
    name === "avg"
    || name === "mean"
    || name === "stddev"
    || name === "stddev_pop"
    || name === "stddev_samp"
    || name === "variance"
    || name === "var_pop"
    || name === "var_samp"
    || name === "skewness"
    || name === "corr"
    || name === "covar_pop"
    || name === "covar_samp"
    || name === "regr_slope"
    || name === "regr_intercept"
  ) return "double";
  return source?.type ?? "double";
}

export function sqlAggregateRequiresNumeric(name: SqlAggregateFunctionName): boolean {
  if (
    name === "percentile"
    || name === "percentile_approx"
    || name === "approx_percentile"
  ) return true;
  return NUMERIC_AGGREGATES.has(name as SqlValueAggregateFunctionName)
    || INTEGER_AGGREGATES.has(name as SqlValueAggregateFunctionName);
}

export function sqlAggregateRequiresInteger(name: SqlAggregateFunctionName): boolean {
  return INTEGER_AGGREGATES.has(name as SqlValueAggregateFunctionName);
}

export function sqlAggregateAcceptsPredicate(name: SqlAggregateFunctionName): boolean {
  return name === "count_if"
    || name === "bool_and"
    || name === "bool_or"
    || name === "every";
}

export function sqlHasAggregateFunction(value: string): boolean {
  return new RegExp(`\\b(?:${AGGREGATE_FUNCTION_PATTERN})\\s*\\(`, "iu").test(value);
}

export function sqlParseAggregateCall(
  value: string
): { name: SqlAggregateFunctionName; operand: string } | null {
  const match = new RegExp(
    `^(${AGGREGATE_FUNCTION_PATTERN})\\s*\\(\\s*([\\s\\S]*?)\\s*\\)$`,
    "iu"
  ).exec(value.trim());
  return match?.[1] && match[2] !== undefined
    ? {
      name: match[1].toLowerCase() as SqlAggregateFunctionName,
      operand: match[2]
    }
    : null;
}

function distinctValues(
  values: Array<Exclude<SqlStudioValue, null>>
): Array<Exclude<SqlStudioValue, null>> {
  const distinct = new Map<string, Exclude<SqlStudioValue, null>>();
  for (const value of values) distinct.set(stableValueKey(value), value);
  return [...distinct.values()];
}

function numericValue(value: Exclude<SqlStudioValue, null>, invalid: InvalidAggregate): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw invalid();
  return value;
}

function integerValue(value: Exclude<SqlStudioValue, null>, invalid: InvalidAggregate): bigint {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) throw invalid();
  return BigInt(value);
}

function booleanValue(value: Exclude<SqlStudioValue, null>, invalid: InvalidAggregate): boolean {
  if (typeof value !== "boolean") throw invalid();
  return value;
}

function compareValues(
  left: Exclude<SqlStudioValue, null>,
  right: Exclude<SqlStudioValue, null>
): number {
  return typeof left === "number" && typeof right === "number"
    ? left - right
    : comparableText(left).localeCompare(comparableText(right));
}

function stableValueKey(value: Exclude<SqlStudioValue, null>): string {
  if (Array.isArray(value)) return `[${value.map((item) => item === null ? "null" : stableValueKey(item)).join(",")}]`;
  if (typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) =>
      `${JSON.stringify(key)}:${value[key] === null ? "null" : stableValueKey(value[key]!)}`
    ).join(",")}}`;
  }
  return `${typeof value}:${JSON.stringify(value)}`;
}

function comparableText(value: Exclude<SqlStudioValue, null>): string {
  return typeof value === "object" ? stableValueKey(value) : String(value);
}
