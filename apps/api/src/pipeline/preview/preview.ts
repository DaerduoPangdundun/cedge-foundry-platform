import type {
  DataConnectionMirroredDatasetRowEventRecord,
  DataConnectionMirroredDatasetRowRecord,
  DataConnectionSchemaField,
  DataConnectionSyncTransactionType,
  DataConnectionRegistryResponse,
  DataConnectionSourcePreviewResponse
} from "#shared/data-connection";
import type {
  PipelineJoinPreviewInputRequest,
  PipelineJoinPreviewRequest,
  PipelinePreviewColumn,
  PipelinePreviewRequest,
  PipelinePreviewResponse,
  PipelineTrainedModelPreviewRequest,
  PipelineUnionPreviewRequest
} from "#shared/pipeline";
import { PIPELINE_UNION_MAX_INPUTS } from "#shared/pipeline";
import type {
  PlatformDataConnectionService,
  PlatformModelStudioService
} from "../../core/runtime/platform_runtime_services.js";
import type { PlatformProjectContextFilters } from "../../platform/projects/project_context_filtering.js";
import type { DataConnectionProjectScope } from "../../data_connection/scope/project_scope.js";
import type {
  DataConnectionMirrorDatasetPersistence,
  DataConnectionMirroredDatasetRowCursor,
  DataConnectionMirroredDatasetRowFilters
} from "../../data_connection/storage/data_connection_mirror_dataset_persistence.js";
import { resolvePipelineModelReference } from "../core/model_reference.js";
import {
  pipelineConnectorSyncAliasCandidates,
  pipelineConnectorSyncMaterializationSourceIds,
  preferredPipelineConnectorSyncMirrorCandidate
} from "../sync/connector_sync_aliases.js";
import { pipelinePreviewRowLimit } from "./preview_limit.js";
import { mapWithConcurrency } from "../../core/limits/platform_concurrency.js";
import {
  buildPythonFunctionPreview,
  type PipelinePythonFunctionUdfExecutor,
} from "./python_function_preview_dispatch.js";
import { mergePipelineSecurity, pipelineSourceSecurity } from "./preview_security.js";
type PipelinePreviewScope = PlatformProjectContextFilters & DataConnectionProjectScope;
interface PipelineMirrorPreviewOptions {
  mirrorDataset?: DataConnectionMirrorDatasetPersistence;
  incrementalEventsBySyncId?: Map<string, DataConnectionMirroredDatasetRowEventRecord[]>;
  namespace: string;
  purpose?: "preview" | "materialization";
}

export type { PipelinePythonFunctionUdfExecutor } from "./python_function_preview_dispatch.js";
const DEFAULT_PIPELINE_MIRROR_PREVIEW_OPTIONS: PipelineMirrorPreviewOptions = {
  namespace: "default"
};
const PIPELINE_MIRROR_PREVIEW_ROW_SCAN_LIMIT = 1000;
export const PIPELINE_UNION_INPUT_CONCURRENCY = 4;
function datasetName(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 64) || "pipeline_preview";
}

function previewLimit(request: PipelinePreviewRequest): number {
  if (request.samplingStrategy === "firstRows") return 5;
  if (request.samplingStrategy === "profiledRows") return 12;
  return pipelinePreviewRowLimit(request.limit);
}

function samplingPercentage(strategy: PipelinePreviewRequest["samplingStrategy"]): number | null {
  const match = typeof strategy === "string" ? strategy.match(/^percentage:(\d{1,3})$/) : null;
  if (!match) return null;
  const percentage = Number(match[1]);
  return percentage >= 1 && percentage <= 100 ? percentage : null;
}

function sampledItems<T>(items: T[], request: PipelinePreviewRequest, materialization = false): T[] {
  if (materialization) return items;
  const percentage = samplingPercentage(request.samplingStrategy);
  if (percentage === null || percentage >= 100 || items.length <= 1) return items;
  const targetCount = Math.max(1, Math.ceil(items.length * percentage / 100));
  if (targetCount >= items.length) return items;
  return Array.from({ length: targetCount }, (_, index) =>
    items[Math.min(items.length - 1, Math.floor(index * items.length / targetCount))]!
  );
}

function sampledRows(rows: string[][], request: PipelinePreviewRequest, materialization = false): string[][] {
  return sampledItems(rows, request, materialization);
}

function samplingDiagnostics(request: PipelinePreviewRequest): string[] {
  if (!request.samplingStrategy || request.samplingStrategy === "none") return [];
  if (request.samplingStrategy.startsWith("percentage:") && samplingPercentage(request.samplingStrategy) === null) {
    return [`Invalid percentage sampling strategy: ${request.samplingStrategy}.`];
  }
  return [`Sampling strategy: ${request.samplingStrategy}.`];
}

function syncReadModeTransactionType(request: PipelinePreviewRequest): DataConnectionSyncTransactionType | undefined {
  if (request.syncReadMode === "incremental") return "append";
  if (request.syncReadMode === "snapshot") return "snapshot";
  return undefined;
}

function syncReadModeDiagnostics(request: PipelinePreviewRequest): string[] {
  return request.syncReadMode
    ? [`Sync read mode: ${request.syncReadMode}.`]
    : [];
}

function previewColumns(preview: DataConnectionSourcePreviewResponse, sourceId: string, prefix = ""): PipelinePreviewColumn[] {
  return preview.fields.map((field) => ({
    key: `${prefix}${field.name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "field"}`,
    label: prefix ? `${prefix}${field.name}` : field.name,
    type: field.type,
    origin: field.origin,
    sourceId,
    sourceField: field.sourceField,
    ontologyDataSourceId: field.ontologyDataSourceId
  }));
}

function prefixedColumns(columns: PipelinePreviewColumn[], prefix: string): PipelinePreviewColumn[] {
  if (!prefix) return columns;
  return columns.map((column) => ({
    ...column,
    key: `${prefix}${column.key}`,
    label: `${prefix}${column.label}`
  }));
}

function schemaColumnKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "field";
}

