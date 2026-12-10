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
  PlatformAgentDraftDeleteOperation,
  PlatformAgentDraftUpsertOperation,
  PlatformAgentHarnessRunUpsertOperation,
  PlatformAgentHarnessSuiteUpsertOperation,
  PlatformAgentHarnessSuiteScheduleClaimOptions,
  PlatformAgentJobUpsertOperation,
  PlatformAgentJobClaimOptions,
  PlatformAgentPersistence,
  PlatformAgentPersistenceFilters,
  PlatformAgentNextRuntimeDynamicNodeClaimOptions,
  PlatformAgentContextCompactionSaveRecord,
  PlatformAgentContextCompactionStorePointer,
  PlatformAgentJobSchedulerFairnessState,
  PlatformAgentJobSchedulerFairnessStateRecord,
  PlatformAgentProviderUsageState,
  PlatformAgentProviderUsageStateMutation,
  PlatformAgentRuntimeDynamicNodeClaimOptions,
  PlatformAgentRuntimeDynamicNodeClaimResult,
  PlatformAgentProviderUsageAlertUpsertOperation,
  PlatformAgentRuntimeBudgetPolicyUpsertOperation,
  PlatformAgentRuntimeSessionUpsertOperation,
  PlatformAgentRuntimeSessionFilesUpsertOperation,
  PlatformAgentRuntimeSessionFileRecord,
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
import { boundedLimit } from "../platform_persistence_postgres_model.js";
import {
  mappedPostgresValues,
  serializedPostgresJsonbBatches,
  serializedPostgresJsonbValue
} from "../platform_persistence_postgres_jsonb_batches.js";
import { advisoryLockKey } from "../platform_persistence_postgres_schema_model.js";
import {
  queryPostgresTenant,
  setPostgresTenantContext,
  withPostgresTenantClient
} from "../platform_persistence_postgres_tenant.js";
import {
  upsertPostgresPlatformExecution,
  upsertPostgresPlatformExecutions
} from "./platform_persistence_postgres_execution_kernel.js";
import {
  AGENT_HARNESS_RUN_EXECUTION_KIND,
  AGENT_RUN_EXECUTION_KIND,
  agentHarnessRunExecutionInput,
  agentRunExecutionInput,
  registerAgentExecutionKind,
  registerAgentExecutionKindsForOperations
} from "./platform_persistence_postgres_agents_executions.js";

