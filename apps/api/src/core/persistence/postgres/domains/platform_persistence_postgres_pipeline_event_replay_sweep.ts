import type pg from "pg";
import type {
  PipelineEventReplayGovernanceResourceSweepRecord
} from "../../../../pipeline/scheduling/event_replay_governance_persistence.js";
import type {
  PipelineEventReplayGovernanceSchedulerRunEvidence
} from "../../../../pipeline/scheduling/event_replay_governance_scheduler.js";
import { writeBatchTransactionGuardStatements } from "../platform_persistence_postgres_model.js";
import {
  serializedPostgresJsonbBatches,
  serializedPostgresJsonbValue
} from "../platform_persistence_postgres_jsonb_batches.js";

interface ReplayTenant {
  organizationId: string;
  spaceId: string;
}

const MAX_EVIDENCE_ROWS = 1_000;
const EVIDENCE_DELETE_BATCH = 1_000;

async function writeTransaction<T>(client: pg.PoolClient, task: () => Promise<T>): Promise<T> {
  await client.query("begin");
  try {
    for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
    const result = await task();
    await client.query("commit");
    return result;
  } catch (error) {
    await client.query("rollback");
    throw error;
  }
}

export async function beginPostgresPipelineReplaySweep(
  client: pg.PoolClient,
  tenant: ReplayTenant,
  runId: string,
  startedAt: string
): Promise<void> {
  await writeTransaction(client, async () => {
    await client.query(
      `delete from platform_pipeline_replay_sweeps
       where organization_id = $1 and space_id = $2
         and (run_id = $3 or created_at < $4::timestamptz - interval '1 day')`,
      [tenant.organizationId, tenant.spaceId, runId, startedAt]
    );
    await client.query(
      `insert into platform_pipeline_replay_sweeps
        (organization_id, space_id, run_id, started_at)
       values ($1, $2, $3, $4::timestamptz)`,
      [tenant.organizationId, tenant.spaceId, runId, startedAt]
    );
  });
}

export async function stagePostgresPipelineReplayResource(
  client: pg.PoolClient,
  tenant: ReplayTenant,
  record: PipelineEventReplayGovernanceResourceSweepRecord
): Promise<void> {
  validateResourceSweepRecord(record);
  await writeTransaction(client, async () => {
    const scope = [tenant.organizationId, tenant.spaceId, record.runId, record.projectId, record.resourceId];
    await client.query(
      `insert into platform_pipeline_replay_sweep_resources
        (organization_id, space_id, run_id, project_id, resource_id, scan_status)
       values ($1, $2, $3, $4, $5, $6)
       on conflict (organization_id, space_id, run_id, project_id, resource_id)
       do update set scan_status = excluded.scan_status, created_at = now()`,
      [...scope, record.scanStatus]
    );
    await client.query(
      `delete from platform_pipeline_replay_sweep_statuses
       where organization_id = $1 and space_id = $2 and run_id = $3
         and project_id = $4 and resource_id = $5`,
      scope
    );
    await client.query(
      `delete from platform_pipeline_replay_sweep_alerts
       where organization_id = $1 and space_id = $2 and run_id = $3
         and project_id = $4 and resource_id = $5`,
      scope
    );
    for (const batch of serializedPostgresJsonbBatches(record.statuses, (status) => ({
      output_id: status.outputId,
      status: status.status
    }), { rowLabel: (row) => row.output_id })) {
      await client.query(
        `insert into platform_pipeline_replay_sweep_statuses
          (organization_id, space_id, run_id, project_id, resource_id, output_id, status)
         select $1, $2, $3, $4, $5, row.output_id, row.status
         from jsonb_to_recordset($6::jsonb) as row(output_id text, status text)`,
        [...scope, batch.json]
      );
    }
    for (const batch of serializedPostgresJsonbBatches(record.alerts, (alert) => ({
      event_id: alert.eventId,
      occurred_at: alert.timestamp,
      payload: alert
    }), { rowLabel: (row) => row.event_id })) {
      await client.query(
        `insert into platform_pipeline_replay_sweep_alerts
          (organization_id, space_id, run_id, project_id, resource_id, event_id, occurred_at, payload)
         select $1, $2, $3, $4, $5, row.event_id, row.occurred_at::timestamptz, row.payload
         from jsonb_to_recordset($6::jsonb) as row(event_id text, occurred_at text, payload jsonb)`,
        [...scope, batch.json]
      );
    }
  });
}

