import pg from 'pg';
import type {
  DataConnectionOperationRecord,
  DataConnectionMirroredDatasetRowEventRecord,
  DataConnectionMirroredDatasetRowRecord,
  DataConnectionMirrorSchemaReviewRecord,
  DataConnectionMirrorSchemaSnapshotRecord,
  DataConnectionSourceMirrorCheckpointRecord,
  DataConnectionSourceMirrorAlertEventRecord,
  DataConnectionSourceMirrorAlertNotificationRecord,
  DataConnectionSourceMirrorAlertRecord,
  DataConnectionSourceMirrorAlertSubscriptionRecord,
  DataConnectionSourceAccessRecord,
  DataConnectionSourceMirrorGovernanceSummary,
  DataConnectionSourceMirrorHealthSummary,
  DataConnectionSourceMirrorRecord,
  DataConnectionSourceMirrorRunRecord,
  DataConnectionSyncScheduleRecord,
  DataConnectionSyncRunRecord,
  DataConnectionSyncSnapshot,
  DataConnectionWriteBackProposalRecord
} from '#shared/data-connection';
import type {
  DataConnectionAuditPersistence,
  DataConnectionMirrorSchemaReviewPage,
  DataConnectionMirrorSchemaReviewPageOptions,
  DataConnectionMirrorSchemaReviewSummary,
  DataConnectionMirrorSchemaReviewFilters,
  DataConnectionMirrorSchemaReviewUpsertOperation,
  DataConnectionMirrorSchemaSnapshotPage,
  DataConnectionMirrorSchemaSnapshotPageOptions,
  DataConnectionMirrorSchemaSnapshotFilters,
  DataConnectionMirrorSchemaSnapshotUpsertOperation,
  DataConnectionOperationPage,
  DataConnectionOperationPageOptions,
  DataConnectionOperationUpsertOperation,
  DataConnectionSourceMirrorCheckpointPage,
  DataConnectionSourceMirrorCheckpointPageOptions,
  DataConnectionSourceMirrorCheckpointFilters,
  DataConnectionSourceMirrorCheckpointCursorResolution,
  DataConnectionSourceMirrorCheckpointCursorResolutionOptions,
  DataConnectionSourceMirrorAlertFilters,
  DataConnectionSourceMirrorCheckpointUpsertOperation,
  DataConnectionSourceMirrorPage,
  DataConnectionSourceMirrorPageOptions,
  DataConnectionSourceMirrorFilters,
  DataConnectionSourceMirrorGovernanceFilters,
  DataConnectionSourceMirrorHealthFilters,
  DataConnectionSourceMirrorRunFilters,
  DataConnectionSourceMirrorRunPage,
  DataConnectionSourceMirrorRunPageOptions,
  DataConnectionSourceMirrorRunSummary,
  DataConnectionSourceMirrorRunUpsertOperation,
  DataConnectionSourceMirrorUpsertOperation,
  DataConnectionSyncSchedulePage,
  DataConnectionSyncSchedulePageOptions,
  DataConnectionSyncScheduleHealthSummary,
  DataConnectionSyncScheduleHealthSummaryOptions,
  DataConnectionSyncScheduleSummary,
  DataConnectionSyncScheduleSummaryOptions,
  DataConnectionSyncScheduleUpsertOperation,
  DataConnectionSyncRunPage,
  DataConnectionSyncRunPageOptions,
  DataConnectionSyncSnapshotFilters,
  DataConnectionSyncSnapshotPage,
  DataConnectionSyncSnapshotPageOptions,
  DataConnectionSyncSnapshotUpsertOperation,
  DataConnectionSyncRunUpsertOperation,
  DataConnectionWriteBackProposalPage,
  DataConnectionWriteBackProposalPageOptions,
  DataConnectionWriteBackProposalCandidateOptions,
  DataConnectionWriteBackProposalSummaryOptions,
  DataConnectionWriteBackProposalUpsertOperation
} from '../../platform_persistence_extensions.js';
import type {
  DataConnectionMirroredDatasetRowCursor,
  DataConnectionMirroredDatasetRowEventFilters,
  DataConnectionMirroredDatasetRowFilters,
  DataConnectionMirroredDatasetRowPage,
  DataConnectionMirroredDatasetRowPageOptions,
  DataConnectionMirrorDatasetPersistence
} from '../../platform_persistence_extensions.js';
import type { DataConnectionProjectScope } from '../../platform_persistence_extensions.js';
import { platformTenantScope, type PlatformTenantScope } from '../../../../platform/tenancy/platform_tenant_scope.js';
import { projectAccessIsElevated } from '../../../../platform/projects/access/platform_project_access_elevation.js';
import { boundedLimit, iso, preciseCursorTimestampSql } from '../platform_persistence_postgres_model.js';
import { serializedPostgresJsonbValue } from '../platform_persistence_postgres_jsonb_batches.js';
import {
  queryPostgresTenant,
  setPostgresTenantContext
} from '../platform_persistence_postgres_tenant.js';
import {
  DATA_CONNECTION_OPERATION_EXECUTION_KIND,
  DATA_CONNECTION_SOURCE_MIRROR_RUN_EXECUTION_KIND,
  DATA_CONNECTION_SYNC_RUN_EXECUTION_KIND,
  DATA_CONNECTION_SYNC_SNAPSHOT_EXECUTION_KIND,
  dataConnectionOperationExecutionId,
  dataConnectionSourceMirrorRunExecutionId,
  dataConnectionSyncRunExecutionId,
  dataConnectionSyncSnapshotExecutionId
} from './platform_persistence_postgres_data_connection_executions.js';
import {
  listPostgresDataConnectionWriteBackProposalCandidates,
  summarizePostgresDataConnectionWriteBackProposals
} from './platform_persistence_postgres_data_connection_writeback_reads.js';
import { listPostgresDataConnectionBackgroundScopesPage } from './platform_persistence_postgres_data_connection_background_scopes.js';

export class PostgresDataConnectionAuditPersistence implements DataConnectionAuditPersistence {
  constructor(
    private readonly pool: pg.Pool,
    private readonly ready: () => Promise<void>
  ) {}

  readonly listBackgroundScopesPage: NonNullable<DataConnectionAuditPersistence['listBackgroundScopesPage']> = async (namespace, kind, options) => {
    await this.ready();
    return listPostgresDataConnectionBackgroundScopesPage(this.pool, namespace, kind, options);
  };

