import { Writable } from "node:stream";
import { ParquetReader, ParquetSchema, ParquetWriter } from "@shanghaikid/parquetjs";
import type { PipelineDeploymentArtifact, PipelinePreviewColumn } from "#shared/pipeline";

type OutputFormatError = Error & { status?: number };

function formatError(message: string): OutputFormatError {
  const error = new Error(message) as OutputFormatError;
  error.status = 422;
  return error;
}

function csvCell(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replaceAll("\"", "\"\"")}"` : value;
}

function artifactCsv(artifact: PipelineDeploymentArtifact): Buffer {
  const header = artifact.columns.map((column) => csvCell(column.label || column.key)).join(",");
  const rows = artifact.rows.map((row) => row.map((value) => csvCell(value)).join(","));
  return Buffer.from(`${[header, ...rows].join("\n")}\n`, "utf8");
}

function parquetType(column: PipelinePreviewColumn) {
  const type = column.type.trim().toLowerCase();
  if (["string", "str", "text", "varchar"].includes(type)) return { type: "UTF8" as const, optional: true };
  if (["integer", "int", "long", "short", "byte"].includes(type)) return { type: "INT64" as const, optional: true };
  if (["double", "float", "decimal", "number"].includes(type)) return { type: "DOUBLE" as const, optional: true };
  if (["boolean", "bool"].includes(type)) return { type: "BOOLEAN" as const, optional: true };
  if (["timestamp", "datetime"].includes(type)) return { type: "TIMESTAMP_MILLIS" as const, optional: true };
  if (type === "date") return { type: "DATE" as const, optional: true };
  throw formatError(`pipeline output Parquet format does not support column ${column.key} type ${column.type}`);
}

function parquetValue(value: string, column: PipelinePreviewColumn): unknown {
  if (!value.trim()) return undefined;
  const type = column.type.trim().toLowerCase();
  if (["integer", "int", "long", "short", "byte"].includes(type)) {
    const parsed = Number(value);
    if (!Number.isSafeInteger(parsed)) throw formatError(`pipeline output Parquet column ${column.key} contains an invalid integer`);
    return parsed;
  }
  if (["double", "float", "decimal", "number"].includes(type)) {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) throw formatError(`pipeline output Parquet column ${column.key} contains an invalid number`);
    return parsed;
  }
  if (["boolean", "bool"].includes(type)) {
    const normalized = value.trim().toLowerCase();
    if (["true", "1"].includes(normalized)) return true;
    if (["false", "0"].includes(normalized)) return false;
    throw formatError(`pipeline output Parquet column ${column.key} contains an invalid boolean`);
  }
  if (["timestamp", "datetime", "date"].includes(type)) {
    const parsed = new Date(value);
    if (!Number.isFinite(parsed.getTime())) throw formatError(`pipeline output Parquet column ${column.key} contains an invalid date`);
    return parsed;
  }
  return value;
}

async function artifactParquet(artifact: PipelineDeploymentArtifact): Promise<Buffer> {
  const chunks: Buffer[] = [];
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      callback();
    }
  });
  const schema = new ParquetSchema(Object.fromEntries(artifact.columns.map((column) => [column.key, parquetType(column)])));
  const writer = await ParquetWriter.openStream(
    schema,
    stream as unknown as Parameters<typeof ParquetWriter.openStream>[1]
  );
  for (const row of artifact.rows) {
    await writer.appendRow(Object.fromEntries(artifact.columns.flatMap((column, index) => {
      const value = parquetValue(row[index] ?? "", column);
      return value === undefined ? [] : [[column.key, value]];
    })));
  }
  await writer.close();
  return Buffer.concat(chunks);
}

function safeDatasetName(datasetName: string, fallback: string): string {
  return datasetName.trim().replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-").replace(/\s+/g, " ").slice(0, 120) || fallback;
}

