import pg from "pg";
import type { PlatformProjectResourceFileMetadata } from "../../../../platform/projects/platform_project_contract.js";
import type {
  PlatformProjectResourceFileBlob,
  PlatformProjectResourceBlobReferenceListOptions,
  PlatformProjectResourceBlobReferenceListPage,
  PlatformProjectResourceFileBranchCreateOptions,
  PlatformProjectResourceFileBranchListOptions,
  PlatformProjectResourceFileBranchListPage,
  PlatformProjectResourceFileListOptions,
  PlatformProjectResourceFileListPage,
  PlatformProjectResourceFilePersistence,
  PlatformProjectResourceFileStorageManifest,
  PlatformProjectResourceFileStorageRead,
  PlatformProjectResourceFileTransactionType,
  PlatformProjectResourceFileTransactionListOptions,
  PlatformProjectResourceFileTransactionListPage
} from "../../../../platform/projects/files/platform_project_resource_file_persistence.js";
import {
  DEFAULT_PROJECT_RESOURCE_FILE_BRANCH_NAME,
  boundedProjectResourceFileListLimit,
  decodeProjectResourceFileBranchCursor,
  decodeProjectResourceFileCursor,
  decodeProjectResourceFileTransactionCursor,
  encodeProjectResourceFileBranchCursor,
  encodeProjectResourceFileCursor,
  encodeProjectResourceFileTransactionCursor,
  normalizeProjectResourceFileBranchName,
  projectResourceFileBranchResolutionChain
} from "../../../../platform/projects/files/platform_project_resource_file_persistence.js";
import { assertProjectResourceFileContentIntegrity } from "../../../../platform/projects/files/platform_project_resource_file_model.js";
import { PlatformProjectError } from "../../../../platform/projects/model/platform_project_errors.js";
import type { PlatformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { platformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { iso, writeBatchTransactionGuardStatements } from "../platform_persistence_postgres_model.js";
import {
  queryPostgresTenant,
  releasePostgresTenantClient,
  setPostgresTenantContext
} from "../platform_persistence_postgres_tenant.js";
import {
  POSTGRES_PROJECT_FILE_HISTORY_MATCH,
  POSTGRES_PROJECT_FILE_HISTORY_TARGET_COLUMNS,
  POSTGRES_PROJECT_RESOURCE_FILE_CONTENTS_JOIN,
  postgresProjectResourceFileSharedContentFromRow,
  readPostgresProjectResourceFileStorageAtTransaction
} from "./platform_persistence_postgres_project_file_history.js";
import {
  lockPostgresProjectResourceFileScope,
  upsertPostgresProjectResourceFileBranchPointer
} from "./platform_persistence_postgres_project_files.js";

function activeProjectResourceFileReadSql(legacyColumn: "content" | "chunk"): string {
  const legacyBytea = legacyColumn === "content" ? "stored_file.content" : "substring(stored_file.content from $7 for $8)";
  return `select stored_file.project_id, stored_file.resource_id, stored_file.file_id, stored_file.file_name,
                 stored_file.mime_type, stored_file.size_bytes, stored_file.sha256, stored_file.storage_kind,
                 stored_file.created_at, stored_file.created_by, stored_file.shared_content_sha256,
                 case when stored_file.shared_content_sha256 is null then ${legacyBytea} end as ${legacyColumn},
                 contents.content as shared_content
          from platform_project_resource_files stored_file
          ${POSTGRES_PROJECT_RESOURCE_FILE_CONTENTS_JOIN}
          where stored_file.organization_id = $1 and stored_file.space_id = $2 and stored_file.namespace = $3
            and stored_file.project_id = $4 and stored_file.resource_id = $5 and stored_file.file_id = $6`;
}

function projectResourceFileMetadataFromRow(row: pg.QueryResultRow): PlatformProjectResourceFileMetadata {
  return {
    projectId: String(row.project_id),
    resourceId: String(row.resource_id),
    fileId: String(row.file_id),
    fileName: String(row.file_name),
    ...(row.mime_type ? { mimeType: String(row.mime_type) } : {}),
    sizeBytes: Number(row.size_bytes),
    sha256: String(row.sha256),
    createdAt: iso(row.created_at),
    createdBy: String(row.created_by)
  };
}
function projectResourceFileStorageManifestFromRow(row: pg.QueryResultRow): PlatformProjectResourceFileStorageManifest {
  const kind = row.storage_kind === "blob-ref" ? "blob-ref" : "postgres-bytea";
  return {
    ...projectResourceFileMetadataFromRow(row),
    storage: {
      kind,
      ...(row.blob_ref ? { blobRef: String(row.blob_ref) } : {}),
      ...(row.blob_metadata ? { metadata: row.blob_metadata as Record<string, unknown> } : {})
    }
  };
}
function projectResourceFileTransactionFromRow(row: pg.QueryResultRow) {
  return {
    projectId: String(row.project_id),
    resourceId: String(row.resource_id),
    transactionId: String(row.transaction_id),
    transactionType: String(row.transaction_type) as PlatformProjectResourceFileTransactionType,
    status: String(row.status) as "open" | "committed" | "aborted",
    committedAt: iso(row.committed_at),
    createdAt: iso(row.created_at),
    createdBy: String(row.created_by),
    fileCount: Number(row.file_count)
  };
}
function projectResourceFileBranchFromRow(row: pg.QueryResultRow) {
  return {
    projectId: String(row.project_id),
    resourceId: String(row.resource_id),
    branchName: String(row.branch_name),
    ...(row.transaction_id ? { transactionId: String(row.transaction_id) } : {}),
    ...(row.transaction_committed_at ? { transactionCommittedAt: iso(row.transaction_committed_at) } : {}),
    ...(row.parent_branch_name ? { parentBranchName: String(row.parent_branch_name) } : {}),
    createdAt: iso(row.created_at),
    createdBy: String(row.created_by),
    updatedAt: iso(row.updated_at),
    updatedBy: String(row.updated_by)
  };
}

export class PostgresPlatformProjectResourceFilePersistence implements PlatformProjectResourceFilePersistence {
  constructor(
    private readonly pool: pg.Pool,
    private readonly ready: () => Promise<void>
  ) {}

  async listRetainedBlobReferences(
    namespace: string,
    projectId: string,
    resourceId: string,
    options: PlatformProjectResourceBlobReferenceListOptions = {}
  ): Promise<PlatformProjectResourceBlobReferenceListPage> {
    await this.ready();
    const tenant = platformTenantScope(options);
    const limit = boundedProjectResourceFileListLimit(options.limit);
    const result = await queryPostgresTenant(this.pool, tenant, `
      select blob_ref from (
        select blob_ref from platform_project_resource_files
        where organization_id = $1 and space_id = $2 and namespace = $3
          and project_id = $4 and resource_id = $5 and storage_kind = 'blob-ref'
        union
        select blob_ref from platform_project_resource_file_manifests
        where organization_id = $1 and space_id = $2 and namespace = $3
          and project_id = $4 and resource_id = $5 and storage_kind = 'blob-ref'
      ) retained
      where blob_ref is not null and ($6::text is null or blob_ref collate "C" > $6 collate "C")
      order by blob_ref collate "C" limit $7`,
      [tenant.organizationId, tenant.spaceId, namespace, projectId, resourceId, options.cursor ?? null, limit + 1]);
    const blobRefs = result.rows.slice(0, limit).map((row) => String(row.blob_ref));
    return { blobRefs, ...(result.rows.length > limit ? { nextCursor: blobRefs.at(-1) } : {}) };
  }

  async listFiles(
    namespace: string,
    projectId: string,
    resourceId: string,
    options: PlatformProjectResourceFileListOptions = {}
  ): Promise<PlatformProjectResourceFileListPage> {
    await this.ready();
    if (options.endTransactionId) {
      return this.listFilesAtTransaction(namespace, projectId, resourceId, options);
    }
    if (options.branchName) {
      return this.listFilesAtBranch(namespace, projectId, resourceId, options);
    }
    const tenant = platformTenantScope(options);
    const limit = boundedProjectResourceFileListLimit(options.limit);
    const cursor = options.cursor ? decodeProjectResourceFileCursor(options.cursor) : undefined;
    const baseParams = [tenant.organizationId, tenant.spaceId, namespace, projectId, resourceId];
    const pageParams: unknown[] = [...baseParams];
    let cursorPredicate = "";
    if (cursor) {
      const createdAtParam = pageParams.length + 1;
      const fileIdParam = pageParams.length + 2;
      cursorPredicate = `and (
         created_at > $${createdAtParam}::timestamptz
         or (created_at = $${createdAtParam}::timestamptz and file_id > $${fileIdParam})
       )`;
      pageParams.push(cursor.createdAt, cursor.fileId);
    }
    pageParams.push(limit + 1);
    const limitParam = pageParams.length;
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select project_id, resource_id, file_id, file_name, mime_type, size_bytes, sha256, created_at, created_by
       from platform_project_resource_files
       where organization_id = $1 and space_id = $2 and namespace = $3 and project_id = $4 and resource_id = $5
       ${cursorPredicate}
       order by created_at asc, file_id asc
       limit $${limitParam}`,
      pageParams
    );
    const rows = result.rows.slice(0, limit);
    const files = rows.map(projectResourceFileMetadataFromRow);
    const lastFile = files[files.length - 1];
    const hasMore = result.rows.length > limit;
    return {
      files,
      total: files.length + (hasMore ? 1 : 0),
      totalMode: "lower_bound",
      limit,
      ...(hasMore && lastFile ? { nextCursor: encodeProjectResourceFileCursor(lastFile) } : {})
    };
  }

  async listTransactions(
    namespace: string,
    projectId: string,
    resourceId: string,
    options: PlatformProjectResourceFileTransactionListOptions = {}
  ): Promise<PlatformProjectResourceFileTransactionListPage> {
    await this.ready();
    const tenant = platformTenantScope(options);
    const limit = boundedProjectResourceFileListLimit(options.limit);
    const cursor = options.cursor ? decodeProjectResourceFileTransactionCursor(options.cursor) : undefined;
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace, projectId, resourceId];
    let cursorPredicate = "";
    if (cursor) {
      const committedAtParam = params.length + 1;
      const transactionIdParam = params.length + 2;
      cursorPredicate = `and (
         committed_at < $${committedAtParam}::timestamptz
         or (committed_at = $${committedAtParam}::timestamptz and transaction_id < $${transactionIdParam})
       )`;
      params.push(cursor.committedAt, cursor.transactionId);
    }
    params.push(limit + 1);
    const limitParam = params.length;
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select project_id, resource_id, transaction_id, transaction_type, status, committed_at, created_at, created_by, file_count
       from platform_project_resource_file_transactions
       where organization_id = $1
         and space_id = $2
         and namespace = $3
         and project_id = $4
         and resource_id = $5
         ${cursorPredicate}
       order by committed_at desc, transaction_id desc
       limit $${limitParam}`,
      params
    );
    const rows = result.rows.slice(0, limit);
    const transactions = rows.map(projectResourceFileTransactionFromRow);
    const lastTransaction = transactions[transactions.length - 1];
    const hasMore = result.rows.length > limit;
    return {
      transactions,
      total: transactions.length + (hasMore ? 1 : 0),
      totalMode: "lower_bound",
      limit,
      ...(hasMore && lastTransaction ? { nextCursor: encodeProjectResourceFileTransactionCursor(lastTransaction) } : {})
    };
  }

  async listBranches(
    namespace: string,
    projectId: string,
    resourceId: string,
    options: PlatformProjectResourceFileBranchListOptions = {}
  ): Promise<PlatformProjectResourceFileBranchListPage> {
    await this.ready();
    const tenant = platformTenantScope(options);
    const limit = boundedProjectResourceFileListLimit(options.limit);
    const cursor = options.cursor ? decodeProjectResourceFileBranchCursor(options.cursor) : undefined;
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace, projectId, resourceId];
    let cursorPredicate = "";
    if (cursor) {
      const branchNameParam = params.length + 1;
      cursorPredicate = `and branch_name > $${branchNameParam}`;
      params.push(cursor.branchName);
    }
    params.push(limit + 1);
    const limitParam = params.length;
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select project_id, resource_id, branch_name, transaction_id, transaction_committed_at,
              parent_branch_name, created_at, created_by, updated_at, updated_by
       from platform_project_resource_file_branches
       where organization_id = $1
         and space_id = $2
         and namespace = $3
         and project_id = $4
         and resource_id = $5
         ${cursorPredicate}
       order by branch_name asc
       limit $${limitParam}`,
      params
    );
    const rows = result.rows.slice(0, limit);
    const branches = rows.map(projectResourceFileBranchFromRow);
    const lastBranch = branches[branches.length - 1];
    const hasMore = result.rows.length > limit;
    return {
      branches,
      total: branches.length + (hasMore ? 1 : 0),
      totalMode: "lower_bound",
      limit,
      ...(hasMore && lastBranch ? { nextCursor: encodeProjectResourceFileBranchCursor(lastBranch) } : {})
    };
  }

  async createBranch(
    namespace: string,
    projectId: string,
    resourceId: string,
    options: PlatformProjectResourceFileBranchCreateOptions
  ) {
    await this.ready();
    const tenant = platformTenantScope(options);
    const branchName = normalizeProjectResourceFileBranchName(options.branchName);
    const parentBranchName = options.parentBranchName ? normalizeProjectResourceFileBranchName(options.parentBranchName) : undefined;
    const client = await this.pool.connect();
    let operationFailed = false;
    try {
      await client.query("begin");
      for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
      await setPostgresTenantContext(client, tenant);
      await lockPostgresProjectResourceFileScope(client, tenant, { namespace, projectId, resourceId });
      let transactionId = options.transactionId;
      let transactionCommittedAt: string | undefined;
      if (transactionId) {
        const target = await client.query(
        `select committed_at
         from platform_project_resource_file_transactions
         where organization_id = $1
           and space_id = $2
           and namespace = $3
           and project_id = $4
           and resource_id = $5
           and transaction_id = $6
           and status = 'committed'
         order by committed_at desc, transaction_id desc
         limit 1`,
          [tenant.organizationId, tenant.spaceId, namespace, projectId, resourceId, transactionId]
        );
        if (!target.rows[0]) {
          await client.query("rollback");
          return null;
        }
        transactionCommittedAt = iso(target.rows[0].committed_at);
      } else if (parentBranchName) {
        const parent = await client.query(
        `select transaction_id, transaction_committed_at
         from platform_project_resource_file_branches
         where organization_id = $1
           and space_id = $2
           and namespace = $3
           and project_id = $4
           and resource_id = $5
           and branch_name = $6
           and transaction_id is not null
           and transaction_committed_at is not null
         limit 1`,
          [tenant.organizationId, tenant.spaceId, namespace, projectId, resourceId, parentBranchName]
        );
        if (!parent.rows[0]) {
          await client.query("rollback");
          return null;
        }
        transactionId = String(parent.rows[0].transaction_id);
        transactionCommittedAt = iso(parent.rows[0].transaction_committed_at);
      }
      const row = await upsertPostgresProjectResourceFileBranchPointer(client, tenant, { namespace, projectId, resourceId }, {
        branchName,
        ...(transactionId ? { transactionId } : {}),
        ...(transactionCommittedAt ? { transactionCommittedAt } : {}),
        ...(parentBranchName ? { parentBranchName } : {}),
        createdAt: options.createdAt ?? new Date().toISOString(),
        createdBy: options.createdBy
      });
      await client.query("commit");
      return row ? projectResourceFileBranchFromRow(row) : null;
    } catch (error) {
      operationFailed = true;
      await client.query("rollback");
      throw error;
    } finally {
      await releasePostgresTenantClient(client, operationFailed);
    }
  }

  private async listFilesAtTransaction(
    namespace: string,
    projectId: string,
    resourceId: string,
    options: PlatformProjectResourceFileListOptions
  ): Promise<PlatformProjectResourceFileListPage> {
    const tenant = platformTenantScope(options);
    const limit = boundedProjectResourceFileListLimit(options.limit);
    const cursor = options.cursor ? decodeProjectResourceFileCursor(options.cursor) : undefined;
    const targetTransactionId = String(options.endTransactionId);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace, projectId, resourceId, targetTransactionId];
    let cursorPredicate = "";
    if (cursor) {
      const createdAtParam = params.length + 1;
      const fileIdParam = params.length + 2;
      cursorPredicate = `where (
         created_at > $${createdAtParam}::timestamptz
         or (created_at = $${createdAtParam}::timestamptz and file_id > $${fileIdParam})
       )`;
      params.push(cursor.createdAt, cursor.fileId);
    }
    params.push(limit + 1);
    const limitParam = params.length;
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `with target_transaction as (
         select tx.committed_at, tx.transaction_id, ${POSTGRES_PROJECT_FILE_HISTORY_TARGET_COLUMNS}
         from platform_project_resource_file_transactions tx
         where tx.organization_id = $1
           and tx.space_id = $2
           and tx.namespace = $3
           and tx.project_id = $4
           and tx.resource_id = $5
           and tx.transaction_id = $6
           and tx.status = 'committed'
         order by tx.committed_at desc, tx.transaction_id desc
         limit 1
       ),
       reset_transaction as (
         select tx.committed_at, tx.transaction_id
         from platform_project_resource_file_transactions tx
         cross join target_transaction target
         where tx.organization_id = $1
           and tx.space_id = $2
           and tx.namespace = $3
           and tx.project_id = $4
           and tx.resource_id = $5
           and tx.status = 'committed'
           and tx.transaction_type in ('SNAPSHOT', 'DELETE')
           and ${POSTGRES_PROJECT_FILE_HISTORY_MATCH}
           and (tx.committed_at, tx.transaction_id) <= (target.committed_at, target.transaction_id)
         order by tx.committed_at desc, tx.transaction_id desc
         limit 1
       ),
       resolved_files as (
         select distinct on (manifest.file_id)
                manifest.project_id, manifest.resource_id, manifest.file_id, manifest.file_name, manifest.mime_type,
                manifest.size_bytes, manifest.sha256, manifest.created_at, manifest.created_by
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
           and tx.status = 'committed'
           and ${POSTGRES_PROJECT_FILE_HISTORY_MATCH}
           and (tx.committed_at, tx.transaction_id) <= (target.committed_at, target.transaction_id)
           and (
             reset.transaction_id is null
             or (tx.committed_at, tx.transaction_id) >= (reset.committed_at, reset.transaction_id)
           )
         order by manifest.file_id, tx.committed_at desc, tx.transaction_id desc, manifest.created_at desc
       )
       select project_id, resource_id, file_id, file_name, mime_type, size_bytes, sha256, created_at, created_by
       from resolved_files
       ${cursorPredicate}
       order by created_at asc, file_id asc
       limit $${limitParam}`,
      params
    );
    const rows = result.rows.slice(0, limit);
    const files = rows.map(projectResourceFileMetadataFromRow);
    const lastFile = files[files.length - 1];
    const hasMore = result.rows.length > limit;
    return {
      files,
      total: files.length + (hasMore ? 1 : 0),
      totalMode: "lower_bound",
      limit,
      ...(hasMore && lastFile ? { nextCursor: encodeProjectResourceFileCursor(lastFile) } : {})
    };
  }

  private async listFilesAtBranch(
    namespace: string,
    projectId: string,
    resourceId: string,
    options: PlatformProjectResourceFileListOptions
  ): Promise<PlatformProjectResourceFileListPage> {
    const tenant = platformTenantScope(options);
    const limit = boundedProjectResourceFileListLimit(options.limit);
    const cursor = options.cursor ? decodeProjectResourceFileCursor(options.cursor) : undefined;
    const branchNames = projectResourceFileBranchResolutionChain(String(options.branchName), options.fallbackBranchNames ?? []);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace, projectId, resourceId, branchNames];
    let cursorPredicate = "";
    if (cursor) {
      const createdAtParam = params.length + 1;
      const fileIdParam = params.length + 2;
      cursorPredicate = `where (
         created_at > $${createdAtParam}::timestamptz
         or (created_at = $${createdAtParam}::timestamptz and file_id > $${fileIdParam})
       )`;
      params.push(cursor.createdAt, cursor.fileId);
    }
    params.push(limit + 1);
    const limitParam = params.length;
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `with requested_branches as (
         select branch_name, branch_rank
         from unnest($6::text[]) with ordinality as requested(branch_name, branch_rank)
       ),
       branch_pointer as (
         select requested.branch_name, requested.branch_rank, branch.transaction_id, branch.transaction_committed_at
         from requested_branches requested
         join platform_project_resource_file_branches branch
           on branch.organization_id = $1
          and branch.space_id = $2
          and branch.namespace = $3
          and branch.project_id = $4
          and branch.resource_id = $5
          and branch.branch_name = requested.branch_name
         where branch.transaction_id is not null
           and branch.transaction_committed_at is not null
         order by requested.branch_rank asc
         limit 1
       ),
       target_transaction as (
         select tx.committed_at, tx.transaction_id, branch.branch_name as resolved_branch_name,
                ${POSTGRES_PROJECT_FILE_HISTORY_TARGET_COLUMNS}
         from platform_project_resource_file_transactions tx
         join branch_pointer branch
           on branch.transaction_id = tx.transaction_id
          and branch.transaction_committed_at = tx.committed_at
         where tx.organization_id = $1
           and tx.space_id = $2
           and tx.namespace = $3
           and tx.project_id = $4
           and tx.resource_id = $5
           and tx.status = 'committed'
         order by tx.committed_at desc, tx.transaction_id desc
         limit 1
       ),
       reset_transaction as (
         select tx.committed_at, tx.transaction_id
         from platform_project_resource_file_transactions tx
         cross join target_transaction target
         where tx.organization_id = $1
           and tx.space_id = $2
           and tx.namespace = $3
           and tx.project_id = $4
           and tx.resource_id = $5
           and tx.status = 'committed'
           and tx.transaction_type in ('SNAPSHOT', 'DELETE')
           and ${POSTGRES_PROJECT_FILE_HISTORY_MATCH}
           and (tx.committed_at, tx.transaction_id) <= (target.committed_at, target.transaction_id)
         order by tx.committed_at desc, tx.transaction_id desc
         limit 1
       ),
       resolved_files as (
         select distinct on (manifest.file_id)
                manifest.project_id, manifest.resource_id, manifest.file_id, manifest.file_name, manifest.mime_type,
                manifest.size_bytes, manifest.sha256, manifest.created_at, manifest.created_by, target.resolved_branch_name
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
           and tx.status = 'committed'
           and ${POSTGRES_PROJECT_FILE_HISTORY_MATCH}
           and (tx.committed_at, tx.transaction_id) <= (target.committed_at, target.transaction_id)
           and (
             reset.transaction_id is null
             or (tx.committed_at, tx.transaction_id) >= (reset.committed_at, reset.transaction_id)
           )
         order by manifest.file_id, tx.committed_at desc, tx.transaction_id desc, manifest.created_at desc
       )
       select project_id, resource_id, file_id, file_name, mime_type, size_bytes, sha256, created_at, created_by, resolved_branch_name
       from resolved_files
       ${cursorPredicate}
       order by created_at asc, file_id asc
       limit $${limitParam}`,
      params
    );
    const rows = result.rows.slice(0, limit);
    const files = rows.map(projectResourceFileMetadataFromRow);
    const lastFile = files[files.length - 1];
    const hasMore = result.rows.length > limit;
    return {
      files,
      total: files.length + (hasMore ? 1 : 0),
      totalMode: "lower_bound",
      limit,
      branchName: branchNames[0],
      ...(branchNames.length > 1 ? { fallbackBranchNames: branchNames.slice(1) } : {}),
      ...(rows[0]?.resolved_branch_name ? { resolvedBranchName: String(rows[0].resolved_branch_name) } : {}),
      ...(hasMore && lastFile ? { nextCursor: encodeProjectResourceFileCursor(lastFile) } : {})
    };
  }

  async getFileMetadata(
    namespace: string,
    projectId: string,
    resourceId: string,
    fileId: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<PlatformProjectResourceFileMetadata | null> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select project_id, resource_id, file_id, file_name, mime_type, size_bytes, sha256, created_at, created_by
       from platform_project_resource_files
       where organization_id = $1 and space_id = $2 and namespace = $3 and project_id = $4 and resource_id = $5 and file_id = $6`,
      [tenant.organizationId, tenant.spaceId, namespace, projectId, resourceId, fileId]
    );
    const row = result.rows[0];
    return row ? projectResourceFileMetadataFromRow(row) : null;
  }

  async findFilesBySha256(
    namespace: string,
    projectId: string,
    sha256: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<PlatformProjectResourceFileMetadata[]> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select project_id, resource_id, file_id, file_name, mime_type, size_bytes, sha256, created_at, created_by
       from platform_project_resource_files
       where organization_id = $1 and space_id = $2 and namespace = $3 and project_id = $4 and sha256 = $5
       order by created_at asc, resource_id asc, file_id asc
       limit 100`,
      [tenant.organizationId, tenant.spaceId, namespace, projectId, sha256]
    );
    return result.rows.map(projectResourceFileMetadataFromRow);
  }

  async getFileStorageReference(
    namespace: string,
    projectId: string,
    resourceId: string,
    fileId: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<PlatformProjectResourceFileStorageManifest | null> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select project_id, resource_id, file_id, file_name, mime_type, size_bytes, sha256,
              storage_kind, blob_ref, blob_metadata, created_at, created_by
       from platform_project_resource_files
       where organization_id = $1 and space_id = $2 and namespace = $3 and project_id = $4 and resource_id = $5 and file_id = $6`,
      [tenant.organizationId, tenant.spaceId, namespace, projectId, resourceId, fileId]
    );
    const row = result.rows[0];
    return row ? projectResourceFileStorageManifestFromRow(row) : null;
  }

  async getFileStorageReferenceAtTransaction(
    namespace: string,
    projectId: string,
    resourceId: string,
    transactionId: string,
    fileId: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<PlatformProjectResourceFileStorageManifest | null> {
    await this.ready();
    const result = await readPostgresProjectResourceFileStorageAtTransaction({
      pool: this.pool,
      namespace,
      projectId,
      resourceId,
      transactionId,
      fileId,
      tenantScope
    });
    return result?.manifest ?? null;
  }

  async readFileStorageAtTransaction(
    namespace: string,
    projectId: string,
    resourceId: string,
    transactionId: string,
    fileId: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<PlatformProjectResourceFileStorageRead | null> {
    await this.ready();
    return readPostgresProjectResourceFileStorageAtTransaction({
      pool: this.pool,
      namespace,
      projectId,
      resourceId,
      transactionId,
      fileId,
      tenantScope,
      includeSharedContent: true
    });
  }

  async readFile(
    namespace: string,
    projectId: string,
    resourceId: string,
    fileId: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<PlatformProjectResourceFileBlob | null> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      activeProjectResourceFileReadSql("content"),
      [tenant.organizationId, tenant.spaceId, namespace, projectId, resourceId, fileId]
    );
    const row = result.rows[0];
    if (!row) return null;
    const metadata = projectResourceFileMetadataFromRow(row);
    const sharedContent = postgresProjectResourceFileSharedContentFromRow(row);
    if (sharedContent) {
      assertProjectResourceFileContentIntegrity(metadata, sharedContent);
      return { ...metadata, content: sharedContent };
    }
    if (!row.content) {
      throw new Error(`project resource file ${fileId} is stored as ${String(row.storage_kind)} but blob storage is not attached`);
    }
    return { ...metadata, content: Buffer.isBuffer(row.content) ? row.content : Buffer.from(row.content) };
  }

  async *streamFile(
    namespace: string,
    projectId: string,
    resourceId: string,
    fileId: string,
    tenantScope: PlatformTenantScope = {}
  ): AsyncIterable<Buffer> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const chunkSize = 1024 * 1024;
    let offset = 1; // PostgreSQL substring is 1-based
    let streamSha256: string | undefined;

    while (true) {
      const result = await queryPostgresTenant(
        this.pool,
        tenant,
        activeProjectResourceFileReadSql("chunk"),
        [tenant.organizationId, tenant.spaceId, namespace, projectId, resourceId, fileId, offset, chunkSize]
      );
      const row = result.rows[0];
      if (!row) break;
      if (streamSha256 !== undefined && streamSha256 !== row.sha256) {
        throw new PlatformProjectError("resource file integrity check failed", 500);
      }
      streamSha256 = row.sha256;
      const sharedContent = postgresProjectResourceFileSharedContentFromRow(row);
      if (sharedContent) {
        // Verify the bounded value before yielding its first slice.
        assertProjectResourceFileContentIntegrity(projectResourceFileMetadataFromRow(row), sharedContent);
        for (let start = offset - 1; start < sharedContent.length; start += chunkSize) {
          yield sharedContent.subarray(start, start + chunkSize);
        }
        break;
      }
      const chunk = row.chunk;
      if (!chunk && row.storage_kind !== "postgres-bytea") {
        throw new Error(`project resource file ${fileId} is stored as ${String(row.storage_kind)} but blob storage is not attached`);
      }
      if (!chunk || chunk.length === 0) {
        break;
      }
      yield Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      if (chunk.length < chunkSize) {
        break;
      }
      offset += chunkSize;
    }
  }
}
