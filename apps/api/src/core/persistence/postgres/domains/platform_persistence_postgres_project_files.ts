import { randomUUID } from "node:crypto";
import type pg from "pg";
import type {
  PlatformProjectResourceFileBlob,
  PlatformProjectResourceFileTransactionType,
  PlatformProjectResourceFilesAppendOperation,
  PlatformProjectResourceFilesCompactOperation,
  PlatformProjectResourceFilesDeleteOperation,
  PlatformProjectResourceFilesReplaceOperation
} from "../../../../platform/projects/files/platform_project_resource_file_persistence.js";
import {
  DEFAULT_PROJECT_RESOURCE_FILE_BRANCH_NAME,
  MAX_PROJECT_RESOURCE_FILE_SHARED_CONTENT_BYTES
} from "../../../../platform/projects/files/platform_project_resource_file_persistence.js";
import { pipelineDatasetOutputTransactionStream } from "../../../../platform/projects/files/platform_project_pipeline_dataset_output.js";
import { iso } from "../platform_persistence_postgres_model.js";
import type { PostgresProjectFileQuotaPolicy } from "../platform_persistence_postgres_project_file_quota_policy.js";
import {
  serializedPostgresJsonbBatches,
  serializedPostgresJsonbValue
} from "../platform_persistence_postgres_jsonb_batches.js";
import { setPostgresTenantContext } from "../platform_persistence_postgres_tenant.js";
import { prunePostgresProjectResourceFileContents } from "./platform_persistence_postgres_project_file_contents.js";
import { POSTGRES_PROTECTED_PROJECT_FILE_TRANSACTIONS_CTE } from "./platform_persistence_postgres_project_file_history.js";
import {
  assertPostgresProjectFileCompactionPreservesObjectEditHistory,
  assertPostgresProjectFileQuota,
  assertPostgresProjectResourceFileCompactionTarget,
  assertPostgresProjectResourceFileSourceHead
} from "./platform_persistence_postgres_project_file_write_guards.js";

export { assertPostgresProjectFileQuota } from "./platform_persistence_postgres_project_file_write_guards.js";

export async function replacePostgresProjectResourceFiles(
  client: pg.PoolClient,
  operation: PlatformProjectResourceFilesReplaceOperation,
  resolveQuota?: PostgresProjectFileQuotaPolicy
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  await lockPostgresProjectResourceFileScope(client, tenant, operation);
  await assertPostgresProjectResourceFileSourceHead(client, tenant, operation);
  await assertPostgresProjectFileQuota(client, tenant, operation, resolveQuota);
  const transactionId = operation.transactionId ?? projectResourceFileTransactionId("snapshot");
  const committedAt = operation.committedAt ?? new Date().toISOString();
  const createdBy = operation.files[0]?.createdBy ?? "system";
  const transactionCommittedAt = await upsertPostgresProjectResourceFileTransaction(client, tenant, operation, {
    transactionId,
    transactionType: "SNAPSHOT",
    committedAt,
    createdBy,
    fileCount: operation.files.length,
    payload: { source: "project-resource-files.replace" }
  });
  await upsertPostgresProjectResourceFileBranchPointer(client, tenant, operation, {
    branchName: DEFAULT_PROJECT_RESOURCE_FILE_BRANCH_NAME,
    transactionId,
    transactionCommittedAt,
    createdAt: transactionCommittedAt,
    createdBy
  });
  const replacedManifests = await deletePostgresProjectResourceFileTransactionManifests(
    client, tenant, operation, transactionId, transactionCommittedAt
  );
  const replacedActiveFiles = await deletePostgresProjectResourceFileActiveView(client, tenant, operation);
  await insertPostgresProjectResourceFileTransactionManifests(
    client, tenant, operation, transactionId, transactionCommittedAt, projectResourceFileWriteRows(operation.files)
  );
  await upsertPostgresProjectResourceFileActiveView(client, tenant, operation, projectResourceFileWriteRows(operation.files));
  if (replacedManifests || replacedActiveFiles) await prunePostgresProjectResourceFileContents(client, tenant, operation);
  await refreshPostgresProjectResourceFileSummary(client, tenant, operation);
}

