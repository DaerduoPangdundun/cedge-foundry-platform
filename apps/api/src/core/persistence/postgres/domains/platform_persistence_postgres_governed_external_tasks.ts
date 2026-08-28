import { randomUUID } from "node:crypto";
import pg from "pg";
import { platformSystemTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import type {
  GovernedExternalTaskAlertRecord,
  GovernedExternalTaskRunRecord,
  GovernedExternalTaskWorkerRecord
} from "#shared";
import {
  GOVERNED_EXTERNAL_TASK_AREA,
  PLATFORM_GOVERNED_EXTERNAL_TASK_MAX_CLAIM_TASKS,
  type PlatformGovernedExternalTaskClaimOptions,
  type PlatformGovernedExternalTaskEvent,
  type PlatformGovernedExternalTaskEventQuery,
  type PlatformGovernedExternalTaskListOptions,
  type PlatformGovernedExternalTaskMutation,
  type PlatformGovernedExternalTaskPersistence,
  type PlatformGovernedExternalTaskRecord
} from "../../platform_governed_external_task_persistence.js";
import { PlatformPersistenceConflictError } from "../../platform_persistence_helpers.js";
import type { PlatformPersistenceRecordPayloadTextFilter } from "../../platform_persistence_primitives.js";
import { appendPostgresEvent, appendPostgresEvents, listPostgresEvents } from "../platform_persistence_postgres_append.js";
import { writeBatchTransactionGuardStatements } from "../platform_persistence_postgres_model.js";
import { serializedPostgresJsonbValue } from "../platform_persistence_postgres_jsonb_batches.js";
import {
  queryPostgresTenant,
  releasePostgresTenantClient,
  setPostgresTenantContext
} from "../platform_persistence_postgres_tenant.js";

type GovernedTaskLockRunner = <T>(key: string, task: () => Promise<T>) => Promise<T>;

type GovernedTaskRecordRow<T> = pg.QueryResultRow & {
  record_id: string;
  payload: T;
  created_at: Date | string;
  updated_at: Date | string;
};

type GovernedTaskClaimCandidateRow = pg.QueryResultRow & {
  max_concurrent_runs: number;
  task_id: string;
};

export class PostgresPlatformGovernedExternalTaskPersistence implements PlatformGovernedExternalTaskPersistence {
  constructor(
    private readonly pool: pg.Pool,
    private readonly ready: () => Promise<void>,
    private readonly runWithLock: GovernedTaskLockRunner
  ) {}

  async getRun(
    namespace: string,
    runId: string
  ): Promise<PlatformGovernedExternalTaskRecord<GovernedExternalTaskRunRecord> | null> {
    await this.ready();
    const result = await queryPostgresTenant<GovernedTaskRecordRow<GovernedExternalTaskRunRecord>>(
      this.pool,
      platformSystemTenantScope(),
      `${runRecordSelectSql()}
       where organization_id = $1 and space_id = $2 and namespace = $3 and run_id = $4`,
      ["platform", "platform-default", namespace, runId]
    );
    return result.rows[0] ? mapRecordRow(result.rows[0]) : null;
  }

  async listRuns(
    namespace: string,
    options: PlatformGovernedExternalTaskListOptions = {}
  ): Promise<PlatformGovernedExternalTaskRecord<GovernedExternalTaskRunRecord>[]> {
    await this.ready();
    return this.queryRuns(namespace, options, boundedLimit(options.limit, 100));
  }

  async listAllRuns(
    namespace: string,
    options: Omit<PlatformGovernedExternalTaskListOptions, "limit"> = {}
  ): Promise<PlatformGovernedExternalTaskRecord<GovernedExternalTaskRunRecord>[]> {
    await this.ready();
    return this.queryRuns(namespace, options);
  }

  async getWorker(
    namespace: string,
    workerId: string
  ): Promise<PlatformGovernedExternalTaskRecord<GovernedExternalTaskWorkerRecord> | null> {
    await this.ready();
    const result = await queryPostgresTenant<GovernedTaskRecordRow<GovernedExternalTaskWorkerRecord>>(
      this.pool,
      platformSystemTenantScope(),
      `${workerRecordSelectSql()}
       where organization_id = $1 and space_id = $2 and namespace = $3 and worker_id = $4`,
      ["platform", "platform-default", namespace, workerId]
    );
    return result.rows[0] ? mapRecordRow(result.rows[0]) : null;
  }

  async listWorkers(
    namespace: string
  ): Promise<PlatformGovernedExternalTaskRecord<GovernedExternalTaskWorkerRecord>[]> {
    await this.ready();
    const result = await queryPostgresTenant<GovernedTaskRecordRow<GovernedExternalTaskWorkerRecord>>(
      this.pool,
      platformSystemTenantScope(),
      `${workerRecordSelectSql()}
       where organization_id = $1 and space_id = $2 and namespace = $3
       order by updated_at desc, worker_id desc`,
      ["platform", "platform-default", namespace]
    );
    return result.rows.map(mapRecordRow);
  }

  async listAlerts(
    namespace: string
  ): Promise<PlatformGovernedExternalTaskRecord<GovernedExternalTaskAlertRecord>[]> {
    await this.ready();
    const result = await queryPostgresTenant<GovernedTaskRecordRow<GovernedExternalTaskAlertRecord>>(
      this.pool,
      platformSystemTenantScope(),
      `${alertRecordSelectSql()}
       where organization_id = $1 and space_id = $2 and namespace = $3
       order by updated_at desc, alert_id desc`,
      ["platform", "platform-default", namespace]
    );
    return result.rows.map(mapRecordRow);
  }

  async listEvents(
    namespace: string,
    query: PlatformGovernedExternalTaskEventQuery = {}
  ): Promise<PlatformGovernedExternalTaskEvent[]> {
    await this.ready();
    const events = await listPostgresEvents(this.pool, {
      ...platformSystemTenantScope(),
      namespace,
      area: GOVERNED_EXTERNAL_TASK_AREA,
      ...(query.eventTypes ? { eventTypes: query.eventTypes } : {}),
      ...(query.recordId ? { recordId: query.recordId } : {}),
      limit: boundedLimit(query.limit, 50)
    });
    return events.map((event) => ({
      eventId: event.eventId,
      eventType: event.eventType,
      ...(event.recordId ? { recordId: event.recordId } : {}),
      payload: event.payload,
      createdAt: event.createdAt
    }));
  }

  async claimNextRun(
    namespace: string,
    options: PlatformGovernedExternalTaskClaimOptions
  ): Promise<PlatformGovernedExternalTaskRecord<GovernedExternalTaskRunRecord> | null> {
    assertGovernedTaskClaimOptionsBounded(options);
    await this.ready();
    const client = await this.pool.connect();
    let operationFailed = false;
    try {
      await client.query("begin");
      for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
      const tenant = await setPostgresTenantContext(client, platformSystemTenantScope());
      const taskIds = [...new Set(options.supportedTaskIds)].sort();
      const exhausted = await client.query<GovernedTaskRecordRow<GovernedExternalTaskRunRecord>>(
        governedTaskExhaustedLeaseSql(),
        [tenant.organizationId, tenant.spaceId, namespace, options.now, taskIds]
      );
      if (exhausted.rows.length) {
        await appendPostgresEvents(client, exhausted.rows.map((row) => ({
          namespace,
          area: GOVERNED_EXTERNAL_TASK_AREA,
          eventType: "governed_external_task.failed",
          recordId: row.record_id,
          payload: transitionEventPayload(row.payload),
          organizationId: tenant.organizationId,
          spaceId: tenant.spaceId
        })));
      }
      const policies = serializedPostgresJsonbValue(options.taskConcurrency.map((policy) => ({
        task_id: policy.taskId,
        max_concurrent_runs: policy.maxConcurrentRuns
      })), { valueLabel: "governed task concurrency policies" }).json;
      const routingBindings = serializedPostgresJsonbValue(
        options.routingBindings ?? [],
        { valueLabel: "governed task routing bindings" }
      ).json;
      const candidates = await client.query<GovernedTaskClaimCandidateRow>(
        governedTaskCandidateTasksSql(),
        [tenant.organizationId, tenant.spaceId, namespace, options.now, taskIds, policies, routingBindings]
      );
      const leaseUntil = new Date(Date.parse(options.now) + options.leaseMs).toISOString();
      let row: GovernedTaskRecordRow<GovernedExternalTaskRunRecord> | undefined;
      let acquiredTaskLock = false;
      const claimCandidate = async (candidate: GovernedTaskClaimCandidateRow) => {
        const leaseToken = `task_lease_${randomUUID()}`;
        const claimed = await client.query<GovernedTaskRecordRow<GovernedExternalTaskRunRecord>>(
          governedTaskClaimSql(),
          [
            tenant.organizationId,
            tenant.spaceId,
            namespace,
            options.now,
            options.workerId,
            leaseToken,
            leaseUntil,
            candidate.task_id,
            candidate.max_concurrent_runs,
            routingBindings
          ]
        );
        return claimed.rows[0];
      };
      for (const candidate of candidates.rows) {
        const locked = await client.query<{ locked: boolean }>(
          `select pg_try_advisory_xact_lock(
                    hashtext($1 || ':' || $2),
                    hashtext($3 || ':governed-external-task:' || $4)
                  ) as locked`,
          [tenant.organizationId, tenant.spaceId, namespace, candidate.task_id]
        );
        if (!locked.rows[0]?.locked) continue;
        acquiredTaskLock = true;
        row = await claimCandidate(candidate);
        if (row) break;
      }
      const fallback = candidates.rows[0];
      if (!row && !acquiredTaskLock && fallback) {
        await client.query(
          `select pg_advisory_xact_lock(
                    hashtext($1 || ':' || $2),
                    hashtext($3 || ':governed-external-task:' || $4)
                  )`,
          [tenant.organizationId, tenant.spaceId, namespace, fallback.task_id]
        );
        row = await claimCandidate(fallback);
      }
      if (row) {
        await appendPostgresEvent(client, {
          namespace,
          area: GOVERNED_EXTERNAL_TASK_AREA,
          eventType: "governed_external_task.claimed",
          recordId: row.record_id,
          payload: transitionEventPayload(row.payload),
          organizationId: tenant.organizationId,
          spaceId: tenant.spaceId
        });
      }
      await client.query("commit");
      return row ? mapRecordRow(row) : null;
    } catch (error) {
      operationFailed = true;
      await client.query("rollback");
      throw error;
    } finally {
      await releasePostgresTenantClient(client, operationFailed);
    }
  }

  async commit(namespace: string, mutations: PlatformGovernedExternalTaskMutation[]): Promise<void> {
    if (!mutations.length) return;
    await this.ready();
    const client = await this.pool.connect();
    let operationFailed = false;
    try {
      await client.query("begin");
      for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
      const tenant = await setPostgresTenantContext(client, platformSystemTenantScope());
      for (const mutation of mutations) {
        if (mutation.kind === "event.append") {
          await appendPostgresEvent(client, {
            namespace,
            area: GOVERNED_EXTERNAL_TASK_AREA,
            eventType: mutation.event.eventType,
            ...(mutation.event.recordId ? { recordId: mutation.event.recordId } : {}),
            payload: mutation.event.payload,
            organizationId: tenant.organizationId,
            spaceId: tenant.spaceId
          });
        } else if (mutation.kind === "run.upsert") {
          await upsertRun(client, tenant.organizationId, tenant.spaceId, namespace, mutation);
        } else if (mutation.kind === "worker.upsert") {
          await upsertWorker(client, tenant.organizationId, tenant.spaceId, namespace, mutation);
        } else {
          await upsertAlert(client, tenant.organizationId, tenant.spaceId, namespace, mutation);
        }
      }
      await client.query("commit");
    } catch (error) {
      operationFailed = true;
      await client.query("rollback");
      throw error;
    } finally {
      await releasePostgresTenantClient(client, operationFailed);
    }
  }

  async withLock<T>(key: string, task: () => Promise<T>): Promise<T> {
    return this.runWithLock(`governed-external-task:${key}`, task);
  }

  private async queryRuns(
    namespace: string,
    options: Omit<PlatformGovernedExternalTaskListOptions, "limit">,
    limit?: number
  ): Promise<PlatformGovernedExternalTaskRecord<GovernedExternalTaskRunRecord>[]> {
    const params: unknown[] = ["platform", "platform-default", namespace];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    appendRunFilters(where, params, options.payloadTextFilters ?? []);
    if (limit !== undefined) params.push(limit);
    const result = await queryPostgresTenant<GovernedTaskRecordRow<GovernedExternalTaskRunRecord>>(
      this.pool,
      platformSystemTenantScope(),
      `${runRecordSelectSql()}
       where ${where.join(" and ")}
       order by updated_at desc, run_id desc
       ${limit === undefined ? "" : `limit $${params.length}`}`,
      params
    );
    return result.rows.map(mapRecordRow);
  }
}

function appendRunFilters(
  where: string[],
  params: unknown[],
  filters: PlatformPersistenceRecordPayloadTextFilter[]
): void {
  const columns = new Map([
    ["taskId", "task_id"],
    ["idempotencyKey", "idempotency_key"],
    ["status", "status"],
    ["workerId", "worker_id"],
    ["retryOfRunId", "retry_of_run_id"]
  ]);
  for (const filter of filters) {
    const column = filter.path.length === 1 ? columns.get(filter.path[0] ?? "") : undefined;
    if (!column) throw new Error(`unsupported governed external task run filter: ${filter.path.join(".")}`);
    params.push(filter.equals);
    where.push(`${column} = $${params.length}`);
  }
}

async function upsertRun(
  client: pg.PoolClient,
  organizationId: string,
  spaceId: string,
  namespace: string,
  mutation: Extract<PlatformGovernedExternalTaskMutation, { kind: "run.upsert" }>
): Promise<void> {
  const { record, expected } = mutation;
  const run = record.payload;
  const params = [
    organizationId,
    spaceId,
    namespace,
    record.recordId,
    run.taskId,
    run.idempotencyKey,
    run.approvalId,
    run.status,
    run.attempt,
    run.maxAttempts,
    run.queuedAt,
    run.workerId ?? null,
    run.leaseUntil ?? null,
    run.retryOfRunId ?? null,
    serializedPostgresJsonbValue(run, { valueLabel: "governed external task run" }).json,
    record.createdAt,
    record.updatedAt,
    expected?.updatedAt ?? null,
    expected?.payloadStatus ?? null
  ];
  const result = await client.query(
    expected ? governedTaskRunExpectedUpdateSql() : governedTaskRunUpsertSql(),
    expected ? params : params.slice(0, 17)
  );
  if (expected && result.rowCount !== 1) throw new PlatformPersistenceConflictError();
}

async function upsertWorker(
  client: pg.PoolClient,
  organizationId: string,
  spaceId: string,
  namespace: string,
  mutation: Extract<PlatformGovernedExternalTaskMutation, { kind: "worker.upsert" }>
): Promise<void> {
  const { record, expected } = mutation;
  const worker = record.payload;
  const params = [
    organizationId,
    spaceId,
    namespace,
    record.recordId,
    worker.principalId,
    worker.status,
    worker.desiredState,
    worker.lastHeartbeatAt,
    worker.supportedTaskIds,
    serializedPostgresJsonbValue(worker, { valueLabel: "governed external task worker" }).json,
    record.createdAt,
    record.updatedAt,
    expected?.updatedAt ?? null
  ];
  const result = await client.query(
    expected ? governedTaskWorkerExpectedUpdateSql() : governedTaskWorkerUpsertSql(),
    expected ? params : params.slice(0, 12)
  );
  if (expected && result.rowCount !== 1) throw new PlatformPersistenceConflictError();
}

async function upsertAlert(
  client: pg.PoolClient,
  organizationId: string,
  spaceId: string,
  namespace: string,
  mutation: Extract<PlatformGovernedExternalTaskMutation, { kind: "alert.upsert" }>
): Promise<void> {
  const { record, expected } = mutation;
  const alert = record.payload;
  const params = [
    organizationId,
    spaceId,
    namespace,
    record.recordId,
    alert.kind,
    alert.severity,
    alert.subjectId,
    alert.active,
    serializedPostgresJsonbValue(alert, { valueLabel: "governed external task alert" }).json,
    record.createdAt,
    record.updatedAt,
    expected?.updatedAt ?? null
  ];
  const result = await client.query(
    expected ? governedTaskAlertExpectedUpdateSql() : governedTaskAlertUpsertSql(),
    expected ? params : params.slice(0, 11)
  );
  if (expected && result.rowCount !== 1) throw new PlatformPersistenceConflictError();
}

function runRecordSelectSql(): string {
  return `select run_id as record_id, payload, created_at, updated_at
          from platform_governed_external_task_runs`;
}

function workerRecordSelectSql(): string {
  return `select worker_id as record_id, payload, created_at, updated_at
          from platform_governed_external_task_workers`;
}

function alertRecordSelectSql(): string {
  return `select alert_id as record_id, payload, created_at, updated_at
          from platform_governed_external_task_alerts`;
}

function governedTaskRunUpsertSql(): string {
  return `insert into platform_governed_external_task_runs
            (organization_id, space_id, namespace, run_id, task_id, idempotency_key, approval_id,
             status, attempt, max_attempts, queued_at, worker_id, lease_until, retry_of_run_id,
             payload, created_at, updated_at)
          values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::timestamptz, $12,
                  $13::timestamptz, $14, $15::jsonb, $16::timestamptz, $17::timestamptz)
          on conflict (organization_id, space_id, namespace, run_id)
          do update set task_id = excluded.task_id,
                        idempotency_key = excluded.idempotency_key,
                        approval_id = excluded.approval_id,
                        status = excluded.status,
                        attempt = excluded.attempt,
                        max_attempts = excluded.max_attempts,
                        queued_at = excluded.queued_at,
                        worker_id = excluded.worker_id,
                        lease_until = excluded.lease_until,
                        retry_of_run_id = excluded.retry_of_run_id,
                        payload = excluded.payload,
                        updated_at = excluded.updated_at`;
}

function governedTaskRunExpectedUpdateSql(): string {
  return `update platform_governed_external_task_runs
          set task_id = $5,
              idempotency_key = $6,
              approval_id = $7,
              status = $8,
              attempt = $9,
              max_attempts = $10,
              queued_at = $11::timestamptz,
              worker_id = $12,
              lease_until = $13::timestamptz,
              retry_of_run_id = $14,
              payload = $15::jsonb,
              updated_at = $17::timestamptz
          where organization_id = $1 and space_id = $2 and namespace = $3 and run_id = $4
            and updated_at = $18::timestamptz
            and ($19::text is null or status = $19)`;
}

function governedTaskWorkerUpsertSql(): string {
  return `insert into platform_governed_external_task_workers
            (organization_id, space_id, namespace, worker_id, principal_id, status, desired_state,
             last_heartbeat_at, supported_task_ids, payload, created_at, updated_at)
          values ($1, $2, $3, $4, $5, $6, $7, $8::timestamptz, $9::text[], $10::jsonb,
                  $11::timestamptz, $12::timestamptz)
          on conflict (organization_id, space_id, namespace, worker_id)
          do update set principal_id = excluded.principal_id,
                        status = excluded.status,
                        desired_state = excluded.desired_state,
                        last_heartbeat_at = excluded.last_heartbeat_at,
                        supported_task_ids = excluded.supported_task_ids,
                        payload = excluded.payload,
                        updated_at = excluded.updated_at`;
}

function governedTaskWorkerExpectedUpdateSql(): string {
  return `update platform_governed_external_task_workers
          set principal_id = $5,
              status = $6,
              desired_state = $7,
              last_heartbeat_at = $8::timestamptz,
              supported_task_ids = $9::text[],
              payload = $10::jsonb,
              updated_at = $12::timestamptz
          where organization_id = $1 and space_id = $2 and namespace = $3 and worker_id = $4
            and updated_at = $13::timestamptz`;
}

function governedTaskAlertUpsertSql(): string {
  return `insert into platform_governed_external_task_alerts
            (organization_id, space_id, namespace, alert_id, kind, severity, subject_id, active,
             payload, created_at, updated_at)
          values ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::timestamptz, $11::timestamptz)
          on conflict (organization_id, space_id, namespace, alert_id)
          do update set kind = excluded.kind,
                        severity = excluded.severity,
                        subject_id = excluded.subject_id,
                        active = excluded.active,
                        payload = excluded.payload,
                        updated_at = excluded.updated_at`;
}

function governedTaskAlertExpectedUpdateSql(): string {
  return `update platform_governed_external_task_alerts
          set kind = $5,
              severity = $6,
              subject_id = $7,
              active = $8,
              payload = $9::jsonb,
              updated_at = $11::timestamptz
          where organization_id = $1 and space_id = $2 and namespace = $3 and alert_id = $4
            and updated_at = $12::timestamptz`;
}

function governedTaskExhaustedLeaseSql(): string {
  return `with candidates as (
            select organization_id, space_id, namespace, run_id
            from platform_governed_external_task_runs
            where organization_id = $1
              and space_id = $2
              and namespace = $3
              and task_id = any($5::text[])
              and status = 'running'
              and lease_until <= $4::timestamptz
              and attempt >= max_attempts
            order by lease_until asc, run_id asc
            limit 100
            for update skip locked
          )
          update platform_governed_external_task_runs runs
          set status = 'failed',
              worker_id = null,
              lease_until = null,
              updated_at = $4::timestamptz,
              payload = (runs.payload - 'workerId' - 'leaseToken' - 'leaseUntil' - 'lastHeartbeatAt') ||
                jsonb_build_object(
                  'status', 'failed',
                  'updatedAt', $4::text,
                  'finishedAt', $4::text,
                  'error', coalesce(runs.payload ->> 'error', 'Worker lease expired and retry budget was exhausted.')
                )
          from candidates
          where runs.organization_id = candidates.organization_id
            and runs.space_id = candidates.space_id
            and runs.namespace = candidates.namespace
            and runs.run_id = candidates.run_id
          returning runs.run_id as record_id, runs.payload, runs.created_at, runs.updated_at`;
}

function governedTaskCandidateTasksSql(): string {
  return `with requested_tasks as (
            select task_id, max_concurrent_runs
            from jsonb_to_recordset($6::jsonb) as policies(task_id text, max_concurrent_runs integer)
            where task_id = any($5::text[])
          )
          select policies.task_id, policies.max_concurrent_runs
          from requested_tasks policies
          join lateral (
            select runs.queued_at, runs.run_id
            from platform_governed_external_task_runs runs
            where runs.organization_id = $1
              and runs.space_id = $2
              and runs.namespace = $3
              and runs.task_id = policies.task_id
              and runs.status = any(array['queued', 'running']::text[])
              and (runs.status = 'queued' or runs.lease_until <= $4::timestamptz)
              and runs.attempt < runs.max_attempts
              and (
                not (runs.payload ? 'routing')
                or exists (
                  select 1
                  from jsonb_array_elements($7::jsonb) binding
                  where binding ->> 'taskId' = runs.task_id
                    and binding ->> 'projectId' = runs.payload #>> '{routing,projectId}'
                    and binding ->> 'resourceType' = runs.payload #>> '{routing,resourceType}'
                    and binding ->> 'resourceId' = runs.payload #>> '{routing,resourceId}'
                    and (
                      not (runs.payload -> 'routing' ? 'providerBindingId')
                      or binding ->> 'providerBindingId' = runs.payload #>> '{routing,providerBindingId}'
                    )
                )
              )
            order by runs.queued_at asc, runs.run_id asc
            limit 1
          ) candidate on true
          where (
            select count(*)
            from platform_governed_external_task_runs active
            where active.organization_id = $1
              and active.space_id = $2
              and active.namespace = $3
              and active.task_id = policies.task_id
              and active.status = 'running'
              and active.lease_until > $4::timestamptz
          ) < policies.max_concurrent_runs
          order by candidate.queued_at asc, candidate.run_id asc, policies.task_id asc`;
}

function governedTaskClaimSql(): string {
  return `with candidate as (
            select runs.organization_id, runs.space_id, runs.namespace, runs.run_id
            from platform_governed_external_task_runs runs
            where runs.organization_id = $1
              and runs.space_id = $2
              and runs.namespace = $3
              and runs.task_id = $8
              and runs.status = any(array['queued', 'running']::text[])
              and (runs.status = 'queued' or (runs.status = 'running' and runs.lease_until <= $4::timestamptz))
              and runs.attempt < runs.max_attempts
              and (
                not (runs.payload ? 'routing')
                or exists (
                  select 1
                  from jsonb_array_elements($10::jsonb) binding
                  where binding ->> 'taskId' = runs.task_id
                    and binding ->> 'projectId' = runs.payload #>> '{routing,projectId}'
                    and binding ->> 'resourceType' = runs.payload #>> '{routing,resourceType}'
                    and binding ->> 'resourceId' = runs.payload #>> '{routing,resourceId}'
                    and (
                      not (runs.payload -> 'routing' ? 'providerBindingId')
                      or binding ->> 'providerBindingId' = runs.payload #>> '{routing,providerBindingId}'
                    )
                )
              )
              and (
                select count(*)
                from platform_governed_external_task_runs active
                where active.organization_id = runs.organization_id
                  and active.space_id = runs.space_id
                  and active.namespace = runs.namespace
                  and active.task_id = runs.task_id
                  and active.status = 'running'
                  and active.lease_until > $4::timestamptz
              ) < $9::integer
            order by runs.queued_at asc, runs.run_id asc
            limit 1
            for update of runs skip locked
          )
          update platform_governed_external_task_runs runs
          set status = 'running',
              attempt = runs.attempt + 1,
              worker_id = $5,
              lease_until = $7::timestamptz,
              updated_at = $4::timestamptz,
              payload = (runs.payload - 'finishedAt') ||
                jsonb_build_object(
                  'status', 'running',
                  'attempt', runs.attempt + 1,
                  'updatedAt', $4::text,
                  'startedAt', coalesce(runs.payload ->> 'startedAt', $4::text),
                  'workerId', $5::text,
                  'leaseToken', $6::text,
                  'leaseUntil', $7::text,
                  'lastHeartbeatAt', $4::text
                ) ||
                case when runs.status = 'running'
                  then jsonb_build_object('error', 'Previous worker lease expired; run was reclaimed.')
                  else '{}'::jsonb
                end
          from candidate
          where runs.organization_id = candidate.organization_id
            and runs.space_id = candidate.space_id
            and runs.namespace = candidate.namespace
            and runs.run_id = candidate.run_id
          returning runs.run_id as record_id, runs.payload, runs.created_at, runs.updated_at`;
}

function transitionEventPayload(run: GovernedExternalTaskRunRecord): Record<string, unknown> {
  return {
    taskId: run.taskId,
    status: run.status,
    attempt: run.attempt,
    workerId: run.workerId,
    approvalId: run.approvalId
  };
}

function mapRecordRow<T>(row: GovernedTaskRecordRow<T>): PlatformGovernedExternalTaskRecord<T> {
  return {
    recordId: row.record_id,
    payload: row.payload,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at)
  };
}

