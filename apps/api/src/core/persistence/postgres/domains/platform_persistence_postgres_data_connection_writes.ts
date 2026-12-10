import pg from 'pg';
import type {
  DataConnectionOperationRecord,
  DataConnectionMirrorSchemaReviewRecord,
  DataConnectionMirrorSchemaSnapshotRecord,
  DataConnectionSourceMirrorCheckpointRecord,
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
  DataConnectionMirrorSchemaReviewFilters,
  DataConnectionMirrorSchemaReviewUpsertOperation,
  DataConnectionMirrorSchemaSnapshotFilters,
  DataConnectionMirrorSchemaSnapshotUpsertOperation,
  DataConnectionOperationUpsertOperation,
  DataConnectionSourceMirrorCheckpointFilters,
  DataConnectionSourceMirrorCheckpointUpsertOperation,
  DataConnectionSourceMirrorAlertNotificationUpsertOperation,
  DataConnectionSourceMirrorAlertSubscriptionUpsertOperation,
  DataConnectionSourceMirrorAlertUpsertOperation,
  DataConnectionSourceMirrorFilters,
  DataConnectionSourceMirrorGovernanceFilters,
  DataConnectionSourceMirrorHealthFilters,
  DataConnectionSourceMirrorRunFilters,
  DataConnectionSourceMirrorRunUpsertOperation,
  DataConnectionSourceMirrorUpsertOperation,
  DataConnectionSyncScheduleDeleteOperation,
  DataConnectionSyncScheduleUpsertOperation,
  DataConnectionSyncSnapshotUpsertOperation,
  DataConnectionSyncRunUpsertOperation,
  DataConnectionWriteBackProposalUpsertOperation
} from '../../platform_persistence_extensions.js';
import type { DataConnectionProjectScope } from '../../platform_persistence_extensions.js';
import { PlatformPersistenceConflictError } from '../../platform_persistence_helpers.js';
import { mergeSourceMirrorCheckpointFromRun } from '../../platform_source_mirror_checkpoint_state.js';
import {
  mappedPostgresValues,
  serializedPostgresJsonbValue
} from '../platform_persistence_postgres_jsonb_batches.js';
import {
  setPostgresTenantContext
} from '../platform_persistence_postgres_tenant.js';
import {
  DATA_CONNECTION_OPERATION_EXECUTION_KIND,
  DATA_CONNECTION_SOURCE_MIRROR_RUN_EXECUTION_KIND,
  DATA_CONNECTION_SYNC_RUN_EXECUTION_KIND,
  DATA_CONNECTION_SYNC_SNAPSHOT_EXECUTION_KIND,
  dataConnectionOperationExecutionInput,
  dataConnectionSourceMirrorRunExecutionInput,
  dataConnectionSyncRunExecutionInput,
  dataConnectionSyncSnapshotExecutionInput,
  registerDataConnectionExecutionKind,
  registerDataConnectionExecutionKindsForOperations
} from './platform_persistence_postgres_data_connection_executions.js';
import {
  upsertPostgresPlatformExecution,
  upsertPostgresPlatformExecutions
} from './platform_persistence_postgres_execution_kernel.js';
export async function upsertPostgresDataConnectionOperation(
  client: pg.PoolClient,
  operation: DataConnectionOperationUpsertOperation
): Promise<void> {
  await registerDataConnectionExecutionKind(
    client,
    operation,
    DATA_CONNECTION_OPERATION_EXECUTION_KIND,
    operation.operation.finishedAt
  );
  await upsertPostgresPlatformExecution(client, dataConnectionOperationExecutionInput(operation));
}

export async function upsertPostgresDataConnectionOperations(
  client: pg.PoolClient,
  operations: DataConnectionOperationUpsertOperation[]
): Promise<void> {
  if (!operations.length) return;
  await registerDataConnectionExecutionKindsForOperations(
    client,
    operations,
    DATA_CONNECTION_OPERATION_EXECUTION_KIND,
    (operation) => operation.operation.finishedAt
  );
  await upsertPostgresPlatformExecutions(client, mappedPostgresValues(operations, dataConnectionOperationExecutionInput));
}

