import { randomUUID } from "node:crypto";
import pg from "pg";
import type {
  PlatformMaterializationJobCancelQueuedOperation,
  PlatformMaterializationJobCancelExpiredRunningOperation,
  PlatformMaterializationJobCompleteOperation,
  PlatformMaterializationJobClaimOptions,
  PlatformMaterializationJobLeaseRenewOptions,
  PlatformMaterializationJobListFilters,
  PlatformMaterializationJobRecord,
  PlatformMaterializationJobUpsertOperation,
  PlatformMaterializationPersistence,
  PlatformMaterializationOutput,
  PlatformMaterializationTarget
} from "../../platform_materialization_persistence.js";
import {
  PlatformMaterializationJobLeaseLostError,
  PlatformMaterializationJobStateConflictError
} from "../../platform_materialization_persistence.js";
import type { PlatformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { platformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import {
  boundedLimit,
  iso,
  writeBatchTransactionGuardStatements
} from "../platform_persistence_postgres_model.js";
import {
  serializedPostgresJsonbBatches,
  serializedPostgresJsonbValue
} from "../platform_persistence_postgres_jsonb_batches.js";
import {
  queryPostgresTenant,
  releasePostgresTenantClient,
  setPostgresTenantContext,
  withPostgresTenantClient
} from "../platform_persistence_postgres_tenant.js";

type PlatformMaterializationJobRow = pg.QueryResultRow & {
  organization_id: string;
  space_id: string;
  namespace: string;
  job_id: string;
  materialization_id: string;
  kind: PlatformMaterializationJobRecord["kind"];
  status: PlatformMaterializationJobRecord["status"];
  target_kind: PlatformMaterializationTarget["kind"];
  project_id: string | null;
  resource_id: string | null;
  resource_type: string | null;
  object_type_id: string | null;
  object_set_id: string | null;
  projection_id: string | null;
  stream: string | null;
  runtime_id: string | null;
  priority: number | string;
  trigger: PlatformMaterializationJobRecord["trigger"];
  requested_at: Date | string;
  queued_at: Date | string;
  started_at: Date | string | null;
  finished_at: Date | string | null;
  updated_at: Date | string;
  created_by: string | null;
  worker_id: string | null;
  lease_token: string | null;
  lease_until: Date | string | null;
  input_snapshot_id: string | null;
  input_checkpoint_seq: number | string | null;
  output_kind: PlatformMaterializationOutput["kind"] | null;
  output_dataset_id: string | null;
  output_blob_ref: string | null;
  output_project_id: string | null;
  output_resource_id: string | null;
  output_transaction_id: string | null;
  output_snapshot_id: string | null;
  progress: PlatformMaterializationJobRecord["progress"] | null;
  diagnostics: string[] | null;
  payload: unknown;
};

export class PostgresPlatformMaterializationPersistence implements PlatformMaterializationPersistence {
  constructor(
    private readonly pool: pg.Pool,
    private readonly ready: () => Promise<void>
  ) {}

  async getMaterializationJob(
    namespace: string,
    jobId: string,
    tenant: PlatformTenantScope = {}
  ): Promise<PlatformMaterializationJobRecord | null> {
    await this.ready();
    const scope = platformTenantScope(tenant);
    const result = await queryPostgresTenant<PlatformMaterializationJobRow>(
      this.pool,
      scope,
      `${materializationJobSelectSql()}
       where organization_id = $1 and space_id = $2 and namespace = $3 and job_id = $4`,
      [scope.organizationId, scope.spaceId, namespace, jobId]
    );
    return result.rows[0] ? mapMaterializationJobRow(result.rows[0]) : null;
  }

  async listMaterializationJobs(
    namespace: string,
    filters: PlatformMaterializationJobListFilters = {}
  ): Promise<PlatformMaterializationJobRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(filters);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    const where = [
      "organization_id = $1",
      "space_id = $2",
      "namespace = $3"
    ];
    const push = (value: unknown): string => {
      params.push(value);
      return `$${params.length}`;
    };
    if (filters.status) where.push(`status = ${push(filters.status)}`);
    if (filters.kind) where.push(`kind = ${push(filters.kind)}`);
    if (filters.targetKind) where.push(`target_kind = ${push(filters.targetKind)}`);
    if (filters.projectId) where.push(`project_id = ${push(filters.projectId)}`);
    if (filters.materializationId) where.push(`materialization_id = ${push(filters.materializationId)}`);
    const limitParam = push(boundedLimit(filters.limit ?? Number.NaN, 100, 500));
    const result = await queryPostgresTenant<PlatformMaterializationJobRow>(
      this.pool,
      tenant,
      `${materializationJobSelectSql()}
       where ${where.join(" and ")}
       order by priority desc, queued_at asc, job_id asc
       limit ${limitParam}`,
      params
    );
    return result.rows.map(mapMaterializationJobRow);
  }

  async upsertMaterializationJob(
    namespace: string,
    job: PlatformMaterializationJobRecord,
    tenant: PlatformTenantScope = {}
  ): Promise<void> {
    await this.ready();
    await withPostgresTenantClient(this.pool, tenant, async (client) => {
      await upsertPostgresMaterializationJob(client, { kind: "materialization-job.upsert", namespace, job, ...tenant });
    });
  }

  async enqueueMaintenanceJob(
    namespace: string,
    job: PlatformMaterializationJobRecord,
    tenant: PlatformTenantScope = {}
  ): Promise<PlatformMaterializationJobRecord> {
    if (job.status !== "queued") throw new Error("Maintenance admission requires a queued job");
    await this.ready();
    return withPostgresTenantClient(this.pool, tenant, async (client, scope) => {
      await client.query("begin");
      try {
        await client.query("set transaction isolation level read committed");
        for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
        // Match the key used by the database maintenance CLI.
        const lockKey = serializedPostgresJsonbValue([
          "materialization.enqueue", scope.organizationId, scope.spaceId,
          namespace, job.kind, job.materializationId
        ]).json;
        await client.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [lockKey]);
        const { rows: [existing] } = await client.query<PlatformMaterializationJobRow>(
          `${materializationJobSelectSql()}
           where organization_id = $1 and space_id = $2 and namespace = $3
             and kind = $4 and materialization_id = $5 and status in ('queued', 'running')
           order by requested_at, job_id
           limit 1`,
          [scope.organizationId, scope.spaceId, namespace, job.kind, job.materializationId]
        );
        if (!existing) {
          await upsertPostgresMaterializationJob(client, { kind: "materialization-job.upsert", namespace, job, ...scope });
        }
        await client.query("commit");
        return existing ? mapMaterializationJobRow(existing) : job;
      } catch (error) {
        await client.query("rollback").catch(() => undefined);
        throw error;
      }
    });
  }

  async completeMaterializationJob(
    namespace: string,
    job: PlatformMaterializationJobRecord,
    tenant: PlatformTenantScope = {}
  ): Promise<boolean> {
    await this.ready();
    return await withPostgresTenantClient(this.pool, tenant, async (client) =>
      completePostgresMaterializationJob(client, { kind: "materialization-job.upsert", namespace, job, ...tenant })
    );
  }

  async claimNextMaterializationJob(
    namespace: string,
    options: PlatformMaterializationJobClaimOptions
  ): Promise<PlatformMaterializationJobRecord | null> {
    await this.ready();
    const client = await this.pool.connect();
    let operationFailed = false;
    try {
      await client.query("begin");
      for (const statement of writeBatchTransactionGuardStatements()) {
        await client.query(statement);
      }
      const tenant = await setPostgresTenantContext(client, options);
      const leaseToken = randomUUID();
      const result = await client.query<PlatformMaterializationJobRow>(
        `${materializationJobClaimSql()}`,
        [
          tenant.organizationId,
          tenant.spaceId,
          namespace,
          options.now ?? null,
          options.workerId,
          leaseToken,
          boundedMaterializationLeaseMs(options.leaseMs),
          options.kinds?.length ? options.kinds : null,
          options.projectId ?? null
        ]
      );
      await client.query("commit");
      return result.rows[0] ? mapMaterializationJobRow(result.rows[0]) : null;
    } catch (error) {
      operationFailed = true;
      await client.query("rollback");
      throw error;
    } finally {
      await releasePostgresTenantClient(client, operationFailed);
    }
  }

  async renewMaterializationJobLease(
    namespace: string,
    options: PlatformMaterializationJobLeaseRenewOptions,
    tenant: PlatformTenantScope = {}
  ): Promise<boolean> {
    await this.ready();
    return withPostgresTenantClient(this.pool, tenant, async (client) =>
      renewPostgresMaterializationJobLease(client, namespace, options, tenant)
    );
  }
}

