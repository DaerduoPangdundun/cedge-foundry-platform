import type {
  CalculationExpression,
  CalculationOperator,
  CalculationPrimitive,
  CalculationValueType
} from "./calculation.js";

export type CalculationInferredType = CalculationValueType | "null" | "mixed" | "unknown";

export interface CalculationExpressionAnalysis {
  inputPaths: string[];
  operators: CalculationOperator[];
  nodeCount: number;
  maxDepth: number;
  inferredType: CalculationInferredType;
}

const NUMBER_OPERATORS = new Set<CalculationOperator>([
  "abs",
  "add",
  "angular_difference_degrees",
  "atan2_degrees",
  "ceil",
  "clamp",
  "convert_unit",
  "cos_degrees",
  "degrees_to_radians",
  "divide",
  "date_difference_days",
  "extract_day",
  "extract_hour",
  "extract_minute",
  "extract_month",
  "extract_second",
  "extract_year",
  "exp",
  "floor",
  "great_circle_distance_meters",
  "initial_bearing_degrees",
  "hypot",
  "log",
  "log10",
  "max",
  "min",
  "modulo",
  "multiply",
  "negate",
  "normalize_degrees",
  "power",
  "radians_to_degrees",
  "round",
  "sign",
  "sin_degrees",
  "sqrt",
  "string_length",
  "subtract",
  "tan_degrees",
  "timestamp_difference_seconds",
  "to_number"
]);

const BOOLEAN_OPERATORS = new Set<CalculationOperator>([
  "and",
  "equal",
  "greater_than",
  "greater_than_or_equal",
  "is_null",
  "less_than",
  "less_than_or_equal",
  "not",
  "not_equal",
  "or",
  "string_contains",
  "string_ends_with",
  "string_starts_with",
  "to_boolean"
]);

const STRING_OPERATORS = new Set<CalculationOperator>([
  "concat",
  "lowercase",
  "replace_all",
  "substring",
  "to_string",
  "trim",
  "uppercase"
]);

const DATE_OPERATORS = new Set<CalculationOperator>([
  "date_add_days",
  "to_date"
]);

const TIMESTAMP_OPERATORS = new Set<CalculationOperator>([
  "timestamp_add_days",
  "timestamp_add_hours",
  "timestamp_add_minutes",
  "timestamp_add_seconds",
  "to_timestamp"
]);

export function analyzeCalculationExpression(
  expression: CalculationExpression
): CalculationExpressionAnalysis {
  const inputPaths = new Set<string>();
  const operators = new Set<CalculationOperator>();
  let nodeCount = 0;
  let maxDepth = 0;

  function visit(node: CalculationExpression, depth: number): CalculationInferredType {
    nodeCount += 1;
    maxDepth = Math.max(maxDepth, depth);
    if (node.kind === "literal") return primitiveType(node.value);
    if (node.kind === "input") {
      inputPaths.add(node.path);
      return node.defaultValue === undefined ? "unknown" : primitiveType(node.defaultValue);
    }
    operators.add(node.operator);
    const childTypes = node.args.map((child) => visit(child, depth + 1));
    if (NUMBER_OPERATORS.has(node.operator)) return "number";
    if (BOOLEAN_OPERATORS.has(node.operator)) return "boolean";
    if (DATE_OPERATORS.has(node.operator)) return "date";
    if (TIMESTAMP_OPERATORS.has(node.operator)) return "timestamp";
    if (STRING_OPERATORS.has(node.operator)) return "string";
    if (node.operator === "if") return mergeTypes(childTypes.slice(1));
    if (node.operator === "coalesce") return mergeTypes(childTypes.filter((type) => type !== "null"));
    return "unknown";
  }

  const inferredType = visit(expression, 0);
  return {
    inputPaths: [...inputPaths].sort(),
    operators: [...operators].sort(),
    nodeCount,
    maxDepth,
    inferredType
  };
}

function primitiveType(value: CalculationPrimitive): CalculationInferredType {
  if (value === null) return "null";
  if (typeof value === "number") return "number";
  if (typeof value === "boolean") return "boolean";
  return "string";
}

function mergeTypes(types: CalculationInferredType[]): CalculationInferredType {
  const concrete = new Set(types.filter((type) => type !== "unknown"));
  if (!concrete.size) return "unknown";
  if (concrete.size === 1) return concrete.values().next().value ?? "unknown";
  if (concrete.size === 2 && concrete.has("null")) {
    return [...concrete].find((type) => type !== "null") ?? "null";
  }
  return "mixed";
}
