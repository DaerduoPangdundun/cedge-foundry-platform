import type {
  LogicDraftRecord,
  LogicEvalRunComparisonRecord,
  LogicEvalRunRecord,
  LogicFunctionMonitoringSummary,
  LogicFunctionMonitorRecord,
  LogicFunctionMonitoringAlertEvent,
  LogicFunctionMonitoringAlertRecord,
  LogicFunctionAlertNotificationRecord,
  LogicFunctionAlertSubscriptionRecord,
  LogicFunctionRunRecord,
  LogicFunctionVersionRecord
} from "#shared/logic";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";

export interface PlatformLogicDraftListFilters extends PlatformTenantScope {
  projectId?: string;
  resourceId?: string;
  functionId?: string;
  /** Restrict history to this actor plus explicitly project-scoped records. */
  actorId?: string;
  includeArchived?: boolean;
}

export interface PlatformLogicDraftCursor {
  updatedAt: string;
  draftId: string;
}

export interface PlatformLogicDraftPageOptions extends PlatformLogicDraftListFilters {
  branchName?: string;
  limit?: number;
  cursor?: PlatformLogicDraftCursor;
}

export interface PlatformLogicDraftPage {
  drafts: LogicDraftRecord[];
  nextCursor?: PlatformLogicDraftCursor;
}

export interface PlatformLogicRunHistorySummary {
  rowCount: number;
  contentDigest: string;
}

export interface PlatformLogicRunHistorySummaryPending {
  run?: LogicFunctionRunRecord;
  evalRun?: LogicEvalRunRecord;
  runs?: LogicFunctionRunRecord[];
  evalRuns?: LogicEvalRunRecord[];
}

export interface PlatformLogicDraftUpsertOperation extends PlatformTenantScope {
  kind: "logic-draft.upsert";
  /** Atomic full payload comparison; null means create only. Undefined keeps legacy direct-writer semantics. */
  expectedDraft?: LogicDraftRecord | null;
  namespace: string;
  draft: LogicDraftRecord;
}

export interface PlatformLogicRunUpsertOperation extends PlatformTenantScope {
  kind: "logic-run.upsert";
  namespace: string;
  run: LogicFunctionRunRecord;
}

export interface PlatformLogicFunctionVersionPublishOperation extends PlatformTenantScope {
  kind: "logic-function-version.publish";
  namespace: string;
  version: LogicFunctionVersionRecord;
}

export interface PlatformLogicFunctionVersionConfigurationUpsertOperation extends PlatformTenantScope {
  kind: "logic-function-version-configuration.upsert";
  namespace: string;
  functionId: string;
  version: string;
  runtimeConfiguration: NonNullable<LogicFunctionVersionRecord["runtimeConfiguration"]>;
}

export interface PlatformLogicFunctionMonitorUpsertOperation extends PlatformTenantScope {
  kind: "logic-function-monitor.upsert";
  namespace: string;
  monitor: LogicFunctionMonitorRecord;
}

export interface PlatformLogicFunctionMonitoringAlertUpsertOperation extends PlatformTenantScope {
  kind: "logic-function-monitoring-alert.upsert";
  namespace: string;
  alert: LogicFunctionMonitoringAlertRecord;
  event?: LogicFunctionMonitoringAlertEvent;
}

export interface PlatformLogicFunctionAlertSubscriptionUpsertOperation extends PlatformTenantScope {
  kind: "logic-function-alert-subscription.upsert";
  namespace: string;
  subscription: LogicFunctionAlertSubscriptionRecord;
}

export interface PlatformLogicFunctionAlertNotificationUpsertOperation extends PlatformTenantScope {
  kind: "logic-function-alert-notification.upsert";
  namespace: string;
  notification: LogicFunctionAlertNotificationRecord;
}

export interface PlatformLogicEvalRunUpsertOperation extends PlatformTenantScope {
  kind: "logic-eval-run.upsert";
  namespace: string;
  evalRun: LogicEvalRunRecord;
}

export interface PlatformLogicEvalComparisonUpsertOperation extends PlatformTenantScope {
  kind: "logic-eval-comparison.upsert";
  namespace: string;
  comparison: LogicEvalRunComparisonRecord;
}