export async function renewPostgresMaterializationJobLease(
  client: pg.PoolClient,
  namespace: string,
  options: PlatformMaterializationJobLeaseRenewOptions,
  tenant: PlatformTenantScope = {}
): Promise<boolean> {
  const scope = await setPostgresTenantContext(client, tenant);
  const result = await client.query(
    `with locked_lease as materialized (
       select organization_id, space_id, namespace, job_id, lease_until
       from platform_materialization_jobs
       where organization_id = $1 and space_id = $2 and namespace = $3 and job_id = $4
         and status = 'running' and worker_id = $7 and lease_token = $8
       for update
     ), renewal as materialized (
       select locked_lease.*, coalesce($5::timestamptz, clock_timestamp()) as renewed_at
       from locked_lease
     )
     update platform_materialization_jobs jobs
     set updated_at = renewal.renewed_at,
         lease_until = renewal.renewed_at + $6::int * interval '1 millisecond',
         payload = jobs.payload || jsonb_build_object('updatedAt', renewal.renewed_at,
           'leaseUntil', renewal.renewed_at + $6::int * interval '1 millisecond')
     from renewal
     where (jobs.organization_id, jobs.space_id, jobs.namespace, jobs.job_id)
         = (renewal.organization_id, renewal.space_id, renewal.namespace, renewal.job_id)
       and renewal.lease_until > greatest(renewal.renewed_at, clock_timestamp())`,
    [
      scope.organizationId,
      scope.spaceId,
      namespace,
      options.jobId,
      options.now ?? null,
      boundedMaterializationLeaseMs(options.leaseMs),
      options.workerId,
      options.leaseToken
    ]
  );
  return result.rowCount === 1;
}

