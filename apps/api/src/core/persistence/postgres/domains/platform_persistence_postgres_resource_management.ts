import pg from "pg";
import type {
  ResourceManagementAnomalyDetectorRecord,
  ResourceManagementAipUsageRecord,
  ResourceManagementBudgetRecord,
  ResourceManagementResourceQueueRecord,
  ResourceManagementUsageRecord
} from "#shared/resource-management";
import type {
  PlatformResourceManagementProjectQuery,
  PlatformResourceManagementQueueQuery,
  PlatformResourceManagementListAipUsageOptions,
  PlatformResourceManagementListUsageRecordsOptions,
  PlatformResourceManagementPersistence,
  PlatformResourceManagementPersistenceWriteOptions,
  ResourceManagementSummarySnapshot,
  ResourceManagementSummarySnapshotCompactionOptions,
} from "../../../../platform/resource-management/platform_resource_management_persistence.js";
import {
  platformTenantScope,
  type PlatformTenantScope
} from "../../../../platform/tenancy/platform_tenant_scope.js";
import { envValue } from "../../../runtime/runtime_env.js";
import { appendPostgresEvent } from "../platform_persistence_postgres_append.js";
import { writeBatchTransactionGuardStatements } from "../platform_persistence_postgres_model.js";
import { serializedPostgresJsonbValue } from "../platform_persistence_postgres_jsonb_batches.js";
import {
  queryPostgresTenant,
  releasePostgresTenantClient,
  setPostgresTenantContext
} from "../platform_persistence_postgres_tenant.js";

const RESOURCE_MANAGEMENT_AREA = "resource-management";

export function createPostgresPlatformResourceManagementPersistence(
  pool: pg.Pool,
  ready: () => Promise<void>
): PlatformResourceManagementPersistence {
  return new PostgresPlatformResourceManagementPersistence(pool, ready);
}

export class PostgresPlatformResourceManagementPersistence implements PlatformResourceManagementPersistence {
  constructor(
    private readonly pool: pg.Pool,
    private readonly ready: () => Promise<void>
  ) {}

