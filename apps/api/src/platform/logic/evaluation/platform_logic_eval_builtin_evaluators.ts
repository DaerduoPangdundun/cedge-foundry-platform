import type {
  LogicEvalBuiltInEvaluatorBinding,
  LogicEvalCaseDefinition,
  LogicFunctionRunRecord,
  LogicRunProblem
} from "#shared/logic";
import {
  logicEvalBuiltInMetricIdForOutput,
  logicEvalBuiltInMetricIds
} from "#shared/logic";
import { resolveLogicValueRef } from "../models/platform_logic_block_input_model.js";
import {
  LOGIC_EVAL_REGEX_INPUT_MAX_LENGTH,
  LOGIC_EVAL_LEVENSHTEIN_MAX_CELLS,
  logicEvalTemporalEpoch,
  validLogicEvalCountRange,
  validLogicEvalExactScalar,
  validLogicEvalExactScalarArray,
  validLogicEvalKeywordList,
  validLogicEvalLevenshteinString,
  validLogicEvalNumericRange,
  validLogicEvalRegexPattern,
  validLogicEvalTemporalRange
} from "./platform_logic_eval_builtin_value_validation.js";

export function evaluateLogicBuiltInEvaluators(
  bindings: LogicEvalBuiltInEvaluatorBinding[],
  selectedMetrics: readonly string[],
  testedRun: LogicFunctionRunRecord,
  testedInput: Record<string, unknown>,
  evalCase: LogicEvalCaseDefinition
): { values: Record<string, boolean | number | null>; problems: LogicRunProblem[] } {
  const values: Record<string, boolean | number | null> = {};
  const problems: LogicRunProblem[] = [];
  for (const configuredBinding of bindings) {
    const selectedBindingMetrics = logicEvalBuiltInMetricIds(configuredBinding)
      .filter((metricId) => selectedMetrics.includes(metricId));
    if (!selectedBindingMetrics.length) continue;
    const metricId = logicEvalBuiltInMetricIdForOutput(configuredBinding, "value")
      ?? selectedBindingMetrics[0]!;
    const binding = { ...configuredBinding, metricId };
    const actual = resolveMappedValue(binding.actual, testedInput, testedRun.outputs, evalCase.expected ?? {});
    const expected = resolveMappedValue(binding.expected, testedInput, testedRun.outputs, evalCase.expected ?? {});
    if (!actual.resolved || !expected.resolved) {
      for (const selectedMetricId of selectedBindingMetrics) values[selectedMetricId] = null;
      problems.push({
        id: `${binding.id}.built-in-evaluator-unresolved`,
        severity: "error",
        code: "logic_eval_builtin_evaluator_unresolved",
        message: `Built-in evaluator ${binding.id} could not resolve its ${!actual.resolved ? "actual" : "expected"} value.`,
        audience: "operator",
        details: {
          bindingId: binding.id,
          evaluatorId: binding.evaluatorId,
          actual: binding.actual,
          expected: binding.expected
        }
      });
      continue;
    }
    if (binding.evaluatorId === "object_set_contains") {
      const result = logicEvalObjectSetContains(actual.value, expected.value);
      values[binding.metricId] = result.value;
      if (!result.valid) {
        problems.push({
          id: `${binding.id}.built-in-evaluator-type-mismatch`,
          severity: "error",
          code: "logic_eval_builtin_evaluator_type_mismatch",
          message: `Built-in evaluator ${binding.id} requires one Ontology object and an ObjectSet identity array.`,
          audience: "operator",
          details: { bindingId: binding.id, evaluatorId: binding.evaluatorId }
        });
      }
      continue;
    }
    if (binding.evaluatorId === "exact_object_match") {
      const result = logicEvalExactObjectMatch(actual.value, expected.value);
      values[binding.metricId] = result.value;
      if (!result.valid) {
        problems.push(typeMismatchProblem(binding, "two Ontology object identities"));
      }
      continue;
    }
    if (binding.evaluatorId === "object_set_size_range") {
      const result = logicEvalObjectSetSizeRange(actual.value, expected.value);
      values[binding.metricId] = result.value;
      if (!result.valid) {
        problems.push({
          id: `${binding.id}.built-in-evaluator-type-mismatch`,
          severity: "error",
          code: "logic_eval_builtin_evaluator_type_mismatch",
          message: `Built-in evaluator ${binding.id} requires one Ontology ObjectSet and a non-negative integer size range.`,
          audience: "operator",
          details: { bindingId: binding.id, evaluatorId: binding.evaluatorId }
        });
      }
      continue;
    }
    if (binding.evaluatorId === "exact_boolean_match" || binding.evaluatorId === "exact_numeric_match") {
      const result = logicEvalExactScalarMatch(
        actual.value,
        expected.value,
        binding.evaluatorId === "exact_boolean_match" ? "boolean" : "number"
      );
      values[binding.metricId] = result.value;
      if (!result.valid) problems.push(typeMismatchProblem(binding, "matching scalar values"));
      continue;
    }
    if (binding.evaluatorId === "exact_boolean_array_match"
      || binding.evaluatorId === "exact_string_array_match"
      || binding.evaluatorId === "exact_numeric_array_match") {
      const scalarType = binding.evaluatorId === "exact_boolean_array_match"
        ? "boolean"
        : binding.evaluatorId === "exact_numeric_array_match" ? "number" : "string";
      const result = logicEvalExactScalarArrayMatch(actual.value, expected.value, scalarType, binding.options);
      values[binding.metricId] = result.value;
      if (!result.valid) problems.push(typeMismatchProblem(binding, `matching ${scalarType} arrays`));
      continue;
    }
    if (binding.evaluatorId === "exact_string_match") {
      const result = logicEvalExactStringMatch(actual.value, expected.value, binding.options);
      values[binding.metricId] = result.value;
      if (!result.valid) {
        problems.push({
          id: `${binding.id}.built-in-evaluator-type-mismatch`,
          severity: "error",
          code: "logic_eval_builtin_evaluator_type_mismatch",
          message: `Built-in evaluator ${binding.id} requires string actual and expected values.`,
          audience: "operator",
          details: { bindingId: binding.id, evaluatorId: binding.evaluatorId }
        });
      }
      continue;
    }
    if (binding.evaluatorId === "regex_match") {
      const result = logicEvalRegexMatch(actual.value, expected.value);
      values[binding.metricId] = result.value;
      if (!result.valid) {
        problems.push({
          id: `${binding.id}.built-in-evaluator-${result.reason}`,
          severity: "error",
          code: result.reason === "invalid_regex"
            ? "logic_eval_builtin_evaluator_invalid_regex"
            : "logic_eval_builtin_evaluator_type_mismatch",
          message: result.reason === "invalid_regex"
            ? `Built-in evaluator ${binding.id} requires a valid safe regular expression.`
            : `Built-in evaluator ${binding.id} requires a bounded string actual value and string pattern.`,
          audience: "operator",
          details: { bindingId: binding.id, evaluatorId: binding.evaluatorId }
        });
      }
      continue;
    }
    if (binding.evaluatorId === "levenshtein_distance") {
      const result = logicEvalLevenshteinDistance(actual.value, expected.value);
      values[binding.metricId] = result.valid ? result.value : null;
      if (!result.valid) {
        problems.push({
          id: `${binding.id}.built-in-evaluator-${result.reason}`,
          severity: "error",
          code: result.reason === "input_too_large"
            ? "logic_eval_builtin_evaluator_input_too_large"
            : "logic_eval_builtin_evaluator_type_mismatch",
          message: result.reason === "input_too_large"
            ? `Built-in evaluator ${binding.id} exceeded the bounded edit-distance work limit.`
            : `Built-in evaluator ${binding.id} requires string actual and expected values.`,
          audience: "operator",
          details: { bindingId: binding.id, evaluatorId: binding.evaluatorId }
        });
      }
      continue;
    }
    if (binding.evaluatorId === "string_length") {
      const result = logicEvalStringLength(actual.value, expected.value);
      values[binding.metricId] = result.value;
      if (!result.valid) {
        problems.push({
          id: `${binding.id}.built-in-evaluator-${result.reason}`,
          severity: "error",
          code: result.reason === "invalid_range"
            ? "logic_eval_builtin_evaluator_invalid_range"
            : "logic_eval_builtin_evaluator_type_mismatch",
          message: result.reason === "invalid_range"
            ? `Built-in evaluator ${binding.id} requires a valid non-negative string length range.`
            : `Built-in evaluator ${binding.id} requires a string actual value.`,
          audience: "operator",
          details: { bindingId: binding.id, evaluatorId: binding.evaluatorId }
        });
      }
      continue;
    }
    if (binding.evaluatorId === "keyword_checker") {
      const result = logicEvalKeywordChecker(actual.value, expected.value);
      values[binding.metricId] = result.value;
      if (!result.valid) {
        problems.push({
          id: `${binding.id}.built-in-evaluator-${result.reason}`,
          severity: "error",
          code: result.reason === "invalid_keywords"
            ? "logic_eval_builtin_evaluator_invalid_keywords"
            : "logic_eval_builtin_evaluator_type_mismatch",
          message: result.reason === "invalid_keywords"
            ? `Built-in evaluator ${binding.id} requires a non-empty bounded keyword array.`
            : `Built-in evaluator ${binding.id} requires a bounded string actual value.`,
          audience: "operator",
          details: { bindingId: binding.id, evaluatorId: binding.evaluatorId }
        });
      }
      continue;
    }
    if (binding.evaluatorId === "integer_range" || binding.evaluatorId === "floating_point_range") {
      const result = logicEvalNumericRange(
        actual.value,
        expected.value,
        binding.evaluatorId === "integer_range"
      );
      values[binding.metricId] = result.value;
      if (!result.valid) {
        problems.push({
          id: `${binding.id}.built-in-evaluator-${result.reason}`,
          severity: "error",
          code: result.reason === "invalid_range"
            ? "logic_eval_builtin_evaluator_invalid_range"
            : "logic_eval_builtin_evaluator_type_mismatch",
          message: result.reason === "invalid_range"
            ? `Built-in evaluator ${binding.id} requires a valid numeric range.`
            : `Built-in evaluator ${binding.id} received an incompatible numeric value.`,
          audience: "operator",
          details: { bindingId: binding.id, evaluatorId: binding.evaluatorId }
        });
      }
      continue;
    }
    if (binding.evaluatorId === "temporal_range") {
      const result = logicEvalTemporalRange(actual.value, expected.value);
      values[binding.metricId] = result.value;
      if (!result.valid) {
        problems.push({
          id: `${binding.id}.built-in-evaluator-${result.reason}`,
          severity: "error",
          code: result.reason === "invalid_range"
            ? "logic_eval_builtin_evaluator_invalid_range"
            : "logic_eval_builtin_evaluator_type_mismatch",
          message: result.reason === "invalid_range"
            ? `Built-in evaluator ${binding.id} requires a valid Date or Timestamp range matching its actual value.`
            : `Built-in evaluator ${binding.id} received an incompatible Date or Timestamp value.`,
          audience: "operator",
          details: { bindingId: binding.id, evaluatorId: binding.evaluatorId }
        });
      }
      continue;
    }
    values[binding.metricId] = logicEvalExactValueMatch(actual.value, expected.value);
  }
  return { values, problems };
}

