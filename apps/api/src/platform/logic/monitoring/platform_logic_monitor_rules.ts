import { createHash, randomUUID } from "node:crypto";
import type {
  LogicFunctionAlertNotificationRecord,
  LogicFunctionAlertSubscriptionRecord,
  LogicFunctionAlertSubscriptionUpsertRequest,
  LogicFunctionDefinition,
  LogicFunctionMonitorRecord,
  LogicFunctionMonitorScope,
  LogicFunctionMonitoringAlertEvent,
  LogicFunctionMonitoringAlertRecord,
  LogicFunctionMonitoringRule,
  LogicFunctionMonitoringSummary,
  LogicFunctionMonitorUpsertRequest
} from "#shared/logic";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../../core/persistence/platform_persistence_service.js";
import { persistenceNamespace } from "../../../core/persistence/platform_persistence_helpers.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import { platformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import { LogicServiceError } from "../models/platform_logic_errors.js";
import type { LogicFunctionMonitorScopeResolver } from "./platform_logic_monitor_scopes.js";

export async function listLogicFunctionMonitors(
  persistence: PlatformPersistenceService | undefined,
  storage: PlatformStorageOptions,
  functionId: string,
  tenantScope: PlatformTenantScope
): Promise<{
  monitors: LogicFunctionMonitorRecord[];
  alerts: LogicFunctionMonitoringAlertRecord[];
  events: LogicFunctionMonitoringAlertEvent[];
  subscriptions: LogicFunctionAlertSubscriptionRecord[];
  notifications: LogicFunctionAlertNotificationRecord[];
}> {
  const store = requireMonitorPersistence(persistence);
  const namespace = persistenceNamespace(storage.namespace);
  const tenant = platformTenantScope(tenantScope);
  const [monitors, alerts, events, subscriptions, notifications] = await Promise.all([
    store.listFunctionMonitors(namespace, functionId, tenant),
    store.listFunctionMonitoringAlerts(namespace, functionId, tenant),
    store.listFunctionMonitoringAlertEvents(namespace, functionId, 200, tenant),
    store.listFunctionAlertSubscriptions(namespace, functionId, tenant),
    store.listFunctionAlertNotifications(namespace, functionId, 200, tenant)
  ]);
  return { monitors, alerts, events, subscriptions, notifications };
}

export async function upsertLogicFunctionAlertSubscription(
  persistence: PlatformPersistenceService | undefined,
  storage: PlatformStorageOptions,
  request: LogicFunctionAlertSubscriptionUpsertRequest,
  definition: LogicFunctionDefinition,
  userId: string,
  tenantScope: PlatformTenantScope
): Promise<LogicFunctionAlertSubscriptionRecord> {
  const store = requireMonitorPersistence(persistence);
  const namespace = persistenceNamespace(storage.namespace);
  const tenant = platformTenantScope(tenantScope);
  if (request.functionId !== definition.id) {
    throw new LogicServiceError("Function alert subscription functionId does not match the requested Function", 400);
  }
  const monitor = await store.getFunctionMonitor(namespace, request.monitorId, tenant);
  if (!monitor || monitor.functionId !== definition.id) {
    throw new LogicServiceError(`Function monitor not found: ${request.monitorId}`, 404);
  }
  const minimumSeverity = request.minimumSeverity ?? "warning";
  if (minimumSeverity !== "warning" && minimumSeverity !== "critical") {
    throw new LogicServiceError("Function alert subscription minimumSeverity is invalid", 400);
  }
  const notifyOn: Array<"opened" | "resolved"> = [
    ...new Set<"opened" | "resolved">(request.notifyOn ?? ["opened", "resolved"])
  ];
  if (!notifyOn.length || notifyOn.some((action) => action !== "opened" && action !== "resolved")) {
    throw new LogicServiceError("Function alert subscription notifyOn is invalid", 400);
  }
  const subscriptionId = `function-alert-sub-${createHash("sha256")
    .update(`${definition.id}\0${monitor.monitorId}\0${userId}`)
    .digest("hex")
    .slice(0, 32)}`;
  const existing = (await store.listFunctionAlertSubscriptions(namespace, definition.id, tenant))
    .find((candidate) => candidate.subscriptionId === subscriptionId);
  const now = new Date().toISOString();
  const subscription: LogicFunctionAlertSubscriptionRecord = {
    subscriptionId,
    functionId: definition.id,
    monitorId: monitor.monitorId,
    userId,
    enabled: request.enabled,
    minimumSeverity,
    notifyOn,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now
  };
  await persistence!.writeBatch([{
    kind: "logic-function-alert-subscription.upsert",
    namespace,
    ...tenant,
    subscription
  }]);
  return subscription;
}

