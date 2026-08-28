import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";

export type ContourExportFormat = "csv" | "xls";

export type ContourExportState = {
  format: ContourExportFormat;
  fileName: string;
  includeHeaders: boolean;
  exported: boolean;
};

export type ContourExportPayload = {
  content: string;
  fileName: string;
  mimeType: string;
};

export const DEFAULT_CONTOUR_EXPORT_STATE: ContourExportState = {
  format: "csv",
  fileName: "contour-export",
  includeHeaders: true,
  exported: false
};

export function contourDefaultExportState(sourceTitle?: string | null): ContourExportState {
  return {
    ...DEFAULT_CONTOUR_EXPORT_STATE,
    fileName: contourExportFileName(sourceTitle || DEFAULT_CONTOUR_EXPORT_STATE.fileName, "csv")
  };
}

export function contourExportPayload(
  table: DatasetPreviewTable,
  state: ContourExportState
): ContourExportPayload {
  const fileName = contourExportFileName(state.fileName, state.format);
  if (state.format === "xls") {
    return {
      fileName,
      mimeType: "application/vnd.ms-excel;charset=utf-8",
      content: contourExportHtmlTable(table, state.includeHeaders)
    };
  }
  return {
    fileName,
    mimeType: "text/csv;charset=utf-8",
    content: contourExportCsv(table, state.includeHeaders)
  };
}

export function contourExportFileName(value: string, format: ContourExportFormat) {
  const baseName = value
    .trim()
    .replace(/\.[a-z0-9]+$/i, "")
    .replace(/[^a-z0-9._-]+/gi, "-")
    .replace(/^-+|-+$/g, "")
    || "contour-export";
  return `${baseName}.${format}`;
}

export function contourExportCsv(table: DatasetPreviewTable, includeHeaders: boolean) {
  const rows = [
    ...(includeHeaders ? [table.columns.map((column) => column.label || column.id)] : []),
    ...table.rows.map((row) => table.columns.map((column) => row[column.id] ?? ""))
  ];
  return rows.map((row) => row.map(contourCsvCell).join(",")).join("\r\n");
}

function contourCsvCell(value: unknown) {
  const text = String(value ?? "");
  if (!/[",\r\n]/.test(text)) return text;
  return `"${text.replace(/"/g, "\"\"")}"`;
}

function contourExportHtmlTable(table: DatasetPreviewTable, includeHeaders: boolean) {
  const header = includeHeaders
    ? `<thead><tr>${table.columns.map((column) => `<th>${contourHtmlEscape(column.label || column.id)}</th>`).join("")}</tr></thead>`
    : "";
  const bodyRows = table.rows.map((row) =>
    `<tr>${table.columns.map((column) => `<td>${contourHtmlEscape(row[column.id] ?? "")}</td>`).join("")}</tr>`
  ).join("");
  return `<!doctype html><html><head><meta charset="utf-8" /></head><body><table>${header}<tbody>${bodyRows}</tbody></table></body></html>`;
}

function contourHtmlEscape(value: unknown) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
