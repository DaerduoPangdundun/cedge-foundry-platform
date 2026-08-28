import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";

export type ContourUngroupRowsState = {
  sourceColumnId: string;
  separator: string;
  keepEmptyValues: boolean;
  saved: boolean;
};

export const DEFAULT_CONTOUR_UNGROUP_SEPARATOR = ",";

export function contourDefaultUngroupRowsState(table: DatasetPreviewTable): ContourUngroupRowsState {
  const sourceColumnId = table.columns.find((column) => column.type === "string")?.id ?? table.columns[0]?.id ?? "";
  return {
    sourceColumnId,
    separator: DEFAULT_CONTOUR_UNGROUP_SEPARATOR,
    keepEmptyValues: false,
    saved: false
  };
}

export function contourUngroupRowsTable(
  table: DatasetPreviewTable,
  state: ContourUngroupRowsState
): DatasetPreviewTable {
  const sourceColumn = table.columns.find((column) => column.id === state.sourceColumnId);
  if (!state.saved || !sourceColumn) return table;
  const rows = table.rows.flatMap((row) => {
    const values = contourUngroupValues(row[sourceColumn.id], state.separator, state.keepEmptyValues);
    if (!values.length) return [{ ...row, [sourceColumn.id]: "" }];
    return values.map((value) => ({ ...row, [sourceColumn.id]: value }));
  });
  return {
    columns: table.columns,
    rows,
    totalRows: rows.length
  };
}

export function contourUngroupValues(value: unknown, separator: string, keepEmptyValues: boolean): string[] {
  const text = String(value ?? "");
  const parts = separator ? text.split(separator) : [text];
  return parts
    .map((part) => part.trim())
    .filter((part) => keepEmptyValues || part.length > 0);
}
