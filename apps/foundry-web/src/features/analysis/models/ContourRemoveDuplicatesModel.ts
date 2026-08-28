import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";

export type ContourRemoveDuplicatesState = {
  columnIds: string[];
  useAllColumns: boolean;
  saved: boolean;
};

export function contourDefaultRemoveDuplicatesState(table: DatasetPreviewTable): ContourRemoveDuplicatesState {
  return {
    columnIds: table.columns.map((column) => column.id),
    useAllColumns: true,
    saved: false
  };
}

export function contourRemoveDuplicatesTable(
  table: DatasetPreviewTable,
  state: ContourRemoveDuplicatesState
): DatasetPreviewTable {
  if (!state.saved) return table;
  const columns = contourRemoveDuplicatesColumns(table, state);
  if (!columns.length) return table;
  const seen = new Set<string>();
  const rows = table.rows.filter((row) => {
    const signature = JSON.stringify(columns.map((column) => row[column.id] ?? ""));
    if (seen.has(signature)) return false;
    seen.add(signature);
    return true;
  });
  return {
    ...table,
    rows,
    totalRows: rows.length
  };
}

export function contourRemoveDuplicatesColumns(
  table: DatasetPreviewTable,
  state: ContourRemoveDuplicatesState
) {
  if (state.useAllColumns) return table.columns;
  const columnIds = new Set(state.columnIds);
  return table.columns.filter((column) => columnIds.has(column.id));
}

export function contourRemoveDuplicatesRemovedCount(
  table: DatasetPreviewTable,
  state: ContourRemoveDuplicatesState
) {
  const deduped = contourRemoveDuplicatesTable(table, { ...state, saved: true });
  return Math.max(0, table.rows.length - deduped.rows.length);
}