export async function appendPostgresProjectResourceFiles(
  client: pg.PoolClient,
  operation: PlatformProjectResourceFilesAppendOperation,
  resolveQuota?: PostgresProjectFileQuotaPolicy
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  await lockPostgresProjectResourceFileScope(client, tenant, operation);
  await assertPostgresProjectResourceFileSourceHead(client, tenant, operation);
  await assertPostgresProjectFileQuota(client, tenant, operation, resolveQuota);
  const transactionId = operation.transactionId ?? projectResourceFileTransactionId("append");
  const committedAt = operation.committedAt ?? new Date().toISOString();
  const createdBy = operation.files[0]?.createdBy ?? "system";
  const transactionCommittedAt = await upsertPostgresProjectResourceFileTransaction(client, tenant, operation, {
    transactionId,
    transactionType: "APPEND",
    committedAt,
    createdBy,
    fileCount: operation.files.length,
    payload: { source: "project-resource-files.append" }
  });
  await upsertPostgresProjectResourceFileBranchPointer(client, tenant, operation, {
    branchName: DEFAULT_PROJECT_RESOURCE_FILE_BRANCH_NAME,
    transactionId,
    transactionCommittedAt,
    createdAt: transactionCommittedAt,
    createdBy
  });
  const replacedManifests = await deletePostgresProjectResourceFileTransactionManifests(
    client, tenant, operation, transactionId, transactionCommittedAt
  );
  await insertPostgresProjectResourceFileTransactionManifests(
    client, tenant, operation, transactionId, transactionCommittedAt, projectResourceFileWriteRows(operation.files)
  );
  await upsertPostgresProjectResourceFileActiveView(client, tenant, operation, projectResourceFileWriteRows(operation.files));
  if (replacedManifests) await prunePostgresProjectResourceFileContents(client, tenant, operation);
  await refreshPostgresProjectResourceFileSummary(client, tenant, operation);
}
export async function compactPostgresProjectResourceFiles(
  client: pg.PoolClient,
  operation: PlatformProjectResourceFilesCompactOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  await assertPostgresProjectResourceFileCompactionTarget(client, tenant, operation);
  await lockPostgresProjectResourceFileScope(client, tenant, operation);
  await assertPostgresProjectFileCompactionPreservesObjectEditHistory(client, tenant, operation);
  const transactionId = operation.transactionId ?? projectResourceFileTransactionId("compact");
  const committedAt = operation.committedAt ?? new Date().toISOString();
  await assertPostgresProjectResourceFileBranchesResolvable(client, tenant, operation);
  const activeFileCount = await client.query(
    `select count(*)::integer as file_count
     from platform_project_resource_files
     where organization_id = $1 and space_id = $2 and namespace = $3 and project_id = $4 and resource_id = $5`,
    [tenant.organizationId, tenant.spaceId, operation.namespace, operation.projectId, operation.resourceId]
  );
  const fileCount = Number(activeFileCount.rows[0]?.file_count ?? 0);
  const transactionCommittedAt = await upsertPostgresProjectResourceFileTransaction(client, tenant, operation, {
    transactionId,
    transactionType: "SNAPSHOT",
    committedAt,
    createdBy: operation.compactedBy ?? "system",
    fileCount,
    payload: { source: "project-resource-files.compact", compacted: true }
  });
  await upsertPostgresProjectResourceFileBranchPointer(client, tenant, operation, {
    branchName: DEFAULT_PROJECT_RESOURCE_FILE_BRANCH_NAME,
    transactionId,
    transactionCommittedAt,
    createdAt: transactionCommittedAt,
    createdBy: operation.compactedBy ?? "system"
  });
  await deletePostgresProjectResourceFileTransactionManifests(client, tenant, operation, transactionId, transactionCommittedAt);
  await insertPostgresProjectResourceFileTransactionManifestsFromActiveView(
    client, tenant, operation, transactionId, transactionCommittedAt, fileCount
  );
  await prunePostgresProjectResourceFileHistory(client, tenant, operation, transactionId);
  await prunePostgresProjectResourceFileContents(client, tenant, operation);
}