export function logicEvalExactStringMatch(
  actual: unknown,
  expected: unknown,
  options: LogicEvalBuiltInEvaluatorBinding["options"] = {}
): { valid: boolean; value: boolean } {
  if (typeof actual !== "string" || typeof expected !== "string") return { valid: false, value: false };
  return { valid: true, value: normalizedEvalString(actual, options) === normalizedEvalString(expected, options) };
}

export function logicEvalExactScalarMatch(
  actual: unknown,
  expected: unknown,
  scalarType: "boolean" | "number"
): { valid: boolean; value: boolean } {
  if (!validLogicEvalExactScalar(actual, scalarType) || !validLogicEvalExactScalar(expected, scalarType)) {
    return { valid: false, value: false };
  }
  return { valid: true, value: actual === expected };
}

export function logicEvalExactScalarArrayMatch(
  actual: unknown,
  expected: unknown,
  scalarType: "boolean" | "string" | "number",
  options: LogicEvalBuiltInEvaluatorBinding["options"] = {}
): { valid: boolean; value: boolean } {
  if (!validLogicEvalExactScalarArray(actual, scalarType)
    || !validLogicEvalExactScalarArray(expected, scalarType)) {
    return { valid: false, value: false };
  }
  const normalize = (value: boolean | string | number) => scalarType === "string"
    ? normalizedEvalString(value as string, options)
    : value;
  const actualValues = (actual as Array<boolean | string | number>).map(normalize);
  const expectedValues = (expected as Array<boolean | string | number>).map(normalize);
  if (actualValues.length !== expectedValues.length) return { valid: true, value: false };
  if (!options?.orderIndependent) {
    return { valid: true, value: actualValues.every((value, index) => value === expectedValues[index]) };
  }
  const remaining = [...expectedValues];
  for (const value of actualValues) {
    const index = remaining.findIndex((candidate) => candidate === value);
    if (index < 0) return { valid: true, value: false };
    remaining.splice(index, 1);
  }
  return { valid: true, value: true };
}

