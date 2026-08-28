import pg from "pg";
import type {
  PlatformObjectIndexSnapshotCompactionOptions,
  PlatformObjectIndexSnapshotCompactionResult
} from "../../../../platform/objects/platform_object_index_persistence.js";
import {
  releasePostgresTenantClient,
  setPostgresTenantContext
} from "../platform_persistence_postgres_tenant.js";
import { TRUSTED_OBJECT_INDEX_MAINTENANCE_SECURITY } from "../../../../platform/objects/platform_object_index_security_plan.js";
import {
  objectIndexCompactionMutationRowLimit,
  objectIndexCompactionStatementTimeoutMs,
  objectIndexDeltaSquashWithinMutationBudget,
  objectIndexDeltaSquashDepth,
  emptyObjectIndexCompactionResult,
  objectIndexPruneBatchSize,
  objectIndexRetainedSnapshots,
  objectIndexStorageSegmentGcFamilyBatchSize,
  objectIndexStorageSegmentGcScanSize,
  withObjectIndexCompactionTransaction
} from "./platform_persistence_postgres_object_index_compaction_support.js";

type Tenant = { organizationId: string; spaceId: string };

type LatestObjectIndexSnapshot = {
  snapshotId?: string;
  deltaDepth: number;
  referenceCompacted: boolean;
};

type ObjectIndexPrimitiveCleanupResult = {
  primitiveRowsDeleted: number;
  retiredTransactionIds: string[];
  deferredTransactionIds: string[];
};

type ObjectIndexDeltaSquashResult = {
  objectReferenceRowsWritten: number;
  providerReferenceRowsWritten: number;
  linkReferenceRowsWritten: number;
};

