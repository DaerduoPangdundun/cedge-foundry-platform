import {
  isPipelineJsonInputFile,
  parsePipelineDelimitedInput,
  parsePipelineJsonInput,
  pipelineJsonInputCell
} from "#shared/pipeline";
import type { PipelineLocalFilePreview } from "../core/pipelineTypes";

export { isPipelineJsonInputFile as isJsonPipelineUploadFile };

export function formatFileSize(value: number): string {
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

function datasetNameFromFileName(fileName: string): string {
  const name = fileName.replace(/\.[^/.]+$/, "");
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "uploaded_dataset";
}

export function isDelimitedPipelineUploadFile(fileName: string): boolean {
  const lowerName = fileName.toLowerCase();
  return lowerName.endsWith(".csv") || lowerName.endsWith(".tsv");
}

export function isImagePipelineUploadFile(fileName: string, mimeType?: string): boolean {
  const lowerName = fileName.toLowerCase();
  return Boolean(mimeType?.startsWith("image/"))
    || lowerName.endsWith(".png")
    || lowerName.endsWith(".jpg")
    || lowerName.endsWith(".jpeg")
    || lowerName.endsWith(".webp")
    || lowerName.endsWith(".tif")
    || lowerName.endsWith(".tiff");
}

function columnKey(label: string, index: number, seen: Set<string>): string {
  const base = label.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "") || `column_${index + 1}`;
  let key = base;
  let suffix = 2;
  while (seen.has(key)) {
    key = `${base}_${suffix}`;
    suffix += 1;
  }
  seen.add(key);
  return key;
}

function inferCsvColumnType(values: string[]): string {
  const present = values.map((value) => value.trim()).filter(Boolean);
  if (!present.length) return "string";
  if (present.every((value) => value === "true" || value === "false")) return "boolean";
  if (present.every((value) => Number.isFinite(Number(value)))) return "number";
  if (present.every((value) => /^\d{4}-\d{2}-\d{2}/.test(value) && !Number.isNaN(Date.parse(value)))) return "datetime";
  return "string";
}

function safeNumericText(value: string): boolean {
  return /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(value.trim());
}

function inferJsonColumnType(values: unknown[]): string {
  const present = values.filter((value) => value !== null && value !== undefined && value !== "");
  if (!present.length) return "string";
  if (present.every((value) => typeof value === "boolean" || value === "true" || value === "false")) return "boolean";
  if (present.every((value) =>
    (typeof value === "number" && Number.isFinite(value))
    || (typeof value === "string" && safeNumericText(value))
  )) return "number";
  if (present.every((value) =>
    typeof value === "string"
    && /^\d{4}-\d{2}-\d{2}/.test(value)
    && !Number.isNaN(Date.parse(value))
  )) return "datetime";
  return "string";
}

function jsonPreviewFromText(
  fileName: string,
  text: string,
  sizeBytes: number,
  mimeType?: string
): PipelineLocalFilePreview | null {
  const selected = parsePipelineJsonInput(text);
  if (!selected) return null;

  const labels = [...new Set(selected.records.flatMap((record) => Object.keys(record)))];
  const seen = new Set<string>();
  const columns = labels.map((label, index) => ({
    key: columnKey(label, index, seen),
    label,
    type: inferJsonColumnType(selected.records.map((record) => Object.hasOwn(record, label) ? record[label] : undefined)),
    origin: `${fileName}:${selected.path}`
  }));
  return {
    kind: "tabular",
    fileName,
    ...(mimeType ? { mimeType } : {}),
    sizeBytes,
    columns,
    rows: selected.records.slice(0, 50).map((record) => labels.map((label) =>
      pipelineJsonInputCell(Object.hasOwn(record, label) ? record[label] : undefined)
    )),
    rowCount: selected.records.length,
    datasetName: datasetNameFromFileName(fileName),
    recordPath: selected.path
  };
}

function csvPreviewFromText(fileName: string, text: string, sizeBytes: number, mimeType?: string): PipelineLocalFilePreview {
  const { header: headers, rows: dataRows } = parsePipelineDelimitedInput(fileName, text);
  const previewRows = dataRows.slice(0, 50);
  const seen = new Set<string>();
  const columns = headers.map((label, index) => ({
    key: columnKey(label, index, seen),
    label,
    type: inferCsvColumnType(dataRows.map((row) => row[index] ?? "")),
    origin: fileName
  }));
  return {
    kind: "tabular",
    fileName,
    ...(mimeType ? { mimeType } : {}),
    sizeBytes,
    columns,
    rows: previewRows,
    rowCount: dataRows.length,
    datasetName: datasetNameFromFileName(fileName)
  };
}

function unstructuredPreviewFromFile(fileName: string, sizeBytes: number, mimeType?: string, contentText?: string): PipelineLocalFilePreview {
  const imageUpload = isImagePipelineUploadFile(fileName, mimeType);
  return {
    kind: "unstructured",
    fileName,
    ...(mimeType ? { mimeType } : {}),
    sizeBytes,
    columns: [],
    rows: [],
    rowCount: 1,
    datasetName: imageUpload ? datasetNameFromFileName(fileName) : `dataset-${new Date().toISOString()}`,
    ...(contentText && !imageUpload ? { contentText } : {})
  };
}

export function pipelineLocalUploadPreviewFromText(
  fileName: string,
  text: string,
  sizeBytes: number,
  mimeType?: string
): PipelineLocalFilePreview {
  if (isDelimitedPipelineUploadFile(fileName)) {
    return csvPreviewFromText(fileName, text, sizeBytes, mimeType);
  }
  if (isPipelineJsonInputFile(fileName, mimeType)) {
    return jsonPreviewFromText(fileName, text, sizeBytes, mimeType)
      ?? unstructuredPreviewFromFile(fileName, sizeBytes, mimeType, text);
  }
  return unstructuredPreviewFromFile(fileName, sizeBytes, mimeType, text);
}
