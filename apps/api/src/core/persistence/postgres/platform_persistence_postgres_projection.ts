import pg from "pg";
import type {
  PlatformPersistenceStatus,
  PlatformPersistenceProjectionBatch,
  PlatformPersistenceProjectionBatchClaim,
  PlatformPersistenceProjectionBatchComplete,
  PlatformPersistenceProjectionCheckpoint,
  PlatformPersistenceProjectionCheckpointKey,
  PlatformPersistenceProjectionLease,
  PlatformPersistenceProjectionLeaseClaim,
  PlatformPersistenceProjectionLeaseRelease,
  PlatformPersistenceTransaction
} from "../platform_persistence_primitives.js";
import {
  platformPersistenceProjectionHealth,
  type PlatformPersistenceProjectionHealthQuery,
  type PlatformPersistenceProjectionHealthResponse
} from "../platform_persistence_projection_health.js";
import {
  DEFAULT_PLATFORM_ORGANIZATION_ID,
  DEFAULT_PLATFORM_SPACE_ID,
  platformSystemTenantScope,
  platformTenantScope
} from "../../../platform/tenancy/platform_tenant_scope.js";
import {
  claimProjectionBatchSql,
  claimProjectionLeaseSql,
  iso,
  projectionBatchLimit,
  releaseProjectionLeaseSql,
  setProjectionCheckpointSql,
  writeBatchTransactionGuardStatements
} from "./platform_persistence_postgres_model.js";
import {
  queryPostgresTenant,
  releasePostgresTenantClient,
  setPostgresTenantContext,
  withPostgresTenantClient
} from "./platform_persistence_postgres_tenant.js";
import { serializedPostgresJsonbValue } from "./platform_persistence_postgres_jsonb_batches.js";

type PlatformProjectionCheckpointRow<T> = pg.QueryResultRow & {
  namespace: string;
  area: string;
  projection_id: string;
  stream: string;
  checkpoint_seq: string | number;
  snapshot_transaction_id: string | null;
  snapshot_at: Date | string | null;
  organization_id?: string | null;
  space_id?: string | null;
  state: T;
  updated_at: Date | string;
};

type PlatformProjectionLeaseRow = pg.QueryResultRow & {
  namespace: string;
  area: string;
  projection_id: string;
  stream: string;
  worker_id: string;
  lease_token: string;
  claimed_at: Date | string;
  lease_until: Date | string;
  organization_id?: string;
  space_id?: string;
  updated_at: Date | string;
};

type PlatformProjectionBatchRow<T, TCheckpointState> = pg.QueryResultRow & {
  lease_namespace: string;
  lease_area: string;
  lease_projection_id: string;
  lease_stream: string;
  lease_worker_id: string;
  lease_token: string;
  lease_claimed_at: Date | string;
  lease_lease_until: Date | string;
  lease_organization_id?: string;
  lease_space_id?: string;
  lease_updated_at: Date | string;
  checkpoint_namespace: string | null;
  checkpoint_area: string | null;
  checkpoint_projection_id: string | null;
  checkpoint_stream: string | null;
  checkpoint_seq: string | number | null;
  checkpoint_snapshot_transaction_id: string | null;
  checkpoint_snapshot_at: Date | string | null;
  checkpoint_organization_id?: string | null;
  checkpoint_space_id?: string | null;
  checkpoint_state: TCheckpointState | null;
  checkpoint_updated_at: Date | string | null;
  transaction_seq: string | number | null;
  namespace: string | null;
  area: string | null;
  stream: string | null;
  transaction_id: string | null;
  transaction_type: PlatformPersistenceTransaction["transactionType"] | null;
  subject_id: string | null;
  organization_id?: string | null;
  space_id?: string | null;
  payload: T | null;
  created_at: Date | string | null;
  created_by: string | null;
};