export function logicEvalStringLength(
  actual: unknown,
  expected: unknown
): { valid: true; value: boolean } | { valid: false; value: false; reason: "type_mismatch" | "invalid_range" } {
  if (typeof actual !== "string") return { valid: false, value: false, reason: "type_mismatch" };
  if (!validLogicEvalCountRange(expected)) return { valid: false, value: false, reason: "invalid_range" };
  const length = Array.from(actual).length;
  return {
    valid: true,
    value: length >= (expected.min ?? 0) && length <= (expected.max ?? Number.POSITIVE_INFINITY)
  };
}

export function logicEvalKeywordChecker(
  actual: unknown,
  expected: unknown
): { valid: true; value: boolean } | { valid: false; value: false; reason: "type_mismatch" | "invalid_keywords" } {
  if (typeof actual !== "string" || actual.length > LOGIC_EVAL_REGEX_INPUT_MAX_LENGTH) {
    return { valid: false, value: false, reason: "type_mismatch" };
  }
  if (!validLogicEvalKeywordList(expected)) {
    return { valid: false, value: false, reason: "invalid_keywords" };
  }
  return { valid: true, value: expected.every((keyword) => actual.includes(keyword)) };
}

export function logicEvalLevenshteinDistance(
  actual: unknown,
  expected: unknown
): { valid: true; value: number } | { valid: false; reason: "type_mismatch" | "input_too_large" } {
  if (typeof actual !== "string" || typeof expected !== "string") {
    return { valid: false, reason: "type_mismatch" };
  }
  if (!validLogicEvalLevenshteinString(actual) || !validLogicEvalLevenshteinString(expected)) {
    return { valid: false, reason: "input_too_large" };
  }
  let rows = Array.from(actual);
  let columns = Array.from(expected);
  if (rows.length * columns.length > LOGIC_EVAL_LEVENSHTEIN_MAX_CELLS) {
    return { valid: false, reason: "input_too_large" };
  }
  if (columns.length > rows.length) [rows, columns] = [columns, rows];
  let previous = new Uint32Array(columns.length + 1);
  let current = new Uint32Array(columns.length + 1);
  for (let column = 0; column <= columns.length; column += 1) previous[column] = column;
  for (let row = 1; row <= rows.length; row += 1) {
    current[0] = row;
    for (let column = 1; column <= columns.length; column += 1) {
      current[column] = Math.min(
        previous[column]! + 1,
        current[column - 1]! + 1,
        previous[column - 1]! + (rows[row - 1] === columns[column - 1] ? 0 : 1)
      );
    }
    [previous, current] = [current, previous];
  }
  return { valid: true, value: previous[columns.length]! };
}

