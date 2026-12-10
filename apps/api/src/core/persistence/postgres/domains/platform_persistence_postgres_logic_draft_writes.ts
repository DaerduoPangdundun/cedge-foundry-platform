import {PlatformPersistenceConflictError} from "../../platform_persistence_helpers.js";
import pg from "pg";
import type {
  LogicEvalRunRecord,
  LogicFunctionRunRecord
} from "#shared/logic";
import {
  platformDatasetKernelLogicEvalRunContentDigestEntry,
  platformDatasetKernelLogicRunContentDigestEntry
} from "#shared/platform-dataset-kernel";
import type {
  PlatformLogicDraftUpsertOperation,
  PlatformLogicEvalComparisonUpsertOperation,
  PlatformLogicEvalRunUpsertOperation,
  PlatformLogicRunUpsertOperation
} from "../../../../platform/logic/drafts/platform_logic_draft_persistence.js";
import type { PlatformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { platformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import type { PlatformExecutionUpsert } from "../../../../platform/executions/platform_execution_kernel.js";
import {
  mappedPostgresValues,
  serializedPostgresJsonbBatches,
  serializedPostgresJsonbValue
} from "../platform_persistence_postgres_jsonb_batches.js";
import { setPostgresTenantContext } from "../platform_persistence_postgres_tenant.js";
import {
  registerPostgresPlatformExecutionKind,
  upsertPostgresPlatformExecution,
  upsertPostgresPlatformExecutions
} from "./platform_persistence_postgres_execution_kernel.js";

export const LOGIC_RUN_EXECUTION_KIND = "platform.logic.run";
export const LOGIC_EVAL_RUN_EXECUTION_KIND = "platform.logic.eval-run";

export function logicRunExecutionId(runId: string): string {
  return `logic/run/${runId}`;
}

export function logicEvalRunExecutionId(evalRunId: string): string {
  return `logic/eval-run/${evalRunId}`;
}

async function registerLogicExecutionKind(
  client: pg.PoolClient,
  operation: { namespace: string } & PlatformTenantScope,
  kindId: typeof LOGIC_RUN_EXECUTION_KIND | typeof LOGIC_EVAL_RUN_EXECUTION_KIND,
  updatedAt: string
): Promise<void> {
  const runKind = kindId === LOGIC_RUN_EXECUTION_KIND;
  await registerPostgresPlatformExecutionKind(client, {
    ...platformTenantScope(operation),
    namespace: operation.namespace,
    kindId,
    displayName: runKind ? "Logic run" : "Logic evaluation run",
    description: runKind
      ? "Canonical Logic function execution with one governed attempt."
      : "Canonical Logic evaluation-suite execution with one governed attempt.",
    scope: "mixed",
    lifecycle: "run",
    allowedStatuses: runKind
      ? ["queued", "running", "completed", "blocked", "failed"]
      : ["running", "passing", "failing", "blocked", "failed"],
    terminalStatuses: runKind
      ? ["completed", "blocked", "failed"]
      : ["passing", "failing", "blocked", "failed"],
    defaultMaxAttempts: 1,
    jsonSchema: {
      type: "object",
      required: runKind
        ? ["runId", "functionId", "status", "startedAt"]
        : ["evalRunId", "suiteId", "functionId", "status", "startedAt"]
    },
    metadata: { owner: "logic" },
    updatedAt
  });
}

function logicRunExecutionInput(
  operation: PlatformLogicRunUpsertOperation
): PlatformExecutionUpsert<LogicFunctionRunRecord> {
  const run = operation.run;
  return {
    ...platformTenantScope(operation),
    namespace: operation.namespace,
    executionId: logicRunExecutionId(run.runId),
    kindId: LOGIC_RUN_EXECUTION_KIND,
    ...(run.projectId ? { projectId: run.projectId } : {}),
    ...(run.resourceId ? { resourceId: run.resourceId } : {}),
    status: run.status,
    attempt: 1,
    maxAttempts: 1,
    queuedAt: run.startedAt,
    startedAt: run.startedAt,
    ...(run.completedAt ? { finishedAt: run.completedAt } : {}),
    body: run,
    metadata: {
      functionId: run.functionId,
      mode: run.mode,
      proposalRequired: Boolean(run.proposalRequired),
      logicHistoryRecordId: run.runId,
      logicHistoryDigestEntry: platformDatasetKernelLogicRunContentDigestEntry(run)
    },
    changedAt: run.completedAt ?? run.startedAt,
    ...(run.actor ? { changedBy: run.actor } : {})
  };
}

function logicEvalRunExecutionInput(
  operation: PlatformLogicEvalRunUpsertOperation
): PlatformExecutionUpsert<LogicEvalRunRecord> {
  const evalRun = operation.evalRun;
  return {
    ...platformTenantScope(operation),
    namespace: operation.namespace,
    executionId: logicEvalRunExecutionId(evalRun.evalRunId),
    kindId: LOGIC_EVAL_RUN_EXECUTION_KIND,
    ...(evalRun.projectId ? { projectId: evalRun.projectId } : {}),
    ...(evalRun.resourceId ? { resourceId: evalRun.resourceId } : {}),
    status: evalRun.status,
    attempt: 1,
    maxAttempts: 1,
    queuedAt: evalRun.startedAt,
    startedAt: evalRun.startedAt,
    ...(evalRun.completedAt ? { finishedAt: evalRun.completedAt } : {}),
    body: evalRun,
    metadata: {
      suiteId: evalRun.suiteId,
      functionId: evalRun.functionId,
      mode: evalRun.mode,
      dryRun: Boolean(evalRun.dryRun),
      summary: evalRun.summary,
      logicHistoryRecordId: evalRun.evalRunId,
      logicHistoryDigestEntry: platformDatasetKernelLogicEvalRunContentDigestEntry(evalRun)
    },
    changedAt: evalRun.completedAt ?? evalRun.startedAt,
    ...(evalRun.actor ? { changedBy: evalRun.actor } : {})
  };
}

async function registerLogicExecutionKindsForOperations(
  client: pg.PoolClient,
  operations: Array<PlatformLogicRunUpsertOperation | PlatformLogicEvalRunUpsertOperation>,
  kindId: typeof LOGIC_RUN_EXECUTION_KIND | typeof LOGIC_EVAL_RUN_EXECUTION_KIND
): Promise<void> {
  const scopes = new Map<string, PlatformLogicRunUpsertOperation | PlatformLogicEvalRunUpsertOperation>();
  for (const operation of operations) {
    const tenant = platformTenantScope(operation);
    scopes.set(`${tenant.organizationId}\u0000${tenant.spaceId}\u0000${operation.namespace}`, operation);
  }
  for (const operation of scopes.values()) {
    const changedAt = "run" in operation
      ? operation.run.completedAt ?? operation.run.startedAt
      : operation.evalRun.completedAt ?? operation.evalRun.startedAt;
    await registerLogicExecutionKind(client, operation, kindId, changedAt);
  }
}

export async function upsertPostgresLogicDraft(
  client: pg.PoolClient,
  operation: PlatformLogicDraftUpsertOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const draft = operation.draft;
  const previousScopes = await readPostgresLogicDraftSummaryScopes(client, [{
    organization_id: tenant.organizationId,
    space_id: tenant.spaceId,
    namespace: operation.namespace,
    draft_id: draft.draftId
  }]);
  const conditional = operation.expectedDraft !== undefined;
  const written = await client.query(
    conditional && operation.expectedDraft !== null
      ? `update platform_logic_drafts set project_id=$5, resource_id=$6, status=$7, title=$8,
          definition_id=$9, published_function_id=$10, published_at=$11::timestamptz, archived_at=$12::timestamptz,
          payload=$13::jsonb, created_at=$14::timestamptz, created_by=$15, updated_at=$16::timestamptz, updated_by=$17
         where organization_id=$1 and space_id=$2 and namespace=$3 and draft_id=$4 and payload=$18::jsonb
         returning draft_id`
      : `insert into platform_logic_drafts
      (organization_id, space_id, namespace, draft_id, project_id, resource_id, status, title,
       definition_id, published_function_id, published_at, archived_at, payload, created_at, created_by, updated_at, updated_by)
     select $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::timestamptz, $12::timestamptz, $13::jsonb,
             $14::timestamptz, $15, $16::timestamptz, $17
     ${conditional ? "where $18::jsonb is null" : ""}
     on conflict (organization_id, space_id, namespace, draft_id)
     do update set project_id = excluded.project_id,
                   resource_id = excluded.resource_id,
                   status = excluded.status,
                   title = excluded.title,
                   definition_id = excluded.definition_id,
                   published_function_id = excluded.published_function_id,
                   published_at = excluded.published_at,
                   archived_at = excluded.archived_at,
                   payload = excluded.payload,
                   created_at = excluded.created_at,
                   created_by = excluded.created_by,
                   updated_at = excluded.updated_at,
                   updated_by = excluded.updated_by
     ${conditional ? "where false" : ""}
     returning draft_id`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      draft.draftId,
      draft.projectId ?? null,
      draft.resourceId ?? null,
      draft.status,
      logicDraftTitleText(draft.title) ?? logicDraftTitleText(draft.definition?.title) ?? draft.draftId,
      draft.definition?.id ?? null,
      draft.publishedFunctionId ?? null,
      draft.publishedAt ?? null,
      draft.archivedAt ?? null,
      serializedPostgresJsonbValue(draft, { valueLabel: "Logic Draft" }).json,
      draft.createdAt,
      draft.createdBy ?? null,
      draft.updatedAt,
      draft.publishedBy ?? draft.createdBy ?? null,
      ...(conditional ? [operation.expectedDraft === null ? null : serializedPostgresJsonbValue(operation.expectedDraft, {valueLabel: "Expected Logic Draft"}).json] : [])
    ]
  );
  if (conditional && written.rowCount !== 1) throw new PlatformPersistenceConflictError("Logic draft changed before atomic write");
  await refreshPostgresLogicDraftSummaries(client, [
    ...previousScopes,
    {
      organization_id: tenant.organizationId,
      space_id: tenant.spaceId,
      namespace: operation.namespace,
      project_id: draft.projectId ?? ""
    }
  ]);
}

export async function upsertPostgresLogicDrafts(
  client: pg.PoolClient,
  operations: PlatformLogicDraftUpsertOperation[]
): Promise<void> {
  if (!operations.length) return;
  if (operations.some(operation => operation.expectedDraft !== undefined)) {
    for (const operation of operations) await upsertPostgresLogicDraft(client, operation);
    return;
  }
  for (const group of logicOperationTenantGroups(operations)) {
    await setPostgresTenantContext(client, group[0]);
    const previousScopes = await readPostgresLogicDraftSummaryScopes(client, mappedPostgresValues(group, (operation) => {
      const tenant = platformTenantScope(operation);
      return {
        organization_id: tenant.organizationId,
        space_id: tenant.spaceId,
        namespace: operation.namespace,
        draft_id: operation.draft.draftId
      };
    }));
    for (const batch of serializedPostgresJsonbBatches(group, (operation) => {
      const tenant = platformTenantScope(operation);
      const draft = operation.draft;
      return {
        organization_id: tenant.organizationId,
        space_id: tenant.spaceId,
        namespace: operation.namespace,
        draft_id: draft.draftId,
        project_id: draft.projectId ?? null,
        resource_id: draft.resourceId ?? null,
        status: draft.status,
        title: logicDraftTitleText(draft.title) ?? logicDraftTitleText(draft.definition?.title) ?? draft.draftId,
        definition_id: draft.definition?.id ?? null,
        published_function_id: draft.publishedFunctionId ?? null,
        published_at: draft.publishedAt ?? null,
        archived_at: draft.archivedAt ?? null,
        payload: draft,
        created_at: draft.createdAt,
        created_by: draft.createdBy ?? null,
        updated_at: draft.updatedAt,
        updated_by: draft.publishedBy ?? draft.createdBy ?? null
      };
    }, { rowLabel: (row) => row.draft_id })) {
      await client.query(
        `insert into platform_logic_drafts
        (organization_id, space_id, namespace, draft_id, project_id, resource_id, status, title,
         definition_id, published_function_id, published_at, archived_at, payload, created_at, created_by, updated_at, updated_by)
       select rows.organization_id, rows.space_id, rows.namespace, rows.draft_id, rows.project_id, rows.resource_id,
              rows.status, rows.title, rows.definition_id, rows.published_function_id, rows.published_at::timestamptz,
              rows.archived_at::timestamptz, rows.payload, rows.created_at::timestamptz, rows.created_by,
              rows.updated_at::timestamptz, rows.updated_by
       from jsonb_to_recordset($1::jsonb) as rows(
         organization_id text,
         space_id text,
         namespace text,
         draft_id text,
         project_id text,
         resource_id text,
         status text,
         title text,
         definition_id text,
         published_function_id text,
         published_at text,
         archived_at text,
         payload jsonb,
         created_at text,
         created_by text,
         updated_at text,
         updated_by text
       )
       on conflict (organization_id, space_id, namespace, draft_id)
       do update set project_id = excluded.project_id,
                     resource_id = excluded.resource_id,
                     status = excluded.status,
                     title = excluded.title,
                     definition_id = excluded.definition_id,
                     published_function_id = excluded.published_function_id,
                     published_at = excluded.published_at,
                     archived_at = excluded.archived_at,
                     payload = excluded.payload,
                     created_at = excluded.created_at,
                     created_by = excluded.created_by,
                     updated_at = excluded.updated_at,
                     updated_by = excluded.updated_by`,
        [batch.json]
      );
    }
    await refreshPostgresLogicDraftSummaries(
      client,
      logicDraftSummaryScopesForOperations(previousScopes, group)
    );
  }
}

interface LogicDraftSummaryScope {
  organization_id: string;
  space_id: string;
  namespace: string;
  project_id: string;
}

interface LogicDraftIdentity {
  organization_id: string;
  space_id: string;
  namespace: string;
  draft_id: string;
}

async function readPostgresLogicDraftSummaryScopes(
  client: pg.PoolClient,
  identities: Iterable<LogicDraftIdentity>
): Promise<LogicDraftSummaryScope[]> {
  const uniqueIdentities = new Map<string, LogicDraftIdentity>();
  for (const identity of identities) {
    uniqueIdentities.set(
      `${identity.organization_id}\n${identity.space_id}\n${identity.namespace}\n${identity.draft_id}`,
      identity
    );
  }
  const scopes = new Map<string, LogicDraftSummaryScope>();
  for (const batch of serializedPostgresJsonbBatches(uniqueIdentities.values(), (identity) => identity, {
    rowLabel: (identity) => identity.draft_id
  })) {
    const result = await client.query(
      `select distinct drafts.organization_id,
            drafts.space_id,
            drafts.namespace,
            coalesce(drafts.project_id, '') as project_id
     from platform_logic_drafts drafts
     join jsonb_to_recordset($1::jsonb) as rows(
       organization_id text,
       space_id text,
       namespace text,
       draft_id text
     )
       on rows.organization_id = drafts.organization_id
      and rows.space_id = drafts.space_id
      and rows.namespace = drafts.namespace
      and rows.draft_id = drafts.draft_id`,
      [batch.json]
    );
    for (const row of result.rows) {
      const scope = {
        organization_id: String(row.organization_id),
        space_id: String(row.space_id),
        namespace: String(row.namespace),
        project_id: String(row.project_id)
      };
      scopes.set(
        `${scope.organization_id}\n${scope.space_id}\n${scope.namespace}\n${scope.project_id}`,
        scope
      );
    }
  }
  return [...scopes.values()];
}

async function refreshPostgresLogicDraftSummaries(
  client: pg.PoolClient,
  scopes: Iterable<LogicDraftSummaryScope>
): Promise<void> {
  const uniqueScopes = new Map<string, LogicDraftSummaryScope>();
  for (const scope of scopes) {
    uniqueScopes.set(
      `${scope.organization_id}\n${scope.space_id}\n${scope.namespace}\n${scope.project_id}`,
      scope
    );
  }
  if (!uniqueScopes.size) return;
  for (const batch of serializedPostgresJsonbBatches(uniqueScopes.values(), (scope) => scope, {
    rowLabel: (scope) => `${scope.namespace}/${scope.project_id}`
  })) {
    await client.query(
      `delete from platform_logic_draft_summary summary
     using (
       select distinct rows.organization_id, rows.space_id, rows.namespace, rows.project_id
       from jsonb_to_recordset($1::jsonb) as rows(
         organization_id text,
         space_id text,
         namespace text,
         project_id text
       )
     ) scopes
     where summary.organization_id = scopes.organization_id
       and summary.space_id = scopes.space_id
       and summary.namespace = scopes.namespace
       and summary.project_id = scopes.project_id`,
      [batch.json]
    );
    await client.query(
      `with scopes as (
       select distinct rows.organization_id, rows.space_id, rows.namespace, rows.project_id
       from jsonb_to_recordset($1::jsonb) as rows(
         organization_id text,
         space_id text,
         namespace text,
         project_id text
       )
     )
     insert into platform_logic_draft_summary
      (organization_id, space_id, namespace, project_id, status, drafts, latest_updated_at, refreshed_at)
     select drafts.organization_id,
            drafts.space_id,
            drafts.namespace,
            coalesce(drafts.project_id, '') as project_id,
            drafts.status,
            count(*)::int as drafts,
            max(drafts.updated_at) as latest_updated_at,
            now() as refreshed_at
     from platform_logic_drafts drafts
     join scopes
       on scopes.organization_id = drafts.organization_id
      and scopes.space_id = drafts.space_id
      and scopes.namespace = drafts.namespace
      and scopes.project_id = coalesce(drafts.project_id, '')
     group by drafts.organization_id, drafts.space_id, drafts.namespace, coalesce(drafts.project_id, ''), drafts.status`,
      [batch.json]
    );
  }
}

function* logicDraftSummaryScopesForOperations(
  previousScopes: Iterable<LogicDraftSummaryScope>,
  operations: Iterable<PlatformLogicDraftUpsertOperation>
): Generator<LogicDraftSummaryScope> {
  yield* previousScopes;
  for (const operation of operations) {
    const tenant = platformTenantScope(operation);
    yield {
      organization_id: tenant.organizationId,
      space_id: tenant.spaceId,
      namespace: operation.namespace,
      project_id: operation.draft.projectId ?? ""
    };
  }
}

export async function upsertPostgresLogicRun(
  client: pg.PoolClient,
  operation: PlatformLogicRunUpsertOperation
): Promise<void> {
  await registerLogicExecutionKind(
    client,
    operation,
    LOGIC_RUN_EXECUTION_KIND,
    operation.run.completedAt ?? operation.run.startedAt
  );
  await upsertPostgresPlatformExecution(client, logicRunExecutionInput(operation));
}

export async function upsertPostgresLogicRuns(
  client: pg.PoolClient,
  operations: PlatformLogicRunUpsertOperation[]
): Promise<void> {
  if (!operations.length) return;
  await registerLogicExecutionKindsForOperations(client, operations, LOGIC_RUN_EXECUTION_KIND);
  await upsertPostgresPlatformExecutions(client, mappedPostgresValues(operations, logicRunExecutionInput));
}

export async function upsertPostgresLogicEvalRun(
  client: pg.PoolClient,
  operation: PlatformLogicEvalRunUpsertOperation
): Promise<void> {
  await registerLogicExecutionKind(
    client,
    operation,
    LOGIC_EVAL_RUN_EXECUTION_KIND,
    operation.evalRun.completedAt ?? operation.evalRun.startedAt
  );
  await upsertPostgresPlatformExecution(client, logicEvalRunExecutionInput(operation));
}

export async function upsertPostgresLogicEvalRuns(
  client: pg.PoolClient,
  operations: PlatformLogicEvalRunUpsertOperation[]
): Promise<void> {
  if (!operations.length) return;
  await registerLogicExecutionKindsForOperations(client, operations, LOGIC_EVAL_RUN_EXECUTION_KIND);
  await upsertPostgresPlatformExecutions(client, mappedPostgresValues(operations, logicEvalRunExecutionInput));
}

export async function upsertPostgresLogicEvalComparison(
  client: pg.PoolClient,
  operation: PlatformLogicEvalComparisonUpsertOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const comparison = operation.comparison;
  await client.query(
    `insert into platform_logic_eval_comparisons
      (organization_id, space_id, namespace, comparison_id, suite_id, function_id,
       baseline_eval_run_id, candidate_eval_run_id, pass_rate_delta, recovered_cases, regressed_cases, new_failed_cases,
       payload, generated_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb, $14::timestamptz)
     on conflict (organization_id, space_id, namespace, comparison_id)
     do update set suite_id = excluded.suite_id,
                   function_id = excluded.function_id,
                   baseline_eval_run_id = excluded.baseline_eval_run_id,
                   candidate_eval_run_id = excluded.candidate_eval_run_id,
                   pass_rate_delta = excluded.pass_rate_delta,
                   recovered_cases = excluded.recovered_cases,
                   regressed_cases = excluded.regressed_cases,
                   new_failed_cases = excluded.new_failed_cases,
                   payload = excluded.payload,
                   generated_at = excluded.generated_at`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      comparison.comparisonId,
      comparison.suiteId,
      comparison.functionId,
      comparison.baselineEvalRunId,
      comparison.candidateEvalRunId,
      comparison.summary?.passRateDelta ?? 0,
      comparison.summary?.recoveredCases ?? 0,
      comparison.summary?.regressedCases ?? 0,
      comparison.summary?.newFailedCases ?? 0,
      serializedPostgresJsonbValue(comparison, { valueLabel: "Logic Eval comparison" }).json,
      comparison.generatedAt
    ]
  );
}