type PlatformProjectionHealthRow = pg.QueryResultRow & {
  organization_id: string;
  space_id: string;
  namespace: string;
  area: string;
  projection_id: string;
  stream: string;
  checkpoint_seq: string | number | null;
  snapshot_transaction_id: string | null;
  snapshot_at: Date | string | null;
  checkpoint_updated_at: Date | string | null;
  worker_id: string | null;
  claimed_at: Date | string | null;
  lease_until: Date | string | null;
  lease_updated_at: Date | string | null;
  latest_transaction_seq: string | number | null;
  latest_transaction_at: Date | string | null;
};

export async function getPostgresProjectionCheckpoint<T>(
  pool: pg.Pool,
  key: PlatformPersistenceProjectionCheckpointKey
): Promise<PlatformPersistenceProjectionCheckpoint<T> | null> {
  const tenant = platformTenantScope(key);
  const result = await queryPostgresTenant<PlatformProjectionCheckpointRow<T>>(
    pool,
    tenant,
    `select namespace, area, projection_id, stream, organization_id, space_id, checkpoint_seq,
            snapshot_transaction_id, snapshot_at, state, updated_at
     from platform_projection_checkpoints
     where organization_id = $1 and space_id = $2 and namespace = $3 and area = $4
       and projection_id = $5 and stream = $6`,
    [tenant.organizationId, tenant.spaceId, key.namespace, key.area, key.projectionId, key.stream]
  );
  const row = result.rows[0];
  return row ? mapProjectionCheckpoint<T>(row) : null;
}

export async function setPostgresProjectionCheckpoint<T>(
  client: pg.PoolClient,
  checkpoint: PlatformPersistenceProjectionCheckpoint<T>
): Promise<void> {
  const serializedState = serializedPostgresJsonbValue(checkpoint.state ?? {}, {
    valueLabel: `projection checkpoint ${checkpoint.namespace}/${checkpoint.area}/${checkpoint.projectionId}/${checkpoint.stream}`
  });
  const tenant = await setPostgresTenantContext(client, checkpoint);
  await client.query(
    setProjectionCheckpointSql(),
    [
      tenant.organizationId,
      tenant.spaceId,
      checkpoint.namespace,
      checkpoint.area,
      checkpoint.projectionId,
      checkpoint.stream,
      checkpoint.checkpointSeq,
      checkpoint.snapshotTransactionId ?? null,
      checkpoint.snapshotAt ?? null,
      serializedState.json,
      checkpoint.updatedAt
    ]
  );
}

export async function claimPostgresProjectionLease(
  pool: pg.Pool,
  claim: PlatformPersistenceProjectionLeaseClaim
): Promise<PlatformPersistenceProjectionLease | null> {
  return await withPostgresTenantClient(pool, claim, async (client) => {
    const tenant = await setPostgresTenantContext(client, claim);
    const result = await client.query<PlatformProjectionLeaseRow>(
      claimProjectionLeaseSql(),
      [
        tenant.organizationId,
        tenant.spaceId,
        claim.namespace,
        claim.area,
        claim.projectionId,
        claim.stream,
        claim.workerId,
        claim.leaseToken,
        claim.claimedAt,
        claim.leaseUntil
      ]
    );
    const row = result.rows[0];
    return row ? mapProjectionLease(row) : null;
  });
}

export async function claimPostgresProjectionBatch<T = unknown, TCheckpointState = unknown>(
  pool: pg.Pool,
  claim: PlatformPersistenceProjectionBatchClaim
): Promise<PlatformPersistenceProjectionBatch<T, TCheckpointState> | null> {
  const client = await pool.connect();
  let operationFailed = false;
  try {
    await client.query("begin");
    for (const statement of writeBatchTransactionGuardStatements()) {
      await client.query(statement);
    }
    const tenant = await setPostgresTenantContext(client, claim);
    const result = await client.query<PlatformProjectionBatchRow<T, TCheckpointState>>(
      claimProjectionBatchSql(),
      [
        tenant.organizationId,
        tenant.spaceId,
        claim.namespace,
        claim.area,
        claim.projectionId,
        claim.stream,
        claim.workerId,
        claim.leaseToken,
        claim.claimedAt,
        claim.leaseUntil,
        projectionBatchLimit(claim.limit)
      ]
    );
    const firstRow = result.rows[0];
    if (!firstRow) {
      await client.query("commit");
      return null;
    }
    await client.query("commit");
    return {
      lease: projectionBatchLease(firstRow),
      checkpoint: projectionBatchCheckpoint<TCheckpointState>(firstRow),
      transactions: result.rows
        .filter((row) => row.transaction_seq !== null)
        .map((row) => projectionBatchTransaction<T>(row))
    };
  } catch (error) {
    operationFailed = true;
    await client.query("rollback");
    throw error;
  } finally {
    await releasePostgresTenantClient(client, operationFailed);
  }
}

