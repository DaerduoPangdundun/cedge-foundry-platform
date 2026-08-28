import type {
  DataConnectionSchemaField,
  DataConnectionSourcePreviewRequest,
  DataConnectionSourcePreviewResponse,
  DataConnectionSourceSchemaResponse
} from "#shared/data-connection";
import { MANUFACTURING_SEED_CONNECTOR_VERSION } from "./manufacturing_seed_definitions.js";
import type {
  JsonRecord,
  SourceSnapshotContext
} from "./manufacturing_seed_store.js";

function selectedFields(
  fields: DataConnectionSchemaField[],
  request: DataConnectionSourcePreviewRequest = {}
): DataConnectionSchemaField[] {
  const requested = new Set((request.fieldNames ?? []).map((item) => item.trim()).filter(Boolean));
  return fields.filter((item) => !requested.size || requested.has(item.name)).slice(0, 25);
}

function requestLimit(request: DataConnectionSourcePreviewRequest = {}): number {
  return Math.max(1, Math.min(50, typeof request.limit === "number" && Number.isFinite(request.limit) ? request.limit : 7));
}

function cellValue(row: JsonRecord, fieldDefinition: DataConnectionSchemaField): string {
  const key = fieldDefinition.sourceField ?? fieldDefinition.name;
  const value = row[key] ?? row[fieldDefinition.name];
  if (value === null || value === undefined) return "";
  const text = typeof value === "string" ? value : String(value);
  return text.length > 180 ? `${text.slice(0, 177)}...` : text;
}

function snapshotId(context: SourceSnapshotContext): string {
  return `${context.definition.sourceId}:${context.sampledAt}:${MANUFACTURING_SEED_CONNECTOR_VERSION}`;
}

export function manufacturingSeedSourceSchemaSnapshot(
  context: SourceSnapshotContext
): DataConnectionSourceSchemaResponse {
  return {
    ok: true,
    kind: "data_connection_source_schema",
    generatedAt: context.generatedAt,
    sourceId: context.definition.sourceId,
    sourceName: context.sourceName,
    sampledAt: context.sampledAt,
    fields: context.definition.fields,
    rowCount: context.rows.length,
    provenance: {
      provider: "connector_snapshot",
      actionable: true,
      actionability: "actionable_snapshot",
      snapshotId: snapshotId(context),
      syncIds: [context.definition.syncId],
      ontologyDataSources: [context.definition.ontologyDataSourceId],
      diagnostics: context.fileExists
        ? ["Synthetic manufacturing seed snapshot."]
        : ["Manufacturing sample dataset is missing."]
    }
  };
}

export function manufacturingSeedSourcePreviewSnapshot(
  context: SourceSnapshotContext,
  request: DataConnectionSourcePreviewRequest = {}
): DataConnectionSourcePreviewResponse {
  const fields = selectedFields(context.definition.fields, request);
  const limit = requestLimit(request);
  return {
    ok: true,
    kind: "data_connection_source_preview",
    generatedAt: context.generatedAt,
    sourceId: context.definition.sourceId,
    sourceName: context.sourceName,
    sampledAt: context.sampledAt,
    fields,
    rows: context.rows.slice(0, limit).map((row) => fields.map((fieldDefinition) => cellValue(row, fieldDefinition))),
    rowCount: context.rows.length,
    masked: false,
    provenance: {
      provider: "connector_snapshot",
      actionable: true,
      actionability: "actionable_snapshot",
      snapshotId: snapshotId(context),
      syncIds: [context.definition.syncId],
      ontologyDataSources: [context.definition.ontologyDataSourceId],
      diagnostics: context.fileExists
        ? ["Synthetic manufacturing seed snapshot."]
        : ["Manufacturing sample dataset is missing."]
    }
  };
}
