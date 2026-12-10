import type { LogicEvalBuiltInEvaluatorBinding } from "#shared/logic";
import safeRegex from "safe-regex2";
import { LogicServiceError } from "../models/platform_logic_errors.js";

export const LOGIC_EVAL_REGEX_PATTERN_MAX_LENGTH = 500;
export const LOGIC_EVAL_REGEX_INPUT_MAX_LENGTH = 100_000;
export const LOGIC_EVAL_KEYWORD_MAX_COUNT = 100;
export const LOGIC_EVAL_KEYWORD_MAX_LENGTH = 256;
export const LOGIC_EVAL_LEVENSHTEIN_MAX_CODE_POINTS = 4_096;
export const LOGIC_EVAL_LEVENSHTEIN_MAX_CELLS = 4_000_000;

export function validLogicEvalLevenshteinString(value: unknown): value is string {
  return typeof value === "string" && Array.from(value).length <= LOGIC_EVAL_LEVENSHTEIN_MAX_CODE_POINTS;
}

export function validatedBuiltInEvaluatorOptions(
  binding: Partial<LogicEvalBuiltInEvaluatorBinding>,
  id: string
): LogicEvalBuiltInEvaluatorBinding["options"] {
  if (binding.options === undefined) return undefined;
  const evaluatorId = binding.evaluatorId;
  const supportsStringOptions = evaluatorId === "exact_string_match" || evaluatorId === "exact_string_array_match";
  const supportsOrderOption = evaluatorId === "exact_boolean_array_match"
    || evaluatorId === "exact_string_array_match"
    || evaluatorId === "exact_numeric_array_match";
  if (!supportsStringOptions && !supportsOrderOption) {
    throw new LogicServiceError(`Evaluation Suite built-in evaluator ${id} does not support options`, 400);
  }
  if (!binding.options || typeof binding.options !== "object" || Array.isArray(binding.options)) {
    throw new LogicServiceError(`Evaluation Suite built-in evaluator ${id} options must be an object`, 400);
  }
  const options = binding.options as Record<string, unknown>;
  const allowedKeys = new Set([
    ...(supportsStringOptions ? ["ignoreCase", "trimWhitespace"] : []),
    ...(supportsOrderOption ? ["orderIndependent"] : [])
  ]);
  if (Object.keys(options).some((key) => !allowedKeys.has(key))
    || Object.values(options).some((value) => value !== undefined && typeof value !== "boolean")) {
    throw new LogicServiceError(`Evaluation Suite built-in evaluator ${id} has invalid match options`, 400);
  }
  return {
    ...(typeof options.ignoreCase === "boolean" ? { ignoreCase: options.ignoreCase } : {}),
    ...(typeof options.trimWhitespace === "boolean" ? { trimWhitespace: options.trimWhitespace } : {}),
    ...(typeof options.orderIndependent === "boolean" ? { orderIndependent: options.orderIndependent } : {})
  };
}

export function validStaticObjectSet(value: unknown): boolean {
  return Array.isArray(value) && value.every((candidate) => {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return false;
    const record = candidate as Record<string, unknown>;
    return typeof record.objectTypeId === "string" && Boolean(record.objectTypeId.trim())
      && typeof record.objectId === "string" && Boolean(record.objectId.trim());
  });
}

export function validStaticOntologyObject(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return typeof record.objectTypeId === "string" && Boolean(record.objectTypeId.trim())
    && typeof record.objectId === "string" && Boolean(record.objectId.trim());
}

export function validObjectSetSizeRange(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const range = value as Record<string, unknown>;
  const keys = Object.keys(range);
  if (!keys.length || keys.some((key) => key !== "min" && key !== "max")) return false;
  const min = range.min;
  const max = range.max;
  if (min !== undefined && (typeof min !== "number" || !Number.isInteger(min) || min < 0)) return false;
  if (max !== undefined && (typeof max !== "number" || !Number.isInteger(max) || max < 0)) return false;
  return (min !== undefined || max !== undefined)
    && !(typeof min === "number" && typeof max === "number" && min > max);
}

export function validLogicEvalRegexPattern(value: unknown): value is string {
  if (typeof value !== "string" || value.length > LOGIC_EVAL_REGEX_PATTERN_MAX_LENGTH) return false;
  if (!safeRegex(value, { limit: 25 })) return false;
  try {
    void new RegExp(value, "u");
    return true;
  } catch {
    return false;
  }
}