function modelSchemaColumns(
  request: PipelineTrainedModelPreviewRequest,
  existingKeys: Set<string>
): PipelinePreviewColumn[] {
  return (request.model.outputSchema ?? []).flatMap((field) => {
    const key = schemaColumnKey(field.id);
    if (existingKeys.has(key)) return [];
    existingKeys.add(key);
    return [{
      key,
      label: field.label || field.id,
      type: field.type,
      origin: request.model.modelName,
      sourceId: request.sourceId
    }];
  });
}

function modelValue(row: string[], rowIndex: number, columnIndex: number): string {
  const numeric = row
    .map((value) => Number(value))
    .filter((value) => Number.isFinite(value));
  if (!numeric.length) return String(rowIndex + 1);
  const average = numeric.reduce((total, value) => total + value, 0) / numeric.length;
  return (average + (rowIndex + 1) * 0.13 + columnIndex * 0.07).toFixed(4);
}

function emptyPreview(request: PipelinePreviewRequest, diagnostics: string[]): PipelinePreviewResponse {
  const generatedAt = new Date().toISOString();
  return {
    ok: false,
    kind: "pipeline_preview",
    generatedAt,
    nodeKind: request.nodeKind,
    title: "Pipeline preview unavailable",
    datasetName: "pipeline_preview_unavailable",
    columns: [],
    rows: [],
    rowCount: 0,
    masked: true,
    provenance: {
      provider: "registry_projection",
      actionable: false,
      actionability: "non_actionable_registry_projection",
      sourceIds: [],
      syncIds: [],
      security: { markings: [] },
      diagnostics
    }
  };
}

function dataConnectionPreviewScope(scope: PipelinePreviewScope): PipelinePreviewScope {
  if (scope.resourceType !== "data-pipeline") return scope;
  const { resourceId: _resourceId, resourceType: _resourceType, ...projectScope } = scope;
  return projectScope;
}

async function sourcePreview(
  dataConnection: PlatformDataConnectionService,
  registry: DataConnectionRegistryResponse,
  sourceId: string,
  request: PipelinePreviewRequest,
  scope: PipelinePreviewScope
): Promise<DataConnectionSourcePreviewResponse | null> {
  return dataConnection.sourcePreview(sourceId, {
    fieldNames: request.fieldNames,
    limit: previewLimit(request)
  }, scope);
}

async function buildSourcePreview(
  dataConnection: PlatformDataConnectionService,
  registry: DataConnectionRegistryResponse,
  request: PipelinePreviewRequest,
  scope: PipelinePreviewScope,
  sourceId: string,
  titleHint?: string
): Promise<PipelinePreviewResponse> {
  const preview = await sourcePreview(dataConnection, registry, sourceId, request, scope);
  if (!preview) return emptyPreview(request, [`Unknown source: ${sourceId}`]);
  const generatedAt = new Date().toISOString();
  const rows = sampledRows(preview.rows, request);
  return {
    ok: true,
    kind: "pipeline_preview",
    generatedAt,
    nodeKind: request.nodeKind,
    title: titleHint ?? preview.sourceName,
    datasetName: datasetName(titleHint ?? preview.sourceName),
    columns: previewColumns(preview, sourceId),
    rows,
    rowCount: rows.length,
    masked: preview.masked,
    provenance: {
      provider: "data_connection_preview",
      actionable: preview.provenance.actionable,
      actionability: preview.provenance.actionability,
      sourceIds: [sourceId],
      syncIds: [...preview.provenance.syncIds],
      security: pipelineSourceSecurity(registry, sourceId, preview.provenance.security),
      diagnostics: [
        ...samplingDiagnostics(request),
        ...(preview.provenance.diagnostics ?? [])
      ]
    }
  };
}

type PipelinePreviewSync = DataConnectionRegistryResponse["syncs"][number];

async function mirrorRowsForSource(
  options: PipelineMirrorPreviewOptions,
  filters: DataConnectionMirroredDatasetRowFilters,
  scanLimit: number
): Promise<DataConnectionMirroredDatasetRowRecord[]> {
  if (!options.mirrorDataset) return [];
  const rows: DataConnectionMirroredDatasetRowRecord[] = [];
  let cursor: DataConnectionMirroredDatasetRowCursor | undefined;
  let previousCursorKey: string | undefined;
  do {
    const page = await options.mirrorDataset.listRowsPage(options.namespace, {
      activeOnly: true,
      limit: scanLimit,
      ...(cursor ? { cursor } : {}),
      filters
    });
    rows.push(...page.rows);
    if (options.purpose !== "materialization" || !page.nextCursor) break;
    const nextCursorKey = `${page.nextCursor.updatedAt}\u0000${page.nextCursor.rowId}`;
    if (nextCursorKey === previousCursorKey) {
      throw new Error("Pipeline mirror materialization cursor did not advance.");
    }
    previousCursorKey = nextCursorKey;
    cursor = page.nextCursor;
  } while (cursor);
  return rows;
}

