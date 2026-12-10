import type pg from "pg";
import type {
  DataConnectionMirroredDatasetRowEventRecord,
  DataConnectionMirroredDatasetRowRecord,
  DataConnectionSyncSnapshot
} from "#shared/data-connection";
import { mirrorArtifactRowIdentity } from "../../../../data_connection/sync/mirror_projection_artifact_row.js";
import { stableDigest } from "../../../../data_connection/sync/mirror_projection_digest.js";
import type { DataConnectionLegacyImportedRowEventScope } from "../../platform_persistence_extensions.js";
import { iso } from "../platform_persistence_postgres_model.js";
import { withPostgresTenantReadSnapshot } from "../platform_persistence_postgres_tenant.js";
import {
  DATA_CONNECTION_SYNC_RUN_EXECUTION_KIND,
  DATA_CONNECTION_SYNC_SNAPSHOT_EXECUTION_KIND,
  dataConnectionSyncRunExecutionId,
  dataConnectionSyncSnapshotExecutionId
} from "./platform_persistence_postgres_data_connection_executions.js";

const legacyMirrorEventReadTimeoutMs = 5_000;

export async function readPostgresLegacyImportedMirrorRowEvents(
  pool: pg.Pool,
  namespace: string,
  scope: DataConnectionLegacyImportedRowEventScope
): Promise<DataConnectionMirroredDatasetRowEventRecord[]> {
  if (!scope.eventIds.length) return [];
  return withPostgresTenantReadSnapshot(pool, scope, legacyMirrorEventReadTimeoutMs, async client => {
    const { rows } = await client.query(`select
      imported.row_id, imported.mirror_id, imported.project_id, imported.resource_id, imported.resource_type,
      imported.source_id, imported.source_instance_id, imported.source_primary_key, imported.target_dataset_id,
      imported.target_object_type_id, imported.schema_version, imported.schema_digest, imported.content_digest,
      imported.row_payload, imported.search_text, imported.latest_event_id, imported.last_run_id,
      imported.first_seen_at, imported.updated_at, imported.security, imported.diagnostics, true as active,
      coalesce(imported.provenance, to_jsonb(generation) -> 'row_provenance_default') as provenance
      from platform_data_connection_mirror_generation_rows imported
      join platform_data_connection_mirror_generations generation
        using (organization_id, space_id, namespace, mirror_id, generation_id)
      where (imported.organization_id, imported.space_id, imported.namespace, imported.mirror_id) = ($1,$2,$3,$4)
        and imported.generation_id = 'legacy-import:' || md5(concat_ws(chr(31), $1::text, $2::text, $3::text, $4::text))
        and generation.status in ('published', 'retired')
        and imported.latest_event_id = any($5::text[])
        and jsonb_typeof(imported.row_payload) = 'object'
        and imported.row_digest = encode(sha256(convert_to(
          jsonb_build_array(imported.row_id, imported.content_digest, imported.security)::text, 'UTF8')), 'hex')
        and not exists (
          select 1 from platform_data_connection_mirror_generation_events journal
          join platform_data_connection_mirror_generations owner
            using (organization_id, space_id, namespace, mirror_id, generation_id)
          where (journal.organization_id, journal.space_id, journal.namespace, journal.mirror_id, journal.event_id) =
                (imported.organization_id, imported.space_id, imported.namespace, imported.mirror_id, imported.latest_event_id)
            and owner.status in ('published', 'retired')
        )`, [scope.organizationId, scope.spaceId, namespace, scope.mirrorId, scope.eventIds]);
    if (!rows.length) return [];

    const rowsByRun = new Map<string, Map<string, DataConnectionMirroredDatasetRowRecord>>();
    for (const row of rows.map(mirroredDatasetRowFromResultRow)) {
      const candidates = rowsByRun.get(row.lastRunId) ?? new Map();
      candidates.set(row.latestEventId, row);
      rowsByRun.set(row.lastRunId, candidates);
    }
    const captures = await client.query<{ snapshot: DataConnectionSyncSnapshot }>(`select snapshot.body as snapshot
      from platform_executions run
      join platform_execution_records snapshot
        on (snapshot.organization_id, snapshot.space_id, snapshot.namespace, snapshot.execution_id) =
           (run.organization_id, run.space_id, run.namespace, $7 || (run.metadata ->> 'snapshotId'))
      where (run.organization_id, run.space_id, run.namespace) = ($1,$2,$3)
        and run.execution_id = any($4::text[])
        and run.kind_id = $5 and run.status = 'completed'
        and snapshot.kind_id = $6 and snapshot.status = 'completed'
        and jsonb_typeof(snapshot.body) = 'object'`, [
      scope.organizationId, scope.spaceId, namespace,
      [...rowsByRun.keys()].map(dataConnectionSyncRunExecutionId),
      DATA_CONNECTION_SYNC_RUN_EXECUTION_KIND, DATA_CONNECTION_SYNC_SNAPSHOT_EXECUTION_KIND,
      dataConnectionSyncSnapshotExecutionId("")
    ]);
    return captures.rows.flatMap(({ snapshot }) =>
      recoverMirrorEventsFromSnapshot(snapshot, scope.mirrorId, rowsByRun.get(snapshot.runId)));
  });
}

