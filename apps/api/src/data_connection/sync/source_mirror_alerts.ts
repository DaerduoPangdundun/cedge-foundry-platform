import { createHash, randomUUID } from "node:crypto";
import type {
  DataConnectionSourceMirrorAlertEventRecord,
  DataConnectionSourceMirrorAlertNotificationRecord,
  DataConnectionSourceMirrorAlertRecord,
  DataConnectionSourceMirrorAlertReconcileResponse,
  DataConnectionSourceMirrorAlertsResponse,
  DataConnectionSourceMirrorAlertSeverity,
  DataConnectionSourceMirrorAlertSubscriptionRecord,
  DataConnectionSourceMirrorAlertSubscriptionUpsertRequest
} from "#shared/data-connection";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../core/persistence/platform_persistence_service.js";
import { persistenceNamespace } from "../../core/persistence/platform_persistence_helpers.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import { platformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type { DataConnectionProjectScope } from "../scope/project_scope.js";
import type { DataConnectionSourceMirrorStore } from "../storage/source_mirror_store.js";

export interface DataConnectionSourceMirrorAlertScope extends DataConnectionProjectScope {
  projectId: string;
  sourceId: string;
  resourceId?: string;
  resourceType?: string;
}

export interface DataConnectionSourceMirrorAlertSweepResponse {
  generatedAt: string;
  checkedSources: number;
  transitionedAlerts: number;
  deliveredNotifications: number;
}

export async function listDataConnectionSourceMirrorAlerts(
  store: DataConnectionSourceMirrorStore,
  persistence: PlatformPersistenceService | undefined,
  storage: PlatformStorageOptions,
  scope: DataConnectionSourceMirrorAlertScope,
  userId: string
): Promise<DataConnectionSourceMirrorAlertsResponse> {
  const audit = requireSourceMirrorAlertPersistence(persistence);
  const namespace = persistenceNamespace(storage.namespace);
  const tenant = platformTenantScope(scope);
  const healthFilters = {
    ...tenant,
    projectId: scope.projectId,
    sourceId: scope.sourceId
  };
  const recordFilters = {
    ...healthFilters,
    ...(scope.resourceId ? { resourceId: scope.resourceId } : {}),
    ...(scope.resourceType ? { resourceType: scope.resourceType } : {})
  };
  // Keep the request's peak connection demand bounded. Each persistence call may
  // acquire its own PostgreSQL connection, while this endpoint also runs beside
  // materialization and sync workers.
  const health = await store.health(healthFilters);
  const alerts = await audit.listSourceMirrorAlerts!(namespace, recordFilters);
  const events = await audit.listSourceMirrorAlertEvents!(namespace, 200, recordFilters);
  const subscriptions = await audit.listSourceMirrorAlertSubscriptions!(namespace, { ...recordFilters, userId });
  const notifications = await audit.listSourceMirrorAlertNotifications!(namespace, 200, { ...recordFilters, userId });
  return {
    ok: true,
    kind: "data_connection_source_mirror_alerts",
    generatedAt: new Date().toISOString(),
    health: health.health,
    summary: health.summary,
    alerts,
    events,
    subscriptions,
    notifications
  };
}

