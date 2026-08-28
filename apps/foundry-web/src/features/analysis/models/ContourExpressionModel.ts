import type { MessageKey } from "../../../i18n";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";

export interface ContourExpressionState {
  columnName: string;
  expression: string;
  saved: boolean;
}

export type ContourExpressionParameter = {
  id?: string;
  name: string;
  defaultValue: string;
  type?: string;
  savedAt?: string;
};

export const DEFAULT_CONTOUR_EXPRESSION_STATE: ContourExpressionState = {
  columnName: "average_purity",
  expression: "(part_purity + equipment_capacity) / 2",
  saved: false
};

export const DEFAULT_CONTOUR_INSPECTION_EXPRESSION_STATE: ContourExpressionState = {
  columnName: "inspection_alert",
  expression: `CASE
WHEN date_diff(current_date(), "equipment_inspection_date") > 365
AND "avg_purity" < .90 THEN 'high'
WHEN date_diff(current_date(), "equipment_inspection_date") > 365
AND "avg_purity" >= .90 AND "avg_purity" < .95 THEN 'medium'
WHEN date_diff(current_date(), "equipment_inspection_date") <= 365
AND "avg_purity" < .90 THEN 'medium'
ELSE 'low'
END`,
  saved: false
};

export function contourExpressionTable(
  table: DatasetPreviewTable,
  state: ContourExpressionState,
  parameters: ContourExpressionParameter[] = []
): DatasetPreviewTable {
  const columnName = state.columnName.trim() || "new_column";
  if (!state.saved || table.columns.some((column) => column.id === columnName)) return table;
  const columnType = contourExpressionColumnType(state.expression);
  return {
    ...table,
    columns: [
      ...table.columns,
      { id: columnName, label: columnName, type: columnType }
    ],
    rows: table.rows.map((row) => ({
      ...row,
      [columnName]: contourExpressionValue(row, state.expression, parameters)
    }))
  };
}

export function contourExpressionPreviewRows(
  table: DatasetPreviewTable,
  state: ContourExpressionState,
  parameters: ContourExpressionParameter[] = []
) {
  const columnName = state.columnName.trim() || "new_column";
  return table.rows.slice(0, 5).map((row, index) => ({
    part_id: row.part_id ?? `row-${index + 1}`,
    part_purity: row.part_purity ?? "",
    equipment_capacity: row.equipment_capacity ?? "",
    [columnName]: contourExpressionValue(row, state.expression, parameters),
    value: contourExpressionValue(row, state.expression, parameters)
  }));
}