export function logicEvalRegexMatch(
  actual: unknown,
  expected: unknown
): { valid: true; value: boolean } | { valid: false; value: false; reason: "type_mismatch" | "invalid_regex" } {
  if (typeof actual !== "string" || typeof expected !== "string"
    || actual.length > LOGIC_EVAL_REGEX_INPUT_MAX_LENGTH) {
    return { valid: false, value: false, reason: "type_mismatch" };
  }
  if (!validLogicEvalRegexPattern(expected)) {
    return { valid: false, value: false, reason: "invalid_regex" };
  }
  return { valid: true, value: new RegExp(expected, "u").test(actual) };
}

export function logicEvalNumericRange(
  actual: unknown,
  expected: unknown,
  integerOnly: boolean
): { valid: true; value: boolean } | { valid: false; value: false; reason: "type_mismatch" | "invalid_range" } {
  if (typeof actual !== "number" || !Number.isFinite(actual)
    || (integerOnly && !Number.isSafeInteger(actual))) {
    return { valid: false, value: false, reason: "type_mismatch" };
  }
  if (!validLogicEvalNumericRange(expected, integerOnly)) {
    return { valid: false, value: false, reason: "invalid_range" };
  }
  return {
    valid: true,
    value: actual >= (expected.min ?? Number.NEGATIVE_INFINITY)
      && actual <= (expected.max ?? Number.POSITIVE_INFINITY)
  };
}

