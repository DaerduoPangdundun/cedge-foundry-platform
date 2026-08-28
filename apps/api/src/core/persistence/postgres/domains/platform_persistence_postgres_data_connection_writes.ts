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
  await client.query(
    `insert into platform_data_connection_writeback_proposals
      (organization_id, space_id, namespace, proposal_id, status, project_id, resource_id, resource_type,
       source_type_id, source_id, object_ref, operation_id, execution_operation_id, action, execution_mode,
       target, dry_run, approval_required, record_count, blocked_count, completed_count, created_at,
       updated_at, decided_at, executed_at, reconciled_at, next_retry_at, payload)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16,
             $17, $18, $19, $20, $21, $22::timestamptz, $23::timestamptz, $24::timestamptz,
             $25::timestamptz, $26::timestamptz, $27::timestamptz, $28::jsonb)
     on conflict (organization_id, space_id, namespace, proposal_id)
     do update set status = excluded.status,
                   project_id = excluded.project_id,
                   resource_id = excluded.resource_id,
                   resource_type = excluded.resource_type,
                   source_type_id = excluded.source_type_id,
                   source_id = excluded.source_id,
                   object_ref = excluded.object_ref,
                   operation_id = excluded.operation_id,
                   execution_operation_id = excluded.execution_operation_id,
                   action = excluded.action,
                   execution_mode = excluded.execution_mode,
                   target = excluded.target,
                   dry_run = excluded.dry_run,
                   approval_required = excluded.approval_required,
                   record_count = excluded.record_count,
                   blocked_count = excluded.blocked_count,
                   completed_count = excluded.completed_count,
                   updated_at = excluded.updated_at,
                   decided_at = excluded.decided_at,
                   executed_at = excluded.executed_at,
                   reconciled_at = excluded.reconciled_at,
                   next_retry_at = excluded.next_retry_at,
                   payload = excluded.payload`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      proposal.proposalId,
      proposal.status,
      proposal.projectId ?? null,
      proposal.resourceId ?? null,
      proposal.resourceType ?? null,
      proposal.sourceTypeId,
      proposal.sourceId ?? null,
      proposal.objectRef,
      proposal.operationId,
      proposal.executionOperationId ?? null,
      proposal.action,
      proposal.executionMode,
      proposal.target,
      proposal.dryRun,
      proposal.approvalRequired,
      proposal.recordCount,
      proposal.blockedCount,
      proposal.completedCount,
      proposal.createdAt,
      writeBackProposalUpdatedAt(proposal),
      proposal.decidedAt ?? null,
      proposal.executedAt ?? null,
      proposal.reconciledAt ?? null,
      proposal.nextRetryAt ?? null,
      serializedPostgresJsonbValue(proposal, { valueLabel: 'Data Connection writeback proposal' }).json
    ]
  );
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
  const checkpoint = operation.checkpoint;
  await client.query(
    `insert into platform_data_connection_source_mirror_checkpoints
      (organization_id, space_id, namespace, checkpoint_id, mirror_id, source_id, source_instance_id,
       status, mode, project_id, resource_id, resource_type, target_dataset_id, target_object_type_id,
       checkpoint, watermark, replay_from_checkpoint, replay_reason, schema_version, schema_digest,
       last_run_id, last_successful_run_id, last_successful_run_at, last_failed_run_id, last_failed_run_at,
       lease_owner, lease_expires_at, next_run_at, lag_seconds, rows_mirrored, bytes_mirrored,
       consecutive_failures, created_at, updated_at, payload)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14,
             $15, $16, $17, $18, $19, $20, $21, $22, $23::timestamptz, $24,
             $25::timestamptz, $26, $27::timestamptz, $28::timestamptz, $29,
             $30, $31, $32, $33::timestamptz, $34::timestamptz, $35::jsonb)
     on conflict (organization_id, space_id, namespace, checkpoint_id)
     do update set mirror_id = excluded.mirror_id,
                   source_id = excluded.source_id,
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
                   replay_from_checkpoint = excluded.replay_from_checkpoint,
                   replay_reason = excluded.replay_reason,
                   schema_version = excluded.schema_version,
                   schema_digest = excluded.schema_digest,
                   last_run_id = excluded.last_run_id,
                   last_successful_run_id = excluded.last_successful_run_id,
                   last_successful_run_at = excluded.last_successful_run_at,
                   last_failed_run_id = excluded.last_failed_run_id,
                   last_failed_run_at = excluded.last_failed_run_at,
                   lease_owner = excluded.lease_owner,
                   lease_expires_at = excluded.lease_expires_at,
                   next_run_at = excluded.next_run_at,
                   lag_seconds = excluded.lag_seconds,
                   rows_mirrored = excluded.rows_mirrored,
                   bytes_mirrored = excluded.bytes_mirrored,
                   consecutive_failures = excluded.consecutive_failures,
                   updated_at = excluded.updated_at,
                   payload = excluded.payload`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      checkpoint.checkpointId,
      checkpoint.mirrorId,
      checkpoint.sourceId,
      checkpoint.sourceInstanceId ?? null,
      checkpoint.status,
      checkpoint.mode,
      checkpoint.projectId ?? null,
      checkpoint.resourceId ?? null,
      checkpoint.resourceType ?? null,
      checkpoint.targetDatasetId ?? null,
      checkpoint.targetObjectTypeId ?? null,
      checkpoint.checkpoint ?? null,
      checkpoint.watermark ?? null,
      checkpoint.replayFromCheckpoint ?? null,
      checkpoint.replayReason ?? null,
      checkpoint.schemaVersion ?? null,
      checkpoint.schemaDigest ?? null,
      checkpoint.lastRunId ?? null,
      checkpoint.lastSuccessfulRunId ?? null,
      checkpoint.lastSuccessfulRunAt ?? null,
      checkpoint.lastFailedRunId ?? null,
      checkpoint.lastFailedRunAt ?? null,
      checkpoint.leaseOwner ?? null,
      checkpoint.leaseExpiresAt ?? null,
      checkpoint.nextRunAt ?? null,
      checkpoint.lagSeconds ?? null,
      checkpoint.rowsMirrored ?? null,
      checkpoint.bytesMirrored ?? null,
      checkpoint.consecutiveFailures ?? null,
      checkpoint.createdAt,
      checkpoint.updatedAt,
      serializedPostgresJsonbValue(checkpoint, { valueLabel: 'Data Connection mirror checkpoint' }).json
    ]
  );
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