export async function upsertPostgresLogicEvalComparisons(
  client: pg.PoolClient,
  operations: PlatformLogicEvalComparisonUpsertOperation[]
): Promise<void> {
  if (!operations.length) return;
  for (const group of logicOperationTenantGroups(operations)) {
    await setPostgresTenantContext(client, group[0]);
    for (const batch of serializedPostgresJsonbBatches(group, (operation) => {
      const tenant = platformTenantScope(operation);
      const comparison = operation.comparison;
      return {
        organization_id: tenant.organizationId,
        space_id: tenant.spaceId,
        namespace: operation.namespace,
        comparison_id: comparison.comparisonId,
        suite_id: comparison.suiteId,
        function_id: comparison.functionId,
        baseline_eval_run_id: comparison.baselineEvalRunId,
        candidate_eval_run_id: comparison.candidateEvalRunId,
        pass_rate_delta: comparison.summary?.passRateDelta ?? 0,
        recovered_cases: comparison.summary?.recoveredCases ?? 0,
        regressed_cases: comparison.summary?.regressedCases ?? 0,
        new_failed_cases: comparison.summary?.newFailedCases ?? 0,
        payload: comparison,
        generated_at: comparison.generatedAt
      };
    }, { rowLabel: (row) => row.comparison_id })) {
      await client.query(
        `insert into platform_logic_eval_comparisons
        (organization_id, space_id, namespace, comparison_id, suite_id, function_id,
         baseline_eval_run_id, candidate_eval_run_id, pass_rate_delta, recovered_cases, regressed_cases, new_failed_cases,
         payload, generated_at)
       select rows.organization_id, rows.space_id, rows.namespace, rows.comparison_id, rows.suite_id, rows.function_id,
              rows.baseline_eval_run_id, rows.candidate_eval_run_id, rows.pass_rate_delta, rows.recovered_cases,
              rows.regressed_cases, rows.new_failed_cases, rows.payload, rows.generated_at::timestamptz
       from jsonb_to_recordset($1::jsonb) as rows(
         organization_id text,
         space_id text,
         namespace text,
         comparison_id text,
         suite_id text,
         function_id text,
         baseline_eval_run_id text,
         candidate_eval_run_id text,
         pass_rate_delta double precision,
         recovered_cases integer,
         regressed_cases integer,
         new_failed_cases integer,
         payload jsonb,
         generated_at text
       )
       on conflict (organization_id, space_id, namespace, comparison_id)
       do update set suite_id = excluded.suite_id,
                     function_id = excluded.function_id,
                     baseline_eval_run_id = excluded.baseline_eval_run_id,
                     candidate_eval_run_id = excluded.candidate_eval_run_id,
                     pass_rate_delta = excluded.pass_rate_delta,
                     recovered_cases = excluded.recovered_cases,
                     regressed_cases = excluded.regressed_cases,
                     new_failed_cases = excluded.new_failed_cases,
                     payload = excluded.payload,
                     generated_at = excluded.generated_at`,
        [batch.json]
      );
    }
  }
}

function logicDraftTitleText(value: unknown): string | null {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  for (const key of ["default", "en", "zh", "zh-CN"]) {
    const text = record[key];
    if (typeof text === "string" && text.trim()) return text.trim();
  }
  return null;
}

function logicOperationTenantGroups<T extends PlatformTenantScope>(operations: readonly T[]): T[][] {
  const groups = new Map<string, T[]>();
  for (const operation of operations) {
    const tenant = platformTenantScope(operation);
    const key = `${tenant.organizationId}\u0000${tenant.spaceId}`;
    const group = groups.get(key);
    if (group) group.push(operation);
    else groups.set(key, [operation]);
  }
  return [...groups.values()];
}