function recoverMirrorEventsFromSnapshot(
  snapshot: DataConnectionSyncSnapshot,
  mirrorId: string,
  candidates: ReadonlyMap<string, DataConnectionMirroredDatasetRowRecord> | undefined
): DataConnectionMirroredDatasetRowEventRecord[] {
  if (!candidates?.size || snapshot.status !== "completed" || !Array.isArray(snapshot.artifacts)) return [];
  const recovered = new Map<string, DataConnectionMirroredDatasetRowEventRecord>();
  for (const artifact of snapshot.artifacts) {
    if (!artifact || artifact.rowDataReference || artifact.truncated || !Array.isArray(artifact.rows)
      || (artifact.rowCount !== undefined && artifact.rowCount !== artifact.rows.length)
      || typeof artifact.artifactId !== "string"
      || (artifact.fields && (!Array.isArray(artifact.fields) || artifact.fields.some(field =>
        typeof field?.name !== "string" || typeof field.type !== "string")))) continue;
    for (const [rowIndex, cells] of artifact.rows.entries()) {
      if (!Array.isArray(cells) || cells.some(cell => typeof cell !== "string")
        || artifact.changeOperations?.[rowIndex] === "delete") continue;
      const explicitRowKey = artifact.rowKeys?.[rowIndex];
      if (explicitRowKey !== undefined && typeof explicitRowKey !== "string") continue;
      const identity = mirrorArtifactRowIdentity({
        artifact, mirrorId, runId: snapshot.runId, row: cells, rowIndex, explicitRowKey
      });
      const row = candidates.get(identity.eventId);
      if (!row || recovered.has(identity.eventId) || identity.rowId !== row.rowId
        || identity.sourcePrimaryKey !== row.sourcePrimaryKey || identity.contentDigest !== row.contentDigest
        || stableDigest(identity.payload) !== stableDigest(row.payload) || !snapshotMatchesImportedRow(snapshot, row)) continue;
      recovered.set(identity.eventId, {
        eventId: identity.eventId,
        rowId: row.rowId,
        mirrorId: row.mirrorId,
        runId: row.lastRunId,
        ...(row.projectId ? { projectId: row.projectId } : {}),
        ...(row.resourceId ? { resourceId: row.resourceId } : {}),
        ...(row.resourceType ? { resourceType: row.resourceType } : {}),
        sourceId: row.sourceId,
        ...(row.sourceInstanceId ? { sourceInstanceId: row.sourceInstanceId } : {}),
        sourcePrimaryKey: row.sourcePrimaryKey,
        operation: "upsert",
        ...(row.targetDatasetId ? { targetDatasetId: row.targetDatasetId } : {}),
        ...(row.targetObjectTypeId ? { targetObjectTypeId: row.targetObjectTypeId } : {}),
        ...(row.schemaVersion ? { schemaVersion: row.schemaVersion } : {}),
        ...(row.schemaDigest ? { schemaDigest: row.schemaDigest } : {}),
        contentDigest: row.contentDigest,
        payload: identity.payload,
        ...(row.searchText !== undefined ? { searchText: row.searchText } : {}),
        committedAt: snapshot.finishedAt,
        ingestedAt: snapshot.finishedAt,
        ...(row.security ? { security: row.security } : {}),
        diagnostics: row.diagnostics,
        provenance: row.provenance
      });
    }
  }
  return [...recovered.values()];
}