export function validLogicEvalNumericRange(
  value: unknown,
  integerOnly: boolean
): value is { min?: number; max?: number } {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const range = value as Record<string, unknown>;
  const keys = Object.keys(range);
  if (!keys.length || keys.some((key) => key !== "min" && key !== "max")) return false;
  const min = range.min;
  const max = range.max;
  const validBound = (bound: unknown) => bound === undefined || (
    typeof bound === "number"
    && Number.isFinite(bound)
    && (!integerOnly || Number.isSafeInteger(bound))
  );
  return validBound(min) && validBound(max)
    && (min !== undefined || max !== undefined)
    && !(typeof min === "number" && typeof max === "number" && min > max);
}

export type LogicEvalExactScalarType = "boolean" | "string" | "number";

export function validLogicEvalExactScalar(value: unknown, scalarType: LogicEvalExactScalarType): boolean {
  if (scalarType === "number") return typeof value === "number" && Number.isFinite(value);
  return typeof value === scalarType;
}

export function validLogicEvalExactScalarArray(value: unknown, scalarType: LogicEvalExactScalarType): boolean {
  return Array.isArray(value) && value.every((item) => validLogicEvalExactScalar(item, scalarType));
}

export function validLogicEvalCountRange(value: unknown): value is { min?: number; max?: number } {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const range = value as Record<string, unknown>;
  const keys = Object.keys(range);
  if (!keys.length || keys.some((key) => key !== "min" && key !== "max")) return false;
  const min = range.min;
  const max = range.max;
  const validBound = (bound: unknown) => bound === undefined
    || (typeof bound === "number" && Number.isSafeInteger(bound) && bound >= 0);
  return validBound(min) && validBound(max)
    && (min !== undefined || max !== undefined)
    && !(typeof min === "number" && typeof max === "number" && min > max);
}

export function validLogicEvalKeywordList(value: unknown): value is string[] {
  return Array.isArray(value)
    && value.length > 0
    && value.length <= LOGIC_EVAL_KEYWORD_MAX_COUNT
    && value.every((keyword) => typeof keyword === "string"
      && keyword.length > 0
      && keyword.length <= LOGIC_EVAL_KEYWORD_MAX_LENGTH);
}

export type LogicEvalTemporalType = "date" | "timestamp";

const LOGIC_EVAL_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const LOGIC_EVAL_TIMESTAMP_PATTERN = /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;

export function logicEvalTemporalEpoch(value: unknown, temporalType: LogicEvalTemporalType): number | null {
  if (typeof value !== "string") return null;
  if (temporalType === "date") {
    if (!LOGIC_EVAL_DATE_PATTERN.test(value)) return null;
    const epoch = Date.parse(`${value}T00:00:00.000Z`);
    return Number.isFinite(epoch) && new Date(epoch).toISOString().slice(0, 10) === value ? epoch : null;
  }
  const match = LOGIC_EVAL_TIMESTAMP_PATTERN.exec(value);
  if (!match || logicEvalTemporalEpoch(match[1], "date") === null) return null;
  const epoch = Date.parse(value);
  return Number.isFinite(epoch) ? epoch : null;
}

export function validLogicEvalTemporalRange(
  value: unknown,
  temporalType: LogicEvalTemporalType
): value is { min?: string; max?: string } {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const range = value as Record<string, unknown>;
  const keys = Object.keys(range);
  if (!keys.length || keys.some((key) => key !== "min" && key !== "max")) return false;
  const min = range.min;
  const max = range.max;
  const minEpoch = min === undefined ? null : logicEvalTemporalEpoch(min, temporalType);
  const maxEpoch = max === undefined ? null : logicEvalTemporalEpoch(max, temporalType);
  return (min !== undefined || max !== undefined)
    && (min === undefined || minEpoch !== null)
    && (max === undefined || maxEpoch !== null)
    && !(minEpoch !== null && maxEpoch !== null && minEpoch > maxEpoch);
}

export function validatedLogicEvalLinkedLimit(value: unknown, inputId: string): number {
  if (!Number.isInteger(value) || (value as number) < 1 || (value as number) > 50) {
    throw new LogicServiceError(`Evaluation Suite ObjectSet mapping ${inputId} limit must be an integer from 1 to 50`, 400);
  }
  return value as number;
}

export function isLogicEvalJsonValue(value: unknown): boolean {
  if (value === null || typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(isLogicEvalJsonValue);
  return Boolean(value) && typeof value === "object"
    && Object.values(value as Record<string, unknown>).every(isLogicEvalJsonValue);
}