export function validatePipelineOutputArtifactFormat(
  artifact: PipelineDeploymentArtifact,
  formatOverride?: "csv" | "parquet"
): void {
  const format = formatOverride ?? artifact.outputContract?.writeFormat ?? "csv";
  if (format !== "parquet") return;
  for (const column of artifact.columns) parquetType(column);
  for (const row of artifact.rows) {
    artifact.columns.forEach((column, index) => {
      parquetValue(row[index] ?? "", column);
    });
  }
}

export async function pipelineOutputArtifactBuffer(
  artifact: PipelineDeploymentArtifact,
  formatOverride?: "csv" | "parquet"
): Promise<Buffer> {
  const format = formatOverride ?? artifact.outputContract?.writeFormat ?? "csv";
  return format === "parquet" ? artifactParquet(artifact) : artifactCsv(artifact);
}

export async function pipelineOutputArtifactFile(
  artifact: PipelineDeploymentArtifact,
  fallback: string,
  suffix = "",
  formatOverride?: "csv" | "parquet"
) {
  const { content, ...metadata } = await pipelineOutputArtifactBinaryFile(artifact, fallback, suffix, formatOverride);
  return { ...metadata, contentBase64: content.toString("base64") };
}

// Internal project-service calls preserve native bytes. Re-encoding these files
// as external JSON uploads both expands memory and incorrectly applies the 5 MB
// JSON-upload limit to governed Dataset outputs (binary limit remains bounded).
export async function pipelineOutputArtifactBinaryFile(
  artifact: PipelineDeploymentArtifact,
  fallback: string,
  suffix = "",
  formatOverride?: "csv" | "parquet"
) {
  const format = formatOverride ?? artifact.outputContract?.writeFormat ?? "csv";
  const content = await pipelineOutputArtifactBuffer(artifact, format);
  return {
    fileName: `${safeDatasetName(`${artifact.datasetName}${suffix}`, fallback)}.${format === "parquet" ? "parquet" : "csv"}`,
    mimeType: format === "parquet" ? "application/vnd.apache.parquet" : "text/csv",
    sizeBytes: content.byteLength,
    content
  };
}

function parseCsvRecords(text: string): string[][] {
  const records: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]!;
    const next = text[index + 1];
    if (quoted) {
      if (char === "\"" && next === "\"") { cell += "\""; index += 1; }
      else if (char === "\"") quoted = false;
      else cell += char;
    } else if (char === "\"") quoted = true;
    else if (char === ",") { row.push(cell); cell = ""; }
    else if (char === "\n" || char === "\r") {
      row.push(cell);
      if (row.some((value) => value.length)) records.push(row);
      row = [];
      cell = "";
      if (char === "\r" && next === "\n") index += 1;
    } else cell += char;
  }
  if (cell || row.length) {
    row.push(cell);
    if (row.some((value) => value.length)) records.push(row);
  }
  return records;
}

function parquetString(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString();
  if (Buffer.isBuffer(value)) return value.toString("base64");
  return String(value);
}

export async function pipelineOutputFileRows(
  content: Buffer,
  fileName: string,
  columns: PipelinePreviewColumn[]
): Promise<string[][]> {
  if (!fileName.toLowerCase().endsWith(".parquet")) {
    const records = parseCsvRecords(content.toString("utf8"));
    if (!records.length) return [];
    if (records[0]!.length !== columns.length) {
      throw formatError(`pipeline output previous CSV column count is incompatible`);
    }
    return records.slice(1).map((row) => columns.map((_, index) => row[index] ?? ""));
  }
  const reader = await ParquetReader.openBuffer(content);
  try {
    const cursor = reader.getCursor();
    const rows: string[][] = [];
    for (;;) {
      const value = await cursor.next() as Record<string, unknown> | null;
      if (!value) break;
      rows.push(columns.map((column) => parquetString(value[column.key])));
    }
    return rows;
  } finally {
    await reader.close();
  }
}