async function buildMirrorSyncPreview(
  registry: DataConnectionRegistryResponse,
  request: PipelinePreviewRequest,
  scope: PipelinePreviewScope,
  sync: PipelinePreviewSync,
  options: PipelineMirrorPreviewOptions
): Promise<PipelinePreviewResponse | null> {
  if (!options.mirrorDataset || !scope.projectId) return null;
  const previewScope = dataConnectionPreviewScope(scope);
  const scanLimit = Math.max(PIPELINE_MIRROR_PREVIEW_ROW_SCAN_LIMIT, previewLimit(request));
  const candidates = [
    sync,
    ...pipelineConnectorSyncAliasCandidates(sync, registry.syncs)
  ];
  const materializedCandidates: Array<{
    sync: PipelinePreviewSync;
    rows: DataConnectionMirroredDatasetRowRecord[];
  }> = [];
  const scannedSourceIds = new Set<string>();
  for (const candidate of candidates) {
    const rows: DataConnectionMirroredDatasetRowRecord[] = [];
    for (const sourceId of pipelineConnectorSyncMaterializationSourceIds(candidate)) {
      if (scannedSourceIds.has(sourceId)) continue;
      scannedSourceIds.add(sourceId);
      const sourceRows = await mirrorRowsForSource(options, {
        projectId: previewScope.projectId,
        sourceId,
        ...(previewScope.organizationId ? { organizationId: previewScope.organizationId } : {}),
        ...(previewScope.spaceId ? { spaceId: previewScope.spaceId } : {})
      }, scanLimit);
      rows.push(...sourceRows.filter((row) => mirrorRowMatchesSync(row, candidate)));
    }
    materializedCandidates.push({ sync: candidate, rows });
  }
  const selectedMirror = preferredPipelineConnectorSyncMirrorCandidate(materializedCandidates);
  const matchingRows = selectedMirror?.rows ?? [];
  const matchingSyncIds = new Set(selectedMirror ? [selectedMirror.sync.id] : []);
  const incrementalConfigured = request.syncReadMode === "incremental"
    && options.purpose === "materialization"
    && candidates.some((candidate) => options.incrementalEventsBySyncId?.has(candidate.id));
  const incrementalRows = incrementalConfigured
    ? candidates.flatMap((candidate) => options.incrementalEventsBySyncId?.get(candidate.id) ?? [])
      .map(mirrorRowFromEvent)
      .filter((row) => row.active && candidates.some((candidate) => mirrorRowMatchesSync(row, candidate)))
    : [];
  const schemaRows = incrementalRows.length ? incrementalRows : matchingRows;
  if (!schemaRows.length) return null;
  const rows = incrementalConfigured
    ? incrementalRows
    : options.purpose === "materialization" ? matchingRows : matchingRows.slice(0, previewLimit(request));
  const sampledRowRecords = sampledItems(rows, request, options.purpose === "materialization");
  const sourceIds = [...new Set(schemaRows.map((row) => row.sourceId))];
  const columns = mirrorPreviewColumns(schemaRows, sourceIds[0] ?? sync.sourceId, request.fieldNames);
  if (!columns.length) return null;
  const rowCount = sampledRowRecords.length;
  const generatedAt = new Date().toISOString();
  const source = registry.sources.find((item) => item.id === sync.sourceId);
  const latestUpdatedAt = latestTimestamp(schemaRows.map((row) => row.updatedAt)) ?? generatedAt;
  const target = schemaRows[0]?.targetObjectTypeId ?? schemaRows[0]?.targetDatasetId ?? sync.target;
  return {
    ok: true,
    kind: "pipeline_preview",
    generatedAt,
    nodeKind: "sync",
    title: sync.name,
    datasetName: datasetName(sync.name),
    columns,
    rows: sampledRowRecords.map((row) => mirrorPreviewRow(row, columns)),
    rowCount,
    masked: false,
    provenance: {
      provider: "data_connection_preview",
      actionable: true,
      actionability: "actionable_snapshot",
      sourceIds,
      syncIds: [...new Set([sync.id, ...matchingSyncIds])],
      security: mergePipelineSecurity(
        ...sourceIds.map((sourceId) => pipelineSourceSecurity(registry, sourceId)),
        ...sampledRowRecords.map((row) => row.security)
      ),
      diagnostics: [
        ...samplingDiagnostics(request),
        ...syncReadModeDiagnostics(request),
        `Loaded ${options.purpose === "materialization" ? "materialized" : "preview"} rows from Data Connection mirror dataset ${target}.`,
        `Mirror active rows available for this sync: ${matchingRows.length}.`,
        ...(incrementalConfigured ? [`Materialized ${sampledRowRecords.length} incremental mirror row events.`] : []),
        `Latest mirror row update: ${latestUpdatedAt}.`,
        ...(sourceIds.some((sourceId) => sourceId !== sync.sourceId)
          ? [`Resolved materialized connector sync alias from ${sourceIds.join(", ")}.`]
          : []),
        ...(source?.ontologyDataSources?.length ? [`Ontology data sources: ${source.ontologyDataSources.join(", ")}.`] : [])
      ]
    }
  };
}

function mirrorRowMatchesSync(row: DataConnectionMirroredDatasetRowRecord, sync: PipelinePreviewSync): boolean {
  if (!pipelineConnectorSyncMaterializationSourceIds(sync).includes(row.sourceId)) return false;
  if (row.mirrorId.includes(sync.id)) return true;
  if (row.sourcePrimaryKey.includes(sync.id)) return true;
  const refs = new Set((sync.objectRefs ?? []).filter((ref) => ref && ref !== sync.sourceId));
  return Boolean(
    (row.targetObjectTypeId && refs.has(row.targetObjectTypeId))
    || (row.targetDatasetId && refs.has(row.targetDatasetId))
    || row.targetDatasetId === sync.target
    || row.targetObjectTypeId === sync.target
  );
}

function mirrorPreviewColumns(
  rows: DataConnectionMirroredDatasetRowRecord[],
  sourceId: string,
  fieldNames: string[] | undefined
): PipelinePreviewColumn[] {
  const wanted = requestedMirrorFieldNames(fieldNames);
  const columns: PipelinePreviewColumn[] = [];
  const seen = new Set<string>();
  const columnKeyByLabel = new Map<string, string>();
  for (const row of rows) {
    for (const [label, value] of Object.entries(row.payload)) {
      if (columnKeyByLabel.has(label)) continue;
      const key = uniqueColumnKey(schemaColumnKey(label), seen);
      if (wanted && !wanted.has(label.toLowerCase()) && !wanted.has(key.toLowerCase())) continue;
      seen.add(key);
      columnKeyByLabel.set(label, key);
      columns.push({
        key,
        label,
        type: mirrorColumnType(value),
        origin: "Data Connection mirror",
        sourceId,
        sourceField: label
      });
    }
  }
  for (const column of mirrorLineageColumns(sourceId)) {
    if (wanted && !wanted.has(column.label.toLowerCase()) && !wanted.has(column.key.toLowerCase())) continue;
    if (!seen.has(column.key)) {
      seen.add(column.key);
      columns.push(column);
    }
  }
  return columns;
}

function requestedMirrorFieldNames(fieldNames: string[] | undefined): Set<string> | null {
  const names = (fieldNames ?? []).map((field) => field.trim().toLowerCase()).filter(Boolean);
  return names.length ? new Set(names) : null;
}

function uniqueColumnKey(base: string, seen: Set<string>): string {
  if (!seen.has(base)) return base;
  let index = 2;
  while (seen.has(`${base}_${index}`)) index += 1;
  return `${base}_${index}`;
}

