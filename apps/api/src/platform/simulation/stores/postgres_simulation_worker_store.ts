import pg from "pg";
import type { SimulationProjectScope } from "#shared/simulation";
import {
  applySimulationWorkerDecisionToJob,
  cancelSimulationWorkerJob,
  expireSimulationWorkerJob,
  leaseSimulationWorkerJob,
  releaseSimulationWorkerJobLease
} from "../workers/contracts/simulation_worker_job_lifecycle.js";
import type {
  SimulationWorkerJobLeaseRequest,
  SimulationWorkerJobRecord
} from "../workers/contracts/simulation_worker_job_lifecycle.js";
import { SimulationServiceError } from "../contracts/simulation_errors.js";
import type {
  SimulationWorkerJobClaimQuery,
  SimulationWorkerJobQuery,
  SimulationWorkerJobStore,
  SimulationWorkerResultRecord,
  SimulationWorkerResultStore,
  SimulationWorkerStores
} from "./simulation_worker_store.js";
import type { SimulationWorkerCoordinatorDecision } from "../workers/process/simulation_worker_coordinator.js";
import {
  queryPostgresTenant,
  withPostgresTenantClient
} from "../../../core/persistence/postgres/platform_persistence_postgres_tenant.js";
import { platformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import { clone } from "./postgres_simulation_store_helpers.js";
import { createPostgresSimulationWorkerRegistrationStore } from "./postgres_simulation_worker_registration_store.js";
import { createPostgresSimulationWorkerOperationsStore } from "./postgres_simulation_worker_operations_store.js";
import { createPostgresSimulationWorkerTelemetryStore } from "./postgres_simulation_worker_telemetry_store.js";

interface PayloadRow<T> extends pg.QueryResultRow {
  payload: T;
}

interface PostgresSimulationWorkerStoreOptions {
  pool: pg.Pool;
  ready?: () => Promise<void>;
  scope?: SimulationProjectScope;
}

type Tenant = {
  organizationId: string;
  spaceId: string;
};

export function createPostgresSimulationWorkerStores(
  options: PostgresSimulationWorkerStoreOptions
): SimulationWorkerStores {
  const store = new PostgresSimulationWorkerStores(options);
  return {
    jobs: store.jobs,
    operations: store.operations,
    registrations: store.registrations,
    results: store.results,
    telemetry: store.telemetry
  };
}

export class PostgresSimulationWorkerStores implements SimulationWorkerStores {
  readonly jobs: SimulationWorkerJobStore;
  readonly operations: SimulationWorkerStores["operations"];
  readonly registrations: SimulationWorkerStores["registrations"];
  readonly results: SimulationWorkerResultStore;
  readonly telemetry: SimulationWorkerStores["telemetry"];

  private readonly pool: pg.Pool;
  private readonly ready: () => Promise<void>;
  private readonly scope: SimulationProjectScope;

  constructor(options: PostgresSimulationWorkerStoreOptions) {
    this.pool = options.pool;
    this.ready = options.ready ?? (async () => undefined);
    this.scope = options.scope ?? {};
    this.registrations = createPostgresSimulationWorkerRegistrationStore(options);
    this.operations = createPostgresSimulationWorkerOperationsStore(options);
    this.telemetry = createPostgresSimulationWorkerTelemetryStore(options);
    this.jobs = {
      applyDecisionToJob: (jobId, decision, now, scope) => this.applyDecisionToJob(jobId, decision, now, scope),
      cancelJob: (jobId, now, scope) => this.cancelJob(jobId, now, scope),
      claimNextJob: (query, request, scope) => this.claimNextJob(query, request, scope),
      createJob: (job, scope) => this.createJob(job, scope),
      expireJob: (jobId, now, scope) => this.expireJob(jobId, now, scope),
      getJob: (jobId, scope) => this.getJob(jobId, scope),
      leaseJob: (jobId, request, scope) => this.leaseJob(jobId, request, scope),
      releaseJobLease: (jobId, request, scope) => this.releaseJobLease(jobId, request, scope),
      listJobs: (query, limit, scope) => this.listJobs(query, limit, scope)
    };
    this.results = {
      createResult: (result, scope) => this.createResult(result, scope),
      getResult: (resultId, scope) => this.getResult(resultId, scope),
      getResultByOutputHash: (runId, tickIndex, outputHash, scope) =>
        this.getResultByOutputHash(runId, tickIndex, outputHash, scope),
      listPendingCommit: (limit, scope) => this.listPendingCommit(limit, scope),
      listResultsForJob: (jobId, limit, scope) => this.listResultsForJob(jobId, limit, scope),
      listResultsForTick: (runId, tickIndex, limit, scope) => this.listResultsForTick(runId, tickIndex, limit, scope),
      markResultCommitted: (resultId, now, scope) => this.markResultCommitted(resultId, now, scope)
    };
  }

  private async claimNextJob(
    query: SimulationWorkerJobClaimQuery,
    request: SimulationWorkerJobLeaseRequest,
    scope?: SimulationProjectScope
  ): Promise<SimulationWorkerJobRecord | null> {
    return this.withTransaction(async (client, tenant) => {
      if (request.maxConcurrency !== undefined) {
        await client.query(
          "select pg_advisory_xact_lock(hashtextextended($1, 0))",
          [`${tenant.organizationId}|${tenant.spaceId}|${scope?.projectId ?? ""}|${request.leaseOwner}`]
        );
        const capacityParams: unknown[] = [
          tenant.organizationId,
          tenant.spaceId,
          request.leaseOwner,
          request.now
        ];
        const capacityWhere = [
          "organization_id = $1",
          "space_id = $2",
          "lease_owner = $3",
          "status = 'leased'",
          "lease_expires_at > $4::timestamptz"
        ];
        if (scope?.projectId) {
          capacityParams.push(scope.projectId);
          capacityWhere.push(`payload->>'projectId' = $${capacityParams.length}`);
        }
        const active = await client.query<{ count: string }>(
          `select count(*)::text as count from platform_simulation_worker_jobs where ${capacityWhere.join(" and ")}`,
          capacityParams
        );
        if (Number(active.rows[0]?.count ?? 0) >= request.maxConcurrency) return null;
      }
      const params: unknown[] = [tenant.organizationId, tenant.spaceId];
      const where = [
        "organization_id = $1",
        "space_id = $2",
        "status = any($3::text[])",
        "attempt < max_attempts"
      ];
      params.push(["queued", "retry_wait"]);
      appendJobClaimFilters(where, params, query);
      if (scope?.projectId) {
        params.push(scope.projectId);
        where.push(`payload->>'projectId' = $${params.length}`);
      }
      const selected = await client.query<PayloadRow<SimulationWorkerJobRecord>>(
        `select payload
         from platform_simulation_worker_jobs
         where ${where.join(" and ")}
         order by created_at asc, job_id asc
         limit 1
         for update skip locked`,
        params
      );
      const job = selected.rows[0]?.payload;
      if (!job) return null;
      return this.updateJobRecord(client, tenant, leaseSimulationWorkerJob(clone(job), request));
    }, scope);
  }

  private async createJob(
    job: SimulationWorkerJobRecord,
    scope?: SimulationProjectScope
  ): Promise<SimulationWorkerJobRecord> {
    const tenant = this.tenantScope(scope);
    const result = await this.query<PayloadRow<SimulationWorkerJobRecord>>(
      `insert into platform_simulation_worker_jobs
        (organization_id, space_id, job_id, run_id, scenario_id, tick_index, status,
         attempt, max_attempts, rule_pack_id, input_hash, lease_owner, lease_token,
         lease_expires_at, output_hash, last_error, payload, created_at, updated_at,
         completed_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13,
               $14::timestamptz, $15, $16, $17::jsonb, $18::timestamptz,
               $19::timestamptz, $20::timestamptz)
       on conflict (organization_id, space_id, job_id) do nothing
       returning payload`,
      jobParams(tenant, job),
      scope
    );
    const saved = result.rows[0]?.payload;
    if (!saved) throw new SimulationServiceError("simulation worker job already exists", 409);
    return clone(saved);
  }

  private async getJob(jobId: string, scope?: SimulationProjectScope): Promise<SimulationWorkerJobRecord | null> {
    const tenant = this.tenantScope(scope);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, jobId];
    const projectClause = scope?.projectId ? ` and payload->>'projectId' = $4` : "";
    if (scope?.projectId) params.push(scope.projectId);
    const result = await this.query<PayloadRow<SimulationWorkerJobRecord>>(
      `select payload
       from platform_simulation_worker_jobs
       where organization_id = $1 and space_id = $2 and job_id = $3${projectClause}`,
      params,
      scope
    );
    return clone(result.rows[0]?.payload ?? null);
  }

  private async listJobs(
    query: SimulationWorkerJobQuery,
    limit: number,
    scope?: SimulationProjectScope
  ): Promise<SimulationWorkerJobRecord[]> {
    const tenant = this.tenantScope(scope);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId];
    const where = ["organization_id = $1", "space_id = $2"];
    appendJobFilters(where, params, query);
    if (scope?.projectId) {
      params.push(scope.projectId);
      where.push(`payload->>'projectId' = $${params.length}`);
    }
    params.push(normalizedLimit(limit));
    const result = await this.query<PayloadRow<SimulationWorkerJobRecord>>(
      `select payload
       from platform_simulation_worker_jobs
       where ${where.join(" and ")}
       order by created_at asc, job_id asc
       limit $${params.length}`,
      params,
      scope
    );
    return result.rows.map((row) => clone(row.payload));
  }

  private async leaseJob(
    jobId: string,
    request: SimulationWorkerJobLeaseRequest,
    scope?: SimulationProjectScope
  ): Promise<SimulationWorkerJobRecord> {
    return this.updateJobInTransaction(jobId, (job) => leaseSimulationWorkerJob(job, request), scope);
  }

  private async releaseJobLease(
    jobId: string,
    request: Parameters<SimulationWorkerJobStore["releaseJobLease"]>[1],
    scope?: SimulationProjectScope
  ): Promise<SimulationWorkerJobRecord> {
    return this.updateJobInTransaction(
      jobId,
      (job) => releaseSimulationWorkerJobLease(job, request),
      scope
    );
  }

  private async applyDecisionToJob(
    jobId: string,
    decision: SimulationWorkerCoordinatorDecision,
    now: string,
    scope?: SimulationProjectScope
  ): Promise<SimulationWorkerJobRecord> {
    return this.updateJobInTransaction(
      jobId,
      (job) => applySimulationWorkerDecisionToJob(job, decision, now),
      scope
    );
  }

  private async cancelJob(
    jobId: string,
    now: string,
    scope?: SimulationProjectScope
  ): Promise<SimulationWorkerJobRecord> {
    return this.updateJobInTransaction(jobId, (job) => cancelSimulationWorkerJob(job, now), scope);
  }

  private async expireJob(
    jobId: string,
    now: string,
    scope?: SimulationProjectScope
  ): Promise<SimulationWorkerJobRecord> {
    return this.updateJobInTransaction(jobId, (job) => expireSimulationWorkerJob(job, now), scope);
  }

  private async createResult(
    result: SimulationWorkerResultRecord,
    scope?: SimulationProjectScope
  ): Promise<SimulationWorkerResultRecord> {
    const tenant = this.tenantScope(scope);
    try {
      const inserted = await this.query<PayloadRow<SimulationWorkerResultRecord>>(
        `insert into platform_simulation_worker_results
          (organization_id, space_id, result_id, job_id, run_id, tick_index, status,
           decision_kind, output_hash, input_hash, worker_version, diagnostics, payload,
           created_at, completed_at, committed_at, duration_ms)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb,
                 $13::jsonb, $14::timestamptz, $15::timestamptz, $16::timestamptz, $17)
         on conflict on constraint platform_simulation_worker_results_output_unique do nothing
         returning payload`,
        resultParams(tenant, result),
        scope
      );
      const saved = inserted.rows[0]?.payload;
      if (saved) return clone(saved);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new SimulationServiceError("simulation worker result id conflict", 409);
      }
      throw error;
    }

    const existing = await this.getResultByOutputHash(
      result.runId,
      result.tickIndex,
      result.outputHash,
      scope
    );
    if (existing) return existing;
    throw new SimulationServiceError("simulation worker result id conflict", 409);
  }

  private async getResult(
    resultId: string,
    scope?: SimulationProjectScope
  ): Promise<SimulationWorkerResultRecord | null> {
    const tenant = this.tenantScope(scope);
    const result = await this.query<PayloadRow<SimulationWorkerResultRecord>>(
      `select payload
       from platform_simulation_worker_results
       where organization_id = $1 and space_id = $2 and result_id = $3`,
      [tenant.organizationId, tenant.spaceId, resultId],
      scope
    );
    return clone(result.rows[0]?.payload ?? null);
  }

  private async getResultByOutputHash(
    runId: string,
    tickIndex: number,
    outputHash: string,
    scope?: SimulationProjectScope
  ): Promise<SimulationWorkerResultRecord | null> {
    const tenant = this.tenantScope(scope);
    const result = await this.query<PayloadRow<SimulationWorkerResultRecord>>(
      `select payload
       from platform_simulation_worker_results
       where organization_id = $1 and space_id = $2 and run_id = $3
         and tick_index = $4 and output_hash = $5`,
      [tenant.organizationId, tenant.spaceId, runId, tickIndex, outputHash],
      scope
    );
    return clone(result.rows[0]?.payload ?? null);
  }

  private async listPendingCommit(
    limit: number,
    scope?: SimulationProjectScope
  ): Promise<SimulationWorkerResultRecord[]> {
    const tenant = this.tenantScope(scope);
    const result = await this.query<PayloadRow<SimulationWorkerResultRecord>>(
      `select payload
       from platform_simulation_worker_results
       where organization_id = $1 and space_id = $2
         and status = 'pending_commit' and decision_kind = 'ready_to_commit'
       order by created_at asc, result_id asc
       limit $3`,
      [tenant.organizationId, tenant.spaceId, normalizedLimit(limit)],
      scope
    );
    return result.rows.map((row) => clone(row.payload));
  }

  private async listResultsForJob(
    jobId: string,
    limit: number,
    scope?: SimulationProjectScope
  ): Promise<SimulationWorkerResultRecord[]> {
    const tenant = this.tenantScope(scope);
    const result = await this.query<PayloadRow<SimulationWorkerResultRecord>>(
      `select payload
       from platform_simulation_worker_results
       where organization_id = $1 and space_id = $2 and job_id = $3
       order by created_at asc, result_id asc
       limit $4`,
      [tenant.organizationId, tenant.spaceId, jobId, normalizedLimit(limit)],
      scope
    );
    return result.rows.map((row) => clone(row.payload));
  }

  private async listResultsForTick(
    runId: string,
    tickIndex: number,
    limit: number,
    scope?: SimulationProjectScope
  ): Promise<SimulationWorkerResultRecord[]> {
    const tenant = this.tenantScope(scope);
    const result = await this.query<PayloadRow<SimulationWorkerResultRecord>>(
      `select payload
       from platform_simulation_worker_results
       where organization_id = $1 and space_id = $2 and run_id = $3 and tick_index = $4
       order by created_at asc, result_id asc
       limit $5`,
      [tenant.organizationId, tenant.spaceId, runId, tickIndex, normalizedLimit(limit)],
      scope
    );
    return result.rows.map((row) => clone(row.payload));
  }

  private async markResultCommitted(
    resultId: string,
    now: string,
    scope?: SimulationProjectScope
  ): Promise<SimulationWorkerResultRecord> {
    return this.withTransaction(async (client, tenant) => {
      const result = await this.loadResultForUpdate(client, tenant, resultId);
      if (result.status === "committed") return clone(result);
      if (result.status !== "pending_commit") {
        throw new SimulationServiceError("simulation worker result cannot be marked committed", 409);
      }
      const updated = {
        ...result,
        committedAt: now,
        status: "committed" as const
      };
      return this.updateResultRecord(client, tenant, updated);
    }, scope);
  }

  private async updateJobInTransaction(
    jobId: string,
    transition: (job: SimulationWorkerJobRecord) => SimulationWorkerJobRecord,
    scope?: SimulationProjectScope
  ): Promise<SimulationWorkerJobRecord> {
    return this.withTransaction(async (client, tenant) => {
      const job = await this.loadJobForUpdate(client, tenant, jobId);
      if (scope?.projectId && job.projectId !== scope.projectId) {
        throw new SimulationServiceError("simulation worker job not found", 404);
      }
      return this.updateJobRecord(client, tenant, transition(job));
    }, scope);
  }

  private async loadJobForUpdate(
    client: pg.PoolClient,
    tenant: Tenant,
    jobId: string
  ): Promise<SimulationWorkerJobRecord> {
    const result = await client.query<PayloadRow<SimulationWorkerJobRecord>>(
      `select payload
       from platform_simulation_worker_jobs
       where organization_id = $1 and space_id = $2 and job_id = $3
       for update`,
      [tenant.organizationId, tenant.spaceId, jobId]
    );
    const job = result.rows[0]?.payload;
    if (!job) throw new SimulationServiceError("simulation worker job not found", 404);
    return clone(job);
  }

  private async updateJobRecord(
    client: pg.PoolClient,
    tenant: Tenant,
    job: SimulationWorkerJobRecord
  ): Promise<SimulationWorkerJobRecord> {
    const result = await client.query<PayloadRow<SimulationWorkerJobRecord>>(
      `update platform_simulation_worker_jobs
       set run_id = $4,
           scenario_id = $5,
           tick_index = $6,
           status = $7,
           attempt = $8,
           max_attempts = $9,
           rule_pack_id = $10,
           input_hash = $11,
           lease_owner = $12,
           lease_token = $13,
           lease_expires_at = $14::timestamptz,
           output_hash = $15,
           last_error = $16,
           payload = $17::jsonb,
           created_at = $18::timestamptz,
           updated_at = $19::timestamptz,
           completed_at = $20::timestamptz
       where organization_id = $1 and space_id = $2 and job_id = $3
       returning payload`,
      jobParams(tenant, job)
    );
    return clone(result.rows[0]!.payload);
  }

  private async loadResultForUpdate(
    client: pg.PoolClient,
    tenant: Tenant,
    resultId: string
  ): Promise<SimulationWorkerResultRecord> {
    const result = await client.query<PayloadRow<SimulationWorkerResultRecord>>(
      `select payload
       from platform_simulation_worker_results
       where organization_id = $1 and space_id = $2 and result_id = $3
       for update`,
      [tenant.organizationId, tenant.spaceId, resultId]
    );
    const record = result.rows[0]?.payload;
    if (!record) throw new SimulationServiceError("simulation worker result not found", 404);
    return clone(record);
  }

  private async updateResultRecord(
    client: pg.PoolClient,
    tenant: Tenant,
    result: SimulationWorkerResultRecord
  ): Promise<SimulationWorkerResultRecord> {
    const saved = await client.query<PayloadRow<SimulationWorkerResultRecord>>(
      `update platform_simulation_worker_results
       set job_id = $4,
           run_id = $5,
           tick_index = $6,
           status = $7,
           decision_kind = $8,
           output_hash = $9,
           input_hash = $10,
           worker_version = $11,
           diagnostics = $12::jsonb,
           payload = $13::jsonb,
           created_at = $14::timestamptz,
           completed_at = $15::timestamptz,
           committed_at = $16::timestamptz,
           duration_ms = $17
       where organization_id = $1 and space_id = $2 and result_id = $3
       returning payload`,
      resultParams(tenant, result)
    );
    return clone(saved.rows[0]!.payload);
  }

  private async query<T extends pg.QueryResultRow>(
    sql: string,
    params: unknown[] = [],
    scope?: SimulationProjectScope
  ): Promise<pg.QueryResult<T>> {
    await this.ready();
    return queryPostgresTenant<T>(this.pool, this.tenantScope(scope), sql, params);
  }

  private async withTransaction<T>(
    task: (client: pg.PoolClient, tenant: Tenant) => Promise<T>,
    scope?: SimulationProjectScope
  ): Promise<T> {
    await this.ready();
    return withPostgresTenantClient(this.pool, this.tenantScope(scope), async (client, tenant) => {
      await client.query("begin");
      try {
        const result = await task(client, tenant);
        await client.query("commit");
        return result;
      } catch (error) {
        await client.query("rollback").catch(() => undefined);
        throw error;
      }
    });
  }

  private tenantScope(scope?: SimulationProjectScope): Tenant {
    return platformTenantScope({ ...this.scope, ...scope });
  }
}