export async function compactPostgresObjectIndexSnapshots(
  pool: pg.Pool,
  namespace: string,
  options: PlatformObjectIndexSnapshotCompactionOptions = {}
): Promise<PlatformObjectIndexSnapshotCompactionResult> {
  const retainedSnapshots = objectIndexRetainedSnapshots(options.retainSnapshots);
  const retainedHistoricalSnapshots = retainedSnapshots - 1;
  const limit = objectIndexPruneBatchSize(options.limit);
  const mutationRowLimit = objectIndexCompactionMutationRowLimit();
  const transactionStatementTimeoutMs = objectIndexCompactionStatementTimeoutMs();
  const client = await pool.connect();
  let operationFailed = false;
  let committedTransactions = 0;
  try {
    const tenant = await setPostgresTenantContext(client, {
      ...options,
      security: TRUSTED_OBJECT_INDEX_MAINTENANCE_SECURITY
    });
    const runTransaction = async <T>(task: () => Promise<T>): Promise<T> => {
      const result = await withObjectIndexCompactionTransaction(
        client,
        tenant,
        namespace,
        transactionStatementTimeoutMs,
        task
      );
      committedTransactions += 1;
      return result;
    };

    const deltaSquash = await runTransaction(async () => {
      const latest = await selectLatestObjectIndexSnapshot(client, tenant, namespace);
      if (!latest.snapshotId) {
        return {
          latestSnapshotId: undefined,
          deltaSquashRequested: false,
          squashedDeltaLayers: false,
          referenceCompacted: false,
          referenceRowsWritten: 0,
          providerReferenceRowsWritten: 0,
          linkReferenceRowsWritten: 0
        };
      }
      const deltaSquashRequested = latest.deltaDepth >= objectIndexDeltaSquashDepth();
      const squashedDeltaLayers = deltaSquashRequested
        && await objectIndexDeltaSquashWithinMutationBudget(
          client,
          tenant,
          namespace,
          latest.snapshotId,
          mutationRowLimit
        );
      const references = squashedDeltaLayers
        ? await squashPostgresObjectIndexDeltaLayers(client, tenant, namespace, latest.snapshotId)
        : {
          objectReferenceRowsWritten: 0,
          providerReferenceRowsWritten: 0,
          linkReferenceRowsWritten: 0
        };
      return {
        latestSnapshotId: latest.snapshotId,
        deltaSquashRequested,
        squashedDeltaLayers,
        referenceCompacted: squashedDeltaLayers || latest.referenceCompacted,
        referenceRowsWritten: references.objectReferenceRowsWritten,
        providerReferenceRowsWritten: references.providerReferenceRowsWritten,
        linkReferenceRowsWritten: references.linkReferenceRowsWritten
      };
    });
    let latestSnapshotId = deltaSquash.latestSnapshotId;
    if (!latestSnapshotId) {
      return emptyObjectIndexCompactionResult(
        retainedSnapshots,
        committedTransactions,
        mutationRowLimit,
        transactionStatementTimeoutMs
      );
    }

    const storageSegmentGc = await runTransaction(() =>
      prunePostgresObjectIndexStorageSegments(
        client,
        tenant,
        namespace,
        objectIndexStorageSegmentGcFamilyBatchSize(mutationRowLimit),
        objectIndexStorageSegmentGcScanSize(),
        limit
      )
    );

    const retirementCandidates = await runTransaction(async () => {
      const latest = await selectLatestObjectIndexSnapshot(client, tenant, namespace);
      if (!latest.snapshotId) {
        return {
          latestSnapshotId: undefined,
          staleSnapshotIds: [] as string[]
        };
      }
      const staleSnapshotIds = await selectStaleSnapshotIds(client, {
        tenant,
        namespace,
        latestSnapshotId: latest.snapshotId,
        retainedHistoricalSnapshots,
        limit,
        referenceCompacted: deltaSquash.referenceCompacted
          && deltaSquash.latestSnapshotId === latest.snapshotId
      });
      return { latestSnapshotId: latest.snapshotId, staleSnapshotIds };
    });
    const retirement = {
      latestSnapshotId: retirementCandidates.latestSnapshotId,
      retiredSnapshotIds: [] as string[],
      deferredSnapshotIds: [] as string[],
      snapshotRowsDeleted: 0,
      objectRowsDeleted: 0,
      linkRowsDeleted: 0,
      providerRowsDeleted: 0,
      storageSegmentsRetained: 0
    };
    for (const staleSnapshotId of retirementCandidates.staleSnapshotIds) {
      const retired = await runTransaction(async () => {
        if (!await lockRetirableObjectIndexSnapshot(client, tenant, namespace, staleSnapshotId)) {
          return { state: "skipped" as const };
        }
        if (!await objectIndexSnapshotRetirementWithinMutationBudget(
          client,
          tenant,
          namespace,
          staleSnapshotId,
          mutationRowLimit
        )) {
          return { state: "deferred" as const };
        }
        return {
          state: "retired" as const,
          result: await retirePostgresObjectIndexSnapshot(
            client,
            tenant,
            namespace,
            staleSnapshotId
          )
        };
      });
      if (retired.state === "deferred") {
        retirement.deferredSnapshotIds.push(staleSnapshotId);
      } else if (retired.state === "retired") {
        retirement.snapshotRowsDeleted += retired.result.snapshotRowsDeleted;
        retirement.objectRowsDeleted += retired.result.objectRowsDeleted;
        retirement.linkRowsDeleted += retired.result.linkRowsDeleted;
        retirement.providerRowsDeleted += retired.result.providerRowsDeleted;
        retirement.storageSegmentsRetained += retired.result.storageSegmentsRetained;
        retirement.retiredSnapshotIds.push(staleSnapshotId);
      }
    }
    latestSnapshotId = retirement.latestSnapshotId ?? latestSnapshotId;

    const primitiveCleanup = await runTransaction(async (): Promise<ObjectIndexPrimitiveCleanupResult> => {
      const activePrimitiveTransactionId = await lockActivePrimitiveTransaction(
        client,
        tenant,
        namespace
      );
      if (!activePrimitiveTransactionId) {
        return { primitiveRowsDeleted: 0, retiredTransactionIds: [], deferredTransactionIds: [] };
      }
      const stalePrimitiveTransactionIds = await selectStalePrimitiveTransactionIds(client, {
        tenant,
        namespace,
        activePrimitiveTransactionId,
        retainedHistoricalSnapshots,
        limit
      });
      return deleteStaleObjectIndexPrimitives(
        client,
        tenant,
        namespace,
        stalePrimitiveTransactionIds,
        mutationRowLimit
      );
    });

    return {
      latestSnapshotId,
      retainedSnapshots,
      staleSnapshotIds: retirement.retiredSnapshotIds,
      deferredSnapshotIds: retirement.deferredSnapshotIds,
      stalePrimitiveTransactionIds: primitiveCleanup.retiredTransactionIds,
      deferredPrimitiveTransactionIds: primitiveCleanup.deferredTransactionIds,
      snapshotRowsDeleted: storageSegmentGc.snapshotRowsDeleted + retirement.snapshotRowsDeleted,
      objectRowsDeleted: storageSegmentGc.objectRowsDeleted + retirement.objectRowsDeleted,
      linkRowsDeleted: storageSegmentGc.linkRowsDeleted + retirement.linkRowsDeleted,
      providerRowsDeleted: storageSegmentGc.providerRowsDeleted + retirement.providerRowsDeleted,
      primitiveRowsDeleted: primitiveCleanup.primitiveRowsDeleted,
      referenceRowsWritten: deltaSquash.referenceRowsWritten,
      providerReferenceRowsWritten: deltaSquash.providerReferenceRowsWritten,
      linkReferenceRowsWritten: deltaSquash.linkReferenceRowsWritten,
      storageSegmentsRetained: retirement.storageSegmentsRetained,
      deltaSquashDeferred: deltaSquash.deltaSquashRequested && !deltaSquash.squashedDeltaLayers,
      mutationRowLimit,
      committedTransactions,
      transactionStatementTimeoutMs
    };
  } catch (error) {
    operationFailed = true;
    throw error;
  } finally {
    await releasePostgresTenantClient(client, operationFailed);
  }
}

