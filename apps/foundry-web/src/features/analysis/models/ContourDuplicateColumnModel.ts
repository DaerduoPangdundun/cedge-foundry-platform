import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";

export type ContourDuplicateColumnState = {
  sourceColumnId: string;
  outputColumnId: string;
  saved: boolean;
};

export function contourDefaultDuplicateColumnState(table: DatasetPreviewTable): ContourDuplicateColumnState {
  const sourceColumnId = table.columns[0]?.id ?? "";
  return {
    sourceColumnId,
    outputColumnId: sourceColumnId ? `${sourceColumnId}_copy` : "column_copy",
    saved: false
  };
}

export function contourDuplicateColumnTable(
  table: DatasetPreviewTable,
  state: ContourDuplicateColumnState
): DatasetPreviewTable {
  const sourceColumn = table.columns.find((column) => column.id === state.sourceColumnId);
  const outputColumnId = state.outputColumnId.trim() || (state.sourceColumnId ? `${state.sourceColumnId}_copy` : "column_copy");
  if (!state.saved || !sourceColumn || !outputColumnId) return table;
  const outputExists = table.columns.some((column) => column.id === outputColumnId);
  const columns = outputExists
    ? table.columns
    : [
      ...table.columns,
      {
        id: outputColumnId,
        label: outputColumnId,
        type: sourceColumn.type
      }
    ];
  const rows = table.rows.map((row) => ({
    ...row,
    [outputColumnId]: row[sourceColumn.id] ?? ""
  }));
  return {
    columns,
    rows,
    totalRows: table.totalRows
  };
}
