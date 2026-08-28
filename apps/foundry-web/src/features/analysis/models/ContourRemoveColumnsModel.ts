import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";

export type ContourRemoveColumnsState = {
  removedColumnIds: string[];
  saved: boolean;
};

export function contourDefaultRemoveColumnsState(table: DatasetPreviewTable): ContourRemoveColumnsState {
  return {
    removedColumnIds: table.columns[0]?.id ? [table.columns[0].id] : [],
    saved: false
  };
}

export function contourRemoveColumnsTable(
  table: DatasetPreviewTable,
  state: ContourRemoveColumnsState
): DatasetPreviewTable {
  const removedColumnIds = new Set(state.removedColumnIds);
  if (!state.saved || removedColumnIds.size === 0) return table;
  const columns = table.columns.filter((column) => !removedColumnIds.has(column.id));
  const rows = table.rows.map((row) => Object.fromEntries(
    columns.map((column) => [column.id, row[column.id] ?? ""])
  ));
  return {
    columns,
    rows,
    totalRows: table.totalRows
  };
}
