import { createHash, randomUUID } from "node:crypto";
import type {
  DataConnectionStreamAlertEventRecord,
  DataConnectionStreamAlertNotificationRecord,
  DataConnectionStreamAlertReconcileResponse,
  DataConnectionStreamAlertRecord,
  DataConnectionStreamAlertsResponse,
  DataConnectionStreamAlertSeverity,
  DataConnectionStreamAlertSubscriptionRecord,
  DataConnectionStreamAlertSubscriptionUpsertRequest,
  DataConnectionStreamHealthResponse
} from "#shared/data-connection";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../core/persistence/platform_persistence_service.js";
import {
  requireDataConnectionTenantScope,
  type DataConnectionProjectScope
} from "../scope/project_scope.js";

export interface DataConnectionStreamAlertScope extends DataConnectionProjectScope {
  projectId: string;
  streamId: string;
}

export interface DataConnectionStreamAlertSweepResponse {
  generatedAt: string;
  checkedStreams: number;
  transitionedAlerts: number;
  deliveredNotifications: number;
}

export interface DataConnectionStreamHealthProvider {
  health(scope: DataConnectionStreamAlertScope): Promise<DataConnectionStreamHealthResponse>;
}

export async function listDataConnectionStreamAlerts(
  provider: DataConnectionStreamHealthProvider,
  persistence: PlatformPersistenceService,
  namespace: string,
  scope: DataConnectionStreamAlertScope,
  userId: string,
  now = new Date()
): Promise<DataConnectionStreamAlertsResponse> {
  if (!userId.trim()) throw new Error("Data Connection Stream alerts require an authenticated actor");
  const stream = requireStreamAlertPersistence(persistence);
  const tenant = requireDataConnectionTenantScope(scope);
  const health = await provider.health(scope);
  const filters = streamAlertFilters(tenant, health);
  const alerts = await stream.listAlerts(namespace, filters);
  const events = await stream.listAlertEvents(namespace, 200, filters);
  const subscriptions = await stream.listAlertSubscriptions(namespace, { ...filters, userId });
  const notifications = await stream.listAlertNotifications(namespace, 200, { ...filters, userId });
  return {
    ok: true,
    kind: "data_connection_stream_alerts",
    generatedAt: now.toISOString(),
    health,
    alerts,
    events,
    subscriptions,
    notifications
  };
}

export async function upsertDataConnectionStreamAlertSubscription(
  provider: DataConnectionStreamHealthProvider,
  persistence: PlatformPersistenceService,
  namespace: string,
  request: DataConnectionStreamAlertSubscriptionUpsertRequest,
  scope: DataConnectionStreamAlertScope,
  userId: string,
  now = new Date()
): Promise<DataConnectionStreamAlertSubscriptionRecord> {
  if (!userId.trim()) {
    throw new Error("Data Connection Stream alert subscription requires an authenticated actor");
  }
  const minimumSeverity = request.minimumSeverity ?? "attention";
  if (minimumSeverity !== "attention" && minimumSeverity !== "critical") {
    throw new Error("Data Connection Stream alert subscription minimumSeverity is invalid");
  }
  const notifyOn: Array<"opened" | "resolved"> = [
    ...new Set<"opened" | "resolved">(request.notifyOn ?? ["opened", "resolved"])
  ];
  if (
    notifyOn.length === 0
    || notifyOn.some((action) => action !== "opened" && action !== "resolved")
  ) {
    throw new Error("Data Connection Stream alert subscription notifyOn is invalid");
  }
  const stream = requireStreamAlertPersistence(persistence);
  const tenant = requireDataConnectionTenantScope(scope);
  const health = await provider.health(scope);
  const filters = streamAlertFilters(tenant, health);
  const subscriptionId = streamAlertSubscriptionId(scope.projectId, scope.streamId, userId);
  const existingSubscriptions = await stream.listAlertSubscriptions(namespace, { ...filters, userId });
  const alerts = await stream.listAlerts(namespace, filters);
  const existing = existingSubscriptions.find(
    (candidate) => candidate.subscriptionId === subscriptionId
  );
  const timestamp = now.toISOString();
  const subscription: DataConnectionStreamAlertSubscriptionRecord = {
    subscriptionId,
    projectId: health.projectId,
    streamId: health.streamId,
    resourceId: health.resourceId,
    sourceId: health.sourceId,
    syncId: health.syncId,
    userId,
    enabled: request.enabled,
    minimumSeverity,
    notifyOn,
    createdAt: existing?.createdAt ?? timestamp,
    updatedAt: timestamp
  };
  const operations: PlatformPersistenceWriteOperation[] = [{
    kind: "data-connection.stream-alert-subscription.upsert",
    namespace,
    ...tenant,
    subscription
  }];
  const active = alerts.find((candidate) => candidate.status === "active");
  const becameEligible = active
    && streamAlertSubscriptionMatches(subscription, active.severity)
    && !streamAlertSubscriptionMatches(existing, active.severity);
  const openedEvent = becameEligible
    ? (await stream.listAlertEvents(namespace, 200, filters))
      .find((candidate) => candidate.alertId === active.alertId && candidate.action === "opened")
    : undefined;
  if (active && openedEvent) {
    const [notification] = streamAlertNotifications(
      [subscription],
      { ...openedEvent, severity: active.severity, reasons: active.reasons, timestamp },
      health,
      undefined
    );
    if (notification) {
      operations.push({
        kind: "data-connection.stream-alert-notification.upsert",
        namespace,
        ...tenant,
        notification
      });
    }
  }
  await persistence.writeBatch(operations);
  return subscription;
}