export async function upsertPostgresAgentRuntimeSession(
  client: pg.PoolClient,
  operation: PlatformAgentRuntimeSessionUpsertOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const session: PlatformAgentSessionRecord = operation.session;
  await client.query(
    `insert into platform_agent_runtime_sessions
      (organization_id, space_id, namespace, session_id, agent_id, project_id, resource_id,
       resource_type, status, expires_at, updated_at, payload)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::timestamptz, $11::timestamptz, $12::jsonb)
     on conflict (organization_id, space_id, namespace, session_id)
     do update set agent_id = excluded.agent_id, project_id = excluded.project_id,
                   resource_id = excluded.resource_id, resource_type = excluded.resource_type,
                   status = excluded.status, expires_at = excluded.expires_at,
                   updated_at = excluded.updated_at, payload = excluded.payload`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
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
}

export async function upsertPostgresAgentRuntimeSessionFiles(
  client: pg.PoolClient,
  operation: PlatformAgentRuntimeSessionFilesUpsertOperation
): Promise<void> {
  if (!operation.files.length) return;
  const tenant = await setPostgresTenantContext(client, operation);
  const sessionId = operation.files[0]!.sessionId;
  const agentId = operation.files[0]!.agentId;
  await client.query(
    "select pg_advisory_xact_lock(hashtextextended($1, 0))",
    [[tenant.organizationId, tenant.spaceId, operation.namespace, sessionId].join("\u001f")]
  );
  for (const file of operation.files) {
    const fileTenant = platformTenantScope(file);
    if (fileTenant.organizationId !== tenant.organizationId || fileTenant.spaceId !== tenant.spaceId) {
      throw new Error("Agent runtime session file batch escaped its tenant scope");
    }
    if (file.sessionId !== sessionId || file.agentId !== agentId) {
      throw new Error("Agent runtime session file batch mixed sessions or agents");
    }
    await upsertPostgresAgentRuntimeSessionFile(client, operation.namespace, tenant, file);
  }
  const capacity = await client.query<{ total: string }>(
    `select count(*)::text as total
     from platform_agent_runtime_session_files
     where organization_id = $1 and space_id = $2 and namespace = $3
       and agent_id = $4 and session_id = $5 and status <> 'deleted'`,
    [tenant.organizationId, tenant.spaceId, operation.namespace, agentId, sessionId]
  );
  if (Number(capacity.rows[0]?.total ?? 0) > 100) {
    const error = new Error("agent session accepts at most 100 files") as Error & { status: number };
    error.status = 413;
    throw error;
  }
}

async function upsertPostgresAgentRuntimeSessionFile(
  client: pg.PoolClient,
  namespace: string,
  tenant: ReturnType<typeof platformTenantScope>,
  file: PlatformAgentRuntimeSessionFileRecord
): Promise<void> {
  await client.query(
    `insert into platform_agent_runtime_session_files
      (organization_id, space_id, namespace, session_id, file_id, agent_id, project_id,
       resource_id, resource_type, status, content_blob_ref, updated_at, payload)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::timestamptz, $13::jsonb)
     on conflict (organization_id, space_id, namespace, session_id, file_id)
     do update set status = excluded.status, content_blob_ref = excluded.content_blob_ref,
                   updated_at = excluded.updated_at, payload = excluded.payload`,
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

export async function upsertPostgresAgentDraft(
  client: pg.PoolClient,
  operation: PlatformAgentDraftUpsertOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const draft = operation.draft;
  await client.query(
    `insert into platform_agent_drafts
      (organization_id, space_id, namespace, agent_id, project_id, resource_id, resource_type, status,
       agent_type, name, version, updated_at, published_at, payload)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::timestamptz, $13::timestamptz, $14::jsonb)
     on conflict (organization_id, space_id, namespace, agent_id)
     do update set project_id = excluded.project_id,
                   resource_id = excluded.resource_id,
                   resource_type = excluded.resource_type,
                   status = excluded.status,
                   agent_type = excluded.agent_type,
                   name = excluded.name,
                   version = excluded.version,
                   updated_at = excluded.updated_at,
                   published_at = excluded.published_at,
                   payload = excluded.payload`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      draft.agentId,
      draft.projectId,
      draft.resourceId,
      draft.resourceType,
      draft.status,
      draft.agentType,
      draft.name,
      draft.version,
      draft.updatedAt,
      draft.publishedAt ?? null,
      serializedPostgresJsonbValue(draft, { valueLabel: "Agent draft" }).json
    ]
  );
}

export async function deletePostgresAgentDraft(
  client: pg.PoolClient,
  operation: PlatformAgentDraftDeleteOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  if (operation.cascadeLifecycle) {
    const scope = [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      operation.agentId,
      operation.projectId,
      operation.resourceId,
      operation.resourceType
    ];
    const agentScope = `organization_id = $1 and space_id = $2 and namespace = $3 and agent_id = $4
      and project_id = $5 and resource_id = $6 and resource_type = $7`;
    await client.query(`delete from platform_agent_context_compactions where organization_id = $1 and space_id = $2 and namespace = $3
      and job_id in (select job_id from platform_agent_jobs where ${agentScope})`, scope);
    for (const table of [
      "platform_agent_runtime_dynamic_nodes",
      "platform_agent_runtime_dynamic_node_terminal_history",
      "platform_agent_job_terminal_history",
      "platform_agent_jobs",
      "platform_agent_provider_usage_alerts",
      "platform_agent_runtime_budget_policies",
      "platform_agent_harness_suites",
      "platform_agent_runtime_session_files",
      "platform_agent_runtime_sessions"
    ]) {
      await client.query(`delete from ${table} where ${agentScope}`, scope);
    }
    const resourceScopeValues = [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      operation.projectId,
      operation.resourceId,
      operation.resourceType
    ];
    const resourceScope = `organization_id = $1 and space_id = $2 and namespace = $3
      and project_id = $4 and resource_id = $5 and resource_type = $6`;
    // Release this resource's run references before removing its unreferenced results.
    await client.query(`delete from platform_executions where organization_id = $1 and space_id = $2 and namespace = $3
      and project_id = $4 and resource_id = $5 and kind_id in ('platform.agent.run', 'platform.agent.harness-run')`,
      resourceScopeValues.slice(0, 5));
    // Saved reviews and queued jobs can outlive the Agent that produced their sealed results.
    await client.query(`delete from platform_tool_results result where ${resourceScope}
      and not exists (select 1 from platform_tool_result_references ref
        where (ref.organization_id, ref.space_id, ref.namespace, ref.result_id) =
              (result.organization_id, result.space_id, result.namespace, result.result_id))`, resourceScopeValues);
    await client.query(`delete from platform_global_search_documents where organization_id = $1 and space_id = $2 and namespace = $3
      and project_id = $4 and resource_id = $5`, resourceScopeValues.slice(0, 5));
    // Payload blobs are content-addressed and may be shared by unrelated execution domains.
    // Their normal garbage collector removes unreferenced digests; Agent deletion must not
    // turn into tenant-wide blob collection inside this resource-scoped transaction.
  }
  const params: unknown[] = [
    tenant.organizationId,
    tenant.spaceId,
    operation.namespace,
    operation.agentId,
    operation.projectId,
    operation.resourceId,
    operation.resourceType
  ];
  const versionClause = operation.expectedVersion === undefined
    ? ""
    : " and version = $8";
  if (operation.expectedVersion !== undefined) params.push(operation.expectedVersion);
  const result = await client.query(
    `delete from platform_agent_drafts
      where organization_id = $1 and space_id = $2 and namespace = $3
        and agent_id = $4 and project_id = $5 and resource_id = $6
        and resource_type = $7${versionClause}`,
    params
  );
  if (operation.expectedVersion !== undefined && result.rowCount !== 1) {
    throw new Error(`agent draft '${operation.agentId}' changed before deletion`);
  }
}

export async function upsertPostgresAgentDrafts(
  client: pg.PoolClient,
  operations: PlatformAgentDraftUpsertOperation[]
): Promise<void> {
  await setPostgresTenantContext(client, operations[0]);
  for (const batch of serializedPostgresJsonbBatches(operations, (operation) => {
    const tenant = platformTenantScope(operation);
    const draft = operation.draft;
    return {
      organization_id: tenant.organizationId,
      space_id: tenant.spaceId,
      namespace: operation.namespace,
      agent_id: draft.agentId,
      project_id: draft.projectId,
      resource_id: draft.resourceId,
      resource_type: draft.resourceType,
      status: draft.status,
      agent_type: draft.agentType,
      name: draft.name,
      version: draft.version,
      updated_at: draft.updatedAt,
      published_at: draft.publishedAt ?? null,
      payload: draft
    };
  }, { rowLabel: (row) => row.agent_id })) {
    await client.query(
      `insert into platform_agent_drafts
        (organization_id, space_id, namespace, agent_id, project_id, resource_id, resource_type, status,
         agent_type, name, version, updated_at, published_at, payload)
       select rows.organization_id, rows.space_id, rows.namespace, rows.agent_id, rows.project_id,
              rows.resource_id, rows.resource_type, rows.status, rows.agent_type, rows.name, rows.version,
              rows.updated_at::timestamptz, rows.published_at::timestamptz, rows.payload
       from jsonb_to_recordset($1::jsonb) as rows(
         organization_id text,
         space_id text,
         namespace text,
         agent_id text,
         project_id text,
         resource_id text,
         resource_type text,
         status text,
         agent_type text,
         name text,
         version integer,
         updated_at text,
         published_at text,
         payload jsonb
       )
       on conflict (organization_id, space_id, namespace, agent_id)
       do update set project_id = excluded.project_id,
                     resource_id = excluded.resource_id,
                     resource_type = excluded.resource_type,
                     status = excluded.status,
                     agent_type = excluded.agent_type,
                     name = excluded.name,
                     version = excluded.version,
                     updated_at = excluded.updated_at,
                     published_at = excluded.published_at,
                     payload = excluded.payload`,
      [batch.json]
    );
  }
}

export async function upsertPostgresAgentRun(
  client: pg.PoolClient,
  operation: PlatformAgentRunUpsertOperation
): Promise<void> {
  await registerAgentExecutionKind(
    client,
    operation,
    AGENT_RUN_EXECUTION_KIND,
    operation.run.feedback?.createdAt ?? operation.run.generatedAt
  );
  await upsertPostgresPlatformExecution(client, agentRunExecutionInput(operation));
}

export async function upsertPostgresAgentRuns(
  client: pg.PoolClient,
  operations: PlatformAgentRunUpsertOperation[]
): Promise<void> {
  if (!operations.length) return;
  await registerAgentExecutionKindsForOperations(client, operations, AGENT_RUN_EXECUTION_KIND);
  await upsertPostgresPlatformExecutions(client, mappedPostgresValues(operations, agentRunExecutionInput));
}

export async function upsertPostgresAgentHarnessRun(
  client: pg.PoolClient,
  operation: PlatformAgentHarnessRunUpsertOperation
): Promise<void> {
  await registerAgentExecutionKind(
    client,
    operation,
    AGENT_HARNESS_RUN_EXECUTION_KIND,
    operation.run.generatedAt
  );
  await upsertPostgresPlatformExecution(client, agentHarnessRunExecutionInput(operation));
}

export async function upsertPostgresAgentHarnessRuns(
  client: pg.PoolClient,
  operations: PlatformAgentHarnessRunUpsertOperation[]
): Promise<void> {
  if (!operations.length) return;
  await registerAgentExecutionKindsForOperations(client, operations, AGENT_HARNESS_RUN_EXECUTION_KIND);
  await upsertPostgresPlatformExecutions(client, mappedPostgresValues(operations, agentHarnessRunExecutionInput));
}

export async function upsertPostgresAgentHarnessSuite(
  client: pg.PoolClient,
  operation: PlatformAgentHarnessSuiteUpsertOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const suite = operation.suite;
  await client.query(
    `insert into platform_agent_harness_suites
      (organization_id, space_id, namespace, suite_id, agent_id, project_id, resource_id, resource_type,
       status, name, version, schedule_next_run_at, schedule_lease_until, schedule_lease_token, schedule_worker_id,
       created_at, updated_at, updated_by, payload)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::timestamptz, $13::timestamptz, $14, $15,
             $16::timestamptz, $17::timestamptz, $18, $19::jsonb)
     on conflict (organization_id, space_id, namespace, suite_id)
     do update set agent_id = excluded.agent_id,
                   project_id = excluded.project_id,
                   resource_id = excluded.resource_id,
                   resource_type = excluded.resource_type,
                   status = excluded.status,
                   name = excluded.name,
                   version = excluded.version,
                   schedule_next_run_at = excluded.schedule_next_run_at,
                   schedule_lease_until = excluded.schedule_lease_until,
                   schedule_lease_token = excluded.schedule_lease_token,
                   schedule_worker_id = excluded.schedule_worker_id,
                   updated_at = excluded.updated_at,
                   updated_by = excluded.updated_by,
                   payload = excluded.payload`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      suite.suiteId,
      suite.agentId,
      suite.projectId,
      suite.resourceId,
      suite.resourceType,
      suite.status,
      suite.name,
      suite.version,
      suite.schedule?.enabled ? suite.schedule.nextRunAt : null,
      suite.schedule?.leaseUntil ?? null,
      suite.schedule?.leaseToken ?? null,
      suite.schedule?.leaseWorkerId ?? null,
      suite.createdAt,
      suite.updatedAt,
      suite.updatedBy,
      serializedPostgresJsonbValue(suite, { valueLabel: "Agent evaluation suite" }).json
    ]
  );
}

export async function upsertPostgresAgentHarnessSuites(
  client: pg.PoolClient,
  operations: PlatformAgentHarnessSuiteUpsertOperation[]
): Promise<void> {
  await setPostgresTenantContext(client, operations[0]);
  for (const batch of serializedPostgresJsonbBatches(operations, (operation) => {
    const tenant = platformTenantScope(operation);
    const suite = operation.suite;
    return {
      organization_id: tenant.organizationId,
      space_id: tenant.spaceId,
      namespace: operation.namespace,
      suite_id: suite.suiteId,
      agent_id: suite.agentId,
      project_id: suite.projectId,
      resource_id: suite.resourceId,
      resource_type: suite.resourceType,
      status: suite.status,
      name: suite.name,
      version: suite.version,
      schedule_next_run_at: suite.schedule?.enabled ? suite.schedule.nextRunAt : null,
      schedule_lease_until: suite.schedule?.leaseUntil ?? null,
      schedule_lease_token: suite.schedule?.leaseToken ?? null,
      schedule_worker_id: suite.schedule?.leaseWorkerId ?? null,
      created_at: suite.createdAt,
      updated_at: suite.updatedAt,
      updated_by: suite.updatedBy,
      payload: suite
    };
  }, { rowLabel: (row) => row.suite_id })) {
    await client.query(
      `insert into platform_agent_harness_suites
        (organization_id, space_id, namespace, suite_id, agent_id, project_id, resource_id, resource_type,
         status, name, version, schedule_next_run_at, schedule_lease_until, schedule_lease_token, schedule_worker_id,
         created_at, updated_at, updated_by, payload)
       select rows.organization_id, rows.space_id, rows.namespace, rows.suite_id, rows.agent_id,
              rows.project_id, rows.resource_id, rows.resource_type, rows.status, rows.name, rows.version,
              rows.schedule_next_run_at::timestamptz, rows.schedule_lease_until::timestamptz,
              rows.schedule_lease_token, rows.schedule_worker_id, rows.created_at::timestamptz,
              rows.updated_at::timestamptz, rows.updated_by, rows.payload
       from jsonb_to_recordset($1::jsonb) as rows(
         organization_id text,
         space_id text,
         namespace text,
         suite_id text,
         agent_id text,
         project_id text,
         resource_id text,
         resource_type text,
         status text,
         name text,
         version integer,
         schedule_next_run_at text,
         schedule_lease_until text,
         schedule_lease_token text,
         schedule_worker_id text,
         created_at text,
         updated_at text,
         updated_by text,
         payload jsonb
       )
       on conflict (organization_id, space_id, namespace, suite_id)
       do update set agent_id = excluded.agent_id,
                     project_id = excluded.project_id,
                     resource_id = excluded.resource_id,
                     resource_type = excluded.resource_type,
                     status = excluded.status,
                     name = excluded.name,
                     version = excluded.version,
                     schedule_next_run_at = excluded.schedule_next_run_at,
                     schedule_lease_until = excluded.schedule_lease_until,
                     schedule_lease_token = excluded.schedule_lease_token,
                     schedule_worker_id = excluded.schedule_worker_id,
                     updated_at = excluded.updated_at,
                     updated_by = excluded.updated_by,
                     payload = excluded.payload`,
      [batch.json]
    );
  }
}

export async function upsertPostgresAgentJob(
  client: pg.PoolClient,
  operation: PlatformAgentJobUpsertOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const job = operation.job;
  await client.query(
    `insert into platform_agent_jobs
      (organization_id, space_id, namespace, job_id, agent_id, job_type, status,
       project_id, resource_id, resource_type, suite_id, priority, attempts, max_attempts,
       queued_at, started_at, completed_at, canceled_at, lease_until, worker_id, updated_at, updated_by, payload)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14,
             $15::timestamptz, $16::timestamptz, $17::timestamptz, $18::timestamptz, $19::timestamptz, $20, $21::timestamptz, $22, $23::jsonb)
     on conflict (organization_id, space_id, namespace, job_id)
     do update set agent_id = excluded.agent_id,
                   job_type = excluded.job_type,
                   status = excluded.status,
                   project_id = excluded.project_id,
                   resource_id = excluded.resource_id,
                   resource_type = excluded.resource_type,
                   suite_id = excluded.suite_id,
                   priority = excluded.priority,
                   attempts = excluded.attempts,
                   max_attempts = excluded.max_attempts,
                   started_at = excluded.started_at,
                   completed_at = excluded.completed_at,
                   canceled_at = excluded.canceled_at,
                   lease_until = excluded.lease_until,
                   worker_id = excluded.worker_id,
                   updated_at = excluded.updated_at,
                   updated_by = excluded.updated_by,
                   payload = excluded.payload`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      job.jobId,
      job.agentId,
      job.jobType,
      job.status,
      job.projectId,
      job.resourceId,
      job.resourceType,
      job.suiteId ?? null,
      job.priority,
      job.attempts,
      job.maxAttempts,
      job.queuedAt,
      job.startedAt ?? null,
      job.completedAt ?? null,
      job.canceledAt ?? null,
      job.leaseUntil ?? null,
      job.workerId ?? null,
      job.updatedAt,
      job.updatedBy,
      serializedPostgresJsonbValue(job, { valueLabel: "Agent job" }).json
    ]
  );
  await upsertPostgresAgentJobTerminalHistory(client, [
    { namespace: operation.namespace, tenant, job }
  ]);
  await replacePostgresAgentRuntimeDynamicNodeRows(client, [
    { namespace: operation.namespace, tenant, job }
  ]);
}