  async listSourceAccesses(
    namespace: string,
    limit: number,
    filters: DataConnectionProjectScope & { actor: string; projectId: string }
  ): Promise<DataConnectionSourceAccessRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(filters);
    const result = await queryPostgresTenant<{
      project_id: string;
      source_id: string;
      actor: string;
      last_viewed_at: string | Date;
    }>(
      this.pool,
      tenant,
      `select project_id, source_id, actor, last_viewed_at
       from platform_data_connection_source_accesses
       where organization_id = $1
         and space_id = $2
         and namespace = $3
         and project_id = $4
         and actor = $5
       order by last_viewed_at desc, source_id desc
       limit $6`,
      [tenant.organizationId, tenant.spaceId, namespace, filters.projectId, filters.actor, boundedLimit(limit, 12, 100)]
    );
    return result.rows.map((row) => ({
      projectId: row.project_id,
      sourceId: row.source_id,
      actor: row.actor,
      lastViewedAt: iso(row.last_viewed_at)
    }));
  }

  async upsertSourceAccess(
    namespace: string,
    access: DataConnectionSourceAccessRecord,
    scope: PlatformTenantScope = {}
  ): Promise<void> {
    await this.ready();
    const tenant = platformTenantScope(scope);
    await queryPostgresTenant(
      this.pool,
      tenant,
      `insert into platform_data_connection_source_accesses
        (organization_id, space_id, namespace, project_id, actor, source_id, last_viewed_at)
       values ($1, $2, $3, $4, $5, $6, $7::timestamptz)
       on conflict (organization_id, space_id, namespace, project_id, actor, source_id)
       do update set last_viewed_at = excluded.last_viewed_at`,
      [
        tenant.organizationId,
        tenant.spaceId,
        namespace,
        access.projectId,
        access.actor,
        access.sourceId,
        access.lastViewedAt
      ]
    );
  }

  async getWriteBackProposal(
    namespace: string,
    proposalId: string,
    filters: DataConnectionProjectScope = {}
  ): Promise<DataConnectionWriteBackProposalRecord | null> {
    await this.ready();
    const tenant = platformTenantScope(filters);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace, proposalId];
    const where = [
      "organization_id = $1",
      "space_id = $2",
      "namespace = $3",
      "proposal_id = $4"
    ];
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
    const result = await queryPostgresTenant<{ payload: DataConnectionWriteBackProposalRecord }>(
      this.pool,
      tenant,
      `select payload
       from platform_data_connection_writeback_proposals
       where ${where.join(" and ")}
       limit 1`,
      params
    );
    return result.rows[0]?.payload ?? null;
  }

  async listWriteBackProposalsPage(
    namespace: string,
    options: DataConnectionWriteBackProposalPageOptions = {}
  ): Promise<DataConnectionWriteBackProposalPage> {
    await this.ready();
    const tenant = platformTenantScope(options);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    appendDataConnectionProjectFilters(where, params, options);
    if (options.cursor) {
      const createdAtParam = params.push(options.cursor.createdAt);
      const proposalIdParam = params.push(options.cursor.proposalId);
      where.push(`(
        created_at < $${createdAtParam}::timestamptz
        or (created_at = $${createdAtParam}::timestamptz and proposal_id < $${proposalIdParam})
      )`);
    }
    const limit = boundedLimit(options.limit ?? 100, 30, 500);
    params.push(limit + 1);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload, created_at, proposal_id, ${preciseCursorTimestampSql("created_at")}
       from platform_data_connection_writeback_proposals
       where ${where.join(" and ")}
       order by created_at desc, proposal_id desc
       limit $${params.length}`,
      params
    );
    const rows = result.rows.slice(0, limit);
    const last = result.rows.length > limit ? rows.at(-1) : undefined;
    return {
      proposals: rows.map((row) => row.payload as DataConnectionWriteBackProposalRecord),
      ...(last ? { nextCursor: { createdAt: last.cursor_timestamp ?? iso(last.created_at), proposalId: String(last.proposal_id) } } : {})
    };
  }

  async summarizeWriteBackProposals(
    namespace: string,
    options: DataConnectionWriteBackProposalSummaryOptions
  ) {
    await this.ready();
    return summarizePostgresDataConnectionWriteBackProposals(this.pool, namespace, options);
  }

  async listWriteBackProposalCandidates(
    namespace: string,
    options: DataConnectionWriteBackProposalCandidateOptions
  ): Promise<DataConnectionWriteBackProposalRecord[]> {
    await this.ready();
    return listPostgresDataConnectionWriteBackProposalCandidates(this.pool, namespace, options);
  }

  async listOperationsPage(
    namespace: string,
    options: DataConnectionOperationPageOptions = {}
  ): Promise<DataConnectionOperationPage> {
    await this.ready();
    const tenant = platformTenantScope(options);
    const params: unknown[] = [
      tenant.organizationId,
      tenant.spaceId,
      namespace,
      DATA_CONNECTION_OPERATION_EXECUTION_KIND
    ];
    const where = [
      "organization_id = $1",
      "space_id = $2",
      "namespace = $3",
      "kind_id = $4",
      "finished_at is not null"
    ];
    appendDataConnectionExecutionProjectFilters(where, params, options, {
      operationType: options.operationType
    });
    if (options.cursor) {
      params.push(options.cursor.finishedAt, dataConnectionOperationExecutionId(options.cursor.operationId));
      const finishedAtParam = params.length - 1;
      const executionIdParam = params.length;
      where.push(`(
        finished_at < $${finishedAtParam}::timestamptz
        or (finished_at = $${finishedAtParam}::timestamptz and execution_id < $${executionIdParam})
      )`);
    }
    const limit = boundedLimit(options.limit ?? 100, 30, 500);
    params.push(limit + 1);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select body, finished_at, execution_id, ${preciseCursorTimestampSql("finished_at")}
       from platform_execution_records
       where ${where.join(" and ")}
       order by finished_at desc, execution_id desc
       limit $${params.length}`,
      params
    );
    const rows = result.rows.slice(0, limit);
    const last = result.rows.length > limit ? rows.at(-1) : undefined;
    const lastRecord = last?.body as DataConnectionOperationRecord | undefined;
    return {
      operations: rows.map((row) => row.body as DataConnectionOperationRecord),
      ...(last && lastRecord
        ? { nextCursor: { finishedAt: last.cursor_timestamp ?? iso(last.finished_at), operationId: lastRecord.operationId } }
        : {})
    };
  }

  async listSyncRunsPage(
    namespace: string,
    options: DataConnectionSyncRunPageOptions = {}
  ): Promise<DataConnectionSyncRunPage> {
    await this.ready();
    const tenant = platformTenantScope(options);
    const params: unknown[] = [
      tenant.organizationId,
      tenant.spaceId,
      namespace,
      DATA_CONNECTION_SYNC_RUN_EXECUTION_KIND
    ];
    const where = [
      "organization_id = $1",
      "space_id = $2",
      "namespace = $3",
      "kind_id = $4"
    ];
    appendDataConnectionExecutionProjectFilters(where, params, options, {
      sourceId: options.sourceId
    });
    appendDataConnectionArtifactBranchFilter(where, params, options);
    if (options.syncId) {
      params.push(options.syncId);
      where.push(`correlation_id = $${params.length}`);
    }
    if (options.cursor) {
      params.push(options.cursor.startedAt, dataConnectionSyncRunExecutionId(options.cursor.runId));
      const startedAtParam = params.length - 1;
      const executionIdParam = params.length;
      where.push(`(
        started_at < $${startedAtParam}::timestamptz
        or (started_at = $${startedAtParam}::timestamptz and execution_id < $${executionIdParam})
      )`);
    }
    const limit = boundedLimit(options.limit ?? 100, 30, 500);
    params.push(limit + 1);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select body, started_at, execution_id, ${preciseCursorTimestampSql("started_at")}
       from platform_execution_records
       where ${where.join(" and ")}
       order by started_at desc, execution_id desc
       limit $${params.length}`,
      params
    );
    const rows = result.rows.slice(0, limit);
    const last = result.rows.length > limit ? rows.at(-1) : undefined;
    const lastRecord = last?.body as DataConnectionSyncRunRecord | undefined;
    return {
      runs: rows.map((row) => row.body as DataConnectionSyncRunRecord),
      ...(last && lastRecord
        ? { nextCursor: { startedAt: last.cursor_timestamp ?? iso(last.started_at), runId: lastRecord.runId } }
        : {})
    };
  }

  async listSyncSnapshotsPage(
    namespace: string,
    options: DataConnectionSyncSnapshotPageOptions = {}
  ): Promise<DataConnectionSyncSnapshotPage> {
    await this.ready();
    const tenant = platformTenantScope(options);
    const params: unknown[] = [
      tenant.organizationId,
      tenant.spaceId,
      namespace,
      DATA_CONNECTION_SYNC_SNAPSHOT_EXECUTION_KIND
    ];
    const where = [
      "organization_id = $1",
      "space_id = $2",
      "namespace = $3",
      "kind_id = $4",
      "finished_at is not null"
    ];
    appendDataConnectionExecutionProjectFilters(where, params, options, {
      sourceId: options.sourceId
    });
    appendDataConnectionArtifactBranchFilter(where, params, options);
    if (options.snapshotId) {
      params.push(dataConnectionSyncSnapshotExecutionId(options.snapshotId));
      where.push(`execution_id = $${params.length}`);
    }
    if (options.syncId) {
      params.push(options.syncId);
      where.push(`correlation_id = $${params.length}`);
    }
    if (options.cursor) {
      params.push(options.cursor.finishedAt, dataConnectionSyncSnapshotExecutionId(options.cursor.snapshotId));
      const finishedAtParam = params.length - 1;
      const executionIdParam = params.length;
      where.push(`(
        finished_at < $${finishedAtParam}::timestamptz
        or (finished_at = $${finishedAtParam}::timestamptz and execution_id < $${executionIdParam})
      )`);
    }
    const limit = boundedLimit(options.limit ?? 100, 30, 500);
    params.push(limit + 1);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select body, finished_at, execution_id, ${preciseCursorTimestampSql("finished_at")}
       from platform_execution_records
       where ${where.join(" and ")}
       order by finished_at desc, execution_id desc
       limit $${params.length}`,
      params
    );
    const pageRows = result.rows;
    const hasMore = pageRows.length > limit;
    const rows = pageRows.slice(0, limit);
    const last = hasMore ? rows.at(-1) : undefined;
    const lastRecord = last?.body as DataConnectionSyncSnapshot | undefined;
    return {
      total: pageRows.length,
      totalMode: options.cursor || hasMore ? "lower_bound" : "exact",
      snapshots: rows.map((row) => row.body as DataConnectionSyncSnapshot),
      ...(last && lastRecord
        ? { nextCursor: { finishedAt: last.cursor_timestamp ?? iso(last.finished_at), snapshotId: lastRecord.snapshotId } }
        : {})
    };
  }

  async listSyncSchedulesPage(
    namespace: string,
    options: DataConnectionSyncSchedulePageOptions = {}
  ): Promise<DataConnectionSyncSchedulePage> {
    await this.ready();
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
    if (options.resourceType) {
      params.push(options.resourceType);
      where.push(`resource_type = $${params.length}`);
    }
    if (options.sourceId) {
      params.push(options.sourceId);
      where.push(`source_id = $${params.length}`);
    }
    if (options.syncId) {
      params.push(options.syncId);
      where.push(`sync_id = $${params.length}`);
    }
    if (options.status) {
      params.push(options.status);
      where.push(`status = $${params.length}`);
    }
    if (options.dueAtOrBefore) {
      params.push(options.dueAtOrBefore);
      where.push(`next_run_at <= $${params.length}::timestamptz`);
    }
    if (options.cursor) {
      params.push(options.cursor.nextRunAt, options.cursor.scheduleId);
      const nextRunAtParam = params.length - 1;
      const scheduleIdParam = params.length;
      where.push(`(
        next_run_at > $${nextRunAtParam}::timestamptz
        or (next_run_at = $${nextRunAtParam}::timestamptz and schedule_id > $${scheduleIdParam})
      )`);
    }
    const limit = boundedLimit(options.limit ?? 100, 30, 500);
    params.push(limit + 1);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload, next_run_at, schedule_id, ${preciseCursorTimestampSql("next_run_at")}
       from platform_data_connection_sync_schedules
       where ${where.join(" and ")}
       order by next_run_at asc, schedule_id asc
       limit $${params.length}`,
      params
    );
    const rows = result.rows.slice(0, limit);
    const last = result.rows.length > limit ? rows.at(-1) : undefined;
    return {
      schedules: rows.map((row) => row.payload as DataConnectionSyncScheduleRecord),
      ...(last ? { nextCursor: { nextRunAt: last.cursor_timestamp ?? iso(last.next_run_at), scheduleId: String(last.schedule_id) } } : {})
    };
  }

  async summarizeSyncSchedules(
    namespace: string,
    options: DataConnectionSyncScheduleSummaryOptions
  ): Promise<DataConnectionSyncScheduleSummary> {
    await this.ready();
    const tenant = platformTenantScope(options);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    appendDataConnectionProjectFilters(where, params, options);
    appendDataConnectionSecurityAccessFilter(where, params, options, "payload");
    const dueAtParam = params.push(options.dueAtOrBefore);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select count(*)::bigint as total,
              count(*) filter (where status = 'active')::bigint as active,
              count(*) filter (where status = 'paused')::bigint as paused,
              count(*) filter (where status = 'blocked')::bigint as blocked,
              count(*) filter (
                where status = 'active' and next_run_at <= $${dueAtParam}::timestamptz
              )::bigint as due,
              min(next_run_at) filter (where status = 'active') as next_run_at
       from platform_data_connection_sync_schedules
       where ${where.join(" and ")}`,
      params
    );
    const row = result.rows[0] ?? {};
    return {
      total: postgresSummaryInteger(row.total, "sync schedule total"),
      active: postgresSummaryInteger(row.active, "active sync schedules"),
      paused: postgresSummaryInteger(row.paused, "paused sync schedules"),
      blocked: postgresSummaryInteger(row.blocked, "blocked sync schedules"),
      due: postgresSummaryInteger(row.due, "due sync schedules"),
      ...timestampField("nextRunAt", row.next_run_at)
    };
  }

  async summarizeSyncScheduleHealth(
    namespace: string,
    options: DataConnectionSyncScheduleHealthSummaryOptions
  ): Promise<DataConnectionSyncScheduleHealthSummary> {
    await this.ready();
    const tenant = platformTenantScope(options);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    appendDataConnectionProjectFilters(where, params, options);
    appendDataConnectionSecurityAccessFilter(where, params, options, "payload");
    if (options.sourceId) {
      params.push(options.sourceId);
      where.push(`source_id = $${params.length}`);
    }
    if (options.authorizedSourceIds) {
      params.push(Array.from(new Set(options.authorizedSourceIds)));
      where.push(`source_id = any($${params.length}::text[])`);
    }
    const dueAtParam = params.push(options.dueAtOrBefore);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select count(*)::bigint as total,
              count(*) filter (where status = 'active')::bigint as active,
              count(*) filter (where status = 'paused')::bigint as paused,
              count(*) filter (where status = 'blocked')::bigint as blocked,
              count(*) filter (
                where status = 'active' and next_run_at <= $${dueAtParam}::timestamptz
              )::bigint as due,
              coalesce(max(
                case when jsonb_typeof(payload->'consecutiveFailures') = 'number'
                  then (payload->>'consecutiveFailures')::numeric else 0 end
              ), 0) as max_consecutive_failures,
              max(last_run_at) as latest_run_at,
              max(nullif(payload->>'lastFailureAt', '')) as latest_failure_at
       from platform_data_connection_sync_schedules
       where ${where.join(" and ")}`,
      params
    );
    const row = result.rows[0] ?? {};
    return {
      total: postgresSummaryInteger(row.total, "source mirror sync schedule total"),
      active: postgresSummaryInteger(row.active, "active source mirror sync schedules"),
      paused: postgresSummaryInteger(row.paused, "paused source mirror sync schedules"),
      blocked: postgresSummaryInteger(row.blocked, "blocked source mirror sync schedules"),
      due: postgresSummaryInteger(row.due, "due source mirror sync schedules"),
      maxConsecutiveFailures: postgresSummaryInteger(row.max_consecutive_failures, "source mirror schedule failures"),
      ...timestampField("latestRunAt", row.latest_run_at),
      ...timestampField("latestFailureAt", row.latest_failure_at)
    };
  }

  async getSyncSchedule(
    namespace: string,
    scheduleId: string,
    filters: DataConnectionProjectScope = {}
  ): Promise<DataConnectionSyncScheduleRecord | null> {
    await this.ready();
    const tenant = platformTenantScope(filters);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace, scheduleId];
    const where = [
      "organization_id = $1",
      "space_id = $2",
      "namespace = $3",
      "schedule_id = $4"
    ];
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
    const result = await queryPostgresTenant<{ payload: DataConnectionSyncScheduleRecord }>(
      this.pool,
      tenant,
      `select payload
       from platform_data_connection_sync_schedules
       where ${where.join(" and ")}
       limit 1`,
      params
    );
    return result.rows[0]?.payload ?? null;
  }

  async listSourceMirrors(
    namespace: string,
    limit = 30,
    filters: DataConnectionSourceMirrorFilters = {}
  ): Promise<DataConnectionSourceMirrorRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(filters);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    appendSourceMirrorFilters(where, params, filters);
    params.push(boundedLimit(limit, 30, 500));
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload
       from platform_data_connection_source_mirrors
       where ${where.join(" and ")}
       order by updated_at desc, mirror_id asc
       limit $${params.length}`,
      params
    );
    return result.rows.map((row) => row.payload as DataConnectionSourceMirrorRecord);
  }

  async listSourceMirrorsPage(
    namespace: string,
    options: DataConnectionSourceMirrorPageOptions = {}
  ): Promise<DataConnectionSourceMirrorPage> {
    await this.ready();
    const tenant = platformTenantScope(options);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    appendSourceMirrorFilters(where, params, options);
    if (options.cursor) {
      const updatedAtParam = params.push(options.cursor.updatedAt);
      const mirrorIdParam = params.push(options.cursor.mirrorId);
      where.push(`(
        updated_at < $${updatedAtParam}::timestamptz
        or (updated_at = $${updatedAtParam}::timestamptz and mirror_id > $${mirrorIdParam})
      )`);
    }
    const limit = boundedLimit(options.limit ?? 100, 30, 500);
    params.push(limit + 1);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload, updated_at, mirror_id, ${preciseCursorTimestampSql("updated_at")}
       from platform_data_connection_source_mirrors
       where ${where.join(" and ")}
       order by updated_at desc, mirror_id asc
       limit $${params.length}`,
      params
    );
    const rows = result.rows.slice(0, limit);
    const last = result.rows.length > limit ? rows.at(-1) : undefined;
    return {
      mirrors: rows.map((row) => row.payload as DataConnectionSourceMirrorRecord),
      ...(last ? { nextCursor: { updatedAt: last.cursor_timestamp ?? iso(last.updated_at), mirrorId: String(last.mirror_id) } } : {})
    };
  }

  async summarizeSourceMirrorHealth(
    namespace: string,
    filters: DataConnectionSourceMirrorHealthFilters = {}
  ): Promise<DataConnectionSourceMirrorHealthSummary> {
    await this.ready();
    requireSourceMirrorSummaryScope(filters, "health");
    const tenant = platformTenantScope(filters);
    const staleAfterSeconds = normalizedSourceMirrorStaleAfterSeconds(filters.staleAfterSeconds);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace, staleAfterSeconds];
    const mirrorWhere = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    const checkpointWhere = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    const reviewWhere = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    const scheduleWhere = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    appendSourceMirrorCommonFilters(mirrorWhere, params, filters);
    appendSourceMirrorCommonFilters(checkpointWhere, params, filters);
    appendMirrorSchemaReviewHealthFilters(reviewWhere, params, filters);
    appendDataConnectionSecurityAccessFilter(mirrorWhere, params, filters, "payload");
    appendDataConnectionSecurityAccessFilter(checkpointWhere, params, filters, "payload");
    appendDataConnectionSecurityAccessFilter(reviewWhere, params, filters, "payload");
    appendDataConnectionProjectFilters(scheduleWhere, params, filters);
    if (filters.sourceId) {
      params.push(filters.sourceId);
      scheduleWhere.push(`source_id = $${params.length}`);
    }
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `with authorized_sources as (
         select distinct source_id
         from platform_data_connection_source_mirrors
         where ${mirrorWhere.join(" and ")}
       )
       select *
       from (
         select count(*)::int as total_mirrors,
                count(*) filter (where status = 'healthy')::int as healthy_mirrors,
                count(*) filter (where status = 'running')::int as running_mirrors,
                count(*) filter (where status = 'lagging')::int as lagging_mirrors,
                count(*) filter (where status = 'failed')::int as failed_mirrors,
                count(*) filter (where status = 'paused')::int as paused_mirrors,
                count(*) filter (
                  where last_successful_run_at is null
                     or last_successful_run_at <= now() - ($4::int * interval '1 second')
                )::int as stale_mirrors,
                max(lag_seconds)::int as max_lag_seconds,
                max(last_successful_run_at) as latest_successful_run_at
         from platform_data_connection_source_mirrors
         where ${mirrorWhere.join(" and ")}
       ) mirrors
       cross join (
         select count(*)::int as checkpoint_total,
                count(*) filter (where status = 'ready')::int as checkpoint_ready,
                count(*) filter (where status = 'running')::int as checkpoint_running,
                count(*) filter (where status = 'replay_required')::int as checkpoint_replay_required,
                count(*) filter (where status = 'blocked')::int as checkpoint_blocked,
                count(*) filter (where status = 'paused')::int as checkpoint_paused,
                count(*) filter (
                  where status = 'replay_required'
                    and (next_run_at is null or next_run_at <= now())
                )::int as checkpoint_retry_due,
                count(*) filter (
                  where status = 'replay_required'
                    and next_run_at > now()
                )::int as checkpoint_retry_waiting,
                count(*) filter (where status = 'blocked')::int as checkpoint_circuit_open,
                count(*) filter (
                  where status = 'running'
                    and lease_expires_at is not null
                    and lease_expires_at > now()
                )::int as checkpoint_active_leases,
                count(*) filter (where
                  (
                    status = 'ready'
                    and next_run_at is not null
                    and next_run_at <= now()
                  )
                  or (
                    status = 'replay_required'
                    and (next_run_at is null or next_run_at <= now())
                  )
                  or (
                    status = 'running'
                    and lease_expires_at is not null
                    and lease_expires_at <= now()
                  )
                )::int as checkpoint_due,
                count(*) filter (
                  where status = 'running'
                    and lease_expires_at is not null
                    and lease_expires_at <= now()
                )::int as checkpoint_expired_leases,
                coalesce(max(consecutive_failures), 0)::int as checkpoint_max_consecutive_failures,
                max(last_successful_run_at) as checkpoint_latest_successful_run_at
         from platform_data_connection_source_mirror_checkpoints
         where ${checkpointWhere.join(" and ")}
       ) checkpoints
       cross join (
         select count(*) filter (where status = 'pending')::int as pending_schema_reviews,
                count(*) filter (where change_status = 'changed')::int as changed_schema_reviews,
                max(requested_at) filter (where status = 'pending') as latest_pending_schema_review_at
         from platform_data_connection_mirror_schema_reviews
         where ${reviewWhere.join(" and ")}
       ) reviews
       cross join (
         select count(*)::bigint as sync_schedule_total,
                count(*) filter (where status = 'active')::bigint as sync_schedule_active,
                count(*) filter (where status = 'paused')::bigint as sync_schedule_paused,
                count(*) filter (where status = 'blocked')::bigint as sync_schedule_blocked,
                count(*) filter (where status = 'active' and next_run_at <= now())::bigint as sync_schedule_due,
                coalesce(max(
                  case when jsonb_typeof(payload->'consecutiveFailures') = 'number'
                    then (payload->>'consecutiveFailures')::numeric else 0 end
                ), 0) as sync_schedule_max_consecutive_failures,
                max(last_run_at) as sync_schedule_latest_run_at,
                max(nullif(payload->>'lastFailureAt', '')) as sync_schedule_latest_failure_at
         from platform_data_connection_sync_schedules
         where ${scheduleWhere.join(" and ")}
           and source_id in (select source_id from authorized_sources)
       ) schedules`,
      params
    );
    return sourceMirrorHealthSummaryFromRow(result.rows[0] ?? {});
  }

  async summarizeSourceMirrorGovernance(
    namespace: string,
    filters: DataConnectionSourceMirrorGovernanceFilters = {}
  ): Promise<DataConnectionSourceMirrorGovernanceSummary> {
    await this.ready();
    requireSourceMirrorSummaryScope(filters, "governance");
    const tenant = platformTenantScope(filters);
    const staleAfterSeconds = normalizedSourceMirrorStaleAfterSeconds(filters.staleAfterSeconds);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace, staleAfterSeconds];
    const mirrorWhere = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    const checkpointWhere = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    const reviewWhere = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    const snapshotWhere = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    const scheduleWhere = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    appendSourceMirrorCommonFilters(mirrorWhere, params, filters);
    appendSourceMirrorCommonFilters(checkpointWhere, params, filters);
    appendMirrorSchemaReviewHealthFilters(reviewWhere, params, filters);
    appendSourceMirrorCommonFilters(snapshotWhere, params, filters);
    appendDataConnectionSecurityAccessFilter(mirrorWhere, params, filters, "payload");
    appendDataConnectionSecurityAccessFilter(checkpointWhere, params, filters, "payload");
    appendDataConnectionSecurityAccessFilter(reviewWhere, params, filters, "payload");
    appendDataConnectionSecurityAccessFilter(snapshotWhere, params, filters, "payload");
    appendDataConnectionProjectFilters(scheduleWhere, params, filters);
    if (filters.sourceId) {
      params.push(filters.sourceId);
      scheduleWhere.push(`source_id = $${params.length}`);
    }
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `with authorized_sources as (
         select distinct source_id
         from platform_data_connection_source_mirrors
         where ${mirrorWhere.join(" and ")}
       )
       select *
       from (
         select count(*)::int as total_mirrors,
                count(*) filter (where status = 'healthy')::int as healthy_mirrors,
                count(*) filter (where status = 'running')::int as running_mirrors,
                count(*) filter (where status = 'lagging')::int as lagging_mirrors,
                count(*) filter (where status = 'failed')::int as failed_mirrors,
                count(*) filter (where status = 'paused')::int as paused_mirrors,
                count(*) filter (
                  where last_successful_run_at is null
                     or last_successful_run_at <= now() - ($4::int * interval '1 second')
                )::int as stale_mirrors,
                max(lag_seconds)::int as max_lag_seconds,
                max(last_successful_run_at) as latest_successful_run_at
         from platform_data_connection_source_mirrors
         where ${mirrorWhere.join(" and ")}
       ) mirrors
       cross join (
         select count(*)::int as checkpoint_total,
                count(*) filter (where status = 'ready')::int as checkpoint_ready,
                count(*) filter (where status = 'running')::int as checkpoint_running,
                count(*) filter (where status = 'replay_required')::int as checkpoint_replay_required,
                count(*) filter (where status = 'blocked')::int as checkpoint_blocked,
                count(*) filter (where status = 'paused')::int as checkpoint_paused,
                count(*) filter (where
                  (
                    status = 'ready'
                    and next_run_at is not null
                    and next_run_at <= now()
                  )
                  or (
                    status = 'replay_required'
                    and (next_run_at is null or next_run_at <= now())
                  )
                  or (
                    status = 'running'
                    and lease_expires_at is not null
                    and lease_expires_at <= now()
                  )
                )::int as checkpoint_due,
                count(*) filter (
                  where status = 'running'
                    and lease_expires_at is not null
                    and lease_expires_at <= now()
                )::int as checkpoint_expired_leases,
                max(last_successful_run_at) as checkpoint_latest_successful_run_at
         from platform_data_connection_source_mirror_checkpoints
         where ${checkpointWhere.join(" and ")}
       ) checkpoints
       cross join (
         select count(*)::int as total_schema_reviews,
                count(*) filter (where status = 'pending')::int as pending_schema_reviews,
                count(*) filter (where status = 'approved')::int as approved_schema_reviews,
                count(*) filter (where status = 'rejected')::int as rejected_schema_reviews,
                count(*) filter (where status = 'superseded')::int as superseded_schema_reviews,
                count(*) filter (where change_status = 'changed')::int as changed_schema_reviews,
                max(requested_at) filter (where status = 'pending') as latest_pending_schema_review_at,
                max(decided_at) as latest_decided_schema_review_at
         from platform_data_connection_mirror_schema_reviews
         where ${reviewWhere.join(" and ")}
       ) reviews
       cross join (
         select count(*)::int as total_schema_snapshots,
                count(*) filter (where change_status = 'changed')::int as changed_schema_snapshots,
                count(*) filter (where change_status = 'unchanged')::int as unchanged_schema_snapshots,
                count(*) filter (where change_status = 'first_seen')::int as first_seen_schema_snapshots,
                coalesce(sum(artifact_count), 0)::int as schema_snapshot_artifact_count,
                coalesce(sum(field_count), 0)::int as schema_snapshot_field_count,
                max(recorded_at) as latest_schema_snapshot_recorded_at
         from platform_data_connection_mirror_schema_snapshots
         where ${snapshotWhere.join(" and ")}
       ) snapshots
       cross join (
         select count(*)::bigint as sync_schedule_total,
                count(*) filter (where status = 'active')::bigint as sync_schedule_active,
                count(*) filter (where status = 'paused')::bigint as sync_schedule_paused,
                count(*) filter (where status = 'blocked')::bigint as sync_schedule_blocked,
                count(*) filter (where status = 'active' and next_run_at <= now())::bigint as sync_schedule_due,
                coalesce(max(
                  case when jsonb_typeof(payload->'consecutiveFailures') = 'number'
                    then (payload->>'consecutiveFailures')::numeric else 0 end
                ), 0) as sync_schedule_max_consecutive_failures,
                max(last_run_at) as sync_schedule_latest_run_at,
                max(nullif(payload->>'lastFailureAt', '')) as sync_schedule_latest_failure_at
         from platform_data_connection_sync_schedules
         where ${scheduleWhere.join(" and ")}
           and source_id in (select source_id from authorized_sources)
       ) schedules`,
      params
    );
    return sourceMirrorGovernanceSummaryFromRow(result.rows[0] ?? {});
  }

  async getSourceMirror(
    namespace: string,
    mirrorId: string,
    filters: DataConnectionSourceMirrorFilters = {}
  ): Promise<DataConnectionSourceMirrorRecord | null> {
    await this.ready();
    const tenant = platformTenantScope(filters);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace, mirrorId];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3", "mirror_id = $4"];
    appendSourceMirrorFilters(where, params, filters);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload
       from platform_data_connection_source_mirrors
       where ${where.join(" and ")}
       limit 1`,
      params
    );
    return (result.rows[0]?.payload as DataConnectionSourceMirrorRecord | undefined) ?? null;
  }

  async listSourceMirrorRunsPage(
    namespace: string,
    options: DataConnectionSourceMirrorRunPageOptions = {}
  ): Promise<DataConnectionSourceMirrorRunPage> {
    await this.ready();
    const tenant = platformTenantScope(options);
    const params: unknown[] = [
      tenant.organizationId,
      tenant.spaceId,
      namespace,
      DATA_CONNECTION_SOURCE_MIRROR_RUN_EXECUTION_KIND
    ];
    const where = [
      "organization_id = $1",
      "space_id = $2",
      "namespace = $3",
      "kind_id = $4"
    ];
    appendDataConnectionSourceMirrorExecutionFilters(where, params, options);
    if (options.cursor) {
      params.push(options.cursor.startedAt, dataConnectionSourceMirrorRunExecutionId(options.cursor.runId));
      const startedAtParam = params.length - 1;
      const executionIdParam = params.length;
      where.push(`(
        started_at < $${startedAtParam}::timestamptz
        or (started_at = $${startedAtParam}::timestamptz and execution_id < $${executionIdParam})
      )`);
    }
    const limit = boundedLimit(options.limit ?? 100, 30, 500);
    params.push(limit + 1);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select body, started_at, execution_id, ${preciseCursorTimestampSql("started_at")}
       from platform_execution_records
       where ${where.join(" and ")}
       order by started_at desc, execution_id desc
       limit $${params.length}`,
      params
    );
    const rows = result.rows.slice(0, limit);
    const last = result.rows.length > limit ? rows.at(-1) : undefined;
    const lastRecord = last?.body as DataConnectionSourceMirrorRunRecord | undefined;
    return {
      runs: rows.map((row) => row.body as DataConnectionSourceMirrorRunRecord),
      ...(last && lastRecord
        ? { nextCursor: { startedAt: last.cursor_timestamp ?? iso(last.started_at), runId: lastRecord.runId } }
        : {})
    };
  }

  async summarizeSourceMirrorRuns(
    namespace: string,
    filters: DataConnectionSourceMirrorRunFilters = {}
  ): Promise<DataConnectionSourceMirrorRunSummary> {
    await this.ready();
    const tenant = platformTenantScope(filters);
    const params: unknown[] = [
      tenant.organizationId,
      tenant.spaceId,
      namespace,
      DATA_CONNECTION_SOURCE_MIRROR_RUN_EXECUTION_KIND
    ];
    const where = [
      "organization_id = $1",
      "space_id = $2",
      "namespace = $3",
      "kind_id = $4"
    ];
    appendDataConnectionSourceMirrorExecutionFilters(where, params, filters);
    appendDataConnectionSecurityAccessFilter(where, params, filters, "body");
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select count(*)::bigint as total,
              count(*) filter (where status = 'running')::bigint as running,
              count(*) filter (where status = 'completed')::bigint as completed,
              count(*) filter (where status = 'failed')::bigint as failed,
              count(*) filter (where status = 'canceled')::bigint as canceled,
              coalesce(sum(
                case when jsonb_typeof(body->'rowsMirrored') = 'number'
                  then (body->>'rowsMirrored')::numeric else 0 end
              ), 0) as rows_mirrored,
              coalesce(sum(
                case when jsonb_typeof(body->'bytesMirrored') = 'number'
                  then (body->>'bytesMirrored')::numeric else 0 end
              ), 0) as bytes_mirrored,
              max(finished_at) as latest_finished_at
       from platform_execution_records
       where ${where.join(" and ")}`,
      params
    );
    const row = result.rows[0] ?? {};
    return {
      total: postgresSummaryInteger(row.total, "source mirror run total"),
      running: postgresSummaryInteger(row.running, "running source mirror runs"),
      completed: postgresSummaryInteger(row.completed, "completed source mirror runs"),
      failed: postgresSummaryInteger(row.failed, "failed source mirror runs"),
      canceled: postgresSummaryInteger(row.canceled, "canceled source mirror runs"),
      rowsMirrored: postgresSummaryInteger(row.rows_mirrored, "source mirror rows"),
      bytesMirrored: postgresSummaryInteger(row.bytes_mirrored, "source mirror bytes"),
      ...timestampField("latestFinishedAt", row.latest_finished_at)
    };
  }

  async listSourceMirrorCheckpointsPage(
    namespace: string,
    options: DataConnectionSourceMirrorCheckpointPageOptions = {}
  ): Promise<DataConnectionSourceMirrorCheckpointPage> {
    await this.ready();
    const tenant = platformTenantScope(options);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    appendSourceMirrorCheckpointFilters(where, params, options);
    const dueAtExpression = `case
      when status = 'running' and lease_expires_at is not null then lease_expires_at
      else coalesce(next_run_at, updated_at)
    end`;
    if (options.runnableDueAtOrBefore) {
      params.push(options.runnableDueAtOrBefore);
      where.push(`(
        (
          status = 'ready'
          and next_run_at is not null
          and next_run_at <= $${params.length}::timestamptz
        )
        or (
          status = 'replay_required'
          and (next_run_at is null or next_run_at <= $${params.length}::timestamptz)
        )
        or (
          status = 'running'
          and lease_expires_at is not null
          and lease_expires_at <= $${params.length}::timestamptz
        )
      )`);
    }
    if (options.cursor) {
      const dueAtParam = params.push(options.cursor.dueAt);
      const checkpointIdParam = params.push(options.cursor.checkpointId);
      where.push(`(
        ${dueAtExpression} > $${dueAtParam}::timestamptz
        or (
          ${dueAtExpression} = $${dueAtParam}::timestamptz
          and checkpoint_id > $${checkpointIdParam}
        )
      )`);
    }
    const limit = boundedLimit(options.limit ?? 100, 30, 500);
    params.push(limit + 1);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload, ${dueAtExpression} as due_at, checkpoint_id, ${preciseCursorTimestampSql(dueAtExpression)}
       from platform_data_connection_source_mirror_checkpoints
       where ${where.join(" and ")}
       order by ${dueAtExpression} asc, checkpoint_id asc
       limit $${params.length}`,
      params
    );
    const rows = result.rows.slice(0, limit);
    const last = result.rows.length > limit ? rows.at(-1) : undefined;
    return {
      checkpoints: rows.map((row) => row.payload as DataConnectionSourceMirrorCheckpointRecord),
      ...(last ? { nextCursor: { dueAt: last.cursor_timestamp ?? iso(last.due_at), checkpointId: String(last.checkpoint_id) } } : {})
    };
  }

  async getSourceMirrorCheckpoint(
    namespace: string,
    checkpointId: string,
    filters: DataConnectionSourceMirrorCheckpointFilters = {}
  ): Promise<DataConnectionSourceMirrorCheckpointRecord | null> {
    await this.ready();
    const tenant = platformTenantScope(filters);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace, checkpointId];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3", "checkpoint_id = $4"];
    appendSourceMirrorCheckpointFilters(where, params, filters);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload
       from platform_data_connection_source_mirror_checkpoints
       where ${where.join(" and ")}
       limit 1`,
      params
    );
    return (result.rows[0]?.payload as DataConnectionSourceMirrorCheckpointRecord | undefined) ?? null;
  }

  async resolveSourceMirrorCheckpointCursor(
    namespace: string,
    options: DataConnectionSourceMirrorCheckpointCursorResolutionOptions
  ): Promise<DataConnectionSourceMirrorCheckpointCursorResolution> {
    await this.ready();
    const tenant = platformTenantScope(options);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    const where = [
      "organization_id = $1",
      "space_id = $2",
      "namespace = $3",
      "mode <> 'snapshot'",
      "status in ('ready', 'running', 'replay_required')",
      "nullif(btrim(coalesce(payload ->> 'replayFromCheckpoint', payload ->> 'checkpoint')), '') is not null"
    ];
    appendSourceMirrorCheckpointFilters(where, params, options);
    const targetObjectTypeIds = Array.from(new Set((options.targetObjectTypeIds ?? [])
      .map((value) => value.trim())
      .filter(Boolean)));
    if (targetObjectTypeIds.length) {
      params.push(targetObjectTypeIds);
      where.push(`target_object_type_id = any($${params.length}::text[])`);
    }
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select nullif(btrim(coalesce(payload ->> 'replayFromCheckpoint', payload ->> 'checkpoint')), '') as cursor,
              max(updated_at) as latest_updated_at
         from platform_data_connection_source_mirror_checkpoints
        where ${where.join(" and ")}
        group by 1
        order by latest_updated_at desc, cursor desc
        limit 2`,
      params
    );
    const cursors = result.rows
      .map((row) => typeof row.cursor === "string" ? row.cursor.trim() : "")
      .filter(Boolean);
    return {
      ...(cursors.length === 1 ? { cursor: cursors[0] } : {}),
      ambiguous: cursors.length > 1,
      matchedDistinctCursors: cursors.length
    };
  }

  async listSourceMirrorAlerts(
    namespace: string,
    filters: DataConnectionSourceMirrorAlertFilters = {}
  ): Promise<DataConnectionSourceMirrorAlertRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(filters);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    appendSourceMirrorAlertFilters(where, params, filters);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload
       from platform_data_connection_source_mirror_alerts
       where ${where.join(" and ")}
       order by changed_at desc, alert_id desc`,
      params
    );
    return result.rows.map((row) => row.payload as DataConnectionSourceMirrorAlertRecord);
  }

  async listSourceMirrorAlertEvents(
    namespace: string,
    limit = 200,
    filters: DataConnectionSourceMirrorAlertFilters = {}
  ): Promise<DataConnectionSourceMirrorAlertEventRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(filters);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    appendSourceMirrorAlertFilters(where, params, filters);
    params.push(boundedLimit(limit, 30, 500));
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload
       from platform_data_connection_source_mirror_alert_events
       where ${where.join(" and ")}
       order by event_timestamp desc, event_id desc
       limit $${params.length}`,
      params
    );
    return result.rows.map((row) => row.payload as DataConnectionSourceMirrorAlertEventRecord);
  }

  async listSourceMirrorAlertSubscriptions(
    namespace: string,
    filters: DataConnectionSourceMirrorAlertFilters = {}
  ): Promise<DataConnectionSourceMirrorAlertSubscriptionRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(filters);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    appendSourceMirrorAlertFilters(where, params, filters, true);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload
       from platform_data_connection_source_mirror_alert_subscriptions
       where ${where.join(" and ")}
       order by updated_at desc, subscription_id desc`,
      params
    );
    return result.rows.map((row) => row.payload as DataConnectionSourceMirrorAlertSubscriptionRecord);
  }

  async listSourceMirrorAlertNotifications(
    namespace: string,
    limit = 200,
    filters: DataConnectionSourceMirrorAlertFilters = {}
  ): Promise<DataConnectionSourceMirrorAlertNotificationRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(filters);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    appendSourceMirrorAlertFilters(where, params, filters, true);
    params.push(boundedLimit(limit, 30, 500));
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload
       from platform_data_connection_source_mirror_alert_notifications
       where ${where.join(" and ")}
       order by delivered_at desc, notification_id desc
       limit $${params.length}`,
      params
    );
    return result.rows.map((row) => row.payload as DataConnectionSourceMirrorAlertNotificationRecord);
  }

  async listMirrorSchemaSnapshots(
    namespace: string,
    limit = 30,
    filters: DataConnectionMirrorSchemaSnapshotFilters = {}
  ): Promise<DataConnectionMirrorSchemaSnapshotRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(filters);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    appendMirrorSchemaSnapshotFilters(where, params, filters);
    params.push(boundedLimit(limit, 30, 500));
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload
       from platform_data_connection_mirror_schema_snapshots
       where ${where.join(" and ")}
       order by recorded_at desc, snapshot_id desc
       limit $${params.length}`,
      params
    );
    return result.rows.map((row) => row.payload as DataConnectionMirrorSchemaSnapshotRecord);
  }

  async listMirrorSchemaSnapshotsPage(
    namespace: string,
    options: DataConnectionMirrorSchemaSnapshotPageOptions = {}
  ): Promise<DataConnectionMirrorSchemaSnapshotPage> {
    await this.ready();
    const tenant = platformTenantScope(options);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    appendMirrorSchemaSnapshotFilters(where, params, options);
    if (options.cursor) {
      const recordedAtParam = params.push(options.cursor.recordedAt);
      const snapshotIdParam = params.push(options.cursor.snapshotId);
      where.push(`(
        recorded_at < $${recordedAtParam}::timestamptz
        or (recorded_at = $${recordedAtParam}::timestamptz and snapshot_id < $${snapshotIdParam})
      )`);
    }
    const limit = boundedLimit(options.limit ?? 100, 30, 500);
    params.push(limit + 1);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload, recorded_at, snapshot_id, ${preciseCursorTimestampSql("recorded_at")}
       from platform_data_connection_mirror_schema_snapshots
       where ${where.join(" and ")}
       order by recorded_at desc, snapshot_id desc
       limit $${params.length}`,
      params
    );
    const rows = result.rows.slice(0, limit);
    const last = result.rows.length > limit ? rows.at(-1) : undefined;
    return {
      snapshots: rows.map((row) => row.payload as DataConnectionMirrorSchemaSnapshotRecord),
      ...(last ? { nextCursor: { recordedAt: last.cursor_timestamp ?? iso(last.recorded_at), snapshotId: String(last.snapshot_id) } } : {})
    };
  }

  async getMirrorSchemaReview(
    namespace: string,
    reviewId: string,
    filters: DataConnectionMirrorSchemaReviewFilters = {}
  ): Promise<DataConnectionMirrorSchemaReviewRecord | null> {
    await this.ready();
    const tenant = platformTenantScope(filters);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace, reviewId];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3", "review_id = $4"];
    appendMirrorSchemaReviewFilters(where, params, filters);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload
       from platform_data_connection_mirror_schema_reviews
       where ${where.join(" and ")}
       limit 1`,
      params
    );
    return (result.rows[0]?.payload as DataConnectionMirrorSchemaReviewRecord | undefined) ?? null;
  }

  async listMirrorSchemaReviewsPage(
    namespace: string,
    options: DataConnectionMirrorSchemaReviewPageOptions = {}
  ): Promise<DataConnectionMirrorSchemaReviewPage> {
    await this.ready();
    const tenant = platformTenantScope(options);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    appendMirrorSchemaReviewFilters(where, params, options);
    if (options.cursor) {
      const requestedAtParam = params.push(options.cursor.requestedAt);
      const reviewIdParam = params.push(options.cursor.reviewId);
      where.push(`(
        requested_at < $${requestedAtParam}::timestamptz
        or (requested_at = $${requestedAtParam}::timestamptz and review_id < $${reviewIdParam})
      )`);
    }
    const limit = boundedLimit(options.limit ?? 100, 30, 500);
    params.push(limit + 1);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload, requested_at, review_id, ${preciseCursorTimestampSql("requested_at")}
       from platform_data_connection_mirror_schema_reviews
       where ${where.join(" and ")}
       order by requested_at desc, review_id desc
       limit $${params.length}`,
      params
    );
    const rows = result.rows.slice(0, limit);
    const last = result.rows.length > limit ? rows.at(-1) : undefined;
    return {
      reviews: rows.map((row) => row.payload as DataConnectionMirrorSchemaReviewRecord),
      ...(last ? { nextCursor: { requestedAt: last.cursor_timestamp ?? iso(last.requested_at), reviewId: String(last.review_id) } } : {})
    };
  }

  async summarizeMirrorSchemaReviews(
    namespace: string,
    filters: DataConnectionMirrorSchemaReviewFilters = {}
  ): Promise<DataConnectionMirrorSchemaReviewSummary> {
    await this.ready();
    const tenant = platformTenantScope(filters);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    appendMirrorSchemaReviewFilters(where, params, filters);
    appendDataConnectionSecurityAccessFilter(where, params, filters, "payload");
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select count(*)::bigint as total,
              count(*) filter (where status = 'pending')::bigint as pending,
              count(*) filter (where status = 'approved')::bigint as approved,
              count(*) filter (where status = 'rejected')::bigint as rejected,
              count(*) filter (where status = 'superseded')::bigint as superseded,
              count(*) filter (where change_status = 'changed')::bigint as changed,
              count(*) filter (where change_status = 'first_seen')::bigint as first_seen
       from platform_data_connection_mirror_schema_reviews
       where ${where.join(" and ")}`,
      params
    );
    const row = result.rows[0] ?? {};
    return {
      total: postgresSummaryInteger(row.total, "mirror schema review total"),
      pending: postgresSummaryInteger(row.pending, "pending mirror schema reviews"),
      approved: postgresSummaryInteger(row.approved, "approved mirror schema reviews"),
      rejected: postgresSummaryInteger(row.rejected, "rejected mirror schema reviews"),
      superseded: postgresSummaryInteger(row.superseded, "superseded mirror schema reviews"),
      changed: postgresSummaryInteger(row.changed, "changed mirror schema reviews"),
      firstSeen: postgresSummaryInteger(row.first_seen, "first-seen mirror schema reviews")
    };
  }

  private async getPayloadById<T>(
    table: string,
    idColumn: string,
    namespace: string,
    id: string,
    filters: DataConnectionProjectScope
  ): Promise<T | null> {
    const tenant = platformTenantScope(filters);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace, id];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3", `${idColumn} = $4`];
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
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload
       from ${table}
       where ${where.join(" and ")}
       limit 1`,
      params
    );
    return (result.rows[0]?.payload as T | undefined) ?? null;
  }

  private async listPayloads<T>(
    table: string,
    namespace: string,
    orderBy: string,
    limit: number,
    filters: DataConnectionProjectScope
  ): Promise<T[]> {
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
    if (filters.resourceType) {
      params.push(filters.resourceType);
      where.push(`resource_type = $${params.length}`);
    }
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
}

function appendMirrorSchemaReviewFilters(
  where: string[],
  params: unknown[],
  filters: DataConnectionMirrorSchemaReviewFilters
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
    where.push(`resource_type = $${params.length}`);
  }
  if (filters.status) {
    params.push(filters.status);
    where.push(`status = $${params.length}`);
  }
  if (filters.changeStatus) {
    params.push(filters.changeStatus);
    where.push(`change_status = $${params.length}`);
  }
  if (filters.mirrorId) {
    params.push(filters.mirrorId);
    where.push(`mirror_id = $${params.length}`);
  }
  if (filters.sourceId) {
    params.push(filters.sourceId);
    where.push(`source_id = $${params.length}`);
  }
  if (filters.sourceInstanceId) {
    params.push(filters.sourceInstanceId);
    where.push(`source_instance_id = $${params.length}`);
  }
  if (filters.targetDatasetId) {
    params.push(filters.targetDatasetId);
    where.push(`payload->>'targetDatasetId' = $${params.length}`);
  }
  if (filters.targetObjectTypeId) {
    params.push(filters.targetObjectTypeId);
    where.push(`payload->>'targetObjectTypeId' = $${params.length}`);
  }
  if (filters.datasetKernelRepairReviewId) {
    params.push(filters.datasetKernelRepairReviewId);
    where.push(`payload->>'datasetKernelRepairReviewId' = $${params.length}`);
  }
  if (filters.schemaDigest) {
    params.push(filters.schemaDigest);
    where.push(`schema_digest = $${params.length}`);
  }
  if (filters.fieldFingerprint) {
    params.push(filters.fieldFingerprint);
    where.push(`field_fingerprint = $${params.length}`);
  }
}

function appendSourceMirrorFilters(
  where: string[],
  params: unknown[],
  filters: DataConnectionSourceMirrorFilters
): void {
  appendSourceMirrorCommonFilters(where, params, filters);
  if (filters.status) {
    params.push(filters.status);
    where.push(`status = $${params.length}`);
  }
}

function appendSourceMirrorRunFilters(
  where: string[],
  params: unknown[],
  filters: DataConnectionSourceMirrorRunFilters
): void {
  appendSourceMirrorCommonFilters(where, params, filters);
  if (filters.status) {
    params.push(filters.status);
    where.push(`status = $${params.length}`);
  }
  if (filters.runId) {
    params.push(filters.runId);
    where.push(`run_id = $${params.length}`);
  }
}

function appendSourceMirrorCheckpointFilters(
  where: string[],
  params: unknown[],
  filters: DataConnectionSourceMirrorCheckpointFilters
): void {
  appendSourceMirrorCommonFilters(where, params, filters);
  if (filters.status) {
    params.push(filters.status);
    where.push(`status = $${params.length}`);
  }
  if (filters.checkpointId) {
    params.push(filters.checkpointId);
    where.push(`checkpoint_id = $${params.length}`);
  }
}

function appendSourceMirrorAlertFilters(
  where: string[],
  params: unknown[],
  filters: DataConnectionSourceMirrorAlertFilters,
  includeUser = false
): void {
  appendDataConnectionProjectFilters(where, params, filters);
  if (filters.sourceId) {
    params.push(filters.sourceId);
    where.push(`source_id = $${params.length}`);
  }
  if (includeUser && filters.userId) {
    params.push(filters.userId);
    where.push(`user_id = $${params.length}`);
  }
}

function appendMirrorSchemaSnapshotFilters(
  where: string[],
  params: unknown[],
  filters: DataConnectionMirrorSchemaSnapshotFilters
): void {
  appendSourceMirrorCommonFilters(where, params, filters);
  if (filters.snapshotId) {
    params.push(filters.snapshotId);
    where.push(`snapshot_id = $${params.length}`);
  }
  if (filters.runId) {
    params.push(filters.runId);
    where.push(`run_id = $${params.length}`);
  }
  if (filters.fieldFingerprint) {
    params.push(filters.fieldFingerprint);
    where.push(`field_fingerprint = $${params.length}`);
  }
  if (filters.changeStatus) {
    params.push(filters.changeStatus);
    where.push(`change_status = $${params.length}`);
  }
}

function appendMirrorSchemaReviewHealthFilters(
  where: string[],
  params: unknown[],
  filters: DataConnectionSourceMirrorHealthFilters
): void {
  appendDataConnectionProjectFilters(where, params, filters);
  if (filters.mirrorId) {
    params.push(filters.mirrorId);
    where.push(`mirror_id = $${params.length}`);
  }
  if (filters.sourceId) {
    params.push(filters.sourceId);
    where.push(`source_id = $${params.length}`);
  }
  if (filters.sourceInstanceId) {
    params.push(filters.sourceInstanceId);
    where.push(`source_instance_id = $${params.length}`);
  }
  if (filters.schemaDigest) {
    params.push(filters.schemaDigest);
    where.push(`schema_digest = $${params.length}`);
  }
}

function requireSourceMirrorSummaryScope(
  filters: DataConnectionSourceMirrorHealthFilters | DataConnectionSourceMirrorGovernanceFilters,
  summary: "health" | "governance"
): void {
  if (filters.global === true || sourceMirrorSummaryScopeIsBounded(filters)) return;
  throw new Error(`Data Connection source mirror ${summary} summary requires bounded scope or global=true`);
}

function sourceMirrorSummaryScopeIsBounded(filters: DataConnectionSourceMirrorHealthFilters | DataConnectionSourceMirrorGovernanceFilters): boolean {
  return Boolean(
    filters.projectId
      || filters.mirrorId
      || (filters.sourceId && filters.sourceInstanceId)
      || (filters.targetDatasetId && filters.targetObjectTypeId)
      || (filters.targetDatasetId && filters.schemaDigest)
  );
}

function appendSourceMirrorCommonFilters(
  where: string[],
  params: unknown[],
  filters: DataConnectionProjectScope & {
    mirrorId?: string;
    sourceId?: string;
    sourceInstanceId?: string;
    mode?: string;
    targetDatasetId?: string;
    targetObjectTypeId?: string;
    schemaDigest?: string;
  }
): void {
  appendDataConnectionProjectFilters(where, params, filters);
  if (filters.mirrorId) {
    params.push(filters.mirrorId);
    where.push(`mirror_id = $${params.length}`);
  }
  if (filters.sourceId) {
    params.push(filters.sourceId);
    where.push(`source_id = $${params.length}`);
  }
  if (filters.sourceInstanceId) {
    params.push(filters.sourceInstanceId);
    where.push(`source_instance_id = $${params.length}`);
  }
  if (filters.mode) {
    params.push(filters.mode);
    where.push(`mode = $${params.length}`);
  }
  if (filters.targetDatasetId) {
    params.push(filters.targetDatasetId);
    where.push(`target_dataset_id = $${params.length}`);
  }
  if (filters.targetObjectTypeId) {
    params.push(filters.targetObjectTypeId);
    where.push(`target_object_type_id = $${params.length}`);
  }
  if (filters.schemaDigest) {
    params.push(filters.schemaDigest);
    where.push(`schema_digest = $${params.length}`);
  }
}

function sourceMirrorHealthSummaryFromRow(row: Record<string, unknown>): DataConnectionSourceMirrorHealthSummary {
  return {
    totalMirrors: postgresInt(row.total_mirrors),
    healthyMirrors: postgresInt(row.healthy_mirrors),
    runningMirrors: postgresInt(row.running_mirrors),
    laggingMirrors: postgresInt(row.lagging_mirrors),
    failedMirrors: postgresInt(row.failed_mirrors),
    pausedMirrors: postgresInt(row.paused_mirrors),
    staleMirrors: postgresInt(row.stale_mirrors),
    ...(row.max_lag_seconds !== null && row.max_lag_seconds !== undefined
      ? { maxLagSeconds: postgresInt(row.max_lag_seconds) }
      : {}),
    ...timestampField("latestSuccessfulRunAt", row.latest_successful_run_at),
    checkpoints: {
      total: postgresInt(row.checkpoint_total),
      ready: postgresInt(row.checkpoint_ready),
      running: postgresInt(row.checkpoint_running),
      replayRequired: postgresInt(row.checkpoint_replay_required),
      blocked: postgresInt(row.checkpoint_blocked),
      paused: postgresInt(row.checkpoint_paused),
      due: postgresInt(row.checkpoint_due),
      retryDue: postgresInt(row.checkpoint_retry_due),
      retryWaiting: postgresInt(row.checkpoint_retry_waiting),
      circuitOpen: postgresInt(row.checkpoint_circuit_open),
      activeLeases: postgresInt(row.checkpoint_active_leases),
      expiredLeases: postgresInt(row.checkpoint_expired_leases),
      maxConsecutiveFailures: postgresInt(row.checkpoint_max_consecutive_failures),
      ...timestampField("latestSuccessfulRunAt", row.checkpoint_latest_successful_run_at)
    },
    schemaReviews: {
      pending: postgresInt(row.pending_schema_reviews),
      changed: postgresInt(row.changed_schema_reviews),
      ...timestampField("latestPendingRequestedAt", row.latest_pending_schema_review_at)
    },
    syncSchedules: {
      total: postgresInt(row.sync_schedule_total),
      active: postgresInt(row.sync_schedule_active),
      paused: postgresInt(row.sync_schedule_paused),
      blocked: postgresInt(row.sync_schedule_blocked),
      due: postgresInt(row.sync_schedule_due),
      maxConsecutiveFailures: postgresInt(row.sync_schedule_max_consecutive_failures),
      ...timestampField("latestRunAt", row.sync_schedule_latest_run_at),
      ...timestampField("latestFailureAt", row.sync_schedule_latest_failure_at)
    }
  };
}

function sourceMirrorGovernanceSummaryFromRow(row: Record<string, unknown>): DataConnectionSourceMirrorGovernanceSummary {
  return {
    mirrors: sourceMirrorHealthSummaryFromRow(row),
    schemaReviews: {
      total: postgresInt(row.total_schema_reviews),
      pending: postgresInt(row.pending_schema_reviews),
      approved: postgresInt(row.approved_schema_reviews),
      rejected: postgresInt(row.rejected_schema_reviews),
      superseded: postgresInt(row.superseded_schema_reviews),
      changed: postgresInt(row.changed_schema_reviews),
      ...timestampField("latestPendingRequestedAt", row.latest_pending_schema_review_at),
      ...timestampField("latestDecidedAt", row.latest_decided_schema_review_at)
    },
    schemaSnapshots: {
      total: postgresInt(row.total_schema_snapshots),
      changed: postgresInt(row.changed_schema_snapshots),
      unchanged: postgresInt(row.unchanged_schema_snapshots),
      firstSeen: postgresInt(row.first_seen_schema_snapshots),
      artifactCount: postgresInt(row.schema_snapshot_artifact_count),
      fieldCount: postgresInt(row.schema_snapshot_field_count),
      ...timestampField("latestRecordedAt", row.latest_schema_snapshot_recorded_at)
    }
  };
}

function appendDataConnectionSecurityAccessFilter(
  where: string[],
  params: unknown[],
  scope: DataConnectionProjectScope,
  jsonColumn: "body" | "payload"
): void {
  const requiredCapability = scope.sourceAccessMode === "manage"
    ? "data-connection.manage"
    : scope.sourceAccessMode === "operate"
      ? "data-connection.operate"
      : "data-connection.read";
  const target = {
    ...(scope.projectId ? { projectId: scope.projectId } : {}),
    ...(scope.resourceId ? { resourceId: scope.resourceId } : {}),
    ...(scope.resourceType ? { resourceType: scope.resourceType } : {})
  };
  if (projectAccessIsElevated(scope, requiredCapability, target)) return;

  const security = `${jsonColumn}->'security'`;
  const principals = scope.sourceAccessMode === "manage"
    ? `coalesce(${security}->'manage', ${security}->'operate', ${security}->'read')`
    : scope.sourceAccessMode === "operate"
      ? `coalesce(${security}->'operate', ${security}->'read')`
      : `${security}->'read'`;
  const actorParam = params.push(typeof scope.actor === "string" ? scope.actor.trim() : "");
  const actorGroups = Array.from(new Set((scope.actorGroups ?? [])
    .map((group) => group.trim())
    .filter(Boolean)));
  const groupsParam = params.push(actorGroups);
  where.push(`(
    ${security} is null
    or ${principals} is null
    or coalesce(${principals}->'actors', '[]'::jsonb) ? $${actorParam}
    or coalesce(${principals}->'groups', '[]'::jsonb) ?| $${groupsParam}::text[]
  )`);
}

function postgresSummaryInteger(value: unknown, label: string): number {
  const parsed = typeof value === "bigint" ? Number(value) : Number(value ?? 0);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    throw new Error(`PostgreSQL ${label} is outside the supported non-negative safe-integer range`);
  }
  return parsed;
}

function postgresInt(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value === "bigint") return Number(value);
  if (typeof value === "string") return Number.parseInt(value, 10) || 0;
  return 0;
}

function timestampField<K extends string>(key: K, value: unknown): Partial<Record<K, string>> {
  if (!(value instanceof Date) && typeof value !== "string") return {};
  return { [key]: iso(value) } as Record<K, string>;
}

function normalizedSourceMirrorStaleAfterSeconds(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 24 * 60 * 60;
  return Math.max(60, Math.min(Math.floor(value), 90 * 24 * 60 * 60));
}

function appendDataConnectionExecutionProjectFilters(
  where: string[],
  params: unknown[],
  filters: DataConnectionProjectScope,
  executionMetadata: Readonly<Record<string, string | undefined>> = {}
): void {
  if (filters.projectId) {
    params.push(filters.projectId);
    where.push(`project_id = $${params.length}`);
  }
  if (filters.resourceId) {
    params.push(filters.resourceId);
    where.push(`resource_id = $${params.length}`);
  }
  appendDataConnectionExecutionMetadataFilters(where, params, {
    resourceType: filters.resourceType,
    ...executionMetadata
  });
}

function appendDataConnectionArtifactBranchFilter(
  where: string[],
  params: unknown[],
  filters: Pick<DataConnectionProjectScope, "branchName">
): void {
  if (!filters.branchName) return;
  params.push(filters.branchName);
  where.push(`coalesce(nullif(body->>'branchName', ''), 'main') = $${params.length}`);
}

function appendDataConnectionSourceMirrorExecutionFilters(
  where: string[],
  params: unknown[],
  filters: DataConnectionSourceMirrorRunFilters
): void {
  appendDataConnectionExecutionProjectFilters(where, params, filters, {
    sourceId: filters.sourceId,
    sourceInstanceId: filters.sourceInstanceId,
    mode: filters.mode,
    targetDatasetId: filters.targetDatasetId,
    targetObjectTypeId: filters.targetObjectTypeId,
    schemaDigest: filters.schemaDigest
  });
  if (filters.runId) {
    params.push(dataConnectionSourceMirrorRunExecutionId(filters.runId));
    where.push(`execution_id = $${params.length}`);
  }
  if (filters.mirrorId) {
    params.push(filters.mirrorId);
    where.push(`correlation_id = $${params.length}`);
  }
  if (filters.status) {
    params.push(filters.status);
    where.push(`status = $${params.length}`);
  }
}

function appendDataConnectionExecutionMetadataFilters(
  where: string[],
  params: unknown[],
  filters: Readonly<Record<string, string | undefined>>
): void {
  const metadata = Object.fromEntries(
    Object.entries(filters).filter((entry): entry is [string, string] => Boolean(entry[1]))
  );
  if (Object.keys(metadata).length > 0) {
    params.push(serializedPostgresJsonbValue(metadata, { valueLabel: 'Data Connection audit metadata filter' }).json);
    where.push(`metadata @> $${params.length}::jsonb`);
  }
}

function appendDataConnectionProjectFilters(
  where: string[],
  params: unknown[],
  filters: DataConnectionProjectScope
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
    where.push(`resource_type = $${params.length}`);
  }
}

function appendDataConnectionSyncSnapshotFilters(
  where: string[],
  params: unknown[],
  filters: DataConnectionSyncSnapshotFilters
): void {
  if (filters.snapshotId) {
    params.push(filters.snapshotId);
    where.push(`snapshot_id = $${params.length}`);
  }
  if (filters.sourceId) {
    params.push(filters.sourceId);
    where.push(`source_id = $${params.length}`);
  }
  if (filters.syncId) {
    params.push(filters.syncId);
    where.push(`sync_id = $${params.length}`);
  }
}