async function selectLatestObjectIndexSnapshot(
  client: pg.PoolClient,
  tenant: Tenant,
  namespace: string
): Promise<LatestObjectIndexSnapshot> {
  const latest = await client.query(
    `select snapshot_id, delta_depth,
            coalesce((payload ->> 'objectReferenceCompacted')::boolean, false)
              and coalesce((payload ->> 'providerReferenceCompacted')::boolean, false)
              and coalesce((payload ->> 'linkReferenceCompacted')::boolean, false) as reference_compacted
     from platform_object_index_snapshots
     where organization_id = $1 and space_id = $2 and namespace = $3 and is_latest = true
     order by indexed_at desc, snapshot_id desc
     limit 1`,
    [tenant.organizationId, tenant.spaceId, namespace]
  );
  return {
    snapshotId: latest.rows[0]?.snapshot_id ? String(latest.rows[0].snapshot_id) : undefined,
    deltaDepth: Number(latest.rows[0]?.delta_depth ?? 0),
    referenceCompacted: latest.rows[0]?.reference_compacted === true
  };
}

async function objectIndexSnapshotRetirementWithinMutationBudget(
  client: pg.PoolClient,
  tenant: Tenant,
  namespace: string,
  snapshotId: string,
  mutationRowLimit: number
): Promise<boolean> {
  const scanLimit = mutationRowLimit + 1;
  const result = await client.query(
    `select
       (select count(*)::int from (
          select 1 from platform_object_index_snapshot_object_refs
          where organization_id = $1 and space_id = $2 and namespace = $3 and logical_snapshot_id = $4 limit $5
        ) rows) as object_reference_rows,
       (select count(*)::int from (
          select 1 from platform_object_index_snapshot_provider_refs
          where organization_id = $1 and space_id = $2 and namespace = $3 and logical_snapshot_id = $4 limit $5
        ) rows) as provider_reference_rows,
       (select count(*)::int from (
          select 1 from platform_object_index_snapshot_link_refs
          where organization_id = $1 and space_id = $2 and namespace = $3 and logical_snapshot_id = $4 limit $5
        ) rows) as link_reference_rows,
       (select count(*)::int from (
          select 1 from platform_indexed_objects
          where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id = $4 limit $5
        ) rows) as object_rows,
       (select count(*)::int from (
          select 1 from platform_object_providers
          where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id = $4 limit $5
        ) rows) as provider_rows,
       (select count(*)::int from (
          select 1 from platform_object_links
          where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id = $4 limit $5
        ) rows) as link_rows`,
    [tenant.organizationId, tenant.spaceId, namespace, snapshotId, scanLimit]
  );
  return 1
    + Number(result.rows[0]?.object_reference_rows ?? scanLimit)
    + Number(result.rows[0]?.provider_reference_rows ?? scanLimit)
    + Number(result.rows[0]?.link_reference_rows ?? scanLimit)
    + Number(result.rows[0]?.object_rows ?? scanLimit)
    + Number(result.rows[0]?.provider_rows ?? scanLimit)
    + Number(result.rows[0]?.link_rows ?? scanLimit)
    <= mutationRowLimit;
}

async function lockRetirableObjectIndexSnapshot(
  client: pg.PoolClient,
  tenant: Tenant,
  namespace: string,
  snapshotId: string
): Promise<boolean> {
  const result = await client.query(
    `select 1
       from platform_object_index_snapshots
      where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id = $4
        and is_latest = false and is_storage_segment = false
      for update`,
    [tenant.organizationId, tenant.spaceId, namespace, snapshotId]
  );
  return result.rowCount === 1;
}

