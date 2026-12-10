import { canonicalTabularColumnType } from "#shared/projects";
import type { PlatformProjectResourceFileRecord, PlatformProjectResourceRecord } from "../../../shared/types";
import { cleanColumnId, type DatasetPreviewTable } from "./datasetPreviewModel";

/** A schema describes a file version, never an arbitrary later upload with the
 * same name. Downloaded bytes are also checked before interpreting their types. */
export async function applyDatasetDeclaredSchema(
  table: DatasetPreviewTable, resource: PlatformProjectResourceRecord,
  file: PlatformProjectResourceFileRecord, bytes: ArrayBuffer,
): Promise<DatasetPreviewTable> {
  const value = resource.metadata?.tabularFileSchema;
  if (!value || typeof value !== "object" || Array.isArray(value)) return table;
  const schema = value as Record<string, unknown>;
  if (schema.version !== 1 || schema.fileName !== file.fileName || schema.sha256 !== file.sha256 || schema.sizeBytes !== file.sizeBytes) return table;
  if (resource.projectId !== file.projectId || resource.resourceId !== file.resourceId) throw new Error("Dataset schema and file resource differ");
  const digest = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map(byte => byte.toString(16).padStart(2, "0")).join("");
  if (digest !== schema.sha256 || bytes.byteLength !== file.sizeBytes) throw new Error("Dataset file changed while reading its declared schema; reload the preview");
  const declaredColumns = schema.columns;
  if (!Array.isArray(declaredColumns) || declaredColumns.length !== table.columns.length) throw new Error("Declared Dataset schema does not match the file columns");
  const columns = table.columns.map((column, index) => {
    const declared: unknown = declaredColumns[index];
    if (!declared || typeof declared !== "object" || Array.isArray(declared)) throw new Error("Invalid declared Dataset column");
    const { name, type } = declared as Record<string, unknown>;
    const parsed = typeof type === "string" ? canonicalTabularColumnType(type) : undefined;
    if (typeof name !== "string" || cleanColumnId(name) !== column.id || !parsed) throw new Error("Declared Dataset column name or type does not match the file");
    return { ...column, type: parsed };
  });
  return { ...table, columns };
}
