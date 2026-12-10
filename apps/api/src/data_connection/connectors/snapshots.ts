import type {
  DataConnectionConnectorInspectSchemaResponse,
  DataConnectionConnectorPreviewRecordsResponse,
  DataConnectionSourcePreviewRequest,
  DataConnectionSourcePreviewResponse,
  DataConnectionSourceSchemaResponse
} from "#shared/data-connection";
import type { DataConnectionConnectorAdapter } from "./adapter.js";

export async function dataConnectionSourceSchemaSnapshotFromConnectors(
  adapters: DataConnectionConnectorAdapter[],
  sourceId: string
): Promise<DataConnectionSourceSchemaResponse | null> {
  for (const adapter of adapters) {
    const connectorSourceId = await connectorSourceIdForRequest(adapter, sourceId);
    if (adapter.inspectSchema) {
      const response = await adapter.inspectSchema({
        operation: "inspectSchema",
        connectorId: adapter.manifest.id,
        sourceTypeId: adapter.manifest.sourceTypeId,
        objectRef: connectorSourceId
      });
      if (response.ok) return schemaSnapshotFromConnectorResponse(sourceId, response);
    }
    if (!adapter.sourceSchema) continue;
    const snapshot = await adapter.sourceSchema(connectorSourceId);
    if (snapshot) return sourceSnapshotForRequestedId(snapshot, sourceId);
  }
  return null;
}

export async function dataConnectionObjectSchemaSnapshotFromConnectors(
  adapters: DataConnectionConnectorAdapter[],
  objectRef: string,
  sourceTypeId?: string,
  requestedSourceId = objectRef
): Promise<DataConnectionSourceSchemaResponse | null> {
  for (const adapter of adapters) {
    if (sourceTypeId && adapter.manifest.sourceTypeId !== sourceTypeId) continue;
    if (!adapter.inspectSchema) continue;
    const response = await adapter.inspectSchema({
      operation: "inspectSchema",
      connectorId: adapter.manifest.id,
      sourceTypeId: adapter.manifest.sourceTypeId,
      objectRef
    });
    if (response.ok) return schemaSnapshotFromConnectorResponse(requestedSourceId, response);
  }
  return null;
}

export async function dataConnectionSourcePreviewSnapshotFromConnectors(
  adapters: DataConnectionConnectorAdapter[],
  sourceId: string,
  request: DataConnectionSourcePreviewRequest
): Promise<DataConnectionSourcePreviewResponse | null> {
  for (const adapter of adapters) {
    const connectorSourceId = await connectorSourceIdForRequest(adapter, sourceId);
    if (adapter.previewRecords) {
      const response = await adapter.previewRecords({
        operation: "previewRecords",
        connectorId: adapter.manifest.id,
        sourceTypeId: adapter.manifest.sourceTypeId,
        objectRef: connectorSourceId,
        ...(request.fieldNames ? { fieldNames: request.fieldNames } : {}),
        ...(request.offset !== undefined ? { offset: request.offset } : {}),
        ...(request.expectedSnapshotId ? { expectedSnapshotId: request.expectedSnapshotId } : {}),
        ...(typeof request.limit === "number" ? { limit: request.limit } : {}),
        ...(request.filters ? { filters: request.filters } : {})
      });
      if (response.ok) return previewSnapshotFromConnectorResponse(sourceId, response);
    }
    if (!adapter.sourcePreview) continue;
    const snapshot = await adapter.sourcePreview(connectorSourceId, request);
    if (snapshot) return sourceSnapshotForRequestedId(snapshot, sourceId);
  }
  return null;
}

/**
 * Projected Data Connection sources use a tenant/project resource id, while
 * connector adapters may still expose their canonical source id. Resolve the
 * adapter's canonical id before dispatching, then restore the requested id on
 * the normalized snapshot so the project-scoped API remains tenant-aware.
 */
async function connectorSourceIdForRequest(
  adapter: DataConnectionConnectorAdapter,
  requestedSourceId: string
): Promise<string> {
  try {
    const catalog = await adapter.catalog(new Date().toISOString());
    return catalog.sources.find((source) => source.id === requestedSourceId)?.id
      ?? catalog.sources.find((source) => source.kind === adapter.manifest.sourceTypeId)?.id
      ?? requestedSourceId;
  } catch {
    return requestedSourceId;
  }
}