async function squashPostgresObjectIndexDeltaLayers(
  client: pg.PoolClient,
  tenant: Tenant,
  namespace: string,
  latestSnapshotId: string
): Promise<ObjectIndexDeltaSquashResult> {
  const params = [tenant.organizationId, tenant.spaceId, namespace, latestSnapshotId];
  await client.query(
    `delete from platform_object_index_snapshot_object_refs
     where organization_id = $1 and space_id = $2 and namespace = $3 and logical_snapshot_id = $4`,
    params
  );
  const references = await client.query(
    `insert into platform_object_index_snapshot_object_refs
      (organization_id, space_id, namespace, logical_snapshot_id, object_key, physical_snapshot_id)
     select organization_id, space_id, namespace, $4, object_key, snapshot_id
     from platform_active_indexed_objects
     where organization_id = $1 and space_id = $2 and namespace = $3
     on conflict (organization_id, space_id, namespace, logical_snapshot_id, object_key)
     do update set physical_snapshot_id = excluded.physical_snapshot_id, created_at = now()`,
    params
  );
  await client.query(
    `delete from platform_object_index_snapshot_provider_refs
     where organization_id = $1 and space_id = $2 and namespace = $3 and logical_snapshot_id = $4`,
    params
  );
  const providerReferences = await client.query(
    `insert into platform_object_index_snapshot_provider_refs
      (organization_id, space_id, namespace, logical_snapshot_id, provider_id, physical_snapshot_id)
     select organization_id, space_id, namespace, $4, provider_id, snapshot_id
     from platform_active_object_providers
     where organization_id = $1 and space_id = $2 and namespace = $3
     on conflict (organization_id, space_id, namespace, logical_snapshot_id, provider_id)
     do update set physical_snapshot_id = excluded.physical_snapshot_id, created_at = now()`,
    params
  );
  await client.query(
    `delete from platform_object_index_snapshot_link_refs
     where organization_id = $1 and space_id = $2 and namespace = $3 and logical_snapshot_id = $4`,
    params
  );
  const linkReferences = await client.query(
    `insert into platform_object_index_snapshot_link_refs
      (organization_id, space_id, namespace, logical_snapshot_id, link_key, physical_snapshot_id)
     select organization_id, space_id, namespace, $4, link_key, snapshot_id
     from platform_active_object_links
     where organization_id = $1 and space_id = $2 and namespace = $3
     on conflict (organization_id, space_id, namespace, logical_snapshot_id, link_key)
     do update set physical_snapshot_id = excluded.physical_snapshot_id, created_at = now()`,
    params
  );
  await client.query(
    `update platform_object_index_snapshots
     set parent_snapshot_id = null,
         replacement_data_source_prefix = null,
         delta_depth = 0,
         payload = (payload - 'parentSnapshotId' - 'replacementDataSourcePrefix' - 'deltaDepth')
                   || jsonb_build_object(
                        'deltaDepth', 0,
                        'referenceCompactedAt', now(),
                        'objectReferenceCompacted', true,
                        'providerReferenceCompacted', true,
                        'linkReferenceCompacted', true
                      )
     where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id = $4`,
    params
  );
  return {
    objectReferenceRowsWritten: references.rowCount ?? 0,
    providerReferenceRowsWritten: providerReferences.rowCount ?? 0,
    linkReferenceRowsWritten: linkReferences.rowCount ?? 0
  };
}

async function lockActivePrimitiveTransaction(
  client: pg.PoolClient,
  tenant: Tenant,
  namespace: string
): Promise<string | undefined> {
  const result = await client.query(
    `select payload_transaction_id
     from platform_dataset_kernel_primitives
     where organization_id = $1 and space_id = $2 and namespace = $3
       and primitive_type = 'platform_storage_kernel.primitive.active_view'
       and payload_dataset_id = 'object-index'
     order by updated_at desc, primitive_id desc
     limit 1 for update`,
    [tenant.organizationId, tenant.spaceId, namespace]
  );
  return result.rows[0]?.payload_transaction_id
    ? String(result.rows[0].payload_transaction_id)
    : undefined;
}

async function selectStaleSnapshotIds(
  client: pg.PoolClient,
  input: {
    tenant: Tenant;
    namespace: string;
    latestSnapshotId: string;
    retainedHistoricalSnapshots: number;
    limit: number;
    referenceCompacted: boolean;
  }
): Promise<string[]> {
  const result = await client.query(
    `with recursive ranked as (
       select ctid, snapshot_id, parent_snapshot_id,
              row_number() over (order by indexed_at desc, snapshot_id desc) as snapshot_rank
       from platform_object_index_snapshots
       where organization_id = $1 and space_id = $2 and namespace = $3
         and is_latest = false and is_storage_segment = false and snapshot_id <> $4
     ), protected_snapshots as (
       select snapshots.snapshot_id, snapshots.parent_snapshot_id
       from platform_object_index_snapshots snapshots
       where snapshots.organization_id = $1 and snapshots.space_id = $2 and snapshots.namespace = $3
         and snapshots.snapshot_id = $4
       union
       select snapshots.snapshot_id, snapshots.parent_snapshot_id
       from platform_object_index_snapshots snapshots
       join ranked retained on retained.snapshot_id = snapshots.snapshot_id
       where snapshots.organization_id = $1 and snapshots.space_id = $2 and snapshots.namespace = $3
         and retained.snapshot_rank <= $5
       union
       select parent.snapshot_id, parent.parent_snapshot_id
       from protected_snapshots protected
       join platform_object_index_snapshots parent
         on parent.organization_id = $1 and parent.space_id = $2 and parent.namespace = $3
        and parent.snapshot_id = protected.parent_snapshot_id
     ), stale_candidates as (
       select ranked.*
       from ranked
       where ranked.snapshot_rank > $5
         and not exists (
           select 1 from protected_snapshots protected
           where protected.snapshot_id = ranked.snapshot_id
         )
         and ($7::boolean or (
           not exists (
             select 1 from platform_active_indexed_objects active
             where active.organization_id = $1 and active.space_id = $2 and active.namespace = $3
               and active.snapshot_id = ranked.snapshot_id
           )
           and not exists (
             select 1 from platform_active_object_providers active
             where active.organization_id = $1 and active.space_id = $2 and active.namespace = $3
               and active.snapshot_id = ranked.snapshot_id
           )
           and not exists (
             select 1 from platform_active_object_links active
             where active.organization_id = $1 and active.space_id = $2 and active.namespace = $3
               and active.snapshot_id = ranked.snapshot_id
           )
         ))
     )
     select snapshots.snapshot_id
     from platform_object_index_snapshots snapshots
     join stale_candidates candidates on snapshots.ctid = candidates.ctid
     order by candidates.snapshot_rank asc
     limit $6
     for update of snapshots skip locked`,
    [
      input.tenant.organizationId,
      input.tenant.spaceId,
      input.namespace,
      input.latestSnapshotId,
      input.retainedHistoricalSnapshots,
      input.limit,
      input.referenceCompacted
    ]
  );
  return result.rows.map((row) => String(row.snapshot_id)).filter(Boolean);
}