export async function releasePostgresProjectionLease(
  pool: pg.Pool,
  release: PlatformPersistenceProjectionLeaseRelease
): Promise<boolean> {
  return await withPostgresTenantClient(pool, release, async (client) => {
    const tenant = await setPostgresTenantContext(client, release);
    const result = await client.query(
      releaseProjectionLeaseSql(),
      [
        tenant.organizationId,
        tenant.spaceId,
        release.namespace,
        release.area,
        release.projectionId,
        release.stream,
        release.workerId,
        release.leaseToken
      ]
    );
    return (result.rowCount ?? 0) > 0;
  });
}

export async function completePostgresProjectionBatch<TCheckpointState = unknown>(
  pool: pg.Pool,
  completion: PlatformPersistenceProjectionBatchComplete<TCheckpointState>,
  applyWrites?: (client: pg.PoolClient, operations: NonNullable<PlatformPersistenceProjectionBatchComplete["operations"]>) => Promise<void>
): Promise<boolean> {
  const client = await pool.connect();
  let operationFailed = false;
  try {
    await client.query("begin");
    for (const statement of writeBatchTransactionGuardStatements()) {
      await client.query(statement);
    }
    const tenant = await setPostgresTenantContext(client, completion);
    const releaseResult = await client.query(
      releaseProjectionLeaseSql(),
      [
        tenant.organizationId,
        tenant.spaceId,
        completion.namespace,
        completion.area,
        completion.projectionId,
        completion.stream,
        completion.workerId,
        completion.leaseToken
      ]
    );
    if ((releaseResult.rowCount ?? 0) === 0) {
      await client.query("rollback");
      return false;
    }
    if (completion.operations?.length) {
      if (!applyWrites) throw new Error("Projection completion requires an atomic batch writer");
      await applyWrites(client, completion.operations);
    }
    await setPostgresProjectionCheckpoint(client, completion.checkpoint);
    await client.query("commit");
    return true;
  } catch (error) {
    operationFailed = true;
    await client.query("rollback");
    throw error;
  } finally {
    await releasePostgresTenantClient(client, operationFailed);
  }
}

