import type {
  LogicEvalBuiltInEvaluatorBinding,
  LogicEvalObjectSetCaseSource,
  LogicFunctionDefinition,
  LogicParameterDefinition
} from "#shared/logic";
import { LogicServiceError } from "../models/platform_logic_errors.js";
import {
  validLogicEvalCountRange,
  validLogicEvalExactScalar,
  validLogicEvalExactScalarArray,
  validLogicEvalKeywordList,
  validLogicEvalLevenshteinString,
  type LogicEvalExactScalarType
} from "./platform_logic_eval_builtin_value_validation.js";

type ScalarArrayEvaluatorId =
  | "exact_boolean_match"
  | "exact_boolean_array_match"
  | "exact_string_array_match"
  | "string_length"
  | "exact_numeric_match"
  | "exact_numeric_array_match"
  | "keyword_checker"
  | "levenshtein_distance";

export function validateLogicEvalScalarArrayBinding(options: {
  evaluatorId: LogicEvalBuiltInEvaluatorBinding["evaluatorId"];
  id: string;
  actual: LogicEvalBuiltInEvaluatorBinding["actual"];
  expected: LogicEvalBuiltInEvaluatorBinding["expected"];
  definition: LogicFunctionDefinition;
  objectSetCaseSources: readonly LogicEvalObjectSetCaseSource[];
}): void {
  if (!isScalarArrayEvaluator(options.evaluatorId)) return;
  const parameter = actualParameter(options.actual, options.definition);
  const scalarType = evaluatorScalarType(options.evaluatorId);
  if (options.evaluatorId === "string_length") {
    validateStringLengthBinding(options, parameter);
    return;
  }
  if (options.evaluatorId === "keyword_checker") {
    if (parameter?.type !== "string") {
      throw new LogicServiceError(
        `Evaluation Suite built-in evaluator ${options.id} requires a string actual value`,
        400
      );
    }
    if (options.expected.kind === "static" && !validLogicEvalKeywordList(options.expected.value)) {
      throw new LogicServiceError(
        `Evaluation Suite built-in evaluator ${options.id} requires a non-empty bounded keyword array`,
        400
      );
    }
    return;
  }
  if (options.evaluatorId === "levenshtein_distance") {
    if (parameter?.type !== "string") {
      throw new LogicServiceError(
        `Evaluation Suite built-in evaluator ${options.id} requires a string actual value`,
        400
      );
    }
    if (options.expected.kind === "static" && !validLogicEvalLevenshteinString(options.expected.value)) {
      throw new LogicServiceError(
        `Evaluation Suite built-in evaluator ${options.id} requires a bounded string static expected value`,
        400
      );
    }
    return;
  }
  const arrayEvaluator = options.evaluatorId.endsWith("_array_match");
  if (arrayEvaluator
    ? !parameter || !["array", "list"].includes(parameter.type) || parameter.elementType !== scalarType
    : !parameter || !matchesScalarParameter(parameter, scalarType)) {
    throw new LogicServiceError(
      `Evaluation Suite built-in evaluator ${options.id} requires a ${scalarLabel(scalarType, arrayEvaluator)} actual value`,
      400
    );
  }
  if (options.expected.kind !== "static") return;
  const valid = arrayEvaluator
    ? validLogicEvalExactScalarArray(options.expected.value, scalarType)
    : validLogicEvalExactScalar(options.expected.value, scalarType);
  if (!valid) {
    throw new LogicServiceError(
      `Evaluation Suite built-in evaluator ${options.id} requires a ${scalarLabel(scalarType, arrayEvaluator)} static expected value`,
      400
    );
  }
}

function validateStringLengthBinding(
  options: Parameters<typeof validateLogicEvalScalarArrayBinding>[0],
  parameter: LogicParameterDefinition | undefined
): void {
  if (parameter?.type !== "string") {
    throw new LogicServiceError(
      `Evaluation Suite built-in evaluator ${options.id} requires a string actual value`,
      400
    );
  }
  if (options.expected.kind === "static") {
    if (!validLogicEvalCountRange(options.expected.value)) {
      throw new LogicServiceError(
        `Evaluation Suite built-in evaluator ${options.id} requires a valid string length range`,
        400
      );
    }
    return;
  }
  const expectedColumnId = options.expected.path.split(".")[0]!;
  if (options.expected.path !== expectedColumnId) {
    throw new LogicServiceError(
      `Evaluation Suite built-in evaluator ${options.id} requires a string length range expected column without a nested path`,
      400
    );
  }
  for (const source of options.objectSetCaseSources) {
    const mapping = source.expectedMappings?.[expectedColumnId];
    if (!mapping || mapping.kind !== "static" || !validLogicEvalCountRange(mapping.value)) {
      throw new LogicServiceError(
        `Evaluation Suite ObjectSet source ${source.id} must map expected column ${expectedColumnId} to a static string length range`,
        400
      );
    }
  }
}

function actualParameter(
  actual: LogicEvalBuiltInEvaluatorBinding["actual"],
  definition: LogicFunctionDefinition
): LogicParameterDefinition | undefined {
  const rootId = actual.path.split(".")[0]!;
  return (actual.kind === "tested_input" ? definition.inputs : definition.outputs)
    .find((candidate) => candidate.id === rootId);
}

function evaluatorScalarType(evaluatorId: ScalarArrayEvaluatorId): LogicEvalExactScalarType {
  if (evaluatorId.startsWith("exact_boolean")) return "boolean";
  if (evaluatorId === "exact_numeric_match" || evaluatorId === "exact_numeric_array_match") return "number";
  return "string";
}

function matchesScalarParameter(parameter: LogicParameterDefinition, scalarType: LogicEvalExactScalarType): boolean {
  return scalarType === "number"
    ? ["number", "double", "float", "integer", "long", "short"].includes(parameter.type)
    : parameter.type === scalarType;
}

function scalarLabel(scalarType: LogicEvalExactScalarType, array: boolean): string {
  const label = scalarType === "number" ? "finite numeric" : scalarType;
  return array ? `${label} array` : label;
}

function isScalarArrayEvaluator(
  evaluatorId: LogicEvalBuiltInEvaluatorBinding["evaluatorId"]
): evaluatorId is ScalarArrayEvaluatorId {
  return evaluatorId === "exact_boolean_match"
    || evaluatorId === "exact_boolean_array_match"
    || evaluatorId === "exact_string_array_match"
    || evaluatorId === "string_length"
    || evaluatorId === "exact_numeric_match"
    || evaluatorId === "exact_numeric_array_match"
    || evaluatorId === "keyword_checker"
    || evaluatorId === "levenshtein_distance";
}