async function retirePostgresObjectIndexSnapshot(
  client: pg.PoolClient,
  tenant: Tenant,
  namespace: string,
  snapshotId: string
): Promise<{
  snapshotRowsDeleted: number;
  objectRowsDeleted: number;
  linkRowsDeleted: number;
  providerRowsDeleted: number;
  storageSegmentsRetained: number;
}> {
  const params = [tenant.organizationId, tenant.spaceId, namespace, snapshotId];
  const retirement = await client.query(
    `update platform_object_index_snapshots
     set is_storage_segment = true,
         sealed_at = null,
         parent_snapshot_id = null,
         replacement_data_source_prefix = null,
         delta_depth = 0,
         payload = payload || jsonb_build_object('storageSegment', true, 'retiredAt', now())
     where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id = $4
       and is_latest = false`,
    params
  );
  if (retirement.rowCount !== 1) {
    throw new Error(`Object Index snapshot ${snapshotId} is not eligible for retirement`);
  }
  await client.query(
    `delete from platform_object_index_snapshot_object_refs
     where organization_id = $1 and space_id = $2 and namespace = $3 and logical_snapshot_id = $4`,
    params
  );
  await client.query(
    `delete from platform_object_index_snapshot_provider_refs
     where organization_id = $1 and space_id = $2 and namespace = $3 and logical_snapshot_id = $4`,
    params
  );
  await client.query(
    `delete from platform_object_index_snapshot_link_refs
     where organization_id = $1 and space_id = $2 and namespace = $3 and logical_snapshot_id = $4`,
    params
  );
  const links = await client.query(
    `delete from platform_object_links links
     where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id = $4
       and not exists (
         select 1 from platform_active_object_links active
         where active.organization_id = links.organization_id and active.space_id = links.space_id
            and active.namespace = links.namespace and active.snapshot_id = links.snapshot_id
            and active.link_key = links.link_key
        )
        and not exists (
          select 1 from platform_object_index_snapshot_link_refs refs
          where refs.organization_id = links.organization_id and refs.space_id = links.space_id
            and refs.namespace = links.namespace and refs.physical_snapshot_id = links.snapshot_id
            and refs.link_key = links.link_key
        )`,
    params
  );
  const providers = await client.query(
    `delete from platform_object_providers providers
     where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id = $4
       and not exists (
         select 1 from platform_active_object_providers active
         where active.organization_id = providers.organization_id and active.space_id = providers.space_id
            and active.namespace = providers.namespace and active.snapshot_id = providers.snapshot_id
            and active.provider_id = providers.provider_id
        )
        and not exists (
          select 1 from platform_object_index_snapshot_provider_refs refs
          where refs.organization_id = providers.organization_id and refs.space_id = providers.space_id
            and refs.namespace = providers.namespace and refs.physical_snapshot_id = providers.snapshot_id
            and refs.provider_id = providers.provider_id
        )`,
    params
  );
  const objectRetention = await client.query(
    `select exists (
       select 1 from platform_object_index_snapshot_object_refs refs
       where refs.organization_id = $1 and refs.space_id = $2 and refs.namespace = $3
         and refs.physical_snapshot_id = $4
     ) or exists (
       select 1 from platform_active_indexed_objects active
       where active.organization_id = $1 and active.space_id = $2 and active.namespace = $3
         and active.snapshot_id = $4
     ) as retained`,
    params
  );
  const objects = objectRetention.rows[0]?.retained === true
    ? { rowCount: 0 }
    : await client.query(
      `delete from platform_indexed_objects
       where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id = $4`,
      params
    );
  const survivors = await client.query(
    `select exists (
       select 1 from platform_indexed_objects
       where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id = $4
     ) or exists (
       select 1 from platform_object_providers
       where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id = $4
     ) or exists (
       select 1 from platform_object_links
       where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id = $4
     ) as retained`,
    params
  );
  const retained = survivors.rows[0]?.retained === true;
  let snapshotRowsDeleted = 0;
  if (retained) {
    // The snapshot was transitioned to an unsealed storage segment before any
    // physical rows were removed. Remaining referenced rows stay GC-eligible.
  } else {
    const snapshot = await client.query(
      `delete from platform_object_index_snapshots
       where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id = $4
         and is_latest = false`,
      params
    );
    snapshotRowsDeleted = snapshot.rowCount ?? 0;
  }
  return {
    snapshotRowsDeleted,
    objectRowsDeleted: objects.rowCount ?? 0,
    linkRowsDeleted: links.rowCount ?? 0,
    providerRowsDeleted: providers.rowCount ?? 0,
    storageSegmentsRetained: retained ? 1 : 0
  };
}

