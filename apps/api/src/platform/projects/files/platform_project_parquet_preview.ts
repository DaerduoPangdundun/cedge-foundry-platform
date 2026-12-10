import { ParquetReader } from "@shanghaikid/parquetjs";
import type { PlatformProjectAccessOptions, PlatformProjectService } from "../platform_project_contract.js";

function previewValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString();
  if (Buffer.isBuffer(value)) return value.toString("base64");
  return String(value);
}

function previewType(field: { originalType?: string; primitiveType?: string }): string {
  const type = field.originalType ?? field.primitiveType ?? "UTF8";
  if (["INT32", "INT64", "INT_8", "INT_16", "INT_32", "INT_64"].includes(type)) return "integer";
  if (["FLOAT", "DOUBLE", "DECIMAL"].includes(type)) return "number";
  if (type === "BOOLEAN") return "boolean";
  if (["DATE", "TIMESTAMP_MILLIS", "TIMESTAMP_MICROS"].includes(type)) return "timestamp";
  return "string";
}

export async function readPlatformProjectParquetPreview(input: {
  projects: PlatformProjectService;
  projectId: string;
  resourceId: string;
  fileId: string;
  access: PlatformProjectAccessOptions;
  limit: number;
}) {
  const result = await input.projects.readResourceFile(
    input.projectId,
    input.resourceId,
    input.fileId,
    input.access
  );
  if (!result.file.fileName.toLowerCase().endsWith(".parquet")
    && result.file.mimeType !== "application/vnd.apache.parquet") {
    const error = new Error("tabular Parquet preview requires a Parquet file") as Error & { status?: number };
    error.status = 422;
    throw error;
  }
  const reader = await ParquetReader.openBuffer(result.content);
  try {
    const fields = reader.getSchema().fieldList.filter((field) => field.path.length === 1);
    const columns = fields.map((field) => ({ id: field.name, label: field.name, type: previewType(field) }));
    const cursor = reader.getCursor();
    const rows: Array<Record<string, string>> = [];
    while (rows.length < input.limit) {
      const value = await cursor.next() as Record<string, unknown> | null;
      if (!value) break;
      rows.push(Object.fromEntries(columns.map((column) => [column.id, previewValue(value[column.id])])));
    }
    return {
      ok: true,
      kind: "platform_project_parquet_preview",
      columns,
      rows,
      totalRows: Number(reader.getRowCount().toString())
    };
  } finally {
    await reader.close();
  }
}
