import pg from "pg";
import type {
  DataConnectionWriteBackProposalActivityBucket,
  DataConnectionWriteBackProposalQueueSummary,
  DataConnectionWriteBackProposalRecord
} from "#shared/data-connection";
import type {
  DataConnectionWriteBackProposalCandidateOptions,
  DataConnectionWriteBackProposalSummaryOptions
} from "../../platform_persistence_extensions.js";
import { platformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { boundedLimit, iso } from "../platform_persistence_postgres_model.js";
import { queryPostgresTenant } from "../platform_persistence_postgres_tenant.js";

const noUnresolvedDispatchSql = `nullif(payload -> 'executionDispatch', 'null'::jsonb) is null
  and not exists (
    select 1
    from jsonb_array_elements(case when jsonb_typeof(payload -> 'executionAttempts') = 'array'
      then payload -> 'executionAttempts' else '[]'::jsonb end) as history(attempt)
    where (attempt -> 'status' = '"blocked"'::jsonb
           and jsonb_typeof(attempt -> 'completedCount') = 'number'
           and attempt -> 'completedCount' > '0'::jsonb)
       or (status in ('approved', 'execution_failed', 'dry_run_ready', 'blocked')
           and attempt -> 'status' = '"completed"'::jsonb)
  )`;
const runnableStatusSql = `(
  status = 'approved'
  or (status = 'execution_failed' and (next_retry_at is null or next_retry_at <= $4::timestamptz))
)`;

export async function summarizePostgresDataConnectionWriteBackProposals(
  pool: pg.Pool,
  namespace: string,
  options: DataConnectionWriteBackProposalSummaryOptions
): Promise<DataConnectionWriteBackProposalQueueSummary> {
  const tenant = platformTenantScope(options);
  const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace, options.now];
  const where = ["organization_id = $1", "space_id = $2", "namespace = $3"];
  appendProjectFilters(where, params, options);
  const result = await queryPostgresTenant<Record<string, unknown>>(
    pool,
    tenant,
    `with filtered as (
       select status, created_at, decided_at, executed_at, reconciled_at, next_retry_at, payload,
              (${noUnresolvedDispatchSql}) as no_unresolved_dispatch
       from platform_data_connection_writeback_proposals
       where ${where.join(" and ")}
     ), summary as (
       select count(*)::bigint as total,
              count(*) filter (where status = 'dry_run_ready')::bigint as review,
              count(*) filter (where status = 'approved')::bigint as approved,
              count(*) filter (
                where no_unresolved_dispatch and ${runnableStatusSql}
              )::bigint as runnable,
              count(*) filter (
                where no_unresolved_dispatch and status = 'execution_failed' and next_retry_at > $4::timestamptz
              )::bigint as waiting_retry,
              count(*) filter (where status in ('execution_failed', 'blocked'))::bigint as failed,
              count(*) filter (where status = 'execution_recorded')::bigint as executed,
              count(*) filter (where status = 'rejected')::bigint as rejected,
              coalesce(sum(jsonb_array_length(jsonb_path_query_array(
                payload,
                '$.executionAttempts[last].writes[*].fieldConflicts[*]'
              ))), 0)::bigint as field_conflicts,
              coalesce(sum(jsonb_array_length(jsonb_path_query_array(
                payload,
                '$.fieldReconciliations[*] ? (@.action == "use_value")'
              ))), 0)::bigint as edited_resolutions,
              min(created_at) filter (where status = 'dry_run_ready') as oldest_review_at,
              min(next_retry_at) filter (
                where no_unresolved_dispatch and status = 'execution_failed' and next_retry_at > $4::timestamptz
              ) as next_retry_at,
              max(coalesce(
                nullif(payload #>> '{executionAttempts,-1,attemptedAt}', '')::timestamptz,
                executed_at,
                created_at
              )) filter (where status in ('execution_failed', 'blocked')) as latest_failure_at,
              max(coalesce(
                executed_at,
                nullif(payload #>> '{executionAttempts,-1,attemptedAt}', '')::timestamptz,
                created_at
              )) filter (where status = 'execution_recorded') as latest_executed_at
       from filtered
     ), activity_events as (
       select created_at as event_at, 'created'::text as event from filtered
       union all select decided_at, 'approved' from filtered where status = 'approved' and decided_at is not null
       union all select decided_at, 'rejected' from filtered where status = 'rejected' and decided_at is not null
       union all select coalesce(executed_at, nullif(payload #>> '{executionAttempts,-1,attemptedAt}', '')::timestamptz), 'executed'
         from filtered where status = 'execution_recorded'
       union all select coalesce(nullif(payload #>> '{executionAttempts,-1,attemptedAt}', '')::timestamptz, executed_at), 'failed'
         from filtered where status in ('execution_failed', 'blocked')
       union all select reconciled_at, 'reconciled' from filtered where reconciled_at is not null
     ), activity_by_day as (
       select (event_at at time zone 'UTC')::date as activity_date,
              count(*) filter (where event = 'created')::bigint as created,
              count(*) filter (where event = 'approved')::bigint as approved,
              count(*) filter (where event = 'rejected')::bigint as rejected,
              count(*) filter (where event = 'executed')::bigint as executed,
              count(*) filter (where event = 'failed')::bigint as failed,
              count(*) filter (where event = 'reconciled')::bigint as reconciled
       from activity_events
       where event_at >= date_trunc('day', $4::timestamptz at time zone 'UTC') - interval '6 days'
       group by 1
       order by 1
     )
     select summary.*,
            coalesce((
              select jsonb_agg(jsonb_build_object(
                'date', activity_date::text,
                'created', created,
                'approved', approved,
                'rejected', rejected,
                'executed', executed,
                'failed', failed,
                'reconciled', reconciled
              ) order by activity_date)
              from activity_by_day
            ), '[]'::jsonb) as activity
     from summary`,
    params
  );
  return writeBackSummaryFromRow(result.rows[0] ?? {});
}