async function prunePostgresObjectIndexStorageSegments(
  client: pg.PoolClient,
  tenant: Tenant,
  namespace: string,
  rowLimit: number,
  scanLimit: number,
  snapshotLimit: number
): Promise<{
  objectRowsDeleted: number;
  providerRowsDeleted: number;
  linkRowsDeleted: number;
  snapshotRowsDeleted: number;
}> {
  const params = [tenant.organizationId, tenant.spaceId, namespace, rowLimit, scanLimit];
  const links = await client.query(
    `with candidates as (
       select links.ctid
       from platform_object_links links
       join platform_object_index_snapshots segments
         on segments.organization_id = links.organization_id and segments.space_id = links.space_id
        and segments.namespace = links.namespace and segments.snapshot_id = links.snapshot_id
       where links.organization_id = $1 and links.space_id = $2 and links.namespace = $3
         and segments.is_storage_segment = true
         and not exists (
           select 1 from platform_object_index_snapshot_link_refs refs
           where refs.organization_id = links.organization_id and refs.space_id = links.space_id
             and refs.namespace = links.namespace and refs.physical_snapshot_id = links.snapshot_id
             and refs.link_key = links.link_key
         )
         and not exists (
           select 1 from platform_active_object_links active
           where active.organization_id = links.organization_id and active.space_id = links.space_id
             and active.namespace = links.namespace and active.snapshot_id = links.snapshot_id
             and active.link_key = links.link_key
         )
       order by segments.indexed_at asc, segments.snapshot_id asc, links.link_key asc
       limit $4
       for update of links skip locked
     )
     delete from platform_object_links links
     using candidates
     where links.ctid = candidates.ctid`,
    params.slice(0, 4)
  );
  const providers = await client.query(
    `with candidates as (
       select providers.ctid
       from platform_object_providers providers
       join platform_object_index_snapshots segments
         on segments.organization_id = providers.organization_id and segments.space_id = providers.space_id
        and segments.namespace = providers.namespace and segments.snapshot_id = providers.snapshot_id
       where providers.organization_id = $1 and providers.space_id = $2 and providers.namespace = $3
         and segments.is_storage_segment = true
         and not exists (
           select 1 from platform_object_index_snapshot_provider_refs refs
           where refs.organization_id = providers.organization_id and refs.space_id = providers.space_id
             and refs.namespace = providers.namespace and refs.physical_snapshot_id = providers.snapshot_id
             and refs.provider_id = providers.provider_id
         )
         and not exists (
           select 1 from platform_active_object_providers active
           where active.organization_id = providers.organization_id and active.space_id = providers.space_id
             and active.namespace = providers.namespace and active.snapshot_id = providers.snapshot_id
             and active.provider_id = providers.provider_id
         )
       order by segments.indexed_at asc, segments.snapshot_id asc, providers.provider_id asc
       limit $4
       for update of providers skip locked
     )
     delete from platform_object_providers providers
     using candidates
     where providers.ctid = candidates.ctid`,
    params.slice(0, 4)
  );
  const objects = await client.query(
    `with segment as materialized (
       select segments.ctid as segment_ctid,
              segments.snapshot_id,
              coalesce(segments.payload ->> 'storageGcObjectKeyCursor', '') as object_key_cursor
       from platform_object_index_snapshots segments
       where segments.organization_id = $1 and segments.space_id = $2 and segments.namespace = $3
         and segments.is_storage_segment = true
         and exists (
           select 1 from platform_indexed_objects objects
           where objects.organization_id = segments.organization_id and objects.space_id = segments.space_id
             and objects.namespace = segments.namespace and objects.snapshot_id = segments.snapshot_id
         )
       order by coalesce(segments.payload ->> 'storageGcScannedAt', '') asc,
                segments.indexed_at asc,
                segments.snapshot_id asc
       limit 1
       for update of segments skip locked
     ), scanned as materialized (
       select objects.ctid, objects.organization_id, objects.space_id, objects.namespace,
              objects.snapshot_id, objects.object_key
       from platform_indexed_objects objects
       join segment on segment.snapshot_id = objects.snapshot_id
       where objects.organization_id = $1 and objects.space_id = $2 and objects.namespace = $3
         and objects.object_key > segment.object_key_cursor
       order by objects.object_key asc
       limit $5
       for update of objects skip locked
     ), candidates as (
       select scanned.ctid
       from scanned
       where not exists (
           select 1 from platform_object_index_snapshot_object_refs refs
           where refs.organization_id = scanned.organization_id and refs.space_id = scanned.space_id
             and refs.namespace = scanned.namespace and refs.physical_snapshot_id = scanned.snapshot_id
             and refs.object_key = scanned.object_key
         )
         and not exists (
           select 1 from platform_active_indexed_objects active
           where active.organization_id = scanned.organization_id and active.space_id = scanned.space_id
             and active.namespace = scanned.namespace and active.snapshot_id = scanned.snapshot_id
             and active.object_key = scanned.object_key
         )
       order by scanned.object_key asc
       limit $4
     ), deleted as (
       delete from platform_indexed_objects objects
       using candidates
       where objects.ctid = candidates.ctid
         and objects.organization_id = $1 and objects.space_id = $2 and objects.namespace = $3
       returning 1
     ), progress as (
       select segment.segment_ctid,
              count(scanned.ctid)::int as scanned_rows,
              max(scanned.object_key) as last_object_key,
              (select count(*)::int from deleted) as deleted_rows
       from segment
       left join scanned on true
       group by segment.segment_ctid
     )
     update platform_object_index_snapshots segments
     set payload = jsonb_set(
       jsonb_set(
         segments.payload,
         '{storageGcObjectKeyCursor}',
         to_jsonb(case when progress.scanned_rows < $5 then '' else coalesce(progress.last_object_key, '') end),
         true
       ),
       '{storageGcScannedAt}',
       to_jsonb(clock_timestamp()),
       true
     )
     from progress
     where segments.ctid = progress.segment_ctid
     returning progress.deleted_rows`,
    params
  );
  const snapshots = await client.query(
    `with candidates as (
       select segments.ctid
       from platform_object_index_snapshots segments
       where segments.organization_id = $1 and segments.space_id = $2 and segments.namespace = $3
         and segments.is_storage_segment = true
         and not exists (
           select 1 from platform_indexed_objects objects
           where objects.organization_id = segments.organization_id and objects.space_id = segments.space_id
             and objects.namespace = segments.namespace and objects.snapshot_id = segments.snapshot_id
         )
         and not exists (
           select 1 from platform_object_providers providers
           where providers.organization_id = segments.organization_id and providers.space_id = segments.space_id
             and providers.namespace = segments.namespace and providers.snapshot_id = segments.snapshot_id
         )
         and not exists (
           select 1 from platform_object_links links
           where links.organization_id = segments.organization_id and links.space_id = segments.space_id
             and links.namespace = segments.namespace and links.snapshot_id = segments.snapshot_id
         )
       order by segments.indexed_at asc, segments.snapshot_id asc
       limit $4
       for update of segments skip locked
     )
     delete from platform_object_index_snapshots segments
     using candidates
     where segments.ctid = candidates.ctid`,
    [tenant.organizationId, tenant.spaceId, namespace, snapshotLimit]
  );
  return {
    objectRowsDeleted: Number(objects.rows[0]?.deleted_rows ?? 0),
    providerRowsDeleted: providers.rowCount ?? 0,
    linkRowsDeleted: links.rowCount ?? 0,
    snapshotRowsDeleted: snapshots.rowCount ?? 0
  };
}

