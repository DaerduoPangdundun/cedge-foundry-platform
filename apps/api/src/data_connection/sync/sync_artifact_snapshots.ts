import { createHash } from "node:crypto";
import type {
  DataConnectionRegistryResponse,
  DataConnectionSchemaField,
  DataConnectionSourcePreviewRequest,
  DataConnectionSourcePreviewResponse,
  DataConnectionSourceSchemaResponse,
  DataConnectionSyncArtifact,
  DataConnectionSyncSnapshot
} from "#shared/data-connection";
import { DATA_CONNECTION_SOURCE_PREVIEW_DEFAULT_LIMIT } from "#shared/data-connection";
import { applyDataConnectionTimestampWithoutTimezone } from "./timestamp_without_timezone.js";

function sourceSyncIds(registry: DataConnectionRegistryResponse, sourceId: string): string[] {
  const source = registry.sources.find((candidate) => candidate.id === sourceId);
  return source?.syncIds ?? registry.syncs.filter((sync) => sync.sourceId === sourceId).map((sync) => sync.id);
}

function syncSourceId(registry: DataConnectionRegistryResponse, syncId: string): string | undefined {
  return registry.syncs.find((sync) => sync.id === syncId)?.sourceId;
}

function syncName(registry: DataConnectionRegistryResponse, syncId: string): string {
  return registry.syncs.find((sync) => sync.id === syncId)?.name ?? syncId;
}

function syncObjectRefs(registry: DataConnectionRegistryResponse, syncId: string): readonly string[] {
  return registry.syncs.find((sync) => sync.id === syncId)?.objectRefs ?? [];
}

function syncAliasIds(syncId: string): Set<string> {
  const aliases = new Set([syncId]);
  for (const segment of syncId.split(":")) {
    if (segment.startsWith("sync-")) aliases.add(segment);
  }
  return aliases;
}

function sourceName(registry: DataConnectionRegistryResponse, sourceId: string): string {
  return registry.sources.find((source) => source.id === sourceId)?.name ?? sourceId;
}

function ontologyDataSources(registry: DataConnectionRegistryResponse, sourceId: string): string[] {
  return registry.sources.find((source) => source.id === sourceId)?.ontologyDataSources ?? [];
}

function validField(field: DataConnectionSchemaField): boolean {
  return Boolean(field.name?.trim()) && Boolean(field.type?.trim()) && Boolean(field.origin?.trim());
}

function pagedPreview(request: DataConnectionSourcePreviewRequest): boolean {
  return request.offset !== undefined || request.expectedSnapshotId !== undefined;
}

function tabularArtifact(artifact: DataConnectionSyncArtifact, paged: boolean): boolean {
  return (artifact.kind === "sample_table" || artifact.kind === "snapshot_table" || artifact.kind === "profile_summary")
    && Boolean(artifact.artifactId)
    && (paged || (Boolean(artifact.fields?.some(validField)) && Boolean(artifact.rows?.length)));
}

function boundedLimit(value: unknown, fallback = DATA_CONNECTION_SOURCE_PREVIEW_DEFAULT_LIMIT): number {
  return Math.max(1, Math.min(1_000, typeof value === "number" && Number.isFinite(value) ? value : fallback));
}

function requestedFieldIndexes(
  fields: DataConnectionSchemaField[],
  request: DataConnectionSourcePreviewRequest
): Array<{ field: DataConnectionSchemaField; index: number }> {
  const requested = new Set((request.fieldNames ?? []).map((field) => field.trim()).filter(Boolean));
  return fields
    .map((field, index) => ({ field, index }))
    .filter(({ field }) => validField(field) && (!requested.size || requested.has(field.name)));
}

function rowCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value) ?? String(value);
}

function candidateArtifacts(
  registry: DataConnectionRegistryResponse,
  sourceId: string,
  snapshots: DataConnectionSyncSnapshot[],
  paged = false
): Array<{ snapshot: DataConnectionSyncSnapshot; artifact: DataConnectionSyncArtifact }> {
  const syncIds = new Set(sourceSyncIds(registry, sourceId));
  return [...snapshots]
    .filter((snapshot) => snapshot.sourceId === sourceId || syncIds.has(snapshot.syncId))
    .sort((left, right) => right.finishedAt.localeCompare(left.finishedAt))
    .flatMap((snapshot) => (snapshot.artifacts ?? [])
      .filter((artifact) => tabularArtifact(artifact, paged))
      .map((artifact) => ({ snapshot, artifact })));
}

