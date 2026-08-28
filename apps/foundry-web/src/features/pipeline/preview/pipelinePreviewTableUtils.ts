import type { PipelinePreviewColumn } from "#shared/pipeline";

export type PreviewFilter = {
  columnKey: string;
  mode: "include" | "exclude";
  values: string[];
};

export type PreviewSort = {
  columnKey: string;
  direction: "asc" | "desc";
};

export type ValueFrequency = {
  value: string;
  count: number;
};

export function isBlankCell(value: string): boolean {
  return !value || value.toLowerCase() === "null";
}

export function previewColumnIndex(columns: PipelinePreviewColumn[], columnKey: string | null): number {
  if (!columnKey) return -1;
  return columns.findIndex((column) => column.key === columnKey);
}

export function profileRows(
  rows: string[][],
  filters: PreviewFilter[],
  columns: PipelinePreviewColumn[]
): string[][] {
  if (!filters.length) return rows;
  return rows.filter((row) => filters.every((filter) => {
    const columnIndex = previewColumnIndex(columns, filter.columnKey);
    if (columnIndex < 0) return true;
    const matches = filter.values.includes(row[columnIndex] ?? "");
    return filter.mode === "include" ? matches : !matches;
  }));
}

export function sortRows(
  rows: string[][],
  sort: PreviewSort | null,
  columns: PipelinePreviewColumn[]
): string[][] {
  if (!sort) return rows;
  const columnIndex = previewColumnIndex(columns, sort.columnKey);
  if (columnIndex < 0) return rows;
  return [...rows].sort((left, right) => {
    const leftValue = left[columnIndex] ?? "";
    const rightValue = right[columnIndex] ?? "";
    const comparison = leftValue.localeCompare(rightValue, undefined, { numeric: true, sensitivity: "base" });
    return sort.direction === "asc" ? comparison : -comparison;
  });
}

export function valueFrequencies(rows: string[][], columnIndex: number): ValueFrequency[] {
  if (columnIndex < 0) return [];
  const counts = new Map<string, number>();
  rows.forEach((row) => {
    const value = row[columnIndex] ?? "";
    if (isBlankCell(value)) return;
    counts.set(value, (counts.get(value) ?? 0) + 1);
  });
  return Array.from(counts.entries())
    .map(([value, count]) => ({ value, count }))
    .sort((left, right) => right.count - left.count || left.value.localeCompare(right.value))
    .slice(0, 50);
}

export function lengthBuckets(rows: string[][], columnIndex: number): ValueFrequency[] {
  if (columnIndex < 0) return [];
  const counts = new Map<string, number>();
  rows.forEach((row) => {
    const value = row[columnIndex] ?? "";
    if (isBlankCell(value)) return;
    const length = String(value.length);
    counts.set(length, (counts.get(length) ?? 0) + 1);
  });
  return Array.from(counts.entries())
    .map(([value, count]) => ({ value, count }))
    .sort((left, right) => Number(left.value) - Number(right.value));
}