function sourceSnapshotForRequestedId<
  T extends DataConnectionSourceSchemaResponse | DataConnectionSourcePreviewResponse
>(snapshot: T, requestedSourceId: string): T {
  if (snapshot.sourceId === requestedSourceId) return snapshot;
  return {
    ...snapshot,
    sourceId: requestedSourceId,
    provenance: { ...snapshot.provenance }
  };
}

export async function dataConnectionObjectPreviewSnapshotFromConnectors(
  adapters: DataConnectionConnectorAdapter[],
  objectRef: string,
  request: DataConnectionSourcePreviewRequest,
  sourceTypeId?: string,
  requestedSourceId = objectRef
): Promise<DataConnectionSourcePreviewResponse | null> {
  let lastFailure: DataConnectionConnectorPreviewRecordsResponse | undefined;
  for (const adapter of adapters) {
    if (sourceTypeId && adapter.manifest.sourceTypeId !== sourceTypeId) continue;
    if (!adapter.previewRecords) continue;
    const response = await adapter.previewRecords({
      operation: "previewRecords",
      connectorId: adapter.manifest.id,
      sourceTypeId: adapter.manifest.sourceTypeId,
      objectRef,
      ...(request.fieldNames ? { fieldNames: request.fieldNames } : {}),
      ...(request.offset !== undefined ? { offset: request.offset } : {}),
      ...(request.expectedSnapshotId ? { expectedSnapshotId: request.expectedSnapshotId } : {}),
      ...(typeof request.limit === "number" ? { limit: request.limit } : {}),
      ...(request.filters ? { filters: request.filters } : {})
    });
    if (response.ok) return previewSnapshotFromConnectorResponse(requestedSourceId, response);
    lastFailure = response;
  }
  // A connector rejection is materially different from a missing source. Keep
  // its diagnostics so the HTTP boundary can report an upstream failure rather
  // than folding authentication, transport, and parser errors into a false 404.
  return lastFailure ? previewSnapshotFromConnectorResponse(requestedSourceId, lastFailure) : null;
}

function schemaSnapshotFromConnectorResponse(
  sourceId: string,
  response: DataConnectionConnectorInspectSchemaResponse
): DataConnectionSourceSchemaResponse {
  return {
    ok: response.ok,
    kind: "data_connection_source_schema",
    generatedAt: response.generatedAt,
    sourceId,
    sourceName: sourceId,
    sampledAt: response.generatedAt,
    fields: response.schema,
    ...(typeof response.rowCount === "number" ? { rowCount: response.rowCount } : {}),
    provenance: {
      provider: "connector_snapshot",
      actionable: true,
      actionability: "actionable_snapshot",
      snapshotId: `${sourceId}:inspectSchema:${response.generatedAt}`,
      syncIds: [],
      ontologyDataSources: [],
      diagnostics: response.diagnostics.map((diagnostic) => diagnostic.message)
    }
  };
}

function previewSnapshotFromConnectorResponse(
  sourceId: string,
  response: DataConnectionConnectorPreviewRecordsResponse
): DataConnectionSourcePreviewResponse {
  return {
    ok: response.ok,
    kind: "data_connection_source_preview",
    generatedAt: response.generatedAt,
    sourceId,
    sourceName: sourceId,
    sampledAt: response.generatedAt,
    fields: response.fields,
    rows: response.rows,
    ...(response.page ? { page: response.page } : {}),
    ...(response.cadNativeMetadata!==undefined?{cadNativeMetadata:response.cadNativeMetadata}:{}),
    rowCount: response.rowCount,
    masked: response.masked,
    provenance: {
      provider: "connector_snapshot",
      actionable: true,
      actionability: "actionable_snapshot",
      snapshotId: `${sourceId}:previewRecords:${response.generatedAt}`,
      syncIds: [],
      ontologyDataSources: [],
      diagnostics: response.diagnostics.map((diagnostic) => diagnostic.message),
      diagnosticCodes: [...new Set(response.diagnostics.map(diagnostic=>diagnostic.code))]
    }
  };
}
