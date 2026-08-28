import {
  MAX_CALCULATION_STRING_LENGTH,
  type CalculationEvaluationOptions,
  type CalculationExpression,
  type CalculationOperator,
  type CalculationProblem
} from "./calculation.js";

export type CalculationValidationResult =
  | { ok: true; problems: [] }
  | { ok: false; problems: CalculationProblem[] };

const DEFAULT_MAX_DEPTH = 64;
const DEFAULT_MAX_NODES = 4_096;

const EXACT_ARITY: Partial<Record<CalculationOperator, number>> = {
  abs: 1,
  angular_difference_degrees: 2,
  atan2_degrees: 2,
  ceil: 1,
  clamp: 3,
  convert_unit: 3,
  cos_degrees: 1,
  degrees_to_radians: 1,
  date_add_days: 2,
  date_difference_days: 2,
  divide: 2,
  equal: 2,
  exp: 1,
  extract_day: 1,
  extract_hour: 1,
  extract_minute: 1,
  extract_month: 1,
  extract_second: 1,
  extract_year: 1,
  floor: 1,
  greater_than: 2,
  greater_than_or_equal: 2,
  great_circle_distance_meters: 4,
  if: 3,
  initial_bearing_degrees: 4,
  is_null: 1,
  less_than: 2,
  less_than_or_equal: 2,
  log: 1,
  log10: 1,
  lowercase: 1,
  modulo: 2,
  negate: 1,
  normalize_degrees: 1,
  not: 1,
  not_equal: 2,
  power: 2,
  radians_to_degrees: 1,
  replace_all: 3,
  round: 1,
  sign: 1,
  sin_degrees: 1,
  sqrt: 1,
  subtract: 2,
  substring: 3,
  string_contains: 2,
  string_ends_with: 2,
  string_length: 1,
  string_starts_with: 2,
  tan_degrees: 1,
  timestamp_add_days: 2,
  timestamp_add_hours: 2,
  timestamp_add_minutes: 2,
  timestamp_add_seconds: 2,
  timestamp_difference_seconds: 2,
  to_boolean: 1,
  to_date: 1,
  to_number: 1,
  to_string: 1,
  to_timestamp: 1,
  trim: 1,
  uppercase: 1
};

const MINIMUM_ARITY: Partial<Record<CalculationOperator, number>> = {
  add: 1,
  and: 1,
  coalesce: 1,
  concat: 0,
  hypot: 1,
  max: 1,
  min: 1,
  multiply: 1,
  or: 1
};

const OPERATORS = new Set<CalculationOperator>([
  "abs", "add", "and", "angular_difference_degrees", "atan2_degrees", "ceil", "clamp",
  "coalesce", "concat", "convert_unit", "cos_degrees", "divide", "equal", "floor",
  "degrees_to_radians", "exp",
  "date_add_days", "date_difference_days", "extract_day", "extract_hour",
  "extract_minute", "extract_month", "extract_second", "extract_year",
  "greater_than", "greater_than_or_equal", "if", "is_null", "less_than",
  "great_circle_distance_meters", "hypot", "initial_bearing_degrees",
  "less_than_or_equal", "log", "log10", "lowercase", "max", "min", "modulo", "multiply",
  "negate", "normalize_degrees", "not", "not_equal", "or", "power",
  "radians_to_degrees", "replace_all", "round", "sign", "sin_degrees", "sqrt",
  "string_contains", "string_ends_with", "string_length", "string_starts_with",
  "subtract", "substring", "tan_degrees",
  "timestamp_add_days", "timestamp_add_hours", "timestamp_add_minutes",
  "timestamp_add_seconds", "timestamp_difference_seconds", "to_boolean",
  "to_date", "to_number", "to_string", "to_timestamp", "trim", "uppercase"
]);

export function validateCalculationExpression(
  expression: CalculationExpression,
  options: CalculationEvaluationOptions = {}
): CalculationValidationResult {
  const maxDepth = boundedLimit(options.maxDepth, DEFAULT_MAX_DEPTH);
  const maxNodes = boundedLimit(options.maxNodes, DEFAULT_MAX_NODES);
  const problems: CalculationProblem[] = [];
  const state = { nodes: 0, stopped: false };
  visit(expression as unknown, "$", 0, maxDepth, maxNodes, state, problems);
  return problems.length ? { ok: false, problems } : { ok: true, problems: [] };
}

