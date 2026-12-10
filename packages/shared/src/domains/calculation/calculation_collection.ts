import type { CalculationProblem } from "../../calculation.js";
import {
  normalizePlatformCollectionValue,
  stableValueIdentity,
  type PlatformCollectionValueSchema,
  type PlatformCollectionValueType
} from "../../collection_values.js";

export type CalculationCollectionOperation =
  | "concat"
  | "distinct"
  | "sort"
  | "slice"
  | "set_union"
  | "set_intersect"
  | "set_subtract"
  | "map_keys"
  | "map_values"
  | "map_entries"
  | "range_contains";

export interface CalculationCollectionDefinition {
  id: string;
  operation: CalculationCollectionOperation;
  outputType: PlatformCollectionValueType | "boolean";
  elementType?: PlatformCollectionValueSchema["elementType"];
  mapValueType?: PlatformCollectionValueSchema["mapValueType"];
  rangeValueType?: PlatformCollectionValueSchema["rangeValueType"];
  direction?: "ascending" | "descending";
  start?: number;
  end?: number;
}

export interface CalculationCollectionOptions {
  maxSources?: number;
  maxItems?: number;
  maxOutputItems?: number;
}

export type CalculationCollectionResult =
  | { ok: true; value: unknown; problems: [] }
  | { ok: false; value: null; problems: CalculationProblem[] };

const DEFAULT_MAX_SOURCES = 20;
const DEFAULT_MAX_ITEMS = 100_000;
const DEFAULT_MAX_OUTPUT_ITEMS = 100_000;

