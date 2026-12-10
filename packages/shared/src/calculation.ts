import { convertCalculationUnit } from "./calculation_units.js";
import {
  isPlatformNumericValueType,
  matchesPlatformNumericValueType
} from "./numeric_types.js";
import {
  addCalculationDateDays,
  addCalculationTimestampMilliseconds,
  calculationDateFromTemporal,
  calculationTemporalEpoch,
  calculationTemporalPart,
  calculationTimestampFromTemporal,
  differenceCalculationTemporal,
  normalizeCalculationTemporal
} from "./domains/calculation/calculation_temporal.js";
import {
  spatialGreatCircleDistanceMeters,
  spatialPosition
} from "./spatial.js";

export type CalculationPrimitive = string | number | boolean | null;

export type CalculationOperator =
  | "abs"
  | "add"
  | "and"
  | "angular_difference_degrees"
  | "atan2_degrees"
  | "ceil"
  | "clamp"
  | "coalesce"
  | "concat"
  | "convert_unit"
  | "cos_degrees"
  | "degrees_to_radians"
  | "date_add_days"
  | "date_difference_days"
  | "divide"
  | "equal"
  | "exp"
  | "floor"
  | "extract_day"
  | "extract_hour"
  | "extract_minute"
  | "extract_month"
  | "extract_second"
  | "extract_year"
  | "greater_than"
  | "greater_than_or_equal"
  | "great_circle_distance_meters"
  | "if"
  | "initial_bearing_degrees"
  | "is_null"
  | "hypot"
  | "less_than"
  | "less_than_or_equal"
  | "log"
  | "log10"
  | "lowercase"
  | "max"
  | "min"
  | "modulo"
  | "multiply"
  | "negate"
  | "normalize_degrees"
  | "not"
  | "not_equal"
  | "or"
  | "power"
  | "round"
  | "radians_to_degrees"
  | "replace_all"
  | "sign"
  | "sin_degrees"
  | "sqrt"
  | "subtract"
  | "substring"
  | "tan_degrees"
  | "timestamp_add_days"
  | "timestamp_add_hours"
  | "timestamp_add_minutes"
  | "timestamp_add_seconds"
  | "timestamp_difference_seconds"
  | "to_boolean"
  | "to_date"
  | "to_number"
  | "to_string"
  | "to_timestamp"
  | "trim"
  | "string_contains"
  | "string_ends_with"
  | "string_length"
  | "string_starts_with"
  | "uppercase";

export type CalculationExpression =
  | { kind: "literal"; value: CalculationPrimitive }
  | { kind: "input"; path: string; defaultValue?: CalculationPrimitive }
  | { kind: "operator"; operator: CalculationOperator; args: CalculationExpression[] };

export type CalculationValueType =
  | "boolean"
  | "date"
  | "number"
  | "double"
  | "float"
  | "integer"
  | "long"
  | "short"
  | "string"
  | "timestamp";

export interface CalculationInputDefinition {
  id: string;
  type: CalculationValueType;
  required: boolean;
  unit?: string;
  description?: string;
}

export interface CalculationOutputDefinition {
  type: CalculationValueType;
  unit?: string;
  minimum?: number;
  maximum?: number;
}

export interface CalculationDefinition {
  id: string;
  version: string;
  title: string;
  description?: string;
  inputs: CalculationInputDefinition[];
  output: CalculationOutputDefinition;
  expression: CalculationExpression;
}

export type CalculationProblemCode =
  | "calculation_batch_limit_exceeded"
  | "calculation_bucket_limit_exceeded"
  | "calculation_collection_limit_exceeded"
  | "calculation_duplicate_identity"
  | "calculation_depth_exceeded"
  | "calculation_division_by_zero"
  | "calculation_input_missing"
  | "calculation_input_type_mismatch"
  | "calculation_invalid_arity"
  | "calculation_invalid_definition"
  | "calculation_invalid_date"
  | "calculation_invalid_number"
  | "calculation_invalid_operator"
  | "calculation_invalid_path"
  | "calculation_invalid_timestamp"
  | "calculation_node_limit_exceeded"
  | "calculation_non_finite_result"
  | "calculation_output_out_of_range"
  | "calculation_output_type_mismatch"
  | "calculation_string_limit_exceeded";