function appendJobFilters(
  where: string[],
  params: unknown[],
  query: SimulationWorkerJobQuery
): void {
  if (query.runId) {
    params.push(query.runId);
    where.push(`run_id = $${params.length}`);
  }
  if (query.scenarioId) {
    params.push(query.scenarioId);
    where.push(`scenario_id = $${params.length}`);
  }
  if (query.tickIndex !== undefined) {
    params.push(query.tickIndex);
    where.push(`tick_index = $${params.length}`);
  }
  if (query.status) {
    params.push(Array.isArray(query.status) ? query.status : [query.status]);
    where.push(`status = any($${params.length}::text[])`);
  }
}

function appendJobClaimFilters(
  where: string[],
  params: unknown[],
  query: SimulationWorkerJobClaimQuery
): void {
  if (query.runId) {
    params.push(query.runId);
    where.push(`run_id = $${params.length}`);
  }
  if (query.scenarioId) {
    params.push(query.scenarioId);
    where.push(`scenario_id = $${params.length}`);
  }
  if (query.tickIndex !== undefined) {
    params.push(query.tickIndex);
    where.push(`tick_index = $${params.length}`);
  }
  if (query.capabilityKeys?.length) {
    params.push(query.capabilityKeys);
    where.push(`(
      not (payload ? 'requiredCapabilityKeys')
      or jsonb_array_length(payload->'requiredCapabilityKeys') = 0
      or payload->'requiredCapabilityKeys' ?| $${params.length}::text[]
    )`);
  } else {
    where.push(`(
      not (payload ? 'requiredCapabilityKeys')
      or jsonb_array_length(payload->'requiredCapabilityKeys') = 0
    )`);
  }
}

