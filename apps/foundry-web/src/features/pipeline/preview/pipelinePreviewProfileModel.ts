import type { PipelinePreviewColumn } from "#shared/pipeline";
import {
  isBlankCell,
  lengthBuckets,
  previewColumnIndex,
  valueFrequencies,
  type ValueFrequency
} from "./pipelinePreviewTableUtils";

export type PipelinePreviewProfileQuality = {
  nonBlankCount: number;
  blankCount: number;
  emptyCount: number;
  whitespaceCount: number;
  needsTrimCount: number;
  numericCount: number;
  nonAlphaCount: number;
  uppercaseCount: number;
  lowercaseCount: number;
  mixedCaseCount: number;
};

export type PipelinePreviewProfileModel = {
  column: PipelinePreviewColumn | null;
  columnIndex: number;
  lengths: ValueFrequency[];
  maxCount: number;
  numeric: {
    count: number;
    distinctCount: number;
    maximum: number;
    mean: number;
    minimum: number;
    standardDeviation: number;
  } | null;
  quality: PipelinePreviewProfileQuality;
  rowCount: number;
  values: ValueFrequency[];
};

export function buildPipelinePreviewProfileModel({
  columns,
  rows,
  columnKey
}: {
  columns: PipelinePreviewColumn[];
  rows: string[][];
  columnKey: string | null;
}): PipelinePreviewProfileModel {
  const column = columnKey ? columns.find((item) => item.key === columnKey) ?? null : null;
  const columnIndex = previewColumnIndex(columns, columnKey);
  const values = valueFrequencies(rows, columnIndex);
  const lengths = lengthBuckets(rows, columnIndex);
  const nonBlankCount = columnIndex >= 0
    ? rows.filter((row) => !isBlankCell(row[columnIndex] ?? "")).length
    : 0;
  const blankCount = Math.max(0, rows.length - nonBlankCount);
  const emptyCount = columnIndex >= 0
    ? rows.filter((row) => (row[columnIndex] ?? "") === "").length
    : 0;
  const whitespaceCount = columnIndex >= 0
    ? rows.filter((row) => {
        const value = row[columnIndex] ?? "";
        return Boolean(value) && value.trim() === "";
      }).length
    : 0;
  const needsTrimCount = columnIndex >= 0
    ? rows.filter((row) => {
        const value = row[columnIndex] ?? "";
        return Boolean(value) && value.trim() !== value;
      }).length
    : 0;
  const numericCount = columnIndex >= 0
    ? rows.filter((row) => {
        const value = row[columnIndex] ?? "";
        return !isBlankCell(value) && Number.isFinite(Number(value.trim()));
      }).length
    : 0;
  const nonAlphaCount = columnIndex >= 0
    ? rows.filter((row) => {
        const value = row[columnIndex] ?? "";
        return !isBlankCell(value) && !/[A-Za-z]/.test(value);
      }).length
    : 0;
  const lowercaseCount = columnIndex >= 0
    ? rows.filter((row) => {
        const value = row[columnIndex] ?? "";
        return !isBlankCell(value) && /[a-z]/.test(value) && value === value.toLowerCase();
      }).length
    : 0;
  const uppercaseCount = columnIndex >= 0
    ? rows.filter((row) => {
        const value = row[columnIndex] ?? "";
        return !isBlankCell(value) && /[A-Z]/.test(value) && value === value.toUpperCase();
      }).length
    : 0;
  const mixedCaseCount = columnIndex >= 0
    ? rows.filter((row) => {
        const value = row[columnIndex] ?? "";
        return !isBlankCell(value) && /[a-z]/.test(value) && /[A-Z]/.test(value);
      }).length
    : 0;
  const numericValues = isNumericColumnType(column?.type)
    ? rows.flatMap((row) => {
        const cell = row[columnIndex] ?? "";
        if (isBlankCell(cell)) return [];
        const value = Number(cell.trim());
        return Number.isFinite(value) ? [value] : [];
      })
    : [];
  const numericMean = numericValues.length
    ? numericValues.reduce((sum, value) => sum + value, 0) / numericValues.length
    : 0;
  const numeric = numericValues.length ? {
    count: numericValues.length,
    distinctCount: new Set(numericValues).size,
    maximum: Math.max(...numericValues),
    mean: numericMean,
    minimum: Math.min(...numericValues),
    standardDeviation: Math.sqrt(
      numericValues.reduce((sum, value) => sum + ((value - numericMean) ** 2), 0)
      / numericValues.length
    )
  } : null;

  return {
    column,
    columnIndex,
    lengths,
    maxCount: Math.max(1, ...values.map((item) => item.count), ...lengths.map((item) => item.count)),
    numeric,
    quality: {
      nonBlankCount,
      blankCount,
      emptyCount,
      whitespaceCount,
      needsTrimCount,
      numericCount,
      nonAlphaCount,
      uppercaseCount,
      lowercaseCount,
      mixedCaseCount
    },
    rowCount: rows.length,
    values
  };
}

function isNumericColumnType(type: string | undefined): boolean {
  return ["byte", "short", "integer", "int", "long", "float", "double", "decimal", "number"]
    .includes(type?.trim().toLowerCase() ?? "");
}