export async function deletePostgresProjectResourceFiles(
  client: pg.PoolClient,
  operation: PlatformProjectResourceFilesDeleteOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  await lockPostgresProjectResourceFileScope(client, tenant, operation);
  const transactionId = operation.transactionId ?? projectResourceFileTransactionId("delete");
  const committedAt = operation.committedAt ?? new Date().toISOString();
  const transactionCommittedAt = await upsertPostgresProjectResourceFileTransaction(client, tenant, operation, {
    transactionId,
    transactionType: "DELETE",
    committedAt,
    createdBy: operation.deletedBy ?? "system",
    fileCount: 0,
    payload: { source: "project-resource-files.delete" }
  });
  await upsertPostgresProjectResourceFileBranchPointer(client, tenant, operation, {
    branchName: DEFAULT_PROJECT_RESOURCE_FILE_BRANCH_NAME,
    transactionId,
    transactionCommittedAt,
    createdAt: transactionCommittedAt,
    createdBy: operation.deletedBy ?? "system"
  });
  const replacedManifests = await deletePostgresProjectResourceFileTransactionManifests(
    client, tenant, operation, transactionId, transactionCommittedAt
  );
  const replacedActiveFiles = await deletePostgresProjectResourceFileActiveView(client, tenant, operation);
  if (replacedManifests || replacedActiveFiles) await prunePostgresProjectResourceFileContents(client, tenant, operation);
  await refreshPostgresProjectResourceFileSummary(client, tenant, operation);
}

export interface ProjectResourceFileTenant {
  organizationId: string;
  spaceId: string;
}

export interface ProjectResourceFileTransactionScope {
  namespace: string;
  projectId: string;
  resourceId: string;
}

export async function lockPostgresProjectResourceFileScope(
  client: pg.PoolClient,
  tenant: ProjectResourceFileTenant,
  scope: ProjectResourceFileTransactionScope
): Promise<void> {
  await client.query(
    `select pg_advisory_xact_lock(
       hashtext($1),
       hashtext($2 || ':' || $3 || ':' || $4 || ':' || $5 || ':project-resource-files')
     )`,
    [tenant.organizationId, tenant.spaceId, scope.namespace, scope.projectId, scope.resourceId]
  );
}

async function assertPostgresProjectResourceFileBranchesResolvable(
  client: pg.PoolClient,
  tenant: ProjectResourceFileTenant,
  scope: ProjectResourceFileTransactionScope
): Promise<void> {
  const result = await client.query(
    `select branch.branch_name
     from platform_project_resource_file_branches branch
     left join platform_project_resource_file_transactions target
       on target.organization_id = branch.organization_id
      and target.space_id = branch.space_id
      and target.namespace = branch.namespace
      and target.project_id = branch.project_id
      and target.resource_id = branch.resource_id
      and target.transaction_id = branch.transaction_id
      and target.committed_at = branch.transaction_committed_at
     where branch.organization_id = $1
       and branch.space_id = $2
       and branch.namespace = $3
       and branch.project_id = $4
       and branch.resource_id = $5
       and branch.branch_name <> $6
       and branch.transaction_id is not null
       and (
         target.transaction_id is null
         or not exists (
           select 1
           from platform_project_resource_file_transactions reset
           where reset.organization_id = branch.organization_id
             and reset.space_id = branch.space_id
             and reset.namespace = branch.namespace
             and reset.project_id = branch.project_id
             and reset.resource_id = branch.resource_id
             and reset.status = 'committed'
             and reset.transaction_type in ('SNAPSHOT', 'DELETE')
             and (reset.committed_at, reset.transaction_id) <=
                 (branch.transaction_committed_at, branch.transaction_id)
         )
       )
     order by branch.branch_name
     limit 1`,
    [
      tenant.organizationId,
      tenant.spaceId,
      scope.namespace,
      scope.projectId,
      scope.resourceId,
      DEFAULT_PROJECT_RESOURCE_FILE_BRANCH_NAME
    ]
  );
  const branchName = result.rows[0]?.branch_name;
  if (branchName) {
    throw new Error(`project resource file branch ${String(branchName)} has an unresolved transaction history`);
  }
}

