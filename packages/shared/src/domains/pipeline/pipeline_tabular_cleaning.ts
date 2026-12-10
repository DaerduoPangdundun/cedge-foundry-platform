import type {
  PipelinePreviewColumn,
  PipelineTransformCastType,
  PipelineTransformStep
} from "../../pipeline.js";

interface PipelineTabularData {
  columns: PipelinePreviewColumn[];
  rows: string[][];
}

type FilterCondition = NonNullable<PipelineTransformStep["conditions"]>[number];

interface CleaningOptions {
  requireColumns?: boolean;
  matchCustomFilter?: (condition: FilterCondition, row: string[]) => boolean;
  matchRegex?: (value: string, pattern: string, exact: boolean) => boolean;
  replaceRegex?: (value: string, pattern: string, replacement: string) => string;
}

export function normalizePipelineFieldKey(value: string): string {
  return value
    .trim()
    .replace(/[^a-zA-Z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toLowerCase() || "field";
}

export function pipelineCastCell(value: string, castType: PipelineTransformCastType): string {
  const trimmed = value.trim();
  if (castType === "String") return trimmed;
  if (!trimmed || trimmed.toLowerCase() === "null") return "";
  if (castType === "Double" || castType === "Integer" || castType === "Long") {
    const numeric = Number(trimmed);
    if (!Number.isFinite(numeric)) return "";
    return String(castType === "Double" ? numeric : Math.trunc(numeric));
  }
  if (castType === "Boolean") {
    const lowered = trimmed.toLowerCase();
    if (["true", "1", "yes", "y"].includes(lowered)) return "true";
    if (["false", "0", "no", "n"].includes(lowered)) return "false";
    return "";
  }
  if (castType === "Date" || castType === "Timestamp") {
    const dateText = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/i.test(trimmed)
      ? `${trimmed.replace(" ", "T")}Z`
      : trimmed;
    const parsed = Date.parse(dateText);
    if (Number.isNaN(parsed)) return "";
    const iso = new Date(parsed).toISOString();
    return castType === "Date" ? iso.slice(0, 10) : iso;
  }
  return trimmed;
}

function pipelineCleaningColumnIndex(columns: PipelinePreviewColumn[], identifier: string): number {
  const exact = columns.findIndex((column) => column.key === identifier);
  if (exact >= 0) return exact;
  const lower = identifier.toLowerCase();
  const normalized = normalizePipelineFieldKey(identifier);
  return columns.findIndex((column) =>
    column.label === identifier
    || column.key.toLowerCase() === lower
    || column.label.toLowerCase() === lower
    || normalizePipelineFieldKey(column.key) === normalized
    || normalizePipelineFieldKey(column.label) === normalized
  );
}

function filterConditionMatches(value: string, condition: FilterCondition, options: CleaningOptions): boolean {
  const nullish = value.toLowerCase() === "null"
    || (condition.treatEmptyAsNull !== false && value.trim() === "");
  if (condition.operator === "isNull") return nullish;
  if (condition.operator === "isNotNull") return !nullish;

  const expected = condition.value ?? "";
  if (!expected) return true;
  const actualLower = value.toLowerCase();
  const expectedLower = expected.toLowerCase();
  switch (condition.operator) {
    case "notEquals": return value !== expected;
    case "contains": return actualLower.includes(expectedLower);
    case "startsWith": return actualLower.startsWith(expectedLower);
    case "endsWith": return actualLower.endsWith(expectedLower);
    case "regexFind": return options.matchRegex?.(value, expected, false) ?? false;
    case "regexMatch": return options.matchRegex?.(value, expected, true) ?? false;
    default: return value === expected;
  }
}

function projectColumns(input: PipelineTabularData, indexes: number[]): PipelineTabularData {
  return {
    columns: indexes.map((index) => input.columns[index]!),
    rows: input.rows.map((row) => indexes.map((index) => row[index] ?? ""))
  };
}

/** Applies the tabular steps shared by the interactive sample and the governed build. */
export function applyPipelineTabularCleaningStep(
  input: PipelineTabularData,
  step: PipelineTransformStep,
  options: CleaningOptions = {}
): PipelineTabularData | undefined {
  const { columns, rows } = input;
  function columnIndex(key: string, byLabel = false): number {
    const index = byLabel
      ? pipelineCleaningColumnIndex(columns, key)
      : columns.findIndex((column) => column.key === key);
    if (index < 0 && options.requireColumns) throw new Error(`column "${key}" is unavailable`);
    return index;
  }

  if (step.kind === "dropColumns" || step.kind === "selectColumns") {
    const keys = step.dropColumnKeys?.length ? step.dropColumnKeys : [step.columnKey];
    const indexes = keys.map((key) => columnIndex(key, true)).filter((index) => index >= 0);
    if (!indexes.length) return input;
    if (step.kind === "selectColumns") return projectColumns(input, indexes);
    const dropped = new Set(indexes);
    return projectColumns(input, columns.map((_, index) => index).filter((index) => !dropped.has(index)));
  }

  if (step.kind === "applyToMultipleColumns") {
    const pattern = step.multiColumnRegexPattern;
    if (step.multiColumnFunction !== "cast" || (pattern && !options.replaceRegex)) return undefined;
    const keys = step.multiColumnKeys?.length ? step.multiColumnKeys : [step.columnKey];
    const indexes = new Set(keys.map((key) => columnIndex(key, true)).filter((index) => index >= 0));
    if (!indexes.size) return input;
    const castType = step.multiColumnCastType ?? step.castType ?? "String";
    const cast = {
      columns: columns.map((column, index) => indexes.has(index) ? { ...column, type: castType } : column),
      rows: rows.map((row) => row.map((value, index) => indexes.has(index)
        ? pipelineCastCell(pattern
          ? options.replaceRegex!(value, pattern, step.multiColumnRegexReplacement ?? "")
          : value, castType)
        : value))
    };
    return step.keepUnmatchedColumns === false
      ? projectColumns(cast, columns.map((_, index) => index).filter((index) => indexes.has(index)))
      : cast;
  }

  if (step.kind !== "trimWhitespace" && step.kind !== "filterRows" && step.kind !== "cast") return undefined;
  const index = columnIndex(step.columnKey);
  if (index < 0) return input;

  if (step.kind === "filterRows") {
    const conditions: FilterCondition[] = step.conditions?.length ? step.conditions : [{
      columnKey: step.columnKey,
      operator: step.operator ?? "equals",
      value: step.value,
      treatEmptyAsNull: true
    }];
    if (conditions.some((condition) => condition.customFunctionId
      ? !options.matchCustomFilter
      : (condition.operator === "regexFind" || condition.operator === "regexMatch") && !options.matchRegex)) {
      return undefined;
    }
    const predicates = conditions.map((condition) => {
      if (condition.customFunctionId) return (row: string[]) => options.matchCustomFilter!(condition, row);
      const conditionIndex = columnIndex(condition.columnKey);
      return (row: string[]) => conditionIndex >= 0 && filterConditionMatches(row[conditionIndex] ?? "", condition, options);
    });
    return {
      columns,
      rows: rows.filter((row) => {
        const matches = step.conditionMode === "any"
          ? predicates.some((predicate) => predicate(row))
          : predicates.every((predicate) => predicate(row));
        return step.filterMode === "remove" ? !matches : matches;
      })
    };
  }

  if (step.kind === "trimWhitespace") {
    return { columns, rows: rows.map((row) => row.map((value, cellIndex) => cellIndex === index ? value.trim() : value)) };
  }
  const castType = step.castType ?? "String";
  const remaining = columns.map((_, column) => column).filter((column) => column !== index);
  return {
    columns: [{ ...columns[index]!, type: castType }, ...remaining.map((column) => columns[column]!)],
    rows: rows.map((row) => [
      pipelineCastCell(row[index] ?? "", castType),
      ...remaining.map((column) => row[column] ?? "")
    ])
  };
}