export interface PlatformLogicDraftPersistence {
  /** Native exact reference lookup; source declarations do not grant visibility. */
  getFunctionVersionByRid?(namespace:string,rid:string,version:string,tenant?:PlatformTenantScope):Promise<LogicFunctionVersionRecord|null>;
  getFunctionVersion(
    namespace: string,
    functionId: string,
    version: string,
    tenant?: PlatformTenantScope
  ): Promise<LogicFunctionVersionRecord | null>;
  listFunctionVersions(
    namespace: string,
    functionId: string,
    limit?: number,
    tenant?: PlatformTenantScope
  ): Promise<LogicFunctionVersionRecord[]>;
  getFunctionMonitor(
    namespace: string,
    monitorId: string,
    tenant?: PlatformTenantScope
  ): Promise<LogicFunctionMonitorRecord | null>;
  listFunctionMonitors(
    namespace: string,
    functionId: string,
    tenant?: PlatformTenantScope
  ): Promise<LogicFunctionMonitorRecord[]>;
  listDueFunctionMonitors(
    namespace: string,
    dueAt: string,
    limit?: number,
    tenant?: PlatformTenantScope
  ): Promise<LogicFunctionMonitorRecord[]>;
  listFunctionMonitoringAlerts(
    namespace: string,
    functionId: string,
    tenant?: PlatformTenantScope
  ): Promise<LogicFunctionMonitoringAlertRecord[]>;
  listFunctionMonitoringAlertEvents(
    namespace: string,
    functionId: string,
    limit?: number,
    tenant?: PlatformTenantScope
  ): Promise<LogicFunctionMonitoringAlertEvent[]>;
  listFunctionAlertSubscriptions(
    namespace: string,
    functionId: string,
    tenant?: PlatformTenantScope
  ): Promise<LogicFunctionAlertSubscriptionRecord[]>;
  listFunctionAlertNotifications(
    namespace: string,
    functionId: string,
    limit?: number,
    tenant?: PlatformTenantScope
  ): Promise<LogicFunctionAlertNotificationRecord[]>;
  getDraft(namespace: string, draftId: string, tenant?: PlatformTenantScope): Promise<LogicDraftRecord | null>;
  listDrafts(namespace: string, limit?: number, filters?: PlatformLogicDraftListFilters): Promise<LogicDraftRecord[]>;
  listDraftsPage(namespace: string, options?: PlatformLogicDraftPageOptions): Promise<PlatformLogicDraftPage>;
  getRun(namespace: string, runId: string, tenant?: PlatformTenantScope): Promise<LogicFunctionRunRecord | null>;
  listRuns(namespace: string, limit?: number, filters?: PlatformLogicDraftListFilters): Promise<LogicFunctionRunRecord[]>;
  summarizeFunctionMonitoring(
    namespace: string,
    functionId: string,
    from: string,
    to: string,
    filters?: PlatformLogicDraftListFilters
  ): Promise<LogicFunctionMonitoringSummary>;
  summarizeFunctionsMonitoring(
    namespace: string,
    functionIds: string[],
    from: string,
    to: string,
    filters?: PlatformLogicDraftListFilters
  ): Promise<LogicFunctionMonitoringSummary>;
  getEvalRun(namespace: string, evalRunId: string, tenant?: PlatformTenantScope): Promise<LogicEvalRunRecord | null>;
  listEvalRuns(namespace: string, limit?: number, filters?: PlatformLogicDraftListFilters): Promise<LogicEvalRunRecord[]>;
  summarizeRunHistory(
    namespace: string,
    filters?: PlatformLogicDraftListFilters,
    pending?: PlatformLogicRunHistorySummaryPending
  ): Promise<PlatformLogicRunHistorySummary>;
  getEvalComparison(namespace: string, comparisonId: string, tenant?: PlatformTenantScope): Promise<LogicEvalRunComparisonRecord | null>;
  listEvalComparisons(namespace: string, limit?: number, tenant?: PlatformTenantScope): Promise<LogicEvalRunComparisonRecord[]>;
}