export interface ProjectResourceFileTransactionInput {
  committedAt: string;
  createdBy: string;
  fileCount: number;
  payload: Record<string, unknown>;
  transactionId: string;
  transactionType: PlatformProjectResourceFileTransactionType;
}

export interface ProjectResourceFileBranchInput {
  branchName: string;
  transactionId?: string;
  transactionCommittedAt?: string;
  parentBranchName?: string;
  createdAt: string;
  createdBy: string;
}

export interface ProjectResourceFileWriteRow {
  file_id: string;
  file_name: string;
  mime_type: string | null;
  size_bytes: number;
  sha256: string;
  storage_kind: string;
  blob_ref: string | null;
  blob_metadata: Record<string, unknown>;
  content_base64: string | null;
  shared_content_base64?: string;
  created_at: string;
  created_by: string;
}

type ProjectResourceFileManifestRow = Omit<ProjectResourceFileWriteRow, "content_base64">;

function projectResourceFileTransactionId(prefix: "snapshot" | "append" | "compact" | "delete"): string {
  return `project-file-${prefix}-${randomUUID()}`;
}

export function projectResourceFileWriteRow(file: PlatformProjectResourceFileBlob): ProjectResourceFileWriteRow {
  const storageKind = file.storage?.kind ?? "postgres-bytea";
  const metadata = file.storage?.metadata ?? {};
  const { inlineContentBase64, ...fileMetadata } = metadata;
  const content = storageKind === "blob-ref" ? null : file.content.toString("base64");
  const shared = storageKind === "postgres-bytea" && typeof inlineContentBase64 === "string";
  if (shared && (inlineContentBase64 !== content || file.sizeBytes !== file.content.byteLength)) {
    throw new Error(`Project file ${file.fileId} does not match its sealed inline content`);
  }
  return {
    file_id: file.fileId,
    file_name: file.fileName,
    mime_type: file.mimeType ?? null,
    size_bytes: file.sizeBytes,
    sha256: file.sha256,
    storage_kind: storageKind,
    blob_ref: file.storage?.blobRef ?? null,
    blob_metadata: shared ? fileMetadata : metadata,
    content_base64: shared ? null : content,
    ...(shared ? { shared_content_base64: inlineContentBase64 } : {}),
    created_at: file.createdAt,
    created_by: file.createdBy
  };
}

export function* projectResourceFileWriteRows(
  files: Iterable<PlatformProjectResourceFileBlob>
): Generator<ProjectResourceFileWriteRow> {
  for (const file of files) yield projectResourceFileWriteRow(file);
}

export async function upsertPostgresProjectResourceFileTransaction(
  client: pg.PoolClient,
  tenant: ProjectResourceFileTenant,
  scope: ProjectResourceFileTransactionScope,
  input: ProjectResourceFileTransactionInput
): Promise<string> {
  const result = await client.query(
    `with claimed as (
       insert into platform_project_resource_file_transaction_refs
         (organization_id, space_id, namespace, project_id, resource_id, transaction_id, transaction_committed_at, created_at)
       values ($1, $2, $3, $4, $5, $6, $8::timestamptz, $8::timestamptz)
       on conflict (organization_id, space_id, namespace, project_id, resource_id, transaction_id) do nothing
       returning transaction_committed_at
     ),
     selected_transaction as (
       select transaction_committed_at from claimed
       union all
       select refs.transaction_committed_at
       from platform_project_resource_file_transaction_refs refs
       where refs.organization_id = $1
         and refs.space_id = $2
         and refs.namespace = $3
         and refs.project_id = $4
         and refs.resource_id = $5
         and refs.transaction_id = $6
         and not exists (select 1 from claimed)
       limit 1
     )
     insert into platform_project_resource_file_transactions
       (organization_id, space_id, namespace, project_id, resource_id, transaction_id,
        transaction_type, status, committed_at, created_at, created_by, file_count, payload)
     select $1, $2, $3, $4, $5, $6, $7, 'committed',
            selected_transaction.transaction_committed_at,
            selected_transaction.transaction_committed_at,
            $9, $10, $11::jsonb
     from selected_transaction
     on conflict (organization_id, space_id, namespace, project_id, resource_id, transaction_id, committed_at)
     do update set
       transaction_type = excluded.transaction_type,
       status = excluded.status,
       created_at = excluded.created_at,
       created_by = excluded.created_by,
       file_count = excluded.file_count,
       payload = excluded.payload
     returning committed_at`,
    [
      tenant.organizationId,
      tenant.spaceId,
      scope.namespace,
      scope.projectId,
      scope.resourceId,
      input.transactionId,
      input.transactionType,
      input.committedAt,
      input.createdBy,
      input.fileCount,
      serializedPostgresJsonbValue(input.payload, { valueLabel: "project resource file transaction" }).json
    ]
  );
  return iso(result.rows[0]?.committed_at ?? input.committedAt);
}