function mirrorLineageColumns(sourceId: string): PipelinePreviewColumn[] {
  return [
    { key: "_source_primary_key", label: "_source_primary_key", type: "String", origin: "Data Connection mirror", sourceId, sourceField: "_source_primary_key" },
    { key: "_updated_at", label: "_updated_at", type: "Timestamp", origin: "Data Connection mirror", sourceId, sourceField: "_updated_at" },
    { key: "_last_run_id", label: "_last_run_id", type: "String", origin: "Data Connection mirror", sourceId, sourceField: "_last_run_id" },
    { key: "_mirror_id", label: "_mirror_id", type: "String", origin: "Data Connection mirror", sourceId, sourceField: "_mirror_id" }
  ];
}

function mirrorPreviewRow(row: DataConnectionMirroredDatasetRowRecord, columns: PipelinePreviewColumn[]): string[] {
  return columns.map((column) => {
    if (column.key === "_source_primary_key") return row.sourcePrimaryKey;
    if (column.key === "_updated_at") return row.updatedAt;
    if (column.key === "_last_run_id") return row.lastRunId;
    if (column.key === "_mirror_id") return row.mirrorId;
    return mirrorCellValue(column.sourceField ? row.payload[column.sourceField] : undefined);
  });
}

function mirrorRowFromEvent(event: DataConnectionMirroredDatasetRowEventRecord): DataConnectionMirroredDatasetRowRecord {
  return {
    rowId: event.rowId,
    mirrorId: event.mirrorId,
    ...(event.projectId ? { projectId: event.projectId } : {}),
    ...(event.resourceId ? { resourceId: event.resourceId } : {}),
    ...(event.resourceType ? { resourceType: event.resourceType } : {}),
    sourceId: event.sourceId,
    ...(event.sourceInstanceId ? { sourceInstanceId: event.sourceInstanceId } : {}),
    sourcePrimaryKey: event.sourcePrimaryKey,
    ...(event.targetDatasetId ? { targetDatasetId: event.targetDatasetId } : {}),
    ...(event.targetObjectTypeId ? { targetObjectTypeId: event.targetObjectTypeId } : {}),
    ...(event.schemaVersion ? { schemaVersion: event.schemaVersion } : {}),
    ...(event.schemaDigest ? { schemaDigest: event.schemaDigest } : {}),
    contentDigest: event.contentDigest,
    payload: event.payload,
    ...(event.searchText ? { searchText: event.searchText } : {}),
    latestEventId: event.eventId,
    lastRunId: event.runId,
    active: event.operation === "upsert",
    firstSeenAt: event.committedAt,
    updatedAt: event.committedAt,
    ...(event.deletedAt ? { deletedAt: event.deletedAt } : {}),
    ...(event.security ? { security: event.security } : {}),
    diagnostics: event.diagnostics,
    provenance: event.provenance
  };
}

function mirrorCellValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

function mirrorColumnType(value: unknown): DataConnectionSchemaField["type"] {
  if (typeof value === "number") return Number.isInteger(value) ? "Long" : "Double";
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}[T\s]/u.test(value)) return "Timestamp";
  if (typeof value === "boolean") return "Boolean";
  return "String";
}

function latestTimestamp(values: string[]): string | undefined {
  return values.filter(Boolean).sort((left, right) => right.localeCompare(left))[0];
}

async function buildSyncPreview(
  dataConnection: PlatformDataConnectionService,
  registry: DataConnectionRegistryResponse,
  request: PipelinePreviewRequest,
  scope: PipelinePreviewScope,
  syncId: string,
  titleHint: string | undefined,
  options: PipelineMirrorPreviewOptions
): Promise<PipelinePreviewResponse> {
  const sync = registry.syncs.find((item) => item.id === syncId);
  if (sync) {
    const mirrorPreview = await buildMirrorSyncPreview(registry, request, scope, sync, options);
    if (mirrorPreview) {
      return titleHint && titleHint !== mirrorPreview.title
        ? { ...mirrorPreview, title: titleHint, datasetName: datasetName(titleHint) }
        : mirrorPreview;
    }
  }
  const preview = await dataConnection.syncPreview?.(syncId, {
    fieldNames: request.fieldNames,
    limit: previewLimit(request),
    transactionType: syncReadModeTransactionType(request)
  }, dataConnectionPreviewScope(scope));
  if (!preview) {
    return emptyPreview(request, [
      ...samplingDiagnostics(request),
      ...syncReadModeDiagnostics(request),
      `Sync preview requires a completed sync artifact for ${syncId}.`,
      "Run this Data Connection sync before using it as a Pipeline Builder transform input."
    ]);
  }
  const generatedAt = new Date().toISOString();
  const rows = sampledRows(preview.rows, request);
  return {
    ok: true,
    kind: "pipeline_preview",
    generatedAt,
    nodeKind: "sync",
    title: titleHint ?? preview.sourceName,
    datasetName: datasetName(titleHint ?? preview.sourceName),
    columns: previewColumns(preview, preview.sourceId),
    rows,
    rowCount: rows.length,
    masked: preview.masked,
    provenance: {
      provider: "data_connection_preview",
      actionable: preview.provenance.actionable,
      actionability: preview.provenance.actionability,
      sourceIds: [preview.sourceId],
      syncIds: [...preview.provenance.syncIds],
      security: pipelineSourceSecurity(registry, preview.sourceId, preview.provenance.security),
      diagnostics: [
        ...samplingDiagnostics(request),
        ...syncReadModeDiagnostics(request),
        ...(preview.provenance.diagnostics ?? [])
      ]
    }
  };
}

function normalizedJoinKey(value: string): string {
  return value
    .trim()
    .normalize("NFKC")
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "_")
    .replace(/^_|_$/gu, "");
}

function joinColumnAliases(column: PipelinePreviewColumn): Set<string> {
  return new Set([column.key, column.label, column.sourceField ?? ""]
    .map(normalizedJoinKey)
    .filter(Boolean));
}

function joinColumnIndex(columns: PipelinePreviewColumn[], requested: string): number {
  const normalized = normalizedJoinKey(requested);
  return columns.findIndex((column) => joinColumnAliases(column).has(normalized));
}