export interface CalculationProblem {
  code: CalculationProblemCode;
  message: string;
  expressionPath: string;
  inputPath?: string;
  objectId?: string;
}

export type CalculationEvaluationResult =
  | { ok: true; value: CalculationPrimitive; problems: [] }
  | { ok: false; value: null; problems: CalculationProblem[] };

export interface CalculationEvaluationOptions {
  maxDepth?: number;
  maxNodes?: number;
}

export interface CalculationBatchItem {
  objectId: string;
  inputs: Record<string, unknown>;
}

export type CalculationBatchEvaluationResult =
  | { ok: true; values: Record<string, CalculationPrimitive>; problems: [] }
  | { ok: false; values: Record<string, never>; problems: CalculationProblem[] };

const DEFAULT_MAX_DEPTH = 64;
const DEFAULT_MAX_NODES = 4_096;
const DEFAULT_MAX_BATCH_SIZE = 10_000;
export const MAX_CALCULATION_STRING_LENGTH = 1_000_000;

class CalculationEvaluationError extends Error {
  constructor(readonly problem: CalculationProblem) {
    super(problem.message);
  }
}

export function evaluateCalculation(
  expression: CalculationExpression,
  inputs: Record<string, unknown>,
  options: CalculationEvaluationOptions = {}
): CalculationEvaluationResult {
  const state = {
    maxDepth: boundedLimit(options.maxDepth, DEFAULT_MAX_DEPTH),
    maxNodes: boundedLimit(options.maxNodes, DEFAULT_MAX_NODES),
    nodes: 0
  };
  try {
    return {
      ok: true,
      value: evaluateExpression(expression, inputs, "$", 0, state),
      problems: []
    };
  } catch (error) {
    if (error instanceof CalculationEvaluationError) {
      return { ok: false, value: null, problems: [error.problem] };
    }
    throw error;
  }
}

export function evaluateCalculationDefinition(
  definition: CalculationDefinition,
  inputs: Record<string, unknown>,
  options: CalculationEvaluationOptions = {}
): CalculationEvaluationResult {
  const definitionProblem = validateDefinition(definition, inputs);
  if (definitionProblem) return { ok: false, value: null, problems: [definitionProblem] };
  const result = evaluateCalculation(definition.expression, inputs, options);
  if (!result.ok) return result;
  const outputProblem = validateOutput(definition.output, result.value);
  return outputProblem
    ? { ok: false, value: null, problems: [outputProblem] }
    : result;
}

/**
 * Evaluates an expression independently for every object and returns the
 * object-keyed primitive map required by Map Function styling.
 */
export function evaluateCalculationBatch(
  expression: CalculationExpression,
  items: readonly CalculationBatchItem[],
  options: CalculationEvaluationOptions & { maxBatchSize?: number } = {}
): CalculationBatchEvaluationResult {
  const maxBatchSize = boundedLimit(options.maxBatchSize, DEFAULT_MAX_BATCH_SIZE);
  if (items.length > maxBatchSize) {
    return {
      ok: false,
      values: {},
      problems: [problem(
        "calculation_batch_limit_exceeded",
        `Calculation batch size exceeds ${maxBatchSize}.`,
        "$"
      )]
    };
  }
  const values: Record<string, CalculationPrimitive> = Object.create(null) as Record<string, CalculationPrimitive>;
  const identities = new Set<string>();
  for (const item of items) {
    const objectId = item.objectId.trim();
    if (!safeIdentity(objectId) || identities.has(objectId)) {
      return {
        ok: false,
        values: {},
        problems: [{
          ...problem(
            identities.has(objectId) ? "calculation_duplicate_identity" : "calculation_invalid_path",
            identities.has(objectId)
              ? `Calculation batch identity is duplicated: ${objectId}.`
              : `Calculation batch identity is invalid: ${item.objectId}.`,
            "$"
          ),
          objectId: item.objectId
        }]
      };
    }
    identities.add(objectId);
    const result = evaluateCalculation(expression, item.inputs, options);
    if (!result.ok) {
      return {
        ok: false,
        values: {},
        problems: result.problems.map((entry) => ({ ...entry, objectId }))
      };
    }
    values[objectId] = result.value;
  }
  return { ok: true, values, problems: [] };
}

