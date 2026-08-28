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

function validTabularArtifact(artifact: DataConnectionSyncArtifact | undefined): artifact is DataConnectionSyncArtifact {
  return (artifact?.kind === "sample_table" || artifact?.kind === "snapshot_table" || artifact?.kind === "profile_summary")
    && Boolean(artifact.artifactId)
    && Boolean(artifact.fields?.some(validField))
    && Boolean(artifact.rows?.length);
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
    .filter(({ field }) => !requested.size || requested.has(field.name))
    .slice(0, 25);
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
  snapshots: DataConnectionSyncSnapshot[]
): Array<{ snapshot: DataConnectionSyncSnapshot; artifact: DataConnectionSyncArtifact }> {
  const syncIds = new Set(sourceSyncIds(registry, sourceId));
  return [...snapshots]
    .filter((snapshot) => snapshot.sourceId === sourceId || syncIds.has(snapshot.syncId))
    .sort((left, right) => right.finishedAt.localeCompare(left.finishedAt))
    .flatMap((snapshot) => (snapshot.artifacts ?? [])
      .filter(validTabularArtifact)
      .map((artifact) => ({ snapshot, artifact })));
}

function syncCandidateArtifacts(
  registry: DataConnectionRegistryResponse,
  syncId: string,
  snapshots: DataConnectionSyncSnapshot[]
): Array<{ snapshot: DataConnectionSyncSnapshot; artifact: DataConnectionSyncArtifact }> {
  const syncAliases = syncAliasIds(syncId);
  const scoped = [...snapshots]
    .filter((snapshot) => syncAliases.has(snapshot.syncId))
    .sort((left, right) => right.finishedAt.localeCompare(left.finishedAt))
    .flatMap((snapshot) => {
      return (snapshot.artifacts ?? [])
        .filter(validTabularArtifact)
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

function selectArtifact(
  registry: DataConnectionRegistryResponse,
  sourceId: string,
  snapshots: DataConnectionSyncSnapshot[],
  request: DataConnectionSourcePreviewRequest = {}
): { snapshot: DataConnectionSyncSnapshot; artifact: DataConnectionSyncArtifact } | null {
  const candidates = candidateArtifacts(registry, sourceId, snapshots)
    .filter(({ snapshot }) => snapshotMatchesRequest(snapshot, request));
  return candidates.find(({ artifact }) => artifactMatchesRequest(artifact, request)) ?? candidates[0] ?? null;
}

function selectSyncArtifact(
  registry: DataConnectionRegistryResponse,
  syncId: string,
  snapshots: DataConnectionSyncSnapshot[],
  request: DataConnectionSourcePreviewRequest = {}
): { snapshot: DataConnectionSyncSnapshot; artifact: DataConnectionSyncArtifact } | null {
  const candidates = syncCandidateArtifacts(registry, syncId, snapshots)
    .filter(({ snapshot }) => snapshotMatchesRequest(snapshot, request));
  return candidates.find(({ artifact }) => artifactMatchesRequest(artifact, request)) ?? candidates[0] ?? null;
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
  const selected = selectSyncArtifact(registry, syncId, snapshots, request);
  if (!selected) return null;
  const { snapshot } = selected;
  const configuredSync = registry.syncs.find((sync) => sync.id === syncId || sync.connectorSyncId === syncId);
  const artifact = applyDataConnectionTimestampWithoutTimezone(
    selected.artifact,
    configuredSync?.configuration?.timestampWithoutTimezone
  );
  const sourceId = snapshot.sourceId || syncSourceId(registry, syncId);
  if (!sourceId) return null;
  const fields = (artifact.fields ?? []).filter(validField);
  const selectedFields = requestedFieldIndexes(fields, request);
  if (!selectedFields.length) return null;
  const rows = (artifact.rows ?? [])
    .slice(0, boundedLimit(request.limit))
    .map((row) => selectedFields.map(({ index }) => rowCell(row[index])));
  if (!rows.length) return null;
  const candidateCount = syncCandidateArtifacts(registry, syncId, snapshots).length;
  return {
    ok: true,
    kind: "data_connection_source_preview",
    generatedAt: new Date().toISOString(),
    sourceId,
    sourceName: syncName(registry, syncId),
    sampledAt: artifact.generatedAt || snapshot.finishedAt,
    fields: selectedFields.map(({ field }) => field),
    rows,
    rowCount: artifact.rowCount ?? rows.length,
    masked: true,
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
      diagnostics: [
        `Loaded preview rows from sync artifact ${artifact.artifactId}.`,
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
  const fields = (artifact.fields ?? []).filter(validField);
  const selectedFields = requestedFieldIndexes(fields, request);
  if (!selectedFields.length) return null;
  const rows = (artifact.rows ?? [])
    .slice(0, boundedLimit(request.limit))
    .map((row) => selectedFields.map(({ index }) => rowCell(row[index])));
  if (!rows.length) return null;
  return {
    ok: true,
    kind: "data_connection_source_preview",
    generatedAt: new Date().toISOString(),
    sourceId,
    sourceName: sourceName(registry, sourceId),
    sampledAt: artifact.generatedAt || snapshot.finishedAt,
    fields: selectedFields.map(({ field }) => field),
    rows,
    rowCount: artifact.rowCount ?? rows.length,
    masked: true,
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
      diagnostics: [`Loaded preview rows from sync artifact ${artifact.artifactId}.`]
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