function syncCandidateArtifacts(
  registry: DataConnectionRegistryResponse,
  syncId: string,
  snapshots: DataConnectionSyncSnapshot[],
  paged = false
): Array<{ snapshot: DataConnectionSyncSnapshot; artifact: DataConnectionSyncArtifact }> {
  const syncAliases = syncAliasIds(syncId);
  const scoped = [...snapshots]
    .filter((snapshot) => syncAliases.has(snapshot.syncId))
    .sort((left, right) => right.finishedAt.localeCompare(left.finishedAt))
    .flatMap((snapshot) => {
      return (snapshot.artifacts ?? [])
        .filter((artifact) => tabularArtifact(artifact, paged))
        .filter((artifact) => artifactBelongsToSync(registry, syncId, artifact))
        .map((artifact) => ({ snapshot, artifact }));
    });
  return scoped;
}

function artifactExplicitSyncId(artifact: DataConnectionSyncArtifact): string | undefined {
  return artifact.metadata?.syncId?.trim() || undefined;
}

function artifactBelongsToSync(
  registry: DataConnectionRegistryResponse,
  syncId: string,
  artifact: DataConnectionSyncArtifact
): boolean {
  const explicitSyncId = artifactExplicitSyncId(artifact);
  const syncAliases = syncAliasIds(syncId);
  const refs = syncObjectRefs(registry, syncId);
  const artifactRef = artifact.entityRef || artifact.metadata?.objectRef;
  const refMatches = !refs.length || Boolean(artifactRef && refs.includes(artifactRef));
  return Boolean(explicitSyncId && syncAliases.has(explicitSyncId) && refMatches);
}

function artifactMatchesRequest(artifact: DataConnectionSyncArtifact, request: DataConnectionSourcePreviewRequest): boolean {
  const requested = (request.fieldNames ?? []).map((field) => field.trim()).filter(Boolean);
  if (!requested.length) return true;
  const available = new Set((artifact.fields ?? []).map((field) => field.name));
  return requested.every((field) => available.has(field));
}

function snapshotMatchesRequest(snapshot: DataConnectionSyncSnapshot, request: DataConnectionSourcePreviewRequest): boolean {
  return !request.transactionType || snapshot.transactionType === request.transactionType;
}

function artifactPageId(snapshot: DataConnectionSyncSnapshot, artifact: DataConnectionSyncArtifact, view: string): string {
  return `sync-artifact:${createHash("sha256").update(JSON.stringify([
    snapshot.snapshotId, snapshot.contentDigest, artifact.artifactId, view
  ])).digest("hex")}`;
}

function selectRequestedArtifact(
  candidates: Array<{ snapshot: DataConnectionSyncSnapshot; artifact: DataConnectionSyncArtifact }>,
  request: DataConnectionSourcePreviewRequest,
  view = ""
): { snapshot: DataConnectionSyncSnapshot; artifact: DataConnectionSyncArtifact } | null {
  const matching = candidates.filter(({ snapshot }) => snapshotMatchesRequest(snapshot, request));
  if (request.expectedSnapshotId !== undefined) {
    return matching.find(({ snapshot, artifact }) => artifactPageId(snapshot, artifact, view) === request.expectedSnapshotId) ?? null;
  }
  const latest = matching[0];
  const selectable = pagedPreview(request) ? matching.filter(({ snapshot }) => snapshot === latest?.snapshot) : matching;
  return selectable.find(({ artifact }) => artifactMatchesRequest(artifact, request)) ?? latest ?? null;
}

function selectArtifact(
  registry: DataConnectionRegistryResponse,
  sourceId: string,
  snapshots: DataConnectionSyncSnapshot[],
  request: DataConnectionSourcePreviewRequest = {}
): { snapshot: DataConnectionSyncSnapshot; artifact: DataConnectionSyncArtifact } | null {
  return selectRequestedArtifact(candidateArtifacts(registry, sourceId, snapshots, pagedPreview(request)), request);
}