function visit(
  expression: unknown,
  expressionPath: string,
  depth: number,
  maxDepth: number,
  maxNodes: number,
  state: { nodes: number; stopped: boolean },
  problems: CalculationProblem[]
): void {
  if (state.stopped) return;
  if (depth > maxDepth) {
    problems.push(problem("calculation_depth_exceeded", `Calculation depth exceeds ${maxDepth}.`, expressionPath));
    state.stopped = true;
    return;
  }
  state.nodes += 1;
  if (state.nodes > maxNodes) {
    problems.push(problem("calculation_node_limit_exceeded", `Calculation node count exceeds ${maxNodes}.`, expressionPath));
    state.stopped = true;
    return;
  }
  if (!record(expression)) {
    problems.push(problem("calculation_invalid_definition", "Calculation expression must be an object.", expressionPath));
    return;
  }
  if (expression.kind === "literal") {
    if (!primitive(expression.value)) {
      problems.push(problem(
        "calculation_invalid_definition",
        "Calculation literal must be a string, finite number, boolean, or null.",
        `${expressionPath}.value`
      ));
    }
    if (typeof expression.value === "string" && expression.value.length > MAX_CALCULATION_STRING_LENGTH) {
      problems.push(problem(
        "calculation_string_limit_exceeded",
        `Calculation string exceeds ${MAX_CALCULATION_STRING_LENGTH} characters.`,
        `${expressionPath}.value`
      ));
    }
    return;
  }
  if (expression.kind === "input") {
    if (typeof expression.path !== "string" || !safePath(expression.path)) {
      problems.push(problem(
        "calculation_invalid_path",
        `Calculation input path is invalid: ${String(expression.path)}.`,
        `${expressionPath}.path`,
        typeof expression.path === "string" ? expression.path : undefined
      ));
    }
    if ("defaultValue" in expression && !primitive(expression.defaultValue)) {
      problems.push(problem(
        "calculation_invalid_definition",
        "Calculation input default must be a string, finite number, boolean, or null.",
        `${expressionPath}.defaultValue`
      ));
    }
    if (
      typeof expression.defaultValue === "string"
      && expression.defaultValue.length > MAX_CALCULATION_STRING_LENGTH
    ) {
      problems.push(problem(
        "calculation_string_limit_exceeded",
        `Calculation string exceeds ${MAX_CALCULATION_STRING_LENGTH} characters.`,
        `${expressionPath}.defaultValue`
      ));
    }
    return;
  }
  if (expression.kind !== "operator") {
    problems.push(problem(
      "calculation_invalid_definition",
      `Unsupported calculation expression kind: ${String(expression.kind)}.`,
      `${expressionPath}.kind`
    ));
    return;
  }
  if (typeof expression.operator !== "string" || !OPERATORS.has(expression.operator as CalculationOperator)) {
    problems.push(problem(
      "calculation_invalid_operator",
      `Unsupported calculation operator: ${String(expression.operator)}.`,
      `${expressionPath}.operator`
    ));
    return;
  }
  if (!Array.isArray(expression.args)) {
    problems.push(problem(
      "calculation_invalid_definition",
      "Calculation operator requires an args array.",
      `${expressionPath}.args`
    ));
    return;
  }
  const operator = expression.operator as CalculationOperator;
  const expected = EXACT_ARITY[operator];
  const minimum = MINIMUM_ARITY[operator];
  if (expected !== undefined && expression.args.length !== expected) {
    problems.push(problem(
      "calculation_invalid_arity",
      `Calculation operator ${operator} requires ${expected} arguments; received ${expression.args.length}.`,
      expressionPath
    ));
  } else if (minimum !== undefined && expression.args.length < minimum) {
    problems.push(problem(
      "calculation_invalid_arity",
      `Calculation operator ${operator} requires at least ${minimum} arguments; received ${expression.args.length}.`,
      expressionPath
    ));
  }
  expression.args.forEach((arg, index) => {
    visit(arg, `${expressionPath}.args[${index}]`, depth + 1, maxDepth, maxNodes, state, problems);
  });
}

function record(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function primitive(value: unknown): boolean {
  return value === null
    || typeof value === "string"
    || typeof value === "boolean"
    || (typeof value === "number" && Number.isFinite(value));
}

function safePath(path: string): boolean {
  const segments = path.split(".");
  return segments.length > 0
    && segments.every((segment) =>
      Boolean(segment)
      && segment !== "__proto__"
      && segment !== "prototype"
      && segment !== "constructor"
    );
}

function boundedLimit(value: number | undefined, fallback: number): number {
  return Number.isInteger(value) && (value ?? 0) > 0 ? value! : fallback;
}

function problem(
  code: CalculationProblem["code"],
  message: string,
  expressionPath: string,
  inputPath?: string
): CalculationProblem {
  return { code, message, expressionPath, ...(inputPath ? { inputPath } : {}) };
}