export async function upsertDataConnectionSourceMirrorAlertSubscription(
  persistence: PlatformPersistenceService | undefined,
  storage: PlatformStorageOptions,
  request: DataConnectionSourceMirrorAlertSubscriptionUpsertRequest,
  scope: DataConnectionSourceMirrorAlertScope,
  userId: string,
  now = new Date()
): Promise<DataConnectionSourceMirrorAlertSubscriptionRecord> {
  const audit = requireSourceMirrorAlertPersistence(persistence);
  if (!userId.trim()) throw new Error("Data Connection source mirror alert subscription requires an authenticated actor");
  if (request.sourceId !== scope.sourceId) {
    throw new Error("Data Connection source mirror alert subscription sourceId does not match the requested source");
  }
  if (request.resourceId && request.resourceId !== scope.resourceId) {
    throw new Error("Data Connection source mirror alert subscription resourceId does not match the requested source");
  }
  if (request.resourceType && request.resourceType !== scope.resourceType) {
    throw new Error("Data Connection source mirror alert subscription resourceType does not match the requested source");
  }
  const minimumSeverity = request.minimumSeverity ?? "attention";
  if (minimumSeverity !== "attention" && minimumSeverity !== "critical") {
    throw new Error("Data Connection source mirror alert subscription minimumSeverity is invalid");
  }
  const notifyOn: Array<"opened" | "resolved"> = [
    ...new Set<"opened" | "resolved">(request.notifyOn ?? ["opened", "resolved"])
  ];
  if (!notifyOn.length || notifyOn.some((action) => action !== "opened" && action !== "resolved")) {
    throw new Error("Data Connection source mirror alert subscription notifyOn is invalid");
  }
  const namespace = persistenceNamespace(storage.namespace);
  const tenant = platformTenantScope(scope);
  const subscriptionId = sourceMirrorAlertSubscriptionId(scope.projectId, scope.sourceId, userId);
  const recordFilters = {
    ...tenant,
    projectId: scope.projectId,
    sourceId: scope.sourceId,
    ...(scope.resourceId ? { resourceId: scope.resourceId } : {}),
    ...(scope.resourceType ? { resourceType: scope.resourceType } : {})
  };
  const existingSubscriptions = await audit.listSourceMirrorAlertSubscriptions!(
    namespace,
    { ...recordFilters, userId }
  );
  const alerts = await audit.listSourceMirrorAlerts!(namespace, recordFilters);
  const existing = existingSubscriptions.find((candidate) => candidate.subscriptionId === subscriptionId);
  const timestamp = now.toISOString();
  const subscription: DataConnectionSourceMirrorAlertSubscriptionRecord = {
    subscriptionId,
    projectId: scope.projectId,
    ...(scope.resourceId ? { resourceId: scope.resourceId } : {}),
    ...(scope.resourceType ? { resourceType: scope.resourceType } : {}),
    sourceId: scope.sourceId,
    userId,
    enabled: request.enabled,
    minimumSeverity,
    notifyOn,
    createdAt: existing?.createdAt ?? timestamp,
    updatedAt: timestamp
  };
  const operations: PlatformPersistenceWriteOperation[] = [{
    kind: "data-connection.source-mirror-alert-subscription.upsert",
    namespace,
    ...tenant,
    subscription
  }];
  const active = alerts.find((candidate) => candidate.status === "active");
  const becameEligible = active
    && sourceMirrorAlertSubscriptionMatches(subscription, active.severity)
    && !sourceMirrorAlertSubscriptionMatches(existing, active.severity);
  const openedEvent = becameEligible
    ? (await audit.listSourceMirrorAlertEvents!(namespace, 200, recordFilters))
      .find((candidate) => candidate.alertId === active.alertId && candidate.action === "opened")
    : undefined;
  if (active && openedEvent) {
    const [notification] = sourceMirrorAlertNotifications(
      [subscription],
      { ...openedEvent, severity: active.severity, reasons: active.reasons, timestamp },
      scope,
      undefined
    );
    if (notification) {
      operations.push({
        kind: "data-connection.source-mirror-alert-notification.upsert",
        namespace,
        ...tenant,
        notification
      });
    }
  }
  await persistence!.writeBatch(operations);
  return subscription;
}

export async function reconcileDataConnectionSourceMirrorAlert(
  store: DataConnectionSourceMirrorStore,
  persistence: PlatformPersistenceService | undefined,
  storage: PlatformStorageOptions,
  scope: DataConnectionSourceMirrorAlertScope,
  now = new Date()
): Promise<DataConnectionSourceMirrorAlertReconcileResponse> {
  const audit = requireSourceMirrorAlertPersistence(persistence);
  const namespace = persistenceNamespace(storage.namespace);
  const tenant = platformTenantScope(scope);
  const healthFilters = {
    ...tenant,
    projectId: scope.projectId,
    sourceId: scope.sourceId
  };
  const recordFilters = {
    ...healthFilters,
    ...(scope.resourceId ? { resourceId: scope.resourceId } : {}),
    ...(scope.resourceType ? { resourceType: scope.resourceType } : {})
  };
  const health = await store.health(healthFilters);
  const alerts = await audit.listSourceMirrorAlerts!(namespace, recordFilters);
  const subscriptions = await audit.listSourceMirrorAlertSubscriptions!(namespace, recordFilters);
  const active = alerts.find((candidate) => candidate.status === "active");
  const transition = sourceMirrorAlertTransition(active, health.health.status, health.health.reasons, scope, now);
  if (!transition) {
    return {
      ok: true,
      kind: "data_connection_source_mirror_alert_reconcile",
      generatedAt: now.toISOString(),
      ...(active ? { alert: active } : {}),
      notifications: []
    };
  }
  const notifications = sourceMirrorAlertNotifications(subscriptions, transition.event, scope, active);
  const operations: PlatformPersistenceWriteOperation[] = [{
    kind: "data-connection.source-mirror-alert.upsert",
    namespace,
    ...tenant,
    alert: transition.alert,
    event: transition.event
  }, ...notifications.map((notification): PlatformPersistenceWriteOperation => ({
    kind: "data-connection.source-mirror-alert-notification.upsert",
    namespace,
    ...tenant,
    notification
  }))];
  await persistence!.writeBatch(operations);
  return {
    ok: true,
    kind: "data_connection_source_mirror_alert_reconcile",
    generatedAt: now.toISOString(),
    alert: transition.alert,
    event: transition.event,
    notifications
  };
}