export async function upsertPostgresAgentJobs(
  client: pg.PoolClient,
  operations: PlatformAgentJobUpsertOperation[]
): Promise<void> {
  await setPostgresTenantContext(client, operations[0]);
  for (const batch of serializedPostgresJsonbBatches(operations, (operation) => {
    const tenant = platformTenantScope(operation);
    const job = operation.job;
    return {
      organization_id: tenant.organizationId,
      space_id: tenant.spaceId,
      namespace: operation.namespace,
      job_id: job.jobId,
      agent_id: job.agentId,
      job_type: job.jobType,
      status: job.status,
      project_id: job.projectId,
      resource_id: job.resourceId,
      resource_type: job.resourceType,
      suite_id: job.suiteId ?? null,
      priority: job.priority,
      attempts: job.attempts,
      max_attempts: job.maxAttempts,
      queued_at: job.queuedAt,
      started_at: job.startedAt ?? null,
      completed_at: job.completedAt ?? null,
      canceled_at: job.canceledAt ?? null,
      lease_until: job.leaseUntil ?? null,
      worker_id: job.workerId ?? null,
      updated_at: job.updatedAt,
      updated_by: job.updatedBy,
      payload: job
    };
  }, { rowLabel: (row) => row.job_id })) {
    await client.query(
      `insert into platform_agent_jobs
        (organization_id, space_id, namespace, job_id, agent_id, job_type, status,
         project_id, resource_id, resource_type, suite_id, priority, attempts, max_attempts,
         queued_at, started_at, completed_at, canceled_at, lease_until, worker_id, updated_at, updated_by, payload)
       select rows.organization_id, rows.space_id, rows.namespace, rows.job_id, rows.agent_id, rows.job_type, rows.status,
              rows.project_id, rows.resource_id, rows.resource_type, rows.suite_id, rows.priority, rows.attempts, rows.max_attempts,
              rows.queued_at::timestamptz, rows.started_at::timestamptz, rows.completed_at::timestamptz, rows.canceled_at::timestamptz,
              rows.lease_until::timestamptz, rows.worker_id, rows.updated_at::timestamptz, rows.updated_by, rows.payload
       from jsonb_to_recordset($1::jsonb) as rows(
         organization_id text,
         space_id text,
         namespace text,
         job_id text,
         agent_id text,
         job_type text,
         status text,
         project_id text,
         resource_id text,
         resource_type text,
         suite_id text,
         priority integer,
         attempts integer,
         max_attempts integer,
         queued_at text,
         started_at text,
         completed_at text,
         canceled_at text,
         lease_until text,
         worker_id text,
         updated_at text,
         updated_by text,
         payload jsonb
       )
       on conflict (organization_id, space_id, namespace, job_id)
       do update set agent_id = excluded.agent_id,
                     job_type = excluded.job_type,
                     status = excluded.status,
                     project_id = excluded.project_id,
                     resource_id = excluded.resource_id,
                     resource_type = excluded.resource_type,
                     suite_id = excluded.suite_id,
                     priority = excluded.priority,
                     attempts = excluded.attempts,
                     max_attempts = excluded.max_attempts,
                     started_at = excluded.started_at,
                     completed_at = excluded.completed_at,
                     canceled_at = excluded.canceled_at,
                     lease_until = excluded.lease_until,
                     worker_id = excluded.worker_id,
                     updated_at = excluded.updated_at,
                     updated_by = excluded.updated_by,
                     payload = excluded.payload`,
      [batch.json]
    );
    await upsertPostgresAgentJobTerminalHistory(
      client,
      batch.rows.map((row) => ({
        namespace: row.namespace,
        tenant: {
          organizationId: row.organization_id,
          spaceId: row.space_id
        },
        job: row.payload as PlatformAgentJobRecord
      }))
    );
    await replacePostgresAgentRuntimeDynamicNodeRows(
      client,
      batch.rows.map((row) => ({
        namespace: row.namespace,
        tenant: {
          organizationId: row.organization_id,
          spaceId: row.space_id
        },
        job: row.payload as PlatformAgentJobRecord
      }))
    );
  }
}

