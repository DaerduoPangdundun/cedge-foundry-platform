import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";

export type ContourObfuscateMode = "hash" | "mask";

export type ContourObfuscateState = {
  columnId: string;
  mode: ContourObfuscateMode;
  saved: boolean;
};

export function contourDefaultObfuscateState(table: DatasetPreviewTable): ContourObfuscateState {
  return {
    columnId: table.columns.find((column) => column.type === "string")?.id ?? table.columns[0]?.id ?? "",
    mode: "hash",
    saved: false
  };
}

export function contourObfuscateTable(
  table: DatasetPreviewTable,
  state: ContourObfuscateState
): DatasetPreviewTable {
  const column = table.columns.find((candidate) => candidate.id === state.columnId);
  if (!state.saved || !column) return table;
  return {
    columns: table.columns,
    rows: table.rows.map((row) => ({
      ...row,
      [column.id]: contourObfuscateValue(row[column.id], state.mode)
    })),
    totalRows: table.totalRows
  };
}

export function contourObfuscateValue(value: unknown, mode: ContourObfuscateMode): string {
  const text = String(value ?? "");
  if (!text) return "";
  if (mode === "mask") return maskContourValue(text);
  return `sha256:${stableHash(text)}`;
}

function maskContourValue(text: string): string {
  if (text.length <= 2) return "*".repeat(text.length);
  const visiblePrefix = text.slice(0, 1);
  const visibleSuffix = text.slice(-1);
  return `${visiblePrefix}${"*".repeat(Math.min(Math.max(text.length - 2, 3), 12))}${visibleSuffix}`;
}

function stableHash(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}