export async function upsertPostgresMaterializationJob(
  client: pg.PoolClient,
  operation: PlatformMaterializationJobUpsertOperation
): Promise<void> {
  if (operation.enqueueIfNeeded && operation.job.status !== "queued") {
    throw new Error("Conditional materialization admission requires a queued job");
  }
  const tenant = await setPostgresTenantContext(client, operation);
  const row = materializationJobRow(operation.namespace, operation.job, tenant);
  const enqueueGuard = operation.enqueueIfNeeded
    ? " where platform_materialization_jobs.status in ('failed', 'canceled')"
    : "";
  await client.query(
    materializationJobUpsertSql("values " + materializationJobValuesPlaceholders()) + enqueueGuard,
    materializationJobParams(row)
  );
}

export async function completePostgresMaterializationJob(
  client: pg.PoolClient,
  operation: PlatformMaterializationJobUpsertOperation | PlatformMaterializationJobCompleteOperation
): Promise<boolean> {
  const tenant = await setPostgresTenantContext(client, operation);
  const row = materializationJobRow(operation.namespace, operation.job, tenant);
  const result = await client.query(
    `with locked_lease as materialized (
       select organization_id, space_id, namespace, job_id, lease_until
       from platform_materialization_jobs
       where organization_id = $1 and space_id = $2 and namespace = $3 and job_id = $4
         and status = 'running' and worker_id = $20 and lease_token = $21
       for update
     )
     update platform_materialization_jobs jobs
     set status = $5,
         finished_at = $6::timestamptz,
         updated_at = $7::timestamptz,
         input_snapshot_id = $8,
         input_checkpoint_seq = $9,
         output_kind = $10,
         output_dataset_id = $11,
         output_blob_ref = $12,
         output_project_id = $13,
         output_resource_id = $14,
         output_transaction_id = $15,
         output_snapshot_id = $16,
         progress = $17::jsonb,
         diagnostics = $18::jsonb,
         payload = $19::jsonb
     from locked_lease
     where (jobs.organization_id, jobs.space_id, jobs.namespace, jobs.job_id)
         = (locked_lease.organization_id, locked_lease.space_id, locked_lease.namespace, locked_lease.job_id)
       and locked_lease.lease_until > clock_timestamp()`,
    materializationJobCompleteParams(row)
  );
  return result.rowCount === 1;
}

