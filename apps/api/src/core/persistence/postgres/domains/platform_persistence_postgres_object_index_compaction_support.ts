import pg from "pg";
import type { PlatformObjectIndexSnapshotCompactionResult } from "../../../../platform/objects/index/platform_object_index_persistence.js";
import { envValue } from "../../../runtime/runtime_env.js";
import { writeBatchTransactionGuardStatements } from "../platform_persistence_postgres_model.js";

type Tenant = { organizationId: string; spaceId: string };

export function unreferencedPhysicalLinkKeys(snapshot: "$4" | "segments.snapshot_id" | "(select snapshot_id from segment)"): string {
  const scope = "organization_id = $1 and space_id = $2 and namespace = $3";
  return `select link_key from platform_object_links where ${scope} and snapshot_id = ${snapshot}
    except
    select link_key from (
      select link_key from platform_active_object_links where ${scope} and snapshot_id = ${snapshot}
      union all
      select link_key from platform_object_index_snapshot_link_refs where ${scope} and physical_snapshot_id = ${snapshot}
    ) referenced`;
}

export async function selectLatestObjectIndexSnapshot(
  client: pg.PoolClient,
  tenant: Tenant,
  namespace: string
): Promise<{ snapshotId?: string; deltaDepth: number }> {
  const latest = await client.query(
    `select snapshot_id, delta_depth
     from platform_object_index_snapshots
     where organization_id = $1 and space_id = $2 and namespace = $3 and is_latest = true
     order by indexed_at desc, snapshot_id desc
     limit 1`,
    [tenant.organizationId, tenant.spaceId, namespace]
  );
  return {
    snapshotId: latest.rows[0]?.snapshot_id ? String(latest.rows[0].snapshot_id) : undefined,
    deltaDepth: Number(latest.rows[0]?.delta_depth ?? 0)
  };
}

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

export function objectIndexSnapshotHasNoChildrenSql(snapshotId: "$4" | "ranked.snapshot_id" | "segments.snapshot_id"): string {
  return `not exists (
    select 1 from platform_object_index_snapshots child
    where child.organization_id = $1 and child.space_id = $2 and child.namespace = $3
      and child.parent_snapshot_id = ${snapshotId}
  )`;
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
  // Squashing writes locator references. Counting through the payload views repeats their physical row joins.
  const result = await client.query(
    `select
       (select count(*)::int from (
          select 1 from platform_active_indexed_objects
          where organization_id = $1 and space_id = $2 and namespace = $3 limit $4
        ) rows) as object_rows,
       (select count(*)::int from (
          select 1 from platform_active_object_providers
          where organization_id = $1 and space_id = $2 and namespace = $3 limit $4
        ) rows) as provider_rows,
       (select count(*)::int from (
          select 1 from platform_active_object_links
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

export async function preserveRetiringLinkEndpoints(
  client: pg.PoolClient,
  tenant: Tenant,
  namespace: string,
  snapshotId: string,
  mutationRowLimit: number
): Promise<{ complete: boolean; written: number }> {
  const batchLimit = Math.min(mutationRowLimit, 2000);
  const result = await client.query<{ pending: number; written: number }>(
    `with reachable as (
       select link_key from platform_active_object_links
       where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id = $4
       union
       select link_key from platform_object_index_snapshot_link_refs
       where organization_id = $1 and space_id = $2 and namespace = $3 and physical_snapshot_id = $4
         and logical_snapshot_id <> $4
     ), uncaptured as materialized (
       select link_key from reachable
       except
       select link_key from platform_object_index_link_endpoint_refs
       where organization_id = $1 and space_id = $2 and namespace = $3 and link_snapshot_id = $4
     ), pending as materialized (
       select uncaptured.link_key, links.source_object_type_id, links.source_object_id,
              links.target_object_type_id, links.target_object_id,
              links.source_object_type_id || ':' || links.source_object_id as source_object_key,
              links.target_object_type_id || ':' || links.target_object_id as target_object_key
       from uncaptured
       cross join lateral (
         select stored.source_object_type_id, stored.source_object_id, stored.target_object_type_id, stored.target_object_id
         from platform_object_links stored
         where stored.organization_id = $1 and stored.space_id = $2 and stored.namespace = $3
           and stored.snapshot_id = $4 and stored.link_key = uncaptured.link_key
         limit 1
       ) links
       order by uncaptured.link_key
       limit $5
     ), batch as materialized (
       select * from pending order by link_key limit $6
     ), requested as (
       select array_agg(distinct endpoint.object_key) as object_keys
       from batch
       cross join lateral (values (batch.source_object_key), (batch.target_object_key)) endpoint(object_key)
       where endpoint.object_key is not null
     ), locations as materialized (
       select objects.object_key, objects.object_type_id, objects.object_id, objects.snapshot_id
       from requested
       cross join lateral platform_effective_indexed_objects_by_keys($1, $2, $3, $4, requested.object_keys) objects
     ), inserted as (
       insert into platform_object_index_link_endpoint_refs
         (organization_id, space_id, namespace, link_snapshot_id, link_key,
          source_object_key, source_physical_snapshot_id, target_object_key, target_physical_snapshot_id)
       select $1, $2, $3, $4, batch.link_key, batch.source_object_key, source.snapshot_id,
              batch.target_object_key, target.snapshot_id
       from batch
       left join locations source on source.object_key = batch.source_object_key
         and source.object_type_id = batch.source_object_type_id and source.object_id = batch.source_object_id
       left join locations target on target.object_key = batch.target_object_key
         and target.object_type_id = batch.target_object_type_id and target.object_id = batch.target_object_id
       returning 1
     )
     select (select count(*)::int from pending) as pending, (select count(*)::int from inserted) as written`,
    [tenant.organizationId, tenant.spaceId, namespace, snapshotId, batchLimit + 1, batchLimit]
  );
  const { pending, written } = result.rows[0]!;
  return { complete: pending <= batchLimit, written };
}

export function objectIndexStorageSegmentGcFamilyBatchSize(mutationRowLimit: number): number {
  const configured = boundedEnvInteger(
    undefined,
    "PLATFORM_OBJECT_INDEX_STORAGE_SEGMENT_GC_BATCH_SIZE",
    500,
    100,
    5_000
  );
  // Deleting a stored link can also delete its endpoint reference row.
  return Math.min(configured, Math.max(1, Math.floor((mutationRowLimit - 1) / 4)));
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
