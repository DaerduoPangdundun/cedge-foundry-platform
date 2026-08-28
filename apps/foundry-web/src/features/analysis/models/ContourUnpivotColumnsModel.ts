import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";

export type ContourUnpivotColumnsState = {
  valueColumnIds: string[];
  nameColumnId: string;
  valueColumnId: string;
  saved: boolean;
};

export function contourDefaultUnpivotColumnsState(table: DatasetPreviewTable): ContourUnpivotColumnsState {
  const valueColumnIds = defaultUnpivotValueColumns(table).map((column) => column.id);
  return {
    valueColumnIds,
    nameColumnId: "column_name",
    valueColumnId: "column_value",
    saved: false
  };
}

export function contourUnpivotColumnsTable(
  table: DatasetPreviewTable,
  state: ContourUnpivotColumnsState
): DatasetPreviewTable {
  if (!state.saved || !state.valueColumnIds.length) return table;
  const valueColumns = contourUnpivotValueColumns(table, state);
  if (!valueColumns.length) return table;
  const valueColumnIds = new Set(valueColumns.map((column) => column.id));
  const retainedColumns = table.columns.filter((column) => !valueColumnIds.has(column.id));
  const nameColumnId = uniqueColumnId(table, state.nameColumnId || "column_name");
  const valueColumnId = uniqueColumnId({ ...table, columns: [...table.columns, { id: nameColumnId, label: nameColumnId, type: "string" }] }, state.valueColumnId || "column_value");
  const rows = table.rows.flatMap((row) => valueColumns.map((column) => {
    const nextRow: Record<string, string> = {};
    retainedColumns.forEach((retainedColumn) => {
      nextRow[retainedColumn.id] = String(row[retainedColumn.id] ?? "");
    });
    nextRow[nameColumnId] = column.label || column.id;
    nextRow[valueColumnId] = String(row[column.id] ?? "");
    return nextRow;
  }));
  return {
    columns: [
      ...retainedColumns,
      { id: nameColumnId, label: state.nameColumnId || "column_name", type: "string" },
      { id: valueColumnId, label: state.valueColumnId || "column_value", type: "string" }
    ],
    rows,
    totalRows: rows.length
  };
}

export function contourUnpivotValueColumns(
  table: DatasetPreviewTable,
  state: Pick<ContourUnpivotColumnsState, "valueColumnIds">
) {
  const valueColumnIds = new Set(state.valueColumnIds);
  const matchingColumns = table.columns.filter((column) => valueColumnIds.has(column.id));
  return matchingColumns.length || !state.valueColumnIds.length ? matchingColumns : defaultUnpivotValueColumns(table);
}

function defaultUnpivotValueColumns(table: DatasetPreviewTable) {
  const measureColumns = table.columns.filter((column) => column.type === "integer" || column.type === "double");
  return measureColumns.length >= 2 ? measureColumns : table.columns.slice(-Math.min(2, table.columns.length));
}

function uniqueColumnId(table: DatasetPreviewTable, requestedId: string): string {
  const normalized = requestedId.trim().replace(/\s+/g, "_") || "column";
  const existing = new Set(table.columns.map((column) => column.id));
  if (!existing.has(normalized)) return normalized;
  let suffix = 2;
  while (existing.has(`${normalized}_${suffix}`)) suffix += 1;
  return `${normalized}_${suffix}`;
}