export async function completePostgresPipelineReplaySweep(
  client: pg.PoolClient,
  tenant: ReplayTenant,
  run: PipelineEventReplayGovernanceSchedulerRunEvidence
): Promise<void> {
  await writeTransaction(client, async () => {
    const locked = await client.query(
      `select 1
       from platform_pipeline_replay_sweeps
       where organization_id = $1 and space_id = $2 and run_id = $3
       for update`,
      [tenant.organizationId, tenant.spaceId, run.runId]
    );
    if (locked.rowCount !== 1) throw new Error(`Pipeline replay sweep is not staged: ${run.runId}`);

    await client.query(
      `insert into platform_pipeline_replay_resources
        (organization_id, space_id, project_id, resource_id, updated_at)
       select organization_id, space_id, project_id, resource_id, $4::timestamptz
       from platform_pipeline_replay_sweep_resources
       where organization_id = $1 and space_id = $2 and run_id = $3
       on conflict (organization_id, space_id, project_id, resource_id)
       do update set updated_at = excluded.updated_at`,
      [tenant.organizationId, tenant.spaceId, run.runId, run.finishedAt]
    );
    await client.query(
      `insert into platform_pipeline_replay_statuses
        (organization_id, space_id, project_id, resource_id, output_id, status, updated_at)
       select staged.organization_id, staged.space_id, staged.project_id, staged.resource_id,
              staged.output_id, staged.status, $4::timestamptz
       from platform_pipeline_replay_sweep_statuses staged
       join platform_pipeline_replay_sweep_resources resource
         using (organization_id, space_id, run_id, project_id, resource_id)
       where staged.organization_id = $1 and staged.space_id = $2 and staged.run_id = $3
         and resource.scan_status = 'completed'
       on conflict (organization_id, space_id, project_id, resource_id, output_id)
       do update set status = excluded.status, updated_at = excluded.updated_at
       where platform_pipeline_replay_statuses.status is distinct from excluded.status`,
      [tenant.organizationId, tenant.spaceId, run.runId, run.finishedAt]
    );
    await client.query(
      `delete from platform_pipeline_replay_statuses current_status
       using platform_pipeline_replay_sweep_resources resource
       where resource.organization_id = $1 and resource.space_id = $2 and resource.run_id = $3
         and resource.scan_status = 'completed'
         and current_status.organization_id = resource.organization_id
         and current_status.space_id = resource.space_id
         and current_status.project_id = resource.project_id
         and current_status.resource_id = resource.resource_id
         and not exists (
           select 1
           from platform_pipeline_replay_sweep_statuses staged
           where staged.organization_id = resource.organization_id
             and staged.space_id = resource.space_id
             and staged.run_id = resource.run_id
             and staged.project_id = resource.project_id
             and staged.resource_id = resource.resource_id
             and staged.output_id = current_status.output_id
         )`,
      [tenant.organizationId, tenant.spaceId, run.runId]
    );
    await client.query(
      `delete from platform_pipeline_replay_statuses current_status
       using platform_pipeline_replay_resources current_resource
       where current_resource.organization_id = $1 and current_resource.space_id = $2
         and current_status.organization_id = current_resource.organization_id
         and current_status.space_id = current_resource.space_id
         and current_status.project_id = current_resource.project_id
         and current_status.resource_id = current_resource.resource_id
         and not exists (
           select 1
           from platform_pipeline_replay_sweep_resources staged_resource
           where staged_resource.organization_id = current_resource.organization_id
             and staged_resource.space_id = current_resource.space_id
             and staged_resource.run_id = $3
             and staged_resource.project_id = current_resource.project_id
             and staged_resource.resource_id = current_resource.resource_id
         )`,
      [tenant.organizationId, tenant.spaceId, run.runId]
    );
    await client.query(
      `delete from platform_pipeline_replay_resources current_resource
       where current_resource.organization_id = $1 and current_resource.space_id = $2
         and not exists (
           select 1
           from platform_pipeline_replay_sweep_resources staged_resource
           where staged_resource.organization_id = current_resource.organization_id
             and staged_resource.space_id = current_resource.space_id
             and staged_resource.run_id = $3
             and staged_resource.project_id = current_resource.project_id
             and staged_resource.resource_id = current_resource.resource_id
         )`,
      [tenant.organizationId, tenant.spaceId, run.runId]
    );
    await client.query(
      `insert into platform_pipeline_replay_alerts
        (organization_id, space_id, event_id, occurred_at, payload)
       select organization_id, space_id, event_id, occurred_at, payload
       from platform_pipeline_replay_sweep_alerts
       where organization_id = $1 and space_id = $2 and run_id = $3
       on conflict (organization_id, space_id, event_id) do nothing`,
      [tenant.organizationId, tenant.spaceId, run.runId]
    );
    await client.query(
      `insert into platform_pipeline_replay_runs
        (organization_id, space_id, run_id, started_at, finished_at, payload)
       values ($1, $2, $3, $4::timestamptz, $5::timestamptz, $6::jsonb)
       on conflict (organization_id, space_id, run_id) do nothing`,
      [
        tenant.organizationId,
        tenant.spaceId,
        run.runId,
        run.startedAt,
        run.finishedAt,
        serializedPostgresJsonbValue(run, { valueLabel: "Pipeline replay run" }).json
      ]
    );
    await pruneReplayEvidence(client, tenant, "platform_pipeline_replay_alerts", "occurred_at", "event_id");
    await pruneReplayEvidence(client, tenant, "platform_pipeline_replay_runs", "finished_at", "run_id");
    await client.query(
      `delete from platform_pipeline_replay_sweeps
       where organization_id = $1 and space_id = $2 and run_id = $3`,
      [tenant.organizationId, tenant.spaceId, run.runId]
    );
  });
}