export async function upsertPostgresProjectResourceFileBranchPointer(
  client: pg.PoolClient,
  tenant: ProjectResourceFileTenant,
  scope: ProjectResourceFileTransactionScope,
  input: ProjectResourceFileBranchInput
): Promise<pg.QueryResultRow> {
  const updatedAt = input.createdAt;
  const result = await client.query(
    `insert into platform_project_resource_file_branches
      (organization_id, space_id, namespace, project_id, resource_id, branch_name,
       transaction_id, transaction_committed_at, parent_branch_name, created_at, created_by, updated_at, updated_by, payload)
     values ($1, $2, $3, $4, $5, $6, $7, $8::timestamptz, $9, $10::timestamptz, $11, $10::timestamptz, $11, $12::jsonb)
     on conflict (organization_id, space_id, namespace, project_id, resource_id, branch_name)
     do update set
       transaction_id = excluded.transaction_id,
       transaction_committed_at = excluded.transaction_committed_at,
       parent_branch_name = coalesce(platform_project_resource_file_branches.parent_branch_name, excluded.parent_branch_name),
       updated_at = excluded.updated_at,
       updated_by = excluded.updated_by,
       payload = excluded.payload
     returning project_id, resource_id, branch_name, transaction_id, transaction_committed_at,
               parent_branch_name, created_at, created_by, updated_at, updated_by`,
    [
      tenant.organizationId,
      tenant.spaceId,
      scope.namespace,
      scope.projectId,
      scope.resourceId,
      input.branchName,
      input.transactionId ?? null,
      input.transactionCommittedAt ?? null,
      input.parentBranchName ?? null,
      updatedAt,
      input.createdBy,
      serializedPostgresJsonbValue({
        source: "project-resource-file-branch-pointer",
        ...(input.transactionId ? { transactionId: input.transactionId } : {})
      }, { valueLabel: "project resource file branch pointer" }).json
    ]
  );
  return result.rows[0];
}

export async function deletePostgresProjectResourceFileTransactionManifests(
  client: pg.PoolClient,
  tenant: ProjectResourceFileTenant,
  scope: ProjectResourceFileTransactionScope,
  transactionId: string,
  transactionCommittedAt: string
): Promise<boolean> {
  const result = await client.query<{ removed_shared_content: boolean }>(
    `with removed as (
      delete from platform_project_resource_file_manifests
      where organization_id = $1 and space_id = $2 and namespace = $3 and project_id = $4 and resource_id = $5
        and transaction_id = $6 and transaction_committed_at = $7::timestamptz
      returning shared_content_sha256
     )
     select exists (select from removed where shared_content_sha256 is not null) as removed_shared_content`,
    [tenant.organizationId, tenant.spaceId, scope.namespace, scope.projectId, scope.resourceId, transactionId, transactionCommittedAt]
  );
  return result.rows[0]?.removed_shared_content === true;
}

async function deletePostgresProjectResourceFileActiveView(
  client: pg.PoolClient,
  tenant: ProjectResourceFileTenant,
  scope: ProjectResourceFileTransactionScope
): Promise<boolean> {
  const result = await client.query<{ removed_shared_content: boolean }>(
    `with removed as (
      delete from platform_project_resource_files
      where organization_id = $1 and space_id = $2 and namespace = $3 and project_id = $4 and resource_id = $5
      returning shared_content_sha256
     )
     select exists (select from removed where shared_content_sha256 is not null) as removed_shared_content`,
    [tenant.organizationId, tenant.spaceId, scope.namespace, scope.projectId, scope.resourceId]
  );
  return result.rows[0]?.removed_shared_content === true;
}