export async function reconcileDataConnectionStreamAlert(
  provider: DataConnectionStreamHealthProvider,
  persistence: PlatformPersistenceService,
  namespace: string,
  scope: DataConnectionStreamAlertScope,
  now = new Date()
): Promise<DataConnectionStreamAlertReconcileResponse> {
  const stream = requireStreamAlertPersistence(persistence);
  const tenant = requireDataConnectionTenantScope(scope);
  const health = await provider.health(scope);
  const filters = streamAlertFilters(tenant, health);
  const alerts = await stream.listAlerts(namespace, filters);
  const subscriptions = await stream.listAlertSubscriptions(namespace, filters);
  const active = alerts.find((candidate) => candidate.status === "active");
  const transition = streamAlertTransition(active, health, now);
  if (!transition) {
    return {
      ok: true,
      kind: "data_connection_stream_alert_reconcile",
      generatedAt: now.toISOString(),
      ...(active ? { alert: active } : {}),
      notifications: []
    };
  }
  const notifications = streamAlertNotifications(
    subscriptions,
    transition.event,
    health,
    active
  );
  const operations: PlatformPersistenceWriteOperation[] = [{
    kind: "data-connection.stream-alert.upsert",
    namespace,
    ...tenant,
    alert: transition.alert,
    event: transition.event
  }, ...notifications.map((notification): PlatformPersistenceWriteOperation => ({
    kind: "data-connection.stream-alert-notification.upsert",
    namespace,
    ...tenant,
    notification
  }))];
  await persistence.writeBatch(operations);
  return {
    ok: true,
    kind: "data_connection_stream_alert_reconcile",
    generatedAt: now.toISOString(),
    alert: transition.alert,
    event: transition.event,
    notifications
  };
}

export async function reconcileDataConnectionStreamAlertSubscriptions(
  provider: DataConnectionStreamHealthProvider,
  persistence: PlatformPersistenceService,
  namespace: string,
  scope: DataConnectionProjectScope,
  now = new Date()
): Promise<DataConnectionStreamAlertSweepResponse> {
  const stream = requireStreamAlertPersistence(persistence);
  const tenant = requireDataConnectionTenantScope(scope);
  const subscriptions = await stream.listAlertSubscriptions(namespace, {
    ...tenant,
    ...(scope.projectId ? { projectId: scope.projectId } : {}),
    ...(scope.resourceId ? { resourceId: scope.resourceId } : {}),
    enabled: true
  });
  const scopes = new Map<string, DataConnectionStreamAlertScope>();
  for (const subscription of subscriptions) {
    scopes.set(`${subscription.projectId}\0${subscription.streamId}`, {
      ...tenant,
      projectId: subscription.projectId,
      streamId: subscription.streamId
    });
  }
  let transitionedAlerts = 0;
  let deliveredNotifications = 0;
  for (const streamScope of scopes.values()) {
    const response = await reconcileDataConnectionStreamAlert(
      provider,
      persistence,
      namespace,
      streamScope,
      now
    );
    if (response.event) transitionedAlerts += 1;
    deliveredNotifications += response.notifications.length;
  }
  return {
    generatedAt: now.toISOString(),
    checkedStreams: scopes.size,
    transitionedAlerts,
    deliveredNotifications
  };
}

function streamAlertTransition(
  active: DataConnectionStreamAlertRecord | undefined,
  health: DataConnectionStreamHealthResponse,
  now: Date
): { alert: DataConnectionStreamAlertRecord; event: DataConnectionStreamAlertEventRecord } | null {
  const timestamp = now.toISOString();
  const normalizedReasons = [...new Set(health.health.reasons)].sort();
  if (health.health.status === "healthy") {
    if (!active) return null;
    const alert: DataConnectionStreamAlertRecord = {
      ...active,
      status: "resolved",
      reasons: normalizedReasons,
      changedAt: timestamp,
      resolvedAt: timestamp
    };
    return { alert, event: streamAlertEvent(alert, "resolved", timestamp) };
  }
  const severity: DataConnectionStreamAlertSeverity = health.health.status;
  if (
    active
    && active.severity === severity
    && sameStrings(active.reasons, normalizedReasons)
  ) {
    return null;
  }
  const alert: DataConnectionStreamAlertRecord = {
    alertId: active?.alertId ?? streamAlertId(health.projectId, health.streamId),
    projectId: health.projectId,
    streamId: health.streamId,
    resourceId: health.resourceId,
    sourceId: health.sourceId,
    syncId: health.syncId,
    status: "active",
    severity,
    reasons: normalizedReasons,
    openedAt: active?.openedAt ?? timestamp,
    changedAt: timestamp
  };
  return {
    alert,
    event: streamAlertEvent(alert, active ? "updated" : "opened", timestamp)
  };
}

