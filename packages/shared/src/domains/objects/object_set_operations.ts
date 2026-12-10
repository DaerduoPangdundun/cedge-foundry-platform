import type { CalculationProblem } from "../../calculation.js";

export type ObjectSetOperation = "intersect" | "subtract" | "union";

export interface ObjectSetOperationDefinition {
  id: string;
  operation: ObjectSetOperation;
  identityPath: string;
  objectTypePath: string;
}

export interface ObjectSetOperationOptions {
  maxSets?: number;
  maxItems?: number;
  maxOutputItems?: number;
}

export type ObjectSetOperationResult =
  | { ok: true; records: Record<string, unknown>[]; problems: [] }
  | { ok: false; records: []; problems: CalculationProblem[] };

const DEFAULT_MAX_SETS = 20;
const DEFAULT_MAX_ITEMS = 100_000;
const DEFAULT_MAX_OUTPUT_ITEMS = 100_000;

export function evaluateObjectSetOperation(
  definition: ObjectSetOperationDefinition,
  sets: readonly (readonly Record<string, unknown>[])[],
  options: ObjectSetOperationOptions = {}
): ObjectSetOperationResult {
  const definitionProblems = validateObjectSetOperationDefinition(definition);
  if (definitionProblems.length) {
    return { ok: false, records: [], problems: definitionProblems };
  }
  const maxSets = boundedLimit(options.maxSets, DEFAULT_MAX_SETS);
  const maxItems = boundedLimit(options.maxItems, DEFAULT_MAX_ITEMS);
  const maxOutputItems = boundedLimit(options.maxOutputItems, DEFAULT_MAX_OUTPUT_ITEMS);
  if (sets.length < 1 || sets.length > maxSets) {
    return failed(problem(
      "calculation_collection_limit_exceeded",
      `ObjectSet operation requires between 1 and ${maxSets} source sets.`,
      "$.sets"
    ));
  }
  const totalItems = sets.reduce((sum, set) => sum + set.length, 0);
  if (totalItems > maxItems) {
    return failed(problem(
      "calculation_collection_limit_exceeded",
      `ObjectSet operation input exceeds ${maxItems} total objects.`,
      "$.sets"
    ));
  }

  let sharedObjectType: string | undefined;
  const indexedSets: Array<Map<string, Record<string, unknown>>> = [];
  for (let setIndex = 0; setIndex < sets.length; setIndex += 1) {
    const indexed = new Map<string, Record<string, unknown>>();
    const set = sets[setIndex]!;
    for (let itemIndex = 0; itemIndex < set.length; itemIndex += 1) {
      const item = set[itemIndex]!;
      const identity = requiredStringPath(item, definition.identityPath);
      const objectType = requiredStringPath(item, definition.objectTypePath);
      if (!identity || !objectType) {
        return failed(problem(
          "calculation_input_missing",
          `ObjectSet item ${itemIndex} in source ${setIndex} is missing a valid identity or object type.`,
          `$.sets[${setIndex}][${itemIndex}]`
        ));
      }
      if (sharedObjectType === undefined) sharedObjectType = objectType;
      if (sharedObjectType !== objectType) {
        return failed(problem(
          "calculation_input_type_mismatch",
          `ObjectSet operation cannot combine object types ${sharedObjectType} and ${objectType}.`,
          `$.sets[${setIndex}][${itemIndex}]`,
          definition.objectTypePath
        ));
      }
      const key = `${objectType}\u0000${identity}`;
      if (indexed.has(key)) {
        return failed({
          ...problem(
            "calculation_duplicate_identity",
            `ObjectSet source ${setIndex} contains duplicate identity ${identity}.`,
            `$.sets[${setIndex}][${itemIndex}]`,
            definition.identityPath
          ),
          objectId: identity
        });
      }
      indexed.set(key, item);
    }
    indexedSets.push(indexed);
  }

  const first = indexedSets[0]!;
  let records: Record<string, unknown>[];
  if (definition.operation === "union") {
    const union = new Map<string, Record<string, unknown>>();
    for (const indexed of indexedSets) {
      for (const [key, record] of indexed) {
        if (!union.has(key)) union.set(key, record);
      }
    }
    records = [...union.values()];
  } else if (definition.operation === "intersect") {
    records = [...first]
      .filter(([key]) => indexedSets.slice(1).every((indexed) => indexed.has(key)))
      .map(([, record]) => record);
  } else {
    const excluded = new Set(indexedSets.slice(1).flatMap((indexed) => [...indexed.keys()]));
    records = [...first]
      .filter(([key]) => !excluded.has(key))
      .map(([, record]) => record);
  }
  if (records.length > maxOutputItems) {
    return failed(problem(
      "calculation_collection_limit_exceeded",
      `ObjectSet operation output exceeds ${maxOutputItems} objects.`,
      "$.records"
    ));
  }
  return { ok: true, records, problems: [] };
}

export function validateObjectSetOperationDefinition(
  definition: ObjectSetOperationDefinition
): CalculationProblem[] {
  if (!definition.id.trim()) {
    return [problem(
      "calculation_invalid_definition",
      "ObjectSet operation requires an id.",
      "$.id"
    )];
  }
  if (!["intersect", "subtract", "union"].includes(definition.operation)) {
    return [problem(
      "calculation_invalid_definition",
      `ObjectSet operation is unsupported: ${String(definition.operation)}.`,
      "$.operation"
    )];
  }
  if (!safePath(definition.identityPath) || !safePath(definition.objectTypePath)) {
    return [problem(
      "calculation_invalid_path",
      "ObjectSet identityPath and objectTypePath must be safe explicit paths.",
      "$"
    )];
  }
  return [];
}

function requiredStringPath(input: Record<string, unknown>, path: string): string | null {
  let value: unknown = input;
  for (const segment of path.split(".")) {
    if (!record(value) || !Object.prototype.hasOwnProperty.call(value, segment)) return null;
    value = value[segment];
  }
  return typeof value === "string" && value.trim() ? value : null;
}

function safePath(path: string): boolean {
  return path.split(".").every((segment) =>
    Boolean(segment)
    && segment !== "__proto__"
    && segment !== "prototype"
    && segment !== "constructor"
  );
}

function record(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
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

function failed(problemValue: CalculationProblem): ObjectSetOperationResult {
  return { ok: false, records: [], problems: [problemValue] };
}
