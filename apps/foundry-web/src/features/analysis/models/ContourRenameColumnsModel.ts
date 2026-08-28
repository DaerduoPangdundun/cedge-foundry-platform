import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";

export type ContourRenameColumnsState = {
  renames: Record<string, string>;
  saved: boolean;
};

export function contourDefaultRenameColumnsState(table: DatasetPreviewTable): ContourRenameColumnsState {
  const columnId = table.columns[0]?.id ?? "";
  return {
    renames: columnId ? { [columnId]: `${columnId}_renamed` } : {},
    saved: false
  };
}

export function contourRenameColumnsTable(
  table: DatasetPreviewTable,
  state: ContourRenameColumnsState
): DatasetPreviewTable {
  const effectiveRenames = contourEffectiveRenames(table, state);
  if (!state.saved || Object.keys(effectiveRenames).length === 0) return table;
  const columns = table.columns.map((column) => {
    const nextId = effectiveRenames[column.id] ?? column.id;
    return {
      ...column,
      id: nextId,
      label: nextId
    };
  });
  const rows = table.rows.map((row) => Object.fromEntries(
    table.columns.map((column) => {
      const nextId = effectiveRenames[column.id] ?? column.id;
      return [nextId, row[column.id] ?? ""];
    })
  ));
  return {
    columns,
    rows,
    totalRows: table.totalRows
  };
}

export function contourEffectiveRenames(
  table: DatasetPreviewTable,
  state: ContourRenameColumnsState
): Record<string, string> {
  const existingColumnIds = new Set(table.columns.map((column) => column.id));
  return Object.fromEntries(
    Object.entries(state.renames).flatMap(([columnId, nextId]) => {
      const trimmed = nextId.trim();
      if (!existingColumnIds.has(columnId) || !trimmed || trimmed === columnId) return [];
      return [[columnId, trimmed]];
    })
  );
}