function snapshotMatchesImportedRow(snapshot: DataConnectionSyncSnapshot, row: DataConnectionMirroredDatasetRowRecord): boolean {
  // The source capture may have no target resource. The imported row retains the target and the compact proof verifies it.
  return snapshot.runId === row.lastRunId
    && snapshot.sourceId === row.sourceId
    && snapshot.sourceInstanceId === row.sourceInstanceId
    && snapshot.projectId === row.projectId
    && (!snapshot.resourceId || snapshot.resourceId === row.resourceId)
    && (!snapshot.resourceType || snapshot.resourceType === row.resourceType)
    && snapshot.schemaDigest === row.schemaDigest
    && Date.parse(snapshot.finishedAt) === Date.parse(row.updatedAt)
    && stableDigest(snapshot.security ?? null) === stableDigest(row.security ?? null)
    && row.provenance?.provider === "source_mirror"
    && typeof row.provenance.sourceSystem === "string"
    && Array.isArray(row.diagnostics) && row.diagnostics.every(diagnostic => typeof diagnostic === "string");
}

export function mirroredDatasetRowFromResultRow(row: pg.QueryResultRow): DataConnectionMirroredDatasetRowRecord {
  return {
    rowId: String(row.row_id),
    mirrorId: String(row.mirror_id),
    ...(row.project_id ? { projectId: String(row.project_id) } : {}),
    ...(row.resource_id ? { resourceId: String(row.resource_id) } : {}),
    ...(row.resource_type ? { resourceType: String(row.resource_type) } : {}),
    sourceId: String(row.source_id),
    ...(row.source_instance_id ? { sourceInstanceId: String(row.source_instance_id) } : {}),
    sourcePrimaryKey: String(row.source_primary_key),
    ...(row.target_dataset_id ? { targetDatasetId: String(row.target_dataset_id) } : {}),
    ...(row.target_object_type_id ? { targetObjectTypeId: String(row.target_object_type_id) } : {}),
    ...(row.schema_version ? { schemaVersion: String(row.schema_version) } : {}),
    ...(row.schema_digest ? { schemaDigest: String(row.schema_digest) } : {}),
    contentDigest: String(row.content_digest),
    payload: (row.row_payload ?? {}) as Record<string, unknown>,
    ...(row.search_text !== null && row.search_text !== undefined
      ? { searchText: String(row.search_text) }
      : {}),
    latestEventId: String(row.latest_event_id),
    lastRunId: String(row.last_run_id),
    active: Boolean(row.active),
    firstSeenAt: iso(row.first_seen_at),
    updatedAt: iso(row.updated_at),
    ...(row.deleted_at ? { deletedAt: iso(row.deleted_at) } : {}),
    ...(row.security
      ? { security: row.security as NonNullable<DataConnectionMirroredDatasetRowRecord["security"]> }
      : {}),
    diagnostics: (row.diagnostics ?? []) as string[],
    provenance: row.provenance as DataConnectionMirroredDatasetRowRecord["provenance"]
  };
}
