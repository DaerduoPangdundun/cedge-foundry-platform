import type {
  DataConnectionRegistryResponse,
  DataConnectionSchemaField,
  DataConnectionSource,
  DataConnectionSourcePreviewRequest,
  DataConnectionSourcePreviewResponse,
  DataConnectionSourceSchemaResponse
} from "#shared/data-connection";

export type DataConnectionSourceSchemaSnapshotLoader = (
  sourceId: string
) => Promise<DataConnectionSourceSchemaResponse | null> | DataConnectionSourceSchemaResponse | null;

export type DataConnectionSourcePreviewSnapshotLoader = (
  sourceId: string,
  request: DataConnectionSourcePreviewRequest
) => Promise<DataConnectionSourcePreviewResponse | null> | DataConnectionSourcePreviewResponse | null;

function sourceOrNull(registry: DataConnectionRegistryResponse, sourceId: string): DataConnectionSource | null {
  return registry.sources.find((source) => source.id === sourceId) ?? null;
}

function snapshotError(message: string, status = 502): Error {
  const error = new Error(message);
  (error as Error & { status?: number }).status = status;
  return error;
}

function validField(field: DataConnectionSchemaField): boolean {
  return Boolean(field.name?.trim()) && Boolean(field.type?.trim()) && Boolean(field.origin?.trim());
}

function requiredTimestamp(value: unknown, label: string): string {
  const timestamp = typeof value === "string" ? value.trim() : "";
  if (timestamp && Number.isFinite(Date.parse(timestamp))) return timestamp;
  throw snapshotError(`Connector snapshot ${label} must be a valid timestamp.`);
}

function validRowCount(value: unknown, label: string): number {
  if (typeof value === "number" && Number.isInteger(value) && value >= 0) return value;
  throw snapshotError(`Connector snapshot ${label} must be a non-negative integer.`);
}

function requiredMasked(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  throw snapshotError("Connector preview snapshot masked must be explicitly reported.");
}

function requiredRows(value: unknown): unknown[][] {
  if (Array.isArray(value) && value.every((row) => Array.isArray(row))) return value;
  throw snapshotError("Connector preview snapshot rows must be explicitly reported as an array.");
}

function connectorFields(fields: DataConnectionSchemaField[] | undefined): DataConnectionSchemaField[] {
  return (fields ?? []).filter(validField).slice(0, 100);
}

function boundedLimit(value: unknown, defaultLimit = 7): number {
  return Math.max(1, Math.min(50, typeof value === "number" && Number.isFinite(value) ? value : defaultLimit));
}

function requestedFieldIndexes(
  fields: DataConnectionSchemaField[],
  request: DataConnectionSourcePreviewRequest
): Array<{ field: DataConnectionSchemaField; index: number }> {
  const requested = new Set((request.fieldNames ?? []).map((field) => field.trim()).filter(Boolean));
  return fields
    .map((field, index) => ({ field, index }))
    .filter(({ field }) => !requested.size || requested.has(field.name));
}

function rowCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value) ?? String(value);
}

function normalizeSchemaSnapshot(
  source: DataConnectionSource,
  snapshot: DataConnectionSourceSchemaResponse
): DataConnectionSourceSchemaResponse {
  if (snapshot.sourceId !== source.id) {
    throw snapshotError(`Connector schema snapshot source mismatch: expected ${source.id}, received ${snapshot.sourceId}.`);
  }
  const fields = connectorFields(snapshot.fields);
  if (!fields.length) throw snapshotError(`Connector schema snapshot for ${source.id} did not contain valid fields.`);
  const generatedAt = requiredTimestamp(snapshot.generatedAt, "generatedAt");
  const sampledAt = requiredTimestamp(snapshot.sampledAt, "sampledAt");
  const rowCount = snapshot.rowCount === undefined
    ? undefined
    : validRowCount(snapshot.rowCount, "rowCount");
  return {
    ...snapshot,
    ok: true,
    kind: "data_connection_source_schema",
    generatedAt,
    sourceId: source.id,
    sourceName: source.name,
    sampledAt,
    fields,
    ...(rowCount === undefined ? {} : { rowCount }),
    provenance: {
      ...snapshot.provenance,
      provider: "connector_snapshot",
      actionable: true,
      actionability: "actionable_snapshot"
    }
  };
}

function normalizePreviewSnapshot(
  source: DataConnectionSource,
  snapshot: DataConnectionSourcePreviewResponse,
  request: DataConnectionSourcePreviewRequest
): DataConnectionSourcePreviewResponse {
  if (snapshot.sourceId !== source.id) {
    throw snapshotError(`Connector preview snapshot source mismatch: expected ${source.id}, received ${snapshot.sourceId}.`);
  }
  if (request.offset !== undefined && !snapshot.ok) return snapshot;
  // An explicit page must retain its full schema and its reported row boundaries.
  const paged = request.offset !== undefined && snapshot.page !== undefined;
  const fields = paged ? snapshot.fields : connectorFields(snapshot.fields);
  if (paged && fields.some((field) => !validField(field))) {
    throw snapshotError(`Connector preview snapshot for ${source.id} contained invalid fields.`);
  }
  const matchingFields = requestedFieldIndexes(fields, request);
  const selected = paged ? matchingFields : matchingFields.slice(0, 25);
  if (!selected.length) {
    throw snapshotError(`Connector preview snapshot for ${source.id} did not contain the requested fields.`, 422);
  }
  const generatedAt = requiredTimestamp(snapshot.generatedAt, "generatedAt");
  const sampledAt = requiredTimestamp(snapshot.sampledAt, "sampledAt");
  const rowCount = validRowCount(snapshot.rowCount, "rowCount");
  const masked = requiredMasked(snapshot.masked);
  const snapshotRows = requiredRows(snapshot.rows);
  if (paged && snapshotRows.some((row) => row.length !== fields.length)) {
    throw snapshotError(`Connector preview snapshot for ${source.id} contained rows that did not match its schema.`);
  }
  const rows = (paged ? snapshotRows : snapshotRows.slice(0, boundedLimit(request.limit)))
    .map((row) => selected.map(({ index }) => rowCell(row[index])));
  return {
    ...snapshot,
    ok: true,
    kind: "data_connection_source_preview",
    generatedAt,
    sourceId: source.id,
    sourceName: source.name,
    sampledAt,
    fields: selected.map(({ field }) => field),
    rows,
    rowCount,
    masked,
    provenance: {
      ...snapshot.provenance,
      provider: "connector_snapshot",
      actionable: true,
      actionability: "actionable_snapshot"
    }
  };
}

export async function resolveDataConnectionSourceSchema(
  registry: DataConnectionRegistryResponse,
  sourceId: string,
  loadSnapshot?: DataConnectionSourceSchemaSnapshotLoader
): Promise<DataConnectionSourceSchemaResponse | null> {
  const source = sourceOrNull(registry, sourceId);
  if (!source || !loadSnapshot) return null;
  const snapshot = await loadSnapshot(sourceId);
  return snapshot ? normalizeSchemaSnapshot(source, snapshot) : null;
}

export async function resolveDataConnectionSourcePreview(
  registry: DataConnectionRegistryResponse,
  sourceId: string,
  request: DataConnectionSourcePreviewRequest = {},
  loadSnapshot?: DataConnectionSourcePreviewSnapshotLoader
): Promise<DataConnectionSourcePreviewResponse | null> {
  const source = sourceOrNull(registry, sourceId);
  if (!source || !loadSnapshot) return null;
  const snapshot = await loadSnapshot(sourceId, request);
  return snapshot ? normalizePreviewSnapshot(source, snapshot, request) : null;
}
