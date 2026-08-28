import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";

export type ContourReorderColumnsState = {
  columnOrder: string[];
  saved: boolean;
};

export function contourDefaultReorderColumnsState(table: DatasetPreviewTable): ContourReorderColumnsState {
  return {
    columnOrder: table.columns.map((column) => column.id),
    saved: false
  };
}

export function contourReorderColumnsTable(
  table: DatasetPreviewTable,
  state: ContourReorderColumnsState
): DatasetPreviewTable {
  if (!state.saved) return table;
  const columns = contourOrderedColumns(table, state.columnOrder);
  const rows = table.rows.map((row) => Object.fromEntries(
    columns.map((column) => [column.id, row[column.id] ?? ""])
  ));
  return {
    columns,
    rows,
    totalRows: table.totalRows
  };
}

export function contourOrderedColumns(table: DatasetPreviewTable, columnOrder: string[]) {
  const columnsById = new Map(table.columns.map((column) => [column.id, column]));
  const orderedColumnIds = columnOrder.filter((columnId, index, ids) =>
    ids.indexOf(columnId) === index && columnsById.has(columnId)
  );
  const missingColumnIds = table.columns
    .map((column) => column.id)
    .filter((columnId) => !orderedColumnIds.includes(columnId));
  return [...orderedColumnIds, ...missingColumnIds].map((columnId) => columnsById.get(columnId)!);
}

export function contourReorderChanged(table: DatasetPreviewTable, state: ContourReorderColumnsState) {
  const orderedColumns = contourOrderedColumns(table, state.columnOrder);
  return orderedColumns.some((column, index) => column.id !== table.columns[index]?.id);
}
