import pg from "pg";
import type {
  PlatformLogicFunctionAlertNotificationUpsertOperation,
  PlatformLogicFunctionAlertSubscriptionUpsertOperation,
  PlatformLogicFunctionMonitorUpsertOperation,
  PlatformLogicFunctionMonitoringAlertUpsertOperation,
  PlatformLogicFunctionVersionConfigurationUpsertOperation,
  PlatformLogicFunctionVersionPublishOperation
} from "../../../../platform/logic/drafts/platform_logic_draft_persistence.js";
import { setPostgresTenantContext } from "../platform_persistence_postgres_tenant.js";
import { serializedPostgresJsonbValue } from "../platform_persistence_postgres_jsonb_batches.js";

export async function publishPostgresLogicFunctionVersion(
  client: pg.PoolClient,
  operation: PlatformLogicFunctionVersionPublishOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const version = operation.version;
  const result = await client.query(
    `insert into platform_logic_function_versions
      (organization_id, space_id, namespace, function_id, family_id, version, payload, published_at, published_by)
     values ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::timestamptz, $9)
     on conflict (organization_id, space_id, namespace, function_id, version)
     do nothing`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      version.functionId,
      version.familyId,
      version.version,
      serializedPostgresJsonbValue(version, { valueLabel: "Logic function version" }).json,
      version.publishedAt,
      version.publishedBy
    ]
  );
  if (result.rowCount === 0) {
    const existing = await client.query(
      `select payload - 'runtimeConfiguration' = $6::jsonb - 'runtimeConfiguration' as matches
       from platform_logic_function_versions
       where organization_id = $1 and space_id = $2 and namespace = $3
         and function_id = $4 and version = $5`,
      [
        tenant.organizationId,
        tenant.spaceId,
        operation.namespace,
        version.functionId,
        version.version,
        serializedPostgresJsonbValue(version, { valueLabel: "Logic function version event" }).json
      ]
    );
    if (existing.rows[0]?.matches !== true) {
      const error = new Error(`logic function version is immutable: ${version.functionId}@${version.version}`);
      (error as Error & { status: number }).status = 409;
      throw error;
    }
  }
}

export async function upsertPostgresLogicFunctionVersionConfiguration(
  client: pg.PoolClient,
  operation: PlatformLogicFunctionVersionConfigurationUpsertOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const result = await client.query(
    `update platform_logic_function_versions
     set payload = jsonb_set(payload, '{runtimeConfiguration}', $6::jsonb, true)
     where organization_id = $1 and space_id = $2 and namespace = $3
       and function_id = $4 and version = $5`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      operation.functionId,
      operation.version,
      serializedPostgresJsonbValue(operation.runtimeConfiguration, { valueLabel: "Logic runtime configuration" }).json
    ]
  );
  if (result.rowCount === 0) {
    const error = new Error(`logic function version not found: ${operation.functionId}@${operation.version}`);
    (error as Error & { status: number }).status = 404;
    throw error;
  }
}

export async function upsertPostgresLogicFunctionMonitor(
  client: pg.PoolClient,
  operation: PlatformLogicFunctionMonitorUpsertOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const monitor = operation.monitor;
  await client.query(
    `insert into platform_logic_function_monitors
      (organization_id, space_id, namespace, monitor_id, function_id, project_id, resource_id,
       payload, created_at, created_by, updated_at, updated_by, next_evaluation_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::timestamptz, $10, $11::timestamptz, $12,
       $13::timestamptz)
     on conflict (organization_id, space_id, namespace, monitor_id)
     do update set function_id = excluded.function_id,
                   project_id = excluded.project_id,
                   resource_id = excluded.resource_id,
                   payload = excluded.payload,
                   updated_at = excluded.updated_at,
                   updated_by = excluded.updated_by,
                   next_evaluation_at = excluded.next_evaluation_at`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      monitor.monitorId,
      monitor.functionId,
      monitor.projectId ?? null,
      monitor.resourceId ?? null,
      serializedPostgresJsonbValue(monitor, { valueLabel: "Logic function monitor" }).json,
      monitor.createdAt,
      monitor.createdBy,
      monitor.updatedAt,
      monitor.updatedBy,
      monitor.nextEvaluationAt ?? monitor.updatedAt
    ]
  );
}

export async function upsertPostgresLogicFunctionMonitoringAlert(
  client: pg.PoolClient,
  operation: PlatformLogicFunctionMonitoringAlertUpsertOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const alert = operation.alert;
  await client.query(
    `insert into platform_logic_function_monitoring_alerts
      (organization_id, space_id, namespace, alert_id, monitor_id, rule_id, function_id,
       status, severity, payload, changed_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11::timestamptz)
     on conflict (organization_id, space_id, namespace, alert_id)
     do update set status = excluded.status,
                   severity = excluded.severity,
                   payload = excluded.payload,
                   changed_at = excluded.changed_at`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      alert.alertId,
      alert.monitorId,
      alert.ruleId,
      alert.functionId,
      alert.status,
      alert.severity,
      serializedPostgresJsonbValue(alert, { valueLabel: "Logic function alert" }).json,
      alert.changedAt
    ]
  );
  if (operation.event) {
    const event = operation.event;
    await client.query(
      `insert into platform_logic_function_monitoring_alert_events
        (organization_id, space_id, namespace, event_id, alert_id, function_id, payload, event_timestamp)
       values ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::timestamptz)
       on conflict (organization_id, space_id, namespace, event_id) do nothing`,
      [
        tenant.organizationId,
        tenant.spaceId,
        operation.namespace,
        event.eventId,
        event.alertId,
        event.functionId,
        serializedPostgresJsonbValue(event, { valueLabel: "Logic function alert event" }).json,
        event.timestamp
      ]
    );
  }
}

export async function upsertPostgresLogicFunctionAlertSubscription(
  client: pg.PoolClient,
  operation: PlatformLogicFunctionAlertSubscriptionUpsertOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const subscription = operation.subscription;
  await client.query(
    `insert into platform_logic_function_alert_subscriptions
      (organization_id, space_id, namespace, subscription_id, function_id, monitor_id, user_id,
       enabled, payload, created_at, updated_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::timestamptz, $11::timestamptz)
     on conflict (organization_id, space_id, namespace, subscription_id)
     do update set enabled = excluded.enabled, payload = excluded.payload, updated_at = excluded.updated_at`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      subscription.subscriptionId,
      subscription.functionId,
      subscription.monitorId,
      subscription.userId,
      subscription.enabled,
      serializedPostgresJsonbValue(subscription, { valueLabel: "Logic alert subscription" }).json,
      subscription.createdAt,
      subscription.updatedAt
    ]
  );
}

export async function upsertPostgresLogicFunctionAlertNotification(
  client: pg.PoolClient,
  operation: PlatformLogicFunctionAlertNotificationUpsertOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const notification = operation.notification;
  await client.query(
    `insert into platform_logic_function_alert_notifications
      (organization_id, space_id, namespace, notification_id, subscription_id, function_id,
       monitor_id, alert_id, event_id, user_id, payload, delivered_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12::timestamptz)
     on conflict (organization_id, space_id, namespace, notification_id) do nothing`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      notification.notificationId,
      notification.subscriptionId,
      notification.functionId,
      notification.monitorId,
      notification.alertId,
      notification.eventId,
      notification.userId,
      serializedPostgresJsonbValue(notification, { valueLabel: "Logic alert notification" }).json,
      notification.deliveredAt
    ]
  );
}