export function logicEvalTemporalRange(
  actual: unknown,
  expected: unknown
): { valid: true; value: boolean } | { valid: false; value: false; reason: "type_mismatch" | "invalid_range" } {
  const temporalType = typeof actual === "string" && /^\d{4}-\d{2}-\d{2}$/.test(actual)
    ? "date"
    : "timestamp";
  const actualEpoch = logicEvalTemporalEpoch(actual, temporalType);
  if (actualEpoch === null) return { valid: false, value: false, reason: "type_mismatch" };
  if (!validLogicEvalTemporalRange(expected, temporalType)) {
    return { valid: false, value: false, reason: "invalid_range" };
  }
  const minEpoch = expected.min === undefined
    ? Number.NEGATIVE_INFINITY
    : logicEvalTemporalEpoch(expected.min, temporalType)!;
  const maxEpoch = expected.max === undefined
    ? Number.POSITIVE_INFINITY
    : logicEvalTemporalEpoch(expected.max, temporalType)!;
  return { valid: true, value: actualEpoch >= minEpoch && actualEpoch <= maxEpoch };
}

export function logicEvalObjectSetContains(
  actual: unknown,
  expected: unknown
): { valid: boolean; value: boolean } {
  const actualIdentity = isRecord(actual) ? ontologyIdentity(actual) : null;
  if (!actualIdentity || !Array.isArray(expected)) return { valid: false, value: false };
  const expectedIdentities = expected.map((candidate) => (
    isRecord(candidate) ? ontologyIdentity(candidate) : null
  ));
  if (expectedIdentities.some((candidate) => candidate === null)) {
    return { valid: false, value: false };
  }
  return {
    valid: true,
    value: expectedIdentities.some((candidate) => candidate?.objectTypeId === actualIdentity.objectTypeId
      && candidate.objectId === actualIdentity.objectId)
  };
}

export function logicEvalExactObjectMatch(
  actual: unknown,
  expected: unknown
): { valid: boolean; value: boolean } {
  const actualIdentity = isRecord(actual) ? ontologyIdentity(actual) : null;
  const expectedIdentity = isRecord(expected) ? ontologyIdentity(expected) : null;
  if (!actualIdentity || !expectedIdentity) return { valid: false, value: false };
  return {
    valid: true,
    value: actualIdentity.objectTypeId === expectedIdentity.objectTypeId
      && actualIdentity.objectId === expectedIdentity.objectId
  };
}

export function logicEvalObjectSetSizeRange(
  actual: unknown,
  expected: unknown
): { valid: boolean; value: boolean } {
  if (!Array.isArray(actual) || !isRecord(expected)) return { valid: false, value: false };
  const identities = actual.map((candidate) => isRecord(candidate) ? ontologyIdentity(candidate) : null);
  if (identities.some((candidate) => candidate === null)) return { valid: false, value: false };
  const identityKeys = identities.map((candidate) => `${candidate!.objectTypeId}\u0000${candidate!.objectId}`);
  if (new Set(identityKeys).size !== identityKeys.length) return { valid: false, value: false };
  const range = objectSetSizeRange(expected);
  if (!range) return { valid: false, value: false };
  return {
    valid: true,
    value: actual.length >= (range.min ?? 0) && actual.length <= (range.max ?? Number.POSITIVE_INFINITY)
  };
}