export function contourExpressionDiagnostic(state: ContourExpressionState): { intent: "success" | "warning"; messageKey: MessageKey } | null {
  const expression = state.expression.trim();
  if (!expression) return { intent: "warning", messageKey: "contourAnalysis.expressionDiagnosticMissing" };
  if (parseContourCaseWhenExpression(expression)) {
    return /current_date\s*\(/i.test(expression)
      ? { intent: "warning", messageKey: "contourAnalysis.expressionDiagnosticRecalculationWarning" }
      : { intent: "success", messageKey: "contourAnalysis.expressionDiagnosticCase" };
  }
  if (parseContourConditionalExpression(expression)) {
    return { intent: "success", messageKey: "contourAnalysis.expressionDiagnosticConditional" };
  }
  if (parseContourParameterExpression(expression)) {
    return { intent: "success", messageKey: "contourAnalysis.expressionDiagnosticParameter" };
  }
  if (/part_purity/i.test(expression) && /equipment_capacity/i.test(expression)) {
    return { intent: "success", messageKey: "contourAnalysis.expressionDiagnosticNumeric" };
  }
  return { intent: "warning", messageKey: "contourAnalysis.expressionDiagnosticLimited" };
}

export function contourParameterExpression(parameter: Pick<ContourExpressionParameter, "name">) {
  return `parameter("${parameter.name}")`;
}

function contourExpressionValue(
  row: Record<string, string>,
  expression: string,
  parameters: ContourExpressionParameter[] = []
): string {
  const parameterReference = parseContourParameterExpression(expression);
  if (parameterReference) {
    return parameters.find((parameter) => parameter.name === parameterReference)?.defaultValue ?? "";
  }
  const caseWhen = parseContourCaseWhenExpression(expression);
  if (caseWhen) {
    for (const branch of caseWhen.branches) {
      if (branch.conditions.every((condition) => evaluateContourExpressionCondition(row, condition))) {
        return branch.value;
      }
    }
    return caseWhen.elseValue;
  }
  const conditional = parseContourConditionalExpression(expression);
  if (conditional) {
    const value = contourNumericValue(contourExpressionRowValue(row, conditional.columnId));
    if (!Number.isFinite(value)) return "";
    return compareContourExpressionValue(value, conditional.operator, conditional.threshold)
      ? conditional.trueValue
      : conditional.falseValue;
  }
  return contourAveragePurityValue(row);
}

function contourExpressionColumnType(expression: string) {
  return parseContourParameterExpression(expression) || parseContourCaseWhenExpression(expression) || parseContourConditionalExpression(expression) ? "string" : "double";
}

function parseContourParameterExpression(expression: string): string | null {
  const match = expression.trim().match(/^parameter\s*\(\s*["']([^"']+)["']\s*\)$/i);
  return match?.[1] ?? null;
}

function parseContourConditionalExpression(expression: string) {
  const match = expression.trim().match(/^if\s*\(\s*([a-zA-Z_][\w.]*)\s*(>=|>|<=|<|==|=)\s*(-?\d+(?:\.\d+)?)\s*,\s*["']([^"']*)["']\s*,\s*["']([^"']*)["']\s*\)$/i);
  if (!match) return null;
  return {
    columnId: match[1],
    operator: match[2],
    threshold: Number.parseFloat(match[3]),
    trueValue: match[4],
    falseValue: match[5]
  };
}

interface ContourCaseWhenExpression {
  branches: Array<{ conditions: ContourExpressionCondition[]; value: string }>;
  elseValue: string;
}

type ContourExpressionCondition =
  | { kind: "numeric"; columnId: string; operator: string; threshold: number }
  | { kind: "dateDiff"; columnId: string; operator: string; threshold: number };

function parseContourCaseWhenExpression(expression: string): ContourCaseWhenExpression | null {
  const compactExpression = expression.trim();
  if (!/^case\b/i.test(compactExpression) || !/\bend\s*$/i.test(compactExpression)) return null;
  const elseMatch = compactExpression.match(/\belse\s+['"]([^'"]+)['"]\s*end\s*$/i);
  const elseValue = elseMatch?.[1] ?? "";
  const branches: ContourCaseWhenExpression["branches"] = [];
  const whenPattern = /\bwhen\s+([\s\S]*?)\s+then\s+['"]([^'"]+)['"]/gi;
  let match: RegExpExecArray | null;
  while ((match = whenPattern.exec(compactExpression))) {
    const conditions = match[1]
      .split(/\s+and\s+/i)
      .map((condition) => parseContourExpressionCondition(condition))
      .filter((condition): condition is ContourExpressionCondition => Boolean(condition));
    if (conditions.length) branches.push({ conditions, value: match[2] });
  }
  return branches.length ? { branches, elseValue } : null;
}

function parseContourExpressionCondition(condition: string): ContourExpressionCondition | null {
  const dateDiff = condition.match(/date_diff\s*\(\s*current_date\s*\(\s*\)\s*,\s*["']?([a-zA-Z_][\w.]*)["']?\s*\)\s*(>=|>|<=|<|==|=)\s*(-?\d+(?:\.\d+)?)/i);
  if (dateDiff) {
    return {
      kind: "dateDiff",
      columnId: dateDiff[1],
      operator: dateDiff[2],
      threshold: Number.parseFloat(dateDiff[3])
    };
  }
  const numeric = condition.match(/["']?([a-zA-Z_][\w.]*)["']?\s*(>=|>|<=|<|==|=)\s*(-?(?:\d+|\.\d+)(?:\.\d+)?)/i);
  if (numeric) {
    return {
      kind: "numeric",
      columnId: numeric[1],
      operator: numeric[2],
      threshold: Number.parseFloat(numeric[3])
    };
  }
  return null;
}

function evaluateContourExpressionCondition(row: Record<string, string>, condition: ContourExpressionCondition): boolean {
  if (condition.kind === "dateDiff") {
    const days = contourDateDiffDays(contourExpressionRowValue(row, condition.columnId));
    return Number.isFinite(days) && compareContourExpressionValue(days, condition.operator, condition.threshold);
  }
  const value = contourNumericValue(contourExpressionRowValue(row, condition.columnId));
  return Number.isFinite(value) && compareContourExpressionValue(value, condition.operator, condition.threshold);
}

function contourExpressionRowValue(row: Record<string, string>, columnId: string): string | undefined {
  if (row[columnId] !== undefined) return row[columnId];
  if (columnId === "avg_purity") return row.average_purity;
  if (columnId === "average_purity") return row.avg_purity;
  return undefined;
}

function contourDateDiffDays(value: string | undefined): number {
  if (!value) return Number.NaN;
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return Number.NaN;
  const current = new Date("2026-06-15T00:00:00Z");
  return Math.floor((current.getTime() - date.getTime()) / 86_400_000);
}

function compareContourExpressionValue(value: number, operator: string, threshold: number): boolean {
  switch (operator) {
    case ">":
      return value > threshold;
    case "<":
      return value < threshold;
    case "<=":
      return value <= threshold;
    case "==":
    case "=":
      return value === threshold;
    case ">=":
    default:
      return value >= threshold;
  }
}

function contourAveragePurityValue(row: Record<string, string>): string {
  const purity = contourNumericValue(row.part_purity ?? "");
  const capacity = contourNumericValue(row.equipment_capacity ?? "");
  if (!Number.isFinite(purity) && !Number.isFinite(capacity)) return "";
  if (!Number.isFinite(purity)) return capacity.toFixed(1);
  if (!Number.isFinite(capacity)) return purity.toFixed(1);
  const normalizedCapacity = purity > 0 && purity <= 1 && capacity > 1 ? capacity / 100 : capacity;
  const normalizedPurity = capacity > 0 && capacity <= 1 && purity > 1 ? purity / 100 : purity;
  const average = (normalizedPurity + normalizedCapacity) / 2;
  return average <= 1 ? average.toFixed(3).replace(/0+$/, "").replace(/\.$/, "") : average.toFixed(1);
}

function contourNumericValue(value: string | undefined): number {
  if (!value) return Number.NaN;
  const direct = Number.parseFloat(value);
  if (Number.isFinite(direct)) return direct;
  const embedded = value.match(/-?\d+(?:\.\d+)?/);
  return embedded ? Number.parseFloat(embedded[0]) : Number.NaN;
}
