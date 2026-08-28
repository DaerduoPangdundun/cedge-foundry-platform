import type { PlatformObjectQueryResponse } from "#shared/objects";
import type { WorkflowLineageNode } from "#shared/workflow-lineage";
import type {
  DatasetPreviewColumn,
  DatasetPreviewColumnType,
  DatasetPreviewTable
} from "../../../dataset-preview/domain/datasetPreviewModel";

export interface WorkflowLineageObjectPreviewRequest {
  objectTypeId: string;
  url: string;
}

export function workflowLineageObjectPreviewRequest(
  node: WorkflowLineageNode | undefined,
  projectId: string | null | undefined
): WorkflowLineageObjectPreviewRequest | null {
  const scopedProjectId = projectId?.trim();
  if (node?.kind !== "ontology" || !scopedProjectId) return null;
  const payload = record(node.payload);
  const objectTypeId = text(payload?.id);
  if (!objectTypeId || !/object[_-]?type/i.test(node.provenance.sourceContract)) return null;
  const query = new URLSearchParams({ objectTypeId, projectId: scopedProjectId, limit: "12" });
  return { objectTypeId, url: `/api/objects?${query.toString()}` };
}

export function workflowLineageObjectPreviewTable(
  node: WorkflowLineageNode,
  response: PlatformObjectQueryResponse,
  locale: string
): DatasetPreviewTable {
  const payload = record(node.payload);
  const configuredColumns = array(payload?.properties)
    .map((property) => previewColumn(property, locale))
    .filter((column): column is DatasetPreviewColumn => Boolean(column));
  const responseColumns = (response.columns ?? [])
    .filter((column): column is string => typeof column === "string" && Boolean(column.trim()))
    .map((column) => ({ id: column, label: column, type: "string" as const }));
  const recordColumns = unique(response.items.flatMap((item) => Object.keys(item.properties)))
    .map((column) => ({ id: column, label: column, type: "string" as const }));
  const columns = (configuredColumns.length ? configuredColumns : responseColumns.length ? responseColumns : recordColumns)
    .slice(0, 10);
  const primaryKey = text(payload?.primaryKey);
  const identityColumnId = columns.some((column) => column.id === primaryKey)
    ? primaryKey
    : columns[0]?.id;

  return {
    columns,
    ...(identityColumnId ? { identityColumnId } : {}),
    rows: response.items.slice(0, 12).map((item) => Object.fromEntries(
      columns.map((column) => [
        column.id,
        previewValue(item.properties[column.id]) || (column.id === identityColumnId ? item.objectId : "")
      ])
    )),
    totalRows: response.total
  };
}

function previewColumn(value: unknown, locale: string): DatasetPreviewColumn | null {
  const property = record(value);
  const id = text(property?.id) || text(property?.apiName) || text(property?.name);
  if (!id) return null;
  return {
    id,
    label: localized(property?.displayName, locale) || text(property?.label) || id,
    type: previewType(text(property?.type))
  };
}

function previewType(value: string): DatasetPreviewColumnType {
  const normalized = value.toLowerCase();
  if (normalized.includes("bool")) return "boolean";
  if (normalized.includes("int") || normalized.includes("long")) return "integer";
  if (normalized.includes("double") || normalized.includes("float") || normalized.includes("decimal")) return "double";
  if (normalized.includes("timestamp") || normalized.includes("datetime")) return "timestamp";
  if (normalized === "date") return "date";
  return "string";
}

function previewValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return value.map(previewValue).filter(Boolean).join(", ");
  try {
    return JSON.stringify(value);
  } catch {
    return "";
  }
}

function localized(value: unknown, locale: string): string {
  if (typeof value === "string") return value.trim();
  const candidate = record(value);
  return text(candidate?.[locale]) || text(candidate?.default);
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

function array(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}
