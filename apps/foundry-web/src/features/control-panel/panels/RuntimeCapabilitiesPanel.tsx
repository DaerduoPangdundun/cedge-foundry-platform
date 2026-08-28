import { Alert, Button, Callout, Card, FormGroup, HTMLSelect, Icon, InputGroup, Intent, NonIdealState, Spinner, Tag } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import { apiGet, apiPost } from "../../../shared/api";
import { useI18n } from "../../../i18n/context";
import { localizedText } from "../../../shared/localized-text";
import { withProjectIdQuery } from "../../../shared/project-query";
import { useVisibilityAwarePolling } from "../../../shared/useVisibilityAwarePolling";
import type {
  ControlPanelSettingsResponse,
  GovernedExternalTaskAlertResponse,
  GovernedExternalTaskListResponse,
  GovernedExternalTaskRunStatus,
  GovernedExternalTaskRunResponse,
  GovernedExternalTaskWorkerDesiredState,
  GovernedExternalTaskWorkerLifecycleAuditResponse,
  GovernedExternalTaskWorkerLifecycleResponse,
  GovernedExternalTaskWorkerStatus,
  HealthResponse,
  PlatformAuthSessionResponse,
  PlatformRuntimeLifecycleEvent,
  PlatformRuntimeLifecycleEventsResponse,
  PlatformPostgresBackupInventoryResponse,
  PlatformRuntimeDiagnosticStatus,
  PlatformRuntimeDiagnosticsResponse,
  PlatformRuntimeDiagnosticAlertEvent,
  PlatformRuntimeDiagnosticAlertEventsResponse,
  PlatformRuntimeDependencyHealthResponse,
  PlatformRuntimeDependencyMonitorStatus,
  PlatformRuntimeDependencyMonitorStatusResponse,
  PlatformRuntimeDependencyStatus,
  PlatformRuntimeDependencyAlertEvent,
  PlatformRuntimeDependencyAlertEventsResponse,
  PlatformSystemSummaryResponse,
  RuntimeBusinessCapability,
  RuntimeCapabilitiesResponse
} from "../../../shared/types";
import { PLATFORM_ADMIN_PERMISSION, sessionHasPlatformPermission } from "../shared/access";
import { compactDateTimeLabel, serviceAccountErrorMessage } from "../shared/utils";

type RuntimeCapabilityFilter = "all" | "enabled" | "disabled";
type RuntimeBusinessCapabilityFilter = "all" | RuntimeBusinessCapability["status"] | "issues";
type RuntimeBusinessCapabilityValidationIssue =
  NonNullable<RuntimeCapabilitiesResponse["businessCapabilityValidation"]>["issues"][number];
type GovernedTaskOperatorAction = { action: "cancel" | "retry"; runId: string; taskId: string };

function apiGetWithSignal<T>(path: string, signal?: AbortSignal): Promise<T> {
  return signal ? apiGet<T>(path, { signal }) : apiGet<T>(path);
}

type RuntimeCapabilitiesSettings = {
  health?: HealthResponse;
  status?: string;
  summary?: PlatformSystemSummaryResponse;
  surface?: string;
};

type RuntimeReadinessResponse = {
  kind: "platform_runtime_readiness";
  ok: boolean;
  state: "starting" | "ready" | "draining" | "stopped" | "failed";
  generatedAt: string;
  startedAt: string;
  readyAt?: string;
  drainingAt?: string;
  signal?: string;
  shutdownTimeoutMs: number;
};

type RuntimeCapabilityRow = {
  id: string;
  enabled: boolean;
  kind: "installed" | "optional";
};

function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function optionalCapabilityRows(value: unknown): RuntimeCapabilityRow[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  return Object.entries(value).map(([id, enabled]) => ({
    id,
    enabled: enabled === true,
    kind: "optional"
  }));
}

function storageKernelCapabilityRows(summary: PlatformSystemSummaryResponse | undefined): RuntimeCapabilityRow[] {
  const catalog = summary?.kernelCatalog;
  if (!catalog) return [];
  return catalog.capabilities.map((capability) => ({
    id: capability.id,
    enabled: capability.status === "ready",
    kind: "installed" as const
  }));
}

export function capabilityRows(summary: PlatformSystemSummaryResponse | undefined): RuntimeCapabilityRow[] {
  const installed = asStringArray(summary?.installedCapabilities).map((id) => ({
    id,
    enabled: true,
    kind: "installed" as const
  }));
  const storageKernel = storageKernelCapabilityRows(summary);
  const optional = optionalCapabilityRows(summary?.optionalCapabilities);
  const installedIds = new Set([...installed, ...storageKernel].map((row) => row.id));
  return [
    ...installed,
    ...storageKernel.filter((row) => !installed.some((installedRow) => installedRow.id === row.id)),
    ...optional.filter((row) => !installedIds.has(row.id))
  ].sort((left, right) => left.id.localeCompare(right.id));
}

function booleanIntent(value: boolean | undefined): Intent {
  if (value === true) return Intent.SUCCESS;
  if (value === false) return Intent.WARNING;
  return Intent.NONE;
}

function booleanLabel(value: boolean | undefined, i18n: ReturnType<typeof useI18n>): string {
  if (value === undefined) return i18n.t("common.notAvailable");
  return value ? i18n.t("common.yes") : i18n.t("common.no");
}

function capabilityTitle(capability: RuntimeBusinessCapability, locale: string): string {
  return localizedText(capability.title, locale) ?? capability.id;
}

function capabilitySummary(capability: RuntimeBusinessCapability, locale: string): string {
  return localizedText(capability.summary, locale) ?? capability.id;
}

function businessCapabilityIntent(status: RuntimeBusinessCapability["status"]): Intent {
  if (status === "ready") return Intent.SUCCESS;
  if (status === "partial" || status === "planned") return Intent.WARNING;
  return Intent.DANGER;
}

export function runtimeLifecycleEventIntent(event: PlatformRuntimeLifecycleEvent): Intent {
  if (event.event === "ready" || event.event === "recovered" || event.event === "stopped") return Intent.SUCCESS;
  if (event.event === "failed") return Intent.DANGER;
  return Intent.WARNING;
}

export function runtimeDiagnosticIntent(status: PlatformRuntimeDiagnosticStatus): Intent {
  if (status === "healthy") return Intent.SUCCESS;
  if (status === "critical") return Intent.DANGER;
  return Intent.WARNING;
}

export function runtimeDiagnosticAlertIntent(event: PlatformRuntimeDiagnosticAlertEvent): Intent {
  if (event.action === "resolved") return Intent.SUCCESS;
  if (event.status === "critical") return Intent.DANGER;
  return Intent.WARNING;
}

export function runtimeDependencyIntent(status: PlatformRuntimeDependencyStatus): Intent {
  if (status === "ready") return Intent.SUCCESS;
  if (status === "unavailable") return Intent.DANGER;
  if (status === "degraded") return Intent.WARNING;
  return Intent.NONE;
}

export function runtimeDependencyAlertIntent(event: PlatformRuntimeDependencyAlertEvent): Intent {
  if (event.action === "resolved") return Intent.SUCCESS;
  if (event.status === "unavailable") return Intent.DANGER;
  return Intent.WARNING;
}

export function runtimeDependencyMonitorIntent(status: PlatformRuntimeDependencyMonitorStatus): Intent {
  if (status === "healthy") return Intent.SUCCESS;
  if (status === "stale") return Intent.DANGER;
  return Intent.WARNING;
}

export function governedTaskStatusIntent(status: GovernedExternalTaskRunStatus): Intent {
  if (status === "succeeded") return Intent.SUCCESS;
  if (status === "failed" || status === "cancelled") return Intent.DANGER;
  if (status === "running") return Intent.PRIMARY;
  return Intent.WARNING;
}

export function governedTaskWorkerStatusIntent(status: GovernedExternalTaskWorkerStatus): Intent {
  return status === "online" ? Intent.SUCCESS : Intent.DANGER;
}

export function governedTaskWorkerDesiredStateIntent(state: GovernedExternalTaskWorkerDesiredState): Intent {
  if (state === "active") return Intent.SUCCESS;
  if (state === "disabled") return Intent.DANGER;
  return Intent.WARNING;
}

function governedTaskAlertIntent(severity: "warning" | "critical"): Intent {
  return severity === "critical" ? Intent.DANGER : Intent.WARNING;
}

function runtimeDependencyAlertLabel(event: PlatformRuntimeDependencyAlertEvent, i18n: ReturnType<typeof useI18n>): string {
  return i18n.t(`aipControl.runtime.dependencyAlertAction.${event.action}`);
}

function runtimeDependencyOverallIntent(status: PlatformRuntimeDependencyHealthResponse["status"]): Intent {
  if (status === "healthy") return Intent.SUCCESS;
  if (status === "unavailable") return Intent.DANGER;
  return Intent.WARNING;
}

function runtimeDependencyReasonLabel(
  dependency: PlatformRuntimeDependencyHealthResponse["dependencies"][number],
  i18n: ReturnType<typeof useI18n>
): string | undefined {
  if (dependency.reason) return i18n.t(`aipControl.runtime.dependencyReason.${dependency.reason}`);
  return dependency.message;
}

function runtimeDependencySchedulerMetrics(
  dependency: PlatformRuntimeDependencyHealthResponse["dependencies"][number],
  i18n: ReturnType<typeof useI18n>
): string | undefined {
  if (dependency.kind !== "scheduler" || !dependency.metadata) return undefined;
  const ticks = Number(dependency.metadata.ticks ?? 0);
  const failures = Number(dependency.metadata.failures ?? 0);
  const intervalSeconds = Math.round(Number(dependency.metadata.intervalMs ?? 0) / 1000);
  const drained = Number(dependency.metadata.drainedSchedules ?? 0);
  return i18n.t("aipControl.runtime.dependencySchedulerMetrics", {
    ticks,
    failures,
    intervalSeconds,
    drained
  });
}