export async function completePostgresMaterializationJobOrThrow(
  client: pg.PoolClient,
  operation: PlatformMaterializationJobCompleteOperation
): Promise<void> {
  if (await completePostgresMaterializationJob(client, operation)) return;
  throw new PlatformMaterializationJobLeaseLostError(operation.namespace, operation.job.jobId);
}

export async function cancelQueuedPostgresMaterializationJobOrThrow(
  client: pg.PoolClient,
  operation: PlatformMaterializationJobCancelQueuedOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const row = materializationJobRow(operation.namespace, operation.job, tenant);
  const result = await client.query(
    `update platform_materialization_jobs
     set status = 'canceled',
         finished_at = $5::timestamptz,
         updated_at = $6::timestamptz,
         progress = $7::jsonb,
         diagnostics = $8::jsonb,
         payload = $9::jsonb
     where organization_id = $1
       and space_id = $2
       and namespace = $3
       and job_id = $4
       and status = 'queued'`,
    [
      row.organization_id,
      row.space_id,
      row.namespace,
      row.job_id,
      row.finished_at,
      row.updated_at,
      serializedPostgresJsonbValue(row.progress, { valueLabel: "materialization progress" }).json,
      serializedPostgresJsonbValue(row.diagnostics, { valueLabel: "materialization diagnostics" }).json,
      serializedPostgresJsonbValue(row.payload, { valueLabel: "materialization job" }).json
    ]
  );
  if (result.rowCount === 1) return;
  throw new PlatformMaterializationJobStateConflictError(operation.namespace, operation.job.jobId, "queued");
}

export async function cancelExpiredRunningPostgresMaterializationJobOrThrow(
  client: pg.PoolClient,
  operation: PlatformMaterializationJobCancelExpiredRunningOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const row = materializationJobRow(operation.namespace, operation.job, tenant);
  const result = await client.query(
    `update platform_materialization_jobs
     set status = 'canceled',
         finished_at = $5::timestamptz,
         updated_at = $6::timestamptz,
         worker_id = null,
         lease_token = null,
         lease_until = null,
         progress = $7::jsonb,
         diagnostics = $8::jsonb,
         payload = $9::jsonb
     where organization_id = $1
       and space_id = $2
       and namespace = $3
       and job_id = $4
       and status = 'running'
       and worker_id = $10
       and lease_token = $11
       and lease_until <= least($12::timestamptz, clock_timestamp())`,
    [
      row.organization_id,
      row.space_id,
      row.namespace,
      row.job_id,
      row.finished_at,
      row.updated_at,
      serializedPostgresJsonbValue(row.progress, { valueLabel: "materialization progress" }).json,
      serializedPostgresJsonbValue(row.diagnostics, { valueLabel: "materialization diagnostics" }).json,
      serializedPostgresJsonbValue(row.payload, { valueLabel: "materialization job" }).json,
      operation.expectedWorkerId,
      operation.expectedLeaseToken,
      operation.canceledAt
    ]
  );
  if (result.rowCount === 1) return;
  throw new PlatformMaterializationJobStateConflictError(operation.namespace, operation.job.jobId, "running");
}

