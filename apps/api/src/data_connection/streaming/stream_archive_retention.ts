import type { PlatformBlobStore } from "../../core/persistence/platform_blob_store.js";
import type { PostgresTenantClient } from "../../core/persistence/postgres/platform_persistence_postgres_tenant.js";

export const DATA_CONNECTION_STREAM_ARCHIVE_RETENTION_DAYS = 395;
export const DATA_CONNECTION_STREAM_ARCHIVE_RETENTION_LIMIT = 100;

export interface DataConnectionStreamArchiveRetentionScope {
  organizationId: string;
  spaceId: string;
  namespace: string;
}

export interface DataConnectionStreamArchiveRetentionCandidate {
  archiveId: string;
  blobRef: string;
  sha256: string;
  sizeBytes: number;
  lastReceivedAt: string;
}

export interface DataConnectionStreamArchiveRetentionResult {
  archiveId: string;
  state: "retired" | "already_retired" | "still_referenced" | "legacy_collection_preserved";
  blobDeleted: boolean;
  manifestDeleted: boolean;
}

export async function planDataConnectionStreamArchiveRetention(
  client: PostgresTenantClient,
  scope: DataConnectionStreamArchiveRetentionScope,
  cutoffAt: string,
  limit = DATA_CONNECTION_STREAM_ARCHIVE_RETENTION_LIMIT
): Promise<DataConnectionStreamArchiveRetentionCandidate[]> {
  const boundedLimit = Math.max(1, Math.min(1_000, Math.floor(limit)));
  const result = await client.query<{
    archive_id: string;
    blob_ref: string;
    sha256: string;
    size_bytes: string | number;
    last_received_at: string | Date;
  }>(
    `select archive.archive_id, archive.blob_ref, archive.sha256,
            archive.size_bytes, archive.last_received_at
       from platform_data_connection_stream_archives archive
      where archive.organization_id = $1
        and archive.space_id = $2
        and archive.namespace = $3
        and archive.last_received_at < $4::timestamptz
        and not exists (
          select 1
            from platform_data_connection_stream_records record
           where record.organization_id = archive.organization_id
             and record.space_id = archive.space_id
             and record.namespace = archive.namespace
             and record.archive_id = archive.archive_id
        )
      order by archive.last_received_at asc, archive.archive_id asc
      limit $5`,
    [scope.organizationId, scope.spaceId, scope.namespace, cutoffAt, boundedLimit]
  );
  return result.rows.map((row) => ({
    archiveId: String(row.archive_id),
    blobRef: String(row.blob_ref),
    sha256: String(row.sha256),
    sizeBytes: Number(row.size_bytes),
    lastReceivedAt: new Date(row.last_received_at).toISOString()
  }));
}

export async function retireDataConnectionStreamArchive(
  client: PostgresTenantClient,
  blobStore: PlatformBlobStore,
  scope: DataConnectionStreamArchiveRetentionScope,
  candidate: DataConnectionStreamArchiveRetentionCandidate,
  expectedBlobNamespace: string,
  expectedCollection: string
): Promise<DataConnectionStreamArchiveRetentionResult> {
  await client.query("begin");
  try {
    await client.query(
      "select set_config('lock_timeout', '5s', true), set_config('statement_timeout', '30s', true), set_config('idle_in_transaction_session_timeout', '120s', true)"
    );
    const locked = await client.query<{
      archive_id: string;
      blob_ref: string;
      sha256: string;
      size_bytes: string | number;
    }>(
      `select archive.archive_id, archive.blob_ref, archive.sha256, archive.size_bytes
         from platform_data_connection_stream_archives archive
        where archive.organization_id = $1
          and archive.space_id = $2
          and archive.namespace = $3
          and archive.archive_id = $4
          and archive.blob_ref = $5
          and archive.sha256 = $6
          and archive.size_bytes = $7
        for update`,
      [
        scope.organizationId,
        scope.spaceId,
        scope.namespace,
        candidate.archiveId,
        candidate.blobRef,
        candidate.sha256,
        candidate.sizeBytes
      ]
    );
    if (!locked.rowCount) {
      await client.query("rollback");
      return {
        archiveId: candidate.archiveId,
        state: "already_retired",
        blobDeleted: false,
        manifestDeleted: false
      };
    }
    if (!platformBlobRefBelongsToCollection(candidate.blobRef, expectedBlobNamespace, expectedCollection)) {
      await client.query("rollback");
      return {
        archiveId: candidate.archiveId,
        state: "legacy_collection_preserved",
        blobDeleted: false,
        manifestDeleted: false
      };
    }
    const references = await client.query(
      `select 1
         from platform_data_connection_stream_records
        where organization_id = $1 and space_id = $2 and namespace = $3 and archive_id = $4
        limit 1`,
      [scope.organizationId, scope.spaceId, scope.namespace, candidate.archiveId]
    );
    if (references.rowCount) {
      await client.query("rollback");
      return {
        archiveId: candidate.archiveId,
        state: "still_referenced",
        blobDeleted: false,
        manifestDeleted: false
      };
    }

    const blobDeleted = await blobStore.delete(candidate.blobRef);
    const deleted = await client.query(
      `delete from platform_data_connection_stream_archives archive
        where archive.organization_id = $1
          and archive.space_id = $2
          and archive.namespace = $3
          and archive.archive_id = $4
          and archive.blob_ref = $5
          and archive.sha256 = $6
          and archive.size_bytes = $7
          and not exists (
            select 1 from platform_data_connection_stream_records record
             where record.organization_id = archive.organization_id
               and record.space_id = archive.space_id
               and record.namespace = archive.namespace
               and record.archive_id = archive.archive_id
          )`,
      [
        scope.organizationId,
        scope.spaceId,
        scope.namespace,
        candidate.archiveId,
        candidate.blobRef,
        candidate.sha256,
        candidate.sizeBytes
      ]
    );
    if (deleted.rowCount !== 1) {
      throw new Error(`stream archive changed while being retired: ${candidate.archiveId}`);
    }
    await client.query("commit");
    return {
      archiveId: candidate.archiveId,
      state: "retired",
      blobDeleted,
      manifestDeleted: true
    };
  } catch (error) {
    try {
      await client.query("rollback");
    } catch {
      // The original failure is the useful maintenance signal.
    }
    throw error;
  }
}

export function platformBlobRefBelongsToCollection(
  blobRef: string,
  blobNamespace: string,
  collection: string
): boolean {
  return ["local", "s3", "oss"].some((scheme) =>
    blobRef.startsWith(`${scheme}://platform-blobs/${blobNamespace}/${collection}/`)
  );
}
