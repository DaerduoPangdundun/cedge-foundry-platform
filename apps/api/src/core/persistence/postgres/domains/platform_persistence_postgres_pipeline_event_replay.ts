import pg from "pg";
import type {
  PipelineEventReplayGovernancePersistence,
  PipelineEventReplayGovernanceResourceSweepRecord,
  PipelineEventReplayGovernanceStatusRecord
} from "../../../../pipeline/scheduling/event_replay_governance_persistence.js";
import type {
  PipelineEventReplayGovernanceAlertEvent,
  PipelineEventReplayGovernanceSchedulerRunEvidence
} from "../../../../pipeline/scheduling/event_replay_governance_scheduler.js";
import {
  platformSystemTenantScope
} from "../../../../platform/tenancy/platform_tenant_scope.js";
import { serializedPostgresJsonbBatches } from "../platform_persistence_postgres_jsonb_batches.js";
import { queryPostgresTenant, withPostgresTenantClient } from "../platform_persistence_postgres_tenant.js";
import {
  abortPostgresPipelineReplaySweep,
  beginPostgresPipelineReplaySweep,
  completePostgresPipelineReplaySweep,
  stagePostgresPipelineReplayResource
} from "./platform_persistence_postgres_pipeline_event_replay_sweep.js";

const DEFAULT_ALERT_LIMIT = 50;
const DEFAULT_RUN_LIMIT = 20;
const MAX_READ_LIMIT = 1_000;

export class PostgresPipelineEventReplayGovernancePersistence implements PipelineEventReplayGovernancePersistence {
  constructor(
    private readonly pool: pg.Pool,
    private readonly ready: () => Promise<void>
  ) {}

  async beginSweep(runId: string, startedAt: string): Promise<void> {
    await this.ready();
    await withPostgresTenantClient(this.pool, platformSystemTenantScope(), (client, tenant) =>
      beginPostgresPipelineReplaySweep(client, tenant, runId, startedAt));
  }

  async loadStatuses(records: PipelineEventReplayGovernanceStatusRecord[]): Promise<PipelineEventReplayGovernanceStatusRecord[]> {
    await this.ready();
    if (!records.length) return [];
    return withPostgresTenantClient(this.pool, platformSystemTenantScope(), async (client, tenant) => {
      const statuses: PipelineEventReplayGovernanceStatusRecord[] = [];
      for (const batch of serializedPostgresJsonbBatches(records, (record) => ({
        project_id: record.projectId,
        resource_id: record.resourceId,
        output_id: record.outputId
      }), { rowLabel: (row) => `${row.project_id}:${row.resource_id}:${row.output_id}` })) {
        const result = await client.query<PipelineEventReplayGovernanceStatusRecord>(
          `select current.project_id as "projectId", current.resource_id as "resourceId",
                  current.output_id as "outputId", current.status
           from jsonb_to_recordset($3::jsonb) as requested(
             project_id text, resource_id text, output_id text
           )
           join platform_pipeline_replay_statuses current
             on current.organization_id = $1 and current.space_id = $2
            and current.project_id = requested.project_id
            and current.resource_id = requested.resource_id
            and current.output_id = requested.output_id`,
          [tenant.organizationId, tenant.spaceId, batch.json]
        );
        statuses.push(...result.rows);
      }
      return statuses;
    });
  }

  async stageResourceSweep(record: PipelineEventReplayGovernanceResourceSweepRecord): Promise<void> {
    await this.ready();
    await withPostgresTenantClient(this.pool, platformSystemTenantScope(), (client, tenant) =>
      stagePostgresPipelineReplayResource(client, tenant, record));
  }

  async completeSweep(run: PipelineEventReplayGovernanceSchedulerRunEvidence): Promise<void> {
    await this.ready();
    await withPostgresTenantClient(this.pool, platformSystemTenantScope(), (client, tenant) =>
      completePostgresPipelineReplaySweep(client, tenant, run));
  }

  async abortSweep(runId: string): Promise<void> {
    await this.ready();
    await withPostgresTenantClient(this.pool, platformSystemTenantScope(), (client, tenant) =>
      abortPostgresPipelineReplaySweep(client, tenant, runId));
  }

  async listAlerts(limit = DEFAULT_ALERT_LIMIT): Promise<PipelineEventReplayGovernanceAlertEvent[]> {
    await this.ready();
    const tenant = platformSystemTenantScope();
    const result = await queryPostgresTenant<{ payload: PipelineEventReplayGovernanceAlertEvent }>(
      this.pool,
      tenant,
      `select payload
       from platform_pipeline_replay_alerts
       where organization_id = $1 and space_id = $2
       order by occurred_at desc, event_id desc
       limit $3`,
      [tenant.organizationId, tenant.spaceId, boundedLimit(limit, DEFAULT_ALERT_LIMIT)]
    );
    return result.rows.map((row) => row.payload);
  }

  async listRuns(limit = DEFAULT_RUN_LIMIT): Promise<PipelineEventReplayGovernanceSchedulerRunEvidence[]> {
    await this.ready();
    const tenant = platformSystemTenantScope();
    const result = await queryPostgresTenant<{ payload: PipelineEventReplayGovernanceSchedulerRunEvidence }>(
      this.pool,
      tenant,
      `select payload
       from platform_pipeline_replay_runs
       where organization_id = $1 and space_id = $2
       order by finished_at desc, run_id desc
       limit $3`,
      [tenant.organizationId, tenant.spaceId, boundedLimit(limit, DEFAULT_RUN_LIMIT)]
    );
    return result.rows.map((row) => row.payload);
  }
}

function boundedLimit(value: unknown, fallback: number): number {
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return fallback;
  return Math.min(Math.floor(numeric), MAX_READ_LIMIT);
}