export async function upsertPostgresDataConnectionSyncRun(
  client: pg.PoolClient,
  operation: DataConnectionSyncRunUpsertOperation
): Promise<void> {
  await registerDataConnectionExecutionKind(
    client,
    operation,
    DATA_CONNECTION_SYNC_RUN_EXECUTION_KIND,
    operation.run.finishedAt
  );
  await upsertPostgresPlatformExecution(client, dataConnectionSyncRunExecutionInput(operation));
}

export async function upsertPostgresDataConnectionSyncRuns(
  client: pg.PoolClient,
  operations: DataConnectionSyncRunUpsertOperation[]
): Promise<void> {
  if (!operations.length) return;
  await registerDataConnectionExecutionKindsForOperations(
    client,
    operations,
    DATA_CONNECTION_SYNC_RUN_EXECUTION_KIND,
    (operation) => operation.run.finishedAt
  );
  await upsertPostgresPlatformExecutions(client, mappedPostgresValues(operations, dataConnectionSyncRunExecutionInput));
}

export async function upsertPostgresDataConnectionSyncSnapshot(
  client: pg.PoolClient,
  operation: DataConnectionSyncSnapshotUpsertOperation
): Promise<void> {
  await registerDataConnectionExecutionKind(
    client,
    operation,
    DATA_CONNECTION_SYNC_SNAPSHOT_EXECUTION_KIND,
    operation.snapshot.finishedAt
  );
  await upsertPostgresPlatformExecution(client, dataConnectionSyncSnapshotExecutionInput(operation));
}

export async function upsertPostgresDataConnectionSyncSnapshots(
  client: pg.PoolClient,
  operations: DataConnectionSyncSnapshotUpsertOperation[]
): Promise<void> {
  if (!operations.length) return;
  await registerDataConnectionExecutionKindsForOperations(
    client,
    operations,
    DATA_CONNECTION_SYNC_SNAPSHOT_EXECUTION_KIND,
    (operation) => operation.snapshot.finishedAt
  );
  await upsertPostgresPlatformExecutions(client, mappedPostgresValues(operations, dataConnectionSyncSnapshotExecutionInput));
}

export async function upsertPostgresDataConnectionWriteBackProposal(
  client: pg.PoolClient,
  operation: DataConnectionWriteBackProposalUpsertOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const proposal = operation.proposal;
  const identity = [tenant.organizationId, tenant.spaceId, operation.namespace, proposal.proposalId];
  const fields = Object.entries({
    status: proposal.status,
    project_id: proposal.projectId ?? null,
    resource_id: proposal.resourceId ?? null,
    resource_type: proposal.resourceType ?? null,
    source_type_id: proposal.sourceTypeId,
    source_id: proposal.sourceId ?? null,
    object_ref: proposal.objectRef,
    operation_id: proposal.operationId,
    execution_operation_id: proposal.executionOperationId ?? null,
    action: proposal.action,
    execution_mode: proposal.executionMode,
    target: proposal.target,
    dry_run: proposal.dryRun,
    approval_required: proposal.approvalRequired,
    record_count: proposal.recordCount,
    blocked_count: proposal.blockedCount,
    completed_count: proposal.completedCount,
    created_at: proposal.createdAt,
    updated_at: writeBackProposalUpdatedAt(proposal),
    decided_at: proposal.decidedAt ?? null,
    executed_at: proposal.executedAt ?? null,
    reconciled_at: proposal.reconciledAt ?? null,
    next_retry_at: proposal.nextRetryAt ?? null,
    payload: serializedPostgresJsonbValue(proposal, { valueLabel: 'Data Connection writeback proposal' }).json
  });
  const mutableFields = fields.filter(([column]) => column !== 'created_at');
  let result: pg.QueryResult;
  if (operation.expectedExecutionDispatchId === undefined) {
    const params = [...identity, ...fields.map(([, value]) => value)];
    result = await client.query(
      `insert into platform_data_connection_writeback_proposals as persisted
         (organization_id, space_id, namespace, proposal_id, ${fields.map(([column]) => column).join(', ')})
       values (${params.map((_, index) => `$${index + 1}`).join(', ')})
       on conflict (organization_id, space_id, namespace, proposal_id)
       do update set ${mutableFields.map(([column]) => `${column} = excluded.${column}`).join(', ')}
       where nullif(persisted.payload -> 'executionDispatch', 'null'::jsonb) is null`,
      params
    );
  } else {
    const params = [...identity, ...mutableFields.map(([, value]) => value), operation.expectedExecutionDispatchId];
    result = await client.query(
      `update platform_data_connection_writeback_proposals
       set ${mutableFields.map(([column], index) => `${column} = $${identity.length + index + 1}`).join(', ')}
       where organization_id = $1 and space_id = $2 and namespace = $3 and proposal_id = $4
         and payload #> '{executionDispatch,state}' = '"dispatching"'::jsonb
         and payload #> '{executionDispatch,dispatchId}' = to_jsonb($${params.length}::text)`,
      params
    );
  }
  if (result.rowCount !== 1) {
    throw new PlatformPersistenceConflictError('Data Connection writeback proposal execution dispatch changed before write');
  }
}

