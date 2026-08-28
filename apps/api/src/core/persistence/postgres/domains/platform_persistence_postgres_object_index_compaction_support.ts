import pg from "pg";
import type { PlatformObjectIndexSnapshotCompactionResult } from "../../../../platform/objects/platform_object_index_persistence.js";
import { envValue } from "../../../runtime/runtime_env.js";
import { writeBatchTransactionGuardStatements } from "../platform_persistence_postgres_model.js";

type Tenant = { organizationId: string; spaceId: string };

export async function withObjectIndexCompactionTransaction<T>(
  client: pg.PoolClient,
  tenant: Tenant,
  namespace: string,
  statementTimeoutMs: number,
  task: () => Promise<T>
): Promise<T> {
  await client.query("begin");
  try {
    for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
    await client.query(`set local statement_timeout = '${statementTimeoutMs}ms'`);
    await client.query(
      "select pg_advisory_xact_lock(hashtext($1), hashtext($2 || ':' || $3 || ':object-index'))",
      [tenant.organizationId, tenant.spaceId, namespace]
    );
    const result = await task();
    await client.query("commit");
    return result;
  } catch (error) {
    await client.query("rollback");
    throw error;
  }
}

export function objectIndexDeltaSquashDepth(): number {
  const parsed = Number(envValue("PLATFORM_OBJECT_INDEX_DELTA_SQUASH_DEPTH") ?? 16);
  return Number.isSafeInteger(parsed) ? Math.max(2, Math.min(parsed, 64)) : 16;
}

export function objectIndexRetainedSnapshots(value: number | undefined): number {
  return boundedEnvInteger(value, "PLATFORM_OBJECT_INDEX_RETAINED_SNAPSHOTS", 1, 1, 100);
}

export function objectIndexPruneBatchSize(value: number | undefined): number {
  return boundedEnvInteger(value, "PLATFORM_OBJECT_INDEX_PRUNE_BATCH_SIZE", 1, 1, 1);
}

export function objectIndexCompactionMutationRowLimit(): number {
  return boundedEnvInteger(undefined, "PLATFORM_OBJECT_INDEX_COMPACTION_MUTATION_ROW_LIMIT", 25_000, 1_000, 100_000);
}

export function objectIndexCompactionStatementTimeoutMs(): number {
  return boundedEnvInteger(undefined, "PLATFORM_OBJECT_INDEX_COMPACTION_STATEMENT_TIMEOUT_MS", 30_000, 1_000, 300_000);
}

export async function objectIndexDeltaSquashWithinMutationBudget(
  client: pg.PoolClient,
  tenant: Tenant,
  namespace: string,
  latestSnapshotId: string,
  mutationRowLimit: number
): Promise<boolean> {
  const scanLimit = mutationRowLimit + 1;
  const result = await client.query(
    `select
       (select count(*)::int from (
          select 1 from platform_active_indexed_objects
          where organization_id = $1 and space_id = $2 and namespace = $3 limit $4
        ) rows) as object_rows,
       (select count(*)::int from (
          select 1 from platform_active_object_providers_view
          where organization_id = $1 and space_id = $2 and namespace = $3 limit $4
        ) rows) as provider_rows,
       (select count(*)::int from (
          select 1 from platform_active_object_links_view
          where organization_id = $1 and space_id = $2 and namespace = $3 limit $4
        ) rows) as link_rows,
       (select count(*)::int from (
          select 1 from platform_object_index_snapshot_object_refs
          where organization_id = $1 and space_id = $2 and namespace = $3
            and logical_snapshot_id = $5 limit $4
        ) rows) as existing_object_reference_rows,
       (select count(*)::int from (
          select 1 from platform_object_index_snapshot_provider_refs
          where organization_id = $1 and space_id = $2 and namespace = $3
            and logical_snapshot_id = $5 limit $4
        ) rows) as existing_provider_reference_rows,
       (select count(*)::int from (
          select 1 from platform_object_index_snapshot_link_refs
          where organization_id = $1 and space_id = $2 and namespace = $3
            and logical_snapshot_id = $5 limit $4
        ) rows) as existing_link_reference_rows`,
    [tenant.organizationId, tenant.spaceId, namespace, scanLimit, latestSnapshotId]
  );
  const row = result.rows[0] ?? {};
  // A squash replaces the old reference set before writing the new one. Both
  // sides are WAL-producing mutations, so deleted and replacement rows count.
  return 1
    + Number(row.object_rows ?? scanLimit)
    + Number(row.provider_rows ?? scanLimit)
    + Number(row.link_rows ?? scanLimit)
    + Number(row.existing_object_reference_rows ?? scanLimit)
    + Number(row.existing_provider_reference_rows ?? scanLimit)
    + Number(row.existing_link_reference_rows ?? scanLimit)
    <= mutationRowLimit;
}

export function objectIndexStorageSegmentGcFamilyBatchSize(mutationRowLimit: number): number {
  const configured = boundedEnvInteger(
    undefined,
    "PLATFORM_OBJECT_INDEX_STORAGE_SEGMENT_GC_BATCH_SIZE",
    500,
    100,
    5_000
  );
  return Math.min(configured, Math.max(1, Math.floor((mutationRowLimit - 1) / 3)));
}

export function objectIndexStorageSegmentGcScanSize(): number {
  return boundedEnvInteger(undefined, "PLATFORM_OBJECT_INDEX_STORAGE_SEGMENT_GC_SCAN_SIZE", 5_000, 500, 50_000);
}

export function emptyObjectIndexCompactionResult(
  retainedSnapshots: number,
  committedTransactions = 0,
  mutationRowLimit = objectIndexCompactionMutationRowLimit(),
  transactionStatementTimeoutMs = objectIndexCompactionStatementTimeoutMs()
): PlatformObjectIndexSnapshotCompactionResult {
  return {
    retainedSnapshots,
    staleSnapshotIds: [],
    deferredSnapshotIds: [],
    stalePrimitiveTransactionIds: [],
    deferredPrimitiveTransactionIds: [],
    snapshotRowsDeleted: 0,
    objectRowsDeleted: 0,
    linkRowsDeleted: 0,
    providerRowsDeleted: 0,
    primitiveRowsDeleted: 0,
    referenceRowsWritten: 0,
    storageSegmentsRetained: 0,
    deltaSquashDeferred: false,
    mutationRowLimit,
    committedTransactions,
    transactionStatementTimeoutMs
  };
}

function boundedEnvInteger(
  value: number | undefined,
  envName: string,
  defaultValue: number,
  minimum: number,
  maximum: number
): number {
  const candidate = value ?? Number(envValue(envName) ?? defaultValue);
  return Number.isFinite(candidate)
    ? Math.max(minimum, Math.min(maximum, Math.floor(candidate)))
    : defaultValue;
}