  async listAipUsage(
    namespace: string,
    options: PlatformResourceManagementListAipUsageOptions = {}
  ): Promise<ResourceManagementAipUsageRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(options);
    const where = [
      "organization_id = $1",
      "space_id = $2",
      "namespace = $3"
    ];
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    addOptionalFilter(where, params, "project_id", options.projectId);
    addOptionalFilter(where, params, "resource_id", options.resourceId);
    addOptionalFilter(where, params, "model_id", options.modelId);
    addOptionalFilter(where, params, "user_id", options.userId);
    const limitClause = addOptionalLimit(params, options.limit);
    const result = await queryPostgresTenant<ResourceManagementPayloadRow<ResourceManagementAipUsageRecord>>(
      this.pool,
      tenant,
      `select payload
       from platform_resource_management_aip_usage
       where ${where.join(" and ")}
       order by recorded_at desc, usage_id desc${limitClause}`,
      params
    );
    return result.rows.map((row) => row.payload);
  }

  async upsertAipUsage(
    namespace: string,
    record: ResourceManagementAipUsageRecord,
    options: PlatformResourceManagementPersistenceWriteOptions
  ): Promise<void> {
    await this.writeResourceManagementTransaction(options, async (client, tenant) => {
      await client.query(
        `insert into platform_resource_management_aip_usage
          (organization_id, space_id, namespace, usage_id, recorded_at, project_id, resource_id,
           resource_type, user_id, model_id, model, provider, request_count, prompt_tokens,
           completion_tokens, total_tokens, rate_limit_hits, payload)
         values ($1, $2, $3, $4, $5::timestamptz, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18::jsonb)
         on conflict (organization_id, space_id, namespace, usage_id)
         do update set recorded_at = excluded.recorded_at,
                       project_id = excluded.project_id,
                       resource_id = excluded.resource_id,
                       resource_type = excluded.resource_type,
                       user_id = excluded.user_id,
                       model_id = excluded.model_id,
                       model = excluded.model,
                       provider = excluded.provider,
                       request_count = excluded.request_count,
                       prompt_tokens = excluded.prompt_tokens,
                       completion_tokens = excluded.completion_tokens,
                       total_tokens = excluded.total_tokens,
                       rate_limit_hits = excluded.rate_limit_hits,
                       payload = excluded.payload`,
        [
          tenant.organizationId,
          tenant.spaceId,
          namespace,
          record.usageId,
          record.recordedAt,
          record.projectId,
          record.resourceId ?? null,
          record.resourceType ?? null,
          record.userId ?? null,
          record.modelId,
          record.model ?? null,
          record.provider ?? null,
          record.requestCount,
          record.promptTokens,
          record.completionTokens,
          record.totalTokens,
          record.rateLimitHits,
          serializedPostgresJsonbValue(record, { valueLabel: "Resource Management usage record" }).json
        ]
      );
      await appendPostgresEvent(client, {
        namespace,
        ...tenant,
        area: RESOURCE_MANAGEMENT_AREA,
        eventType: "resource-management.aip-usage.recorded",
        recordId: record.usageId,
        payload: {
          actor: options.actor,
          projectId: record.projectId,
          resourceId: record.resourceId,
          modelId: record.modelId,
          requests: record.requestCount,
          totalTokens: record.totalTokens,
          rateLimitHits: record.rateLimitHits
        }
      });
    });
  }

  async listUsageRecords(
    namespace: string,
    options: PlatformResourceManagementListUsageRecordsOptions = {}
  ): Promise<ResourceManagementUsageRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(options);
    const where = [
      "organization_id = $1",
      "space_id = $2",
      "namespace = $3"
    ];
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    addOptionalFilter(where, params, "metric", options.metric);
    addOptionalFilter(where, params, "project_id", options.projectId);
    addOptionalFilter(where, params, "resource_id", options.resourceId);
    addOptionalFilter(where, params, "usage_account_id", options.usageAccountId);
    const limitClause = addOptionalLimit(params, options.limit);
    const result = await queryPostgresTenant<ResourceManagementPayloadRow<ResourceManagementUsageRecord>>(
      this.pool,
      tenant,
      `select payload
       from platform_resource_management_usage_records
       where ${where.join(" and ")}
       order by usage_date desc, recorded_at desc, usage_id desc${limitClause}`,
      params
    );
    return result.rows.map((row) => row.payload);
  }

  async upsertUsageRecord(
    namespace: string,
    record: ResourceManagementUsageRecord,
    options: PlatformResourceManagementPersistenceWriteOptions
  ): Promise<void> {
    await this.writeResourceManagementTransaction(options, async (client, tenant) => {
      await client.query(
        `insert into platform_resource_management_usage_records
          (organization_id, space_id, namespace, usage_id, recorded_at, usage_date, metric,
           quantity, unit, project_id, resource_id, resource_type, usage_account_id, ontology_id,
           source_id, user_id, cost_usd, billing_category, finished_at, payload)
         values ($1, $2, $3, $4, $5::timestamptz, $6::date, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19::timestamptz, $20::jsonb)
         on conflict (organization_id, space_id, namespace, usage_id)
         do update set recorded_at = excluded.recorded_at,
                       usage_date = excluded.usage_date,
                       metric = excluded.metric,
                       quantity = excluded.quantity,
                       unit = excluded.unit,
                       project_id = excluded.project_id,
                       resource_id = excluded.resource_id,
                       resource_type = excluded.resource_type,
                       usage_account_id = excluded.usage_account_id,
                       ontology_id = excluded.ontology_id,
                       source_id = excluded.source_id,
                       user_id = excluded.user_id,
                       cost_usd = excluded.cost_usd,
                       billing_category = excluded.billing_category,
                       finished_at = excluded.finished_at,
                       payload = excluded.payload`,
        [
          tenant.organizationId,
          tenant.spaceId,
          namespace,
          record.usageId,
          record.recordedAt,
          record.usageDate,
          record.metric,
          record.quantity,
          record.unit,
          record.projectId ?? null,
          record.resourceId ?? null,
          record.resourceType ?? null,
          record.usageAccountId ?? null,
          record.ontologyId ?? null,
          record.sourceId ?? null,
          record.userId ?? null,
          record.costUsd ?? null,
          record.billingCategory ?? null,
          record.finishedAt ?? null,
          serializedPostgresJsonbValue(record, { valueLabel: "Resource Management AIP usage record" }).json
        ]
      );
      await appendPostgresEvent(client, {
        namespace,
        ...tenant,
        area: RESOURCE_MANAGEMENT_AREA,
        eventType: "resource-management.usage.recorded",
        recordId: record.usageId,
        payload: {
          actor: options.actor,
          usageDate: record.usageDate,
          metric: record.metric,
          quantity: record.quantity,
          unit: record.unit,
          projectId: record.projectId,
          usageAccountId: record.usageAccountId,
          resourceId: record.resourceId,
          costUsd: record.costUsd
        }
      });
    });
  }

  async listBudgets(namespace: string, tenantScope: PlatformResourceManagementProjectQuery = {}): Promise<ResourceManagementBudgetRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    let projectClause = "";
    if (tenantScope.projectId) {
      params.push(tenantScope.projectId);
      projectClause = " and scope_kind = 'project' and scope_id = $4";
    }
    const limitClause = addOptionalLimit(params, tenantScope.limit);
    const result = await queryPostgresTenant<ResourceManagementPayloadRow<ResourceManagementBudgetRecord>>(
      this.pool,
      tenant,
      `select payload
       from platform_resource_management_budgets
       where organization_id = $1 and space_id = $2 and namespace = $3${projectClause}
       order by updated_at desc, budget_id desc${limitClause}`,
      params
    );
    return result.rows.map((row) => row.payload);
  }

  async upsertBudget(
    namespace: string,
    record: ResourceManagementBudgetRecord,
    options: PlatformResourceManagementPersistenceWriteOptions
  ): Promise<void> {
    await this.writeResourceManagementTransaction(options, async (client, tenant) => {
      await client.query(
        `insert into platform_resource_management_budgets
          (organization_id, space_id, namespace, budget_id, name, scope_kind, scope_id, frequency,
           period_start, period_end, amount, currency, current_spend, usage_ratio, status,
           updated_at, updated_by, payload)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9::date, $10::date, $11, $12, $13, $14, $15, $16::timestamptz, $17, $18::jsonb)
         on conflict (organization_id, space_id, namespace, budget_id)
         do update set name = excluded.name,
                       scope_kind = excluded.scope_kind,
                       scope_id = excluded.scope_id,
                       frequency = excluded.frequency,
                       period_start = excluded.period_start,
                       period_end = excluded.period_end,
                       amount = excluded.amount,
                       currency = excluded.currency,
                       current_spend = excluded.current_spend,
                       usage_ratio = excluded.usage_ratio,
                       status = excluded.status,
                       updated_at = excluded.updated_at,
                       updated_by = excluded.updated_by,
                       payload = excluded.payload`,
        [
          tenant.organizationId,
          tenant.spaceId,
          namespace,
          record.budgetId,
          record.name,
          record.scope.kind,
          record.scope.id ?? null,
          record.frequency,
          record.periodStart,
          record.periodEnd ?? null,
          record.amount,
          record.currency,
          record.currentSpend,
          record.usageRatio,
          record.status,
          record.updatedAt,
          record.updatedBy ?? null,
          serializedPostgresJsonbValue(record, { valueLabel: "Resource Management budget record" }).json
        ]
      );
      await appendPostgresEvent(client, {
        namespace,
        ...tenant,
        area: RESOURCE_MANAGEMENT_AREA,
        eventType: "resource-management.budget.upserted",
        recordId: record.budgetId,
        payload: {
          actor: options.actor,
          budgetId: record.budgetId,
          scope: record.scope,
          frequency: record.frequency,
          amount: record.amount,
          currency: record.currency,
          currentSpend: record.currentSpend,
          status: record.status
        }
      });
    });
  }

  async listAnomalyDetectors(
    namespace: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<ResourceManagementAnomalyDetectorRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant<ResourceManagementPayloadRow<ResourceManagementAnomalyDetectorRecord>>(
      this.pool,
      tenant,
      `select payload
       from platform_resource_management_anomaly_detectors
       where organization_id = $1 and space_id = $2 and namespace = $3
       order by status asc, updated_at desc, detector_id desc`,
      [tenant.organizationId, tenant.spaceId, namespace]
    );
    return result.rows.map((row) => row.payload);
  }

  async upsertAnomalyDetector(
    namespace: string,
    record: ResourceManagementAnomalyDetectorRecord,
    options: PlatformResourceManagementPersistenceWriteOptions
  ): Promise<void> {
    await this.writeResourceManagementTransaction(options, async (client, tenant) => {
      await client.query(
        `insert into platform_resource_management_anomaly_detectors
          (organization_id, space_id, namespace, detector_id, name, scope_kind, scope_id, strategy,
           status, recent_anomaly_count, last_anomaly_at, updated_at, updated_by, payload)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::timestamptz, $12::timestamptz, $13, $14::jsonb)
         on conflict (organization_id, space_id, namespace, detector_id)
         do update set name = excluded.name,
                       scope_kind = excluded.scope_kind,
                       scope_id = excluded.scope_id,
                       strategy = excluded.strategy,
                       status = excluded.status,
                       recent_anomaly_count = excluded.recent_anomaly_count,
                       last_anomaly_at = excluded.last_anomaly_at,
                       updated_at = excluded.updated_at,
                       updated_by = excluded.updated_by,
                       payload = excluded.payload`,
        [
          tenant.organizationId,
          tenant.spaceId,
          namespace,
          record.detectorId,
          record.name,
          record.scope.kind,
          record.scope.id ?? null,
          record.strategy,
          record.status,
          record.recentAnomalyCount,
          record.lastAnomalyAt ?? null,
          record.updatedAt,
          record.updatedBy ?? null,
          serializedPostgresJsonbValue(record, { valueLabel: "Resource Management anomaly detector" }).json
        ]
      );
      await appendPostgresEvent(client, {
        namespace,
        ...tenant,
        area: RESOURCE_MANAGEMENT_AREA,
        eventType: "resource-management.anomaly-detector.upserted",
        recordId: record.detectorId,
        payload: {
          actor: options.actor,
          detectorId: record.detectorId,
          scope: record.scope,
          strategy: record.strategy,
          status: record.status,
          subscriberCount: record.subscribers.length,
          recentAnomalyCount: record.recentAnomalyCount
        }
      });
    });
  }

  async listResourceQueues(
    namespace: string,
    tenantScope: PlatformResourceManagementQueueQuery = {}
  ): Promise<ResourceManagementResourceQueueRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    const defaultClause = tenantScope.includeDefaults ? "\n           or default_queue = true" : "";
    const projectClause = tenantScope.projectId
      ? ` and (
           (payload->'projectIds') ? $4
           or (payload->'priorityBranches') @> jsonb_build_array(jsonb_build_object('projectId', $4::text))${defaultClause}
         )`
      : "";
    if (tenantScope.projectId) params.push(tenantScope.projectId);
    const limitClause = addOptionalLimit(params, tenantScope.limit);
    const result = await queryPostgresTenant<ResourceManagementPayloadRow<ResourceManagementResourceQueueRecord>>(
      this.pool,
      tenant,
      `select payload
       from platform_resource_management_resource_queues
       where organization_id = $1 and space_id = $2 and namespace = $3${projectClause}
       order by default_queue desc, name asc, queue_id asc${limitClause}`,
      params
    );
    return result.rows.map((row) => row.payload);
  }

  async upsertResourceQueue(
    namespace: string,
    record: ResourceManagementResourceQueueRecord,
    options: PlatformResourceManagementPersistenceWriteOptions
  ): Promise<void> {
    await this.writeResourceManagementTransaction(options, async (client, tenant) => {
      await client.query(
        `insert into platform_resource_management_resource_queues
          (organization_id, space_id, namespace, queue_id, name, type, compute_group, queue_limit,
           used, queued, utilization, default_queue, updated_at, updated_by, payload)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::timestamptz, $14, $15::jsonb)
         on conflict (organization_id, space_id, namespace, queue_id)
         do update set name = excluded.name,
                       type = excluded.type,
                       compute_group = excluded.compute_group,
                       queue_limit = excluded.queue_limit,
                       used = excluded.used,
                       queued = excluded.queued,
                       utilization = excluded.utilization,
                       default_queue = excluded.default_queue,
                       updated_at = excluded.updated_at,
                       updated_by = excluded.updated_by,
                       payload = excluded.payload`,
        [
          tenant.organizationId,
          tenant.spaceId,
          namespace,
          record.queueId,
          record.name,
          record.type,
          record.computeGroup ?? null,
          record.limit,
          record.used,
          record.queued,
          record.utilization,
          record.defaultQueue,
          record.updatedAt,
          record.updatedBy ?? null,
          serializedPostgresJsonbValue(record, { valueLabel: "Resource Management queue record" }).json
        ]
      );
      await appendPostgresEvent(client, {
        namespace,
        ...tenant,
        area: RESOURCE_MANAGEMENT_AREA,
        eventType: "resource-management.resource-queue.upserted",
        recordId: record.queueId,
        payload: {
          actor: options.actor,
          queueId: record.queueId,
          type: record.type,
          limit: record.limit,
          used: record.used,
          queued: record.queued,
          projectCount: record.projectIds.length
        }
      });
    });
  }

  async getLatestSummarySnapshot(
    namespace: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<ResourceManagementSummarySnapshot | null> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant<ResourceSummarySnapshotRow>(
      this.pool,
      tenant,
      `select snapshot_id, generated_at, project_count, resource_count, payload
       from platform_resource_management_summary_snapshots
       where organization_id = $1 and space_id = $2 and namespace = $3 and is_latest = true
       order by generated_at desc, snapshot_id desc
       limit 1`,
      [tenant.organizationId, tenant.spaceId, namespace]
    );
    const row = result.rows[0];
    return row ? resourceSummarySnapshotFromRow(row) : null;
  }

  async replaceSummarySnapshot(
    namespace: string,
    snapshot: ResourceManagementSummarySnapshot,
    options: PlatformResourceManagementPersistenceWriteOptions
  ): Promise<void> {
    await this.writeResourceManagementTransaction(options, async (client, tenant) => {
      await client.query(
        `update platform_resource_management_summary_snapshots
         set is_latest = false
         where organization_id = $1 and space_id = $2 and namespace = $3 and is_latest = true`,
        [tenant.organizationId, tenant.spaceId, namespace]
      );
      await client.query(
        `insert into platform_resource_management_summary_snapshots
          (organization_id, space_id, namespace, snapshot_id, is_latest, generated_at,
           project_count, resource_count, payload, created_by)
         values ($1, $2, $3, $4, true, $5, $6, $7, $8::jsonb, $9)
         on conflict (organization_id, space_id, namespace, snapshot_id)
         do update set is_latest = true,
                       generated_at = excluded.generated_at,
                       project_count = excluded.project_count,
                       resource_count = excluded.resource_count,
                       payload = excluded.payload,
                       created_by = excluded.created_by`,
        [
          tenant.organizationId,
          tenant.spaceId,
          namespace,
          snapshot.snapshotId,
          snapshot.generatedAt,
          snapshot.projectCount,
          snapshot.resourceCount,
          serializedPostgresJsonbValue(snapshot.summary, { valueLabel: "Resource Management summary" }).json,
          options.actor ?? null
        ]
      );
    });
  }

  async compactSummarySnapshots(namespace: string, options: ResourceManagementSummarySnapshotCompactionOptions = {}) {
    await this.ready();
    const retainedSnapshots = resourceSummaryRetainedSnapshots(options.retainSnapshots);
    const limit = resourceSummaryPruneBatchSize(options.limit);
    const client = await this.pool.connect();
    let operationFailed = false;
    try {
      await client.query("begin");
      for (const statement of writeBatchTransactionGuardStatements()) {
        await client.query(statement);
      }
      const tenant = await setPostgresTenantContext(client, options);
      const latest = await client.query(
        `select snapshot_id
         from platform_resource_management_summary_snapshots
         where organization_id = $1 and space_id = $2 and namespace = $3 and is_latest = true
         order by generated_at desc, snapshot_id desc
         limit 1`,
        [tenant.organizationId, tenant.spaceId, namespace]
      );
      const latestSnapshotId = latest.rows[0]?.snapshot_id ? String(latest.rows[0].snapshot_id) : undefined;
      if (!latestSnapshotId) {
        await client.query("commit");
        return {
          retainedSnapshots,
          staleSnapshotIds: [],
          snapshotRowsDeleted: 0
        };
      }
      const staleSnapshotResult = await client.query(
        `with ranked as (
           select snapshot_id,
                  row_number() over (order by generated_at desc, snapshot_id desc) as snapshot_rank
           from platform_resource_management_summary_snapshots
           where organization_id = $1
             and space_id = $2
             and namespace = $3
             and is_latest = false
             and snapshot_id <> $4
         ),
         selected as (
           select snapshot_id
           from ranked
           where snapshot_rank > $5
           order by snapshot_rank asc
           limit $6
         )
         select snapshots.snapshot_id
         from platform_resource_management_summary_snapshots snapshots
         join selected on selected.snapshot_id = snapshots.snapshot_id
         where snapshots.organization_id = $1 and snapshots.space_id = $2 and snapshots.namespace = $3
         for update of snapshots skip locked`,
        [tenant.organizationId, tenant.spaceId, namespace, latestSnapshotId, retainedSnapshots, limit]
      );
      const staleSnapshotIds = staleSnapshotResult.rows.map((row) => String(row.snapshot_id)).filter(Boolean);
      if (!staleSnapshotIds.length) {
        await client.query("commit");
        return {
          latestSnapshotId,
          retainedSnapshots,
          staleSnapshotIds: [],
          snapshotRowsDeleted: 0
        };
      }
      const deleted = await client.query(
        `delete from platform_resource_management_summary_snapshots
         where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id = any($4::text[])`,
        [tenant.organizationId, tenant.spaceId, namespace, staleSnapshotIds]
      );
      await client.query("commit");
      return {
        latestSnapshotId,
        retainedSnapshots,
        staleSnapshotIds,
        snapshotRowsDeleted: deleted.rowCount ?? 0
      };
    } catch (error) {
      operationFailed = true;
      await client.query("rollback");
      throw error;
    } finally {
      await releasePostgresTenantClient(client, operationFailed);
    }
  }

  private async writeResourceManagementTransaction<T>(
    options: PlatformResourceManagementPersistenceWriteOptions,
    task: (client: pg.PoolClient, tenant: ReturnType<typeof platformTenantScope>) => Promise<T>
  ): Promise<T> {
    await this.ready();
    const client = await this.pool.connect();
    let operationFailed = false;
    try {
      await client.query("begin");
      for (const statement of writeBatchTransactionGuardStatements()) {
        await client.query(statement);
      }
      const tenant = await setPostgresTenantContext(client, platformTenantScope(options.tenant));
      const result = await task(client, tenant);
      await client.query("commit");
      return result;
    } catch (error) {
      operationFailed = true;
      await client.query("rollback");
      throw error;
    } finally {
      await releasePostgresTenantClient(client, operationFailed);
    }
  }
}