export async function upsertPostgresDataConnectionSyncSchedule(
  client: pg.PoolClient,
  operation: DataConnectionSyncScheduleUpsertOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const schedule = operation.schedule;
  await client.query(
    `insert into platform_data_connection_sync_schedules
      (organization_id, space_id, namespace, schedule_id, sync_id, source_id, status, project_id,
       resource_id, resource_type, interval_ms, next_run_at, last_run_at, dry_run, created_at,
       updated_at, payload)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::timestamptz,
             $13::timestamptz, $14, $15::timestamptz, $16::timestamptz, $17::jsonb)
     on conflict (organization_id, space_id, namespace, schedule_id)
     do update set sync_id = excluded.sync_id,
                   source_id = excluded.source_id,
                   status = excluded.status,
                   project_id = excluded.project_id,
                   resource_id = excluded.resource_id,
                   resource_type = excluded.resource_type,
                   interval_ms = excluded.interval_ms,
                   next_run_at = excluded.next_run_at,
                   last_run_at = excluded.last_run_at,
                   dry_run = excluded.dry_run,
                   updated_at = excluded.updated_at,
                   payload = excluded.payload`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      schedule.scheduleId,
      schedule.syncId,
      schedule.sourceId,
      schedule.status,
      schedule.projectId ?? null,
      schedule.resourceId ?? null,
      schedule.resourceType ?? null,
      schedule.intervalMs,
      schedule.nextRunAt,
      schedule.lastRunAt ?? null,
      schedule.dryRun,
      schedule.createdAt,
      schedule.updatedAt,
      serializedPostgresJsonbValue(schedule, { valueLabel: 'Data Connection sync schedule' }).json
    ]
  );
}

export async function deletePostgresDataConnectionSyncSchedule(
  client: pg.PoolClient,
  operation: DataConnectionSyncScheduleDeleteOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  await client.query(
    `delete from platform_data_connection_sync_schedules
     where organization_id = $1 and space_id = $2 and namespace = $3 and schedule_id = $4`,
    [tenant.organizationId, tenant.spaceId, operation.namespace, operation.scheduleId]
  );
}