function iso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function boundedLimit(limit: number | undefined, fallback: number): number {
  if (limit === undefined) return fallback;
  if (!Number.isInteger(limit) || limit < 1 || limit > 500) {
    throw new Error("governed external task persistence limit must be between 1 and 500");
  }
  return limit;
}

function assertGovernedTaskClaimOptionsBounded(options: PlatformGovernedExternalTaskClaimOptions): void {
  const maxTasks = PLATFORM_GOVERNED_EXTERNAL_TASK_MAX_CLAIM_TASKS;
  if (options.supportedTaskIds.length < 1 || options.supportedTaskIds.length > maxTasks) {
    throw new Error(`governed external task claim must contain between 1 and ${maxTasks} supported task ids`);
  }
  const taskIds = new Set(options.supportedTaskIds);
  if (taskIds.size !== options.supportedTaskIds.length) {
    throw new Error("governed external task claim supported task ids must be unique");
  }
  if (options.taskConcurrency.length !== taskIds.size || options.taskConcurrency.length > maxTasks) {
    throw new Error("governed external task claim must provide one bounded concurrency policy per supported task id");
  }
  const policyTaskIds = new Set<string>();
  for (const policy of options.taskConcurrency) {
    if (!taskIds.has(policy.taskId) || policyTaskIds.has(policy.taskId)) {
      throw new Error("governed external task claim concurrency policies must exactly match supported task ids");
    }
    if (!Number.isInteger(policy.maxConcurrentRuns) || policy.maxConcurrentRuns < 1 || policy.maxConcurrentRuns > 32) {
      throw new Error("governed external task claim concurrency must be between 1 and 32");
    }
    policyTaskIds.add(policy.taskId);
  }
  if ((options.routingBindings?.length ?? 0) > maxTasks) {
    throw new Error(`governed external task claim routing bindings must contain at most ${maxTasks} entries`);
  }
}
