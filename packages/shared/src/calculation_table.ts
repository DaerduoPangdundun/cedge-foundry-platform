import {
  evaluateCalculation,
  type CalculationEvaluationOptions,
  type CalculationExpression,
  type CalculationPrimitive,
  type CalculationProblem
} from "./calculation.js";
import { validateCalculationExpression } from "./calculation_validation.js";

export interface CalculationTableFieldDefinition {
  id: string;
  expression: CalculationExpression;
}

export interface CalculationTableSortDefinition {
  expression: CalculationExpression;
  direction: "ascending" | "descending";
  nulls?: "first" | "last";
}

export interface CalculationTableDefinition {
  id: string;
  fields: CalculationTableFieldDefinition[];
  filter?: CalculationExpression;
  sort?: CalculationTableSortDefinition[];
  limit?: number;
}

export interface CalculationTableOptions extends CalculationEvaluationOptions {
  maxInputItems?: number;
  maxOutputItems?: number;
}

export type CalculationTableResult =
  | { ok: true; rows: Record<string, CalculationPrimitive>[]; problems: [] }
  | { ok: false; rows: []; problems: CalculationProblem[] };

const DEFAULT_MAX_INPUT_ITEMS = 100_000;
const DEFAULT_MAX_OUTPUT_ITEMS = 10_000;

type ProjectedRow = {
  index: number;
  row: Record<string, CalculationPrimitive>;
  sortValues: CalculationPrimitive[];
};

export function evaluateCalculationTable(
  definition: CalculationTableDefinition,
  sourceRows: readonly Record<string, unknown>[],
  parameters: Record<string, unknown> = {},
  options: CalculationTableOptions = {}
): CalculationTableResult {
  const definitionProblems = validateTableDefinition(definition, options);
  if (definitionProblems.length) return { ok: false, rows: [], problems: definitionProblems };
  const maxInputItems = boundedLimit(options.maxInputItems, DEFAULT_MAX_INPUT_ITEMS);
  const maxOutputItems = boundedLimit(options.maxOutputItems, DEFAULT_MAX_OUTPUT_ITEMS);
  if (sourceRows.length > maxInputItems) {
    return failed(problem(
      "calculation_collection_limit_exceeded",
      `Calculation table input exceeds ${maxInputItems} items.`,
      "$"
    ));
  }
  const outputLimit = Math.min(definition.limit ?? maxOutputItems, maxOutputItems);
  const projected: ProjectedRow[] = [];
  for (let index = 0; index < sourceRows.length; index += 1) {
    const source = sourceRows[index]!;
    const inputs = { row: source, index, parameters };
    if (definition.filter) {
      const filter = evaluateCalculation(definition.filter, inputs, options);
      if (!filter.ok) return failed(withRow(filter.problems[0]!, index));
      if (typeof filter.value !== "boolean") {
        return failed(problem(
          "calculation_output_type_mismatch",
          `Calculation table filter must return boolean at item ${index}.`,
          "$.filter"
        ));
      }
      if (!filter.value) continue;
    }
    const row: Record<string, CalculationPrimitive> = {};
    for (let fieldIndex = 0; fieldIndex < definition.fields.length; fieldIndex += 1) {
      const field = definition.fields[fieldIndex]!;
      const result = evaluateCalculation(field.expression, inputs, options);
      if (!result.ok) return failed(withRow(result.problems[0]!, index));
      row[field.id] = result.value;
    }
    const sortValues: CalculationPrimitive[] = [];
    for (let sortIndex = 0; sortIndex < (definition.sort?.length ?? 0); sortIndex += 1) {
      const sort = definition.sort![sortIndex]!;
      const result = evaluateCalculation(sort.expression, inputs, options);
      if (!result.ok) return failed(withRow(result.problems[0]!, index));
      sortValues.push(result.value);
    }
    projected.push({ index, row, sortValues });
  }
  projected.sort((left, right) => compareProjectedRows(left, right, definition.sort ?? []));
  return {
    ok: true,
    rows: projected.slice(0, outputLimit).map((entry) => entry.row),
    problems: []
  };
}