function evaluateExpression(
  expression: CalculationExpression,
  inputs: Record<string, unknown>,
  expressionPath: string,
  depth: number,
  state: { maxDepth: number; maxNodes: number; nodes: number }
): CalculationPrimitive {
  if (depth > state.maxDepth) {
    fail("calculation_depth_exceeded", `Calculation depth exceeds ${state.maxDepth}.`, expressionPath);
  }
  state.nodes += 1;
  if (state.nodes > state.maxNodes) {
    fail("calculation_node_limit_exceeded", `Calculation node count exceeds ${state.maxNodes}.`, expressionPath);
  }
  if (!expression || typeof expression !== "object") {
    fail("calculation_invalid_definition", "Calculation expression must be an object.", expressionPath);
  }
  if (expression.kind === "literal") return primitive(expression.value, expressionPath);
  if (expression.kind === "input") {
    const resolved = resolveInput(inputs, expression.path);
    if (resolved === undefined) {
      if ("defaultValue" in expression) return primitive(expression.defaultValue ?? null, expressionPath);
      fail("calculation_input_missing", `Calculation input is missing: ${expression.path}.`, expressionPath, expression.path);
    }
    return primitive(resolved, expressionPath, expression.path);
  }
  if (expression.kind !== "operator" || !Array.isArray(expression.args)) {
    fail("calculation_invalid_definition", "Calculation operator requires an args array.", expressionPath);
  }
  if (expression.operator === "if") {
    requireExpressionArity(expression.args, 3, expression.operator, expressionPath);
    const condition = evaluateExpression(expression.args[0]!, inputs, `${expressionPath}.args[0]`, depth + 1, state);
    const selected = boolean(condition, expressionPath) ? 1 : 2;
    return evaluateExpression(expression.args[selected]!, inputs, `${expressionPath}.args[${selected}]`, depth + 1, state);
  }
  if (expression.operator === "coalesce") {
    requireMinimumExpressionArity(expression.args, 1, expression.operator, expressionPath);
    for (let index = 0; index < expression.args.length; index += 1) {
      const value = evaluateExpression(expression.args[index]!, inputs, `${expressionPath}.args[${index}]`, depth + 1, state);
      if (value !== null) return value;
    }
    return null;
  }
  if (expression.operator === "and" || expression.operator === "or") {
    requireMinimumExpressionArity(expression.args, 1, expression.operator, expressionPath);
    for (let index = 0; index < expression.args.length; index += 1) {
      const value = boolean(
        evaluateExpression(expression.args[index]!, inputs, `${expressionPath}.args[${index}]`, depth + 1, state),
        expressionPath
      );
      if (expression.operator === "and" && !value) return false;
      if (expression.operator === "or" && value) return true;
    }
    return expression.operator === "and";
  }
  const values = expression.args.map((arg, index) =>
    evaluateExpression(arg, inputs, `${expressionPath}.args[${index}]`, depth + 1, state)
  );
  return applyOperator(expression.operator, values, expressionPath);
}