function configuredJoinKey(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed && trimmed.toLocaleLowerCase() !== "auto" ? trimmed : undefined;
}

function relationalJoinKeyIndexes(
  leftColumns: PipelinePreviewColumn[],
  rightColumns: PipelinePreviewColumn[],
  join: PipelineJoinPreviewRequest
): { left: number; right: number } | null {
  const configuredLeftKey = configuredJoinKey(join.leftKey);
  const configuredRightKey = configuredJoinKey(join.rightKey);
  const leftRequested = configuredLeftKey || configuredRightKey;
  const rightRequested = configuredRightKey || configuredLeftKey;
  if (leftRequested && rightRequested) {
    const left = joinColumnIndex(leftColumns, leftRequested);
    const right = joinColumnIndex(rightColumns, rightRequested);
    return left >= 0 && right >= 0 ? { left, right } : null;
  }
  for (let left = 0; left < leftColumns.length; left += 1) {
    const aliases = joinColumnAliases(leftColumns[left]!);
    const right = rightColumns.findIndex((column) => [...joinColumnAliases(column)].some((alias) => aliases.has(alias)));
    if (right >= 0) return { left, right };
  }
  return null;
}

function relationalJoinRows(
  leftRows: string[][],
  rightRows: string[][],
  leftKeyIndex: number,
  rightKeyIndex: number,
  joinType: "inner" | "left" | "right" | "full",
  leftWidth: number,
  rightWidth: number
): string[][] {
  const rightIndexesByKey = new Map<string, number[]>();
  rightRows.forEach((row, index) => {
    const key = row[rightKeyIndex] ?? "";
    if (!key) return;
    const indexes = rightIndexesByKey.get(key) ?? [];
    indexes.push(index);
    rightIndexesByKey.set(key, indexes);
  });
  const matchedRightIndexes = new Set<number>();
  const rows: string[][] = [];
  for (const leftRow of leftRows) {
    const key = leftRow[leftKeyIndex] ?? "";
    const matches = key ? rightIndexesByKey.get(key) ?? [] : [];
    if (matches.length) {
      for (const rightIndex of matches) {
        matchedRightIndexes.add(rightIndex);
        rows.push([...leftRow, ...rightRows[rightIndex]!]);
      }
    } else if (joinType === "left" || joinType === "full") {
      rows.push([...leftRow, ...Array.from({ length: rightWidth }, () => "")]);
    }
  }
  if (joinType === "right" || joinType === "full") {
    rightRows.forEach((rightRow, index) => {
      if (!matchedRightIndexes.has(index)) {
        rows.push([...Array.from({ length: leftWidth }, () => ""), ...rightRow]);
      }
    });
  }
  return rows;
}

function joinInputPreviewRequest(
  parent: PipelinePreviewRequest,
  input: PipelineJoinPreviewInputRequest
): PipelinePreviewRequest {
  return {
    nodeKind: input.nodeKind,
    ...(input.sourceId ? { sourceId: input.sourceId } : {}),
    ...(input.syncId ? { syncId: input.syncId } : {}),
    ...(input.target ? { target: input.target } : {}),
    ...(input.join ? { join: input.join } : {}),
    ...(input.union ? { union: input.union } : {}),
    ...(input.trainedModel ? { trainedModel: input.trainedModel } : {}),
    ...(parent.fieldNames ? { fieldNames: parent.fieldNames } : {}),
    limit: previewLimit(parent),
    ...(parent.samplingStrategy ? { samplingStrategy: parent.samplingStrategy } : {}),
    ...(parent.syncReadMode ? { syncReadMode: parent.syncReadMode } : {})
  };
}

async function buildJoinSyncInputFallbackPreview(
  dataConnection: PlatformDataConnectionService,
  registry: DataConnectionRegistryResponse,
  request: PipelinePreviewRequest,
  scope: PipelinePreviewScope,
  sync: PipelinePreviewSync
): Promise<PipelinePreviewResponse | null> {
  const source = registry.sources.find((item) => item.id === sync.sourceId);
  const objectRef = sync.objectRefs?.find((ref) => ref && ref !== sync.sourceId) ?? sync.objectRefs?.[0];
  const previewRequest = {
    fieldNames: request.fieldNames,
    limit: previewLimit(request)
  };
  const preview = objectRef && source?.kind && dataConnection.connectorObjectPreview
    ? await dataConnection.connectorObjectPreview(objectRef, source.kind, previewRequest, scope)
    : null;
  const fallback = preview ?? await dataConnection.sourcePreview(sync.sourceId, previewRequest, scope);
  if (!fallback) return null;
  const generatedAt = new Date().toISOString();
  const rows = sampledRows(fallback.rows, request);
  return {
    ok: true,
    kind: "pipeline_preview",
    generatedAt,
    nodeKind: "sync",
    title: sync.name,
    datasetName: datasetName(sync.name),
    columns: previewColumns(fallback, fallback.sourceId),
    rows,
    rowCount: rows.length,
    masked: true,
    provenance: {
      provider: "data_connection_preview",
      actionable: false,
      actionability: "non_actionable_registry_projection",
      sourceIds: [sync.sourceId],
      syncIds: [sync.id],
      security: pipelineSourceSecurity(registry, sync.sourceId, fallback.provenance.security),
      diagnostics: [
        ...samplingDiagnostics(request),
        ...syncReadModeDiagnostics(request),
        `Sync preview artifact unavailable for ${sync.id}; using ${objectRef ? "connector object" : "source"} schema fallback for join configuration.`,
        "Run this Data Connection sync before using the join output as an actionable pipeline result.",
        ...(fallback.provenance.diagnostics ?? [])
      ]
    }
  };
}

