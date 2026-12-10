import type { LogicFunctionId } from "../../logic.js";

export interface LogicFunctionMonitoringDailySummary {
  date: string;
  runs: number;
  completed: number;
  failures: number;
  durationP95Ms?: number;
}

export interface LogicFunctionMonitoringVersionSummary {
  version: string;
  runs: number;
  failures: number;
  userFacingFailures: number;
  nonUserFacingFailures: number;
  durationP95Ms?: number;
  failureCategories?: LogicFunctionFailureCategoryCounts;
  daily?: LogicFunctionMonitoringDailySummary[];
}

export type LogicFunctionFailureCategory =
  | "runtime_failure"
  | "resource_limit_exceeded"
  | "user_facing_error"
  | "invalid_inputs_error"
  | "invalid_output_error"
  | "data_loading_not_allowed_error"
  | "undeclared_object_types_edited_error"
  | "structured_error"
  | "deployment_error"
  | "consistent_snapshot_error";

export type LogicFunctionFailureCategoryCounts = Record<LogicFunctionFailureCategory, number>;

export interface LogicFunctionMonitoringSummary {
  functionId: LogicFunctionId;
  from: string;
  to: string;
  runs: number;
  completed: number;
  failures: number;
  userFacingFailures: number;
  nonUserFacingFailures: number;
  durationP95Ms?: number;
  lastRunAt?: string;
  failureCategories?: LogicFunctionFailureCategoryCounts;
  daily?: LogicFunctionMonitoringDailySummary[];
  versions: LogicFunctionMonitoringVersionSummary[];
}

export interface LogicFunctionMonitoringResponse {
  ok: true;
  generatedAt: string;
  monitoring: LogicFunctionMonitoringSummary;
}

export type LogicFunctionMonitoringRuleKind =
  | "duration_p95"
  | "failures"
  | "user_facing_failures"
  | "non_user_facing_failures";

export type LogicFunctionMonitoringSeverity = "warning" | "critical";

export interface LogicFunctionMonitoringRule {
  ruleId: string;
  kind: LogicFunctionMonitoringRuleKind;
  threshold: number;
  windowMinutes: number;
  severity: LogicFunctionMonitoringSeverity;
  enabled: boolean;
}

export type LogicFunctionMonitorScope =
  | {
      kind: "function";
      functionId: LogicFunctionId;
    }
  | {
      kind: "workflow_lineage";
      projectId: string;
    }
  | {
      kind: "workshop";
      projectId: string;
      resourceId: string;
    }
  | {
      kind: "osdk_application";
      projectId: string;
      resourceId: string;
    };

export interface LogicFunctionMonitorRecord {
  monitorId: string;
  functionId: LogicFunctionId;
  projectId?: string;
  resourceId?: string;
  title: string;
  scope?: LogicFunctionMonitorScope;
  resolvedFunctionIds?: LogicFunctionId[];
  scopeResolvedAt?: string;
  scopeDiagnostics?: string[];
  rules: LogicFunctionMonitoringRule[];
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
  lastEvaluatedAt?: string;
  nextEvaluationAt?: string;
}

export interface LogicFunctionMonitorUpsertRequest {
  monitorId?: string;
  functionId: LogicFunctionId;
  projectId?: string;
  resourceId?: string;
  title: string;
  scope?: LogicFunctionMonitorScope;
  rules: LogicFunctionMonitoringRule[];
}

export interface LogicFunctionMonitoringAlertRecord {
  alertId: string;
  monitorId: string;
  ruleId: string;
  functionId: LogicFunctionId;
  status: "active" | "resolved";
  severity: LogicFunctionMonitoringSeverity;
  observedValue: number;
  threshold: number;
  windowMinutes: number;
  openedAt: string;
  changedAt: string;
  resolvedAt?: string;
}

export interface LogicFunctionMonitoringAlertEvent {
  eventId: string;
  alertId: string;
  monitorId: string;
  ruleId: string;
  functionId: LogicFunctionId;
  action: "opened" | "updated" | "resolved";
  severity: LogicFunctionMonitoringSeverity;
  observedValue: number;
  threshold: number;
  timestamp: string;
}

export interface LogicFunctionAlertSubscriptionRecord {
  subscriptionId: string;
  functionId: LogicFunctionId;
  monitorId: string;
  userId: string;
  enabled: boolean;
  minimumSeverity: LogicFunctionMonitoringSeverity;
  notifyOn: Array<"opened" | "resolved">;
  createdAt: string;
  updatedAt: string;
}

export interface LogicFunctionAlertSubscriptionUpsertRequest {
  functionId: LogicFunctionId;
  monitorId: string;
  enabled: boolean;
  minimumSeverity?: LogicFunctionMonitoringSeverity;
  notifyOn?: Array<"opened" | "resolved">;
}

export interface LogicFunctionAlertSubscriptionResponse {
  ok: true;
  generatedAt: string;
  subscription: LogicFunctionAlertSubscriptionRecord;
}

export interface LogicFunctionAlertNotificationRecord {
  notificationId: string;
  subscriptionId: string;
  functionId: LogicFunctionId;
  monitorId: string;
  alertId: string;
  eventId: string;
  userId: string;
  channel: "foundry_inbox";
  subject: string;
  body: string;
  severity: LogicFunctionMonitoringSeverity;
  action: "opened" | "resolved";
  deliveredAt: string;
}

export interface LogicFunctionMonitorsResponse {
  ok: true;
  generatedAt: string;
  monitors: LogicFunctionMonitorRecord[];
  alerts: LogicFunctionMonitoringAlertRecord[];
  events?: LogicFunctionMonitoringAlertEvent[];
  subscriptions?: LogicFunctionAlertSubscriptionRecord[];
  notifications?: LogicFunctionAlertNotificationRecord[];
}

export interface LogicFunctionMonitorResponse {
  ok: true;
  generatedAt: string;
  monitor: LogicFunctionMonitorRecord;
}

export interface LogicFunctionTelemetryLogRecord {
  timestamp: string;
  severity: "info" | "warning" | "error";
  body: string;
  attributes: Record<string, string | number | boolean>;
}

export interface LogicFunctionTelemetrySpanRecord {
  spanId: string;
  parentSpanId?: string;
  name: string;
  startedAt: string;
  completedAt?: string;
  durationMs?: number;
  status: "ok" | "error";
  attributes: Record<string, string | number | boolean>;
}

export interface LogicFunctionTelemetry {
  logs: LogicFunctionTelemetryLogRecord[];
  spans: LogicFunctionTelemetrySpanRecord[];
  metrics: {
    executionDurationMs?: number;
  };
}