export async function upsertPostgresMaterializationJobs(
  client: pg.PoolClient,
  operations: PlatformMaterializationJobUpsertOperation[]
): Promise<void> {
  if (operations.some((operation) => operation.enqueueIfNeeded)) {
    for (const operation of operations) await upsertPostgresMaterializationJob(client, operation);
    return;
  }
  for (const group of materializationOperationTenantGroups(operations)) {
    await setPostgresTenantContext(client, group[0]);
    for (const batch of serializedPostgresJsonbBatches(group, (operation) =>
      materializationJobRow(operation.namespace, operation.job, platformTenantScope(operation)), {
      rowLabel: (row) => row.job_id
    })) {
      await client.query(
      materializationJobUpsertSql(
        `select rows.organization_id,
                rows.space_id,
                rows.namespace,
                rows.job_id,
                rows.materialization_id,
                rows.kind,
                rows.status,
                rows.target_kind,
                rows.project_id,
                rows.resource_id,
                rows.resource_type,
                rows.object_type_id,
                rows.object_set_id,
                rows.projection_id,
                rows.stream,
                rows.runtime_id,
                rows.priority,
                rows.trigger,
                rows.requested_at::timestamptz,
                rows.queued_at::timestamptz,
                rows.started_at::timestamptz,
                rows.finished_at::timestamptz,
                rows.updated_at::timestamptz,
                rows.created_by,
                rows.worker_id,
                rows.lease_token,
                rows.lease_until::timestamptz,
                rows.input_snapshot_id,
                rows.input_checkpoint_seq,
                rows.output_kind,
                rows.output_dataset_id,
                rows.output_blob_ref,
                rows.output_project_id,
                rows.output_resource_id,
                rows.output_transaction_id,
                rows.output_snapshot_id,
                rows.progress,
                rows.diagnostics,
                rows.payload
         from jsonb_to_recordset($1::jsonb) as rows(
           organization_id text,
           space_id text,
           namespace text,
           job_id text,
           materialization_id text,
           kind text,
           status text,
           target_kind text,
           project_id text,
           resource_id text,
           resource_type text,
           object_type_id text,
           object_set_id text,
           projection_id text,
           stream text,
           runtime_id text,
           priority integer,
           trigger text,
           requested_at text,
           queued_at text,
           started_at text,
           finished_at text,
           updated_at text,
           created_by text,
           worker_id text,
           lease_token text,
           lease_until text,
           input_snapshot_id text,
           input_checkpoint_seq bigint,
           output_kind text,
           output_dataset_id text,
           output_blob_ref text,
           output_project_id text,
           output_resource_id text,
           output_transaction_id text,
           output_snapshot_id text,
           progress jsonb,
           diagnostics jsonb,
           payload jsonb
         )`
      ),
        [batch.json]
      );
    }
  }
}

function materializationJobSelectSql(): string {
  return `select organization_id, space_id, namespace, job_id, materialization_id, kind, status,
                 target_kind, project_id, resource_id, resource_type, object_type_id, object_set_id,
                 projection_id, stream, runtime_id, priority, trigger, requested_at, queued_at,
                 started_at, finished_at, updated_at, created_by, worker_id, lease_token, lease_until,
                 input_snapshot_id, input_checkpoint_seq, output_kind, output_dataset_id, output_blob_ref,
                 output_project_id, output_resource_id, output_transaction_id, output_snapshot_id,
                  progress, diagnostics, payload
          from platform_materialization_jobs`;
}

function materializationJobClaimSql(): string {
  return `with claim_clock as materialized (
            select coalesce($4::timestamptz, clock_timestamp()) as claimed_at
          ), lease as (
            select claimed_at, claimed_at + $7::int * interval '1 millisecond' as expires_at
            from claim_clock
          ), candidate as (
            select organization_id, space_id, namespace, job_id
            from platform_materialization_jobs
            where organization_id = $1
              and space_id = $2
              and namespace = $3
              and (status = 'queued' or (status = 'running' and lease_until <= (select claimed_at from claim_clock)))
              and ($8::text[] is null or kind = any($8::text[]))
              and ($9::text is null or project_id = $9)
            order by priority desc, queued_at asc, job_id asc
            limit 1
            for update skip locked
          )
          update platform_materialization_jobs jobs
          set status = 'running',
              started_at = coalesce(jobs.started_at, lease.claimed_at),
              updated_at = lease.claimed_at,
              worker_id = $5::text,
              lease_token = $6::text,
              lease_until = lease.expires_at,
              progress = coalesce(jobs.progress, '{}'::jsonb) ||
                jsonb_build_object(
                  'phase', 'running',
                  'message', 'running ' || jobs.kind || ' materialization'
                ),
              payload = jobs.payload ||
                jsonb_build_object(
                  'status', 'running',
                  'startedAt', coalesce(jobs.started_at, lease.claimed_at),
                  'updatedAt', lease.claimed_at,
                  'workerId', $5::text,
                  'leaseToken', $6::text,
                  'leaseUntil', lease.expires_at,
                  'progress', coalesce(jobs.progress, '{}'::jsonb) ||
                    jsonb_build_object(
                      'phase', 'running',
                      'message', 'running ' || jobs.kind || ' materialization'
                    )
                )
          from candidate cross join lease
          where jobs.organization_id = candidate.organization_id
            and jobs.space_id = candidate.space_id
            and jobs.namespace = candidate.namespace
            and jobs.job_id = candidate.job_id
          returning jobs.organization_id, jobs.space_id, jobs.namespace, jobs.job_id,
                    jobs.materialization_id, jobs.kind, jobs.status, jobs.target_kind,
                    jobs.project_id, jobs.resource_id, jobs.resource_type, jobs.object_type_id,
                    jobs.object_set_id, jobs.projection_id, jobs.stream, jobs.runtime_id,
                    jobs.priority, jobs.trigger, jobs.requested_at, jobs.queued_at,
                    jobs.started_at, jobs.finished_at, jobs.updated_at, jobs.created_by,
                    jobs.worker_id, jobs.lease_token, jobs.lease_until, jobs.input_snapshot_id,
                    jobs.input_checkpoint_seq, jobs.output_kind, jobs.output_dataset_id,
                    jobs.output_blob_ref, jobs.output_project_id, jobs.output_resource_id,
                    jobs.output_transaction_id, jobs.output_snapshot_id, jobs.progress,
                     jobs.diagnostics, jobs.payload`;
}