function artifactPreviewData(
  snapshot: DataConnectionSyncSnapshot,
  artifact: DataConnectionSyncArtifact,
  request: DataConnectionSourcePreviewRequest,
  view = ""
): (Pick<DataConnectionSourcePreviewResponse, "fields" | "rows" | "rowCount" | "page"> & { incomplete?: string }) | null {
  const paged = pagedPreview(request);
  const artifactFields = artifact.fields ?? [];
  const selected = requestedFieldIndexes(artifactFields, request);
  const selectedFields = paged ? selected : selected.slice(0, 25);
  const fields = selectedFields.map(({ field }) => field);
  const artifactRows = artifact.rows ?? [];
  const offset = request.offset ?? 0;
  if (paged && (snapshot.status !== "completed" || artifact.kind !== "snapshot_table"
    || !artifact.rows || artifact.rowDataReference || artifact.truncated === true || artifact.rowCount !== artifactRows.length
    || !selected.length || artifactFields.some((field) => !validField(field))
    || !artifactMatchesRequest(artifact, request)
    || !Number.isSafeInteger(offset) || offset < 0 || offset > artifactRows.length
    || (offset > 0 && !request.expectedSnapshotId))) {
    return { fields, rows: [], rowCount: artifact.rowCount ?? artifactRows.length,
      incomplete: `Sync artifact ${artifact.artifactId} cannot prove a complete inline snapshot for this page.` };
  }
  const pageRows = artifactRows.slice(offset, offset + boundedLimit(request.limit));
  if (paged && pageRows.some((row) => row.length !== artifactFields.length)) {
    return { fields, rows: [], rowCount: artifactRows.length,
      incomplete: `Sync artifact ${artifact.artifactId} contains rows that do not match its schema.` };
  }
  const rows = pageRows.map((row) => selectedFields.map(({ index }) => rowCell(row[index])));
  if (!paged) return fields.length && rows.length ? { fields, rows, rowCount: artifact.rowCount ?? rows.length } : null;
  const end = offset + rows.length;
  return {
    fields, rows, rowCount: artifactRows.length,
    page: {
      offset,
      returnedRows: rows.length,
      totalRows: artifactRows.length,
      nextOffset: end < artifactRows.length ? end : null,
      snapshotId: artifactPageId(snapshot, artifact, view)
    }
  };
}

export function sourceSchemaFromSyncArtifacts(
  registry: DataConnectionRegistryResponse,
  sourceId: string,
  snapshots: DataConnectionSyncSnapshot[]
): DataConnectionSourceSchemaResponse | null {
  const selected = selectArtifact(registry, sourceId, snapshots);
  if (!selected) return null;
  const { snapshot, artifact } = selected;
  const fields = (artifact.fields ?? []).filter(validField).slice(0, 100);
  return {
    ok: true,
    kind: "data_connection_source_schema",
    generatedAt: new Date().toISOString(),
    sourceId,
    sourceName: sourceName(registry, sourceId),
    sampledAt: artifact.generatedAt || snapshot.finishedAt,
    fields,
    rowCount: artifact.rowCount ?? artifact.rows?.length,
    provenance: {
      provider: "connector_snapshot",
      actionable: true,
      actionability: "actionable_snapshot",
      snapshotId: snapshot.snapshotId,
      syncIds: [snapshot.syncId],
      ontologyDataSources: ontologyDataSources(registry, sourceId),
      ...securityMarkingsField(
        artifact.security ?? snapshot.security,
        registry.sources.find((source) => source.id === sourceId)?.security,
        sourceId
      ),
      diagnostics: [`Loaded preview schema from sync artifact ${artifact.artifactId}.`]
    }
  };
}