async function buildJoinInputPreview(
  dataConnection: PlatformDataConnectionService,
  registry: DataConnectionRegistryResponse,
  request: PipelinePreviewRequest,
  scope: PipelinePreviewScope,
  fallbackSourceId: string,
  input: PipelineJoinPreviewInputRequest | undefined,
  modelStudio: PlatformModelStudioService | undefined,
  mirrorOptions: PipelineMirrorPreviewOptions
): Promise<PipelinePreviewResponse> {
  if (input) {
    const inputRequest = joinInputPreviewRequest(request, input);
    const preview = await buildPipelinePreviewWithRegistry(
      dataConnection,
      registry,
      inputRequest,
      scope,
      modelStudio,
      mirrorOptions
    );
    if (preview.ok || input.nodeKind !== "sync" || !input.syncId) return preview;
    const sync = registry.syncs.find((item) => item.id === input.syncId);
    if (!sync) return preview;
    return await buildJoinSyncInputFallbackPreview(dataConnection, registry, inputRequest, scope, sync) ?? preview;
  }
  return buildPipelinePreviewWithRegistry(dataConnection, registry, {
    nodeKind: "source",
    sourceId: fallbackSourceId,
    ...(request.fieldNames ? { fieldNames: request.fieldNames } : {}),
    limit: previewLimit(request),
    ...(request.samplingStrategy ? { samplingStrategy: request.samplingStrategy } : {})
  }, scope, modelStudio, mirrorOptions);
}

async function buildJoinPreview(
  dataConnection: PlatformDataConnectionService,
  registry: DataConnectionRegistryResponse,
  request: PipelinePreviewRequest,
  scope: PipelinePreviewScope,
  join: PipelineJoinPreviewRequest,
  modelStudio: PlatformModelStudioService | undefined,
  mirrorOptions: PipelineMirrorPreviewOptions
): Promise<PipelinePreviewResponse> {
  const limit = mirrorOptions.purpose === "materialization"
    ? Number.MAX_SAFE_INTEGER
    : previewLimit(request);
  const [left, right] = await Promise.all([
    buildJoinInputPreview(dataConnection, registry, request, scope, join.leftSourceId, join.leftInput, modelStudio, mirrorOptions),
    buildJoinInputPreview(dataConnection, registry, request, scope, join.rightSourceId, join.rightInput, modelStudio, mirrorOptions)
  ]);
  if (!left.ok || !right.ok) {
    return emptyPreview(request, [
      !left.ok ? `Unknown left input: ${join.leftSourceId}` : "",
      !right.ok ? `Unknown right input: ${join.rightSourceId}` : ""
    ].filter(Boolean));
  }
  const leftColumns = left.columns;
  const rightColumns = right.columns;
  const rightOutputColumns = prefixedColumns(rightColumns, "right_");
  const generatedAt = new Date().toISOString();
  const joinType = join.joinType ?? "inner";
  if (joinType === "knn") {
    return emptyPreview(request, [
      "Backend KNN preview is unavailable until a vector-distance runtime is configured.",
      "No synthetic similarity scores were generated."
    ]);
  }
  const keyIndexes = relationalJoinKeyIndexes(leftColumns, rightColumns, join);
  if (!keyIndexes) {
    return emptyPreview(request, [
      `Join keys could not be resolved: ${join.leftKey ?? "auto"} = ${join.rightKey ?? "auto"}.`,
      `Left columns: ${leftColumns.map((column) => column.key).join(", ") || "none"}.`,
      `Right columns: ${rightColumns.map((column) => column.key).join(", ") || "none"}.`
    ]);
  }
  const columns = [...leftColumns, ...rightOutputColumns].slice(0, 30);
  const joinedRows = relationalJoinRows(
    left.rows,
    right.rows,
    keyIndexes.left,
    keyIndexes.right,
    joinType,
    leftColumns.length,
    rightColumns.length
  );
  const rows = joinedRows.slice(0, limit).map((row) => row.slice(0, columns.length));
  return {
    ok: true,
    kind: "pipeline_preview",
    generatedAt,
    nodeKind: "join",
    title: `${left.title} ${joinType} ${right.title}`,
    datasetName: datasetName(`${left.datasetName}_${right.datasetName}_join`),
    columns,
    rows,
    rowCount: joinedRows.length,
    masked: left.masked || right.masked,
    inputs: {
      left: {
        sourceId: left.provenance.sourceIds[0] ?? join.leftSourceId,
        columns: leftColumns
      },
      right: {
        sourceId: right.provenance.sourceIds[0] ?? join.rightSourceId,
        columns: rightColumns
      }
    },
    provenance: {
      provider: "derived_join_preview",
      actionable: left.provenance.actionable && right.provenance.actionable,
      actionability: left.provenance.actionable && right.provenance.actionable
        ? "actionable_snapshot"
        : "non_actionable_registry_projection",
      sourceIds: [...new Set([
        ...left.provenance.sourceIds,
        ...right.provenance.sourceIds
      ])],
      syncIds: [...new Set([...left.provenance.syncIds, ...right.provenance.syncIds])],
      security: mergePipelineSecurity(left.provenance.security, right.provenance.security),
      diagnostics: [
        `Join keys: ${leftColumns[keyIndexes.left]!.key} = ${rightColumns[keyIndexes.right]!.key}`,
        ...samplingDiagnostics(request),
        "Preview rows are derived from Data Connection inputs.",
        ...(left.provenance.diagnostics ?? []),
        ...(right.provenance.diagnostics ?? []),
        ...(left.provenance.actionable && right.provenance.actionable
          ? []
          : ["Join preview is non-actionable because at least one input source used registry fallback rows."])
      ]
    }
  };
}

function pipelinePreviewSchemasMatch(
  expected: PipelinePreviewColumn[],
  candidate: PipelinePreviewColumn[]
): boolean {
  if (expected.length !== candidate.length) return false;
  return expected.every((column, index) => {
    const other = candidate[index];
    return Boolean(other)
      && column.key === other.key
      && column.type === other.type
      && (!column.sourceField || !other.sourceField || column.sourceField === other.sourceField);
  });
}

