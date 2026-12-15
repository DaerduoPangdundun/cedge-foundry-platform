import { randomUUID } from "node:crypto";
import pg from "pg";
import type {
  PlatformAgentDraftRecord,
  PlatformAgentHarnessRunRecord,
  PlatformAgentHarnessSuiteRecord,
  PlatformAgentJobContextCompaction,
  PlatformAgentJobPlanNode,
  PlatformAgentJobRecord,
  PlatformAgentJobRuntimeDynamicSubplanSchedulerCandidate,
  PlatformAgentProviderUsageAlertRecord,
  PlatformAgentRuntimeBudgetPolicyRecord,
  PlatformAgentRuntimeDynamicNodeQueueItem,
  PlatformAgentRuntimeDynamicNodeStandaloneExecutionEligibility,
  PlatformAgentRuntimeDynamicNodeTerminalEvidenceItem,
  PlatformAgentRuntimeDynamicNodeQueueSummary,
  PlatformAgentRunRecord,
  PlatformAgentSessionRecord
} from "#shared/agents";
import type {
  PlatformAgentDraftUpsertOperation,
  PlatformAgentHarnessRunUpsertOperation,
  PlatformAgentHarnessSuiteUpsertOperation,
  PlatformAgentHarnessSuiteScheduleClaimOptions,
  PlatformAgentJobUpsertOperation,
  PlatformAgentJobClaimOptions,
  PlatformAgentJobPage,
  PlatformAgentJobPageOptions,
  PlatformAgentPersistence,
  PlatformAgentDraftPage,
  PlatformAgentDraftPageOptions,
  PlatformAgentPersistenceFilters,
  PlatformAgentNextRuntimeDynamicNodeClaimOptions,
  PlatformAgentContextCompactionSaveRecord,
  PlatformAgentContextCompactionStorePointer,
  PlatformAgentJobSchedulerFairnessState,
  PlatformAgentJobSchedulerFairnessStateRecord,
  PlatformAgentProviderUsageState,
  PlatformAgentProviderUsageStateMutation,
  PlatformAgentRuntimeSessionFileRecord,
  PlatformAgentRuntimeDynamicNodeClaimOptions,
  PlatformAgentRuntimeDynamicNodeClaimResult,
  PlatformAgentProviderUsageAlertUpsertOperation,
  PlatformAgentRuntimeBudgetPolicyUpsertOperation,
  PlatformAgentRunUpsertOperation
} from "../../../../platform/agents/support/platform_agent_persistence.js";
import {
  claimPlatformAgentRuntimeDynamicSubplanLease,
  platformAgentJobRuntimeDynamicNodeQueueItems,
  platformAgentJobRuntimeDynamicSubplanWorkItem,
  platformAgentRuntimeDynamicNodeQueueItemId,
  platformAgentRuntimeDynamicSubplanNodeIsDynamic,
  platformAgentJobsRuntimeDynamicNodeQueueItems,
  platformAgentRuntimeDynamicNodeQueueItemWithActiveRowLifecycle,
  sortPlatformAgentRuntimeDynamicNodeQueueItems
} from "../../../../platform/agents/runtime/platform_agent_runtime_dynamic_subplan.js";
import type { PlatformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { platformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { boundedLimit, writeBatchTransactionGuardStatements } from "../platform_persistence_postgres_model.js";
import { serializedPostgresJsonbValue } from "../platform_persistence_postgres_jsonb_batches.js";
import { advisoryLockKey } from "../platform_persistence_postgres_schema_model.js";
import {
  queryPostgresTenant,
  setPostgresTenantContext,
  withPostgresTenantClient
} from "../platform_persistence_postgres_tenant.js";

import { claimNextPostgresAgentJobRuntimeDynamicNodes, claimPostgresAgentJobRuntimeDynamicNodes } from "./platform_persistence_postgres_agents_runtime_claims.js";
import {
  AGENT_HARNESS_RUN_EXECUTION_KIND,
  AGENT_RUN_EXECUTION_KIND,
  agentHarnessRunExecutionId,
  agentRunExecutionId
} from "./platform_persistence_postgres_agents_executions.js";
import { addQualifiedProjectFilters, isoDateValue, normalizedExcludeProjectIds, numberValue, validIsoDate } from "./platform_persistence_postgres_agents_query_helpers.js";

const MAX_AGENT_RUNTIME_SESSION_FILES = 100;

function addAgentExecutionFilters(
  where: string[],
  params: unknown[],
  filters: PlatformAgentPersistenceFilters
): void {
  if (filters.projectId) {
    params.push(filters.projectId);
    where.push(`project_id = $${params.length}`);
  }
  if (filters.resourceId) {
    params.push(filters.resourceId);
    where.push(`resource_id = $${params.length}`);
  }
  if (filters.resourceType) {
    params.push(filters.resourceType);
    where.push(`metadata->>'resourceType' = $${params.length}`);
  }
  if (filters.conversationId) {
    params.push(filters.conversationId);
    where.push(`body->>'conversationId' = $${params.length}`);
  }
}
export class PostgresPlatformAgentPersistence implements PlatformAgentPersistence {
  constructor(
    private readonly pool: pg.Pool,
    private readonly ready: () => Promise<void>
  ) {}

  async upsertAgentRuntimeSession(
    namespace: string,
    session: PlatformAgentSessionRecord
  ): Promise<void> {
    await this.ready();
    const tenant = platformTenantScope(session);
    await withPostgresTenantClient(this.pool, tenant, async (client) => {
      await client.query(
        `insert into platform_agent_runtime_sessions
          (organization_id, space_id, namespace, session_id, agent_id, project_id, resource_id,
           resource_type, status, expires_at, updated_at, payload)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::timestamptz, $11::timestamptz, $12::jsonb)
         on conflict (organization_id, space_id, namespace, session_id)
         do update set agent_id = excluded.agent_id,
                       project_id = excluded.project_id,
                       resource_id = excluded.resource_id,
                       resource_type = excluded.resource_type,
                       status = excluded.status,
                       expires_at = excluded.expires_at,
                       updated_at = excluded.updated_at,
                       payload = excluded.payload`,
        [
          tenant.organizationId,
          tenant.spaceId,
          namespace,
          session.sessionId,
          session.agentId,
          session.projectId,
          session.resourceId,
          session.resourceType,
          session.status,
          session.expiresAt,
          session.updatedAt,
          serializedPostgresJsonbValue(session, { valueLabel: "Agent session" }).json
        ]
      );
    });
  }

  async getAgentRuntimeSession(
    namespace: string,
    agentId: string,
    sessionId: string,
    filters: PlatformAgentPersistenceFilters = {}
  ): Promise<PlatformAgentSessionRecord | null> {
    await this.ready();
    const tenant = platformTenantScope(filters);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace, agentId, sessionId];
    const where = [
      "organization_id = $1",
      "space_id = $2",
      "namespace = $3",
      "agent_id = $4",
      "session_id = $5"
    ];
    this.addProjectFilters(where, params, filters);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload from platform_agent_runtime_sessions where ${where.join(" and ")} limit 1`,
      params
    );
    return (result.rows[0]?.payload as PlatformAgentSessionRecord | undefined) ?? null;
  }

  async listAgentRuntimeSessions(
    namespace: string,
    limit = 100,
    filters: PlatformAgentPersistenceFilters = {}
  ): Promise<PlatformAgentSessionRecord[]> {
    await this.ready();
    return this.listProjectPayloads<PlatformAgentSessionRecord>(
      "platform_agent_runtime_sessions",
      namespace,
      "updated_at desc, session_id desc",
      boundedLimit(limit, 100, 500),
      filters
    );
  }

  async listAgentRuntimeSessionCleanupCandidates(
    namespace: string,
    now: string,
    limit = 100,
    filters: PlatformAgentPersistenceFilters = {}
  ): Promise<PlatformAgentSessionRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(filters);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace, now];
    const where = [
      "organization_id = $1",
      "space_id = $2",
      "namespace = $3",
      "status <> 'deleted'",
      "(status in ('closing', 'cleanup_failed', 'expired') or (status = 'active' and expires_at <= $4::timestamptz))"
    ];
    this.addProjectFilters(where, params, filters);
    params.push(boundedLimit(limit, 100, 500));
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload
       from platform_agent_runtime_sessions
       where ${where.join(" and ")}
       order by expires_at asc, session_id asc
       limit $${params.length}`,
      params
    );
    return result.rows.map((row) => row.payload as PlatformAgentSessionRecord);
  }

  async upsertAgentRuntimeSessionFiles(
    namespace: string,
    files: PlatformAgentRuntimeSessionFileRecord[]
  ): Promise<void> {
    await this.ready();
    if (!files.length) return;
    const tenant = platformTenantScope(files[0]);
    const sessionId = files[0]!.sessionId;
    const agentId = files[0]!.agentId;
    await withPostgresTenantClient(this.pool, tenant, async (client) => {
      await client.query("begin");
      try {
        for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
        await client.query(
          "select pg_advisory_xact_lock(hashtextextended($1, 0))",
          [[tenant.organizationId, tenant.spaceId, namespace, sessionId].join("\u001f")]
        );
        for (const file of files) {
          const fileTenant = platformTenantScope(file);
          if (fileTenant.organizationId !== tenant.organizationId || fileTenant.spaceId !== tenant.spaceId) {
            throw new Error("Agent runtime session file batch escaped its tenant scope");
          }
          if (file.sessionId !== sessionId || file.agentId !== agentId) {
            throw new Error("Agent runtime session file batch mixed sessions or agents");
          }
          await client.query(
            `insert into platform_agent_runtime_session_files
              (organization_id, space_id, namespace, session_id, file_id, agent_id, project_id,
               resource_id, resource_type, status, content_blob_ref, updated_at, payload)
             values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::timestamptz, $13::jsonb)
             on conflict (organization_id, space_id, namespace, session_id, file_id)
             do update set status = excluded.status,
                           content_blob_ref = excluded.content_blob_ref,
                           updated_at = excluded.updated_at,
                           payload = excluded.payload`,
            [
              tenant.organizationId,
              tenant.spaceId,
              namespace,
              file.sessionId,
              file.fileId,
              file.agentId,
              file.projectId,
              file.resourceId,
              file.resourceType,
              file.status,
              file.contentBlobRef ?? null,
              file.updatedAt,
              serializedPostgresJsonbValue(file, { valueLabel: "Agent session file" }).json
            ]
          );
        }
        const capacity = await client.query<{ total: string }>(
          `select count(*)::text as total
           from platform_agent_runtime_session_files
           where organization_id = $1 and space_id = $2 and namespace = $3
             and agent_id = $4 and session_id = $5 and status <> 'deleted'`,
          [tenant.organizationId, tenant.spaceId, namespace, agentId, sessionId]
        );
        if (Number(capacity.rows[0]?.total ?? 0) > MAX_AGENT_RUNTIME_SESSION_FILES) {
          const error = new Error(
            `agent session accepts at most ${MAX_AGENT_RUNTIME_SESSION_FILES} files`
          ) as Error & { status: number };
          error.status = 413;
          throw error;
        }
        await client.query("commit");
      } catch (error) {
        await client.query("rollback");
        throw error;
      }
    });
  }

  async listAgentRuntimeSessionFiles(
    namespace: string,
    agentId: string,
    sessionId: string,
    filters: PlatformAgentPersistenceFilters = {}
  ): Promise<PlatformAgentRuntimeSessionFileRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(filters);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace, agentId, sessionId];
    const where = [
      "organization_id = $1",
      "space_id = $2",
      "namespace = $3",
      "agent_id = $4",
      "session_id = $5"
    ];
    this.addProjectFilters(where, params, filters);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload
       from platform_agent_runtime_session_files
       where ${where.join(" and ")}
       order by updated_at desc, file_id desc`,
      params
    );
    return result.rows.map((row) => row.payload as PlatformAgentRuntimeSessionFileRecord);
  }

  async getAgentDraft(
    namespace: string,
    agentId: string,
    filters: PlatformAgentPersistenceFilters = {}
  ): Promise<PlatformAgentDraftRecord | null> {
    await this.ready();
    return this.getProjectPayload<PlatformAgentDraftRecord>(
      "platform_agent_drafts",
      "agent_id",
      namespace,
      agentId,
      filters
    );
  }

  async listAgentDrafts(
    namespace: string,
    limit = 100,
    filters: PlatformAgentPersistenceFilters = {}
  ): Promise<PlatformAgentDraftRecord[]> {
    await this.ready();
    return this.listProjectPayloads<PlatformAgentDraftRecord>(
      "platform_agent_drafts",
      namespace,
      "updated_at desc, agent_id desc",
      boundedLimit(limit, 100, 500),
      filters
    );
  }

  async listAgentDraftsPage(
    namespace: string,
    options: PlatformAgentDraftPageOptions = {}
  ): Promise<PlatformAgentDraftPage> {
    await this.ready();
    const bounded = boundedLimit(options.limit ?? 100, 100, 500);
    const tenant = platformTenantScope(options);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    this.addProjectFilters(where, params, options);
    if (options.status) {
      params.push(options.status);
      where.push(`status = $${params.length}`);
    }
    if (options.cursor) {
      params.push(options.cursor.updatedAt, options.cursor.agentId);
      const updatedAtParam = params.length - 1;
      const agentIdParam = params.length;
      where.push(`(
        updated_at < $${updatedAtParam}::timestamptz
        or (updated_at = $${updatedAtParam}::timestamptz and agent_id < $${agentIdParam})
      )`);
    }
    params.push(bounded + 1);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload, updated_at, agent_id
       from platform_agent_drafts
       where ${where.join(" and ")}
       order by updated_at desc, agent_id desc
       limit $${params.length}`,
      params
    );
    const rows = result.rows.slice(0, bounded);
    const last = result.rows.length > bounded ? rows.at(-1) : undefined;
    return {
      drafts: rows.map((row) => row.payload as PlatformAgentDraftRecord),
      ...(last
        ? {
            nextCursor: {
              updatedAt: isoDateValue(last.updated_at) ?? String(last.updated_at),
              agentId: String(last.agent_id)
            }
          }
        : {})
    };
  }

  async getAgentDraftByPublishedFunctionId(
    namespace: string,
    functionId: string,
    filters: PlatformAgentPersistenceFilters = {}
  ): Promise<PlatformAgentDraftRecord | null> {
    await this.ready();
    const tenant = platformTenantScope(filters);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace, functionId];
    const where = [
      "organization_id = $1",
      "space_id = $2",
      "namespace = $3",
      "status = 'published'",
      "payload->'publishedFunction'->>'functionId' = $4"
    ];
    this.addProjectFilters(where, params, filters);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload
       from platform_agent_drafts
       where ${where.join(" and ")}
       order by updated_at desc, agent_id desc
       limit 1`,
      params
    );
    return (result.rows[0]?.payload as PlatformAgentDraftRecord | undefined) ?? null;
  }

  async getAgentRun(
    namespace: string,
    runId: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<PlatformAgentRunRecord | null> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select body
       from platform_execution_records
       where organization_id = $1
         and space_id = $2
         and namespace = $3
         and execution_id = $4
         and kind_id = $5`,
      [tenant.organizationId, tenant.spaceId, namespace, agentRunExecutionId(runId), AGENT_RUN_EXECUTION_KIND]
    );
    return (result.rows[0]?.body as PlatformAgentRunRecord | undefined) ?? null;
  }

  async listAgentRuns(
    namespace: string,
    agentId: string,
    limit = 100,
    filters: PlatformAgentPersistenceFilters = {}
  ): Promise<PlatformAgentRunRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(filters);
    const params: unknown[] = [
      tenant.organizationId,
      tenant.spaceId,
      namespace,
      AGENT_RUN_EXECUTION_KIND,
      agentId
    ];
    const where = [
      "organization_id = $1",
      "space_id = $2",
      "namespace = $3",
      "kind_id = $4",
      "correlation_id = $5"
    ];
    addAgentExecutionFilters(where, params, filters);
    if (filters.excludeDeleted) where.push("coalesce(body->>'historyStatus', '') <> 'deleted'");
    params.push(boundedLimit(limit, 100, 500));
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select body
       from platform_execution_records
       where ${where.join(" and ")}
       order by started_at desc, execution_id desc
       limit $${params.length}`,
      params
    );
    return result.rows.map((row) => row.body as PlatformAgentRunRecord);
  }

  async getAgentHarnessRun(
    namespace: string,
    harnessRunId: string,
    filters: PlatformAgentPersistenceFilters = {}
  ): Promise<PlatformAgentHarnessRunRecord | null> {
    await this.ready();
    const tenant = platformTenantScope(filters);
    const params: unknown[] = [
      tenant.organizationId,
      tenant.spaceId,
      namespace,
      agentHarnessRunExecutionId(harnessRunId),
      AGENT_HARNESS_RUN_EXECUTION_KIND
    ];
    const where = [
      "organization_id = $1",
      "space_id = $2",
      "namespace = $3",
      "execution_id = $4",
      "kind_id = $5"
    ];
    addAgentExecutionFilters(where, params, filters);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select body
       from platform_execution_records
       where ${where.join(" and ")}
       limit 1`,
      params
    );
    return (result.rows[0]?.body as PlatformAgentHarnessRunRecord | undefined) ?? null;
  }

  async listAgentHarnessRuns(
    namespace: string,
    agentId: string,
    limit = 100,
    filters: PlatformAgentPersistenceFilters = {}
  ): Promise<PlatformAgentHarnessRunRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(filters);
    const params: unknown[] = [
      tenant.organizationId,
      tenant.spaceId,
      namespace,
      AGENT_HARNESS_RUN_EXECUTION_KIND,
      agentId
    ];
    const where = [
      "organization_id = $1",
      "space_id = $2",
      "namespace = $3",
      "kind_id = $4",
      "correlation_id = $5"
    ];
    addAgentExecutionFilters(where, params, filters);
    params.push(boundedLimit(limit, 100, 500));
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select body
       from platform_execution_records
       where ${where.join(" and ")}
       order by started_at desc, execution_id desc
       limit $${params.length}`,
      params
    );
    return result.rows.map((row) => row.body as PlatformAgentHarnessRunRecord);
  }

  async getAgentHarnessSuite(
    namespace: string,
    suiteId: string,
    filters: PlatformAgentPersistenceFilters = {}
  ): Promise<PlatformAgentHarnessSuiteRecord | null> {
    await this.ready();
    return this.getProjectPayload<PlatformAgentHarnessSuiteRecord>(
      "platform_agent_harness_suites",
      "suite_id",
      namespace,
      suiteId,
      filters
    );
  }

  async listAgentHarnessSuites(
    namespace: string,
    agentId: string,
    limit = 100,
    filters: PlatformAgentPersistenceFilters = {}
  ): Promise<PlatformAgentHarnessSuiteRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(filters);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace, agentId];
    const where = [
      "organization_id = $1",
      "space_id = $2",
      "namespace = $3",
      "agent_id = $4",
      "status <> 'archived'"
    ];
    this.addProjectFilters(where, params, filters);
    params.push(boundedLimit(limit, 100, 500));
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload
       from platform_agent_harness_suites
       where ${where.join(" and ")}
       order by updated_at desc, suite_id desc
       limit $${params.length}`,
      params
    );
    return result.rows.map((row) => row.payload as PlatformAgentHarnessSuiteRecord);
  }

  async claimDueAgentHarnessSuites(
    namespace: string,
    options: PlatformAgentHarnessSuiteScheduleClaimOptions
  ): Promise<PlatformAgentHarnessSuiteRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(options);
    const leaseMs = Math.max(1000, Math.min(60 * 60 * 1000, Math.trunc(options.leaseMs)));
    const limit = boundedLimit(options.limit ?? 100, 100, 500);
    return await withPostgresTenantClient(this.pool, tenant, async (client) => {
      await client.query("begin");
      try {
        for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
        const now = validIsoDate(options.now) ?? new Date().toISOString();
        const leaseUntil = new Date(Date.parse(now) + leaseMs).toISOString();
        const leaseToken = randomUUID();
        const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace, now];
        const where = [
          "organization_id = $1",
          "space_id = $2",
          "namespace = $3",
          "status <> 'archived'",
          "schedule_next_run_at is not null",
          "schedule_next_run_at <= $4::timestamptz",
          "(schedule_lease_until is null or schedule_lease_until <= $4::timestamptz)"
        ];
        this.addProjectFilters(where, params, options);
        params.push(limit);
        const candidates = await client.query(
          `select suite_id, payload
           from platform_agent_harness_suites
           where ${where.join(" and ")}
           order by schedule_next_run_at asc, suite_id asc
           for update skip locked
           limit $${params.length}`,
          params
        );
        const claimed: PlatformAgentHarnessSuiteRecord[] = [];
        for (const row of candidates.rows) {
          const current = row.payload as PlatformAgentHarnessSuiteRecord;
          if (!current.schedule?.enabled) {
            continue;
          }
          const updated: PlatformAgentHarnessSuiteRecord = {
            ...current,
            updatedAt: now,
            updatedBy: options.workerId,
            schedule: {
              ...current.schedule,
              leaseUntil,
              leaseToken,
              leaseWorkerId: options.workerId,
              updatedAt: now,
              updatedBy: options.workerId
            }
          };
          await client.query(
            `update platform_agent_harness_suites
             set schedule_lease_until = $5::timestamptz,
                 schedule_lease_token = $6,
                 schedule_worker_id = $7,
                 updated_at = $8::timestamptz,
                 updated_by = $9,
                 payload = $10::jsonb
             where organization_id = $1 and space_id = $2 and namespace = $3 and suite_id = $4`,
            [
              tenant.organizationId,
              tenant.spaceId,
              namespace,
              current.suiteId,
              leaseUntil,
              leaseToken,
              options.workerId,
              now,
              options.workerId,
              serializedPostgresJsonbValue(updated, { valueLabel: "Agent job" }).json
            ]
          );
          claimed.push(updated);
        }
        await client.query("commit");
        return claimed;
      } catch (error) {
        await client.query("rollback");
        throw error;
      }
    });
  }

  async getAgentJob(
    namespace: string,
    jobId: string,
    filters: PlatformAgentPersistenceFilters = {}
  ): Promise<PlatformAgentJobRecord | null> {
    await this.ready();
    return this.getProjectPayload<PlatformAgentJobRecord>(
      "platform_agent_jobs",
      "job_id",
      namespace,
      jobId,
      filters
    );
  }

  async listAgentJobs(
    namespace: string,
    agentId: string,
    limit = 100,
    filters: PlatformAgentPersistenceFilters & { status?: PlatformAgentJobRecord["status"] } = {}
  ): Promise<PlatformAgentJobRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(filters);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace, agentId];
    const where = [
      "organization_id = $1",
      "space_id = $2",
      "namespace = $3",
      "agent_id = $4"
    ];
    this.addProjectFilters(where, params, filters);
    if (filters.status) {
      params.push(filters.status);
      where.push(`status = $${params.length}`);
    }
    params.push(boundedLimit(limit, 100, 500));
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload
       from platform_agent_jobs
       where ${where.join(" and ")}
       order by updated_at desc, job_id desc
       limit $${params.length}`,
      params
    );
    return result.rows.map((row) => row.payload as PlatformAgentJobRecord);
  }

  async listAgentJobsPage(
    namespace: string,
    agentId: string,
    options: PlatformAgentJobPageOptions = {}
  ): Promise<PlatformAgentJobPage> {
    await this.ready();
    const bounded = boundedLimit(options.limit ?? 100, 100, 500);
    const tenant = platformTenantScope(options);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace, agentId];
    const where = [
      "organization_id = $1",
      "space_id = $2",
      "namespace = $3",
      "agent_id = $4"
    ];
    this.addProjectFilters(where, params, options);
    if (options.status) {
      params.push(options.status);
      where.push(`status = $${params.length}`);
    }
    if (options.jobCursor) {
      params.push(options.jobCursor.updatedAt, options.jobCursor.jobId);
      const updatedAtParam = params.length - 1;
      const jobIdParam = params.length;
      where.push(`(
        updated_at < $${updatedAtParam}::timestamptz
        or (updated_at = $${updatedAtParam}::timestamptz and job_id < $${jobIdParam})
      )`);
    }
    params.push(bounded + 1);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload, updated_at, job_id
       from platform_agent_jobs
       where ${where.join(" and ")}
       order by updated_at desc, job_id desc
       limit $${params.length}`,
      params
    );
    const rows = result.rows.slice(0, bounded);
    const last = result.rows.length > bounded ? rows.at(-1) : undefined;
    return {
      jobs: rows.map((row) => row.payload as PlatformAgentJobRecord),
      ...(last
        ? {
            nextCursor: {
              updatedAt: isoDateValue(last.updated_at) ?? String(last.updated_at),
              jobId: String(last.job_id)
            }
          }
        : {})
    };
  }

  async listAgentRuntimeDynamicNodeQueueItems(
    namespace: string,
    limit = 100,
    filters: PlatformAgentPersistenceFilters = {}
  ): Promise<PlatformAgentRuntimeDynamicNodeQueueItem[]> {
    await this.ready();
    const tenant = platformTenantScope(filters);
    const cappedLimit = boundedLimit(limit, 100, 500);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    const where = [
      "organization_id = $1",
      "space_id = $2",
      "namespace = $3",
      "status in ('queued', 'running')"
    ];
    this.addProjectFilters(where, params, filters);
    params.push(cappedLimit);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload
       from platform_agent_runtime_dynamic_nodes
       where ${where.join(" and ")}
       order by priority desc, queued_at asc, owner_job_id asc, node_id asc
       limit $${params.length}`,
      params
    );
    const rowItems = result.rows.map((row) =>
      platformAgentRuntimeDynamicNodeQueueItemWithActiveRowLifecycle(
        row.payload as PlatformAgentRuntimeDynamicNodeQueueItem
      )
    );
    const remainingLimit = cappedLimit - rowItems.length;
    if (remainingLimit <= 0) return rowItems;

    const fallbackParams: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    const fallbackWhere = [
      "organization_id = $1",
      "space_id = $2",
      "namespace = $3",
      "status in ('queued', 'running')",
      "payload->>'jobType' = 'agent_run'",
      "payload #> '{progress,plan,nodes}' is not null",
      `not exists (
        select 1
        from platform_agent_runtime_dynamic_nodes nodes
        where nodes.organization_id = platform_agent_jobs.organization_id
          and nodes.space_id = platform_agent_jobs.space_id
          and nodes.namespace = platform_agent_jobs.namespace
          and nodes.owner_job_id = platform_agent_jobs.job_id
      )`
    ];
    this.addProjectFilters(fallbackWhere, fallbackParams, filters);
    fallbackParams.push(boundedLimit(remainingLimit * 3, 100, 1000));
    const fallback = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload
       from platform_agent_jobs
       where ${fallbackWhere.join(" and ")}
       order by priority desc, queued_at asc, job_id asc
       limit $${fallbackParams.length}`,
      fallbackParams
    );
    const fallbackItems = platformAgentJobsRuntimeDynamicNodeQueueItems(
      fallback.rows.map((row) => row.payload as PlatformAgentJobRecord)
    );
    return sortPlatformAgentRuntimeDynamicNodeQueueItems([...rowItems, ...fallbackItems]).slice(0, cappedLimit);
  }

  async listAgentRuntimeDynamicNodeTerminalEvidence(
    namespace: string,
    limit = 100,
    filters: PlatformAgentPersistenceFilters = {}
  ): Promise<PlatformAgentRuntimeDynamicNodeTerminalEvidenceItem[]> {
    await this.ready();
    const tenant = platformTenantScope(filters);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    const where = [
      "organization_id = $1",
      "space_id = $2",
      "namespace = $3",
      "status in ('completed', 'failed', 'canceled')"
    ];
    this.addProjectFilters(where, params, filters);
    params.push(boundedLimit(limit, 100, 500));
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select queue_item_id,
              owner_job_id,
              agent_id,
              project_id,
              resource_id,
              resource_type,
              node_id,
              kind,
              status,
              reason,
              priority,
              queued_at,
              updated_at
       from platform_agent_runtime_dynamic_node_terminal_history
       where ${where.join(" and ")}
       order by terminal_at desc, queued_at desc, owner_job_id asc, node_id asc
       limit $${params.length}`,
      params
    );
    return result.rows.map((row) => ({
      queueItemId: String(row.queue_item_id),
      ownerJobId: String(row.owner_job_id),
      agentId: String(row.agent_id),
      projectId: String(row.project_id),
      resourceId: String(row.resource_id),
      resourceType: row.resource_type as PlatformAgentRuntimeDynamicNodeTerminalEvidenceItem["resourceType"],
      nodeId: String(row.node_id),
      kind: row.kind as PlatformAgentRuntimeDynamicNodeTerminalEvidenceItem["kind"],
      status: row.status as PlatformAgentRuntimeDynamicNodeTerminalEvidenceItem["status"],
      reason: row.reason as PlatformAgentRuntimeDynamicNodeTerminalEvidenceItem["reason"],
      priority: Number(row.priority ?? 0),
      queuedAt: isoDateValue(row.queued_at) ?? String(row.queued_at),
      updatedAt: isoDateValue(row.updated_at) ?? String(row.updated_at),
      storage: "platform_agent_runtime_dynamic_nodes",
      terminalAuthority: "owning_agent_run_job"
    }));
  }

  async summarizeAgentRuntimeDynamicNodeQueue(
    namespace: string,
    filters: PlatformAgentPersistenceFilters = {}
  ): Promise<PlatformAgentRuntimeDynamicNodeQueueSummary> {
    await this.ready();
    const tenant = platformTenantScope(filters);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    const where = [
      "organization_id = $1",
      "space_id = $2",
      "namespace = $3",
      "status in ('queued', 'running')"
    ];
    this.addProjectFilters(where, params, filters);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select
         sum(case when status in ('queued', 'running') then 1 else 0 end)::integer as item_count,
         sum(case when status = 'queued' then 1 else 0 end)::integer as queued_items,
         sum(case when status = 'running' then 1 else 0 end)::integer as running_items,
         sum(case when status in ('completed', 'failed', 'canceled') then 1 else 0 end)::integer as terminal_items,
         sum(case when status = 'completed' then 1 else 0 end)::integer as completed_items,
         sum(case when status = 'failed' then 1 else 0 end)::integer as failed_items,
         sum(case when status = 'canceled' then 1 else 0 end)::integer as canceled_items,
         sum(case when status = 'running' and lease_until <= now() then 1 else 0 end)::integer as expired_running_items,
         sum(case when status in ('queued', 'running') and payload->>'executable' = 'true' then 1 else 0 end)::integer as executable_items,
         sum(case when status = 'running' then 1 else 0 end)::integer as claimed_items,
         sum(case when status in ('queued', 'running') and standalone_execution->>'eligible' = 'true' then 1 else 0 end)::integer as standalone_eligible_items,
         sum(case when status in ('queued', 'running') and kind = 'model_turn' then 1 else 0 end)::integer as model_turn_items,
         sum(case when status in ('queued', 'running') and kind = 'tool_batch' then 1 else 0 end)::integer as tool_batch_items,
         sum(case when status in ('queued', 'running') and kind = 'tool_call' then 1 else 0 end)::integer as tool_call_items,
         sum(case when status in ('queued', 'running') and reason = 'requires_model_tool_call_payload' then 1 else 0 end)::integer as payload_missing_items,
         min(queued_at) filter (where status in ('queued', 'running')) as oldest_queued_at,
         max(queued_at) filter (where status in ('queued', 'running')) as newest_queued_at,
         min(lease_until) filter (where status = 'running') as oldest_lease_until,
         max(lease_until) filter (where status = 'running') as newest_lease_until,
         max(priority) filter (where status in ('queued', 'running')) as highest_priority,
         min(priority) filter (where status in ('queued', 'running')) as lowest_priority
       from platform_agent_runtime_dynamic_nodes
       where ${where.join(" and ")}`,
      params
    );
    const row = result.rows[0] ?? {};
    const oldestQueuedAt = isoDateValue(row.oldest_queued_at);
    const newestQueuedAt = isoDateValue(row.newest_queued_at);
    const oldestLeaseUntil = isoDateValue(row.oldest_lease_until);
    const newestLeaseUntil = isoDateValue(row.newest_lease_until);
    const highestPriority = numberValue(row.highest_priority);
    const lowestPriority = numberValue(row.lowest_priority);
    return {
      itemCount: Number(row.item_count ?? 0),
      queuedItems: Number(row.queued_items ?? 0),
      runningItems: Number(row.running_items ?? 0),
      terminalItems: Number(row.terminal_items ?? 0),
      completedItems: Number(row.completed_items ?? 0),
      failedItems: Number(row.failed_items ?? 0),
      canceledItems: Number(row.canceled_items ?? 0),
      expiredRunningItems: Number(row.expired_running_items ?? 0),
      executableItems: Number(row.executable_items ?? 0),
      claimedItems: Number(row.claimed_items ?? 0),
      standaloneEligibleItems: Number(row.standalone_eligible_items ?? 0),
      modelTurnItems: Number(row.model_turn_items ?? 0),
      toolBatchItems: Number(row.tool_batch_items ?? 0),
      toolCallItems: Number(row.tool_call_items ?? 0),
      payloadMissingItems: Number(row.payload_missing_items ?? 0),
      ...(oldestQueuedAt ? { oldestQueuedAt } : {}),
      ...(newestQueuedAt ? { newestQueuedAt } : {}),
      ...(oldestLeaseUntil ? { oldestLeaseUntil } : {}),
      ...(newestLeaseUntil ? { newestLeaseUntil } : {}),
      ...(highestPriority !== undefined ? { highestPriority } : {}),
      ...(lowestPriority !== undefined ? { lowestPriority } : {})
    };
  }

  async claimNextAgentJob(
    namespace: string,
    options: PlatformAgentJobClaimOptions
  ): Promise<PlatformAgentJobRecord | null> {
    await this.ready();
    const tenant = platformTenantScope(options);
    const leaseMs = Math.max(1000, Math.min(60 * 60 * 1000, Math.trunc(options.leaseMs)));
    return await withPostgresTenantClient(this.pool, tenant, async (client) => {
      await client.query("begin");
      try {
        for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
        const now = new Date().toISOString();
        const leaseUntil = new Date(Date.now() + leaseMs).toISOString();
        const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace, now];
        const where = [
          "organization_id = $1",
          "space_id = $2",
          "namespace = $3",
          "(status = 'queued' or (status in ('running', 'cancel_requested') and lease_until <= $4::text::timestamptz))"
        ];
        this.addProjectFilters(where, params, options);
        if (options.jobId) { params.push(options.jobId); where.push(`job_id = $${params.length}`); }
        const excludeProjectIds = normalizedExcludeProjectIds(options.excludeProjectIds);
        if (excludeProjectIds.length) {
          params.push(excludeProjectIds);
          where.push(`project_id <> all($${params.length}::text[])`);
        }
        const orderTerms = ["priority desc"];
        if (options.preferRuntimeContinuations === true) {
          orderTerms.push(`case when payload->>'jobType' = 'agent_run'
                    and payload #>> '{progress,contextCompaction,status}' = 'compacted'
                    and payload #>> '{progress,plan,resumeHint,retryable}' = 'true'
                    and (
                      payload #>> '{progress,plan,resumeHint,nodeId}' like 'agent-plan:model:turn:%'
                      or (
                        payload #>> '{progress,plan,resumeHint,nodeId}' like 'agent-plan:tools:turn:%'
                        and exists (
                          select 1
                          from jsonb_array_elements(coalesce(payload #> '{progress,contextCompaction,summary,modelToolCallCheckpoints}', '[]'::jsonb)) checkpoint
                          where checkpoint->>'turn' = substring(payload #>> '{progress,plan,resumeHint,nodeId}' from '^agent-plan:tools:turn:([0-9]+)$')
                            and jsonb_array_length(coalesce(checkpoint->'toolCalls', '[]'::jsonb)) > 0
                        )
                      )
                      or (
                        payload #>> '{progress,plan,resumeHint,nodeId}' like 'agent-plan:tool:%'
                        and exists (
                          select 1
                          from jsonb_array_elements(coalesce(payload #> '{progress,contextCompaction,summary,modelToolCallCheckpoints}', '[]'::jsonb)) checkpoint
                          where jsonb_array_length(coalesce(checkpoint->'toolCalls', '[]'::jsonb)) = 1
                            and regexp_replace(lower(checkpoint #>> '{toolCalls,0,id}'), '[^a-z0-9_.:-]+', '-', 'g') = substring(payload #>> '{progress,plan,resumeHint,nodeId}' from '^agent-plan:tool:[^:]+:([^:]+)$')
                        )
                      )
                      or (
                        payload #> '{progress,contextCompaction,storeRef}' is not null
                        and payload #> '{progress,contextCompaction,summary}' is null
                      )
                    )
                  then 0 else 1 end asc`);
        }
        if (options.preferRuntimeDynamicSubplans === true) {
          orderTerms.push(`case when payload->>'jobType' = 'agent_run'
                    and exists (
                      select 1
                      from jsonb_array_elements_text(coalesce(payload #> '{progress,plan,scheduling,runnableNodeIds}', '[]'::jsonb)) runnable(node_id)
                      where exists (
                        select 1
                        from jsonb_array_elements(coalesce(payload #> '{progress,plan,nodes}', '[]'::jsonb)) node
                        where node->>'nodeId' = runnable.node_id
                          and node->>'status' = 'pending'
                      )
                        and (
                          runnable.node_id like 'agent-plan:model:turn:%'
                          or (
                            runnable.node_id like 'agent-plan:tools:turn:%'
                            and exists (
                              select 1
                              from jsonb_array_elements(coalesce(payload #> '{progress,contextCompaction,summary,modelToolCallCheckpoints}', '[]'::jsonb)) checkpoint
                              where checkpoint->>'turn' = substring(runnable.node_id from '^agent-plan:tools:turn:([0-9]+)$')
                                and jsonb_array_length(coalesce(checkpoint->'toolCalls', '[]'::jsonb)) > 0
                            )
                          )
                          or (
                            runnable.node_id like 'agent-plan:tool:%'
                            and exists (
                              select 1
                              from jsonb_array_elements(coalesce(payload #> '{progress,contextCompaction,summary,modelToolCallCheckpoints}', '[]'::jsonb)) checkpoint
                              where jsonb_array_length(coalesce(checkpoint->'toolCalls', '[]'::jsonb)) = 1
                                and regexp_replace(lower(checkpoint #>> '{toolCalls,0,id}'), '[^a-z0-9_.:-]+', '-', 'g') = substring(runnable.node_id from '^agent-plan:tool:[^:]+:([^:]+)$')
                            )
                          )
                        )
                    )
                    or exists (
                      select 1
                      from jsonb_array_elements(coalesce(payload #> '{progress,plan,nodes}', '[]'::jsonb)) node
                      where node->>'status' = 'running'
                        and node #>> '{lease,leaseUntil}' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\\.[0-9]{3})?Z$'
                        and node #>> '{lease,leaseUntil}' <= $4
                        and (
                          node->>'nodeId' like 'agent-plan:model:turn:%'
                          or (
                            node->>'nodeId' like 'agent-plan:tools:turn:%'
                            and exists (
                              select 1
                              from jsonb_array_elements(coalesce(payload #> '{progress,contextCompaction,summary,modelToolCallCheckpoints}', '[]'::jsonb)) checkpoint
                              where checkpoint->>'turn' = substring(node->>'nodeId' from '^agent-plan:tools:turn:([0-9]+)$')
                                and jsonb_array_length(coalesce(checkpoint->'toolCalls', '[]'::jsonb)) > 0
                            )
                          )
                          or (
                            node->>'nodeId' like 'agent-plan:tool:%'
                            and exists (
                              select 1
                              from jsonb_array_elements(coalesce(payload #> '{progress,contextCompaction,summary,modelToolCallCheckpoints}', '[]'::jsonb)) checkpoint
                              where jsonb_array_length(coalesce(checkpoint->'toolCalls', '[]'::jsonb)) = 1
                                and regexp_replace(lower(checkpoint #>> '{toolCalls,0,id}'), '[^a-z0-9_.:-]+', '-', 'g') = substring(node->>'nodeId' from '^agent-plan:tool:[^:]+:([^:]+)$')
                            )
                          )
                        )
                    )
                  then 0 else 1 end asc`);
        }
        orderTerms.push("queued_at asc", "job_id asc");
        const orderBy = orderTerms.join(",\n             ");
        const candidate = await client.query(
          `select payload
           from platform_agent_jobs
           where ${where.join(" and ")}
           order by ${orderBy}
           for update skip locked
           limit 1`,
          params
        );
        const current = candidate.rows[0]?.payload as PlatformAgentJobRecord | undefined;
        if (!current) {
          await client.query("commit");
          return null;
        }
        const claimed: PlatformAgentJobRecord = {
          ...current,
          status: current.status === "cancel_requested" ? "cancel_requested" : "running",
          attempts: current.attempts + (current.status === "cancel_requested" ? 0 : 1),
          startedAt: current.startedAt ?? now,
          updatedAt: now,
          updatedBy: options.workerId,
          workerId: options.workerId,
          leaseToken: randomUUID(),
          leaseUntil,
          error: undefined
        };
        await client.query(
          `update platform_agent_jobs
           set status = $5,
               attempts = $6,
               started_at = $7::timestamptz,
               lease_until = $8::timestamptz,
               worker_id = $9,
               updated_at = $10::timestamptz,
               updated_by = $11,
               payload = $12::jsonb
           where organization_id = $1 and space_id = $2 and namespace = $3 and job_id = $4`,
          [
            tenant.organizationId,
            tenant.spaceId,
            namespace,
            claimed.jobId,
            claimed.status,
            claimed.attempts,
            claimed.startedAt,
            claimed.leaseUntil,
            claimed.workerId,
            claimed.updatedAt,
            claimed.updatedBy,
            serializedPostgresJsonbValue(claimed, { valueLabel: "claimed Agent job" }).json
          ]
        );
        await client.query("commit");
        return claimed;
      } catch (error) {
        await client.query("rollback");
        throw error;
      }
    });
  }

  async claimAgentJobRuntimeDynamicNodes(
    namespace: string,
    options: PlatformAgentRuntimeDynamicNodeClaimOptions
  ): Promise<PlatformAgentRuntimeDynamicNodeClaimResult | null> {
    await this.ready();
    return claimPostgresAgentJobRuntimeDynamicNodes(this.pool, namespace, options);
  }

  async claimNextAgentJobRuntimeDynamicNodes(
    namespace: string,
    options: PlatformAgentNextRuntimeDynamicNodeClaimOptions
  ): Promise<PlatformAgentRuntimeDynamicNodeClaimResult | null> {
    await this.ready();
    return claimNextPostgresAgentJobRuntimeDynamicNodes(this.pool, namespace, options);
  }

  async getAgentRuntimeBudgetPolicy(
    namespace: string,
    agentId: string,
    filters: PlatformAgentPersistenceFilters = {}
  ): Promise<PlatformAgentRuntimeBudgetPolicyRecord | null> {
    await this.ready();
    return this.getProjectPayload<PlatformAgentRuntimeBudgetPolicyRecord>(
      "platform_agent_runtime_budget_policies",
      "agent_id",
      namespace,
      agentId,
      filters
    );
  }

  async listAgentProviderUsageAlerts(
    namespace: string,
    agentId: string,
    limit = 100,
    filters: PlatformAgentPersistenceFilters = {}
  ): Promise<PlatformAgentProviderUsageAlertRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(filters);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace, agentId];
    const where = [
      "organization_id = $1",
      "space_id = $2",
      "namespace = $3",
      "agent_id = $4"
    ];
    this.addProjectFilters(where, params, filters);
    params.push(boundedLimit(limit, 100, 500));
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload
       from platform_agent_provider_usage_alerts
       where ${where.join(" and ")}
       order by generated_at desc, alert_id desc
       limit $${params.length}`,
      params
    );
    return result.rows.map((row) => row.payload as PlatformAgentProviderUsageAlertRecord);
  }

  async saveAgentContextCompaction(
    record: PlatformAgentContextCompactionSaveRecord
  ): Promise<PlatformAgentContextCompactionStorePointer> {
    await this.ready();
    const tenant = platformTenantScope(record);
    const key = `context-compaction:${record.jobId}`;
    await withPostgresTenantClient(this.pool, record, async (client) => {
      await client.query(
        `insert into platform_agent_context_compactions
          (organization_id, space_id, namespace, job_id, compaction_key, updated_at, payload)
         values ($1, $2, $3, $4, $5, $6::timestamptz, $7::jsonb)
         on conflict (organization_id, space_id, namespace, job_id)
         do update set compaction_key = excluded.compaction_key,
                       updated_at = excluded.updated_at,
                       payload = excluded.payload`,
        [
          tenant.organizationId,
          tenant.spaceId,
          record.namespace,
          record.jobId,
          key,
          record.updatedAt,
          serializedPostgresJsonbValue(record.compaction, { valueLabel: "Agent context compaction" }).json
        ]
      );
    });
    return {
      kind: "persistence_value",
      key,
      updatedAt: record.updatedAt
    };
  }

  async loadAgentContextCompaction(
    namespace: string,
    jobId: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<PlatformAgentJobContextCompaction | null> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload
       from platform_agent_context_compactions
       where organization_id = $1 and space_id = $2 and namespace = $3 and job_id = $4`,
      [
        tenant.organizationId,
        tenant.spaceId,
        namespace,
        jobId
      ]
    );
    return (result.rows[0]?.payload as PlatformAgentJobContextCompaction | undefined) ?? null;
  }

  async loadAgentJobSchedulerFairnessState(
    namespace: string,
    key: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<PlatformAgentJobSchedulerFairnessState | null> {
    await this.ready();
    return this.withAgentJobSchedulerFairnessLock(
      namespace,
      key,
      tenantScope,
      (client, tenant) => this.readAgentJobSchedulerFairnessState(client, tenant, namespace, key)
    );
  }

  private async readAgentJobSchedulerFairnessState(
    client: pg.PoolClient,
    tenant: ReturnType<typeof platformTenantScope>,
    namespace: string,
    key: string
  ): Promise<PlatformAgentJobSchedulerFairnessState | null> {
    const result = await client.query(
      `select payload, updated_at
       from platform_agent_scheduler_fairness
       where organization_id = $1 and space_id = $2 and namespace = $3 and fairness_key = $4`,
      [tenant.organizationId, tenant.spaceId, namespace, key]
    );
    const row = result.rows[0];
    if (!row) return null;
    const payload = row.payload as { recentProjectIds?: unknown } | undefined;
    return {
      recentProjectIds: Array.isArray(payload?.recentProjectIds)
        ? payload.recentProjectIds.filter((value): value is string => typeof value === "string")
        : [],
      updatedAt: row.updated_at instanceof Date
        ? row.updated_at.toISOString()
        : typeof row.updated_at === "string"
          ? row.updated_at
          : undefined
    };
  }

  async saveAgentJobSchedulerFairnessState(
    record: PlatformAgentJobSchedulerFairnessStateRecord,
    mergeRecentProjectIds?: (current: readonly string[]) => string[]
  ): Promise<void> {
    await this.ready();
    await this.withAgentJobSchedulerFairnessLock(
      record.namespace,
      record.key,
      record,
      async (client, tenant) => {
        const recentProjectIds = mergeRecentProjectIds
          ? mergeRecentProjectIds((await this.readAgentJobSchedulerFairnessState(client, tenant, record.namespace, record.key))?.recentProjectIds ?? [])
          : record.recentProjectIds;
        const payload = { recentProjectIds, updatedAt: record.updatedAt };
        await client.query(
          `insert into platform_agent_scheduler_fairness
            (organization_id, space_id, namespace, fairness_key, recent_project_ids, updated_at, payload)
           values ($1, $2, $3, $4, $5::jsonb, $6::timestamptz, $7::jsonb)
           on conflict (organization_id, space_id, namespace, fairness_key)
           do update set recent_project_ids = excluded.recent_project_ids,
                         payload = excluded.payload,
                         updated_at = excluded.updated_at`,
          [
            tenant.organizationId,
            tenant.spaceId,
            record.namespace,
            record.key,
            serializedPostgresJsonbValue(recentProjectIds, { valueLabel: "Agent scheduler recent projects" }).json,
            record.updatedAt,
            serializedPostgresJsonbValue(payload, { valueLabel: "Agent scheduler fairness state" }).json
          ]
        );
      }
    );
  }

  private async withAgentJobSchedulerFairnessLock<T>(
    namespace: string,
    key: string,
    tenantScope: PlatformTenantScope,
    task: (client: pg.PoolClient, tenant: ReturnType<typeof platformTenantScope>) => Promise<T>
  ): Promise<T> {
    return withPostgresTenantClient(this.pool, tenantScope, async (client, tenant) => {
      const lockKey = advisoryLockKey(
        `${tenant.organizationId}:${tenant.spaceId}:${namespace}:agents:job-scheduler-fairness:${key}`
      );
      await client.query("select pg_advisory_lock($1, $2)", lockKey);
      try {
        return await task(client, tenant);
      } finally {
        await client.query("select pg_advisory_unlock($1, $2)", lockKey);
      }
    });
  }

  async loadAgentProviderUsageState(
    namespace: string,
    key: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<PlatformAgentProviderUsageState | null> {
    await this.ready();
    return await this.withAgentProviderUsageLock(namespace, key, tenantScope, async (client, tenant) => {
      const result = await client.query(
        `select payload
         from platform_agent_provider_usage_state
         where organization_id = $1 and space_id = $2 and namespace = $3 and usage_key = $4`,
        [
          tenant.organizationId,
          tenant.spaceId,
          namespace,
          key
        ]
      );
      return (result.rows[0]?.payload as PlatformAgentProviderUsageState | undefined) ?? null;
    });
  }

  async withAgentProviderUsageState<T>(
    namespace: string,
    key: string,
    task: (state: PlatformAgentProviderUsageState | null) => Promise<PlatformAgentProviderUsageStateMutation<T>>,
    tenantScope: PlatformTenantScope = {}
  ): Promise<T> {
    await this.ready();
    return await this.withAgentProviderUsageLock(namespace, key, tenantScope, async (client, tenant) => {
      const current = await client.query(
        `select payload
         from platform_agent_provider_usage_state
         where organization_id = $1 and space_id = $2 and namespace = $3 and usage_key = $4`,
        [
          tenant.organizationId,
          tenant.spaceId,
          namespace,
          key
        ]
      );
      const mutation = await task((current.rows[0]?.payload as PlatformAgentProviderUsageState | undefined) ?? null);
      const updatedAt = new Date().toISOString();
      await client.query(
        `insert into platform_agent_provider_usage_state
          (organization_id, space_id, namespace, usage_key, updated_at, payload)
         values ($1, $2, $3, $4, $5::timestamptz, $6::jsonb)
         on conflict (organization_id, space_id, namespace, usage_key)
         do update set payload = excluded.payload,
                       updated_at = excluded.updated_at`,
        [
          tenant.organizationId,
          tenant.spaceId,
          namespace,
          key,
          updatedAt,
          serializedPostgresJsonbValue(mutation.state, { valueLabel: "Agent provider usage state" }).json
        ]
      );
      return mutation.result;
    });
  }

  private async withAgentProviderUsageLock<T>(
    namespace: string,
    key: string,
    tenantScope: PlatformTenantScope,
    task: (client: pg.PoolClient, tenant: ReturnType<typeof platformTenantScope>) => Promise<T>
  ): Promise<T> {
    return withPostgresTenantClient(this.pool, tenantScope, async (client, tenant) => {
      const lockKey = advisoryLockKey(`${tenant.organizationId}:${tenant.spaceId}:${namespace}:agents:${key}`);
      await client.query("select pg_advisory_lock($1, $2)", lockKey);
      try {
        return await task(client, tenant);
      } finally {
        await client.query("select pg_advisory_unlock($1, $2)", lockKey);
      }
    });
  }

  private async getProjectPayload<T>(
    table: string,
    idColumn: string,
    namespace: string,
    id: string,
    filters: PlatformAgentPersistenceFilters
  ): Promise<T | null> {
    const tenant = platformTenantScope(filters);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace, id];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3", `${idColumn} = $4`];
    this.addProjectFilters(where, params, filters);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload from ${table} where ${where.join(" and ")} limit 1`,
      params
    );
    return (result.rows[0]?.payload as T | undefined) ?? null;
  }

  private async listProjectPayloads<T>(
    table: string,
    namespace: string,
    orderBy: string,
    limit: number,
    filters: PlatformAgentPersistenceFilters
  ): Promise<T[]> {
    const tenant = platformTenantScope(filters);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    this.addProjectFilters(where, params, filters);
    params.push(limit);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload
       from ${table}
       where ${where.join(" and ")}
       order by ${orderBy}
       limit $${params.length}`,
      params
    );
    return result.rows.map((row) => row.payload as T);
  }

  private addProjectFilters(where: string[], params: unknown[], filters: PlatformAgentPersistenceFilters): void {
    if (filters.projectId) {
      params.push(filters.projectId);
      where.push(`project_id = $${params.length}`);
    }
    if (filters.resourceId) {
      params.push(filters.resourceId);
      where.push(`resource_id = $${params.length}`);
    }
    if (filters.resourceType) {
      params.push(filters.resourceType);
      where.push(`resource_type = $${params.length}`);
    }
  }
}
