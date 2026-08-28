import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";

export type ContourCombineColumnsState = {
  leftColumnId: string;
  rightColumnId: string;
  separator: string;
  outputColumnId: string;
  saved: boolean;
};

export const DEFAULT_CONTOUR_COMBINE_SEPARATOR = " ";

export function contourDefaultCombineColumnsState(table: DatasetPreviewTable): ContourCombineColumnsState {
  const columns = contourCombineColumnOptions(table);
  const leftColumnId = columns[0]?.id ?? table.columns[0]?.id ?? "";
  const rightColumnId = columns.find((column) => column.id !== leftColumnId)?.id ?? table.columns.find((column) => column.id !== leftColumnId)?.id ?? leftColumnId;
  return {
    leftColumnId,
    rightColumnId,
    separator: DEFAULT_CONTOUR_COMBINE_SEPARATOR,
    outputColumnId: contourCombinedColumnName(leftColumnId, rightColumnId),
    saved: false
  };
}

export function contourCombineColumnsTable(
  table: DatasetPreviewTable,
  state: ContourCombineColumnsState
): DatasetPreviewTable {
  const outputColumnId = state.outputColumnId.trim() || contourCombinedColumnName(state.leftColumnId, state.rightColumnId);
  if (!state.saved || !state.leftColumnId || !state.rightColumnId || !outputColumnId) return table;
  const outputExists = table.columns.some((column) => column.id === outputColumnId);
  const columns = outputExists
    ? table.columns
    : [
      ...table.columns,
      {
        id: outputColumnId,
        label: outputColumnId,
        type: "string" as const
      }
    ];
  const rows = table.rows.map((row) => ({
    ...row,
    [outputColumnId]: [row[state.leftColumnId], row[state.rightColumnId]]
      .map((value) => String(value ?? "").trim())
      .filter(Boolean)
      .join(state.separator)
  }));
  return {
    columns,
    rows,
    totalRows: table.totalRows
  };
}

export function contourCombineColumnOptions(table: DatasetPreviewTable) {
  const stringColumns = table.columns.filter((column) => column.type === "string");
  return stringColumns.length >= 2 ? stringColumns : table.columns;
}

export function contourCombinedColumnName(leftColumnId: string, rightColumnId: string) {
  return [leftColumnId, rightColumnId].filter(Boolean).join("_");
}

export function contourCombinePreviewRows(table: DatasetPreviewTable, state: ContourCombineColumnsState) {
  return table.rows.map((row) => {
    const left = String(row[state.leftColumnId] ?? "").trim();
    const right = String(row[state.rightColumnId] ?? "").trim();
    return {
      left,
      right,
      combined: [left, right].filter(Boolean).join(state.separator)
    };
  });
}
