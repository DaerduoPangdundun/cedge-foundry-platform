import type { CalculationProblem } from "../../calculation.js";
import { stableValueIdentity } from "../../collection_values.js";

export type CalculationJoinType = "inner" | "left";
export type CalculationJoinCardinality = "one_to_one" | "many_to_one" | "one_to_many";
export type CalculationJoinMissingKeyPolicy = "fail" | "skip";

export interface CalculationJoinDefinition {
  id: string;
  joinType: CalculationJoinType;
  cardinality: CalculationJoinCardinality;
  leftKeyPath: string;
  rightKeyPath: string;
  leftAlias: string;
  rightAlias: string;
  missingKeyPolicy?: CalculationJoinMissingKeyPolicy;
}

export interface CalculationJoinOptions {
  maxLeftItems?: number;
  maxRightItems?: number;
  maxOutputItems?: number;
}

export type CalculationJoinResult =
  | { ok: true; rows: Record<string, unknown>[]; problems: [] }
  | { ok: false; rows: []; problems: CalculationProblem[] };

const DEFAULT_MAX_ITEMS = 100_000;
const DEFAULT_MAX_OUTPUT_ITEMS = 100_000;

export function evaluateCalculationJoin(
  definition: CalculationJoinDefinition,
  leftRows: readonly Record<string, unknown>[],
  rightRows: readonly Record<string, unknown>[],
  options: CalculationJoinOptions = {}
): CalculationJoinResult {
  const problems = validateCalculationJoinDefinition(definition);
  if (problems.length) return { ok: false, rows: [], problems };
  const maxLeftItems = boundedLimit(options.maxLeftItems, DEFAULT_MAX_ITEMS);
  const maxRightItems = boundedLimit(options.maxRightItems, DEFAULT_MAX_ITEMS);
  const maxOutputItems = boundedLimit(options.maxOutputItems, DEFAULT_MAX_OUTPUT_ITEMS);
  if (leftRows.length > maxLeftItems || rightRows.length > maxRightItems) {
    return failed(problem(
      "calculation_collection_limit_exceeded",
      `Join input exceeds configured limits (${maxLeftItems} left, ${maxRightItems} right).`,
      "$.sources"
    ));
  }

  const rightIndex = new Map<string, Record<string, unknown>[]>();
  for (let index = 0; index < rightRows.length; index += 1) {
    const key = joinKey(rightRows[index]!, definition.rightKeyPath);
    if (!key.ok) {
      if (definition.missingKeyPolicy === "skip") continue;
      return failed(problem(
        key.code,
        `Right join key is invalid at item ${index}.`,
        `$.right[${index}]`,
        definition.rightKeyPath
      ));
    }
    const matches = rightIndex.get(key.identity) ?? [];
    matches.push(rightRows[index]!);
    rightIndex.set(key.identity, matches);
  }
  if (definition.cardinality !== "one_to_many") {
    for (const [identity, matches] of rightIndex) {
      if (matches.length > 1) {
        return failed(problem(
          "calculation_duplicate_identity",
          `Right join key is duplicated: ${identity}.`,
          "$.right",
          definition.rightKeyPath
        ));
      }
    }
  }

  const leftIdentities = new Set<string>();
  const rows: Record<string, unknown>[] = [];
  for (let index = 0; index < leftRows.length; index += 1) {
    const left = leftRows[index]!;
    const key = joinKey(left, definition.leftKeyPath);
    if (!key.ok) {
      if (definition.missingKeyPolicy === "skip") continue;
      return failed(problem(
        key.code,
        `Left join key is invalid at item ${index}.`,
        `$.left[${index}]`,
        definition.leftKeyPath
      ));
    }
    if (definition.cardinality === "one_to_one") {
      if (leftIdentities.has(key.identity)) {
        return failed(problem(
          "calculation_duplicate_identity",
          `Left join key is duplicated: ${key.identity}.`,
          `$.left[${index}]`,
          definition.leftKeyPath
        ));
      }
      leftIdentities.add(key.identity);
    }
    const matches = rightIndex.get(key.identity) ?? [];
    if (matches.length === 0) {
      if (definition.joinType === "left") {
        rows.push(joinedRow(definition, left, null));
      }
    } else {
      for (const right of matches) {
        rows.push(joinedRow(definition, left, right));
        if (rows.length > maxOutputItems) {
          return failed(problem(
            "calculation_collection_limit_exceeded",
            `Join output exceeds ${maxOutputItems} rows.`,
            "$.rows"
          ));
        }
      }
    }
  }
  return { ok: true, rows, problems: [] };
}

export function validateCalculationJoinDefinition(
  definition: CalculationJoinDefinition
): CalculationProblem[] {
  if (!definition.id?.trim()) {
    return [problem("calculation_invalid_definition", "Join definition requires an id.", "$.id")];
  }
  if (!["inner", "left"].includes(definition.joinType)) {
    return [problem(
      "calculation_invalid_definition",
      `Join type is unsupported: ${String(definition.joinType)}.`,
      "$.joinType"
    )];
  }
  if (!["one_to_one", "many_to_one", "one_to_many"].includes(definition.cardinality)) {
    return [problem(
      "calculation_invalid_definition",
      `Join cardinality is unsupported: ${String(definition.cardinality)}.`,
      "$.cardinality"
    )];
  }
  if (!safePath(definition.leftKeyPath) || !safePath(definition.rightKeyPath)) {
    return [problem(
      "calculation_invalid_path",
      "Join key paths must be safe explicit paths.",
      "$"
    )];
  }
  if (
    !safeAlias(definition.leftAlias)
    || !safeAlias(definition.rightAlias)
    || definition.leftAlias === definition.rightAlias
  ) {
    return [problem(
      "calculation_invalid_definition",
      "Join aliases must be safe and distinct.",
      "$"
    )];
  }
  if (
    definition.missingKeyPolicy !== undefined
    && definition.missingKeyPolicy !== "fail"
    && definition.missingKeyPolicy !== "skip"
  ) {
    return [problem(
      "calculation_invalid_definition",
      "Join missingKeyPolicy must be fail or skip.",
      "$.missingKeyPolicy"
    )];
  }
  return [];
}

function joinedRow(
  definition: CalculationJoinDefinition,
  left: Record<string, unknown>,
  right: Record<string, unknown> | null
): Record<string, unknown> {
  return {
    [definition.leftAlias]: left,
    [definition.rightAlias]: right
  };
}

function joinKey(
  row: Record<string, unknown>,
  path: string
):
  | { ok: true; identity: string }
  | { ok: false; code: "calculation_input_missing" | "calculation_input_type_mismatch" } {
  let value: unknown = row;
  for (const segment of path.split(".")) {
    if (!record(value) || !Object.prototype.hasOwnProperty.call(value, segment)) {
      return { ok: false, code: "calculation_input_missing" };
    }
    value = value[segment];
  }
  if (
    typeof value !== "string"
    && typeof value !== "boolean"
    && (typeof value !== "number" || !Number.isFinite(value))
  ) {
    return { ok: false, code: "calculation_input_type_mismatch" };
  }
  return { ok: true, identity: stableValueIdentity(value) };
}

function safePath(path: string): boolean {
  return path.split(".").every(safeAlias);
}

function safeAlias(value: string): boolean {
  return /^[A-Za-z_$][A-Za-z0-9_$-]{0,79}$/.test(value)
    && value !== "__proto__"
    && value !== "prototype"
    && value !== "constructor";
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

function failed(problemValue: CalculationProblem): CalculationJoinResult {
  return { ok: false, rows: [], problems: [problemValue] };
}