function materializationJobUpsertSql(sourceSql: string): string {
  return `insert into platform_materialization_jobs
    (organization_id, space_id, namespace, job_id, materialization_id, kind, status, target_kind,
     project_id, resource_id, resource_type, object_type_id, object_set_id, projection_id, stream,
     runtime_id, priority, trigger, requested_at, queued_at, started_at, finished_at, updated_at,
     created_by, worker_id, lease_token, lease_until, input_snapshot_id, input_checkpoint_seq,
     output_kind, output_dataset_id, output_blob_ref, output_project_id, output_resource_id,
     output_transaction_id, output_snapshot_id, progress, diagnostics, payload)
   ${sourceSql}
   on conflict (organization_id, space_id, namespace, job_id)
   do update set materialization_id = excluded.materialization_id,
                 kind = excluded.kind,
                 status = excluded.status,
                 target_kind = excluded.target_kind,
                 project_id = excluded.project_id,
                 resource_id = excluded.resource_id,
                 resource_type = excluded.resource_type,
                 object_type_id = excluded.object_type_id,
                 object_set_id = excluded.object_set_id,
                 projection_id = excluded.projection_id,
                 stream = excluded.stream,
                 runtime_id = excluded.runtime_id,
                 priority = excluded.priority,
                 trigger = excluded.trigger,
                 requested_at = excluded.requested_at,
                 queued_at = excluded.queued_at,
                 started_at = excluded.started_at,
                 finished_at = excluded.finished_at,
                 updated_at = excluded.updated_at,
                 created_by = excluded.created_by,
                 worker_id = excluded.worker_id,
                 lease_token = excluded.lease_token,
                 lease_until = excluded.lease_until,
                 input_snapshot_id = excluded.input_snapshot_id,
                 input_checkpoint_seq = excluded.input_checkpoint_seq,
                 output_kind = excluded.output_kind,
                 output_dataset_id = excluded.output_dataset_id,
                 output_blob_ref = excluded.output_blob_ref,
                 output_project_id = excluded.output_project_id,
                 output_resource_id = excluded.output_resource_id,
                 output_transaction_id = excluded.output_transaction_id,
                 output_snapshot_id = excluded.output_snapshot_id,
                 progress = excluded.progress,
                 diagnostics = excluded.diagnostics,
                 payload = excluded.payload`;
}

function materializationJobValuesPlaceholders(): string {
  return `($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16,
           $17, $18, $19::timestamptz, $20::timestamptz, $21::timestamptz,
           $22::timestamptz, $23::timestamptz, $24, $25, $26, $27::timestamptz,
           $28, $29, $30, $31, $32, $33, $34, $35, $36, $37::jsonb, $38::jsonb, $39::jsonb)`;
}