export async function upsertPostgresDataConnectionSourceMirror(
  client: pg.PoolClient,
  operation: DataConnectionSourceMirrorUpsertOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const mirror = operation.mirror;
  await client.query(
    `insert into platform_data_connection_source_mirrors
      (organization_id, space_id, namespace, mirror_id, source_id, source_instance_id, status, mode,
       project_id, resource_id, resource_type, target_dataset_id, target_object_type_id, checkpoint,
       watermark, schema_version, schema_digest, last_successful_run_at, last_failed_run_at,
       lag_seconds, rows_mirrored, bytes_mirrored, created_at, updated_at, payload)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15,
             $16, $17, $18::timestamptz, $19::timestamptz, $20, $21, $22,
             $23::timestamptz, $24::timestamptz, $25::jsonb)
     on conflict (organization_id, space_id, namespace, mirror_id)
     do update set source_id = excluded.source_id,
                   source_instance_id = excluded.source_instance_id,
                   status = excluded.status,
                   mode = excluded.mode,
                   project_id = excluded.project_id,
                   resource_id = excluded.resource_id,
                   resource_type = excluded.resource_type,
                   target_dataset_id = excluded.target_dataset_id,
                   target_object_type_id = excluded.target_object_type_id,
                   checkpoint = excluded.checkpoint,
                   watermark = excluded.watermark,
                   schema_version = excluded.schema_version,
                   schema_digest = excluded.schema_digest,
                   last_successful_run_at = excluded.last_successful_run_at,
                   last_failed_run_at = excluded.last_failed_run_at,
                   lag_seconds = excluded.lag_seconds,
                   rows_mirrored = excluded.rows_mirrored,
                   bytes_mirrored = excluded.bytes_mirrored,
                   updated_at = excluded.updated_at,
                   payload = excluded.payload`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      mirror.mirrorId,
      mirror.sourceId,
      mirror.sourceInstanceId ?? null,
      mirror.status,
      mirror.mode,
      mirror.projectId ?? null,
      mirror.resourceId ?? null,
      mirror.resourceType ?? null,
      mirror.targetDatasetId ?? null,
      mirror.targetObjectTypeId ?? null,
      mirror.checkpoint ?? null,
      mirror.watermark ?? null,
      mirror.schemaVersion ?? null,
      mirror.schemaDigest ?? null,
      mirror.lastSuccessfulRunAt ?? null,
      mirror.lastFailedRunAt ?? null,
      mirror.lagSeconds ?? null,
      mirror.rowsMirrored ?? null,
      mirror.bytesMirrored ?? null,
      mirror.createdAt,
      mirror.updatedAt,
      serializedPostgresJsonbValue(mirror, { valueLabel: 'Data Connection source mirror' }).json
    ]
  );
}

export async function upsertPostgresDataConnectionSourceMirrorRun(
  client: pg.PoolClient,
  operation: DataConnectionSourceMirrorRunUpsertOperation
): Promise<void> {
  await registerDataConnectionExecutionKind(
    client,
    operation,
    DATA_CONNECTION_SOURCE_MIRROR_RUN_EXECUTION_KIND,
    operation.run.finishedAt ?? operation.run.startedAt
  );
  await upsertPostgresPlatformExecution(client, dataConnectionSourceMirrorRunExecutionInput(operation));
}