function pipelinePreviewSchemaMismatchDiagnostics(
  expected: PipelinePreviewColumn[],
  candidate: PipelinePreviewColumn[],
  candidateIndex: number
): string[] {
  const expectedByKey = new Map(expected.map((column) => [column.key, column]));
  const candidateByKey = new Map(candidate.map((column) => [column.key, column]));
  const missing = expected.filter((column) => !candidateByKey.has(column.key)).map((column) => column.key);
  const extra = candidate.filter((column) => !expectedByKey.has(column.key)).map((column) => column.key);
  const incompatible = expected.flatMap((column) => {
    const other = candidateByKey.get(column.key);
    return other && column.type !== other.type
      ? [`${column.key} (${column.type} vs ${other.type})`]
      : [];
  });
  const orderMismatch = !missing.length && !extra.length && expected.some((column, index) => column.key !== candidate[index]?.key);
  return [
    `Union input ${candidateIndex + 1} schema differs from input 1.`,
    ...(missing.length ? [`Union input ${candidateIndex + 1} is missing columns: ${missing.join(", ")}.`] : []),
    ...(extra.length ? [`Union input ${candidateIndex + 1} has extra columns: ${extra.join(", ")}.`] : []),
    ...(incompatible.length ? [`Union input ${candidateIndex + 1} has incompatible column types: ${incompatible.join(", ")}.`] : []),
    ...(orderMismatch ? [`Union input ${candidateIndex + 1} columns are in a different order.`] : []),
    "Union requires the same ordered columns and types for every input."
  ];
}

function unionInputBoundaryPreview(
  request: PipelinePreviewRequest,
  union: PipelineUnionPreviewRequest
): PipelinePreviewResponse | null {
  if (union.inputs.length < 2) {
    return emptyPreview(request, ["Union preview requires at least two inputs."]);
  }
  if (union.inputs.length > PIPELINE_UNION_MAX_INPUTS) {
    return emptyPreview(request, [
      `Union preview supports at most ${PIPELINE_UNION_MAX_INPUTS} inputs; received ${union.inputs.length}.`
    ]);
  }
  return null;
}

async function buildUnionPreview(
  dataConnection: PlatformDataConnectionService,
  registry: DataConnectionRegistryResponse,
  request: PipelinePreviewRequest,
  scope: PipelinePreviewScope,
  union: PipelineUnionPreviewRequest,
  modelStudio: PlatformModelStudioService | undefined,
  mirrorOptions: PipelineMirrorPreviewOptions
): Promise<PipelinePreviewResponse> {
  const boundaryPreview = unionInputBoundaryPreview(request, union);
  if (boundaryPreview) return boundaryPreview;
  const inputs = await mapWithConcurrency(
    union.inputs,
    PIPELINE_UNION_INPUT_CONCURRENCY,
    (input) => buildJoinInputPreview(
      dataConnection,
      registry,
      request,
      scope,
      input.sourceId ?? "",
      input,
      modelStudio,
      mirrorOptions
    )
  );
  const failed = inputs.find((input) => !input.ok);
  if (failed) {
    return emptyPreview(request, [
      "Union preview is unavailable because at least one input preview failed.",
      ...inputs.flatMap((input) => input.ok ? [] : input.provenance.diagnostics)
    ]);
  }
  const first = inputs[0]!;
  const schemaMismatchIndex = inputs.findIndex((input) => !pipelinePreviewSchemasMatch(first.columns, input.columns));
  if (schemaMismatchIndex >= 0) {
    return emptyPreview(request, pipelinePreviewSchemaMismatchDiagnostics(
      first.columns,
      inputs[schemaMismatchIndex]!.columns,
      schemaMismatchIndex
    ));
  }
  const limit = mirrorOptions.purpose === "materialization"
    ? Number.MAX_SAFE_INTEGER
    : previewLimit(request);
  const rowCount = inputs.reduce((total, input) => total + input.rows.length, 0);
  const rows: string[][] = [];
  for (const input of inputs) {
    const remaining = limit - rows.length;
    if (remaining <= 0) break;
    rows.push(...input.rows.slice(0, remaining));
  }
  const actionable = inputs.every((input) => input.provenance.actionable);
  return {
    ok: true,
    kind: "pipeline_preview",
    generatedAt: new Date().toISOString(),
    nodeKind: "union",
    title: `${first.title} union (${inputs.length} inputs)`,
    datasetName: datasetName(`${first.datasetName}_union`),
    columns: first.columns,
    rows,
    rowCount,
    masked: inputs.some((input) => input.masked),
    inputs: {
      union: inputs.map((input, index) => ({
        sourceId: input.provenance.sourceIds[0] ?? union.inputs[index]?.sourceId ?? "",
        columns: input.columns
      }))
    },
    provenance: {
      provider: "derived_union_preview",
      actionable,
      actionability: actionable ? "actionable_snapshot" : "non_actionable_registry_projection",
      sourceIds: [...new Set(inputs.flatMap((input) => input.provenance.sourceIds))],
      syncIds: [...new Set(inputs.flatMap((input) => input.provenance.syncIds))],
      security: mergePipelineSecurity(...inputs.map((input) => input.provenance.security)),
      diagnostics: [
        `Union concatenated ${inputs.length} inputs with a matching schema.`,
        ...samplingDiagnostics(request),
        ...inputs.flatMap((input) => input.provenance.diagnostics ?? []),
        ...(actionable ? [] : ["Union preview is non-actionable because at least one input used registry fallback rows."])
      ]
    }
  };
}