function streamAlertEvent(
  alert: DataConnectionStreamAlertRecord,
  action: DataConnectionStreamAlertEventRecord["action"],
  timestamp: string
): DataConnectionStreamAlertEventRecord {
  return {
    eventId: `stream-alert-event-${randomUUID()}`,
    alertId: alert.alertId,
    projectId: alert.projectId,
    streamId: alert.streamId,
    resourceId: alert.resourceId,
    sourceId: alert.sourceId,
    syncId: alert.syncId,
    action,
    severity: alert.severity,
    reasons: alert.reasons,
    timestamp
  };
}

function streamAlertNotifications(
  subscriptions: DataConnectionStreamAlertSubscriptionRecord[],
  event: DataConnectionStreamAlertEventRecord,
  health: DataConnectionStreamHealthResponse,
  previousAlert: DataConnectionStreamAlertRecord | undefined
): DataConnectionStreamAlertNotificationRecord[] {
  return subscriptions.flatMap((subscription) => {
    if (
      !subscription.enabled
      || subscription.projectId !== health.projectId
      || subscription.streamId !== health.streamId
    ) {
      return [];
    }
    const action = streamAlertNotificationAction(subscription, event, previousAlert);
    if (!action || !subscription.notifyOn.includes(action)) return [];
    return [{
      notificationId: `${subscription.subscriptionId}:${event.eventId}`,
      subscriptionId: subscription.subscriptionId,
      alertId: event.alertId,
      eventId: event.eventId,
      projectId: health.projectId,
      streamId: health.streamId,
      resourceId: health.resourceId,
      sourceId: health.sourceId,
      syncId: health.syncId,
      userId: subscription.userId,
      channel: "foundry_inbox" as const,
      subject: `${event.severity === "critical" ? "Critical" : "Attention"} Data Connection Stream health ${event.action}`,
      body: `Stream ${health.streamId}: ${event.reasons.join(", ") || "health state changed"}.`,
      severity: event.severity,
      action,
      deliveredAt: event.timestamp
    }];
  });
}

function streamAlertNotificationAction(
  subscription: DataConnectionStreamAlertSubscriptionRecord,
  event: DataConnectionStreamAlertEventRecord,
  previousAlert: DataConnectionStreamAlertRecord | undefined
): "opened" | "resolved" | null {
  const threshold = streamAlertSeverityRank(subscription.minimumSeverity);
  const currentMatches = streamAlertSeverityRank(event.severity) >= threshold;
  if (event.action === "opened") return currentMatches ? "opened" : null;
  if (event.action === "resolved") return currentMatches ? "resolved" : null;
  if (!previousAlert) return null;
  const previousMatches = streamAlertSeverityRank(previousAlert.severity) >= threshold;
  if (!previousMatches && currentMatches) return "opened";
  if (previousMatches && !currentMatches) return "resolved";
  return null;
}

function streamAlertSubscriptionMatches(
  subscription: DataConnectionStreamAlertSubscriptionRecord | undefined,
  severity: DataConnectionStreamAlertSeverity
): boolean {
  return Boolean(
    subscription?.enabled
    && subscription.notifyOn.includes("opened")
    && streamAlertSeverityRank(severity) >= streamAlertSeverityRank(subscription.minimumSeverity)
  );
}

function streamAlertFilters(
  tenant: ReturnType<typeof requireDataConnectionTenantScope>,
  health: DataConnectionStreamHealthResponse
) {
  return {
    ...tenant,
    projectId: health.projectId,
    streamId: health.streamId,
    resourceId: health.resourceId,
    sourceId: health.sourceId,
    syncId: health.syncId
  };
}

function requireStreamAlertPersistence(
  persistence: PlatformPersistenceService
): NonNullable<PlatformPersistenceService["dataConnectionStream"]> {
  const stream = persistence.dataConnectionStream;
  if (!persistence.writeBatch || !stream) {
    throw new Error("Data Connection Stream alert persistence is not attached");
  }
  return stream;
}

function streamAlertId(projectId: string, streamId: string): string {
  return `stream-alert-${createHash("sha256")
    .update(`${projectId}\0${streamId}`)
    .digest("hex")
    .slice(0, 32)}`;
}

function streamAlertSubscriptionId(projectId: string, streamId: string, userId: string): string {
  return `stream-alert-sub-${createHash("sha256")
    .update(`${projectId}\0${streamId}\0${userId}`)
    .digest("hex")
    .slice(0, 32)}`;
}

function streamAlertSeverityRank(severity: DataConnectionStreamAlertSeverity): number {
  return severity === "critical" ? 2 : 1;
}

function sameStrings(left: string[], right: string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}