async function selectStalePrimitiveTransactionIds(
  client: pg.PoolClient,
  input: {
    tenant: Tenant;
    namespace: string;
    activePrimitiveTransactionId: string;
    retainedHistoricalSnapshots: number;
    limit: number;
  }
): Promise<string[]> {
  const result = await client.query(
    `with ranked_transactions as (
       select payload_transaction_id,
              row_number() over (order by updated_at desc, primitive_id desc) as transaction_rank
       from platform_dataset_kernel_primitives
       where organization_id = $1 and space_id = $2 and namespace = $3
         and primitive_type = 'platform_storage_kernel.primitive.dataset_transaction'
         and payload_dataset_id = 'object-index' and payload_source_provider = 'object_index'
         and payload_transaction_id is not null and payload_transaction_id <> $4
     )
     select payload_transaction_id from ranked_transactions
     where transaction_rank > $5 order by transaction_rank asc limit $6`,
    [
      input.tenant.organizationId,
      input.tenant.spaceId,
      input.namespace,
      input.activePrimitiveTransactionId,
      input.retainedHistoricalSnapshots,
      input.limit
    ]
  );
  return result.rows.map((row) => String(row.payload_transaction_id)).filter(Boolean);
}

async function deleteStaleObjectIndexPrimitives(
  client: pg.PoolClient,
  tenant: Tenant,
  namespace: string,
  transactionIds: string[],
  mutationRowLimit: number
): Promise<ObjectIndexPrimitiveCleanupResult> {
  if (!transactionIds.length) {
    return { primitiveRowsDeleted: 0, retiredTransactionIds: [], deferredTransactionIds: [] };
  }
  const primitives = await client.query<{ deleted: string | number }>(
    `with locked_events as materialized (
       select primitives.ctid, primitives.primitive_type
       from platform_dataset_kernel_primitives primitives
       where primitives.organization_id = $1 and primitives.space_id = $2 and primitives.namespace = $3
         and primitives.primitive_type = 'platform_storage_kernel.primitive.row_event'
         and primitives.payload_dataset_id = 'object-index'
         and primitives.payload_source_provider = 'object_index'
         and primitives.payload_transaction_id = any($4::text[])
       order by primitives.payload_transaction_id asc, primitives.primitive_id asc
       limit $5
       for update of primitives skip locked
     ), locked_transactions as materialized (
       select primitives.ctid, primitives.primitive_type
       from platform_dataset_kernel_primitives primitives
       where primitives.organization_id = $1 and primitives.space_id = $2 and primitives.namespace = $3
         and primitives.primitive_type = 'platform_storage_kernel.primitive.dataset_transaction'
         and primitives.payload_dataset_id = 'object-index'
         and primitives.payload_source_provider = 'object_index'
         and primitives.payload_transaction_id = any($4::text[])
         and not exists (
           select 1 from platform_dataset_kernel_primitives events
           where events.organization_id = primitives.organization_id
             and events.space_id = primitives.space_id and events.namespace = primitives.namespace
             and events.primitive_type = 'platform_storage_kernel.primitive.row_event'
             and events.payload_dataset_id = 'object-index'
             and events.payload_source_provider = 'object_index'
             and events.payload_transaction_id = primitives.payload_transaction_id
         )
       order by primitives.payload_transaction_id asc, primitives.primitive_id asc
       limit greatest($5 - (select count(*) from locked_events), 0)
       for update of primitives skip locked
     ), candidates as (
       select ctid, primitive_type from locked_events
       union all
       select ctid, primitive_type from locked_transactions
     ), deleted as (
       delete from platform_dataset_kernel_primitives primitives
       using candidates
       where primitives.ctid = candidates.ctid
       returning candidates.primitive_type
     ), deleted_counts as (
       select primitive_type, count(*)::bigint as deleted from deleted group by primitive_type
     ), summary_update as (
       update platform_record_summary summary
       set records = greatest(0, summary.records - deleted_counts.deleted), refreshed_at = now()
       from deleted_counts
       where summary.organization_id = $1 and summary.space_id = $2 and summary.namespace = $3
         and summary.area = 'dataset-kernel' and summary.record_type = deleted_counts.primitive_type
       returning summary.record_type
     )
     select primitive_type, deleted from deleted_counts`,
    [
      tenant.organizationId,
      tenant.spaceId,
      namespace,
      transactionIds,
      mutationRowLimit
    ]
  );
  const remaining = await client.query<{ payload_transaction_id: string }>(
    `select distinct payload_transaction_id
     from platform_dataset_kernel_primitives
     where organization_id = $1 and space_id = $2 and namespace = $3
       and primitive_type = any($4::text[])
       and payload_dataset_id = 'object-index' and payload_source_provider = 'object_index'
       and payload_transaction_id = any($5::text[])`,
    [
      tenant.organizationId,
      tenant.spaceId,
      namespace,
      [
        "platform_storage_kernel.primitive.dataset_transaction",
        "platform_storage_kernel.primitive.row_event"
      ],
      transactionIds
    ]
  );
  const deferred = new Set(
    remaining.rows.map((row) => String(row.payload_transaction_id)).filter(Boolean)
  );
  return {
    primitiveRowsDeleted: primitives.rows.reduce((total, row) => total + Number(row.deleted), 0),
    retiredTransactionIds: transactionIds.filter((transactionId) => !deferred.has(transactionId)),
    deferredTransactionIds: transactionIds.filter((transactionId) => deferred.has(transactionId))
  };
}