function jobParams(tenant: Tenant, job: SimulationWorkerJobRecord): unknown[] {
  return [
    tenant.organizationId,
    tenant.spaceId,
    job.jobId,
    job.runId,
    job.scenarioId ?? null,
    job.tickIndex,
    job.status,
    job.attempt,
    job.maxAttempts,
    job.rulePackId ?? null,
    job.inputHash ?? null,
    job.leaseOwner ?? null,
    job.leaseToken ?? null,
    job.leaseExpiresAt ?? null,
    job.outputHash ?? null,
    job.lastError ?? null,
    JSON.stringify(job),
    job.createdAt,
    job.updatedAt,
    job.completedAt ?? null
  ];
}

function resultParams(tenant: Tenant, result: SimulationWorkerResultRecord): unknown[] {
  return [
    tenant.organizationId,
    tenant.spaceId,
    result.resultId,
    result.jobId,
    result.runId,
    result.tickIndex,
    result.status,
    result.decisionKind,
    result.outputHash,
    result.inputHash ?? null,
    result.workerVersion,
    JSON.stringify(result.diagnostics),
    JSON.stringify(result),
    result.createdAt,
    result.completedAt ?? null,
    result.committedAt ?? null,
    result.durationMs ?? null
  ];
}


function normalizedLimit(limit: number): number {
  return Number.isFinite(limit) ? Math.max(0, Math.trunc(limit)) : 0;
}

function isUniqueViolation(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && (error as { code?: unknown }).code === "23505");
}
