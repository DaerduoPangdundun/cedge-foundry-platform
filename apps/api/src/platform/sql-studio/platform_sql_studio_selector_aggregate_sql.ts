import type { SqlStudioValue } from "#shared/sql-studio";
import type {
  SqlAggregateFunctionName,
  SqlSelectorAggregateFunctionName
} from "./platform_sql_studio_aggregate_kernel.js";

export interface SqlSelectorAggregateInput {
  name: SqlSelectorAggregateFunctionName;
  values: SqlStudioValue[];
  orderValues?: SqlStudioValue[];
  ignoreNulls: boolean;
}

export function sqlIsSelectorAggregate(
  name: SqlAggregateFunctionName
): name is SqlSelectorAggregateFunctionName {
  return name === "min_by"
    || name === "max_by"
    || name === "first"
    || name === "last";
}

export function sqlSelectorAggregateEvaluate(
  input: SqlSelectorAggregateInput
): SqlStudioValue {
  if (input.name === "first" || input.name === "last") {
    const values = input.ignoreNulls
      ? input.values.filter((value) => value !== null)
      : input.values;
    return (input.name === "first" ? values[0] : values.at(-1)) ?? null;
  }

  const orderValues = input.orderValues ?? [];
  let selectedIndex = -1;
  for (let index = 0; index < orderValues.length; index += 1) {
    const candidate = orderValues[index] ?? null;
    if (candidate === null) continue;
    if (selectedIndex < 0) {
      selectedIndex = index;
      continue;
    }
    const selected = orderValues[selectedIndex]!;
    const comparison = compareValues(candidate, selected);
    if (
      (input.name === "min_by" && comparison < 0)
      || (input.name === "max_by" && comparison > 0)
    ) selectedIndex = index;
  }
  return selectedIndex < 0 ? null : input.values[selectedIndex] ?? null;
}

function compareValues(
  left: Exclude<SqlStudioValue, null>,
  right: Exclude<SqlStudioValue, null>
): number {
  return typeof left === "number" && typeof right === "number"
    ? left - right
    : comparableText(left).localeCompare(comparableText(right));
}

function comparableText(value: Exclude<SqlStudioValue, null>): string {
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}