async function upsertPostgresAgentJobTerminalHistory(
  client: pg.PoolClient,
  entries: Array<{
    namespace: string;
    tenant: { organizationId: string; spaceId: string };
    job: PlatformAgentJobRecord;
  }>
): Promise<void> {
  const terminalEntries = entries.filter((entry) => postgresAgentJobIsTerminal(entry.job));
  for (const batch of serializedPostgresJsonbBatches(terminalEntries, (entry) => ({
      organization_id: entry.tenant.organizationId,
      space_id: entry.tenant.spaceId,
      namespace: entry.namespace,
      job_id: entry.job.jobId,
      agent_id: entry.job.agentId,
      job_type: entry.job.jobType,
      status: entry.job.status,
      project_id: entry.job.projectId,
      resource_id: entry.job.resourceId,
      resource_type: entry.job.resourceType,
      suite_id: entry.job.suiteId ?? null,
      priority: entry.job.priority,
      attempts: entry.job.attempts,
      max_attempts: entry.job.maxAttempts,
      queued_at: entry.job.queuedAt,
      started_at: entry.job.startedAt ?? null,
      completed_at: entry.job.completedAt ?? null,
      canceled_at: entry.job.canceledAt ?? null,
      terminal_at: postgresAgentJobTerminalAt(entry.job),
      updated_at: entry.job.updatedAt,
      updated_by: entry.job.updatedBy,
      payload: entry.job
    }), { rowLabel: (row) => row.job_id })) {
    await client.query(
      `insert into platform_agent_job_terminal_history
        (organization_id, space_id, namespace, job_id, agent_id, job_type, status,
         project_id, resource_id, resource_type, suite_id, priority, attempts, max_attempts,
         queued_at, started_at, completed_at, canceled_at, terminal_at, updated_at, updated_by, payload)
       select rows.organization_id, rows.space_id, rows.namespace, rows.job_id, rows.agent_id, rows.job_type, rows.status,
              rows.project_id, rows.resource_id, rows.resource_type, rows.suite_id, rows.priority, rows.attempts, rows.max_attempts,
              rows.queued_at::timestamptz, rows.started_at::timestamptz, rows.completed_at::timestamptz, rows.canceled_at::timestamptz,
              rows.terminal_at::timestamptz, rows.updated_at::timestamptz, rows.updated_by, rows.payload
       from jsonb_to_recordset($1::jsonb) as rows(
         organization_id text,
         space_id text,
         namespace text,
         job_id text,
         agent_id text,
         job_type text,
         status text,
         project_id text,
         resource_id text,
         resource_type text,
         suite_id text,
         priority integer,
         attempts integer,
         max_attempts integer,
         queued_at text,
         started_at text,
         completed_at text,
         canceled_at text,
         terminal_at text,
         updated_at text,
         updated_by text,
         payload jsonb
       )
       on conflict (organization_id, space_id, namespace, job_id, terminal_at)
       do update set agent_id = excluded.agent_id,
                     job_type = excluded.job_type,
                     status = excluded.status,
                     project_id = excluded.project_id,
                     resource_id = excluded.resource_id,
                     resource_type = excluded.resource_type,
                     suite_id = excluded.suite_id,
                     priority = excluded.priority,
                     attempts = excluded.attempts,
                     max_attempts = excluded.max_attempts,
                     queued_at = excluded.queued_at,
                     started_at = excluded.started_at,
                     completed_at = excluded.completed_at,
                     canceled_at = excluded.canceled_at,
                     updated_at = excluded.updated_at,
                     updated_by = excluded.updated_by,
                     payload = excluded.payload`,
      [batch.json]
    );
  }
}