function applyOperator(
  operator: CalculationOperator,
  values: CalculationPrimitive[],
  expressionPath: string
): CalculationPrimitive {
  switch (operator) {
    case "add":
      requireMinimumArity(values, 1, operator, expressionPath);
      return finite(values.reduce<number>((sum, value) => sum + number(value, expressionPath), 0), expressionPath);
    case "subtract":
      requireArity(values, 2, operator, expressionPath);
      return finite(number(values[0], expressionPath) - number(values[1], expressionPath), expressionPath);
    case "multiply":
      requireMinimumArity(values, 1, operator, expressionPath);
      return finite(values.reduce<number>((product, value) => product * number(value, expressionPath), 1), expressionPath);
    case "divide": {
      requireArity(values, 2, operator, expressionPath);
      const divisor = number(values[1], expressionPath);
      if (divisor === 0) fail("calculation_division_by_zero", "Calculation cannot divide by zero.", expressionPath);
      return finite(number(values[0], expressionPath) / divisor, expressionPath);
    }
    case "modulo": {
      requireArity(values, 2, operator, expressionPath);
      const divisor = number(values[1], expressionPath);
      if (divisor === 0) fail("calculation_division_by_zero", "Calculation cannot divide by zero.", expressionPath);
      return finite(number(values[0], expressionPath) % divisor, expressionPath);
    }
    case "power":
      requireArity(values, 2, operator, expressionPath);
      return finite(number(values[0], expressionPath) ** number(values[1], expressionPath), expressionPath);
    case "min":
      requireMinimumArity(values, 1, operator, expressionPath);
      return Math.min(...values.map((value) => number(value, expressionPath)));
    case "max":
      requireMinimumArity(values, 1, operator, expressionPath);
      return Math.max(...values.map((value) => number(value, expressionPath)));
    case "clamp": {
      requireArity(values, 3, operator, expressionPath);
      const value = number(values[0], expressionPath);
      const minimum = number(values[1], expressionPath);
      const maximum = number(values[2], expressionPath);
      if (minimum > maximum) fail("calculation_invalid_definition", "Clamp minimum cannot exceed maximum.", expressionPath);
      return Math.min(maximum, Math.max(minimum, value));
    }
    case "abs":
      return unaryNumber(values, operator, expressionPath, Math.abs);
    case "negate":
      return unaryNumber(values, operator, expressionPath, (value) => -value);
    case "round":
      return unaryNumber(values, operator, expressionPath, Math.round);
    case "floor":
      return unaryNumber(values, operator, expressionPath, Math.floor);
    case "ceil":
      return unaryNumber(values, operator, expressionPath, Math.ceil);
    case "sqrt":
      return unaryNumber(values, operator, expressionPath, Math.sqrt);
    case "log":
      return unaryNumber(values, operator, expressionPath, Math.log);
    case "log10":
      return unaryNumber(values, operator, expressionPath, Math.log10);
    case "exp":
      return unaryNumber(values, operator, expressionPath, Math.exp);
    case "sign":
      return unaryNumber(values, operator, expressionPath, Math.sign);
    case "degrees_to_radians":
      return unaryNumber(values, operator, expressionPath, degreesToRadians);
    case "radians_to_degrees":
      return unaryNumber(values, operator, expressionPath, (value) => value * 180 / Math.PI);
    case "atan2_degrees":
      requireArity(values, 2, operator, expressionPath);
      return finite(
        Math.atan2(number(values[0], expressionPath), number(values[1], expressionPath)) * 180 / Math.PI,
        expressionPath
      );
    case "hypot":
      requireMinimumArity(values, 1, operator, expressionPath);
      return finite(Math.hypot(...values.map((value) => number(value, expressionPath))), expressionPath);
    case "sin_degrees":
      return unaryNumber(values, operator, expressionPath, (value) => Math.sin(degreesToRadians(value)));
    case "cos_degrees":
      return unaryNumber(values, operator, expressionPath, (value) => Math.cos(degreesToRadians(value)));
    case "tan_degrees":
      return unaryNumber(values, operator, expressionPath, (value) => Math.tan(degreesToRadians(value)));
    case "normalize_degrees":
      return unaryNumber(values, operator, expressionPath, normalizeDegrees);
    case "angular_difference_degrees": {
      requireArity(values, 2, operator, expressionPath);
      const left = normalizeDegrees(number(values[0], expressionPath));
      const right = normalizeDegrees(number(values[1], expressionPath));
      return Math.abs(((left - right + 540) % 360) - 180);
    }
    case "great_circle_distance_meters": {
      requireArity(values, 4, operator, expressionPath);
      const [latitudeA, longitudeA, latitudeB, longitudeB] =
        geographicCoordinates(values, expressionPath);
      return finite(
        spatialGreatCircleDistanceMeters(
          [longitudeA, latitudeA],
          [longitudeB, latitudeB]
        ),
        expressionPath
      );
    }
    case "initial_bearing_degrees": {
      requireArity(values, 4, operator, expressionPath);
      const [latitudeA, longitudeA, latitudeB, longitudeB] =
        geographicCoordinates(values, expressionPath);
      const latitudeARadians = degreesToRadians(latitudeA);
      const latitudeBRadians = degreesToRadians(latitudeB);
      const longitudeDelta = degreesToRadians(longitudeB - longitudeA);
      const y = Math.sin(longitudeDelta) * Math.cos(latitudeBRadians);
      const x = Math.cos(latitudeARadians) * Math.sin(latitudeBRadians)
        - Math.sin(latitudeARadians) * Math.cos(latitudeBRadians) * Math.cos(longitudeDelta);
      return normalizeDegrees(Math.atan2(y, x) * 180 / Math.PI);
    }
    case "equal":
      requireArity(values, 2, operator, expressionPath);
      return values[0] === values[1];
    case "not_equal":
      requireArity(values, 2, operator, expressionPath);
      return values[0] !== values[1];
    case "greater_than":
      return compare(values, operator, expressionPath, (left, right) => left > right);
    case "greater_than_or_equal":
      return compare(values, operator, expressionPath, (left, right) => left >= right);
    case "less_than":
      return compare(values, operator, expressionPath, (left, right) => left < right);
    case "less_than_or_equal":
      return compare(values, operator, expressionPath, (left, right) => left <= right);
    case "and":
      requireMinimumArity(values, 1, operator, expressionPath);
      return values.every((value) => boolean(value, expressionPath));
    case "or":
      requireMinimumArity(values, 1, operator, expressionPath);
      return values.some((value) => boolean(value, expressionPath));
    case "not":
      requireArity(values, 1, operator, expressionPath);
      return !boolean(values[0], expressionPath);
    case "if":
      requireArity(values, 3, operator, expressionPath);
      return boolean(values[0], expressionPath) ? values[1] ?? null : values[2] ?? null;
    case "coalesce":
      requireMinimumArity(values, 1, operator, expressionPath);
      return values.find((value) => value !== null) ?? null;
    case "concat":
      return boundedString(
        values.map((value) => value === null ? "" : String(value)).join(""),
        expressionPath
      );
    case "lowercase":
      requireArity(values, 1, operator, expressionPath);
      return boundedString(text(values[0], expressionPath).toLowerCase(), expressionPath);
    case "uppercase":
      requireArity(values, 1, operator, expressionPath);
      return boundedString(text(values[0], expressionPath).toUpperCase(), expressionPath);
    case "trim":
      requireArity(values, 1, operator, expressionPath);
      return text(values[0], expressionPath).trim();
    case "string_length":
      requireArity(values, 1, operator, expressionPath);
      return text(values[0], expressionPath).length;
    case "string_contains":
      requireArity(values, 2, operator, expressionPath);
      return text(values[0], expressionPath).includes(text(values[1], expressionPath));
    case "string_starts_with":
      requireArity(values, 2, operator, expressionPath);
      return text(values[0], expressionPath).startsWith(text(values[1], expressionPath));
    case "string_ends_with":
      requireArity(values, 2, operator, expressionPath);
      return text(values[0], expressionPath).endsWith(text(values[1], expressionPath));
    case "replace_all": {
      requireArity(values, 3, operator, expressionPath);
      const source = text(values[0], expressionPath);
      const search = text(values[1], expressionPath);
      if (!search) {
        fail("calculation_invalid_definition", "replaceAll search text cannot be empty.", expressionPath);
      }
      return boundedString(
        source.split(search).join(text(values[2], expressionPath)),
        expressionPath
      );
    }
    case "substring": {
      requireArity(values, 3, operator, expressionPath);
      const start = nonNegativeSafeInteger(values[1], expressionPath, "start");
      const length = nonNegativeSafeInteger(values[2], expressionPath, "length");
      return text(values[0], expressionPath).slice(start, start + length);
    }
    case "convert_unit": {
      requireArity(values, 3, operator, expressionPath);
      const fromUnit = string(values[1], expressionPath);
      const toUnit = string(values[2], expressionPath);
      const converted = convertCalculationUnit(number(values[0], expressionPath), fromUnit, toUnit);
      if (!converted.ok) {
        fail("calculation_invalid_definition", converted.error, expressionPath);
      }
      return finite(converted.value, expressionPath);
    }
    case "to_date":
      requireArity(values, 1, operator, expressionPath);
      return temporalValue(calculationDateFromTemporal(values[0]), "calculation_invalid_date", expressionPath);
    case "to_timestamp":
      requireArity(values, 1, operator, expressionPath);
      return temporalValue(calculationTimestampFromTemporal(values[0]), "calculation_invalid_timestamp", expressionPath);
    case "date_add_days":
      requireArity(values, 2, operator, expressionPath);
      return temporalValue(
        addCalculationDateDays(values[0], number(values[1], expressionPath)),
        "calculation_invalid_date",
        expressionPath
      );
    case "timestamp_add_days":
      return addTimestamp(values, operator, expressionPath, 86_400_000);
    case "timestamp_add_hours":
      return addTimestamp(values, operator, expressionPath, 3_600_000);
    case "timestamp_add_minutes":
      return addTimestamp(values, operator, expressionPath, 60_000);
    case "timestamp_add_seconds":
      return addTimestamp(values, operator, expressionPath, 1_000);
    case "date_difference_days":
      return temporalDifference(values, operator, expressionPath, "date", 86_400_000);
    case "timestamp_difference_seconds":
      return temporalDifference(values, operator, expressionPath, "timestamp", 1_000);
    case "extract_year":
      return extractTemporalPart(values, operator, expressionPath, "year");
    case "extract_month":
      return extractTemporalPart(values, operator, expressionPath, "month");
    case "extract_day":
      return extractTemporalPart(values, operator, expressionPath, "day");
    case "extract_hour":
      return extractTemporalPart(values, operator, expressionPath, "hour");
    case "extract_minute":
      return extractTemporalPart(values, operator, expressionPath, "minute");
    case "extract_second":
      return extractTemporalPart(values, operator, expressionPath, "second");
    case "is_null":
      requireArity(values, 1, operator, expressionPath);
      return values[0] === null;
    case "to_number":
      requireArity(values, 1, operator, expressionPath);
      return number(values[0], expressionPath);
    case "to_string":
      requireArity(values, 1, operator, expressionPath);
      return boundedString(values[0] === null ? "" : String(values[0]), expressionPath);
    case "to_boolean":
      requireArity(values, 1, operator, expressionPath);
      return boolean(values[0], expressionPath);
    default:
      fail("calculation_invalid_operator", `Unsupported calculation operator: ${String(operator)}.`, expressionPath);
  }
}