interface ResourceManagementPayloadRow<T> extends pg.QueryResultRow {
  payload: T;
}

interface ResourceSummarySnapshotRow extends pg.QueryResultRow {
  snapshot_id: unknown;
  generated_at: unknown;
  project_count: unknown;
  resource_count: unknown;
  payload: unknown;
}

function resourceSummarySnapshotFromRow(row: ResourceSummarySnapshotRow): ResourceManagementSummarySnapshot {
  return {
    snapshotId: String(row.snapshot_id),
    generatedAt: row.generated_at instanceof Date ? row.generated_at.toISOString() : String(row.generated_at),
    projectCount: Number(row.project_count ?? 0),
    resourceCount: Number(row.resource_count ?? 0),
    summary: row.payload as ResourceManagementSummarySnapshot["summary"]
  };
}

function addOptionalFilter(where: string[], params: unknown[], column: string, value: string | undefined): void {
  if (!value) return;
  params.push(value);
  where.push(`${column} = $${params.length}`);
}

function addOptionalLimit(params: unknown[], value: number | undefined): string {
  if (value === undefined) return "";
  const limit = Math.max(1, Math.min(Math.trunc(value), 5000));
  params.push(limit);
  return ` limit $${params.length}`;
}

function resourceSummaryRetainedSnapshots(value: number | undefined): number {
  return boundedEnvInteger(
    value ?? envValue("PLATFORM_RESOURCE_SUMMARY_RETAINED_SNAPSHOTS"),
    3,
    1,
    100
  );
}

function resourceSummaryPruneBatchSize(value: number | undefined): number {
  return boundedEnvInteger(
    value ?? envValue("PLATFORM_RESOURCE_SUMMARY_PRUNE_BATCH_SIZE"),
    5,
    1,
    100
  );
}

function boundedEnvInteger(
  value: string | number | undefined,
  fallback: number,
  min: number,
  max: number
): number {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(parsed)));
}
