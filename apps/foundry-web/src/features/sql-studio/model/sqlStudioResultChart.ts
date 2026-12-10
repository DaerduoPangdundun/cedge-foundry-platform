import type { SqlStudioTable, SqlStudioValue } from "#shared/sql-studio";
import { sqlStudioDisplayValue } from "./sqlStudioResultData";

export type SqlStudioResultChartColumn = SqlStudioTable["columns"][number] & { synthetic?: "rowCount" };
export type SqlStudioResultChartType = "bar" | "line" | "scatter" | "pie" | "histogram";
export type SqlStudioResultChartRow = { label: string; value: number };

export function resultChartVegaLiteSpec({
  chartType,
  label,
  metric,
  rows
}: {
  chartType: SqlStudioResultChartType;
  label: string;
  metric: string;
  rows: SqlStudioResultChartRow[];
}) {
  const mark = chartType === "line"
    ? { point: true, type: "line" }
    : chartType === "scatter"
      ? { filled: true, type: "point" }
      : chartType === "pie"
        ? { type: "arc" }
        : { type: "bar" };
  const encoding = chartType === "pie"
    ? {
        color: { field: label, type: "nominal" },
        theta: { field: metric, type: "quantitative" },
        tooltip: [
          { field: label, type: "nominal" },
          { field: metric, type: "quantitative" }
        ]
      }
    : {
        tooltip: [
          { field: label, type: "nominal" },
          { field: metric, type: "quantitative" }
        ],
        x: { field: label, sort: null, type: "nominal" },
        y: { field: metric, type: "quantitative" }
      };
  return {
    "$schema": "https://vega.github.io/schema/vega-lite/v5.json",
    data: {
      values: rows.map((row) => ({ [label]: row.label, [metric]: row.value }))
    },
    encoding,
    mark,
    title: `${metric} by ${label}`
  };
}

export function resultChartNumericColumns(
  table: SqlStudioTable,
  rows: Array<Record<string, SqlStudioValue | undefined>>,
  rowCountLabel: string
): SqlStudioResultChartColumn[] {
  const numericColumns = table.columns.filter((column) => {
    if (column.type !== "long" && column.type !== "double") return false;
    return rows.some((row) => Number.isFinite(Number(row[column.id])));
  });
  const hasAnalyticalMetric = numericColumns.some((column) => resultChartMetricScore(column) >= 5);
  return rows.length && !hasAnalyticalMetric
    ? [...numericColumns, { id: "__row_count__", label: rowCountLabel, type: "long", synthetic: "rowCount" }]
    : numericColumns;
}

export function pickResultChartNumericColumn(
  table: SqlStudioTable,
  rows: Array<Record<string, SqlStudioValue | undefined>>,
  rowCountLabel: string
) {
  const numericColumns = resultChartNumericColumns(table, rows, rowCountLabel);
  return [...numericColumns].sort((left, right) => resultChartMetricScore(right) - resultChartMetricScore(left))[0];
}

export function pickResultChartLabelColumn(table: SqlStudioTable, numericColumnId?: string) {
  const labelColumns = table.columns.filter((column) => column.id !== numericColumnId);
  return [...labelColumns].sort((left, right) => resultChartLabelScore(right) - resultChartLabelScore(left))[0];
}

export function aggregateResultChartRows(
  rows: Array<Record<string, SqlStudioValue | undefined>>,
  numericColumnId: string,
  labelColumnId?: string
): SqlStudioResultChartRow[] {
  const grouped = new Map<string, number>();
  rows.forEach((row, index) => {
    const rawValue = numericColumnId === "__row_count__" ? 1 : Number(row[numericColumnId]);
    const value = Number.isFinite(rawValue) ? rawValue : 0;
    const label = labelColumnId
      ? sqlStudioDisplayValue(row[labelColumnId]) || `${index + 1}`
      : `${index + 1}`;
    grouped.set(label, (grouped.get(label) ?? 0) + value);
  });
  return Array.from(grouped, ([label, value]) => ({ label, value })).sort((left, right) => {
    const timeCompare = compareResultChartLabels(left.label, right.label);
    return timeCompare ?? Math.abs(right.value) - Math.abs(left.value);
  });
}

export function aggregateResultHistogramRows(
  rows: Array<Record<string, SqlStudioValue | undefined>>,
  numericColumnId: string,
  locale = "en-US"
): SqlStudioResultChartRow[] {
  const values = rows
    .map((row) => Number(row[numericColumnId]))
    .filter((value) => Number.isFinite(value));
  if (!values.length) return [];
  const min = Math.min(...values);
  const max = Math.max(...values);
  if (min === max) return [{ label: formatResultChartBinLabel(min, locale), value: values.length }];
  const binCount = Math.min(8, Math.max(3, Math.ceil(Math.sqrt(values.length))));
  const width = (max - min) / binCount;
  const bins = Array.from({ length: binCount }, (_, index) => ({
    label: `${formatResultChartBinLabel(min + width * index, locale)}-${formatResultChartBinLabel(index === binCount - 1 ? max : min + width * (index + 1), locale)}`,
    value: 0
  }));
  values.forEach((value) => {
    const index = value === max
      ? bins.length - 1
      : Math.max(0, Math.min(bins.length - 1, Math.floor((value - min) / width)));
    const bin = bins[index];
    if (bin) bin.value += 1;
  });
  return bins;
}

export function resultChartSegmentColor(index: number) {
  return ["#2f7aa3", "#4f6fd7", "#2f8f83", "#c27432", "#8f63c7", "#c54d6b", "#6b7f95", "#56a9c3"][index % 8];
}

function formatResultChartBinLabel(value: number, locale: string) {
  if (Math.abs(value) >= 1_000_000) return value.toExponential(1);
  if (Math.abs(value) >= 100) return new Intl.NumberFormat(locale).format(Math.round(value));
  if (Number.isInteger(value)) return new Intl.NumberFormat(locale).format(value);
  return value.toFixed(1);
}

function resultChartMetricScore(column: SqlStudioResultChartColumn) {
  if (column.synthetic === "rowCount") return 6;
  const id = column.id.toLowerCase();
  const label = column.label.toLowerCase();
  const text = `${id} ${label}`;
  if (/(\b|_)(id|rid)$|(_id$)|(^id$)|timestamp|started_at|completed_at|scheduled_at|updated_at|created_at/u.test(text)) return -4;
  if (/(count|total|sum|active|value|amount|revenue|duration|jobs?|visits?)/u.test(text)) return 5;
  if (/(year|month|day|rank|index|number)$/u.test(id)) return 1;
  return 2;
}

function resultChartLabelScore(column: SqlStudioTable["columns"][number]) {
  const id = column.id.toLowerCase();
  const label = column.label.toLowerCase();
  const text = `${id} ${label}`;
  if (/(month|week|date|time|period|year)/u.test(text)) return 5;
  if (column.type === "timestamp") return 4;
  if (/(status|state|region|category|type|segment)/u.test(text)) return 4;
  if (/(name|title|label)/u.test(text)) return 3;
  if (/(\b|_)(id|rid)$|(_id$)|(^id$)/u.test(text)) return 0;
  if (column.type === "string") return 2;
  return 1;
}

function compareResultChartLabels(left: string, right: string) {
  const leftTime = Date.parse(left);
  const rightTime = Date.parse(right);
  if (Number.isFinite(leftTime) && Number.isFinite(rightTime)) return leftTime - rightTime;
  if (/^\d{4}[-/]\d{1,2}$/u.test(left) && /^\d{4}[-/]\d{1,2}$/u.test(right)) {
    return left.localeCompare(right, undefined, { numeric: true });
  }
  return undefined;
}