function geographicCoordinates(
  values: CalculationPrimitive[],
  expressionPath: string
): [number, number, number, number] {
  const coordinates = values.map((value) => number(value, expressionPath));
  const [latitudeA, longitudeA, latitudeB, longitudeB] = coordinates;
  if (!spatialPosition(longitudeA, latitudeA) || !spatialPosition(longitudeB, latitudeB)) {
    fail(
      "calculation_invalid_number",
      "Geographic latitude must be between -90 and 90 and longitude between -180 and 180.",
      expressionPath
    );
  }
  return [latitudeA!, longitudeA!, latitudeB!, longitudeB!];
}

function validateDefinition(
  definition: CalculationDefinition,
  inputs: Record<string, unknown>
): CalculationProblem | null {
  if (!definition.id.trim() || !definition.version.trim() || !definition.title.trim()) {
    return problem("calculation_invalid_definition", "Calculation definition requires id, version, and title.", "$");
  }
  const ids = new Set<string>();
  for (const input of definition.inputs) {
    if (!input.id.trim() || ids.has(input.id)) {
      return problem("calculation_invalid_definition", `Calculation input id is missing or duplicated: ${input.id}.`, "$");
    }
    ids.add(input.id);
    if (input.required && resolveInput(inputs, input.id) === undefined) {
      return problem("calculation_input_missing", `Required calculation input is missing: ${input.id}.`, "$", input.id);
    }
    const value = resolveInput(inputs, input.id);
    if (value !== undefined && !valueMatchesCalculationType(value, input.type)) {
      return problem(
        "calculation_input_type_mismatch",
        `Calculation input ${input.id} must be ${input.type}.`,
        "$",
        input.id
      );
    }
  }
  return null;
}