export async function upsertPostgresDataConnectionSourceMirrorCheckpoint(
  client: pg.PoolClient,
  operation: DataConnectionSourceMirrorCheckpointUpsertOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const identity = [tenant.organizationId, tenant.spaceId, operation.namespace, operation.checkpoint.checkpointId];
  let record = operation.checkpoint;
  let saved = false;
  if (operation.fromRun) {
    let current = await lockPostgresSourceMirrorCheckpoint(client, identity);
    if (!current) {
      saved = await writePostgresSourceMirrorCheckpointRecord(client, identity, record, undefined, true);
      if (!saved) current = await lockPostgresSourceMirrorCheckpoint(client, identity);
    }
    if (current) record = mergeSourceMirrorCheckpointFromRun(current, record);
    else if (!saved) throw new PlatformPersistenceConflictError('Data Connection source mirror checkpoint changed during publication');
  }
  if (!saved && !await writePostgresSourceMirrorCheckpointRecord(client, identity, record, operation.expectedCheckpoint)) {
    throw new PlatformPersistenceConflictError('Data Connection source mirror checkpoint changed before write');
  }
  const checkpoint = operation.checkpoint;
  if (checkpoint.status === "ready" && checkpoint.lastSuccessfulRunId) {
    await client.query(
      `update platform_data_connection_mirror_schema_reviews
          set status = 'superseded',
              decided_at = $12::timestamptz,
              payload = payload || jsonb_build_object(
                'status', 'superseded',
                'decidedAt', $12::text,
                'decidedBy', 'source-mirror-checkpoint',
                'decisionReason', 'Superseded by a newer successful mirror checkpoint generation.'
              )
        where organization_id = $1
          and space_id = $2
          and namespace = $3
          and mirror_id = $4
          and source_id = $5
          and project_id is not distinct from $6
          and resource_id is not distinct from $7
          and resource_type is not distinct from $8
          and (payload ->> 'targetDatasetId') is not distinct from $9
          and (payload ->> 'targetObjectTypeId') is not distinct from $10
          and status = 'pending'
          and run_id <> $11`,
      [
        tenant.organizationId,
        tenant.spaceId,
        operation.namespace,
        checkpoint.mirrorId,
        checkpoint.sourceId,
        checkpoint.projectId ?? null,
        checkpoint.resourceId ?? null,
        checkpoint.resourceType ?? null,
        checkpoint.targetDatasetId ?? null,
        checkpoint.targetObjectTypeId ?? null,
        checkpoint.lastSuccessfulRunId,
        checkpoint.updatedAt
      ]
    );
  }
}

async function lockPostgresSourceMirrorCheckpoint(client: pg.PoolClient, identity: string[]): Promise<DataConnectionSourceMirrorCheckpointRecord | undefined> {
  const result = await client.query<{ payload: DataConnectionSourceMirrorCheckpointRecord }>(
    `select payload from platform_data_connection_source_mirror_checkpoints
     where organization_id = $1 and space_id = $2 and namespace = $3 and checkpoint_id = $4
     for update`, identity
  );
  return result.rows[0]?.payload;
}