export function logicEvalExactValueMatch(actual: unknown, expected: unknown): boolean {
  if (Object.is(actual, expected)) return true;
  if (typeof actual === "number" && typeof expected === "number") {
    return Number.isFinite(actual) && Number.isFinite(expected) && actual === expected;
  }
  if (Array.isArray(actual) || Array.isArray(expected)) {
    return Array.isArray(actual)
      && Array.isArray(expected)
      && actual.length === expected.length
      && actual.every((value, index) => logicEvalExactValueMatch(value, expected[index]));
  }
  if (!isRecord(actual) || !isRecord(expected)) return false;
  const actualIdentity = ontologyIdentity(actual);
  const expectedIdentity = ontologyIdentity(expected);
  if (actualIdentity || expectedIdentity) {
    return Boolean(actualIdentity && expectedIdentity
      && actualIdentity.objectTypeId === expectedIdentity.objectTypeId
      && actualIdentity.objectId === expectedIdentity.objectId);
  }
  const actualKeys = Object.keys(actual).sort();
  const expectedKeys = Object.keys(expected).sort();
  return actualKeys.length === expectedKeys.length
    && actualKeys.every((key, index) => key === expectedKeys[index]
      && logicEvalExactValueMatch(actual[key], expected[key]));
}

function resolveMappedValue(
  mapping: LogicEvalBuiltInEvaluatorBinding["actual"] | LogicEvalBuiltInEvaluatorBinding["expected"],
  testedInput: Record<string, unknown>,
  testedOutput: Record<string, unknown>,
  expected: Record<string, unknown>
): { resolved: boolean; value?: unknown } {
  if (mapping.kind === "static") return { resolved: true, value: structuredClone(mapping.value) };
  const source = mapping.kind === "tested_input"
    ? testedInput
    : mapping.kind === "tested_output"
      ? testedOutput
      : expected;
  const value = resolveLogicValueRef(source, mapping.path);
  return { resolved: value !== undefined, ...(value !== undefined ? { value } : {}) };
}

function normalizedEvalString(
  value: string,
  options: LogicEvalBuiltInEvaluatorBinding["options"]
): string {
  const whitespaceNormalized = options?.trimWhitespace ? value.trim() : value;
  return options?.ignoreCase ? whitespaceNormalized.toLocaleLowerCase("und") : whitespaceNormalized;
}

function typeMismatchProblem(
  binding: LogicEvalBuiltInEvaluatorBinding,
  requirement: string
): LogicRunProblem {
  return {
    id: `${binding.id}.built-in-evaluator-type-mismatch`,
    severity: "error",
    code: "logic_eval_builtin_evaluator_type_mismatch",
    message: `Built-in evaluator ${binding.id} requires ${requirement}.`,
    audience: "operator",
    details: { bindingId: binding.id, evaluatorId: binding.evaluatorId }
  };
}

function ontologyIdentity(value: Record<string, unknown>): { objectTypeId: string; objectId: string } | null {
  const objectTypeId = typeof value.objectTypeId === "string" ? value.objectTypeId : "";
  const objectId = typeof value.objectId === "string" ? value.objectId : "";
  return objectTypeId && objectId ? { objectTypeId, objectId } : null;
}

function objectSetSizeRange(value: Record<string, unknown>): { min?: number; max?: number } | null {
  const keys = Object.keys(value);
  if (!keys.length || keys.some((key) => key !== "min" && key !== "max")) return null;
  const min = value.min;
  const max = value.max;
  if (min !== undefined && (typeof min !== "number" || !Number.isInteger(min) || min < 0)) return null;
  if (max !== undefined && (typeof max !== "number" || !Number.isInteger(max) || max < 0)) return null;
  if (typeof min === "number" && typeof max === "number" && min > max) return null;
  return {
    ...(typeof min === "number" ? { min } : {}),
    ...(typeof max === "number" ? { max } : {})
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}
