import { createHash } from "node:crypto";
import type pg from "pg";
import type { DataConnectionMirrorGenerationSummary } from "../../platform_persistence_extensions.js";
import type { DataConnectionMirroredDatasetRowEventRecord } from "#shared/data-connection";
import { stableJson } from "../platform_persistence_postgres_model.js";
import { mirrorGenerationDeleteSchema } from "../../platform_dataset_kernel_mirror_generation_row_writer.js";

// Read each proof by its unique key before checking ownership. Filtering by run inside
// the lookup can cause PostgreSQL to rescan an entire generation for every event.
export const DELETE_STAGED_MIRROR_ROW_EVENT_PROOFS_SQL = `with deletable_proofs as materialized (
  select proof.tableoid, proof.ctid
  from platform_data_connection_mirror_generation_events events
  cross join lateral (
    select proofs.tableoid, proofs.ctid, proofs.payload_source_provider, proofs.payload_transaction_id, proofs.payload
    from platform_dataset_kernel_primitives proofs
    where proofs.organization_id = $1 and proofs.space_id = $2 and proofs.namespace = $3
      and proofs.primitive_type = 'platform_storage_kernel.primitive.row_event'
      and proofs.primitive_id = 'platform_storage_kernel.primitive.row_event:' || events.event_id
    limit 1
  ) proof
  where events.organization_id = $1 and events.space_id = $2 and events.namespace = $3
    and events.mirror_id = $4 and events.generation_id = $5
    and proof.payload_source_provider = 'data_connection_mirror'
    and proof.payload_transaction_id = events.run_id
    and proof.payload #>> '{dataConnectionRowEventReference,kind}' = 'platform_dataset_kernel_data_connection_row_event_reference'
    and (coalesce(proof.payload #>> '{dataConnectionRowEventReference,namespace}', $3),
         proof.payload #>> '{dataConnectionRowEventReference,eventId}', proof.payload ->> 'eventId',
         proof.payload ->> 'rowId', proof.payload ->> 'operation', proof.payload ->> 'contentDigest',
         proof.payload #>> '{source,mirrorId}', proof.payload #>> '{source,sourceId}') =
        (events.namespace, events.event_id, events.event_id, events.row_id, events.operation, events.content_digest,
         events.mirror_id, events.source_id)
    and not exists (
      select 1 from platform_data_connection_mirror_generations retained
      where (retained.organization_id, retained.space_id, retained.namespace, retained.mirror_id) =
            (events.organization_id, events.space_id, events.namespace, events.mirror_id)
        and retained.generation_id <> events.generation_id
        and exists (
          select 1 from platform_data_connection_mirror_generation_events retained_event
          where (retained_event.organization_id, retained_event.space_id, retained_event.namespace,
                 retained_event.mirror_id, retained_event.generation_id, retained_event.event_id) =
                (retained.organization_id, retained.space_id, retained.namespace,
                 retained.mirror_id, retained.generation_id, events.event_id)
        )
    )
), deleted_proofs as (
  delete from platform_dataset_kernel_primitives proofs
  using deletable_proofs proof
  where proofs.tableoid = proof.tableoid and proofs.ctid = proof.ctid
  returning 1
)
update platform_record_summary summary
set records = greatest(0, summary.records - removed.total), refreshed_at = now()
from (select count(*) as total from deleted_proofs) removed
where summary.organization_id = $1 and summary.space_id = $2 and summary.namespace = $3
  and summary.area = 'dataset-kernel'
  and summary.record_type = 'platform_storage_kernel.primitive.row_event'
  and removed.total > 0`;

export type SealableMirrorGeneration = pg.QueryResultRow & {
  status: "staging" | "sealed";
  expected_row_count: string;
  staged_row_count: string;
  publish_event_count: string;
  active_view_content_digest: string | null;
  row_event_record_ids_digest: string | null;
};

export function canonicalMirrorGenerationDigest(value: unknown): string {
  return createHash("sha256").update(stableJson(canonicalValue(value))).digest("hex");
}

export function mirrorGenerationDeleteEvent(
  row: pg.QueryResultRow, runId: string, deletedAt: string,
  publicationSchema?: Parameters<typeof mirrorGenerationDeleteSchema>[1]
): DataConnectionMirroredDatasetRowEventRecord {
  const contentDigest = canonicalMirrorGenerationDigest({ operation: "delete", rowId: row.row_id, priorContentDigest: row.content_digest });
  const eventDigest = canonicalMirrorGenerationDigest(`${runId}:${row.row_id}:delete:${row.content_digest}`);
  return {
    eventId: `mirrored-row-event:${eventDigest.slice(0, 32)}`,
    rowId: String(row.row_id),
    mirrorId: String(row.mirror_id),
    runId,
    ...(row.project_id ? { projectId: String(row.project_id) } : {}),
    ...(row.resource_id ? { resourceId: String(row.resource_id) } : {}),
    ...(row.resource_type ? { resourceType: String(row.resource_type) } : {}),
    sourceId: String(row.source_id),
    ...(row.source_instance_id ? { sourceInstanceId: String(row.source_instance_id) } : {}),
    sourcePrimaryKey: String(row.source_primary_key),
    operation: "delete",
    ...(row.target_dataset_id ? { targetDatasetId: String(row.target_dataset_id) } : {}),
    ...(row.target_object_type_id ? { targetObjectTypeId: String(row.target_object_type_id) } : {}),
    ...mirrorGenerationDeleteSchema({
      runId: row.last_run_id,
      ...(row.schema_version ? { schemaVersion: String(row.schema_version) } : {}),
      ...(row.schema_digest ? { schemaDigest: String(row.schema_digest) } : {}),
      provenance: row.provenance
    }, publicationSchema),
    contentDigest,
    payload: {},
    committedAt: deletedAt,
    ingestedAt: deletedAt,
    deletedAt,
    ...(row.security ? { security: row.security } : {}),
    diagnostics: [...(row.diagnostics ?? []), "Row deleted because it was absent from the latest SNAPSHOT generation."]
  };
}

export function mirrorGenerationConflict(message: string): Error {
  const error = new Error(message);
  (error as Error & { status?: number }).status = 409;
  return error;
}

function canonicalValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalValue);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, entry]) => [key, canonicalValue(entry)])
  );
}

export function mirrorGenerationSummary(row: pg.QueryResultRow): DataConnectionMirrorGenerationSummary {
  return {
    generationId: String(row.generation_id),
    ...(row.base_generation_id ? { baseGenerationId: String(row.base_generation_id) } : {}),
    expectedRowCount: Number(row.expected_row_count),
    stagedRowCount: Number(row.staged_row_count),
    publishEventCount: Number(row.publish_event_count),
    status: row.status,
    ...(row.artifact_sha256 ? { artifactSha256: String(row.artifact_sha256) } : {}),
    ...(row.artifact_size_bytes !== null ? { artifactSizeBytes: Number(row.artifact_size_bytes) } : {}),
    ...(row.active_view_content_digest ? { activeViewContentDigest: String(row.active_view_content_digest) } : {}),
    ...(row.row_event_record_ids_digest ? { rowEventRecordIdsDigest: String(row.row_event_record_ids_digest) } : {})
  };
}