export async function replacePostgresAgentRuntimeDynamicNodeRows(
  client: pg.PoolClient,
  entries: Array<{
    namespace: string;
    tenant: { organizationId: string; spaceId: string };
    job: PlatformAgentJobRecord;
  }>
): Promise<void> {
  if (!entries.length) return;
  for (const batch of serializedPostgresJsonbBatches(entries, (entry) => ({
      organization_id: entry.tenant.organizationId,
      space_id: entry.tenant.spaceId,
      namespace: entry.namespace,
      owner_job_id: entry.job.jobId
    }), { maxRows: 1000, rowLabel: (row) => row.owner_job_id })) {
    await client.query(
      `delete from platform_agent_runtime_dynamic_nodes existing
       using jsonb_to_recordset($1::jsonb) as owners(
         organization_id text,
         space_id text,
         namespace text,
         owner_job_id text
       )
       where existing.organization_id = owners.organization_id
         and existing.space_id = owners.space_id
         and existing.namespace = owners.namespace
         and existing.owner_job_id = owners.owner_job_id`,
      [batch.json]
    );
  }
  for (const batch of serializedPostgresJsonbBatches(
    postgresAgentRuntimeDynamicNodePersistenceRows(entries, "active"),
    (row) => row,
    { rowLabel: (row) => row.queue_item_id }
  )) {
      await client.query(
      `insert into platform_agent_runtime_dynamic_nodes
        (organization_id, space_id, namespace, queue_item_id, owner_job_id, agent_id,
         project_id, resource_id, resource_type, node_id, kind, reason, status, priority,
         queued_at, available_at, claimed_at, lease_until, lease_token, worker_id,
         work_item, standalone_execution, payload, created_at, updated_at)
       select rows.organization_id, rows.space_id, rows.namespace, rows.queue_item_id,
              rows.owner_job_id, rows.agent_id, rows.project_id, rows.resource_id,
              rows.resource_type, rows.node_id, rows.kind, rows.reason, rows.status,
              rows.priority, rows.queued_at::timestamptz, rows.available_at::timestamptz,
              rows.claimed_at::timestamptz, rows.lease_until::timestamptz,
              rows.lease_token, rows.worker_id, rows.work_item, rows.standalone_execution,
              rows.payload, rows.created_at::timestamptz, rows.updated_at::timestamptz
       from jsonb_to_recordset($1::jsonb) as rows(
         organization_id text,
         space_id text,
         namespace text,
         queue_item_id text,
         owner_job_id text,
         agent_id text,
         project_id text,
         resource_id text,
         resource_type text,
         node_id text,
         kind text,
         reason text,
         status text,
         priority integer,
         queued_at text,
         available_at text,
         claimed_at text,
         lease_until text,
         lease_token text,
         worker_id text,
         work_item jsonb,
         standalone_execution jsonb,
         payload jsonb,
         created_at text,
         updated_at text
       )
       on conflict (organization_id, space_id, namespace, queue_item_id)
       do update set owner_job_id = excluded.owner_job_id,
                     agent_id = excluded.agent_id,
                     project_id = excluded.project_id,
                     resource_id = excluded.resource_id,
                     resource_type = excluded.resource_type,
                     node_id = excluded.node_id,
                     kind = excluded.kind,
                     reason = excluded.reason,
                     status = excluded.status,
                     priority = excluded.priority,
                     queued_at = excluded.queued_at,
                     available_at = excluded.available_at,
                     claimed_at = excluded.claimed_at,
                     lease_until = excluded.lease_until,
                     lease_token = excluded.lease_token,
                     worker_id = excluded.worker_id,
                     work_item = excluded.work_item,
                     standalone_execution = excluded.standalone_execution,
                     payload = excluded.payload,
                     updated_at = excluded.updated_at`,
        [batch.json]
      );
  }
  for (const batch of serializedPostgresJsonbBatches(
    postgresAgentRuntimeDynamicNodePersistenceRows(entries, "terminal"),
    (row) => row,
    { rowLabel: (row) => row.queue_item_id }
  )) {
      await client.query(
        `insert into platform_agent_runtime_dynamic_node_terminal_history
          (organization_id, space_id, namespace, queue_item_id, owner_job_id, agent_id,
           project_id, resource_id, resource_type, node_id, kind, reason, status, priority,
           queued_at, terminal_at, updated_at, work_item, standalone_execution, payload)
         select rows.organization_id, rows.space_id, rows.namespace, rows.queue_item_id,
                rows.owner_job_id, rows.agent_id, rows.project_id, rows.resource_id,
                rows.resource_type, rows.node_id, rows.kind, rows.reason, rows.status,
                rows.priority, rows.queued_at::timestamptz, rows.terminal_at::timestamptz,
                rows.updated_at::timestamptz, rows.work_item, rows.standalone_execution, rows.payload
         from jsonb_to_recordset($1::jsonb) as rows(
           organization_id text,
           space_id text,
           namespace text,
           queue_item_id text,
           owner_job_id text,
           agent_id text,
           project_id text,
           resource_id text,
           resource_type text,
           node_id text,
           kind text,
           reason text,
           status text,
           priority integer,
           queued_at text,
           terminal_at text,
           updated_at text,
           work_item jsonb,
           standalone_execution jsonb,
           payload jsonb
         )
         on conflict (organization_id, space_id, namespace, queue_item_id, terminal_at)
         do update set owner_job_id = excluded.owner_job_id,
                       agent_id = excluded.agent_id,
                       project_id = excluded.project_id,
                       resource_id = excluded.resource_id,
                       resource_type = excluded.resource_type,
                       node_id = excluded.node_id,
                       kind = excluded.kind,
                       reason = excluded.reason,
                       status = excluded.status,
                       priority = excluded.priority,
                       queued_at = excluded.queued_at,
                       updated_at = excluded.updated_at,
                       work_item = excluded.work_item,
                       standalone_execution = excluded.standalone_execution,
                       payload = excluded.payload`,
        [batch.json]
      );
  }
}