export async function insertPostgresProjectResourceFileTransactionManifests(
  client: pg.PoolClient,
  tenant: ProjectResourceFileTenant,
  scope: ProjectResourceFileTransactionScope,
  transactionId: string,
  transactionCommittedAt: string,
  files: Iterable<ProjectResourceFileWriteRow>
): Promise<void> {
  for (const batch of serializedPostgresJsonbBatches(files, (file): ProjectResourceFileManifestRow => ({
    file_id: file.file_id,
    file_name: file.file_name,
    mime_type: file.mime_type,
    size_bytes: file.size_bytes,
    sha256: file.sha256,
    storage_kind: file.storage_kind,
    blob_ref: file.blob_ref,
    blob_metadata: file.blob_metadata,
    ...(file.shared_content_base64 !== undefined ? { shared_content_base64: file.shared_content_base64 } : {}),
    created_at: file.created_at,
    created_by: file.created_by
  }), { maxRows: 1000, rowLabel: (row) => row.file_id })) {
    await client.query(
    `insert into platform_project_resource_file_manifests
      (organization_id, space_id, namespace, project_id, resource_id, transaction_id,
       transaction_committed_at, file_id, file_name, mime_type, size_bytes, sha256, storage_kind, blob_ref, blob_metadata,
       shared_content_sha256, created_at, created_by)
     select $1, $2, $3, $4, $5, $6, $7::timestamptz, rows.file_id, rows.file_name, rows.mime_type, rows.size_bytes,
            rows.sha256, rows.storage_kind, rows.blob_ref, rows.blob_metadata,
            case when rows.shared_content_base64 is not null then public.platform_store_project_resource_file_content(
              $1, $2, $3, $4, $5, rows.sha256, decode(rows.shared_content_base64, 'base64')) end,
            rows.created_at::timestamptz, rows.created_by
     from jsonb_to_recordset($8::jsonb) as rows(
       file_id text,
       file_name text,
       mime_type text,
       size_bytes bigint,
       sha256 text,
       storage_kind text,
       blob_ref text,
       blob_metadata jsonb,
       shared_content_base64 text,
       created_at text,
       created_by text
     )
     on conflict (organization_id, space_id, namespace, project_id, resource_id, transaction_id, transaction_committed_at, file_id)
     do update set
       file_name = excluded.file_name,
       mime_type = excluded.mime_type,
       size_bytes = excluded.size_bytes,
       sha256 = excluded.sha256,
       storage_kind = excluded.storage_kind,
       blob_ref = excluded.blob_ref,
       blob_metadata = excluded.blob_metadata,
       shared_content_sha256 = excluded.shared_content_sha256,
       created_at = excluded.created_at,
       created_by = excluded.created_by`,
    [
      tenant.organizationId,
      tenant.spaceId,
      scope.namespace,
      scope.projectId,
      scope.resourceId,
      transactionId,
      transactionCommittedAt,
      batch.json
    ]
    );
  }
}