function validateOutput(
  output: CalculationOutputDefinition,
  value: CalculationPrimitive
): CalculationProblem | null {
  if (value === null || !valueMatchesCalculationType(value, output.type)) {
    return problem("calculation_output_type_mismatch", `Calculation output must be ${output.type}.`, "$");
  }
  if (isPlatformNumericValueType(output.type)) {
    const numericValue = value as number;
    if (!Number.isFinite(numericValue)) {
      return problem("calculation_non_finite_result", "Calculation output must be finite.", "$");
    }
    if (
      (output.minimum !== undefined && numericValue < output.minimum)
      || (output.maximum !== undefined && numericValue > output.maximum)
    ) {
      return problem("calculation_output_out_of_range", "Calculation output is outside its declared range.", "$");
    }
  }
  return null;
}

function resolveInput(inputs: Record<string, unknown>, path: string): unknown {
  const segments = path.split(".");
  if (!segments.length || segments.some((segment) => !segment || segment === "__proto__" || segment === "prototype" || segment === "constructor")) {
    fail("calculation_invalid_path", `Calculation input path is invalid: ${path}.`, "$", path);
  }
  let current: unknown = inputs;
  for (const segment of segments) {
    if (!current || typeof current !== "object" || Array.isArray(current)) return undefined;
    if (!Object.prototype.hasOwnProperty.call(current, segment)) return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

function safeIdentity(value: string): boolean {
  return Boolean(value)
    && value !== "__proto__"
    && value !== "prototype"
    && value !== "constructor";
}

function primitive(value: unknown, expressionPath: string, inputPath?: string): CalculationPrimitive {
  if (typeof value === "string") return boundedString(value, expressionPath);
  if (value === null || typeof value === "boolean") return value;
  if (typeof value === "number") return finite(value, expressionPath);
  fail(
    "calculation_output_type_mismatch",
    "Calculation values must be strings, finite numbers, booleans, or null.",
    expressionPath,
    inputPath
  );
}

function number(value: CalculationPrimitive | undefined, expressionPath: string): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  fail("calculation_invalid_number", `Expected a finite number, received ${String(value)}.`, expressionPath);
}

function boolean(value: CalculationPrimitive | undefined, expressionPath: string): boolean {
  if (typeof value === "boolean") return value;
  if (value === "true" || value === 1) return true;
  if (value === "false" || value === 0) return false;
  fail("calculation_output_type_mismatch", `Expected a boolean, received ${String(value)}.`, expressionPath);
}

function string(value: CalculationPrimitive | undefined, expressionPath: string): string {
  if (typeof value === "string" && value.trim()) return value;
  fail("calculation_output_type_mismatch", `Expected a non-empty string, received ${String(value)}.`, expressionPath);
}

function text(value: CalculationPrimitive | undefined, expressionPath: string): string {
  if (typeof value === "string") return value;
  fail("calculation_output_type_mismatch", `Expected a string, received ${String(value)}.`, expressionPath);
}

function boundedString(value: string, expressionPath: string): string {
  if (value.length > MAX_CALCULATION_STRING_LENGTH) {
    fail(
      "calculation_string_limit_exceeded",
      `Calculation string exceeds ${MAX_CALCULATION_STRING_LENGTH} characters.`,
      expressionPath
    );
  }
  return value;
}

function nonNegativeSafeInteger(
  value: CalculationPrimitive | undefined,
  expressionPath: string,
  label: string
): number {
  const parsed = number(value, expressionPath);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    fail(
      "calculation_invalid_number",
      `Calculation ${label} must be a non-negative safe integer.`,
      expressionPath
    );
  }
  return parsed;
}