function validateTableDefinition(
  definition: CalculationTableDefinition,
  options: CalculationEvaluationOptions
): CalculationProblem[] {
  const problems: CalculationProblem[] = [];
  if (!definition.id.trim()) {
    problems.push(problem("calculation_invalid_definition", "Calculation table requires an id.", "$.id"));
  }
  if (!definition.fields.length) {
    problems.push(problem("calculation_invalid_definition", "Calculation table requires at least one field.", "$.fields"));
  }
  const ids = new Set<string>();
  definition.fields.forEach((field, index) => {
    if (!safeFieldId(field.id) || ids.has(field.id)) {
      problems.push(problem(
        "calculation_invalid_definition",
        `Calculation table field is invalid or duplicated: ${field.id}.`,
        `$.fields[${index}].id`
      ));
    }
    ids.add(field.id);
    appendExpressionProblems(problems, field.expression, `$.fields[${index}].expression`, options);
  });
  if (definition.filter) appendExpressionProblems(problems, definition.filter, "$.filter", options);
  definition.sort?.forEach((sort, index) => {
    appendExpressionProblems(problems, sort.expression, `$.sort[${index}].expression`, options);
  });
  if (definition.limit !== undefined && (!Number.isInteger(definition.limit) || definition.limit < 1)) {
    problems.push(problem(
      "calculation_invalid_definition",
      "Calculation table limit must be a positive integer.",
      "$.limit"
    ));
  }
  return problems;
}

function appendExpressionProblems(
  problems: CalculationProblem[],
  expression: CalculationExpression,
  prefix: string,
  options: CalculationEvaluationOptions
): void {
  const validation = validateCalculationExpression(expression, options);
  if (validation.ok) return;
  problems.push(...validation.problems.map((entry) => ({
    ...entry,
    expressionPath: `${prefix}${entry.expressionPath === "$" ? "" : entry.expressionPath.slice(1)}`
  })));
}

function compareProjectedRows(
  left: ProjectedRow,
  right: ProjectedRow,
  sortDefinitions: CalculationTableSortDefinition[]
): number {
  for (let index = 0; index < sortDefinitions.length; index += 1) {
    const definition = sortDefinitions[index]!;
    const compared = compareValues(
      left.sortValues[index] ?? null,
      right.sortValues[index] ?? null,
      definition.nulls ?? "last"
    );
    if (compared !== 0) {
      const hasNull = left.sortValues[index] === null || left.sortValues[index] === undefined
        || right.sortValues[index] === null || right.sortValues[index] === undefined;
      return hasNull || definition.direction === "ascending" ? compared : -compared;
    }
  }
  return left.index - right.index;
}

function compareValues(
  left: CalculationPrimitive,
  right: CalculationPrimitive,
  nulls: "first" | "last"
): number {
  if (left === right) return 0;
  if (left === null) return nulls === "first" ? -1 : 1;
  if (right === null) return nulls === "first" ? 1 : -1;
  if (typeof left === "number" && typeof right === "number") return left - right;
  if (typeof left === "boolean" && typeof right === "boolean") return Number(left) - Number(right);
  return compareStableStrings(String(left), String(right));
}

function compareStableStrings(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function safeFieldId(value: string): boolean {
  return Boolean(value.trim())
    && value !== "__proto__"
    && value !== "prototype"
    && value !== "constructor";
}

function withRow(problemValue: CalculationProblem, index: number): CalculationProblem {
  return {
    ...problemValue,
    expressionPath: `$.items[${index}]${problemValue.expressionPath.slice(1)}`
  };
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

function failed(problemValue: CalculationProblem): CalculationTableResult {
  return { ok: false, rows: [], problems: [problemValue] };
}