function runtimeDiagnosticAlertLabel(event: PlatformRuntimeDiagnosticAlertEvent, i18n: ReturnType<typeof useI18n>): string {
  return i18n.t(`aipControl.runtime.diagnosticAlertAction.${event.action}`);
}

function byteSizeLabel(bytes: number, locale: string): string {
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(bytes / (1024 * 1024))} MiB`;
}

function uptimeLabel(seconds: number, locale: string): string {
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  if (hours > 0) return `${new Intl.NumberFormat(locale).format(hours)} h ${minutes % 60} min`;
  return `${new Intl.NumberFormat(locale).format(minutes)} min`;
}

function runtimeLifecycleEventLabel(event: PlatformRuntimeLifecycleEvent, i18n: ReturnType<typeof useI18n>): string {
  if (event.event === "starting") return i18n.t("aipControl.runtime.eventStarting");
  if (event.event === "ready") return i18n.t("aipControl.runtime.eventReady");
  if (event.event === "draining") return i18n.t("aipControl.runtime.eventDraining");
  if (event.event === "stopped") return i18n.t("aipControl.runtime.eventStopped");
  if (event.event === "failed") return i18n.t("aipControl.runtime.eventFailed");
  return i18n.t("aipControl.runtime.eventRecovered");
}

function validationIssueIntent(issue: RuntimeBusinessCapabilityValidationIssue): Intent {
  return issue.severity === "error" ? Intent.DANGER : Intent.WARNING;
}

function listSize(value: string[] | undefined): number {
  return value?.length ?? 0;
}

function searchableBusinessCapability(capability: RuntimeBusinessCapability, locale: string): string {
  return [
    capability.id,
    capabilityTitle(capability, locale),
    capabilitySummary(capability, locale),
    capability.domain,
    capability.status,
    capability.demoFit,
    ...capability.objectTypes,
    ...capability.tools,
    ...capability.actionTypes,
    ...capability.scenarios,
    ...capability.dataSources,
    ...capability.gaps,
    ...capability.nextActions
  ].join(" ").toLowerCase();
}

export function ControlPanelRuntimeCapabilities({
  authSession,
  projectId
}: {
  authSession: PlatformAuthSessionResponse | null;
  projectId?: string | null;
}) {
  const i18n = useI18n();
  const canRead = sessionHasPlatformPermission(authSession, PLATFORM_ADMIN_PERMISSION);
  const [settings, setSettings] = useState<RuntimeCapabilitiesSettings | null>(null);
  const [capabilitiesResponse, setCapabilitiesResponse] = useState<RuntimeCapabilitiesResponse | null>(null);
  const [readiness, setReadiness] = useState<RuntimeReadinessResponse | null>(null);
  const [lifecycleEvents, setLifecycleEvents] = useState<PlatformRuntimeLifecycleEventsResponse | null>(null);
  const [runtimeDiagnostics, setRuntimeDiagnostics] = useState<PlatformRuntimeDiagnosticsResponse | null>(null);
  const [diagnosticAlerts, setDiagnosticAlerts] = useState<PlatformRuntimeDiagnosticAlertEventsResponse | null>(null);
  const [dependencyHealth, setDependencyHealth] = useState<PlatformRuntimeDependencyHealthResponse | null>(null);
  const [dependencyMonitor, setDependencyMonitor] = useState<PlatformRuntimeDependencyMonitorStatusResponse | null>(null);
  const [dependencyAlerts, setDependencyAlerts] = useState<PlatformRuntimeDependencyAlertEventsResponse | null>(null);
  const [governedTasks, setGovernedTasks] = useState<GovernedExternalTaskListResponse | null>(null);
  const [governedTaskAlerts, setGovernedTaskAlerts] = useState<GovernedExternalTaskAlertResponse | null>(null);
  const [postgresBackups, setPostgresBackups] = useState<PlatformPostgresBackupInventoryResponse | null>(null);
  const [workerLifecycleAudit, setWorkerLifecycleAudit] = useState<GovernedExternalTaskWorkerLifecycleAuditResponse | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<RuntimeCapabilityFilter>("all");
  const [businessQuery, setBusinessQuery] = useState("");
  const [businessFilter, setBusinessFilter] = useState<RuntimeBusinessCapabilityFilter>("all");
  const [loading, setLoading] = useState(false);
  const [businessLoading, setBusinessLoading] = useState(false);
  const [lifecycleLoading, setLifecycleLoading] = useState(false);
  const [diagnosticLoading, setDiagnosticLoading] = useState(false);
  const [diagnosticAlertsLoading, setDiagnosticAlertsLoading] = useState(false);
  const [dependencyLoading, setDependencyLoading] = useState(false);
  const [dependencyMonitorLoading, setDependencyMonitorLoading] = useState(false);
  const [dependencyAlertsLoading, setDependencyAlertsLoading] = useState(false);
  const [governedTasksLoading, setGovernedTasksLoading] = useState(false);
  const [workerLifecycleLoadingId, setWorkerLifecycleLoadingId] = useState<string | null>(null);
  const [governedTaskAction, setGovernedTaskAction] = useState<GovernedTaskOperatorAction | null>(null);
  const [governedTaskActionLoading, setGovernedTaskActionLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [businessError, setBusinessError] = useState<string | null>(null);
  const [lifecycleError, setLifecycleError] = useState<string | null>(null);
  const [diagnosticError, setDiagnosticError] = useState<string | null>(null);
  const [diagnosticAlertsError, setDiagnosticAlertsError] = useState<string | null>(null);
  const [dependencyError, setDependencyError] = useState<string | null>(null);
  const [dependencyMonitorError, setDependencyMonitorError] = useState<string | null>(null);
  const [dependencyAlertsError, setDependencyAlertsError] = useState<string | null>(null);
  const [governedTasksError, setGovernedTasksError] = useState<string | null>(null);

  const health = settings?.health;
  const summary = settings?.summary;
  const rows = useMemo(() => capabilityRows(summary), [summary]);
  const businessCapabilities = capabilitiesResponse?.businessCapabilities ?? [];
  const validation = capabilitiesResponse?.businessCapabilityValidation;
  const validationIssues = validation?.issues ?? [];
  const validationIssuesByCapability = useMemo(() => {
    const byCapability = new Map<string, RuntimeBusinessCapabilityValidationIssue[]>();
    for (const issue of validationIssues) {
      const existing = byCapability.get(issue.capabilityId) ?? [];
      existing.push(issue);
      byCapability.set(issue.capabilityId, existing);
    }
    return byCapability;
  }, [validationIssues]);
  const filteredRows = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return rows.filter((row) => {
      if (filter === "enabled" && !row.enabled) return false;
      if (filter === "disabled" && row.enabled) return false;
      return !normalizedQuery || row.id.toLowerCase().includes(normalizedQuery) || row.kind.includes(normalizedQuery);
    });
  }, [filter, query, rows]);
  const filteredBusinessCapabilities = useMemo(() => {
    const normalizedQuery = businessQuery.trim().toLowerCase();
    return businessCapabilities.filter((capability) => {
      if (businessFilter === "issues" && !validationIssuesByCapability.has(capability.id)) return false;
      if (businessFilter !== "all" && businessFilter !== "issues" && capability.status !== businessFilter) return false;
      if (!normalizedQuery) return true;
      return searchableBusinessCapability(capability, i18n.locale).includes(normalizedQuery);
    });
  }, [businessCapabilities, businessFilter, businessQuery, i18n.locale, validationIssuesByCapability]);
  const enabledCount = rows.filter((row) => row.enabled).length;
  const disabledCount = rows.length - enabledCount;
  const persistence = health?.persistence;
  const businessCounts = useMemo(() => ({
    ready: businessCapabilities.filter((capability) => capability.status === "ready").length,
    partial: businessCapabilities.filter((capability) => capability.status === "partial").length,
    blocked: businessCapabilities.filter((capability) => capability.status === "blocked").length,
    planned: businessCapabilities.filter((capability) => capability.status === "planned").length,
    issues: validationIssuesByCapability.size
  }), [businessCapabilities, validationIssuesByCapability.size]);

  async function loadRuntimeCapabilities(signal?: AbortSignal) {
    if (!canRead) return;
    setLoading(true);
    setError(null);
    try {
      const response = await apiGetWithSignal<ControlPanelSettingsResponse<RuntimeCapabilitiesSettings>>(
        "/api/control-panel/modules/runtime-capabilities/settings",
        signal
      );
      if (signal?.aborted) return;
      setSettings(response.settings);
    } catch (loadError) {
      if (!signal?.aborted) setError(serviceAccountErrorMessage(loadError, i18n.t("aipControl.runtime.loadFailed")));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }

  async function loadBusinessCapabilities(signal?: AbortSignal) {
    if (!canRead) return;
    setBusinessLoading(true);
    setBusinessError(null);
    try {
      const response = await apiGetWithSignal<RuntimeCapabilitiesResponse>(
        projectId
          ? withProjectIdQuery("/api/runtime/capabilities?includeValidation=true", projectId)
          : "/api/runtime/capabilities",
        signal
      );
      if (signal?.aborted) return;
      setCapabilitiesResponse(response);
    } catch (loadError) {
      if (!signal?.aborted) {
        setBusinessError(serviceAccountErrorMessage(loadError, i18n.t("aipControl.runtime.validationLoadFailed")));
      }
    } finally {
      if (!signal?.aborted) setBusinessLoading(false);
    }
  }

  async function loadReadiness(signal?: AbortSignal) {
    if (!canRead) return;
    try {
      const response = await apiGetWithSignal<RuntimeReadinessResponse>("/api/ready", signal);
      if (!signal?.aborted) setReadiness(response);
    } catch {
      if (!signal?.aborted) setReadiness(null);
    }
  }

  async function loadLifecycleEvents(signal?: AbortSignal) {
    if (!canRead) return;
    setLifecycleLoading(true);
    setLifecycleError(null);
    try {
      const response = await apiGetWithSignal<PlatformRuntimeLifecycleEventsResponse>(
        "/api/runtime/lifecycle-events?limit=20",
        signal
      );
      if (!signal?.aborted) setLifecycleEvents(response);
    } catch (loadError) {
      if (!signal?.aborted) {
        setLifecycleError(serviceAccountErrorMessage(loadError, i18n.t("aipControl.runtime.lifecycleLoadFailed")));
      }
    } finally {
      if (!signal?.aborted) setLifecycleLoading(false);
    }
  }

  async function loadRuntimeDiagnostics(signal?: AbortSignal) {
    if (!canRead) return;
    setDiagnosticLoading(true);
    setDiagnosticError(null);
    try {
      const response = await apiGetWithSignal<PlatformRuntimeDiagnosticsResponse>(
        "/api/runtime/diagnostics?limit=30",
        signal
      );
      if (!signal?.aborted) setRuntimeDiagnostics(response);
    } catch (loadError) {
      if (!signal?.aborted) {
        setDiagnosticError(serviceAccountErrorMessage(loadError, i18n.t("aipControl.runtime.diagnosticsLoadFailed")));
      }
    } finally {
      if (!signal?.aborted) setDiagnosticLoading(false);
    }
  }

  async function loadDiagnosticAlerts(signal?: AbortSignal) {
    if (!canRead) return;
    setDiagnosticAlertsLoading(true);
    setDiagnosticAlertsError(null);
    try {
      const response = await apiGetWithSignal<PlatformRuntimeDiagnosticAlertEventsResponse>(
        "/api/runtime/diagnostic-alerts?limit=20",
        signal
      );
      if (!signal?.aborted) setDiagnosticAlerts(response);
    } catch (loadError) {
      if (!signal?.aborted) {
        setDiagnosticAlertsError(serviceAccountErrorMessage(loadError, i18n.t("aipControl.runtime.diagnosticAlertsLoadFailed")));
      }
    } finally {
      if (!signal?.aborted) setDiagnosticAlertsLoading(false);
    }
  }

  async function loadDependencyHealth(signal?: AbortSignal) {
    if (!canRead) return;
    setDependencyLoading(true);
    setDependencyError(null);
    try {
      const response = await apiGetWithSignal<PlatformRuntimeDependencyHealthResponse>(
        "/api/runtime/dependencies",
        signal
      );
      if (!signal?.aborted) setDependencyHealth(response);
    } catch (loadError) {
      if (!signal?.aborted) {
        setDependencyError(serviceAccountErrorMessage(loadError, i18n.t("aipControl.runtime.dependenciesLoadFailed")));
      }
    } finally {
      if (!signal?.aborted) setDependencyLoading(false);
    }
  }

  async function loadDependencyAlerts(signal?: AbortSignal) {
    if (!canRead) return;
    setDependencyAlertsLoading(true);
    setDependencyAlertsError(null);
    try {
      const response = await apiGetWithSignal<PlatformRuntimeDependencyAlertEventsResponse>(
        "/api/runtime/dependency-alerts?limit=20",
        signal
      );
      if (!signal?.aborted) setDependencyAlerts(response);
    } catch (loadError) {
      if (!signal?.aborted) {
        setDependencyAlertsError(serviceAccountErrorMessage(loadError, i18n.t("aipControl.runtime.dependencyAlertsLoadFailed")));
      }
    } finally {
      if (!signal?.aborted) setDependencyAlertsLoading(false);
    }
  }

  async function loadDependencyMonitor(signal?: AbortSignal) {
    if (!canRead) return;
    setDependencyMonitorLoading(true);
    setDependencyMonitorError(null);
    try {
      const response = await apiGetWithSignal<PlatformRuntimeDependencyMonitorStatusResponse>(
        "/api/runtime/dependency-monitor",
        signal
      );
      if (!signal?.aborted) setDependencyMonitor(response);
    } catch (loadError) {
      if (!signal?.aborted) {
        setDependencyMonitorError(serviceAccountErrorMessage(loadError, i18n.t("aipControl.runtime.dependencyMonitorLoadFailed")));
      }
    } finally {
      if (!signal?.aborted) setDependencyMonitorLoading(false);
    }
  }

  async function loadGovernedTasks(signal?: AbortSignal) {
    if (!canRead) return;
    setGovernedTasksLoading(true);
    setGovernedTasksError(null);
    try {
      const [tasks, audit, alerts, backups] = await Promise.all([
        apiGetWithSignal<GovernedExternalTaskListResponse>("/api/runtime/governed-tasks?limit=20", signal),
        apiGetWithSignal<GovernedExternalTaskWorkerLifecycleAuditResponse>(
          "/api/runtime/governed-tasks/workers/lifecycle-events?limit=20",
          signal
        ),
        apiGetWithSignal<GovernedExternalTaskAlertResponse>("/api/runtime/governed-tasks/alerts?limit=20", signal),
        apiGetWithSignal<PlatformPostgresBackupInventoryResponse>("/api/runtime/backups/postgres", signal)
      ]);
      if (signal?.aborted) return;
      setGovernedTasks(tasks);
      setWorkerLifecycleAudit(audit);
      setGovernedTaskAlerts(alerts);
      setPostgresBackups(backups);
    } catch (loadError) {
      if (!signal?.aborted) {
        setGovernedTasksError(serviceAccountErrorMessage(loadError, i18n.t("aipControl.runtime.governedTasksLoadFailed")));
      }
    } finally {
      if (!signal?.aborted) setGovernedTasksLoading(false);
    }
  }

  async function setWorkerLifecycle(workerId: string, desiredState: GovernedExternalTaskWorkerDesiredState) {
    if (!canRead) return;
    setWorkerLifecycleLoadingId(workerId);
    setGovernedTasksError(null);
    try {
      await apiPost<GovernedExternalTaskWorkerLifecycleResponse>(
        `/api/runtime/governed-tasks/workers/${encodeURIComponent(workerId)}/lifecycle`,
        {
          desiredState,
          reason: i18n.t("aipControl.runtime.governedTaskWorkerLifecycleReason", { state: desiredState })
        }
      );
      await loadGovernedTasks();
    } catch (lifecycleError) {
      setGovernedTasksError(serviceAccountErrorMessage(
        lifecycleError,
        i18n.t("aipControl.runtime.governedTaskWorkerLifecycleFailed")
      ));
    } finally {
      setWorkerLifecycleLoadingId(null);
    }
  }

  async function executeGovernedTaskAction() {
    if (!canRead || !governedTaskAction) return;
    setGovernedTaskActionLoading(true);
    setGovernedTasksError(null);
    try {
      const reason = i18n.t(`aipControl.runtime.governedTaskActionReason.${governedTaskAction.action}`);
      await apiPost<GovernedExternalTaskRunResponse>(
        `/api/runtime/governed-tasks/${encodeURIComponent(governedTaskAction.runId)}/${governedTaskAction.action}`,
        { reason }
      );
      setGovernedTaskAction(null);
      await loadGovernedTasks();
    } catch (actionError) {
      setGovernedTasksError(serviceAccountErrorMessage(
        actionError,
        i18n.t("aipControl.runtime.governedTaskActionFailed")
      ));
    } finally {
      setGovernedTaskActionLoading(false);
    }
  }

  function refreshAll() {
    void loadRuntimeCapabilities();
    void loadBusinessCapabilities();
    void loadReadiness();
    void loadLifecycleEvents();
    void loadRuntimeDiagnostics();
    void loadDiagnosticAlerts();
    void loadDependencyHealth();
    void loadDependencyMonitor();
    void loadDependencyAlerts();
    void loadGovernedTasks();
  }

  function exportCapabilityCsv() {
    const blob = new Blob([buildRuntimeCapabilityCsv(filteredRows)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `control-panel-runtime-capabilities-${dateSlug(new Date())}.csv`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }

  function exportBusinessCapabilityCsv() {
    const blob = new Blob(
      [buildRuntimeBusinessCapabilityCsv(filteredBusinessCapabilities, validationIssuesByCapability, i18n.locale)],
      { type: "text/csv;charset=utf-8" }
    );
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `control-panel-runtime-business-capabilities-${dateSlug(new Date())}.csv`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }

  useEffect(() => {
    if (!canRead) return undefined;
    const controller = new AbortController();
    void Promise.all([
      loadRuntimeCapabilities(controller.signal),
      loadBusinessCapabilities(controller.signal),
      loadReadiness(controller.signal),
      loadLifecycleEvents(controller.signal),
      loadRuntimeDiagnostics(controller.signal),
      loadDiagnosticAlerts(controller.signal),
      loadDependencyHealth(controller.signal),
      loadDependencyMonitor(controller.signal),
      loadDependencyAlerts(controller.signal),
      loadGovernedTasks(controller.signal)
    ]);
    return () => controller.abort();
  }, [canRead, projectId]);

  useVisibilityAwarePolling({
    enabled: canRead,
    intervalMs: 15_000,
    leading: false,
    poll: async (signal) => {
      await Promise.all([
        loadReadiness(signal),
        loadRuntimeDiagnostics(signal),
        loadDiagnosticAlerts(signal),
        loadDependencyHealth(signal),
        loadDependencyMonitor(signal),
        loadDependencyAlerts(signal),
        loadGovernedTasks(signal)
      ]);
    }
  });

  return (
    <>
      <header className="control-panel-home-header">
        <div className="control-panel-home-heading">
          <div>
            <h1>{i18n.t("aipControl.runtime.title")}</h1>
            <p>{i18n.t("aipControl.runtime.subtitle")}</p>
          </div>
          <Button icon="refresh" loading={loading || businessLoading || lifecycleLoading || diagnosticLoading || diagnosticAlertsLoading || dependencyLoading || dependencyMonitorLoading || dependencyAlertsLoading || governedTasksLoading} disabled={!canRead} onClick={refreshAll}>
            {i18n.t("common.refresh")}
          </Button>
        </div>
      </header>
      <div className="control-panel-home-body">
        {!canRead ? (
          <Callout intent={Intent.WARNING} title={i18n.t("aipControl.runtime.permissionTitle")}>
            {i18n.t("aipControl.runtime.permissionDescription")}
          </Callout>
        ) : null}
        {error ? <Callout intent={Intent.DANGER} title={i18n.t("aipControl.runtime.errorTitle")}>{error}</Callout> : null}
        {businessError ? <Callout intent={Intent.WARNING} title={i18n.t("aipControl.runtime.validationLoadFailed")}>{businessError}</Callout> : null}

        <section className="control-panel-service-metrics" aria-label={i18n.t("aipControl.runtime.metrics")}>
          <div><strong>{health?.ok ? i18n.t("common.yes") : i18n.t("common.no")}</strong><span>{i18n.t("aipControl.runtime.healthy")}</span></div>
          <div><strong>{health?.runtime ?? summary?.runtime ?? i18n.t("common.notAvailable")}</strong><span>{i18n.t("aipControl.runtime.runtimeId")}</span></div>
          <div><strong>{enabledCount}</strong><span>{i18n.t("aipControl.runtime.enabledCapabilities")}</span></div>
          <div><strong>{summary?.scenarioRuns ?? 0}</strong><span>{i18n.t("aipControl.modules.scenarioRuns")}</span></div>
        </section>

        <section className="control-panel-home-panel">
          <header>
            <div>
              <h2>{i18n.t("aipControl.runtime.governedTasks")}</h2>
              <p>{i18n.t("aipControl.runtime.governedTasksSubtitle")}</p>
            </div>
            {governedTasks ? (
              <Tag minimal intent={governedTasks.summary.failed > 0 ? Intent.DANGER : governedTasks.summary.running > 0 ? Intent.PRIMARY : Intent.SUCCESS}>
                {i18n.t("aipControl.runtime.governedTasksVisible", { count: governedTasks.runs.length })}
              </Tag>
            ) : null}
          </header>
          {governedTasksError ? (
            <Callout intent={Intent.WARNING} title={i18n.t("aipControl.runtime.governedTasksLoadFailed")}>{governedTasksError}</Callout>
          ) : governedTasksLoading && !governedTasks ? (
            <div className="aip-control-runtime-loading"><Spinner size={20} />{i18n.t("common.loading")}</div>
          ) : governedTasks ? (
            <>
              <div className="control-panel-service-metrics" aria-label={i18n.t("aipControl.runtime.governedTasksMetrics")}>
                <div><strong>{governedTasks.summary.queued}</strong><span>{i18n.t("aipControl.runtime.governedTaskStatus.queued")}</span></div>
                <div><strong>{governedTasks.summary.running}</strong><span>{i18n.t("aipControl.runtime.governedTaskStatus.running")}</span></div>
                <div><strong>{governedTasks.summary.succeeded}</strong><span>{i18n.t("aipControl.runtime.governedTaskStatus.succeeded")}</span></div>
                <div><strong>{governedTasks.summary.failed}</strong><span>{i18n.t("aipControl.runtime.governedTaskStatus.failed")}</span></div>
                <div><strong>{governedTasks.summary.cancelled}</strong><span>{i18n.t("aipControl.runtime.governedTaskStatus.cancelled")}</span></div>
              </div>
              <div className="control-panel-section-heading">
                <div>
                  <h3>{i18n.t("aipControl.runtime.governedTaskWorkers")}</h3>
                  <p>{i18n.t("aipControl.runtime.governedTaskWorkersSubtitle")}</p>
                </div>
                <Tag minimal intent={governedTasks.workerSummary.offline > 0 ? Intent.DANGER : governedTasks.workerSummary.online > 0 ? Intent.SUCCESS : Intent.WARNING}>
                  {i18n.t("aipControl.runtime.governedTaskWorkersOnline", { count: governedTasks.workerSummary.online })}
                </Tag>
              </div>
              <div className="control-panel-service-metrics governed-task-fleet-metrics" aria-label={i18n.t("aipControl.runtime.governedTaskWorkersMetrics")}>
                <div><strong>{governedTasks.workerSummary.online}</strong><span>{i18n.t("aipControl.runtime.governedTaskWorkerStatus.online")}</span></div>
                <div><strong>{governedTasks.workerSummary.offline}</strong><span>{i18n.t("aipControl.runtime.governedTaskWorkerStatus.offline")}</span></div>
                <div><strong>{governedTasks.workerLifecycleSummary.active}</strong><span>{i18n.t("aipControl.runtime.governedTaskWorkerDesiredState.active")}</span></div>
                <div><strong>{governedTasks.workerLifecycleSummary.draining + governedTasks.workerLifecycleSummary.disabled}</strong><span>{i18n.t("aipControl.runtime.governedTaskWorkersUnavailable")}</span></div>
                <div><strong>{governedTasks.fleetCapacity.totalSlots}</strong><span>{i18n.t("aipControl.runtime.governedTaskFleetSlots")}</span></div>
                <div><strong>{governedTasks.fleetCapacity.availableSlots}</strong><span>{i18n.t("aipControl.runtime.governedTaskFleetAvailableSlots")}</span></div>
              </div>
              {governedTasks.workers.length ? (
                <div className="aip-control-runtime-capability-grid">
                  {governedTasks.workers.map((worker) => (
                    <Card className="aip-control-runtime-capability-card" key={worker.workerId}>
                      <span className="control-panel-task-card-icon"><Icon icon={worker.status === "online" ? "satellite" : "offline"} /></span>
                      <span>
                        <strong>{worker.workerId}</strong>
                        <em>{compactDateTimeLabel(worker.lastHeartbeatAt)} · {worker.hostname ?? worker.principalId}</em>
                        <small>{worker.activeRunId ?? worker.supportedTaskIds.join(", ")}</small>
                        <small>{i18n.t("aipControl.runtime.governedTaskWorkerCapacity", { used: worker.activeRunCount, total: worker.capacity, available: worker.availableCapacity })}</small>
                      </span>
                      <span className="control-panel-worker-lifecycle-actions">
                        <Tag minimal intent={governedTaskWorkerStatusIntent(worker.status)}>{i18n.t(`aipControl.runtime.governedTaskWorkerStatus.${worker.status}`)}</Tag>
                        <Tag minimal intent={governedTaskWorkerDesiredStateIntent(worker.desiredState)}>{i18n.t(`aipControl.runtime.governedTaskWorkerDesiredState.${worker.desiredState}`)}</Tag>
                        {worker.desiredState === "active" ? (
                          <>
                            <Button small minimal icon="pause" loading={workerLifecycleLoadingId === worker.workerId} onClick={() => void setWorkerLifecycle(worker.workerId, "draining")}>{i18n.t("aipControl.runtime.governedTaskWorkerAction.drain")}</Button>
                            <Button small minimal intent={Intent.DANGER} icon="disable" loading={workerLifecycleLoadingId === worker.workerId} onClick={() => void setWorkerLifecycle(worker.workerId, "disabled")}>{i18n.t("aipControl.runtime.governedTaskWorkerAction.disable")}</Button>
                          </>
                        ) : (
                          <Button small minimal intent={Intent.PRIMARY} icon="play" loading={workerLifecycleLoadingId === worker.workerId} onClick={() => void setWorkerLifecycle(worker.workerId, "active")}>{i18n.t("aipControl.runtime.governedTaskWorkerAction.resume")}</Button>
                        )}
                      </span>
                    </Card>
                  ))}
                </div>
              ) : (
                <Callout intent={Intent.WARNING} title={i18n.t("aipControl.runtime.governedTaskWorkersEmpty")}>
                  {i18n.t("aipControl.runtime.governedTaskWorkersEmptyDescription")}
                </Callout>
              )}
              <div className="control-panel-section-heading">
                <div>
                  <h3>{i18n.t("aipControl.runtime.governedTaskAlerts")}</h3>
                  <p>{i18n.t("aipControl.runtime.governedTaskAlertsSubtitle", {
                    heartbeat: Math.round((governedTaskAlerts?.thresholds.workerHeartbeatStaleAfterMs ?? 0) / 1000),
                    queue: Math.round((governedTaskAlerts?.thresholds.queueAgeWarningMs ?? 0) / 60000)
                  })}</p>
                </div>
                <span className="control-panel-worker-lifecycle-actions">
                  <Tag minimal intent={governedTaskAlerts?.summary.critical ? Intent.DANGER : Intent.NONE}>{i18n.t("aipControl.runtime.governedTaskAlertCritical", { count: governedTaskAlerts?.summary.critical ?? 0 })}</Tag>
                  <Tag minimal intent={governedTaskAlerts?.summary.warning ? Intent.WARNING : Intent.SUCCESS}>{i18n.t("aipControl.runtime.governedTaskAlertWarning", { count: governedTaskAlerts?.summary.warning ?? 0 })}</Tag>
                </span>
              </div>
              {governedTaskAlerts?.activeAlerts.length ? (
                <div className="aip-control-runtime-capability-grid">
                  {governedTaskAlerts.activeAlerts.map((alert) => (
                    <Card className="aip-control-runtime-capability-card" key={alert.alertId}>
                      <span className="control-panel-task-card-icon"><Icon icon={alert.severity === "critical" ? "error" : "warning-sign"} /></span>
                      <span>
                        <strong>{i18n.t(`aipControl.runtime.governedTaskAlertKind.${alert.kind}`)} · {alert.subjectId}</strong>
                        <em>{compactDateTimeLabel(alert.lastChangedAt)}</em>
                        <small>{alert.message}</small>
                      </span>
                      <Tag minimal intent={governedTaskAlertIntent(alert.severity)}>{alert.severity}</Tag>
                    </Card>
                  ))}
                </div>
              ) : (
                <Callout intent={Intent.SUCCESS} icon="endorsed" title={i18n.t("aipControl.runtime.governedTaskAlertsHealthy")} />
              )}
              {governedTaskAlerts?.events.length ? (
                <div className="governed-task-alert-events">
                  {governedTaskAlerts.events.slice(0, 10).map((event) => (
                    <div key={event.eventId}>
                      <span><strong>{i18n.t(`aipControl.runtime.governedTaskAlertAction.${event.action}`)} · {i18n.t(`aipControl.runtime.governedTaskAlertKind.${event.kind}`)}</strong><small>{event.subjectId} · {compactDateTimeLabel(event.timestamp)}</small></span>
                      <Tag minimal intent={event.action === "resolved" ? Intent.SUCCESS : governedTaskAlertIntent(event.severity)}>{i18n.t(`aipControl.runtime.governedTaskAlertAction.${event.action}`)}</Tag>
                    </div>
                  ))}
                </div>
              ) : null}
              <div className="control-panel-section-heading">
                <div>
                  <h3>{i18n.t("aipControl.runtime.postgresBackups")}</h3>
                  <p>{i18n.t("aipControl.runtime.postgresBackupsSubtitle", {
                    count: postgresBackups?.policy.retainCount ?? 0,
                    days: postgresBackups?.policy.maxAgeDays ?? 0
                  })}</p>
                </div>
                <Tag minimal intent={postgresBackups?.summary.unverified ? Intent.WARNING : Intent.SUCCESS}>
                  {i18n.t("aipControl.runtime.postgresBackupsVerified", { verified: postgresBackups?.summary.verified ?? 0, total: postgresBackups?.summary.total ?? 0 })}
                </Tag>
              </div>
              {postgresBackups ? (
                <>
                  <div className="control-panel-service-metrics" aria-label={i18n.t("aipControl.runtime.postgresBackupsMetrics")}>
                    <div><strong>{postgresBackups.summary.total}</strong><span>{i18n.t("aipControl.runtime.postgresBackupsTotal")}</span></div>
                    <div><strong>{postgresBackups.summary.verified}</strong><span>{i18n.t("aipControl.runtime.postgresBackupsRestoreVerified")}</span></div>
                    <div><strong>{byteSizeLabel(postgresBackups.summary.totalBytes, i18n.locale)}</strong><span>{i18n.t("aipControl.runtime.postgresBackupsStorage")}</span></div>
                    <div><strong>{postgresBackups.summary.retentionEligible}</strong><span>{i18n.t("aipControl.runtime.postgresBackupsRetentionEligible")}</span></div>
                  </div>
                  {postgresBackups.backups.length ? (
                    <div className="aip-control-runtime-capability-grid">
                      {postgresBackups.backups.map((backup) => (
                        <Card className="aip-control-runtime-capability-card" key={backup.filename}>
                          <span className="control-panel-task-card-icon"><Icon icon="database" /></span>
                          <span>
                            <strong>{backup.filename}</strong>
                            <em>{compactDateTimeLabel(backup.createdAt)} · {byteSizeLabel(backup.bytes, i18n.locale)}</em>
                            <small>{backup.verification
                              ? i18n.t("aipControl.runtime.postgresBackupEvidence", { tables: backup.verification.applicationTables, checks: backup.verification.reconciliationChecks })
                              : backup.sha256?.slice(0, 16) ?? backup.relativePath}</small>
                          </span>
                          <Tag minimal intent={backup.verified ? Intent.SUCCESS : Intent.WARNING}>
                            {i18n.t(backup.verified ? "aipControl.runtime.postgresBackupVerified" : "aipControl.runtime.postgresBackupUnverified")}
                          </Tag>
                        </Card>
                      ))}
                    </div>
                  ) : <Callout icon="database" title={i18n.t("aipControl.runtime.postgresBackupsEmpty")} />}
                </>
              ) : null}
              <div className="control-panel-section-heading">
                <div>
                  <h3>{i18n.t("aipControl.runtime.governedTaskWorkerAudit")}</h3>
                  <p>{i18n.t("aipControl.runtime.governedTaskWorkerAuditSubtitle")}</p>
                </div>
                <Tag minimal>{workerLifecycleAudit?.events.length ?? 0}</Tag>
              </div>
              {workerLifecycleAudit?.events.length ? (
                <div className="aip-control-runtime-capability-grid">
                  {workerLifecycleAudit.events.map((event) => (
                    <Card className="aip-control-runtime-capability-card" key={event.eventId}>
                      <span className="control-panel-task-card-icon"><Icon icon="history" /></span>
                      <span>
                        <strong>{event.workerId}</strong>
                        <em>{compactDateTimeLabel(event.changedAt)} · {event.changedBy}</em>
                        <small>{event.reason}</small>
                      </span>
                      <span className="control-panel-worker-lifecycle-actions">
                        {event.previousState ? <Tag minimal>{i18n.t(`aipControl.runtime.governedTaskWorkerDesiredState.${event.previousState}`)}</Tag> : <Tag minimal>{i18n.t("common.notAvailable")}</Tag>}
                        <Icon icon="arrow-right" />
                        <Tag minimal intent={governedTaskWorkerDesiredStateIntent(event.nextState)}>{i18n.t(`aipControl.runtime.governedTaskWorkerDesiredState.${event.nextState}`)}</Tag>
                      </span>
                    </Card>
                  ))}
                </div>
              ) : (
                <Callout icon="history" title={i18n.t("aipControl.runtime.governedTaskWorkerAuditEmpty")} />
              )}
              <div className="control-panel-section-heading">
                <div>
                  <h3>{i18n.t("aipControl.runtime.governedTaskSchedulingPolicies")}</h3>
                  <p>{i18n.t("aipControl.runtime.governedTaskSchedulingPoliciesSubtitle")}</p>
                </div>
              </div>
              {governedTasks.schedulingPolicies.length ? (
                <div className="aip-control-runtime-capability-grid">
                  {governedTasks.schedulingPolicies.map((policy) => (
                    <Card className="aip-control-runtime-capability-card" key={policy.taskId}>
                      <span className="control-panel-task-card-icon"><Icon icon="flows" /></span>
                      <span>
                        <strong>{policy.taskId}</strong>
                        <em>{i18n.t("aipControl.runtime.governedTaskPolicyLimit", { limit: policy.maxConcurrentRuns })}</em>
                        <small>{i18n.t("aipControl.runtime.governedTaskPolicyWorkers", { workers: policy.eligibleWorkers })}</small>
                      </span>
                      <Tag minimal intent={policy.availableCapacity > 0 ? Intent.SUCCESS : policy.queuedRuns > 0 ? Intent.WARNING : Intent.NONE}>
                        {i18n.t("aipControl.runtime.governedTaskPolicyCapacity", { active: policy.activeRuns, effective: policy.effectiveCapacity, available: policy.availableCapacity })}
                      </Tag>
                    </Card>
                  ))}
                </div>
              ) : null}
              {governedTasks.runs.length ? (
                <div className="aip-control-runtime-capability-grid">
                  {governedTasks.runs.map((run) => (
                    <Card className="aip-control-runtime-capability-card" key={run.runId}>
                      <span className="control-panel-task-card-icon"><Icon icon={run.status === "running" ? "play" : run.status === "succeeded" ? "tick-circle" : run.status === "failed" ? "error" : run.status === "cancelled" ? "ban-circle" : "time"} /></span>
                      <span>
                        <strong>{run.taskId}</strong>
                        <em>{compactDateTimeLabel(run.updatedAt)} · {i18n.t("aipControl.runtime.governedTaskAttempt", { attempt: run.attempt, max: run.maxAttempts })}</em>
                        <small>{run.cancellationRequestedAt ? i18n.t("aipControl.runtime.governedTaskCancellationRequested") : run.retryOfRunId ? i18n.t("aipControl.runtime.governedTaskRetryOf", { runId: run.retryOfRunId }) : run.workerId ?? run.approvalId}</small>
                      </span>
                      <span className="control-panel-worker-lifecycle-actions">
                        <Tag minimal intent={governedTaskStatusIntent(run.status)}>{i18n.t(`aipControl.runtime.governedTaskStatus.${run.status}`)}</Tag>
                        {(run.status === "queued" || run.status === "running") && !run.cancellationRequestedAt ? (
                          <Button
                            small
                            minimal
                            intent={Intent.DANGER}
                            icon="stop"
                            onClick={() => setGovernedTaskAction({ action: "cancel", runId: run.runId, taskId: run.taskId })}
                          >
                            {i18n.t(run.status === "running" ? "aipControl.runtime.governedTaskAction.requestCancellation" : "aipControl.runtime.governedTaskAction.cancel")}
                          </Button>
                        ) : null}
                        {run.status === "running" && run.cancellationRequestedAt ? (
                          <Tag minimal intent={Intent.WARNING}>{i18n.t("aipControl.runtime.governedTaskCancellationRequested")}</Tag>
                        ) : null}
                        {run.status === "failed" || run.status === "cancelled" ? (
                          <Button
                            small
                            minimal
                            intent={Intent.PRIMARY}
                            icon="repeat"
                            onClick={() => setGovernedTaskAction({ action: "retry", runId: run.runId, taskId: run.taskId })}
                          >
                            {i18n.t("aipControl.runtime.governedTaskAction.retry")}
                          </Button>
                        ) : null}
                      </span>
                    </Card>
                  ))}
                </div>
              ) : (
                <NonIdealState icon="automatic-updates" title={i18n.t("aipControl.runtime.governedTasksEmpty")} description={i18n.t("aipControl.runtime.governedTasksEmptyDescription")} />
              )}
            </>
          ) : null}
        </section>

        <Alert
          isOpen={Boolean(governedTaskAction)}
          icon={governedTaskAction?.action === "cancel" ? "stop" : "repeat"}
          intent={governedTaskAction?.action === "cancel" ? Intent.DANGER : Intent.PRIMARY}
          confirmButtonText={i18n.t(governedTaskAction?.action === "cancel" ? "aipControl.runtime.governedTaskAction.confirmCancel" : "aipControl.runtime.governedTaskAction.confirmRetry")}
          cancelButtonText={i18n.t("common.cancel")}
          canEscapeKeyCancel={!governedTaskActionLoading}
          canOutsideClickCancel={!governedTaskActionLoading}
          onCancel={() => { if (!governedTaskActionLoading) setGovernedTaskAction(null); }}
          onConfirm={() => void executeGovernedTaskAction()}
        >
          <p>{i18n.t(
            governedTaskAction?.action === "cancel"
              ? "aipControl.runtime.governedTaskAction.confirmCancelDescription"
              : "aipControl.runtime.governedTaskAction.confirmRetryDescription",
            { taskId: governedTaskAction?.taskId ?? "" }
          )}</p>
        </Alert>

        <section className="control-panel-home-panel">
          <header>
            <div>
              <h2>{i18n.t("aipControl.runtime.dependencies")}</h2>
              <p>{i18n.t("aipControl.runtime.dependenciesSubtitle")}</p>
            </div>
            {dependencyHealth ? (
              <Tag minimal intent={runtimeDependencyOverallIntent(dependencyHealth.status)}>
                {i18n.t(`aipControl.runtime.dependencyOverall.${dependencyHealth.status}`)}
              </Tag>
            ) : null}
          </header>
          {dependencyMonitorError ? (
            <Callout intent={Intent.WARNING} title={i18n.t("aipControl.runtime.dependencyMonitorLoadFailed")}>{dependencyMonitorError}</Callout>
          ) : dependencyMonitorLoading && !dependencyMonitor ? (
            <div className="aip-control-runtime-loading"><Spinner size={20} />{i18n.t("common.loading")}</div>
          ) : dependencyMonitor ? (
            <Callout
              icon={dependencyMonitor.status === "healthy" ? "tick-circle" : "warning-sign"}
              intent={runtimeDependencyMonitorIntent(dependencyMonitor.status)}
              title={i18n.t(`aipControl.runtime.dependencyMonitorStatus.${dependencyMonitor.status}`)}
            >
              {i18n.t("aipControl.runtime.dependencyMonitorLastSuccess")}: {dependencyMonitor.lastSuccessAt ? compactDateTimeLabel(dependencyMonitor.lastSuccessAt) : i18n.t("common.notAvailable")}
              {" · "}{i18n.t("aipControl.runtime.dependencyMonitorInterval")}: {Math.round(dependencyMonitor.intervalMs / 1000)}s
              {" · "}{i18n.t("aipControl.runtime.dependencyMonitorFailures")}: {dependencyMonitor.consecutiveFailures}
              {dependencyMonitor.lastError ? <><br /><code>{dependencyMonitor.lastError}</code></> : null}
            </Callout>
          ) : null}
          {dependencyError ? (
            <Callout intent={Intent.WARNING} title={i18n.t("aipControl.runtime.dependenciesLoadFailed")}>{dependencyError}</Callout>
          ) : dependencyLoading && !dependencyHealth ? (
            <div className="aip-control-runtime-loading"><Spinner size={24} />{i18n.t("common.loading")}</div>
          ) : dependencyHealth ? (
            <div className="aip-control-runtime-capability-grid">
              {dependencyHealth.dependencies.map((dependency) => (
                <Card className="aip-control-runtime-capability-card" key={dependency.id}>
                  <span className="control-panel-task-card-icon"><Icon icon={dependency.status === "ready" ? "tick-circle" : dependency.status === "disabled" ? "disable" : "warning-sign"} /></span>
                  <span>
                    <strong>{dependency.id}</strong>
                    <em>{i18n.t(`aipControl.runtime.dependencyKind.${dependency.kind}`)} · {dependency.latencyMs} ms{dependency.required ? ` · ${i18n.t("aipControl.runtime.required")}` : ""}</em>
                    {runtimeDependencySchedulerMetrics(dependency, i18n) ? <small>{runtimeDependencySchedulerMetrics(dependency, i18n)}</small> : null}
                    {runtimeDependencyReasonLabel(dependency, i18n) ? <small>{runtimeDependencyReasonLabel(dependency, i18n)}</small> : null}
                  </span>
                  <Tag minimal intent={runtimeDependencyIntent(dependency.status)}>
                    {i18n.t(`aipControl.runtime.dependencyStatus.${dependency.status}`)}
                  </Tag>
                </Card>
              ))}
            </div>
          ) : (
            <NonIdealState icon="data-connection" title={i18n.t("aipControl.runtime.dependenciesEmpty")} description={i18n.t("aipControl.runtime.dependenciesEmptyDescription")} />
          )}
          <div className="aip-control-runtime-diagnostic-alerts">
            <h3>{i18n.t("aipControl.runtime.dependencyAlerts")}</h3>
            <p>{i18n.t("aipControl.runtime.dependencyAlertsSubtitle")}</p>
            {dependencyAlertsError ? (
              <Callout intent={Intent.WARNING} title={i18n.t("aipControl.runtime.dependencyAlertsLoadFailed")}>{dependencyAlertsError}</Callout>
            ) : dependencyAlertsLoading && !dependencyAlerts ? (
              <div className="aip-control-runtime-loading"><Spinner size={20} />{i18n.t("common.loading")}</div>
            ) : dependencyAlerts?.events.length ? (
              <div className="aip-control-runtime-capability-grid">
                {dependencyAlerts.events.map((event) => (
                  <Card className="aip-control-runtime-capability-card" key={event.eventId}>
                    <span className="control-panel-task-card-icon"><Icon icon={event.action === "resolved" ? "tick-circle" : "warning-sign"} /></span>
                    <span>
                      <strong>{event.dependencyId} · {runtimeDependencyAlertLabel(event, i18n)}</strong>
                      <em>{compactDateTimeLabel(event.timestamp)} · PID {event.processId}</em>
                    </span>
                    <Tag minimal intent={runtimeDependencyAlertIntent(event)}>
                      {i18n.t(`aipControl.runtime.dependencyStatus.${event.status}`)}
                    </Tag>
                  </Card>
                ))}
              </div>
            ) : (
              <NonIdealState icon="endorsed" title={i18n.t("aipControl.runtime.dependencyAlertsEmpty")} description={i18n.t("aipControl.runtime.dependencyAlertsEmptyDescription")} />
            )}
          </div>
        </section>

        <section className="control-panel-home-panel">
          <header>
            <div>
              <h2>{i18n.t("aipControl.runtime.diagnostics")}</h2>
              <p>{i18n.t("aipControl.runtime.diagnosticsSubtitle")}</p>
            </div>
            {runtimeDiagnostics ? (
              <Tag minimal intent={runtimeDiagnosticIntent(runtimeDiagnostics.status)}>
                {i18n.t(`aipControl.runtime.diagnosticStatus.${runtimeDiagnostics.status}`)}
              </Tag>
            ) : null}
          </header>
          {diagnosticError ? (
            <Callout intent={Intent.WARNING} title={i18n.t("aipControl.runtime.diagnosticsLoadFailed")}>{diagnosticError}</Callout>
          ) : diagnosticLoading && !runtimeDiagnostics ? (
            <div className="aip-control-runtime-loading"><Spinner size={24} />{i18n.t("common.loading")}</div>
          ) : runtimeDiagnostics ? (
            <>
              <div className="aip-control-runtime-health-grid">
                <RuntimeHealthCard label={i18n.t("aipControl.runtime.rssMemory")} value={byteSizeLabel(runtimeDiagnostics.current.rssBytes, i18n.locale)} intent={runtimeDiagnosticIntent(runtimeDiagnostics.status)} />
                <RuntimeHealthCard label={i18n.t("aipControl.runtime.heapMemory")} value={byteSizeLabel(runtimeDiagnostics.current.heapUsedBytes, i18n.locale)} />
                <RuntimeHealthCard label={i18n.t("aipControl.runtime.heapUtilization")} value={`${(runtimeDiagnostics.current.heapUtilization * 100).toFixed(1)}%`} />
                <RuntimeHealthCard label={i18n.t("aipControl.runtime.eventLoopLag")} value={`${runtimeDiagnostics.current.eventLoopLagMs.toFixed(1)} ms`} intent={runtimeDiagnosticIntent(runtimeDiagnostics.status)} />
                <RuntimeHealthCard label={i18n.t("aipControl.runtime.processUptime")} value={uptimeLabel(runtimeDiagnostics.current.uptimeSeconds, i18n.locale)} />
                <RuntimeHealthCard label={i18n.t("aipControl.runtime.sampleInterval")} value={`${runtimeDiagnostics.sampleIntervalMs} ms`} />
              </div>
              {runtimeDiagnostics.issues.length ? (
                <Callout intent={runtimeDiagnosticIntent(runtimeDiagnostics.status)} title={i18n.t("aipControl.runtime.diagnosticIssues", { count: runtimeDiagnostics.issues.length })}>
                  {runtimeDiagnostics.issues.map((issue) => i18n.t(`aipControl.runtime.diagnosticIssue.${issue.code}`)).join(" · ")}
                </Callout>
              ) : null}
              <div className="aip-control-runtime-diagnostic-alerts">
                <h3>{i18n.t("aipControl.runtime.diagnosticAlerts")}</h3>
                <p>{i18n.t("aipControl.runtime.diagnosticAlertsSubtitle")}</p>
                {diagnosticAlertsError ? (
                  <Callout intent={Intent.WARNING} title={i18n.t("aipControl.runtime.diagnosticAlertsLoadFailed")}>{diagnosticAlertsError}</Callout>
                ) : diagnosticAlertsLoading && !diagnosticAlerts ? (
                  <div className="aip-control-runtime-loading"><Spinner size={20} />{i18n.t("common.loading")}</div>
                ) : diagnosticAlerts?.events.length ? (
                  <div className="aip-control-runtime-capability-grid">
                    {diagnosticAlerts.events.map((event) => (
                      <Card className="aip-control-runtime-capability-card" key={event.eventId}>
                        <span className="control-panel-task-card-icon"><Icon icon={event.action === "resolved" ? "tick-circle" : "warning-sign"} /></span>
                        <span>
                          <strong>{runtimeDiagnosticAlertLabel(event, i18n)}</strong>
                          <em>{compactDateTimeLabel(event.timestamp)} · PID {event.processId}</em>
                        </span>
                        <Tag minimal intent={runtimeDiagnosticAlertIntent(event)}>{event.status}</Tag>
                      </Card>
                    ))}
                  </div>
                ) : (
                  <NonIdealState icon="endorsed" title={i18n.t("aipControl.runtime.diagnosticAlertsEmpty")} description={i18n.t("aipControl.runtime.diagnosticAlertsEmptyDescription")} />
                )}
              </div>
            </>
          ) : (
            <NonIdealState icon="pulse" title={i18n.t("aipControl.runtime.diagnosticsEmpty")} description={i18n.t("aipControl.runtime.diagnosticsEmptyDescription")} />
          )}
        </section>

        <section className="control-panel-home-panel">
          <header>
            <h2>{i18n.t("aipControl.runtime.health")}</h2>
            <span>{summary?.generatedAt ? compactDateTimeLabel(summary.generatedAt) : i18n.t("common.notAvailable")}</span>
          </header>
          {loading ? (
            <div className="aip-control-runtime-loading"><Spinner size={24} />{i18n.t("common.loading")}</div>
          ) : settings ? (
            <div className="aip-control-runtime-health-grid">
              <RuntimeHealthCard label={i18n.t("aipControl.runtime.sourceConnector")} value={health?.sourceConnector ?? summary?.sourceSystem ?? i18n.t("common.notAvailable")} />
              <RuntimeHealthCard label={i18n.t("aipControl.runtime.llmConfigured")} value={booleanLabel(health?.llmConfigured, i18n)} intent={booleanIntent(health?.llmConfigured)} />
              <RuntimeHealthCard label={i18n.t("aipControl.runtime.realWrites")} value={booleanLabel(health?.realWritesEnabled, i18n)} intent={booleanIntent(health?.realWritesEnabled)} />
              <RuntimeHealthCard label={i18n.t("aipControl.runtime.approvalGate")} value={booleanLabel(health?.approvalGateConfigured, i18n)} intent={booleanIntent(health?.approvalGateConfigured)} />
              <RuntimeHealthCard label={i18n.t("aipControl.runtime.persistenceState")} value={persistence?.state ?? i18n.t("common.notAvailable")} intent={persistence?.state === "ready" || persistence?.state === "connected" ? Intent.SUCCESS : Intent.WARNING} />
              <RuntimeHealthCard label={i18n.t("aipControl.runtime.persistenceBackend")} value={persistence?.backend ?? i18n.t("common.notAvailable")} />
              <RuntimeHealthCard label={i18n.t("aipControl.runtime.database")} value={persistence?.database ?? i18n.t("common.notAvailable")} />
              <RuntimeHealthCard label={i18n.t("aipControl.runtime.host")} value={persistence?.host ?? i18n.t("common.notAvailable")} />
              <RuntimeHealthCard
                label={i18n.t("aipControl.runtime.readiness")}
                value={readiness?.state ?? i18n.t("common.notAvailable")}
                intent={readiness?.ok ? Intent.SUCCESS : Intent.WARNING}
              />
              <RuntimeHealthCard
                label={i18n.t("aipControl.runtime.shutdownTimeout")}
                value={readiness ? `${readiness.shutdownTimeoutMs} ms` : i18n.t("common.notAvailable")}
              />
            </div>
          ) : (
            <NonIdealState icon="pulse" title={i18n.t("aipControl.runtime.empty")} description={i18n.t("aipControl.runtime.emptyDescription")} />
          )}
        </section>

        <section className="control-panel-home-panel">
          <header>
            <div>
              <h2>{i18n.t("aipControl.runtime.lifecycleHistory")}</h2>
              <p>{i18n.t("aipControl.runtime.lifecycleHistorySubtitle")}</p>
            </div>
            <span>{i18n.t("aipControl.runtime.lifecycleVisibleCount", { count: lifecycleEvents?.events.length ?? 0 })}</span>
          </header>
          {lifecycleError ? (
            <Callout intent={Intent.WARNING} title={i18n.t("aipControl.runtime.lifecycleLoadFailed")}>{lifecycleError}</Callout>
          ) : lifecycleLoading && !lifecycleEvents ? (
            <div className="aip-control-runtime-loading"><Spinner size={24} />{i18n.t("common.loading")}</div>
          ) : lifecycleEvents?.events.length ? (
            <div className="aip-control-runtime-capability-grid">
              {lifecycleEvents.events.map((event) => (
                <Card className="aip-control-runtime-capability-card" key={event.eventId}>
                  <span className="control-panel-task-card-icon"><Icon icon={event.event === "failed" ? "error" : "history"} /></span>
                  <span>
                    <strong>{runtimeLifecycleEventLabel(event, i18n)}</strong>
                    <em>{compactDateTimeLabel(event.timestamp)} · PID {event.processId}</em>
                  </span>
                  <Tag minimal intent={runtimeLifecycleEventIntent(event)}>
                    {event.shutdownStatus ?? event.state}
                  </Tag>
                </Card>
              ))}
            </div>
          ) : (
            <NonIdealState icon="history" title={i18n.t("aipControl.runtime.lifecycleEmpty")} description={i18n.t("aipControl.runtime.lifecycleEmptyDescription")} />
          )}
        </section>

        <Card className="aip-control-runtime-toolbar">
          <FormGroup label={i18n.t("common.search")} labelFor="control-panel-runtime-search">
            <InputGroup
              id="control-panel-runtime-search"
              leftIcon="search"
              placeholder={i18n.t("aipControl.runtime.searchPlaceholder")}
              value={query}
              onChange={(event) => setQuery(event.currentTarget.value)}
            />
          </FormGroup>
          <FormGroup label={i18n.t("aipControl.runtime.filter")} labelFor="control-panel-runtime-filter">
            <HTMLSelect
              id="control-panel-runtime-filter"
              fill
              value={filter}
              onChange={(event) => setFilter(event.currentTarget.value as RuntimeCapabilityFilter)}
            >
              <option value="all">{i18n.t("common.all")} ({rows.length})</option>
              <option value="enabled">{i18n.t("aipControl.runtime.enabled")} ({enabledCount})</option>
              <option value="disabled">{i18n.t("aipControl.runtime.disabled")} ({disabledCount})</option>
            </HTMLSelect>
          </FormGroup>
          <Button icon="download" disabled={!filteredRows.length} onClick={exportCapabilityCsv}>
            {i18n.t("aipControl.runtime.downloadCapabilities")}
          </Button>
        </Card>

        <section className="control-panel-home-panel">
          <header>
            <h2>{i18n.t("aipControl.runtime.capabilities")}</h2>
            <span>{i18n.t("aipControl.runtime.visibleCount", { count: filteredRows.length })}</span>
          </header>
          {filteredRows.length ? (
            <div className="aip-control-runtime-capability-grid">
              {filteredRows.map((row) => (
                <Card className="aip-control-runtime-capability-card" key={`${row.kind}-${row.id}`}>
                  <span className="control-panel-task-card-icon"><Icon icon={row.enabled ? "tick-circle" : "disable"} /></span>
                  <span>
                    <strong>{row.id}</strong>
                    <em>{row.kind === "installed" ? i18n.t("aipControl.runtime.installed") : i18n.t("aipControl.runtime.optional")}</em>
                  </span>
                  <Tag minimal intent={row.enabled ? Intent.SUCCESS : Intent.WARNING}>
                    {row.enabled ? i18n.t("aipControl.runtime.enabled") : i18n.t("aipControl.runtime.disabled")}
                  </Tag>
                </Card>
              ))}
            </div>
          ) : (
            <NonIdealState icon="search" title={i18n.t("aipControl.runtime.noCapabilities")} description={i18n.t("aipControl.runtime.noCapabilitiesDescription")} />
          )}
        </section>

        <section className="control-panel-home-panel">
          <header>
            <div>
              <h2>{i18n.t("aipControl.runtime.businessCapabilities")}</h2>
              <p>{i18n.t("aipControl.runtime.businessCapabilitiesSubtitle")}</p>
            </div>
            <span>{validation?.generatedAt ? compactDateTimeLabel(validation.generatedAt) : i18n.t("common.notAvailable")}</span>
          </header>

          <section className="control-panel-service-metrics" aria-label={i18n.t("aipControl.runtime.businessCapabilities")}>
            <div><strong>{businessCapabilities.length}</strong><span>{i18n.t("aipControl.runtime.businessCapabilities")}</span></div>
            <div><strong>{capabilitiesResponse?.capabilities.length ?? 0}</strong><span>{i18n.t("aipControl.runtime.capabilityDescriptors")}</span></div>
            <div><strong>{validation?.summary.errors ?? 0}</strong><span>{i18n.t("aipControl.runtime.validationErrors")}</span></div>
            <div><strong>{validation?.summary.warnings ?? 0}</strong><span>{i18n.t("aipControl.runtime.validationWarnings")}</span></div>
          </section>

          <Card className="aip-control-runtime-business-toolbar">
            <FormGroup label={i18n.t("common.search")} labelFor="control-panel-runtime-business-search">
              <InputGroup
                id="control-panel-runtime-business-search"
                leftIcon="search"
                placeholder={i18n.t("aipControl.runtime.businessSearchPlaceholder")}
                value={businessQuery}
                onChange={(event) => setBusinessQuery(event.currentTarget.value)}
              />
            </FormGroup>
            <FormGroup label={i18n.t("aipControl.runtime.statusFilter")} labelFor="control-panel-runtime-business-filter">
              <HTMLSelect
                id="control-panel-runtime-business-filter"
                fill
                value={businessFilter}
                onChange={(event) => setBusinessFilter(event.currentTarget.value as RuntimeBusinessCapabilityFilter)}
              >
                <option value="all">{i18n.t("aipControl.runtime.status.all")} ({businessCapabilities.length})</option>
                <option value="ready">{i18n.t("aipControl.runtime.status.ready")} ({businessCounts.ready})</option>
                <option value="partial">{i18n.t("aipControl.runtime.status.partial")} ({businessCounts.partial})</option>
                <option value="blocked">{i18n.t("aipControl.runtime.status.blocked")} ({businessCounts.blocked})</option>
                <option value="planned">{i18n.t("aipControl.runtime.status.planned")} ({businessCounts.planned})</option>
                <option value="issues">{i18n.t("aipControl.runtime.status.issues")} ({businessCounts.issues})</option>
              </HTMLSelect>
            </FormGroup>
            <Button icon="download" disabled={!filteredBusinessCapabilities.length} onClick={exportBusinessCapabilityCsv}>
              {i18n.t("aipControl.runtime.downloadBusinessCapabilities")}
            </Button>
          </Card>

          {businessLoading ? (
            <div className="aip-control-runtime-loading"><Spinner size={24} />{i18n.t("common.loading")}</div>
          ) : filteredBusinessCapabilities.length ? (
            <div className="aip-control-runtime-business-grid">
              {filteredBusinessCapabilities.map((capability) => (
                <RuntimeBusinessCapabilityCard
                  key={capability.id}
                  capability={capability}
                  issues={validationIssuesByCapability.get(capability.id) ?? []}
                  locale={i18n.locale}
                  t={i18n.t}
                />
              ))}
            </div>
          ) : (
            <NonIdealState
              icon="projects"
              title={i18n.t("aipControl.runtime.noBusinessCapabilities")}
              description={i18n.t("aipControl.runtime.noBusinessCapabilitiesDescription")}
            />
          )}
        </section>
      </div>
    </>
  );
}

function dateSlug(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return `"${text.replace(/"/g, '""')}"`;
}