function finite(value: number, expressionPath: string): number {
  if (!Number.isFinite(value)) {
    fail("calculation_non_finite_result", "Calculation produced a non-finite result.", expressionPath);
  }
  return value;
}

function unaryNumber(
  values: CalculationPrimitive[],
  operator: CalculationOperator,
  expressionPath: string,
  operation: (value: number) => number
): number {
  requireArity(values, 1, operator, expressionPath);
  return finite(operation(number(values[0], expressionPath)), expressionPath);
}

function compare(
  values: CalculationPrimitive[],
  operator: CalculationOperator,
  expressionPath: string,
  comparator: (left: number, right: number) => boolean
): boolean {
  requireArity(values, 2, operator, expressionPath);
  const leftTemporal = calculationTemporalEpoch(values[0]);
  const rightTemporal = calculationTemporalEpoch(values[1]);
  if (leftTemporal !== null || rightTemporal !== null) {
    if (leftTemporal === null || rightTemporal === null) {
      fail(
        "calculation_input_type_mismatch",
        "Temporal comparisons require two valid dates or timestamps.",
        expressionPath
      );
    }
    return comparator(leftTemporal, rightTemporal);
  }
  return comparator(number(values[0], expressionPath), number(values[1], expressionPath));
}

function addTimestamp(
  values: CalculationPrimitive[],
  operator: CalculationOperator,
  expressionPath: string,
  unitMilliseconds: number
): string {
  requireArity(values, 2, operator, expressionPath);
  return temporalValue(
    addCalculationTimestampMilliseconds(
      values[0],
      number(values[1], expressionPath) * unitMilliseconds
    ),
    "calculation_invalid_timestamp",
    expressionPath
  );
}