export async function abortPostgresPipelineReplaySweep(
  client: pg.PoolClient,
  tenant: ReplayTenant,
  runId: string
): Promise<void> {
  await writeTransaction(client, async () => {
    await client.query(
      `delete from platform_pipeline_replay_sweeps
       where organization_id = $1 and space_id = $2 and run_id = $3`,
      [tenant.organizationId, tenant.spaceId, runId]
    );
  });
}

function validateResourceSweepRecord(record: PipelineEventReplayGovernanceResourceSweepRecord): void {
  if (record.scanStatus === "failed" && (record.statuses.length || record.alerts.length)) {
    throw new Error("Failed Pipeline replay resources cannot stage partial statuses or alerts.");
  }
  const outputIds = new Set<string>();
  for (const status of record.statuses) {
    if (status.projectId !== record.projectId || status.resourceId !== record.resourceId) {
      throw new Error("Pipeline replay staged status does not match its resource scope.");
    }
    if (outputIds.has(status.outputId)) throw new Error(`Duplicate Pipeline replay output: ${status.outputId}`);
    outputIds.add(status.outputId);
  }
  for (const alert of record.alerts) {
    if (alert.projectId !== record.projectId || alert.resourceId !== record.resourceId) {
      throw new Error("Pipeline replay staged alert does not match its resource scope.");
    }
  }
}

async function pruneReplayEvidence(
  client: pg.PoolClient,
  tenant: ReplayTenant,
  table: "platform_pipeline_replay_alerts" | "platform_pipeline_replay_runs",
  timeColumn: "occurred_at" | "finished_at",
  idColumn: "event_id" | "run_id"
): Promise<void> {
  await client.query(
    `with retained as materialized (
       select ${idColumn}
       from ${table}
       where organization_id = $1 and space_id = $2
       order by ${timeColumn} desc, ${idColumn} desc
       limit $3
     ), candidates as (
       select target.ctid
       from ${table} target
       where target.organization_id = $1 and target.space_id = $2
         and not exists (select 1 from retained where retained.${idColumn} = target.${idColumn})
       order by target.${timeColumn} asc, target.${idColumn} asc
       limit $4
     )
     delete from ${table} target
     using candidates
     where target.ctid = candidates.ctid`,
    [tenant.organizationId, tenant.spaceId, MAX_EVIDENCE_ROWS, EVIDENCE_DELETE_BATCH]
  );
}