export async function reconcileDataConnectionSourceMirrorAlertSubscriptions(
  store: DataConnectionSourceMirrorStore,
  persistence: PlatformPersistenceService | undefined,
  storage: PlatformStorageOptions,
  scope: DataConnectionProjectScope = {},
  now = new Date()
): Promise<DataConnectionSourceMirrorAlertSweepResponse> {
  const audit = requireSourceMirrorAlertPersistence(persistence);
  const namespace = persistenceNamespace(storage.namespace);
  const tenant = platformTenantScope(scope);
  const subscriptions = await audit.listSourceMirrorAlertSubscriptions!(namespace, {
    ...tenant,
    ...(scope.projectId ? { projectId: scope.projectId } : {}),
    ...(scope.resourceId ? { resourceId: scope.resourceId } : {}),
    ...(scope.resourceType ? { resourceType: scope.resourceType } : {})
  });
  const scopes = new Map<string, DataConnectionSourceMirrorAlertScope>();
  for (const subscription of subscriptions) {
    if (!subscription.enabled) continue;
    const alertScope: DataConnectionSourceMirrorAlertScope = {
      ...scope,
      ...tenant,
      projectId: subscription.projectId,
      sourceId: subscription.sourceId,
      ...(subscription.resourceId ? { resourceId: subscription.resourceId } : {}),
      ...(subscription.resourceType ? { resourceType: subscription.resourceType } : {})
    };
    scopes.set(
      [
        subscription.projectId,
        subscription.sourceId,
        subscription.resourceId ?? "",
        subscription.resourceType ?? ""
      ].join("\0"),
      alertScope
    );
  }
  let transitionedAlerts = 0;
  let deliveredNotifications = 0;
  for (const alertScope of scopes.values()) {
    const response = await reconcileDataConnectionSourceMirrorAlert(
      store,
      persistence,
      storage,
      alertScope,
      now
    );
    if (response.event) transitionedAlerts += 1;
    deliveredNotifications += response.notifications.length;
  }
  return {
    generatedAt: now.toISOString(),
    checkedSources: scopes.size,
    transitionedAlerts,
    deliveredNotifications
  };
}

function sourceMirrorAlertTransition(
  active: DataConnectionSourceMirrorAlertRecord | undefined,
  healthStatus: "healthy" | "attention" | "critical",
  reasons: string[],
  scope: DataConnectionSourceMirrorAlertScope,
  now: Date
): { alert: DataConnectionSourceMirrorAlertRecord; event: DataConnectionSourceMirrorAlertEventRecord } | null {
  const timestamp = now.toISOString();
  const normalizedReasons = [...new Set(reasons)].sort();
  if (healthStatus === "healthy") {
    if (!active) return null;
    const alert: DataConnectionSourceMirrorAlertRecord = {
      ...active,
      status: "resolved",
      reasons: normalizedReasons,
      changedAt: timestamp,
      resolvedAt: timestamp
    };
    return { alert, event: sourceMirrorAlertEvent(alert, "resolved", timestamp) };
  }
  const severity: DataConnectionSourceMirrorAlertSeverity = healthStatus;
  if (
    active
    && active.severity === severity
    && sameStrings(active.reasons, normalizedReasons)
  ) return null;
  const alertId = active?.alertId ?? sourceMirrorAlertId(scope.projectId, scope.sourceId);
  const alert: DataConnectionSourceMirrorAlertRecord = {
    alertId,
    projectId: scope.projectId,
    ...(scope.resourceId ? { resourceId: scope.resourceId } : {}),
    ...(scope.resourceType ? { resourceType: scope.resourceType } : {}),
    sourceId: scope.sourceId,
    status: "active",
    severity,
    reasons: normalizedReasons,
    openedAt: active?.openedAt ?? timestamp,
    changedAt: timestamp
  };
  return { alert, event: sourceMirrorAlertEvent(alert, active ? "updated" : "opened", timestamp) };
}

function sourceMirrorAlertEvent(
  alert: DataConnectionSourceMirrorAlertRecord,
  action: DataConnectionSourceMirrorAlertEventRecord["action"],
  timestamp: string
): DataConnectionSourceMirrorAlertEventRecord {
  return {
    eventId: `source-mirror-alert-event-${randomUUID()}`,
    alertId: alert.alertId,
    projectId: alert.projectId,
    ...(alert.resourceId ? { resourceId: alert.resourceId } : {}),
    ...(alert.resourceType ? { resourceType: alert.resourceType } : {}),
    sourceId: alert.sourceId,
    action,
    severity: alert.severity,
    reasons: alert.reasons,
    timestamp
  };
}