function materializationJobParams(row: ReturnType<typeof materializationJobRow>): unknown[] {
  return [
    row.organization_id,
    row.space_id,
    row.namespace,
    row.job_id,
    row.materialization_id,
    row.kind,
    row.status,
    row.target_kind,
    row.project_id,
    row.resource_id,
    row.resource_type,
    row.object_type_id,
    row.object_set_id,
    row.projection_id,
    row.stream,
    row.runtime_id,
    row.priority,
    row.trigger,
    row.requested_at,
    row.queued_at,
    row.started_at,
    row.finished_at,
    row.updated_at,
    row.created_by,
    row.worker_id,
    row.lease_token,
    row.lease_until,
    row.input_snapshot_id,
    row.input_checkpoint_seq,
    row.output_kind,
    row.output_dataset_id,
    row.output_blob_ref,
    row.output_project_id,
    row.output_resource_id,
    row.output_transaction_id,
    row.output_snapshot_id,
    serializedPostgresJsonbValue(row.progress ?? {}, { valueLabel: "materialization progress" }).json,
    serializedPostgresJsonbValue(row.diagnostics ?? [], { valueLabel: "materialization diagnostics" }).json,
    serializedPostgresJsonbValue(row.payload, { valueLabel: "materialization job" }).json
  ];
}

function materializationJobCompleteParams(row: ReturnType<typeof materializationJobRow>): unknown[] {
  return [
    row.organization_id,
    row.space_id,
    row.namespace,
    row.job_id,
    row.status,
    row.finished_at,
    row.updated_at,
    row.input_snapshot_id,
    row.input_checkpoint_seq,
    row.output_kind,
    row.output_dataset_id,
    row.output_blob_ref,
    row.output_project_id,
    row.output_resource_id,
    row.output_transaction_id,
    row.output_snapshot_id,
    serializedPostgresJsonbValue(row.progress ?? {}, { valueLabel: "materialization progress" }).json,
    serializedPostgresJsonbValue(row.diagnostics ?? [], { valueLabel: "materialization diagnostics" }).json,
    serializedPostgresJsonbValue(row.payload, { valueLabel: "materialization job" }).json,
    row.worker_id,
    row.lease_token
  ];
}

function materializationJobRow(
  namespace: string,
  job: PlatformMaterializationJobRecord,
  tenant: { organizationId: string; spaceId: string }
) {
  return {
    organization_id: tenant.organizationId,
    space_id: tenant.spaceId,
    namespace,
    job_id: job.jobId,
    materialization_id: job.materializationId,
    kind: job.kind,
    status: job.status,
    target_kind: job.target.kind,
    project_id: job.target.projectId ?? null,
    resource_id: job.target.resourceId ?? null,
    resource_type: job.target.resourceType ?? null,
    object_type_id: job.target.objectTypeId ?? null,
    object_set_id: job.target.objectSetId ?? null,
    projection_id: job.target.projectionId ?? null,
    stream: job.target.stream ?? null,
    runtime_id: job.target.runtimeId ?? null,
    priority: job.priority ?? 0,
    trigger: job.trigger,
    requested_at: job.requestedAt,
    queued_at: job.queuedAt,
    started_at: job.startedAt ?? null,
    finished_at: job.finishedAt ?? null,
    updated_at: job.updatedAt,
    created_by: job.createdBy ?? null,
    worker_id: job.workerId ?? null,
    lease_token: job.leaseToken ?? null,
    lease_until: job.leaseUntil ?? null,
    input_snapshot_id: job.inputSnapshotId ?? null,
    input_checkpoint_seq: job.inputCheckpointSeq ?? null,
    output_kind: job.output?.kind ?? null,
    output_dataset_id: job.output?.datasetId ?? null,
    output_blob_ref: job.output?.blobRef ?? null,
    output_project_id: job.output?.projectId ?? null,
    output_resource_id: job.output?.resourceId ?? null,
    output_transaction_id: job.output?.transactionId ?? null,
    output_snapshot_id: job.output?.snapshotId ?? null,
    progress: job.progress ?? {},
    diagnostics: job.diagnostics ?? [],
    payload: job
  };
}