export async function listDueLogicFunctionMonitors(
  persistence: PlatformPersistenceService | undefined,
  storage: PlatformStorageOptions,
  dueAt: string,
  limit: number,
  tenantScope: PlatformTenantScope
): Promise<LogicFunctionMonitorRecord[]> {
  const store = requireMonitorPersistence(persistence);
  return store.listDueFunctionMonitors(
    persistenceNamespace(storage.namespace),
    dueAt,
    limit,
    platformTenantScope(tenantScope)
  );
}

export async function upsertLogicFunctionMonitor(
  persistence: PlatformPersistenceService | undefined,
  storage: PlatformStorageOptions,
  request: LogicFunctionMonitorUpsertRequest,
  definition: LogicFunctionDefinition,
  actor: string,
  tenantScope: PlatformTenantScope,
  resolveScope?: LogicFunctionMonitorScopeResolver
): Promise<LogicFunctionMonitorRecord> {
  const store = requireMonitorPersistence(persistence);
  assertMonitorRequest(request, definition);
  const namespace = persistenceNamespace(storage.namespace);
  const tenant = platformTenantScope(tenantScope);
  const monitorId = request.monitorId?.trim() || `function-monitor-${randomUUID()}`;
  const existing = await store.getFunctionMonitor(namespace, monitorId, tenant);
  if (existing && existing.functionId !== definition.id) {
    throw new LogicServiceError("Function monitor cannot be moved to another Function", 409);
  }
  const now = new Date().toISOString();
  const scope = normalizeMonitorScope(request.scope, definition);
  const resolution = resolveScope
    ? await resolveScope(scope, tenant)
    : { functionIds: scope.kind === "function" ? [scope.functionId] : [], diagnostics: [] };
  if (resolution.resourceFound === false) {
    throw new LogicServiceError(
      resolution.diagnostics[0] ?? "Function monitor dynamic scope resource was not found",
      404
    );
  }
  const monitor: LogicFunctionMonitorRecord = {
    monitorId,
    functionId: definition.id,
    ...(definition.projectBinding?.projectId ? { projectId: definition.projectBinding.projectId } : {}),
    ...(definition.projectBinding?.resourceId ? { resourceId: definition.projectBinding.resourceId } : {}),
    title: request.title.trim(),
    scope,
    resolvedFunctionIds: resolution.functionIds,
    scopeResolvedAt: now,
    ...(resolution.diagnostics.length ? { scopeDiagnostics: resolution.diagnostics } : {}),
    rules: request.rules.map(normalizeRule),
    createdAt: existing?.createdAt ?? now,
    createdBy: existing?.createdBy ?? actor,
    updatedAt: now,
    updatedBy: actor,
    nextEvaluationAt: now
  };
  await persistence!.writeBatch([{
    kind: "logic-function-monitor.upsert",
    namespace,
    ...tenant,
    monitor
  }]);
  return monitor;
}

