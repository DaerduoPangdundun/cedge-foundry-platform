import type { PipelineLocalFilePreview } from "../core/pipelineTypes";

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

export function isJsonPipelineUploadFile(fileName: string, mimeType?: string): boolean {
  const normalizedMimeType = mimeType?.split(";", 1)[0]?.trim().toLowerCase();
  return fileName.toLowerCase().endsWith(".json")
    || normalizedMimeType === "application/json"
    || normalizedMimeType === "text/json";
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

function isJsonRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

interface JsonRecordCandidate {
  path: string;
  records: Record<string, unknown>[];
}

const preferredJsonRecordPathSegments = new Set(["records", "items", "results", "data", "features"]);

function jsonRecordCandidates(value: unknown, path = "$", depth = 0): JsonRecordCandidate[] {
  if (depth > 6) return [];
  if (Array.isArray(value)) {
    const records = value.filter(isJsonRecord);
    return records.length === value.length && records.length ? [{ path, records }] : [];
  }
  if (!isJsonRecord(value)) return [];
  return Object.entries(value).flatMap(([key, child]) =>
    jsonRecordCandidates(child, path === "$" ? key : `${path}.${key}`, depth + 1)
  );
}

function jsonRecordCandidateScore(candidate: JsonRecordCandidate): number {
  const segments = candidate.path.split(".");
  const terminal = segments.at(-1)?.toLowerCase() ?? "";
  const preferredPathBonus = preferredJsonRecordPathSegments.has(terminal) ? 1_000_000 : 0;
  const dataGovSgBonus = candidate.path.toLowerCase() === "result.records" ? 2_000_000 : 0;
  return dataGovSgBonus + preferredPathBonus + candidate.records.length * 100 - segments.length;
}

function jsonCellValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

function jsonPreviewFromText(
  fileName: string,
  text: string,
  sizeBytes: number,
  mimeType?: string
): PipelineLocalFilePreview | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    return null;
  }
  const candidates = jsonRecordCandidates(parsed)
    .sort((left, right) => jsonRecordCandidateScore(right) - jsonRecordCandidateScore(left));
  const selected = candidates[0]
    ?? (isJsonRecord(parsed) ? { path: "$", records: [parsed] } : null);
  if (!selected) return null;

  const labels = [...new Set(selected.records.flatMap((record) => Object.keys(record)))];
  const seen = new Set<string>();
  const columns = labels.map((label, index) => ({
    key: columnKey(label, index, seen),
    label,
    type: inferJsonColumnType(selected.records.map((record) => record[label])),
    origin: `${fileName}:${selected.path}`
  }));
  return {
    kind: "tabular",
    fileName,
    ...(mimeType ? { mimeType } : {}),
    sizeBytes,
    columns,
    rows: selected.records.slice(0, 50).map((record) => labels.map((label) => jsonCellValue(record[label]))),
    rowCount: selected.records.length,
    datasetName: datasetNameFromFileName(fileName),
    recordPath: selected.path
  };
}

function parseDelimitedText(text: string, delimiter: "," | "\t"): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    const next = text[index + 1];
    if (inQuotes) {
      if (char === "\"" && next === "\"") {
        cell += "\"";
        index += 1;
      } else if (char === "\"") {
        inQuotes = false;
      } else {
        cell += char;
      }
      continue;
    }
    if (char === "\"") {
      inQuotes = true;
    } else if (char === delimiter) {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      row.push(cell);
      if (row.some((value) => value.trim())) rows.push(row);
      row = [];
      cell = "";
      if (char === "\r" && next === "\n") index += 1;
    } else {
      cell += char;
    }
  }

  if (cell || row.length) {
    row.push(cell);
    if (row.some((value) => value.trim())) rows.push(row);
  }
  if (rows[0]?.[0]) rows[0][0] = rows[0][0].replace(/^\uFEFF/, "");
  return rows;
}

function csvPreviewFromText(fileName: string, text: string, sizeBytes: number, mimeType?: string): PipelineLocalFilePreview {
  const delimiter = fileName.toLowerCase().endsWith(".tsv") ? "\t" : ",";
  const rows = parseDelimitedText(text, delimiter);
  const headerRow = rows[0] ?? ["value"];
  const headers = headerRow.length ? headerRow.map((header, index) => header.trim() || `Column ${index + 1}`) : ["value"];
  const rawDataRows = rows.slice(1);
  const dataRows = rawDataRows.map((row) => headers.map((_, index) => row[index] ?? ""));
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
  if (isJsonPipelineUploadFile(fileName, mimeType)) {
    return jsonPreviewFromText(fileName, text, sizeBytes, mimeType)
      ?? unstructuredPreviewFromFile(fileName, sizeBytes, mimeType, text);
  }
  return unstructuredPreviewFromFile(fileName, sizeBytes, mimeType, text);
}