export function syncPreviewFromSyncArtifacts(
  registry: DataConnectionRegistryResponse,
  syncId: string,
  snapshots: DataConnectionSyncSnapshot[],
  request: DataConnectionSourcePreviewRequest = {}
): DataConnectionSourcePreviewResponse | null {
  const configuredSync = registry.syncs.find((sync) => sync.id === syncId || sync.connectorSyncId === syncId);
  const timestampPolicy = configuredSync?.configuration?.timestampWithoutTimezone;
  const view = JSON.stringify([syncId, timestampPolicy?.mode, timestampPolicy?.timezone]);
  const candidates = syncCandidateArtifacts(registry, syncId, snapshots, pagedPreview(request));
  const selected = selectRequestedArtifact(candidates, request, view);
  if (!selected) return null;
  const { snapshot } = selected;
  const artifact = applyDataConnectionTimestampWithoutTimezone(selected.artifact, timestampPolicy);
  const sourceId = snapshot.sourceId || syncSourceId(registry, syncId);
  if (!sourceId) return null;
  const data = artifactPreviewData(snapshot, artifact, request, view);
  if (!data) return null;
  const { incomplete, ...table } = data;
  const candidateCount = candidates.length;
  return {
    ok: !incomplete,
    kind: "data_connection_source_preview",
    generatedAt: new Date().toISOString(),
    sourceId,
    sourceName: syncName(registry, syncId),
    sampledAt: artifact.generatedAt || snapshot.finishedAt,
    ...table,
    masked: true,
    provenance: {
      provider: "connector_snapshot",
      actionable: !incomplete,
      actionability: incomplete ? "non_actionable_registry_projection" : "actionable_snapshot",
      snapshotId: snapshot.snapshotId,
      syncIds: [snapshot.syncId],
      ontologyDataSources: ontologyDataSources(registry, sourceId),
      ...securityMarkingsField(
        artifact.security ?? snapshot.security,
        registry.sources.find((source) => source.id === sourceId)?.security,
        sourceId
      ),
      diagnostics: [
        incomplete ?? `Loaded preview rows from sync artifact ${artifact.artifactId}.`,
        ...(candidateCount > 1 ? [`Sync ${syncId} has ${candidateCount} tabular artifact(s); selected ${artifact.entityRef ?? artifact.artifactId}.`] : [])
      ]
    }
  };
}

export function sourcePreviewFromSyncArtifacts(
  registry: DataConnectionRegistryResponse,
  sourceId: string,
  snapshots: DataConnectionSyncSnapshot[],
  request: DataConnectionSourcePreviewRequest = {}
): DataConnectionSourcePreviewResponse | null {
  const selected = selectArtifact(registry, sourceId, snapshots, request);
  if (!selected) return null;
  const { snapshot, artifact } = selected;
  const data = artifactPreviewData(snapshot, artifact, request);
  if (!data) return null;
  const { incomplete, ...table } = data;
  return {
    ok: !incomplete,
    kind: "data_connection_source_preview",
    generatedAt: new Date().toISOString(),
    sourceId,
    sourceName: sourceName(registry, sourceId),
    sampledAt: artifact.generatedAt || snapshot.finishedAt,
    ...table,
    masked: true,
    provenance: {
      provider: "connector_snapshot",
      actionable: !incomplete,
      actionability: incomplete ? "non_actionable_registry_projection" : "actionable_snapshot",
      snapshotId: snapshot.snapshotId,
      syncIds: [snapshot.syncId],
      ontologyDataSources: ontologyDataSources(registry, sourceId),
      ...securityMarkingsField(
        artifact.security ?? snapshot.security,
        registry.sources.find((source) => source.id === sourceId)?.security,
        sourceId
      ),
      diagnostics: [incomplete ?? `Loaded preview rows from sync artifact ${artifact.artifactId}.`]
    }
  };
}

function securityMarkingsField(
  snapshotSecurity: DataConnectionSyncSnapshot["security"],
  sourceSecurity?: DataConnectionSyncSnapshot["security"],
  sourceId = "unknown"
): { security?: { policyId?: string; markings: string[] } } {
  if (sourceSecurity?.policyId && snapshotSecurity?.policyId && sourceSecurity.policyId !== snapshotSecurity.policyId) {
    throw new Error(`Data Connection source ${sourceId} sync artifact security policy conflicts with its governed Source policy.`);
  }
  if (!sourceSecurity && !snapshotSecurity) return {};
  const policyId = sourceSecurity?.policyId ?? snapshotSecurity?.policyId;
  return {
    security: {
      ...(policyId ? { policyId } : {}),
      markings: [...new Set([
        ...(sourceSecurity?.markings ?? []),
        ...(snapshotSecurity?.markings ?? [])
      ])]
    }
  };
}