async function writePostgresSourceMirrorCheckpointRecord(
  client: pg.PoolClient,
  identity: string[],
  checkpoint: DataConnectionSourceMirrorCheckpointRecord,
  expected?: DataConnectionSourceMirrorCheckpointRecord,
  insertOnly = false
): Promise<boolean> {
  const fields = Object.entries({
    mirror_id: checkpoint.mirrorId,
    source_id: checkpoint.sourceId,
    source_instance_id: checkpoint.sourceInstanceId ?? null,
    status: checkpoint.status,
    mode: checkpoint.mode,
    project_id: checkpoint.projectId ?? null,
    resource_id: checkpoint.resourceId ?? null,
    resource_type: checkpoint.resourceType ?? null,
    target_dataset_id: checkpoint.targetDatasetId ?? null,
    target_object_type_id: checkpoint.targetObjectTypeId ?? null,
    checkpoint: checkpoint.checkpoint ?? null,
    watermark: checkpoint.watermark ?? null,
    replay_from_checkpoint: checkpoint.replayFromCheckpoint ?? null,
    replay_reason: checkpoint.replayReason ?? null,
    schema_version: checkpoint.schemaVersion ?? null,
    schema_digest: checkpoint.schemaDigest ?? null,
    last_run_id: checkpoint.lastRunId ?? null,
    last_successful_run_id: checkpoint.lastSuccessfulRunId ?? null,
    last_successful_run_at: checkpoint.lastSuccessfulRunAt ?? null,
    last_failed_run_id: checkpoint.lastFailedRunId ?? null,
    last_failed_run_at: checkpoint.lastFailedRunAt ?? null,
    lease_owner: checkpoint.leaseOwner ?? null,
    lease_expires_at: checkpoint.leaseExpiresAt ?? null,
    next_run_at: checkpoint.nextRunAt ?? null,
    lag_seconds: checkpoint.lagSeconds ?? null,
    rows_mirrored: checkpoint.rowsMirrored ?? null,
    bytes_mirrored: checkpoint.bytesMirrored ?? null,
    consecutive_failures: checkpoint.consecutiveFailures ?? null,
    created_at: checkpoint.createdAt,
    updated_at: checkpoint.updatedAt,
    payload: serializedPostgresJsonbValue(checkpoint, { valueLabel: 'Data Connection mirror checkpoint' }).json
  });
  const mutableFields = fields.filter(([column]) => column !== 'created_at');
  if (expected) {
    const expectedPayload = serializedPostgresJsonbValue(expected, { valueLabel: 'Current Data Connection mirror checkpoint' }).json;
    const params = [...identity, ...mutableFields.map(([, value]) => value), expectedPayload];
    const result = await client.query(
      `update platform_data_connection_source_mirror_checkpoints
       set ${mutableFields.map(([column], index) => `${column} = $${identity.length + index + 1}`).join(', ')}
       where organization_id = $1 and space_id = $2 and namespace = $3 and checkpoint_id = $4
         and payload = $${params.length}::jsonb`, params
    );
    return result.rowCount === 1;
  }
  const params = [...identity, ...fields.map(([, value]) => value)];
  const conflictAction = insertOnly ? 'nothing' : `update set ${mutableFields.map(([column]) => `${column} = excluded.${column}`).join(', ')}`;
  const result = await client.query(
    `insert into platform_data_connection_source_mirror_checkpoints
       (organization_id, space_id, namespace, checkpoint_id, ${fields.map(([column]) => column).join(', ')})
     values (${params.map((_, index) => `$${index + 1}`).join(', ')})
     on conflict (organization_id, space_id, namespace, checkpoint_id) do ${conflictAction}`, params
  );
  return result.rowCount === 1;
}

export async function upsertPostgresDataConnectionSourceMirrorAlert(
  client: pg.PoolClient,
  operation: DataConnectionSourceMirrorAlertUpsertOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const alert = operation.alert;
  await client.query(
    `insert into platform_data_connection_source_mirror_alerts
      (organization_id, space_id, namespace, alert_id, project_id, resource_id, resource_type,
       source_id, status, severity, payload, opened_at, changed_at, resolved_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb,
             $12::timestamptz, $13::timestamptz, $14::timestamptz)
     on conflict (organization_id, space_id, namespace, alert_id)
     do update set project_id = excluded.project_id,
                   resource_id = excluded.resource_id,
                   resource_type = excluded.resource_type,
                   source_id = excluded.source_id,
                   status = excluded.status,
                   severity = excluded.severity,
                   payload = excluded.payload,
                   opened_at = excluded.opened_at,
                   changed_at = excluded.changed_at,
                   resolved_at = excluded.resolved_at`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      alert.alertId,
      alert.projectId,
      alert.resourceId ?? null,
      alert.resourceType ?? null,
      alert.sourceId,
      alert.status,
      alert.severity,
      serializedPostgresJsonbValue(alert, { valueLabel: 'Data Connection mirror alert' }).json,
      alert.openedAt,
      alert.changedAt,
      alert.resolvedAt ?? null
    ]
  );
  if (operation.event) {
    const event = operation.event;
    await client.query(
      `insert into platform_data_connection_source_mirror_alert_events
        (organization_id, space_id, namespace, event_id, alert_id, project_id, resource_id,
         resource_type, source_id, action, severity, payload, event_timestamp)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13::timestamptz)
       on conflict (organization_id, space_id, namespace, event_id)
       do update set payload = excluded.payload`,
      [
        tenant.organizationId,
        tenant.spaceId,
        operation.namespace,
        event.eventId,
        event.alertId,
        event.projectId,
        event.resourceId ?? null,
        event.resourceType ?? null,
        event.sourceId,
        event.action,
        event.severity,
        serializedPostgresJsonbValue(event, { valueLabel: 'Data Connection mirror event' }).json,
        event.timestamp
      ]
    );
  }
}