export function evaluateCalculationCollection(
  definition: CalculationCollectionDefinition,
  sources: readonly unknown[],
  options: CalculationCollectionOptions = {}
): CalculationCollectionResult {
  const problems = validateCalculationCollectionDefinition(definition);
  if (problems.length) return { ok: false, value: null, problems };
  const maxSources = boundedLimit(options.maxSources, DEFAULT_MAX_SOURCES);
  const maxItems = boundedLimit(options.maxItems, DEFAULT_MAX_ITEMS);
  const maxOutputItems = boundedLimit(options.maxOutputItems, DEFAULT_MAX_OUTPUT_ITEMS);
  if (sources.length < requiredSourceCount(definition.operation)[0]
    || sources.length > Math.min(requiredSourceCount(definition.operation)[1], maxSources)) {
    return failed(
      "calculation_invalid_definition",
      `${definition.operation} received an invalid number of sources.`,
      "$.sources"
    );
  }

  const sourceItemCount = sources.reduce<number>((count, source) =>
    count + (Array.isArray(source) ? source.length : record(source) ? Object.keys(source).length : 1), 0);
  if (sourceItemCount > maxItems) {
    return failed(
      "calculation_collection_limit_exceeded",
      `Collection calculation input exceeds ${maxItems} items.`,
      "$.sources"
    );
  }

  let value: unknown;
  switch (definition.operation) {
    case "concat": {
      const arrays = requireArrays(sources);
      if (!arrays) return inputMismatch("concat sources must be arrays or lists.");
      value = arrays.flat();
      break;
    }
    case "distinct": {
      const source = requireArray(sources[0]);
      if (!source) return inputMismatch("distinct source must be an array or list.");
      value = distinctValues(source);
      break;
    }
    case "sort": {
      const source = requireArray(sources[0]);
      if (!source) return inputMismatch("sort source must be an array or list.");
      if (!source.every(comparableValue)) {
        return inputMismatch("sort supports only homogeneous string, number, boolean, date, or timestamp values.");
      }
      if (!homogeneousComparable(source)) {
        return inputMismatch("sort source values must have the same primitive type.");
      }
      const multiplier = definition.direction === "descending" ? -1 : 1;
      value = [...source].sort((left, right) => compareValues(left, right) * multiplier);
      break;
    }
    case "slice": {
      const source = requireArray(sources[0]);
      if (!source) return inputMismatch("slice source must be an array or list.");
      value = source.slice(definition.start, definition.end);
      break;
    }
    case "set_union": {
      const arrays = requireArrays(sources);
      if (!arrays) return inputMismatch("set_union sources must be sets or arrays.");
      value = distinctValues(arrays.flat());
      break;
    }
    case "set_intersect": {
      const arrays = requireArrays(sources);
      if (!arrays) return inputMismatch("set_intersect sources must be sets or arrays.");
      const otherSets = arrays.slice(1).map((items) => new Set(items.map(stableValueIdentity)));
      value = distinctValues(arrays[0]!).filter((item) =>
        otherSets.every((identities) => identities.has(stableValueIdentity(item))));
      break;
    }
    case "set_subtract": {
      const arrays = requireArrays(sources);
      if (!arrays) return inputMismatch("set_subtract sources must be sets or arrays.");
      const excluded = new Set(arrays.slice(1).flat().map(stableValueIdentity));
      value = distinctValues(arrays[0]!).filter((item) => !excluded.has(stableValueIdentity(item)));
      break;
    }
    case "map_keys": {
      const source = requireRecord(sources[0]);
      if (!source) return inputMismatch("map_keys source must be a map.");
      value = Object.keys(source).sort(compareStrings);
      break;
    }
    case "map_values": {
      const source = requireRecord(sources[0]);
      if (!source) return inputMismatch("map_values source must be a map.");
      value = Object.keys(source).sort(compareStrings).map((key) => source[key]);
      break;
    }
    case "map_entries": {
      const source = requireRecord(sources[0]);
      if (!source) return inputMismatch("map_entries source must be a map.");
      value = Object.keys(source).sort(compareStrings).map((key) => ({ key, value: source[key] }));
      break;
    }
    case "range_contains": {
      const range = requireRecord(sources[0]);
      const candidate = sources[1];
      if (!range || candidate === undefined || candidate === null) {
        return inputMismatch("range_contains requires a range and a candidate value.");
      }
      const normalized = normalizePlatformCollectionValue("range", range, {
        rangeValueType: definition.rangeValueType
      });
      if (!normalized.ok) return { ok: false, value: null, problems: normalized.problems };
      const normalizedCandidate = normalizePlatformCollectionValue("range", {
        min: candidate,
        max: candidate
      }, {
        rangeValueType: definition.rangeValueType
      });
      if (!normalizedCandidate.ok) {
        return { ok: false, value: null, problems: normalizedCandidate.problems };
      }
      const normalizedRange = normalized.value as { min?: unknown; max?: unknown };
      const canonicalCandidate = (normalizedCandidate.value as { min: unknown }).min;
      value = (normalizedRange.min === undefined || compareValues(canonicalCandidate, normalizedRange.min) >= 0)
        && (normalizedRange.max === undefined || compareValues(canonicalCandidate, normalizedRange.max) <= 0);
      return { ok: true, value, problems: [] };
    }
  }

  if (Array.isArray(value) && value.length > maxOutputItems) {
    return failed(
      "calculation_collection_limit_exceeded",
      `Collection calculation output exceeds ${maxOutputItems} items.`,
      "$.value"
    );
  }
  const normalized = normalizePlatformCollectionValue(definition.outputType as PlatformCollectionValueType, value, {
    elementType: definition.elementType,
    mapValueType: definition.mapValueType,
    rangeValueType: definition.rangeValueType,
    maxItems: maxOutputItems
  });
  return normalized.ok
    ? { ok: true, value: normalized.value, problems: [] }
    : { ok: false, value: null, problems: normalized.problems };
}