export async function readPostgresPlatformPersistenceProjectionHealth(
  pool: pg.Pool,
  status: PlatformPersistenceStatus,
  generatedAt = new Date().toISOString(),
  query: PlatformPersistenceProjectionHealthQuery = {}
): Promise<PlatformPersistenceProjectionHealthResponse> {
  return await withPostgresTenantClient(pool, platformSystemTenantScope(), async (client, tenant) => {
    const limit = boundedProjectionHealthLimit(query.limit);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId];
    const keyWhere = ["organization_id = $1", "space_id = $2"];
    if (query.namespace) {
      params.push(query.namespace);
      keyWhere.push(`namespace = $${params.length}`);
    }
    if (query.area) {
      params.push(query.area);
      keyWhere.push(`area = $${params.length}`);
    }
    if (query.stream) {
      params.push(query.stream);
      keyWhere.push(`stream = $${params.length}`);
    }
    if (query.projectionId) {
      params.push(query.projectionId);
      keyWhere.push(`projection_id = $${params.length}`);
    }
    params.push(limit);
    const limitParam = `$${params.length}`;
    const keyWhereSql = keyWhere.join(" and ");
    const result = await client.query<PlatformProjectionHealthRow>(
      `with projection_keys as (
         select organization_id, space_id, namespace, area, projection_id, stream
         from platform_projection_checkpoints
         where ${keyWhereSql}
         union
         select organization_id, space_id, namespace, area, projection_id, stream
         from platform_projection_leases
         where ${keyWhereSql}
         order by namespace, area, stream, projection_id
         limit ${limitParam}
       )
       select keys.organization_id,
              keys.space_id,
              keys.namespace,
              keys.area,
              keys.projection_id,
              keys.stream,
              checkpoint.checkpoint_seq,
              checkpoint.snapshot_transaction_id,
              checkpoint.snapshot_at,
              checkpoint.updated_at as checkpoint_updated_at,
              lease.worker_id,
              lease.claimed_at,
              lease.lease_until,
              lease.updated_at as lease_updated_at,
              latest.transaction_seq as latest_transaction_seq,
              latest.created_at as latest_transaction_at
       from projection_keys keys
       left join platform_projection_checkpoints checkpoint
         on checkpoint.organization_id = keys.organization_id
        and checkpoint.space_id = keys.space_id
        and checkpoint.namespace = keys.namespace
        and checkpoint.area = keys.area
        and checkpoint.projection_id = keys.projection_id
        and checkpoint.stream = keys.stream
       left join platform_projection_leases lease
         on lease.organization_id = keys.organization_id
        and lease.space_id = keys.space_id
        and lease.namespace = keys.namespace
        and lease.area = keys.area
        and lease.projection_id = keys.projection_id
        and lease.stream = keys.stream
       left join lateral (
         select transaction_seq, created_at
         from platform_transactions transactions
         where transactions.organization_id = keys.organization_id
           and transactions.space_id = keys.space_id
           and transactions.namespace = keys.namespace
           and transactions.area = keys.area
           and transactions.stream = keys.stream
         order by transaction_seq desc
         limit 1
       ) latest on true
       order by keys.namespace, keys.area, keys.stream, keys.projection_id`,
      params
    );
    return platformPersistenceProjectionHealth({
      generatedAt,
      status,
      projections: result.rows.map((row) => ({
        namespace: row.namespace,
        area: row.area,
        projectionId: row.projection_id,
        stream: row.stream,
        organizationId: row.organization_id,
        spaceId: row.space_id,
        checkpointSeq: row.checkpoint_seq === null ? undefined : Number(row.checkpoint_seq),
        ...(row.checkpoint_updated_at ? { checkpointUpdatedAt: iso(row.checkpoint_updated_at) } : {}),
        ...(row.snapshot_transaction_id ? { snapshotTransactionId: row.snapshot_transaction_id } : {}),
        ...(row.snapshot_at ? { snapshotAt: iso(row.snapshot_at) } : {}),
        latestTransactionSeq: row.latest_transaction_seq === null ? undefined : Number(row.latest_transaction_seq),
        ...(row.latest_transaction_at ? { latestTransactionAt: iso(row.latest_transaction_at) } : {}),
        ...(row.worker_id && row.claimed_at && row.lease_until
          ? {
              lease: {
                workerId: row.worker_id,
                claimedAt: iso(row.claimed_at),
                leaseUntil: iso(row.lease_until),
                ...(row.lease_updated_at ? { updatedAt: iso(row.lease_updated_at) } : {})
              }
            }
          : {})
      }))
    });
  });
}

function boundedProjectionHealthLimit(value: number | undefined): number {
  const numericValue = typeof value === "number" && Number.isFinite(value) ? value : 200;
  return Math.max(1, Math.min(Math.floor(numericValue), 500));
}

function mapProjectionCheckpoint<T>(row: PlatformProjectionCheckpointRow<T>): PlatformPersistenceProjectionCheckpoint<T> {
  return {
    namespace: row.namespace,
    area: row.area,
    projectionId: row.projection_id,
    stream: row.stream,
    checkpointSeq: Number(row.checkpoint_seq),
    ...(row.snapshot_transaction_id ? { snapshotTransactionId: row.snapshot_transaction_id } : {}),
    ...(row.snapshot_at ? { snapshotAt: iso(row.snapshot_at) } : {}),
    organizationId: row.organization_id ?? DEFAULT_PLATFORM_ORGANIZATION_ID,
    spaceId: row.space_id ?? DEFAULT_PLATFORM_SPACE_ID,
    state: row.state,
    updatedAt: iso(row.updated_at)
  };
}