export async function upsertPostgresDataConnectionSourceMirrorAlertSubscription(
  client: pg.PoolClient,
  operation: DataConnectionSourceMirrorAlertSubscriptionUpsertOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const subscription = operation.subscription;
  await client.query(
    `insert into platform_data_connection_source_mirror_alert_subscriptions
      (organization_id, space_id, namespace, subscription_id, project_id, resource_id,
       resource_type, source_id, user_id, enabled, minimum_severity, payload, created_at, updated_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb,
             $13::timestamptz, $14::timestamptz)
     on conflict (organization_id, space_id, namespace, subscription_id)
     do update set project_id = excluded.project_id,
                   resource_id = excluded.resource_id,
                   resource_type = excluded.resource_type,
                   source_id = excluded.source_id,
                   user_id = excluded.user_id,
                   enabled = excluded.enabled,
                   minimum_severity = excluded.minimum_severity,
                   payload = excluded.payload,
                   updated_at = excluded.updated_at`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      subscription.subscriptionId,
      subscription.projectId,
      subscription.resourceId ?? null,
      subscription.resourceType ?? null,
      subscription.sourceId,
      subscription.userId,
      subscription.enabled,
      subscription.minimumSeverity,
      serializedPostgresJsonbValue(subscription, { valueLabel: 'Data Connection alert subscription' }).json,
      subscription.createdAt,
      subscription.updatedAt
    ]
  );
}

export async function upsertPostgresDataConnectionSourceMirrorAlertNotification(
  client: pg.PoolClient,
  operation: DataConnectionSourceMirrorAlertNotificationUpsertOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const notification = operation.notification;
  await client.query(
    `insert into platform_data_connection_source_mirror_alert_notifications
      (organization_id, space_id, namespace, notification_id, subscription_id, alert_id, event_id,
       project_id, resource_id, resource_type, source_id, user_id, severity, action, payload, delivered_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14,
             $15::jsonb, $16::timestamptz)
     on conflict (organization_id, space_id, namespace, notification_id)
     do update set payload = excluded.payload`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      notification.notificationId,
      notification.subscriptionId,
      notification.alertId,
      notification.eventId,
      notification.projectId,
      notification.resourceId ?? null,
      notification.resourceType ?? null,
      notification.sourceId,
      notification.userId,
      notification.severity,
      notification.action,
      serializedPostgresJsonbValue(notification, { valueLabel: 'Data Connection alert notification' }).json,
      notification.deliveredAt
    ]
  );
}