async function insertPostgresProjectResourceFileTransactionManifestsFromActiveView(
  client: pg.PoolClient,
  tenant: ProjectResourceFileTenant,
  scope: ProjectResourceFileTransactionScope,
  transactionId: string,
  transactionCommittedAt: string,
  expectedFileCount: number
): Promise<void> {
  // Seal a legacy inline copy only when the active bytes agree with its metadata and hash.
  const result = await client.query(
    `insert into platform_project_resource_file_manifests
      (organization_id, space_id, namespace, project_id, resource_id, transaction_id,
       transaction_committed_at, file_id, file_name, mime_type, size_bytes, sha256,
       storage_kind, blob_ref, blob_metadata, shared_content_sha256, created_at, created_by)
     select $1, $2, $3, $4, $5, $6, $7::timestamptz,
            active.file_id, active.file_name, active.mime_type, active.size_bytes, active.sha256,
            active.storage_kind, active.blob_ref,
            case when sealed.sha256 is not null then active.blob_metadata - 'inlineContentBase64'
                 else active.blob_metadata end,
            coalesce(active.shared_content_sha256, sealed.sha256),
            active.created_at, active.created_by
     from platform_project_resource_files active
     left join lateral (
       select public.platform_store_project_resource_file_content(
         active.organization_id, active.space_id, active.namespace, active.project_id, active.resource_id,
         active.sha256, active.content
       ) as sha256
       where active.storage_kind = 'postgres-bytea' and active.shared_content_sha256 is null
         and case
           when active.size_bytes between 1 and ${MAX_PROJECT_RESOURCE_FILE_SHARED_CONTENT_BYTES}
             and octet_length(active.content) = active.size_bytes
             and jsonb_typeof(active.blob_metadata -> 'inlineContentBase64') = 'string'
           then active.blob_metadata ->> 'inlineContentBase64' = translate(encode(active.content, 'base64'), chr(10), '')
             and active.sha256 = encode(sha256(active.content), 'hex')
           else false
         end
     ) sealed on true
     where active.organization_id = $1
       and active.space_id = $2
       and active.namespace = $3
       and active.project_id = $4
       and active.resource_id = $5
     on conflict (organization_id, space_id, namespace, project_id, resource_id,
                  transaction_id, transaction_committed_at, file_id)
     do update set
       file_name = excluded.file_name,
       mime_type = excluded.mime_type,
       size_bytes = excluded.size_bytes,
       sha256 = excluded.sha256,
       storage_kind = excluded.storage_kind,
       blob_ref = excluded.blob_ref,
       blob_metadata = excluded.blob_metadata,
       shared_content_sha256 = excluded.shared_content_sha256,
       created_at = excluded.created_at,
       created_by = excluded.created_by`,
    [
      tenant.organizationId,
      tenant.spaceId,
      scope.namespace,
      scope.projectId,
      scope.resourceId,
      transactionId,
      transactionCommittedAt
    ]
  );
  if (result.rowCount !== expectedFileCount) {
    throw new Error(
      `project resource file compaction copied ${result.rowCount ?? 0} of ${expectedFileCount} active manifests`
    );
  }
}

async function prunePostgresProjectResourceFileHistory(
  client: pg.PoolClient,
  tenant: ProjectResourceFileTenant,
  scope: ProjectResourceFileTransactionScope,
  transactionId: string
): Promise<void> {
  const params = [
    tenant.organizationId,
    tenant.spaceId,
    scope.namespace,
    scope.projectId,
    scope.resourceId,
    transactionId,
    DEFAULT_PROJECT_RESOURCE_FILE_BRANCH_NAME,
    pipelineDatasetOutputTransactionStream(scope.projectId, scope.resourceId)
  ];
  await client.query(
    `${POSTGRES_PROTECTED_PROJECT_FILE_TRANSACTIONS_CTE}
     delete from platform_project_resource_file_manifests manifest
     where manifest.organization_id = $1
       and manifest.space_id = $2
       and manifest.namespace = $3
       and manifest.project_id = $4
       and manifest.resource_id = $5
       and manifest.transaction_id <> $6
       and not exists (
         select 1 from protected_transactions protected
         where protected.transaction_id = manifest.transaction_id
           and protected.committed_at = manifest.transaction_committed_at
       )`,
    params
  );
  await client.query(
    `${POSTGRES_PROTECTED_PROJECT_FILE_TRANSACTIONS_CTE}
     delete from platform_project_resource_file_transactions tx
     where tx.organization_id = $1
       and tx.space_id = $2
       and tx.namespace = $3
       and tx.project_id = $4
       and tx.resource_id = $5
       and tx.transaction_id <> $6
       and not exists (
         select 1 from protected_transactions protected
         where protected.transaction_id = tx.transaction_id
           and protected.committed_at = tx.committed_at
       )`,
    params
  );
  await client.query(
    `delete from platform_project_resource_file_transaction_refs refs
     where refs.organization_id = $1
       and refs.space_id = $2
       and refs.namespace = $3
       and refs.project_id = $4
       and refs.resource_id = $5
       and refs.transaction_id <> $6
       and not exists (
         select 1
         from platform_project_resource_file_transactions tx
         where tx.organization_id = refs.organization_id
           and tx.space_id = refs.space_id
           and tx.namespace = refs.namespace
           and tx.project_id = refs.project_id
           and tx.resource_id = refs.resource_id
           and tx.transaction_id = refs.transaction_id
           and tx.committed_at = refs.transaction_committed_at
       )`,
    params.slice(0, 6)
  );
}