function mapProjectionLease(row: PlatformProjectionLeaseRow): PlatformPersistenceProjectionLease {
  return {
    namespace: row.namespace,
    area: row.area,
    projectionId: row.projection_id,
    stream: row.stream,
    workerId: row.worker_id,
    leaseToken: row.lease_token,
    claimedAt: iso(row.claimed_at),
    leaseUntil: iso(row.lease_until),
    organizationId: row.organization_id ?? DEFAULT_PLATFORM_ORGANIZATION_ID,
    spaceId: row.space_id ?? DEFAULT_PLATFORM_SPACE_ID,
    updatedAt: iso(row.updated_at)
  };
}

function projectionBatchLease<T, TCheckpointState>(
  row: PlatformProjectionBatchRow<T, TCheckpointState>
): PlatformPersistenceProjectionLease {
  return {
    namespace: row.lease_namespace,
    area: row.lease_area,
    projectionId: row.lease_projection_id,
    stream: row.lease_stream,
    workerId: row.lease_worker_id,
    leaseToken: row.lease_token,
    claimedAt: iso(row.lease_claimed_at),
    leaseUntil: iso(row.lease_lease_until),
    organizationId: row.lease_organization_id ?? DEFAULT_PLATFORM_ORGANIZATION_ID,
    spaceId: row.lease_space_id ?? DEFAULT_PLATFORM_SPACE_ID,
    updatedAt: iso(row.lease_updated_at)
  };
}

function projectionBatchCheckpoint<TCheckpointState>(
  row: PlatformProjectionBatchRow<unknown, TCheckpointState>
): PlatformPersistenceProjectionCheckpoint<TCheckpointState> | null {
  if (row.checkpoint_seq === null || !row.checkpoint_namespace || !row.checkpoint_area || !row.checkpoint_projection_id || !row.checkpoint_stream || !row.checkpoint_updated_at) {
    return null;
  }
  return {
    namespace: row.checkpoint_namespace,
    area: row.checkpoint_area,
    projectionId: row.checkpoint_projection_id,
    stream: row.checkpoint_stream,
    checkpointSeq: Number(row.checkpoint_seq),
    ...(row.checkpoint_snapshot_transaction_id ? { snapshotTransactionId: row.checkpoint_snapshot_transaction_id } : {}),
    ...(row.checkpoint_snapshot_at ? { snapshotAt: iso(row.checkpoint_snapshot_at) } : {}),
    organizationId: row.checkpoint_organization_id ?? DEFAULT_PLATFORM_ORGANIZATION_ID,
    spaceId: row.checkpoint_space_id ?? DEFAULT_PLATFORM_SPACE_ID,
    state: row.checkpoint_state as TCheckpointState,
    updatedAt: iso(row.checkpoint_updated_at)
  };
}

function projectionBatchTransaction<T>(
  row: PlatformProjectionBatchRow<T, unknown>
): PlatformPersistenceTransaction<T> {
  return {
    namespace: row.namespace ?? "",
    area: row.area ?? "",
    stream: row.stream ?? "",
    transactionSeq: Number(row.transaction_seq),
    transactionId: row.transaction_id ?? "",
    transactionType: row.transaction_type ?? "UPDATE",
    ...(row.subject_id ? { subjectId: row.subject_id } : {}),
    organizationId: row.organization_id ?? DEFAULT_PLATFORM_ORGANIZATION_ID,
    spaceId: row.space_id ?? DEFAULT_PLATFORM_SPACE_ID,
    payload: row.payload as T,
    createdAt: iso(row.created_at ?? new Date().toISOString()),
    ...(row.created_by ? { createdBy: row.created_by } : {})
  };
}
