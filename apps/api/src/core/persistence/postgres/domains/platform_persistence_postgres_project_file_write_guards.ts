import type pg from "pg";
import { platformAccountProjectFileQuotaBytes } from "#shared/projects";
import type {
  PlatformProjectResourceFilesAppendOperation,
  PlatformProjectResourceFilesCompactOperation,
  PlatformProjectResourceFilesReplaceOperation
} from "../../../../platform/projects/files/platform_project_resource_file_persistence.js";
import { DEFAULT_PROJECT_RESOURCE_FILE_BRANCH_NAME } from "../../../../platform/projects/files/platform_project_resource_file_persistence.js";
import { projectObjectEditJournalQuery } from "../../../../platform/projects/model/platform_project_object_edit_journal.js";
import { freeApplicationHasPublicationFiles } from "../../../../platform/projects/resources/platform_free_application_publication_guard.js";
import type { ResolvedPlatformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { PlatformPersistenceConflictError, PlatformProjectFileQuotaError } from "../../platform_persistence_helpers.js";
import { reportProjectFileQuotaDenial, type PlatformProjectFileQuota } from "../../platform_project_file_quota_observability.js";
import { serializedPostgresJsonbValue } from "../platform_persistence_postgres_jsonb_batches.js";
import { iso } from "../platform_persistence_postgres_model.js";
import type { PostgresProjectFileQuotaPolicy } from "../platform_persistence_postgres_project_file_quota_policy.js";

const defaultProjectFileQuota: PlatformProjectFileQuota = {
  limitBytes: platformAccountProjectFileQuotaBytes(),
  limitSource: "account_default"
};

/** Lock the canonical resource before the file scope, in the same order as resource deletion. */
export async function assertPostgresProjectResourceFileCompactionTarget(
  client: pg.PoolClient,
  tenant: ResolvedPlatformTenantScope,
  operation: PlatformProjectResourceFilesCompactOperation
): Promise<void> {
  const { rows: [target] } = await client.query(
    `select status, updated_at, body ->> 'resourceType' as resource_type, body -> 'metadata' as metadata
     from platform_resources
     where (organization_id, space_id, namespace, project_id) = ($1, $2, $3, $4)
       and resource_id = 'project-resource/' || $4 || '/' || $5 and kind_id = 'platform.project-resource'
     for share`,
    [tenant.organizationId, tenant.spaceId, operation.namespace, operation.projectId, operation.resourceId]
  );
  const expected = operation.expectedResourceUpdatedAt;
  if (!target && expected === undefined) return;
  if (!target || target.status === "archived" || target.status === "deleted"
    || (expected !== undefined && iso(target.updated_at) !== expected)) {
    throw new PlatformPersistenceConflictError("Project resource changed before file history compaction.");
  }
  if (target.resource_type === "runtime-free-application" && freeApplicationHasPublicationFiles(target.metadata)) {
    throw new PlatformPersistenceConflictError("Published free application file history must be retained.");
  }
}

/** A new file head without a journal entry would break the recorded edit chain. */
export async function assertPostgresProjectFileCompactionPreservesObjectEditHistory(
  client: pg.PoolClient,
  tenant: ResolvedPlatformTenantScope,
  operation: PlatformProjectResourceFilesCompactOperation
): Promise<void> {
  const journal = projectObjectEditJournalQuery({
    ...tenant,
    namespace: operation.namespace,
    projectId: operation.projectId,
    resourceId: operation.resourceId
  });
  const { rows } = await client.query(
    `select 1 from platform_transactions
     where (organization_id, space_id, namespace, area, stream) = ($1, $2, $3, $4, $5)
     limit 1`,
    [journal.organizationId, journal.spaceId, journal.namespace, journal.area, journal.stream]
  );
  if (rows.length) {
    throw new PlatformPersistenceConflictError("Project file history is required by its Object edit journal.");
  }
}

/** Guarded file writes must still match the locked source head. */
export async function assertPostgresProjectResourceFileSourceHead(
  client: pg.PoolClient,
  tenant: ResolvedPlatformTenantScope,
  operation: PlatformProjectResourceFilesReplaceOperation | PlatformProjectResourceFilesAppendOperation
): Promise<void> {
  const expectedId = operation.expectedSourceTransactionId;
  const expectedAt = operation.expectedSourceTransactionCommittedAt;
  if (expectedId === undefined && expectedAt === undefined) return;
  if (!expectedId?.trim() || expectedId.length > 300 || !expectedAt || !Number.isFinite(Date.parse(expectedAt))) {
    throw new PlatformPersistenceConflictError("A guarded project-file write requires both a valid source transaction id and committedAt.");
  }
  const head = await client.query(
    `select branch.transaction_id, branch.transaction_committed_at
     from platform_project_resource_file_branches branch
     join platform_project_resource_file_transactions committed
       on (committed.organization_id, committed.space_id, committed.namespace, committed.project_id,
           committed.resource_id, committed.transaction_id, committed.committed_at) =
          (branch.organization_id, branch.space_id, branch.namespace, branch.project_id,
           branch.resource_id, branch.transaction_id, branch.transaction_committed_at)
      and committed.status = 'committed'
     where branch.organization_id = $1 and branch.space_id = $2 and branch.namespace = $3
       and branch.project_id = $4 and branch.resource_id = $5 and branch.branch_name = $6
     limit 1`,
    [tenant.organizationId, tenant.spaceId, operation.namespace, operation.projectId, operation.resourceId,
      DEFAULT_PROJECT_RESOURCE_FILE_BRANCH_NAME]
  );
  const current = head.rows[0];
  if (!current || current.transaction_id !== expectedId || current.transaction_committed_at === null
    || current.transaction_committed_at === undefined
    || iso(current.transaction_committed_at) !== new Date(expectedAt).toISOString()) {
    throw new PlatformPersistenceConflictError("The project-file source head changed before its guarded write; reload and review the source.");
  }
}

/** Read committed usage after acquiring the account locks across projects. */
export async function assertPostgresProjectFileQuota(
  client: pg.PoolClient,
  tenant: ResolvedPlatformTenantScope,
  operation: PlatformProjectResourceFilesAppendOperation | PlatformProjectResourceFilesReplaceOperation,
  resolveQuota?: PostgresProjectFileQuotaPolicy
): Promise<void> {
  const files = new Map(operation.files.map(file => [file.fileId, file]));
  if (!files.size) return;
  const incoming = new Map<string, bigint>();
  for (const file of files.values()) {
    incoming.set(file.createdBy, (incoming.get(file.createdBy) ?? 0n) + BigInt(file.sizeBytes));
  }
  const users = await client.query<{ user_id: string }>(
    "select user_id from platform_auth_users where organization_id = $1 and user_id = any($2::text[])",
    [tenant.organizationId, [...incoming.keys()]]
  );
  const accountIds = users.rows.map(row => row.user_id).sort();
  if (!accountIds.length) return;
  for (const accountId of accountIds) {
    // Preserve the JSON tuple used by concurrent writers during a rolling update.
    const lockKey = serializedPostgresJsonbValue(
      ["project-file-quota", tenant.organizationId, tenant.spaceId, accountId],
      { valueLabel: "project file quota lock key" }
    ).json;
    await client.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [lockKey]);
  }
  const usage = await client.query<{ created_by: string; used: string; replaced: string }>(
    `select created_by, sum(size_bytes)::text as used,
       coalesce(sum(size_bytes) filter (
         where namespace = $4 and project_id = $5 and resource_id = $6
           and ($7::boolean or file_id = any($8::text[]))
       ), 0)::text as replaced
     from platform_project_resource_files
     where organization_id = $1 and space_id = $2 and created_by = any($3::text[])
     group by created_by`,
    [tenant.organizationId, tenant.spaceId, accountIds, operation.namespace, operation.projectId,
      operation.resourceId, operation.kind === "project-resource-files.replace", [...files.keys()]]
  );
  const totals = new Map(usage.rows.map(row => [row.created_by, row]));
  const accountQuotas = await resolveQuota?.(client, tenant, accountIds);
  for (const accountId of accountIds) {
    const total = totals.get(accountId);
    const used = BigInt(total?.used ?? "0");
    const added = incoming.get(accountId)!;
    const replaced = BigInt(total?.replaced ?? "0");
    const growth = added - replaced;
    const projected = used + growth;
    const quota = accountQuotas?.get(accountId) ?? defaultProjectFileQuota;
    if (growth > 0n && projected > BigInt(quota.limitBytes)) {
      reportProjectFileQuotaDenial({ operation: operation.kind, ...quota,
        usedBytes: used.toString(), incomingBytes: added.toString(), replacedBytes: replaced.toString(),
        growthBytes: growth.toString(), projectedBytes: projected.toString() });
      throw new PlatformProjectFileQuotaError(quota.limitBytes);
    }
  }
}