function buildRuntimeCapabilityCsv(rows: RuntimeCapabilityRow[]): string {
  const csvRows = [
    ["id", "kind", "enabled"],
    ...rows.map((row) => [row.id, row.kind, row.enabled ? "true" : "false"])
  ];
  return `${csvRows.map((row) => row.map(csvCell).join(",")).join("\n")}\n`;
}

function buildRuntimeBusinessCapabilityCsv(
  rows: RuntimeBusinessCapability[],
  issuesByCapability: Map<string, RuntimeBusinessCapabilityValidationIssue[]>,
  locale: string
): string {
  const csvRows = [
    ["id", "title", "summary", "domain", "status", "demo_fit", "object_types", "tools", "action_types", "scenarios", "data_sources", "gaps", "next_actions", "validation_issues"],
    ...rows.map((capability) => [
      capability.id,
      capabilityTitle(capability, locale),
      capabilitySummary(capability, locale),
      capability.domain,
      capability.status,
      capability.demoFit,
      capability.objectTypes.join("; "),
      capability.tools.join("; "),
      capability.actionTypes.join("; "),
      capability.scenarios.join("; "),
      capability.dataSources.join("; "),
      capability.gaps.join("; "),
      capability.nextActions.join("; "),
      (issuesByCapability.get(capability.id) ?? []).map((issue) => `${issue.severity}:${issue.message}`).join("; ")
    ])
  ];
  return `${csvRows.map((row) => row.map(csvCell).join(",")).join("\n")}\n`;
}