export function validateCalculationCollectionDefinition(
  definition: CalculationCollectionDefinition
): CalculationProblem[] {
  const problems: CalculationProblem[] = [];
  if (!definition.id?.trim()) {
    problems.push(problem("calculation_invalid_definition", "Collection calculation requires an id.", "$.id"));
  }
  if (!SUPPORTED_OPERATIONS.includes(definition.operation)) {
    problems.push(problem(
      "calculation_invalid_definition",
      `Unsupported collection operation: ${String(definition.operation)}.`,
      "$.operation"
    ));
    return problems;
  }
  const expectedOutput = outputTypeForOperation(definition.operation);
  if (!expectedOutput.includes(definition.outputType)) {
    problems.push(problem(
      "calculation_invalid_definition",
      `${definition.operation} cannot produce output type ${definition.outputType}.`,
      "$.outputType"
    ));
  }
  if (definition.operation === "sort" && definition.direction
    && !["ascending", "descending"].includes(definition.direction)) {
    problems.push(problem("calculation_invalid_definition", "Sort direction is invalid.", "$.direction"));
  }
  if (definition.operation === "slice") {
    if (!validIndex(definition.start) || !validIndex(definition.end)) {
      problems.push(problem(
        "calculation_invalid_definition",
        "Slice start and end must be non-negative safe integers.",
        "$"
      ));
    } else if (definition.start !== undefined && definition.end !== undefined
      && definition.start > definition.end) {
      problems.push(problem("calculation_invalid_definition", "Slice start cannot exceed end.", "$"));
    }
  }
  if (definition.operation === "range_contains" && !definition.rangeValueType) {
    problems.push(problem(
      "calculation_invalid_definition",
      "range_contains requires rangeValueType.",
      "$.rangeValueType"
    ));
  }
  return problems;
}

const SUPPORTED_OPERATIONS: CalculationCollectionOperation[] = [
  "concat", "distinct", "sort", "slice", "set_union", "set_intersect",
  "set_subtract", "map_keys", "map_values", "map_entries", "range_contains"
];

function outputTypeForOperation(
  operation: CalculationCollectionOperation
): Array<CalculationCollectionDefinition["outputType"]> {
  if (operation === "range_contains") return ["boolean"];
  if (operation.startsWith("set_")) return ["set"];
  if (operation.startsWith("map_")) return ["list", "array"];
  return ["array", "list", "set"];
}

function requiredSourceCount(operation: CalculationCollectionOperation): [number, number] {
  if (operation === "concat" || operation.startsWith("set_")) return [1, 20];
  if (operation === "range_contains") return [2, 2];
  return [1, 1];
}

function requireArray(value: unknown): unknown[] | null {
  return Array.isArray(value) ? value : null;
}

function requireArrays(values: readonly unknown[]): unknown[][] | null {
  return values.every(Array.isArray) ? values as unknown[][] : null;
}

function requireRecord(value: unknown): Record<string, unknown> | null {
  return record(value) ? value : null;
}

function distinctValues(values: readonly unknown[]): unknown[] {
  const seen = new Set<string>();
  return values.filter((value) => {
    const identity = stableValueIdentity(value);
    if (seen.has(identity)) return false;
    seen.add(identity);
    return true;
  });
}

function comparableValue(value: unknown): boolean {
  return typeof value === "string" || typeof value === "number" || typeof value === "boolean";
}

function homogeneousComparable(values: readonly unknown[]): boolean {
  const types = new Set(values.map((value) => typeof value));
  return types.size <= 1;
}

function compareValues(left: unknown, right: unknown): number {
  if (typeof left === "number" && typeof right === "number") return left - right;
  if (typeof left === "boolean" && typeof right === "boolean") return Number(left) - Number(right);
  return compareStrings(String(left), String(right));
}

function compareStrings(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function record(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function validIndex(value: number | undefined): boolean {
  return value === undefined || (Number.isSafeInteger(value) && value >= 0);
}

function boundedLimit(value: number | undefined, fallback: number): number {
  return Number.isInteger(value) && (value ?? 0) > 0 ? value! : fallback;
}

function problem(
  code: CalculationProblem["code"],
  message: string,
  expressionPath: string
): CalculationProblem {
  return { code, message, expressionPath };
}

function failed(
  code: CalculationProblem["code"],
  message: string,
  expressionPath: string
): CalculationCollectionResult {
  return { ok: false, value: null, problems: [problem(code, message, expressionPath)] };
}

function inputMismatch(message: string): CalculationCollectionResult {
  return failed("calculation_input_type_mismatch", message, "$.sources");
}