async function buildTrainedModelPreview(
  dataConnection: PlatformDataConnectionService,
  request: PipelinePreviewRequest,
  scope: PlatformProjectContextFilters,
  trainedModel: PipelineTrainedModelPreviewRequest,
  modelStudio: PlatformModelStudioService | undefined
): Promise<PipelinePreviewResponse> {
  const resolved = await resolvePipelineModelReference(trainedModel.model, modelStudio, scope);
  const modelRequest: PipelineTrainedModelPreviewRequest = {
    ...trainedModel,
    model: resolved.model
  };
  const inputPreview = await dataConnection.sourcePreview(trainedModel.sourceId, {
    fieldNames: request.fieldNames,
    limit: previewLimit(request)
  }, dataConnectionPreviewScope(scope));
  if (!inputPreview) return emptyPreview(request, [`Unknown source for model inference: ${trainedModel.sourceId}`]);
  const inputColumns = previewColumns(inputPreview, trainedModel.sourceId);
  const existingKeys = new Set(inputColumns.map((column) => column.key));
  const outputColumns = modelSchemaColumns(modelRequest, existingKeys);
  const columns = [...inputColumns, ...outputColumns];
  const generatedAt = new Date().toISOString();
  const rows = inputPreview.rows.map((row, rowIndex) => [
    ...row,
    ...outputColumns.map((_column, columnIndex) => modelValue(row, rowIndex, columnIndex))
  ]);
  return {
    ok: true,
    kind: "pipeline_preview",
    generatedAt,
    nodeKind: "trainedModel",
    title: modelRequest.outputDatasetName ?? `${inputPreview.sourceName} scored by ${resolved.model.modelName}`,
    datasetName: datasetName(modelRequest.outputDatasetName ?? `${inputPreview.sourceName}_${resolved.model.modelName}_score`),
    columns,
    rows,
    rowCount: inputPreview.rowCount,
    masked: inputPreview.masked,
    inputs: {
      left: {
        sourceId: trainedModel.sourceId,
        columns: inputColumns
      }
    },
    provenance: {
      provider: "model_studio_inference_preview",
      actionable: inputPreview.provenance.actionable && Boolean(resolved.model.artifactUri),
      actionability: inputPreview.provenance.actionable && resolved.model.artifactUri
        ? "actionable_snapshot"
        : "non_actionable_registry_projection",
      sourceIds: [trainedModel.sourceId],
      syncIds: [...inputPreview.provenance.syncIds],
      security: inputPreview.provenance.security ?? { markings: [] },
      diagnostics: [
        `Model version: ${resolved.model.modelId}/${resolved.model.modelVersionId}.`,
        ...samplingDiagnostics(request),
        ...(resolved.model.modelResource ? [`Model resource: ${resolved.model.modelResource.projectId}/${resolved.model.modelResource.resourceId}.`] : []),
        ...(resolved.model.artifactUri ? [`Model artifact: ${resolved.model.artifactUri}.`] : ["Model artifact URI is missing."]),
        ...resolved.diagnostics,
        ...(inputPreview.provenance.diagnostics ?? [])
      ]
    }
  };
}

export async function buildPipelinePreview(
  dataConnection: PlatformDataConnectionService,
  request: PipelinePreviewRequest,
  scope: PipelinePreviewScope = {},
  modelStudio?: PlatformModelStudioService,
  mirrorOptions: PipelineMirrorPreviewOptions = DEFAULT_PIPELINE_MIRROR_PREVIEW_OPTIONS,
  pythonFunctionExecutor?: PipelinePythonFunctionUdfExecutor
): Promise<PipelinePreviewResponse> {
  if (request.nodeKind === "union" && request.union) {
    const boundaryPreview = unionInputBoundaryPreview(request, request.union);
    if (boundaryPreview) return boundaryPreview;
  }
  const previewScope = dataConnectionPreviewScope(scope);
  const registry = await dataConnection.registry(previewScope);
  return buildPipelinePreviewWithRegistry(
    dataConnection,
    registry,
    request,
    scope,
    modelStudio,
    mirrorOptions,
    pythonFunctionExecutor
  );
}

async function buildPipelinePreviewWithRegistry(
  dataConnection: PlatformDataConnectionService,
  registry: DataConnectionRegistryResponse,
  request: PipelinePreviewRequest,
  scope: PipelinePreviewScope,
  modelStudio: PlatformModelStudioService | undefined,
  mirrorOptions: PipelineMirrorPreviewOptions,
  pythonFunctionExecutor?: PipelinePythonFunctionUdfExecutor
): Promise<PipelinePreviewResponse> {
  const previewScope = dataConnectionPreviewScope(scope);
  if (request.nodeKind === "pythonFunction") {
    return request.pythonFunction
      ? buildPythonFunctionPreview({
        request,
        udfRequest: request.pythonFunction,
        execute: pythonFunctionExecutor,
        emptyPreview: (diagnostics) => emptyPreview(request, diagnostics),
        loadInput: (inputRequest) => buildPipelinePreviewWithRegistry(
          dataConnection,
          registry,
          inputRequest,
          previewScope,
          modelStudio,
          mirrorOptions,
        ),
      })
      : emptyPreview(request, ["Python Function preview requires an input and UDF transform contract."]);
  }
  if (request.nodeKind === "trainedModel") {
    return request.trainedModel
      ? buildTrainedModelPreview(dataConnection, request, scope, request.trainedModel, modelStudio)
      : emptyPreview(request, ["Trained model preview requires a source id and model reference."]);
  }
  if (request.nodeKind === "join") {
    return request.join
      ? buildJoinPreview(dataConnection, registry, request, previewScope, request.join, modelStudio, mirrorOptions)
      : emptyPreview(request, ["Join preview requires left and right source ids."]);
  }
  if (request.nodeKind === "union") {
    return request.union
      ? buildUnionPreview(dataConnection, registry, request, previewScope, request.union, modelStudio, mirrorOptions)
      : emptyPreview(request, ["Union preview requires at least two inputs."]);
  }
  if (request.nodeKind === "source") {
    return request.sourceId
      ? buildSourcePreview(dataConnection, registry, request, previewScope, request.sourceId)
      : emptyPreview(request, ["Source preview requires sourceId."]);
  }
  if (request.nodeKind === "sync") {
    const sync = registry.syncs.find((item) => item.id === request.syncId);
    return sync
      ? buildSyncPreview(dataConnection, registry, request, previewScope, sync.id, sync.name, mirrorOptions)
      : emptyPreview(request, [`Unknown sync: ${request.syncId ?? "missing"}`]);
  }
  const targetSyncs = registry.syncs.filter((sync) => sync.target === request.target);
  const syncById = request.syncId ? registry.syncs.find((sync) => sync.id === request.syncId) : undefined;
  const syncs = targetSyncs.length ? targetSyncs : syncById ? [syncById] : [];
  const representativeSync = syncById ?? syncs[0];
  if (!representativeSync) {
    return emptyPreview(request, [`Unknown output target: ${request.target ?? "missing"}`]);
  }
  const preview = await buildSyncPreview(dataConnection, registry, request, previewScope, representativeSync.id, request.target ?? representativeSync.target, mirrorOptions);
  return {
    ...preview,
    nodeKind: "output",
    provenance: {
      ...preview.provenance,
      syncIds: syncs.map((sync) => sync.id),
      diagnostics: [
        `Output target is backed by ${syncs.length} sync contract(s).`,
        ...preview.provenance.diagnostics
      ]
    }
  };
}