export async function reconcileLogicFunctionMonitors(
  persistence: PlatformPersistenceService | undefined,
  storage: PlatformStorageOptions,
  definition: LogicFunctionDefinition,
  tenantScope: PlatformTenantScope,
  now = new Date(),
  monitorIds?: ReadonlySet<string>,
  resolveScope?: LogicFunctionMonitorScopeResolver
): Promise<LogicFunctionMonitoringAlertRecord[]> {
  const store = requireMonitorPersistence(persistence);
  const namespace = persistenceNamespace(storage.namespace);
  const tenant = platformTenantScope(tenantScope);
  const monitors = await store.listFunctionMonitors(namespace, definition.id, tenant);
  if (!monitors.length) return [];
  const existingAlerts = new Map(
    (await store.listFunctionMonitoringAlerts(namespace, definition.id, tenant))
      .map((alert) => [alert.alertId, alert])
  );
  const subscriptions = await store.listFunctionAlertSubscriptions(namespace, definition.id, tenant);
  const operations: PlatformPersistenceWriteOperation[] = [];
  for (const monitor of monitors) {
    if (monitorIds && !monitorIds.has(monitor.monitorId)) continue;
    const scope = monitor.scope ?? { kind: "function" as const, functionId: monitor.functionId };
    const resolution = resolveScope
      ? await resolveScope(scope, tenant)
      : { functionIds: [monitor.functionId], diagnostics: [] };
    const resolvedFunctionIds = Array.from(new Set(resolution.functionIds)).sort();
    for (const rule of monitor.rules.filter((candidate) => candidate.enabled)) {
      const to = now.toISOString();
      const from = new Date(now.getTime() - rule.windowMinutes * 60_000).toISOString();
      const summary = await store.summarizeFunctionsMonitoring(
        namespace,
        resolvedFunctionIds,
        from,
        to,
        {
          ...tenant,
          ...(monitor.projectId ? { projectId: monitor.projectId } : {}),
          ...(scope.kind === "function" && monitor.resourceId ? { resourceId: monitor.resourceId } : {})
        }
      );
      const observedValue = monitoringRuleValue(rule, summary) ?? 0;
      const alertId = `${monitor.monitorId}:${rule.ruleId}`;
      const existing = existingAlerts.get(alertId);
      const breached = observedValue >= rule.threshold;
      const transition = alertTransition(existing, monitor, rule, observedValue, breached, to);
      if (transition) {
        operations.push({
          kind: "logic-function-monitoring-alert.upsert",
          namespace,
          ...tenant,
          alert: transition.alert,
          event: transition.event
        });
        for (const subscription of subscriptions.filter((candidate) =>
          candidate.enabled
          && candidate.monitorId === monitor.monitorId
          && candidate.notifyOn.includes(transition.event.action === "updated" ? "opened" : transition.event.action)
          && severityRank(rule.severity) >= severityRank(candidate.minimumSeverity)
        )) {
          operations.push({
            kind: "logic-function-alert-notification.upsert",
            namespace,
            ...tenant,
            notification: alertNotification(subscription, monitor, transition.event)
          });
        }
        existingAlerts.set(alertId, transition.alert);
      }
    }
    operations.push({
      kind: "logic-function-monitor.upsert",
      namespace,
      ...tenant,
      monitor: {
        ...monitor,
        scope,
        resolvedFunctionIds,
        scopeResolvedAt: now.toISOString(),
        ...(resolution.diagnostics.length
          ? { scopeDiagnostics: resolution.diagnostics }
          : { scopeDiagnostics: undefined }),
        lastEvaluatedAt: now.toISOString(),
        nextEvaluationAt: new Date(now.getTime() + monitorEvaluationIntervalMs(monitor)).toISOString()
      }
    });
  }
  if (operations.length) await persistence!.writeBatch(operations);
  return [...existingAlerts.values()].sort((left, right) => right.changedAt.localeCompare(left.changedAt));
}

