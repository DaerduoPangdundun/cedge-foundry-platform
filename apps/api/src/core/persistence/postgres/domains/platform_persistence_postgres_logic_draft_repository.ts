import pg from "pg";
import type {
  LogicDraftRecord,
  LogicEvalRunComparisonRecord,
  LogicEvalRunRecord,
  LogicFunctionAlertNotificationRecord,
  LogicFunctionAlertSubscriptionRecord,
  LogicFunctionMonitoringAlertEvent,
  LogicFunctionMonitoringAlertRecord,
  LogicFunctionMonitoringSummary,
  LogicFunctionMonitorRecord,
  LogicFunctionRunRecord,
  LogicFunctionVersionRecord
} from "#shared/logic";
import type {
  PlatformLogicDraftListFilters,
  PlatformLogicDraftPage,
  PlatformLogicDraftPageOptions,
  PlatformLogicDraftPersistence,
  PlatformLogicRunHistorySummary,
  PlatformLogicRunHistorySummaryPending
} from "../../../../platform/logic/drafts/platform_logic_draft_persistence.js";
import type { PlatformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { platformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { boundedLimit, iso, preciseCursorTimestampSql } from "../platform_persistence_postgres_model.js";
import { queryPostgresTenant } from "../platform_persistence_postgres_tenant.js";
import { PostgresPlatformExecutionKernelPersistence } from "./platform_persistence_postgres_execution_kernel.js";
import {
  emptyFunctionFailureCategories,
  getPostgresLogicFunctionVersion,
  listPostgresLogicFunctionMonitoringAlertEvents
} from "./platform_persistence_postgres_logic_monitoring_reads.js";
import {
  LOGIC_EVAL_RUN_EXECUTION_KIND,
  LOGIC_RUN_EXECUTION_KIND,
  logicEvalRunExecutionId,
  logicRunExecutionId
} from "./platform_persistence_postgres_logic_draft_writes.js";
import { summarizePostgresLogicRunHistory } from "./platform_persistence_postgres_logic_history_summary.js";

export class PostgresPlatformLogicDraftPersistence implements PlatformLogicDraftPersistence {
  private readonly executions: PostgresPlatformExecutionKernelPersistence;

  constructor(
    private readonly pool: pg.Pool,
    private readonly ready: () => Promise<void>
  ) {
    this.executions = new PostgresPlatformExecutionKernelPersistence(pool, ready);
  }

  async getFunctionVersion(
    namespace: string,
    functionId: string,
    version: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<LogicFunctionVersionRecord | null> {
    return getPostgresLogicFunctionVersion(
      this.pool,
      this.ready,
      namespace,
      functionId,
      version,
      tenantScope
    );
  }

  async getFunctionVersionByRid(namespace:string,rid:string,version:string,tenantScope:PlatformTenantScope={}):Promise<LogicFunctionVersionRecord|null>{
    await this.ready();const tenant=platformTenantScope(tenantScope);
    const result=await queryPostgresTenant(this.pool,tenant,
      `select payload from platform_logic_function_versions where organization_id=$1 and space_id=$2 and namespace=$3 and version=$4 and payload->'definition'->>'rid'=$5 limit 2`,
      [tenant.organizationId,tenant.spaceId,namespace,version,rid]);
    if(result.rows.length>1)throw Object.assign(new Error("Immutable Function RID/version is ambiguous"),{status:409});
    return result.rows[0]?.payload as LogicFunctionVersionRecord??null;
  }

  async getFunctionMonitor(
    namespace: string,
    monitorId: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<LogicFunctionMonitorRecord | null> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload from platform_logic_function_monitors
       where organization_id = $1 and space_id = $2 and namespace = $3 and monitor_id = $4`,
      [tenant.organizationId, tenant.spaceId, namespace, monitorId]
    );
    return (result.rows[0]?.payload as LogicFunctionMonitorRecord | undefined) ?? null;
  }

  async listFunctionMonitors(
    namespace: string,
    functionId: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<LogicFunctionMonitorRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload from platform_logic_function_monitors
       where organization_id = $1 and space_id = $2 and namespace = $3 and function_id = $4
       order by updated_at desc, monitor_id desc`,
      [tenant.organizationId, tenant.spaceId, namespace, functionId]
    );
    return result.rows.map((row) => row.payload as LogicFunctionMonitorRecord);
  }

  async listDueFunctionMonitors(
    namespace: string,
    dueAt: string,
    limit = 100,
    tenantScope: PlatformTenantScope = {}
  ): Promise<LogicFunctionMonitorRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload from platform_logic_function_monitors
       where organization_id = $1 and space_id = $2 and namespace = $3
         and next_evaluation_at <= $4::timestamptz
       order by next_evaluation_at, monitor_id
       limit $5`,
      [tenant.organizationId, tenant.spaceId, namespace, dueAt, boundedLimit(limit, 100, 500)]
    );
    return result.rows.map((row) => row.payload as LogicFunctionMonitorRecord);
  }

  async listFunctionMonitoringAlerts(
    namespace: string,
    functionId: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<LogicFunctionMonitoringAlertRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload from platform_logic_function_monitoring_alerts
       where organization_id = $1 and space_id = $2 and namespace = $3 and function_id = $4
       order by changed_at desc, alert_id desc`,
      [tenant.organizationId, tenant.spaceId, namespace, functionId]
    );
    return result.rows.map((row) => row.payload as LogicFunctionMonitoringAlertRecord);
  }

  async listFunctionMonitoringAlertEvents(
    namespace: string,
    functionId: string,
    limit = 100,
    tenantScope: PlatformTenantScope = {}
  ): Promise<LogicFunctionMonitoringAlertEvent[]> {
    return listPostgresLogicFunctionMonitoringAlertEvents(this.pool, this.ready, namespace, functionId, limit, tenantScope);
  }

  async listFunctionAlertSubscriptions(
    namespace: string,
    functionId: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<LogicFunctionAlertSubscriptionRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload from platform_logic_function_alert_subscriptions
       where organization_id = $1 and space_id = $2 and namespace = $3 and function_id = $4
       order by updated_at desc, subscription_id desc`,
      [tenant.organizationId, tenant.spaceId, namespace, functionId]
    );
    return result.rows.map((row) => row.payload as LogicFunctionAlertSubscriptionRecord);
  }

  async listFunctionAlertNotifications(
    namespace: string,
    functionId: string,
    limit = 100,
    tenantScope: PlatformTenantScope = {}
  ): Promise<LogicFunctionAlertNotificationRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload from platform_logic_function_alert_notifications
       where organization_id = $1 and space_id = $2 and namespace = $3 and function_id = $4
       order by delivered_at desc, notification_id desc
       limit $5`,
      [tenant.organizationId, tenant.spaceId, namespace, functionId, boundedLimit(limit, 100, 500)]
    );
    return result.rows.map((row) => row.payload as LogicFunctionAlertNotificationRecord);
  }

  async listFunctionVersions(
    namespace: string,
    functionId: string,
    limit = 100,
    tenantScope: PlatformTenantScope = {}
  ): Promise<LogicFunctionVersionRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload
       from platform_logic_function_versions
       where organization_id = $1 and space_id = $2 and namespace = $3 and function_id = $4
       order by published_at desc, version desc
       limit $5`,
      [tenant.organizationId, tenant.spaceId, namespace, functionId, boundedLimit(limit, 100, 500)]
    );
    return result.rows.map((row) => row.payload as LogicFunctionVersionRecord);
  }

  async getDraft(
    namespace: string,
    draftId: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<LogicDraftRecord | null> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload
       from platform_logic_drafts
       where organization_id = $1 and space_id = $2 and namespace = $3 and draft_id = $4`,
      [tenant.organizationId, tenant.spaceId, namespace, draftId]
    );
    return (result.rows[0]?.payload as LogicDraftRecord | undefined) ?? null;
  }

  async listDrafts(
    namespace: string,
    limit = 20,
    filters: PlatformLogicDraftListFilters = {}
  ): Promise<LogicDraftRecord[]> {
    await this.ready();
    const bounded = boundedLimit(limit, 20, 500);
    const tenant = platformTenantScope(filters);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    if (filters.projectId) {
      params.push(filters.projectId);
      where.push(`project_id = $${params.length}`);
    }
    if (filters.resourceId) {
      params.push(filters.resourceId);
      where.push(`resource_id = $${params.length}`);
    }
    if (!filters.includeArchived) {
      where.push("archived_at is null");
    }
    params.push(bounded);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload
       from platform_logic_drafts
       where ${where.join(" and ")}
       order by updated_at desc, draft_id desc
       limit $${params.length}`,
      params
    );
    return result.rows.map((row) => row.payload as LogicDraftRecord);
  }

  async listDraftsPage(
    namespace: string,
    options: PlatformLogicDraftPageOptions = {}
  ): Promise<PlatformLogicDraftPage> {
    await this.ready();
    const bounded = boundedLimit(options.limit ?? 100, 100, 500);
    const tenant = platformTenantScope(options);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    if (options.projectId) {
      params.push(options.projectId);
      where.push(`project_id = $${params.length}`);
    }
    if (options.resourceId) {
      params.push(options.resourceId);
      where.push(`resource_id = $${params.length}`);
    }
    if (options.functionId) {
      params.push(options.functionId, options.branchName ?? null);
      where.push(`published_function_id = $${params.length - 1}`);
      where.push(`(payload #>> '{branch,branchName}') is not distinct from $${params.length}::text`);
    }
    if (!options.includeArchived) {
      where.push("archived_at is null");
    }
    if (options.cursor) {
      params.push(options.cursor.updatedAt, options.cursor.draftId);
      const updatedAtParam = params.length - 1;
      const draftIdParam = params.length;
      where.push(`(
        updated_at < $${updatedAtParam}::timestamptz
        or (updated_at = $${updatedAtParam}::timestamptz and draft_id < $${draftIdParam})
      )`);
    }
    params.push(bounded + 1);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload, updated_at, draft_id, ${preciseCursorTimestampSql("updated_at")}
       from platform_logic_drafts
       where ${where.join(" and ")}
       order by updated_at desc, draft_id desc
       limit $${params.length}`,
      params
    );
    const rows = result.rows.slice(0, bounded);
    const last = result.rows.length > bounded ? rows.at(-1) : undefined;
    return {
      drafts: rows.map((row) => row.payload as LogicDraftRecord),
      ...(last ? { nextCursor: { updatedAt: last.cursor_timestamp ?? iso(last.updated_at), draftId: String(last.draft_id) } } : {})
    };
  }

  async getRun(
    namespace: string,
    runId: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<LogicFunctionRunRecord | null> {
    const execution = await this.executions.getExecution<LogicFunctionRunRecord>(
      namespace,
      logicRunExecutionId(runId),
      tenantScope
    );
    return execution?.kindId === LOGIC_RUN_EXECUTION_KIND ? execution.body : null;
  }

  async listRuns(
    namespace: string,
    limit = 20,
    filters: PlatformLogicDraftListFilters = {}
  ): Promise<LogicFunctionRunRecord[]> {
    await this.ready();
    const bounded = boundedLimit(limit, 20, 500);
    const tenant = platformTenantScope(filters);
    const params: unknown[] = [
      tenant.organizationId,
      tenant.spaceId,
      namespace,
      LOGIC_RUN_EXECUTION_KIND
    ];
    const where = [
      "organization_id = $1",
      "space_id = $2",
      "namespace = $3",
      "kind_id = $4"
    ];
    if (filters.projectId) {
      params.push(filters.projectId);
      where.push(`project_id = $${params.length}`);
    }
    if (filters.resourceId) {
      params.push(filters.resourceId);
      where.push(`resource_id = $${params.length}`);
    }
    if (filters.functionId) {
      params.push(filters.functionId);
      where.push(`body->>'functionId' = $${params.length}`);
    }
    if (filters.actorId) {
      params.push(filters.actorId);
      where.push(`(
        (
          body->>'executionScope' = 'project_scoped'
          and body->'executionPrincipal'->>'kind' = 'project'
          and nullif(body->'executionPrincipal'->>'projectId', '') is not null
        )
        or (
          coalesce(body->>'executionScope', 'user_scoped') = 'user_scoped'
          and body->>'actor' = $${params.length}
        )
      )`);
    }
    params.push(bounded);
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
    return result.rows.map((row) => row.body as LogicFunctionRunRecord);
  }

  async summarizeFunctionMonitoring(
    namespace: string,
    functionId: string,
    from: string,
    to: string,
    filters: PlatformLogicDraftListFilters = {}
  ): Promise<LogicFunctionMonitoringSummary> {
    return this.summarizeFunctionsMonitoring(namespace, [functionId], from, to, filters);
  }

  async summarizeFunctionsMonitoring(
    namespace: string,
    functionIds: string[],
    from: string,
    to: string,
    filters: PlatformLogicDraftListFilters = {}
  ): Promise<LogicFunctionMonitoringSummary> {
    await this.ready();
    const normalizedFunctionIds = Array.from(new Set(functionIds.map((id) => id.trim()).filter(Boolean)));
    const functionId = normalizedFunctionIds[0] ?? "dynamic-scope";
    if (!normalizedFunctionIds.length) {
      return {
        functionId,
        from,
        to,
        runs: 0,
        completed: 0,
        failures: 0,
        userFacingFailures: 0,
        nonUserFacingFailures: 0,
        failureCategories: emptyFunctionFailureCategories(),
        versions: []
      };
    }
    const tenant = platformTenantScope(filters);
    const params: unknown[] = [
      tenant.organizationId,
      tenant.spaceId,
      namespace,
      LOGIC_RUN_EXECUTION_KIND,
      normalizedFunctionIds,
      from,
      to
    ];
    const where = [
      "organization_id = $1",
      "space_id = $2",
      "namespace = $3",
      "kind_id = $4",
      "metadata ->> 'functionId' = any($5::text[])",
      "started_at >= $6::timestamptz",
      "started_at <= $7::timestamptz"
    ];
    if (filters.projectId) {
      params.push(filters.projectId);
      where.push(`project_id = $${params.length}`);
    }
    if (filters.resourceId) {
      params.push(filters.resourceId);
      where.push(`resource_id = $${params.length}`);
    }
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `with matching as (
         select status, started_at, finished_at, body,
                coalesce(nullif(body ->> 'functionVersion', ''), 'unknown') as function_version,
                exists (
                  select 1
                  from jsonb_array_elements(coalesce(body -> 'problems', '[]'::jsonb)) problem
                  where problem ->> 'severity' = 'error' and problem ->> 'audience' = 'user'
                ) as user_facing_failure,
                case
                  when status <> 'failed' then null
                  when exists (
                    select 1 from jsonb_array_elements(coalesce(body -> 'problems', '[]'::jsonb)) problem
                    where problem ->> 'severity' = 'error' and problem ->> 'audience' = 'user'
                  ) then 'user_facing_error'
                  when body::text ~* 'consistent_snapshot|snapshot_consistency' then 'consistent_snapshot_error'
                  when body::text ~* 'deployment|replica|artifact_unavailable' then 'deployment_error'
                  when body::text ~* 'structured_error|functions_result_error' then 'structured_error'
                  when body::text ~* 'undeclared_object|object_type_not_declared' then 'undeclared_object_types_edited_error'
                  when body::text ~* 'data_loading_not_allowed|ontology_read_not_allowed' then 'data_loading_not_allowed_error'
                  when body::text ~* 'invalid_output|output_type|output_validation' then 'invalid_output_error'
                  when body::text ~* 'invalid_input|input_type|required_input|input_validation' then 'invalid_inputs_error'
                  when body::text ~* 'resource_limit|limit_exceeded|out_of_memory|timeout|too_large' then 'resource_limit_exceeded'
                  else 'runtime_failure'
                end as failure_category
         from platform_execution_records
         where ${where.join(" and ")}
       ),
       grouped as (
         select function_version,
                count(*)::integer as runs,
                count(*) filter (where status = 'failed')::integer as failures,
                count(*) filter (where status = 'failed' and user_facing_failure)::integer as user_facing_failures,
                jsonb_build_object(
                  'runtime_failure', count(*) filter (where failure_category = 'runtime_failure'),
                  'resource_limit_exceeded', count(*) filter (where failure_category = 'resource_limit_exceeded'),
                  'user_facing_error', count(*) filter (where failure_category = 'user_facing_error'),
                  'invalid_inputs_error', count(*) filter (where failure_category = 'invalid_inputs_error'),
                  'invalid_output_error', count(*) filter (where failure_category = 'invalid_output_error'),
                  'data_loading_not_allowed_error', count(*) filter (where failure_category = 'data_loading_not_allowed_error'),
                  'undeclared_object_types_edited_error', count(*) filter (where failure_category = 'undeclared_object_types_edited_error'),
                  'structured_error', count(*) filter (where failure_category = 'structured_error'),
                  'deployment_error', count(*) filter (where failure_category = 'deployment_error'),
                  'consistent_snapshot_error', count(*) filter (where failure_category = 'consistent_snapshot_error')
                ) as failure_categories,
                percentile_cont(0.95) within group (
                  order by extract(epoch from (finished_at - started_at)) * 1000
                ) filter (where finished_at is not null) as duration_p95_ms
         from matching
         group by function_version
       ),
       daily as (
         select function_version,
                to_char(started_at at time zone 'UTC', 'YYYY-MM-DD') as date,
                count(*)::integer as runs,
                count(*) filter (where status = 'completed')::integer as completed,
                count(*) filter (where status = 'failed')::integer as failures,
                percentile_cont(0.95) within group (
                  order by extract(epoch from (finished_at - started_at)) * 1000
                ) filter (where finished_at is not null) as duration_p95_ms
         from matching
         group by function_version, to_char(started_at at time zone 'UTC', 'YYYY-MM-DD')
       ),
       daily_total as (
         select to_char(started_at at time zone 'UTC', 'YYYY-MM-DD') as date,
                count(*)::integer as runs,
                count(*) filter (where status = 'completed')::integer as completed,
                count(*) filter (where status = 'failed')::integer as failures,
                percentile_cont(0.95) within group (
                  order by extract(epoch from (finished_at - started_at)) * 1000
                ) filter (where finished_at is not null) as duration_p95_ms
         from matching
         group by to_char(started_at at time zone 'UTC', 'YYYY-MM-DD')
       )
       select
         (select count(*)::integer from matching) as runs,
         (select count(*) filter (where status = 'completed')::integer from matching) as completed,
         (select count(*) filter (where status = 'failed')::integer from matching) as failures,
         (select count(*) filter (where status = 'failed' and user_facing_failure)::integer from matching) as user_facing_failures,
         (select jsonb_build_object(
            'runtime_failure', count(*) filter (where failure_category = 'runtime_failure'),
            'resource_limit_exceeded', count(*) filter (where failure_category = 'resource_limit_exceeded'),
            'user_facing_error', count(*) filter (where failure_category = 'user_facing_error'),
            'invalid_inputs_error', count(*) filter (where failure_category = 'invalid_inputs_error'),
            'invalid_output_error', count(*) filter (where failure_category = 'invalid_output_error'),
            'data_loading_not_allowed_error', count(*) filter (where failure_category = 'data_loading_not_allowed_error'),
            'undeclared_object_types_edited_error', count(*) filter (where failure_category = 'undeclared_object_types_edited_error'),
            'structured_error', count(*) filter (where failure_category = 'structured_error'),
            'deployment_error', count(*) filter (where failure_category = 'deployment_error'),
            'consistent_snapshot_error', count(*) filter (where failure_category = 'consistent_snapshot_error')
          ) from matching) as failure_categories,
         (select percentile_cont(0.95) within group (
            order by extract(epoch from (finished_at - started_at)) * 1000
          ) filter (where finished_at is not null) from matching) as duration_p95_ms,
         (select max(started_at) from matching) as last_run_at,
         coalesce((
           select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
             'version', function_version,
             'runs', runs,
             'failures', failures,
             'userFacingFailures', user_facing_failures,
             'nonUserFacingFailures', failures - user_facing_failures,
             'failureCategories', failure_categories,
             'durationP95Ms', round(duration_p95_ms),
             'daily', (
               select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
                 'date', daily.date,
                 'runs', daily.runs,
                 'completed', daily.completed,
                 'failures', daily.failures,
                 'durationP95Ms', round(daily.duration_p95_ms)
               )) order by daily.date), '[]'::jsonb)
               from daily
               where daily.function_version = grouped.function_version
             )
           )) order by function_version desc)
           from grouped
         ), '[]'::jsonb) as versions,
         coalesce((
           select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
             'date', date,
             'runs', runs,
             'completed', completed,
             'failures', failures,
             'durationP95Ms', round(duration_p95_ms)
           )) order by date)
           from daily_total
         ), '[]'::jsonb) as daily`,
      params
    );
    const row = result.rows[0] ?? {};
    const failures = Number(row.failures ?? 0);
    const userFacingFailures = Number(row.user_facing_failures ?? 0);
    return {
      functionId,
      from,
      to,
      runs: Number(row.runs ?? 0),
      completed: Number(row.completed ?? 0),
      failures,
      userFacingFailures,
      nonUserFacingFailures: failures - userFacingFailures,
      failureCategories: (row.failure_categories ?? emptyFunctionFailureCategories()) as
        NonNullable<LogicFunctionMonitoringSummary["failureCategories"]>,
      daily: (row.daily ?? []) as NonNullable<LogicFunctionMonitoringSummary["daily"]>,
      ...(row.duration_p95_ms !== null && row.duration_p95_ms !== undefined
        ? { durationP95Ms: Math.round(Number(row.duration_p95_ms)) }
        : {}),
      ...(row.last_run_at ? { lastRunAt: iso(row.last_run_at) } : {}),
      versions: (row.versions ?? []) as LogicFunctionMonitoringSummary["versions"]
    };
  }

  async getEvalRun(
    namespace: string,
    evalRunId: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<LogicEvalRunRecord | null> {
    const execution = await this.executions.getExecution<LogicEvalRunRecord>(
      namespace,
      logicEvalRunExecutionId(evalRunId),
      tenantScope
    );
    return execution?.kindId === LOGIC_EVAL_RUN_EXECUTION_KIND ? execution.body : null;
  }

  async listEvalRuns(
    namespace: string,
    limit = 20,
    filters: PlatformLogicDraftListFilters = {}
  ): Promise<LogicEvalRunRecord[]> {
    await this.ready();
    const bounded = boundedLimit(limit, 20, 500);
    const tenant = platformTenantScope(filters);
    const params: unknown[] = [
      tenant.organizationId,
      tenant.spaceId,
      namespace,
      LOGIC_EVAL_RUN_EXECUTION_KIND
    ];
    const where = [
      "organization_id = $1",
      "space_id = $2",
      "namespace = $3",
      "kind_id = $4"
    ];
    if (filters.projectId) {
      params.push(filters.projectId);
      where.push(`project_id = $${params.length}`);
    }
    if (filters.resourceId) {
      params.push(filters.resourceId);
      where.push(`resource_id = $${params.length}`);
    }
    if (filters.actorId) {
      params.push(filters.actorId);
      where.push(`(
        (
          body->>'executionScope' = 'project_scoped'
          and body->'executionPrincipal'->>'kind' = 'project'
          and nullif(body->'executionPrincipal'->>'projectId', '') is not null
        )
        or (
          coalesce(body->>'executionScope', 'user_scoped') = 'user_scoped'
          and body->>'actor' = $${params.length}
        )
      )`);
    }
    params.push(bounded);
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
    return result.rows.map((row) => row.body as LogicEvalRunRecord);
  }

  async summarizeRunHistory(
    namespace: string,
    filters: PlatformLogicDraftListFilters = {},
    pending: PlatformLogicRunHistorySummaryPending = {}
  ): Promise<PlatformLogicRunHistorySummary> {
    await this.ready();
    return summarizePostgresLogicRunHistory({
      pool: this.pool,
      namespace,
      filters,
      pending
    });
  }

  async getEvalComparison(
    namespace: string,
    comparisonId: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<LogicEvalRunComparisonRecord | null> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload
       from platform_logic_eval_comparisons
       where organization_id = $1 and space_id = $2 and namespace = $3 and comparison_id = $4`,
      [tenant.organizationId, tenant.spaceId, namespace, comparisonId]
    );
    return (result.rows[0]?.payload as LogicEvalRunComparisonRecord | undefined) ?? null;
  }

  async listEvalComparisons(
    namespace: string,
    limit = 20,
    tenantScope: PlatformTenantScope = {}
  ): Promise<LogicEvalRunComparisonRecord[]> {
    await this.ready();
    const bounded = boundedLimit(limit, 20, 500);
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload
       from platform_logic_eval_comparisons
       where organization_id = $1 and space_id = $2 and namespace = $3
       order by generated_at desc, comparison_id desc
       limit $4`,
      [tenant.organizationId, tenant.spaceId, namespace, bounded]
    );
    return result.rows.map((row) => row.payload as LogicEvalRunComparisonRecord);
  }
}