export async function listPostgresDataConnectionWriteBackProposalCandidates(
  pool: pg.Pool,
  namespace: string,
  options: DataConnectionWriteBackProposalCandidateOptions
): Promise<DataConnectionWriteBackProposalRecord[]> {
  const tenant = platformTenantScope(options);
  const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace, options.dueAt];
  const where = ["organization_id = $1", "space_id = $2", "namespace = $3"];
  appendProjectFilters(where, params, options);
  const runnable = `(${noUnresolvedDispatchSql} and ${runnableStatusSql})`;
  where.push(options.selection === "runnable" ? runnable : `not ${runnable}`);
  params.push(boundedLimit(options.limit ?? 10, 10, 50));
  const result = await queryPostgresTenant<{ payload: DataConnectionWriteBackProposalRecord }>(
    pool,
    tenant,
    `select payload
     from platform_data_connection_writeback_proposals
     where ${where.join(" and ")}
     order by created_at desc, proposal_id desc
     limit $${params.length}`,
    params
  );
  return result.rows.map((row) => row.payload);
}

function writeBackSummaryFromRow(row: Record<string, unknown>): DataConnectionWriteBackProposalQueueSummary {
  return {
    total: summaryInteger(row.total, "writeback proposal total"),
    review: summaryInteger(row.review, "writeback proposal review count"),
    approved: summaryInteger(row.approved, "writeback proposal approved count"),
    runnable: summaryInteger(row.runnable, "writeback proposal runnable count"),
    waitingRetry: summaryInteger(row.waiting_retry, "writeback proposal waiting-retry count"),
    failed: summaryInteger(row.failed, "writeback proposal failed count"),
    executed: summaryInteger(row.executed, "writeback proposal executed count"),
    rejected: summaryInteger(row.rejected, "writeback proposal rejected count"),
    fieldConflicts: summaryInteger(row.field_conflicts, "writeback proposal field-conflict count"),
    editedResolutions: summaryInteger(row.edited_resolutions, "writeback proposal edited-resolution count"),
    ...timestampField("oldestReviewAt", row.oldest_review_at),
    ...timestampField("nextRetryAt", row.next_retry_at),
    ...timestampField("latestFailureAt", row.latest_failure_at),
    ...timestampField("latestExecutedAt", row.latest_executed_at),
    activity: activityBuckets(row.activity)
  };
}

function activityBuckets(value: unknown): DataConnectionWriteBackProposalActivityBucket[] {
  if (!Array.isArray(value)) return [];
  return value.map((entry) => {
    const row = entry && typeof entry === "object" ? entry as Record<string, unknown> : {};
    return {
      date: String(row.date ?? ""),
      created: summaryInteger(row.created, "writeback activity created count"),
      approved: summaryInteger(row.approved, "writeback activity approved count"),
      rejected: summaryInteger(row.rejected, "writeback activity rejected count"),
      executed: summaryInteger(row.executed, "writeback activity executed count"),
      failed: summaryInteger(row.failed, "writeback activity failed count"),
      reconciled: summaryInteger(row.reconciled, "writeback activity reconciled count")
    };
  }).filter((entry) => /^\d{4}-\d{2}-\d{2}$/.test(entry.date));
}

function summaryInteger(value: unknown, label: string): number {
  const parsed = typeof value === "bigint" ? Number(value) : Number(value ?? 0);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    throw new Error(`PostgreSQL ${label} is outside the supported non-negative safe-integer range`);
  }
  return parsed;
}

function timestampField<K extends string>(key: K, value: unknown): Partial<Record<K, string>> {
  if (!(value instanceof Date) && typeof value !== "string") return {};
  return { [key]: iso(value) } as Record<K, string>;
}

function appendProjectFilters(
  where: string[],
  params: unknown[],
  filters: Pick<DataConnectionWriteBackProposalSummaryOptions, "projectId" | "resourceId" | "resourceType">
): void {
  for (const [column, value] of [
    ["project_id", filters.projectId],
    ["resource_id", filters.resourceId],
    ["resource_type", filters.resourceType]
  ] as const) {
    if (!value) continue;
    params.push(value);
    where.push(`${column} = $${params.length}`);
  }
}