function alertNotification(
  subscription: LogicFunctionAlertSubscriptionRecord,
  monitor: LogicFunctionMonitorRecord,
  event: LogicFunctionMonitoringAlertEvent
): LogicFunctionAlertNotificationRecord {
  const action = event.action === "resolved" ? "resolved" : "opened";
  return {
    notificationId: `${subscription.subscriptionId}:${event.eventId}`,
    subscriptionId: subscription.subscriptionId,
    functionId: monitor.functionId,
    monitorId: monitor.monitorId,
    alertId: event.alertId,
    eventId: event.eventId,
    userId: subscription.userId,
    channel: "foundry_inbox",
    subject: `${event.severity === "critical" ? "Critical" : "Warning"} Function monitor ${action}`,
    body: `${monitor.title}: observed ${event.observedValue}, threshold ${event.threshold}.`,
    severity: event.severity,
    action,
    deliveredAt: event.timestamp
  };
}

function severityRank(severity: "warning" | "critical"): number {
  return severity === "critical" ? 2 : 1;
}

function monitorEvaluationIntervalMs(monitor: LogicFunctionMonitorRecord): number {
  const enabledWindows = monitor.rules
    .filter((rule) => rule.enabled)
    .map((rule) => rule.windowMinutes * 60_000);
  if (!enabledWindows.length) return 24 * 60 * 60_000;
  return Math.max(60_000, Math.min(5 * 60_000, Math.floor(Math.min(...enabledWindows) / 10)));
}

function alertTransition(
  existing: LogicFunctionMonitoringAlertRecord | undefined,
  monitor: LogicFunctionMonitorRecord,
  rule: LogicFunctionMonitoringRule,
  observedValue: number,
  breached: boolean,
  timestamp: string
): { alert: LogicFunctionMonitoringAlertRecord; event: LogicFunctionMonitoringAlertEvent } | null {
  if (!breached && existing?.status !== "active") return null;
  if (
    breached &&
    existing?.status === "active" &&
    existing.observedValue === observedValue &&
    existing.threshold === rule.threshold &&
    existing.severity === rule.severity
  ) return null;
  const action = breached
    ? existing?.status === "active" ? "updated" as const : "opened" as const
    : "resolved" as const;
  const alert: LogicFunctionMonitoringAlertRecord = {
    alertId: `${monitor.monitorId}:${rule.ruleId}`,
    monitorId: monitor.monitorId,
    ruleId: rule.ruleId,
    functionId: monitor.functionId,
    status: breached ? "active" : "resolved",
    severity: rule.severity,
    observedValue,
    threshold: rule.threshold,
    windowMinutes: rule.windowMinutes,
    openedAt: breached && existing?.status !== "active" ? timestamp : existing?.openedAt ?? timestamp,
    changedAt: timestamp,
    ...(!breached ? { resolvedAt: timestamp } : {})
  };
  return {
    alert,
    event: {
      eventId: randomUUID(),
      alertId: alert.alertId,
      monitorId: monitor.monitorId,
      ruleId: rule.ruleId,
      functionId: monitor.functionId,
      action,
      severity: rule.severity,
      observedValue,
      threshold: rule.threshold,
      timestamp
    }
  };
}

function monitoringRuleValue(
  rule: LogicFunctionMonitoringRule,
  summary: LogicFunctionMonitoringSummary
): number | undefined {
  switch (rule.kind) {
    case "duration_p95": return summary.durationP95Ms;
    case "failures": return summary.failures;
    case "user_facing_failures": return summary.userFacingFailures;
    case "non_user_facing_failures": return summary.nonUserFacingFailures;
  }
}

