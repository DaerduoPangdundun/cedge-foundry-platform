import type pg from "pg";
import { PLATFORM_FREE_APPLICATION_RESOURCE_TYPE } from "#shared/applications";
import type {
  PlatformProjectResourceFileStorageManifest,
  PlatformProjectResourceFileStorageRead
} from "../../../../platform/projects/files/platform_project_resource_file_persistence.js";
import { MAX_PROJECT_RESOURCE_FILE_SHARED_CONTENT_BYTES } from "../../../../platform/projects/files/platform_project_resource_file_persistence.js";
import { PlatformProjectError } from "../../../../platform/projects/model/platform_project_errors.js";
import type { PlatformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { platformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { iso } from "../platform_persistence_postgres_model.js";
import { queryPostgresTenant } from "../platform_persistence_postgres_tenant.js";

const isNotStagedSnapshot = `tx.payload ->> 'source' is distinct from 'project-resource-files.stage'`;

// A committed candidate is an independent snapshot. Official Free App targets
// resolve from official writes, while an explicitly selected candidate stays readable.
export const POSTGRES_PROJECT_FILE_HISTORY_TARGET_COLUMNS = `(${isNotStagedSnapshot} and exists (
  select 1 from platform_resources resource
  where (resource.organization_id, resource.space_id, resource.namespace, resource.project_id) = ($1, $2, $3, $4)
    and resource.resource_id = 'project-resource/' || $4 || '/' || $5
    and resource.kind_id = 'platform.project-resource'
    and resource.body ->> 'resourceType' = '${PLATFORM_FREE_APPLICATION_RESOURCE_TYPE}'
)) as exclude_staged_snapshots`;

export const POSTGRES_PROJECT_FILE_HISTORY_MATCH = `(not target.exclude_staged_snapshots or ${isNotStagedSnapshot})`;

// Preserve the reconstruction interval for pinned branches and retained Pipeline receipts.
export const POSTGRES_PROTECTED_PROJECT_FILE_TRANSACTIONS_CTE = `with pipeline_receipts as (
  select receipt.transaction_id, coalesce(receipt.payload, blob.payload) ->> 'previousTransactionId' as previous_transaction_id
  from platform_transactions receipt
  left join platform_transaction_payload_blobs blob
    using (organization_id, space_id, namespace, payload_digest)
  where (receipt.organization_id, receipt.space_id, receipt.namespace) = ($1, $2, $3)
    and receipt.area = 'pipeline-dataset-outputs' and receipt.stream = $8
), pipeline_targets as (
  select transaction_id from pipeline_receipts
  union
  select previous_transaction_id from pipeline_receipts where previous_transaction_id is not null
), protected_targets as (
  select branch.transaction_id, branch.transaction_committed_at, ${POSTGRES_PROJECT_FILE_HISTORY_TARGET_COLUMNS},
         false as pipeline_receipt
  from platform_project_resource_file_branches branch
  join platform_project_resource_file_transactions tx
    on (tx.organization_id, tx.space_id, tx.namespace, tx.project_id, tx.resource_id, tx.transaction_id, tx.committed_at) =
       (branch.organization_id, branch.space_id, branch.namespace, branch.project_id, branch.resource_id,
        branch.transaction_id, branch.transaction_committed_at)
  where branch.organization_id = $1
    and branch.space_id = $2
    and branch.namespace = $3
    and branch.project_id = $4
    and branch.resource_id = $5
    and branch.branch_name <> $7
    and branch.transaction_id is not null
    and branch.transaction_committed_at is not null
  union
  select tx.transaction_id, tx.committed_at, false, true
  from pipeline_targets target
  join platform_project_resource_file_transactions tx
    on (tx.organization_id, tx.space_id, tx.namespace, tx.project_id, tx.resource_id) = ($1, $2, $3, $4, $5)
    and tx.transaction_id = target.transaction_id and tx.status = 'committed'
), protected_windows as (
  select target.transaction_id as target_transaction_id,
         target.transaction_committed_at as target_committed_at,
         reset.transaction_id as reset_transaction_id,
         reset.committed_at as reset_committed_at
  from protected_targets target
  left join lateral (
    select tx.transaction_id, tx.committed_at
    from platform_project_resource_file_transactions tx
    where tx.organization_id = $1
      and tx.space_id = $2
      and tx.namespace = $3
      and tx.project_id = $4
      and tx.resource_id = $5
      and tx.status = 'committed'
      and tx.transaction_type in ('SNAPSHOT', 'DELETE')
      and ${POSTGRES_PROJECT_FILE_HISTORY_MATCH}
      and (tx.committed_at, tx.transaction_id) <=
          (target.transaction_committed_at, target.transaction_id)
    order by tx.committed_at desc, tx.transaction_id desc
    limit 1
  ) reset on true
  where reset.transaction_id is not null or target.exclude_staged_snapshots or target.pipeline_receipt
), protected_transactions as (
  select distinct tx.transaction_id, tx.committed_at
  from protected_windows bounds
  join platform_project_resource_file_transactions tx
    on tx.organization_id = $1
   and tx.space_id = $2
   and tx.namespace = $3
   and tx.project_id = $4
   and tx.resource_id = $5
   and (bounds.reset_transaction_id is null or
        (tx.committed_at, tx.transaction_id) >= (bounds.reset_committed_at, bounds.reset_transaction_id))
   and (tx.committed_at, tx.transaction_id) <=
       (bounds.target_committed_at, bounds.target_transaction_id)
)`;

export const POSTGRES_PROJECT_RESOURCE_FILE_CONTENTS_JOIN = `left join public.platform_project_resource_file_contents contents
  on contents.organization_id = stored_file.organization_id
 and contents.space_id = stored_file.space_id
 and contents.namespace = stored_file.namespace
 and contents.project_id = stored_file.project_id
 and contents.resource_id = stored_file.resource_id
 and contents.sha256 = stored_file.shared_content_sha256
 and contents.sha256 = stored_file.sha256
 and stored_file.storage_kind = 'postgres-bytea'
 and stored_file.blob_ref is null
 and not (stored_file.blob_metadata ? 'inlineContentBase64')
 and stored_file.size_bytes between 0 and ${MAX_PROJECT_RESOURCE_FILE_SHARED_CONTENT_BYTES}
 and octet_length(contents.content) = stored_file.size_bytes`;

export function postgresProjectResourceFileSharedContentFromRow(row: pg.QueryResultRow): Buffer | undefined {
  if (row.shared_content_sha256 == null) return undefined;
  const content = row.shared_content;
  if (row.storage_kind !== "postgres-bytea" || row.shared_content_sha256 !== row.sha256
    || !Buffer.isBuffer(content) || content.byteLength > MAX_PROJECT_RESOURCE_FILE_SHARED_CONTENT_BYTES
    || content.byteLength !== Number(row.size_bytes)) {
    throw new PlatformProjectError("resource file integrity check failed", 500);
  }
  return content;
}

function storageManifest(row: pg.QueryResultRow): PlatformProjectResourceFileStorageManifest {
  const storageKind = row.storage_kind === "blob-ref" ? "blob-ref" : "postgres-bytea";
  return {
    projectId: String(row.project_id),
    resourceId: String(row.resource_id),
    fileId: String(row.file_id),
    fileName: String(row.file_name),
    ...(row.mime_type ? { mimeType: String(row.mime_type) } : {}),
    sizeBytes: Number(row.size_bytes),
    sha256: String(row.sha256),
    storage: {
      kind: storageKind,
      ...(row.blob_ref ? { blobRef: String(row.blob_ref) } : {}),
      ...(row.blob_metadata ? { metadata: row.blob_metadata as Record<string, unknown> } : {})
    },
    createdAt: iso(row.created_at),
    createdBy: String(row.created_by)
  };
}

export async function readPostgresProjectResourceFileStorageAtTransaction(input: {
  pool: pg.Pool;
  namespace: string;
  projectId: string;
  resourceId: string;
  transactionId: string;
  fileId: string;
  tenantScope?: PlatformTenantScope;
  includeSharedContent?: boolean;
}): Promise<PlatformProjectResourceFileStorageRead | null> {
  const tenant = platformTenantScope(input.tenantScope);
  const result = await queryPostgresTenant(
    input.pool,
    tenant,
    `with target_transaction as (
       select tx.committed_at, tx.transaction_id, ${POSTGRES_PROJECT_FILE_HISTORY_TARGET_COLUMNS}
       from platform_project_resource_file_transactions tx
       where tx.organization_id = $1 and tx.space_id = $2 and tx.namespace = $3
         and tx.project_id = $4 and tx.resource_id = $5 and tx.transaction_id = $6
         and tx.status = 'committed'
       order by tx.committed_at desc, tx.transaction_id desc
       limit 1
     ), reset_transaction as (
       select tx.committed_at, tx.transaction_id
       from platform_project_resource_file_transactions tx
       cross join target_transaction target
       where tx.organization_id = $1 and tx.space_id = $2 and tx.namespace = $3
         and tx.project_id = $4 and tx.resource_id = $5 and tx.status = 'committed'
         and tx.transaction_type in ('SNAPSHOT', 'DELETE')
         and ${POSTGRES_PROJECT_FILE_HISTORY_MATCH}
         and (tx.committed_at, tx.transaction_id) <= (target.committed_at, target.transaction_id)
       order by tx.committed_at desc, tx.transaction_id desc
       limit 1
     ), resolved_manifest as (
       select manifest.organization_id, manifest.space_id, manifest.namespace, manifest.project_id,
              manifest.resource_id, manifest.file_id, manifest.file_name, manifest.mime_type,
              manifest.size_bytes, manifest.sha256, manifest.storage_kind, manifest.shared_content_sha256,
              manifest.blob_ref, manifest.blob_metadata, manifest.created_at, manifest.created_by
       from platform_project_resource_file_manifests manifest
       join platform_project_resource_file_transactions tx
         on tx.organization_id = manifest.organization_id
        and tx.space_id = manifest.space_id
        and tx.namespace = manifest.namespace
        and tx.project_id = manifest.project_id
        and tx.resource_id = manifest.resource_id
        and tx.transaction_id = manifest.transaction_id
        and tx.committed_at = manifest.transaction_committed_at
       cross join target_transaction target
       left join reset_transaction reset on true
       where manifest.organization_id = $1
         and manifest.space_id = $2
         and manifest.namespace = $3
         and manifest.project_id = $4
         and manifest.resource_id = $5
         and manifest.file_id = $7
         and tx.status = 'committed'
         and ${POSTGRES_PROJECT_FILE_HISTORY_MATCH}
         and (tx.committed_at, tx.transaction_id) <= (target.committed_at, target.transaction_id)
         and (reset.transaction_id is null
           or (tx.committed_at, tx.transaction_id) >= (reset.committed_at, reset.transaction_id))
       order by tx.committed_at desc, tx.transaction_id desc, manifest.created_at desc
       limit 1
     )
     select stored_file.*${input.includeSharedContent ? ", contents.content as shared_content" : ""}
     from resolved_manifest stored_file
     ${input.includeSharedContent ? POSTGRES_PROJECT_RESOURCE_FILE_CONTENTS_JOIN : ""}`,
    [
      tenant.organizationId,
      tenant.spaceId,
      input.namespace,
      input.projectId,
      input.resourceId,
      input.transactionId,
      input.fileId
    ]
  );
  const row = result.rows[0];
  if (!row) return null;
  const sharedContent = input.includeSharedContent ? postgresProjectResourceFileSharedContentFromRow(row) : undefined;
  return { manifest: storageManifest(row), ...(sharedContent === undefined ? {} : { sharedContent }) };
}