function RuntimeHealthCard({
  intent = Intent.NONE,
  label,
  value
}: {
  intent?: Intent;
  label: string;
  value: string;
}) {
  return (
    <Card className="aip-control-runtime-health-card">
      <span>{label}</span>
      <strong>{value}</strong>
      {intent !== Intent.NONE ? <Tag minimal intent={intent}>{value}</Tag> : null}
    </Card>
  );
}

function RuntimeBusinessCapabilityCard({
  capability,
  issues,
  locale,
  t
}: {
  capability: RuntimeBusinessCapability;
  issues: RuntimeBusinessCapabilityValidationIssue[];
  locale: string;
  t: ReturnType<typeof useI18n>["t"];
}) {
  const visibleGaps = capability.gaps.slice(0, 3);
  const visibleNextActions = capability.nextActions.slice(0, 3);
  return (
    <Card className="aip-control-runtime-business-card">
      <header>
        <div>
          <h3>{capabilityTitle(capability, locale)}</h3>
          <p>{capabilitySummary(capability, locale)}</p>
        </div>
        <Tag minimal intent={businessCapabilityIntent(capability.status)}>
          {t(`aipControl.runtime.status.${capability.status}`)}
        </Tag>
      </header>
      <div className="aip-control-runtime-business-meta">
        <span>{t("aipControl.runtime.domain")}: <strong>{capability.domain}</strong></span>
        <span>{t("aipControl.runtime.demoFit")}: <strong>{capability.demoFit}</strong></span>
      </div>
      <div className="aip-control-runtime-business-counts">
        <RuntimeBusinessCount label={t("aipControl.runtime.objectTypes")} value={listSize(capability.objectTypes)} />
        <RuntimeBusinessCount label={t("aipControl.runtime.tools")} value={listSize(capability.tools)} />
        <RuntimeBusinessCount label={t("aipControl.runtime.actions")} value={listSize(capability.actionTypes)} />
        <RuntimeBusinessCount label={t("aipControl.runtime.scenarios")} value={listSize(capability.scenarios)} />
        <RuntimeBusinessCount label={t("aipControl.runtime.dataSources")} value={listSize(capability.dataSources)} />
      </div>
      {visibleGaps.length || visibleNextActions.length ? (
        <div className="aip-control-runtime-business-lists">
          {visibleGaps.length ? (
            <section>
              <strong>{t("aipControl.runtime.gaps")}</strong>
              <div>{visibleGaps.map((item) => <Tag key={item} minimal intent={Intent.WARNING}>{item}</Tag>)}</div>
            </section>
          ) : null}
          {visibleNextActions.length ? (
            <section>
              <strong>{t("aipControl.runtime.nextActions")}</strong>
              <div>{visibleNextActions.map((item) => <Tag key={item} minimal>{item}</Tag>)}</div>
            </section>
          ) : null}
        </div>
      ) : null}
      {issues.length ? (
        <div className="aip-control-runtime-validation-list">
          <strong>{t("aipControl.runtime.validationIssues")}</strong>
          {issues.slice(0, 4).map((issue) => (
            <Callout key={`${issue.capabilityId}-${issue.field}-${issue.value}-${issue.message}`} intent={validationIssueIntent(issue)}>
              <span>{issue.field}: {issue.message}</span>
            </Callout>
          ))}
        </div>
      ) : null}
    </Card>
  );
}

function RuntimeBusinessCount({ label, value }: { label: string; value: number }) {
  return (
    <span>
      <strong>{value}</strong>
      <em>{label}</em>
    </span>
  );
}