function sourceMirrorAlertNotifications(
  subscriptions: DataConnectionSourceMirrorAlertSubscriptionRecord[],
  event: DataConnectionSourceMirrorAlertEventRecord,
  scope: DataConnectionSourceMirrorAlertScope,
  previousAlert: DataConnectionSourceMirrorAlertRecord | undefined
): DataConnectionSourceMirrorAlertNotificationRecord[] {
  return subscriptions
    .flatMap((subscription) => {
      if (
        !subscription.enabled
        || subscription.sourceId !== scope.sourceId
        || subscription.projectId !== scope.projectId
      ) return [];
      const action = sourceMirrorAlertNotificationAction(subscription, event, previousAlert);
      if (!action || !subscription.notifyOn.includes(action)) return [];
      return [{
      notificationId: `${subscription.subscriptionId}:${event.eventId}`,
      subscriptionId: subscription.subscriptionId,
      alertId: event.alertId,
      eventId: event.eventId,
      projectId: scope.projectId,
      ...(scope.resourceId ? { resourceId: scope.resourceId } : {}),
      ...(scope.resourceType ? { resourceType: scope.resourceType } : {}),
      sourceId: scope.sourceId,
      userId: subscription.userId,
      channel: "foundry_inbox" as const,
      subject: `${event.severity === "critical" ? "Critical" : "Attention"} Data Connection mirror health ${event.action}`,
      body: `Source ${scope.sourceId}: ${event.reasons.join(", ") || "health state changed"}.`,
      severity: event.severity,
      action,
      deliveredAt: event.timestamp
      }];
    });
}

function sourceMirrorAlertNotificationAction(
  subscription: DataConnectionSourceMirrorAlertSubscriptionRecord,
  event: DataConnectionSourceMirrorAlertEventRecord,
  previousAlert: DataConnectionSourceMirrorAlertRecord | undefined
): "opened" | "resolved" | null {
  const threshold = sourceMirrorAlertSeverityRank(subscription.minimumSeverity);
  const currentMatches = sourceMirrorAlertSeverityRank(event.severity) >= threshold;
  if (event.action === "opened") return currentMatches ? "opened" : null;
  if (event.action === "resolved") return currentMatches ? "resolved" : null;
  if (!previousAlert) return null;
  const previousMatches = sourceMirrorAlertSeverityRank(previousAlert.severity) >= threshold;
  if (!previousMatches && currentMatches) return "opened";
  if (previousMatches && !currentMatches) return "resolved";
  return null;
}

function sourceMirrorAlertSubscriptionMatches(
  subscription: DataConnectionSourceMirrorAlertSubscriptionRecord | undefined,
  severity: DataConnectionSourceMirrorAlertSeverity
): boolean {
  return Boolean(
    subscription?.enabled
    && subscription.notifyOn.includes("opened")
    && sourceMirrorAlertSeverityRank(severity) >= sourceMirrorAlertSeverityRank(subscription.minimumSeverity)
  );
}

function requireSourceMirrorAlertPersistence(
  persistence: PlatformPersistenceService | undefined
): NonNullable<PlatformPersistenceService["dataConnectionAudit"]> {
  const audit = persistence?.dataConnectionAudit;
  if (
    !persistence?.writeBatch
    || !audit?.listSourceMirrorAlerts
    || !audit.listSourceMirrorAlertEvents
    || !audit.listSourceMirrorAlertSubscriptions
    || !audit.listSourceMirrorAlertNotifications
  ) {
    throw new Error("Data Connection source mirror alert persistence is not attached");
  }
  return audit;
}

function sourceMirrorAlertId(projectId: string, sourceId: string): string {
  return `source-mirror-alert-${createHash("sha256")
    .update(`${projectId}\0${sourceId}`)
    .digest("hex")
    .slice(0, 32)}`;
}

function sourceMirrorAlertSubscriptionId(projectId: string, sourceId: string, userId: string): string {
  return `source-mirror-alert-sub-${createHash("sha256")
    .update(`${projectId}\0${sourceId}\0${userId}`)
    .digest("hex")
    .slice(0, 32)}`;
}

function sourceMirrorAlertSeverityRank(severity: DataConnectionSourceMirrorAlertSeverity): number {
  return severity === "critical" ? 2 : 1;
}

function sameStrings(left: string[], right: string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}