function* postgresAgentRuntimeDynamicNodePersistenceRows(
  entries: Array<{
    namespace: string;
    tenant: { organizationId: string; spaceId: string };
    job: PlatformAgentJobRecord;
  }>,
  kind: "active" | "terminal"
) {
  for (const entry of entries) {
    for (const row of postgresAgentRuntimeDynamicNodeRows(entry)) {
      const active = row.status === "queued" || row.status === "running";
      if ((kind === "active") !== active) continue;
      const item = row.item;
      const rowItem = platformAgentRuntimeDynamicNodeQueueItemWithActiveRowLifecycle(item);
      const updatedAt = item.claim?.claimedAt ?? entry.job.updatedAt;
      yield {
        organization_id: entry.tenant.organizationId,
        space_id: entry.tenant.spaceId,
        namespace: entry.namespace,
        queue_item_id: item.queueItemId,
        owner_job_id: entry.job.jobId,
        agent_id: item.agentId,
        project_id: item.projectId,
        resource_id: item.resourceId,
        resource_type: item.resourceType,
        node_id: item.nodeId,
        kind: item.kind,
        reason: item.reason,
        status: row.status,
        priority: item.priority,
        queued_at: item.queuedAt,
        available_at: item.queuedAt,
        claimed_at: row.status === "running" ? item.claim?.claimedAt ?? null : null,
        lease_until: row.status === "running" ? item.claim?.leaseUntil ?? null : null,
        lease_token: row.status === "running" ? item.claim?.leaseToken ?? null : null,
        worker_id: row.status === "running" ? item.claim?.workerId ?? null : null,
        work_item: item.workItem,
        standalone_execution: rowItem.standaloneExecution,
        payload: active
          ? rowItem
          : {
              ...rowItem,
              lifecycle: {
                ...rowItem.lifecycle,
                terminalStatus: row.status
              }
          },
        created_at: item.queuedAt,
        terminal_at: active ? updatedAt : postgresAgentJobTerminalAt(entry.job),
        updated_at: updatedAt
      };
    }
  }
}