function temporalDifference(
  values: CalculationPrimitive[],
  operator: CalculationOperator,
  expressionPath: string,
  kind: "date" | "timestamp",
  unitMilliseconds: number
): number {
  requireArity(values, 2, operator, expressionPath);
  const result = differenceCalculationTemporal(
    kind,
    values[0],
    values[1],
    unitMilliseconds
  );
  if (!result.ok) {
    fail(
      kind === "date" ? "calculation_invalid_date" : "calculation_invalid_timestamp",
      result.error,
      expressionPath
    );
  }
  return finite(result.value, expressionPath);
}

function extractTemporalPart(
  values: CalculationPrimitive[],
  operator: CalculationOperator,
  expressionPath: string,
  part: "year" | "month" | "day" | "hour" | "minute" | "second"
): number {
  requireArity(values, 1, operator, expressionPath);
  const result = calculationTemporalPart(values[0], part);
  if (!result.ok) fail("calculation_invalid_timestamp", result.error, expressionPath);
  return result.value;
}

function temporalValue(
  result: ReturnType<typeof normalizeCalculationTemporal>,
  code: "calculation_invalid_date" | "calculation_invalid_timestamp",
  expressionPath: string
): string {
  if (!result.ok) fail(code, result.error, expressionPath);
  return result.value;
}

function valueMatchesCalculationType(value: unknown, type: CalculationValueType): boolean {
  if (type === "date" || type === "timestamp") {
    return normalizeCalculationTemporal(type, value).ok;
  }
  if (isPlatformNumericValueType(type)) {
    return matchesPlatformNumericValueType(value, type);
  }
  return typeof value === type;
}

function requireArity(
  values: CalculationPrimitive[],
  expected: number,
  operator: CalculationOperator,
  expressionPath: string
): void {
  if (values.length !== expected) {
    fail("calculation_invalid_arity", `Calculation operator ${operator} requires ${expected} arguments; received ${values.length}.`, expressionPath);
  }
}

function requireMinimumArity(
  values: CalculationPrimitive[],
  minimum: number,
  operator: CalculationOperator,
  expressionPath: string
): void {
  if (values.length < minimum) {
    fail("calculation_invalid_arity", `Calculation operator ${operator} requires at least ${minimum} arguments; received ${values.length}.`, expressionPath);
  }
}

function requireExpressionArity(
  expressions: CalculationExpression[],
  expected: number,
  operator: CalculationOperator,
  expressionPath: string
): void {
  if (expressions.length !== expected) {
    fail("calculation_invalid_arity", `Calculation operator ${operator} requires ${expected} arguments; received ${expressions.length}.`, expressionPath);
  }
}

function requireMinimumExpressionArity(
  expressions: CalculationExpression[],
  minimum: number,
  operator: CalculationOperator,
  expressionPath: string
): void {
  if (expressions.length < minimum) {
    fail("calculation_invalid_arity", `Calculation operator ${operator} requires at least ${minimum} arguments; received ${expressions.length}.`, expressionPath);
  }
}

function degreesToRadians(value: number): number {
  return value * Math.PI / 180;
}

function normalizeDegrees(value: number): number {
  return ((value % 360) + 360) % 360;
}

function boundedLimit(value: number | undefined, fallback: number): number {
  return Number.isInteger(value) && (value ?? 0) > 0 ? value! : fallback;
}

function problem(
  code: CalculationProblemCode,
  message: string,
  expressionPath: string,
  inputPath?: string
): CalculationProblem {
  return { code, message, expressionPath, ...(inputPath ? { inputPath } : {}) };
}

function fail(
  code: CalculationProblemCode,
  message: string,
  expressionPath: string,
  inputPath?: string
): never {
  throw new CalculationEvaluationError(problem(code, message, expressionPath, inputPath));
}
