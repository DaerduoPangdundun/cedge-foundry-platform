import type {
  SqlStudioColumnType,
  SqlStudioValue
} from "#shared/sql-studio";
import type { SqlStudioServiceError } from "../support/platform_sql_studio_internal.js";

type InvalidNullExpression = () => SqlStudioServiceError;

export type SqlNullFunctionName =
  | "coalesce"
  | "nullif"
  | "nvl"
  | "ifnull"
  | "nvl2"
  | "greatest"
  | "least";

const NULL_FUNCTIONS = new Set<SqlNullFunctionName>([
  "coalesce",
  "nullif",
  "nvl",
  "ifnull",
  "nvl2",
  "greatest",
  "least"
]);

export function sqlNullFunctionName(value: string): SqlNullFunctionName | null {
  const normalized = value.toLowerCase() as SqlNullFunctionName;
  return NULL_FUNCTIONS.has(normalized) ? normalized : null;
}

export function sqlEvaluateNullFunction(
  name: SqlNullFunctionName,
  values: SqlStudioValue[],
  invalid: InvalidNullExpression
): SqlStudioValue {
  if (name === "coalesce") return values.find((value) => value !== null) ?? null;
  if (name === "nullif") return values[0] === values[1] ? null : values[0] ?? null;
  if (name === "nvl" || name === "ifnull") return values[0] ?? values[1] ?? null;
  if (name === "nvl2") return values[0] === null ? values[2] ?? null : values[1] ?? null;
  if (name === "greatest" || name === "least") return extremumValue(name, values);
  throw invalid();
}

export function sqlNullFunctionType(
  name: SqlNullFunctionName,
  argumentTypes: SqlStudioColumnType[]
): SqlStudioColumnType {
  if (name === "nullif") return argumentTypes[0] ?? "string";
  if (name === "nvl2") return mergedType(argumentTypes.slice(1));
  return mergedType(argumentTypes);
}

export function sqlValidateNullFunctionArguments(
  name: SqlNullFunctionName,
  argumentTypes: SqlStudioColumnType[],
  invalid: InvalidNullExpression
): void {
  const count = argumentTypes.length;
  if (["coalesce", "greatest", "least"].includes(name)) {
    if (count < 1) throw invalid();
    return;
  }
  const expected = name === "nvl2" ? 3 : 2;
  if (count !== expected) throw invalid();
}

function extremumValue(
  name: "greatest" | "least",
  values: SqlStudioValue[]
): SqlStudioValue {
  const active = values.filter((value): value is Exclude<SqlStudioValue, null> => value !== null);
  if (!active.length) return null;
  return active.slice(1).reduce((selected, value) => {
    const comparison = compareValues(value, selected);
    return name === "greatest"
      ? comparison > 0 ? value : selected
      : comparison < 0 ? value : selected;
  }, active[0]!);
}

function compareValues(
  left: Exclude<SqlStudioValue, null>,
  right: Exclude<SqlStudioValue, null>
): number {
  return typeof left === "number" && typeof right === "number"
    ? left - right
    : String(left).localeCompare(String(right));
}

function mergedType(types: SqlStudioColumnType[]): SqlStudioColumnType {
  if (types.every((type) => type === "boolean")) return "boolean";
  if (types.includes("string")) return "string";
  if (types.includes("timestamp")) return "timestamp";
  if (types.includes("date")) return "date";
  if (types.includes("struct")) return "struct";
  if (types.includes("map")) return "map";
  if (types.includes("array")) return "array";
  return types.includes("double") ? "double" : "long";
}