export async function upsertPostgresDataConnectionMirrorSchemaSnapshot(
  client: pg.PoolClient,
  operation: DataConnectionMirrorSchemaSnapshotUpsertOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const snapshot = operation.snapshot;
  await client.query(
    `insert into platform_data_connection_mirror_schema_snapshots
      (organization_id, space_id, namespace, snapshot_id, mirror_id, run_id,
       project_id, resource_id, resource_type, source_id, source_instance_id, mode,
       target_dataset_id, target_object_type_id, schema_version, schema_digest,
       previous_schema_digest, field_fingerprint, previous_field_fingerprint,
       change_status, artifact_count, field_count, recorded_at, payload)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14,
             $15, $16, $17, $18, $19, $20, $21, $22, $23::timestamptz, $24::jsonb)
     on conflict (organization_id, space_id, namespace, snapshot_id)
     do update set mirror_id = excluded.mirror_id,
                   run_id = excluded.run_id,
                   project_id = excluded.project_id,
                   resource_id = excluded.resource_id,
                   resource_type = excluded.resource_type,
                   source_id = excluded.source_id,
                   source_instance_id = excluded.source_instance_id,
                   mode = excluded.mode,
                   target_dataset_id = excluded.target_dataset_id,
                   target_object_type_id = excluded.target_object_type_id,
                   schema_version = excluded.schema_version,
                   schema_digest = excluded.schema_digest,
                   previous_schema_digest = excluded.previous_schema_digest,
                   field_fingerprint = excluded.field_fingerprint,
                   previous_field_fingerprint = excluded.previous_field_fingerprint,
                   change_status = excluded.change_status,
                   artifact_count = excluded.artifact_count,
                   field_count = excluded.field_count,
                   recorded_at = excluded.recorded_at,
                   payload = excluded.payload`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      snapshot.snapshotId,
      snapshot.mirrorId,
      snapshot.runId,
      snapshot.projectId ?? null,
      snapshot.resourceId ?? null,
      snapshot.resourceType ?? null,
      snapshot.sourceId,
      snapshot.sourceInstanceId ?? null,
      snapshot.mode,
      snapshot.targetDatasetId ?? null,
      snapshot.targetObjectTypeId ?? null,
      snapshot.schemaVersion ?? null,
      snapshot.schemaDigest ?? null,
      snapshot.previousSchemaDigest ?? null,
      snapshot.fieldFingerprint,
      snapshot.previousFieldFingerprint ?? null,
      snapshot.change.status,
      snapshot.artifactCount,
      snapshot.fieldCount,
      snapshot.recordedAt,
      serializedPostgresJsonbValue(snapshot, { valueLabel: 'Data Connection schema snapshot' }).json
    ]
  );
}

export async function upsertPostgresDataConnectionMirrorSchemaReview(
  client: pg.PoolClient,
  operation: DataConnectionMirrorSchemaReviewUpsertOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const review = operation.review;
  await client.query(
    `insert into platform_data_connection_mirror_schema_reviews
      (organization_id, space_id, namespace, review_id, mirror_id, run_id,
       project_id, resource_id, resource_type, source_id, source_instance_id, status, change_status,
       field_fingerprint, previous_field_fingerprint, schema_digest, previous_schema_digest,
       requested_at, decided_at, payload)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14,
             $15, $16, $17, $18::timestamptz, $19::timestamptz, $20::jsonb)
      on conflict (organization_id, space_id, namespace, review_id)
      do update set mirror_id = excluded.mirror_id,
                    run_id = excluded.run_id,
                   project_id = excluded.project_id,
                    resource_id = excluded.resource_id,
                    resource_type = excluded.resource_type,
                    source_id = excluded.source_id,
                    source_instance_id = excluded.source_instance_id,
                    status = excluded.status,
                   change_status = excluded.change_status,
                   field_fingerprint = excluded.field_fingerprint,
                   previous_field_fingerprint = excluded.previous_field_fingerprint,
                   schema_digest = excluded.schema_digest,
                   previous_schema_digest = excluded.previous_schema_digest,
                   requested_at = excluded.requested_at,
                   decided_at = excluded.decided_at,
                   payload = excluded.payload`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      review.reviewId,
      review.mirrorId,
      review.runId,
      review.projectId ?? null,
      review.resourceId ?? null,
      review.resourceType ?? null,
      review.sourceId,
      review.sourceInstanceId ?? null,
      review.status,
      review.change.status,
      review.fieldFingerprint,
      review.previousFieldFingerprint ?? null,
      review.schemaDigest ?? null,
      review.previousSchemaDigest ?? null,
      review.requestedAt,
      review.decidedAt ?? null,
      serializedPostgresJsonbValue(review, { valueLabel: 'Data Connection schema review' }).json
    ]
  );
}


function writeBackProposalUpdatedAt(proposal: DataConnectionWriteBackProposalRecord): string {
  return proposal.reconciledAt
    ?? proposal.executedAt
    ?? proposal.decidedAt
    ?? proposal.createdAt;
}