function mapMaterializationJobRow(row: PlatformMaterializationJobRow): PlatformMaterializationJobRecord {
  const payloadTarget = materializationPayloadTarget(row.payload);
  const target: PlatformMaterializationTarget = {
    kind: row.target_kind,
    ...(row.project_id ? { projectId: row.project_id } : {}),
    ...(row.resource_id ? { resourceId: row.resource_id } : {}),
    ...(row.resource_type ? { resourceType: row.resource_type } : {}),
    ...(row.object_type_id ? { objectTypeId: row.object_type_id } : {}),
    ...(row.object_set_id ? { objectSetId: row.object_set_id } : {}),
    ...(row.projection_id ? { projectionId: row.projection_id } : {}),
    ...(row.stream ? { stream: row.stream } : {}),
    ...(row.runtime_id ? { runtimeId: row.runtime_id } : {}),
    ...(typeof payloadTarget.expectedSnapshotId === "string" || payloadTarget.expectedSnapshotId === null
      ? { expectedSnapshotId: payloadTarget.expectedSnapshotId }
      : {}),
    ...(typeof payloadTarget.idempotencyKey === "string"
      ? { idempotencyKey: payloadTarget.idempotencyKey }
      : {}),
    ...(typeof payloadTarget.approvalId === "string"
      ? { approvalId: payloadTarget.approvalId }
      : {})
  };
  const output = row.output_kind
    ? {
        kind: row.output_kind,
        ...(row.output_dataset_id ? { datasetId: row.output_dataset_id } : {}),
        ...(row.output_blob_ref ? { blobRef: row.output_blob_ref } : {}),
        ...(row.output_project_id ? { projectId: row.output_project_id } : {}),
        ...(row.output_resource_id ? { resourceId: row.output_resource_id } : {}),
        ...(row.output_transaction_id ? { transactionId: row.output_transaction_id } : {}),
        ...(row.output_snapshot_id ? { snapshotId: row.output_snapshot_id } : {})
      } satisfies PlatformMaterializationOutput
    : undefined;
  return {
    jobId: row.job_id,
    materializationId: row.materialization_id,
    kind: row.kind,
    status: row.status,
    target,
    trigger: row.trigger,
    requestedAt: iso(row.requested_at),
    queuedAt: iso(row.queued_at),
    updatedAt: iso(row.updated_at),
    priority: Number(row.priority),
    ...(row.created_by ? { createdBy: row.created_by } : {}),
    ...(row.started_at ? { startedAt: iso(row.started_at) } : {}),
    ...(row.finished_at ? { finishedAt: iso(row.finished_at) } : {}),
    ...(row.worker_id ? { workerId: row.worker_id } : {}),
    ...(row.lease_token ? { leaseToken: row.lease_token } : {}),
    ...(row.lease_until ? { leaseUntil: iso(row.lease_until) } : {}),
    ...(row.input_snapshot_id ? { inputSnapshotId: row.input_snapshot_id } : {}),
    ...(row.input_checkpoint_seq === null ? {} : { inputCheckpointSeq: Number(row.input_checkpoint_seq) }),
    ...(output ? { output } : {}),
    ...(row.progress ? { progress: row.progress } : {}),
    ...(row.diagnostics?.length ? { diagnostics: row.diagnostics } : {})
  };
}

function materializationPayloadTarget(payload: unknown): Record<string, unknown> {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return {};
  const target = (payload as { target?: unknown }).target;
  return target && typeof target === "object" && !Array.isArray(target)
    ? target as Record<string, unknown>
    : {};
}

function boundedMaterializationLeaseMs(value: number | undefined): number {
  if (!Number.isFinite(value)) return 30_000;
  return Math.max(1000, Math.min(Math.floor(value ?? 30_000), 30 * 60 * 1000));
}

function materializationOperationTenantGroups<T extends PlatformTenantScope>(operations: T[]): T[][] {
  const groups = new Map<string, T[]>();
  for (const operation of operations) {
    const tenant = platformTenantScope(operation);
    const key = `${tenant.organizationId}\u0000${tenant.spaceId}`;
    const group = groups.get(key) ?? [];
    group.push(operation);
    groups.set(key, group);
  }
  return [...groups.values()];
}