function postgresAgentJobIsTerminal(job: PlatformAgentJobRecord): boolean {
  return job.status === "completed" || job.status === "failed" || job.status === "canceled";
}

function postgresAgentJobTerminalAt(job: PlatformAgentJobRecord): string {
  return job.completedAt ?? job.canceledAt ?? job.updatedAt;
}

type PostgresAgentRuntimeDynamicNodeRowStatus = "queued" | "running" | "completed" | "failed" | "canceled";

function postgresAgentRuntimeDynamicNodeRows(entry: {
  job: PlatformAgentJobRecord;
}): Array<{
  status: PostgresAgentRuntimeDynamicNodeRowStatus;
  item: PlatformAgentRuntimeDynamicNodeQueueItem;
}> {
  if (entry.job.status === "queued" || entry.job.status === "running") {
    return platformAgentJobRuntimeDynamicNodeQueueItems(entry.job).map((item) => ({
      status: item.claimed ? "running" : "queued",
      item
    }));
  }
  return postgresAgentRuntimeDynamicNodeTerminalRows(entry.job);
}

function postgresAgentRuntimeDynamicNodeTerminalRows(
  job: PlatformAgentJobRecord
): Array<{
  status: Extract<PostgresAgentRuntimeDynamicNodeRowStatus, "completed" | "failed" | "canceled">;
  item: PlatformAgentRuntimeDynamicNodeQueueItem;
}> {
  const dynamicNodes = (job.progress?.plan?.nodes ?? []).filter((node) =>
    platformAgentRuntimeDynamicSubplanNodeIsDynamic(node.nodeId)
  );
  return dynamicNodes.flatMap((node) => {
    const workItem = platformAgentJobRuntimeDynamicSubplanWorkItem(node.nodeId);
    if (!workItem) return [];
    const status = postgresAgentRuntimeDynamicTerminalNodeStatus(job.status, node);
    const reason = postgresAgentRuntimeDynamicTerminalNodeReason(status);
    const standaloneExecution: PlatformAgentRuntimeDynamicNodeStandaloneExecutionEligibility = {
      eligible: false,
      reason: "not_executable"
    };
    return [{
      status,
      item: {
        queueItemId: platformAgentRuntimeDynamicNodeQueueItemId(job.jobId, node.nodeId),
        lifecycle: {
          kind: "owning_agent_run_job",
          ownerJobId: job.jobId,
          storage: "platform_agent_jobs_payload"
        },
        jobId: job.jobId,
        agentId: job.agentId,
        projectId: job.projectId,
        resourceId: job.resourceId,
        resourceType: job.resourceType,
        priority: job.priority,
        queuedAt: job.queuedAt,
        nodeId: node.nodeId,
        kind: workItem.kind,
        reason,
        executable: false,
        claimed: false,
        standaloneExecution,
        workItem
      }
    }];
  });
}

function postgresAgentRuntimeDynamicTerminalNodeStatus(
  jobStatus: PlatformAgentJobRecord["status"],
  node: PlatformAgentJobPlanNode
): Extract<PostgresAgentRuntimeDynamicNodeRowStatus, "completed" | "failed" | "canceled"> {
  if (node.status === "completed" || node.status === "failed" || node.status === "canceled") {
    return node.status;
  }
  return jobStatus === "canceled" ? "canceled" : jobStatus === "failed" ? "failed" : "completed";
}

function postgresAgentRuntimeDynamicTerminalNodeReason(
  status: Extract<PostgresAgentRuntimeDynamicNodeRowStatus, "completed" | "failed" | "canceled">
): PlatformAgentJobRuntimeDynamicSubplanSchedulerCandidate["reason"] {
  return status === "failed" ? "blocked_dynamic_nodes" : "no_runnable_dynamic_nodes";
}

export async function upsertPostgresAgentRuntimeBudgetPolicy(
  client: pg.PoolClient,
  operation: PlatformAgentRuntimeBudgetPolicyUpsertOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const policy = operation.policy;
  await client.query(
    `insert into platform_agent_runtime_budget_policies
      (organization_id, space_id, namespace, agent_id, project_id, resource_id, resource_type,
       updated_at, updated_by, payload)
     values ($1, $2, $3, $4, $5, $6, $7, $8::timestamptz, $9, $10::jsonb)
     on conflict (organization_id, space_id, namespace, agent_id)
     do update set project_id = excluded.project_id,
                   resource_id = excluded.resource_id,
                   resource_type = excluded.resource_type,
                   updated_at = excluded.updated_at,
                   updated_by = excluded.updated_by,
                   payload = excluded.payload`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      policy.agentId,
      policy.projectId,
      policy.resourceId,
      policy.resourceType,
      operation.updatedAt ?? policy.updatedAt,
      policy.updatedBy,
      serializedPostgresJsonbValue(policy, { valueLabel: "Agent runtime policy" }).json
    ]
  );
}