async function upsertPostgresProjectResourceFileActiveView(
  client: pg.PoolClient,
  tenant: ProjectResourceFileTenant,
  scope: ProjectResourceFileTransactionScope,
  files: Iterable<ProjectResourceFileWriteRow>
): Promise<void> {
  for (const batch of serializedPostgresJsonbBatches(files, ({ shared_content_base64, ...file }) => ({
    ...file,
    ...(shared_content_base64 !== undefined ? { shared_content_sha256: file.sha256 } : {})
  }), {
    maxRows: 1000,
    rowLabel: (row) => row.file_id
  })) {
    await client.query(
    `insert into platform_project_resource_files
      (organization_id, space_id, namespace, project_id, resource_id, file_id, file_name, mime_type, size_bytes, sha256,
       storage_kind, blob_ref, blob_metadata, content, shared_content_sha256, created_at, created_by)
     select $1, $2, $3, $4, $5, rows.file_id, rows.file_name, rows.mime_type, rows.size_bytes,
            rows.sha256, rows.storage_kind, rows.blob_ref, rows.blob_metadata,
            case when rows.content_base64 is null then null else decode(rows.content_base64, 'base64') end,
            rows.shared_content_sha256, rows.created_at::timestamptz, rows.created_by
     from jsonb_to_recordset($6::jsonb) as rows(
       file_id text,
       file_name text,
       mime_type text,
       size_bytes bigint,
       sha256 text,
       storage_kind text,
       blob_ref text,
       blob_metadata jsonb,
       content_base64 text,
       shared_content_sha256 text,
       created_at text,
       created_by text
     )
     on conflict (organization_id, space_id, namespace, project_id, resource_id, file_id)
     do update set
       file_name = excluded.file_name,
       mime_type = excluded.mime_type,
       size_bytes = excluded.size_bytes,
       sha256 = excluded.sha256,
       storage_kind = excluded.storage_kind,
       blob_ref = excluded.blob_ref,
       blob_metadata = excluded.blob_metadata,
       content = excluded.content,
       shared_content_sha256 = excluded.shared_content_sha256,
       created_at = excluded.created_at,
       created_by = excluded.created_by`,
    [
      tenant.organizationId,
      tenant.spaceId,
      scope.namespace,
      scope.projectId,
      scope.resourceId,
      batch.json
    ]
    );
  }
}

async function refreshPostgresProjectResourceFileSummary(
  client: pg.PoolClient,
  tenant: ProjectResourceFileTenant,
  scope: ProjectResourceFileTransactionScope
): Promise<void> {
  const params = [tenant.organizationId, tenant.spaceId, scope.namespace, scope.projectId, scope.resourceId];
  await client.query(
    `delete from platform_project_resource_file_summary
     where organization_id = $1 and space_id = $2 and namespace = $3 and project_id = $4 and resource_id = $5`,
    params
  );
  await client.query(
    `insert into platform_project_resource_file_summary
      (organization_id, space_id, namespace, project_id, resource_id, files, bytes, latest_created_at, refreshed_at)
     select organization_id,
            space_id,
            namespace,
            project_id,
            resource_id,
            count(*)::int as files,
            coalesce(sum(size_bytes), 0)::bigint as bytes,
            max(created_at) as latest_created_at,
            now() as refreshed_at
     from platform_project_resource_files
     where organization_id = $1 and space_id = $2 and namespace = $3 and project_id = $4 and resource_id = $5
     group by organization_id, space_id, namespace, project_id, resource_id`,
    params
  );
}
