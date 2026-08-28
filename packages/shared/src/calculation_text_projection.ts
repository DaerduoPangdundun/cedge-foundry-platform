import type { CalculationProblem } from "./calculation.js";

export interface CalculationTextProjectionHeaderDefinition {
  label: string;
  valuePath: string;
}

/**
 * Versioned, deterministic text projection for Function values.
 *
 * The definition deliberately contains every source and property path. The
 * evaluator has no knowledge of semantic search, Ontology object types, or
 * domain property names.
 */
export interface CalculationTextProjectionDefinition {
  id: string;
  itemSourcePaths: string[];
  itemTextPaths: string[];
  headers?: CalculationTextProjectionHeaderDefinition[];
  maxItems?: number;
  separator?: string;
  deduplicate?: boolean;
}

export interface CalculationTextProjectionOptions {
  maxItems?: number;
  maxTextLength?: number;
}

export type CalculationTextProjectionResult =
  | { ok: true; value: string; itemCount: number; problems: [] }
  | { ok: false; value: ""; itemCount: 0; problems: CalculationProblem[] };

const DEFAULT_MAX_ITEMS = 100;
const DEFAULT_MAX_TEXT_LENGTH = 100_000;
const SAFE_PATH_SEGMENT = /^[A-Za-z0-9_$ -]+$/;

export function validateCalculationTextProjectionDefinition(
  definition: CalculationTextProjectionDefinition
): CalculationProblem[] {
  const problems: CalculationProblem[] = [];
  if (!definition.id.trim()) {
    problems.push(problem("Calculation text projection requires an id.", "$.id"));
  }
  appendPathListProblems(problems, definition.itemSourcePaths, "$.itemSourcePaths", "item source");
  appendPathListProblems(problems, definition.itemTextPaths, "$.itemTextPaths", "item text");
  definition.headers?.forEach((header, index) => {
    if (!header.label.trim()) {
      problems.push(problem("Text projection header labels cannot be empty.", `$.headers[${index}].label`));
    }
    if (!safeValuePath(header.valuePath)) {
      problems.push(problem(
        `Text projection header path is invalid: ${header.valuePath}.`,
        `$.headers[${index}].valuePath`
      ));
    }
  });
  if (definition.maxItems !== undefined
    && (!Number.isInteger(definition.maxItems) || definition.maxItems < 1)) {
    problems.push(problem("Text projection maxItems must be a positive integer.", "$.maxItems"));
  }
  if (definition.separator !== undefined && !definition.separator.length) {
    problems.push(problem("Text projection separator cannot be empty.", "$.separator"));
  }
  return problems;
}

export function evaluateCalculationTextProjection(
  definition: CalculationTextProjectionDefinition,
  source: unknown,
  options: CalculationTextProjectionOptions = {}
): CalculationTextProjectionResult {
  const problems = validateCalculationTextProjectionDefinition(definition);
  if (problems.length) return { ok: false, value: "", itemCount: 0, problems };
  const maximumItems = Math.min(
    definition.maxItems ?? DEFAULT_MAX_ITEMS,
    boundedLimit(options.maxItems, DEFAULT_MAX_ITEMS)
  );
  const maximumTextLength = boundedLimit(options.maxTextLength, DEFAULT_MAX_TEXT_LENGTH);
  const items = firstResolvedItems(source, definition.itemSourcePaths).slice(0, maximumItems);
  const itemTexts = items
    .map((item) => firstTextValue(item, definition.itemTextPaths))
    .filter((value): value is string => Boolean(value));
  const projectedItems = definition.deduplicate === false
    ? itemTexts
    : [...new Set(itemTexts)];
  const headerTexts = (definition.headers ?? [])
    .map((header) => {
      const value = scalarText(resolveValuePath(source, header.valuePath));
      return value ? `${header.label}: ${value}` : "";
    })
    .filter(Boolean);
  const separator = definition.separator ?? "\n";
  const value = [...headerTexts, ...projectedItems].join(separator);
  if (value.length > maximumTextLength) {
    return {
      ok: false,
      value: "",
      itemCount: 0,
      problems: [{
        code: "calculation_collection_limit_exceeded",
        message: `Text projection output exceeds ${maximumTextLength} characters.`,
        expressionPath: "$"
      }]
    };
  }
  return { ok: true, value, itemCount: projectedItems.length, problems: [] };
}

function firstResolvedItems(source: unknown, paths: readonly string[]): unknown[] {
  for (const path of paths) {
    const resolved = resolveValuePath(source, path);
    if (Array.isArray(resolved)) return resolved;
    if (resolved !== undefined && resolved !== null) return [resolved];
  }
  return [];
}

function firstTextValue(value: unknown, paths: readonly string[]): string {
  for (const path of paths) {
    const projected = scalarText(resolveValuePath(value, path));
    if (projected) return projected;
  }
  return "";
}

function resolveValuePath(value: unknown, path: string): unknown {
  if (path === "$") return value;
  let current = value;
  for (const segment of path.split(".")) {
    if (!record(current)) return undefined;
    current = current[segment];
  }
  return current;
}

function scalarText(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return "";
}

function appendPathListProblems(
  problems: CalculationProblem[],
  paths: readonly string[],
  expressionPath: string,
  label: string
): void {
  if (!paths.length) {
    problems.push(problem(`Text projection requires at least one ${label} path.`, expressionPath));
    return;
  }
  paths.forEach((path, index) => {
    if (!safeValuePath(path)) {
      problems.push(problem(
        `Text projection ${label} path is invalid: ${path}.`,
        `${expressionPath}[${index}]`
      ));
    }
  });
}

function safeValuePath(path: string): boolean {
  if (path === "$") return true;
  return Boolean(path.trim())
    && path.length <= 512
    && path.split(".").every((segment) =>
      Boolean(segment)
      && SAFE_PATH_SEGMENT.test(segment)
      && segment !== "__proto__"
      && segment !== "prototype"
      && segment !== "constructor");
}

function boundedLimit(value: number | undefined, fallback: number): number {
  return Number.isInteger(value) && (value ?? 0) > 0 ? value! : fallback;
}

function record(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function problem(message: string, expressionPath: string): CalculationProblem {
  return { code: "calculation_invalid_definition", message, expressionPath };
}
