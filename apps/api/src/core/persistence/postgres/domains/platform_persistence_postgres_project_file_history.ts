import type pg from "pg";
import type {
  PlatformProjectResourceFileStorageManifest
} from "../../../../platform/projects/platform_project_resource_file_persistence.js";
import type { PlatformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { platformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { iso } from "../platform_persistence_postgres_model.js";
import { queryPostgresTenant } from "../platform_persistence_postgres_tenant.js";

function storageManifest(row: pg.QueryResultRow): PlatformProjectResourceFileStorageManifest {
  const storageKind = row.storage_kind === "blob-ref" ? "blob-ref" : "postgres-bytea";
  return {
    projectId: String(row.project_id),
    resourceId: String(row.resource_id),
    fileId: String(row.file_id),
    fileName: String(row.file_name),
    mimeType: String(row.mime_type),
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
}): Promise<PlatformProjectResourceFileStorageManifest | null> {
  const tenant = platformTenantScope(input.tenantScope);
  const result = await queryPostgresTenant(
    input.pool,
    tenant,
    `select manifest.project_id, manifest.resource_id, manifest.file_id, manifest.file_name,
            manifest.mime_type, manifest.size_bytes, manifest.sha256, manifest.storage_kind,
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
     where manifest.organization_id = $1
       and manifest.space_id = $2
       and manifest.namespace = $3
       and manifest.project_id = $4
       and manifest.resource_id = $5
       and manifest.transaction_id = $6
       and manifest.file_id = $7
       and tx.status = 'committed'
     order by manifest.transaction_committed_at desc
     limit 1`,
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
  return row ? storageManifest(row) : null;
}
