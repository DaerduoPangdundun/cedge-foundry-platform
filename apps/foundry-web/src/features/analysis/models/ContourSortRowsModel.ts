import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";

export type ContourSortDirection = "ascending" | "descending";

export type ContourSortRowsState = {
  columnId: string;
  direction: ContourSortDirection;
  saved: boolean;
};

export function contourDefaultSortRowsState(table: DatasetPreviewTable): ContourSortRowsState {
  return {
    columnId: table.columns[0]?.id ?? "",
    direction: "ascending",
    saved: false
  };
}

export function contourSortRowsTable(
  table: DatasetPreviewTable,
  state: ContourSortRowsState
): DatasetPreviewTable {
  if (!state.saved || !state.columnId || !table.columns.some((column) => column.id === state.columnId)) return table;
  const indexedRows = table.rows.map((row, index) => ({ row, index }));
  indexedRows.sort((left, right) => {
    const compared = compareContourSortValues(left.row[state.columnId], right.row[state.columnId], state.direction);
    return compared || left.index - right.index;
  });
  return {
    ...table,
    rows: indexedRows.map((entry) => entry.row)
  };
}

export function compareContourSortValues(
  left: unknown,
  right: unknown,
  direction: ContourSortDirection
) {
  const leftEmpty = left === null || left === undefined || String(left).trim() === "";
  const rightEmpty = right === null || right === undefined || String(right).trim() === "";
  if (leftEmpty || rightEmpty) {
    if (leftEmpty && rightEmpty) return 0;
    return leftEmpty ? 1 : -1;
  }
  const leftNumber = Number(left);
  const rightNumber = Number(right);
  const compared = Number.isFinite(leftNumber) && Number.isFinite(rightNumber)
    ? leftNumber - rightNumber
    : String(left).localeCompare(String(right), undefined, { numeric: true, sensitivity: "base" });
  return direction === "ascending" ? compared : -compared;
}

export function contourSortRowsChanged(table: DatasetPreviewTable, state: ContourSortRowsState) {
  return Boolean(state.columnId && table.columns.some((column) => column.id === state.columnId));
}