function assertMonitorRequest(
  request: LogicFunctionMonitorUpsertRequest,
  definition: LogicFunctionDefinition
): void {
  if (request.functionId !== definition.id) {
    throw new LogicServiceError("Function monitor functionId does not match the requested Function", 400);
  }
  if (!request.title?.trim()) {
    throw new LogicServiceError("Function monitor title is required", 400);
  }
  if (request.title.trim().length > 200) {
    throw new LogicServiceError("Function monitor title cannot exceed 200 characters", 400);
  }
  normalizeMonitorScope(request.scope, definition);
  if (request.monitorId && !/^[a-zA-Z0-9_.-]{1,160}$/.test(request.monitorId)) {
    throw new LogicServiceError("Function monitor monitorId is invalid", 400);
  }
  if (!Array.isArray(request.rules) || !request.rules.length) {
    throw new LogicServiceError("Function monitor requires at least one rule", 400);
  }
  if (request.rules.length > 50) {
    throw new LogicServiceError("Function monitor cannot contain more than 50 rules", 400);
  }
  const ids = new Set<string>();
  for (const rule of request.rules) {
    if (!rule.ruleId?.trim() || !/^[a-zA-Z0-9_.-]{1,160}$/.test(rule.ruleId) || ids.has(rule.ruleId)) {
      throw new LogicServiceError("Function monitor rule IDs must be non-empty and unique", 400);
    }
    ids.add(rule.ruleId);
    normalizeRule(rule);
  }
}

function normalizeMonitorScope(
  scope: LogicFunctionMonitorScope | undefined,
  definition: LogicFunctionDefinition
): LogicFunctionMonitorScope {
  if (!scope || scope.kind === "function") {
    const functionId = scope?.functionId?.trim() || definition.id;
    if (functionId !== definition.id) {
      throw new LogicServiceError("Function monitor scope cannot move to another Function", 400);
    }
    return { kind: "function", functionId: definition.id };
  }
  if (!["workflow_lineage", "workshop", "osdk_application"].includes(scope.kind)) {
    throw new LogicServiceError("Function monitor dynamic scope kind is invalid", 400);
  }
  const projectId = scope.projectId?.trim();
  if (!projectId || projectId.length > 200) {
    throw new LogicServiceError("Function monitor dynamic scope projectId is invalid", 400);
  }
  if (definition.projectBinding?.projectId && definition.projectBinding.projectId !== projectId) {
    throw new LogicServiceError("Function monitor dynamic scope must remain in the Function project", 400);
  }
  if (scope.kind === "workflow_lineage") return { kind: scope.kind, projectId };
  const resourceId = scope.resourceId?.trim();
  if (!resourceId || resourceId.length > 200) {
    throw new LogicServiceError("Function monitor dynamic scope resourceId is invalid", 400);
  }
  return { kind: scope.kind, projectId, resourceId };
}

function normalizeRule(rule: LogicFunctionMonitoringRule): LogicFunctionMonitoringRule {
  if (!["duration_p95", "failures", "user_facing_failures", "non_user_facing_failures"].includes(rule.kind)) {
    throw new LogicServiceError(`unsupported Function monitoring rule: ${String(rule.kind)}`, 400);
  }
  if (!Number.isFinite(rule.threshold) || rule.threshold <= 0) {
    throw new LogicServiceError("Function monitoring threshold must be positive", 400);
  }
  if (rule.kind !== "duration_p95" && !Number.isInteger(rule.threshold)) {
    throw new LogicServiceError("Function failure thresholds must be integers", 400);
  }
  if (!Number.isInteger(rule.windowMinutes) || rule.windowMinutes < 1 || rule.windowMinutes > 44_640) {
    throw new LogicServiceError("Function monitoring windowMinutes must be between 1 and 44640", 400);
  }
  if (rule.severity !== "warning" && rule.severity !== "critical") {
    throw new LogicServiceError("Function monitoring severity must be warning or critical", 400);
  }
  return {
    ...rule,
    ruleId: rule.ruleId.trim(),
    enabled: rule.enabled !== false
  };
}

function requireMonitorPersistence(
  persistence: PlatformPersistenceService | undefined
): NonNullable<PlatformPersistenceService["logicDrafts"]> {
  if (!persistence?.logicDrafts) {
    throw new LogicServiceError("PostgreSQL Logic Function monitor persistence is required", 503);
  }
  return persistence.logicDrafts;
}
