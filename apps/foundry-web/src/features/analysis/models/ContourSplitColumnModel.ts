import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";

export type ContourSplitColumnState = {
  sourceColumnId: string;
  separator: string;
  outputColumnPrefix: string;
  outputColumnCount: number;
  saved: boolean;
};

export const DEFAULT_CONTOUR_SPLIT_SEPARATOR = " ";
export const DEFAULT_CONTOUR_SPLIT_OUTPUT_COUNT = 2;

export function contourDefaultSplitColumnState(table: DatasetPreviewTable): ContourSplitColumnState {
  const sourceColumnId = table.columns.find((column) => column.type === "string")?.id ?? table.columns[0]?.id ?? "";
  return {
    sourceColumnId,
    separator: DEFAULT_CONTOUR_SPLIT_SEPARATOR,
    outputColumnPrefix: sourceColumnId ? `${sourceColumnId}_part` : "split_part",
    outputColumnCount: DEFAULT_CONTOUR_SPLIT_OUTPUT_COUNT,
    saved: false
  };
}

export function contourSplitColumnTable(
  table: DatasetPreviewTable,
  state: ContourSplitColumnState
): DatasetPreviewTable {
  const sourceColumn = table.columns.find((column) => column.id === state.sourceColumnId);
  const outputColumnIds = contourSplitOutputColumnIds(state);
  if (!state.saved || !sourceColumn || !outputColumnIds.length) return table;
  const existingColumnIds = new Set(table.columns.map((column) => column.id));
  const columns = [
    ...table.columns,
    ...outputColumnIds
      .filter((columnId) => !existingColumnIds.has(columnId))
      .map((columnId) => ({
        id: columnId,
        label: columnId,
        type: "string" as const
      }))
  ];
  const rows = table.rows.map((row) => {
    const parts = contourSplitValue(row[sourceColumn.id], state.separator);
    return {
      ...row,
      ...Object.fromEntries(outputColumnIds.map((columnId, index) => [columnId, parts[index] ?? ""]))
    };
  });
  return {
    columns,
    rows,
    totalRows: table.totalRows
  };
}

export function contourSplitOutputColumnIds(state: ContourSplitColumnState): string[] {
  const prefix = state.outputColumnPrefix.trim() || "split_part";
  return Array.from({ length: contourSplitColumnCount(state.outputColumnCount) }, (_, index) => `${prefix}_${index + 1}`);
}

export function contourSplitColumnCount(value: number) {
  if (!Number.isFinite(value)) return DEFAULT_CONTOUR_SPLIT_OUTPUT_COUNT;
  return Math.max(1, Math.min(8, Math.round(value)));
}

export function contourSplitValue(value: unknown, separator: string): string[] {
  const text = String(value ?? "");
  if (!separator) return [text];
  return text.split(separator).map((part) => part.trim());
}
