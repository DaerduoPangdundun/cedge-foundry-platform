import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";

export type ContourUnionRowsMode = "appendRows" | "intersectRows" | "removeRows";
export type ContourUnionRowsFamily = "union" | "setMath";

export type ContourUnionRowsState = {
  selectedDatasetName: string | null;
  mode: ContourUnionRowsMode;
  operationFamily: ContourUnionRowsFamily;
  saved: boolean;
  resultName: string | null;
};

export const DEFAULT_CONTOUR_UNION_ROWS_STATE: ContourUnionRowsState = {
  selectedDatasetName: null,
  mode: "appendRows",
  operationFamily: "union",
  saved: false,
  resultName: null
};

export function contourDefaultUnionRowsState(operationFamily: ContourUnionRowsFamily = "union"): ContourUnionRowsState {
  return {
    ...DEFAULT_CONTOUR_UNION_ROWS_STATE,
    mode: operationFamily === "setMath" ? "intersectRows" : "appendRows",
    operationFamily
  };
}

export function contourUnionRowsTable(
  table: DatasetPreviewTable,
  state: ContourUnionRowsState
): DatasetPreviewTable {
  if (!state.saved || !state.selectedDatasetName) return table;
  const incomingRows = table.rows.map((row) => ({ ...row }));
  if (state.mode === "intersectRows") {
    const incomingKeys = new Set(incomingRows.map((row) => contourUnionRowKey(table, row)));
    const rows = table.rows.filter((row) => incomingKeys.has(contourUnionRowKey(table, row)));
    return {
      columns: table.columns,
      rows,
      totalRows: rows.length
    };
  }
  if (state.mode === "removeRows") {
    const incomingKeys = new Set(incomingRows.map((row) => contourUnionRowKey(table, row)));
    const rows = table.rows.filter((row) => !incomingKeys.has(contourUnionRowKey(table, row)));
    return {
      columns: table.columns,
      rows,
      totalRows: rows.length
    };
  }
  return {
    columns: table.columns,
    rows: [...table.rows, ...incomingRows],
    totalRows: (table.totalRows || table.rows.length) + incomingRows.length
  };
}

function contourUnionRowKey(table: DatasetPreviewTable, row: DatasetPreviewTable["rows"][number]): string {
  return table.columns.map((column) => String(row[column.id] ?? "")).join("\u001f");
}