export async function upsertPostgresAgentRuntimeBudgetPolicies(
  client: pg.PoolClient,
  operations: PlatformAgentRuntimeBudgetPolicyUpsertOperation[]
): Promise<void> {
  await setPostgresTenantContext(client, operations[0]);
  for (const batch of serializedPostgresJsonbBatches(operations, (operation) => {
    const tenant = platformTenantScope(operation);
    const policy = operation.policy;
    return {
      organization_id: tenant.organizationId,
      space_id: tenant.spaceId,
      namespace: operation.namespace,
      agent_id: policy.agentId,
      project_id: policy.projectId,
      resource_id: policy.resourceId,
      resource_type: policy.resourceType,
      updated_at: operation.updatedAt ?? policy.updatedAt,
      updated_by: policy.updatedBy,
      payload: policy
    };
  }, { rowLabel: (row) => row.agent_id })) {
    await client.query(
      `insert into platform_agent_runtime_budget_policies
        (organization_id, space_id, namespace, agent_id, project_id, resource_id, resource_type,
         updated_at, updated_by, payload)
       select rows.organization_id, rows.space_id, rows.namespace, rows.agent_id, rows.project_id,
              rows.resource_id, rows.resource_type, rows.updated_at::timestamptz, rows.updated_by, rows.payload
       from jsonb_to_recordset($1::jsonb) as rows(
         organization_id text,
         space_id text,
         namespace text,
         agent_id text,
         project_id text,
         resource_id text,
         resource_type text,
         updated_at text,
         updated_by text,
         payload jsonb
       )
       on conflict (organization_id, space_id, namespace, agent_id)
       do update set project_id = excluded.project_id,
                     resource_id = excluded.resource_id,
                     resource_type = excluded.resource_type,
                     updated_at = excluded.updated_at,
                     updated_by = excluded.updated_by,
                     payload = excluded.payload`,
      [batch.json]
    );
  }
}

export async function upsertPostgresAgentProviderUsageAlert(
  client: pg.PoolClient,
  operation: PlatformAgentProviderUsageAlertUpsertOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const alert = operation.alert;
  await client.query(
    `insert into platform_agent_provider_usage_alerts
      (organization_id, space_id, namespace, alert_id, agent_id, run_id, project_id, resource_id, resource_type,
       reason, generated_at, reset_at, provider, model, usage_ratio, payload)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::timestamptz, $12::timestamptz, $13, $14, $15, $16::jsonb)
     on conflict (organization_id, space_id, namespace, alert_id)
     do update set agent_id = excluded.agent_id,
                   run_id = excluded.run_id,
                   project_id = excluded.project_id,
                   resource_id = excluded.resource_id,
                   resource_type = excluded.resource_type,
                   reason = excluded.reason,
                   generated_at = excluded.generated_at,
                   reset_at = excluded.reset_at,
                   provider = excluded.provider,
                   model = excluded.model,
                   usage_ratio = excluded.usage_ratio,
                   payload = excluded.payload`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      alert.alertId,
      alert.agentId,
      alert.runId ?? null,
      alert.projectId,
      alert.resourceId,
      alert.resourceType,
      alert.reason,
      operation.updatedAt ?? alert.generatedAt,
      alert.resetAt ?? null,
      alert.provider,
      alert.model,
      alert.usageRatio,
      serializedPostgresJsonbValue(alert, { valueLabel: "Agent usage alert" }).json
    ]
  );
}

export async function upsertPostgresAgentProviderUsageAlerts(
  client: pg.PoolClient,
  operations: PlatformAgentProviderUsageAlertUpsertOperation[]
): Promise<void> {
  await setPostgresTenantContext(client, operations[0]);
  for (const batch of serializedPostgresJsonbBatches(operations, (operation) => {
    const tenant = platformTenantScope(operation);
    const alert = operation.alert;
    return {
      organization_id: tenant.organizationId,
      space_id: tenant.spaceId,
      namespace: operation.namespace,
      alert_id: alert.alertId,
      agent_id: alert.agentId,
      run_id: alert.runId ?? null,
      project_id: alert.projectId,
      resource_id: alert.resourceId,
      resource_type: alert.resourceType,
      reason: alert.reason,
      generated_at: operation.updatedAt ?? alert.generatedAt,
      reset_at: alert.resetAt ?? null,
      provider: alert.provider,
      model: alert.model,
      usage_ratio: alert.usageRatio,
      payload: alert
    };
  }, { rowLabel: (row) => row.alert_id })) {
    await client.query(
      `insert into platform_agent_provider_usage_alerts
        (organization_id, space_id, namespace, alert_id, agent_id, run_id, project_id, resource_id, resource_type,
         reason, generated_at, reset_at, provider, model, usage_ratio, payload)
       select rows.organization_id, rows.space_id, rows.namespace, rows.alert_id, rows.agent_id, rows.run_id,
              rows.project_id, rows.resource_id, rows.resource_type, rows.reason, rows.generated_at::timestamptz,
              rows.reset_at::timestamptz, rows.provider, rows.model, rows.usage_ratio, rows.payload
       from jsonb_to_recordset($1::jsonb) as rows(
         organization_id text,
         space_id text,
         namespace text,
         alert_id text,
         agent_id text,
         run_id text,
         project_id text,
         resource_id text,
         resource_type text,
         reason text,
         generated_at text,
         reset_at text,
         provider text,
         model text,
         usage_ratio double precision,
         payload jsonb
       )
       on conflict (organization_id, space_id, namespace, alert_id)
       do update set agent_id = excluded.agent_id,
                     run_id = excluded.run_id,
                     project_id = excluded.project_id,
                     resource_id = excluded.resource_id,
                     resource_type = excluded.resource_type,
                     reason = excluded.reason,
                     generated_at = excluded.generated_at,
                     reset_at = excluded.reset_at,
                     provider = excluded.provider,
                     model = excluded.model,
                     usage_ratio = excluded.usage_ratio,
                     payload = excluded.payload`,
      [batch.json]
    );
  }
}
