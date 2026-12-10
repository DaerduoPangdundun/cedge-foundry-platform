import { Intent } from "@blueprintjs/core";
import type { I18nApi } from "../../../../i18n/core";
import type {
  GovernedExternalTaskRunStatus, GovernedExternalTaskWorkerDesiredState, GovernedExternalTaskWorkerStatus,
  PlatformRuntimeLifecycleEvent, PlatformRuntimeDiagnosticStatus, PlatformRuntimeDiagnosticAlertEvent,
  PlatformRuntimeDependencyHealthResponse, PlatformRuntimeDependencyMonitorStatus, PlatformRuntimeDependencyStatus,
  PlatformRuntimeDependencyAlertEvent, RuntimeBusinessCapability
} from "../../../../shared/types";
import type { RuntimeBusinessCapabilityValidationIssue } from "./runtimeCapabilitiesModel";

export function booleanIntent(value: boolean | undefined): Intent {
  if (value === true) return Intent.SUCCESS;
  if (value === false) return Intent.WARNING;
  return Intent.NONE;
}

export function booleanLabel(value: boolean | undefined, i18n: I18nApi): string {
  if (value === undefined) return i18n.t("common.notAvailable");
  return value ? i18n.t("common.yes") : i18n.t("common.no");
}

export function businessCapabilityIntent(status: RuntimeBusinessCapability["status"]): Intent {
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

export function governedTaskAlertIntent(severity: "warning" | "critical"): Intent {
  return severity === "critical" ? Intent.DANGER : Intent.WARNING;
}

export function runtimeDependencyAlertLabel(event: PlatformRuntimeDependencyAlertEvent, i18n: I18nApi): string {
  return i18n.t(`aipControl.runtime.dependencyAlertAction.${event.action}`);
}

export function runtimeDependencyOverallIntent(status: PlatformRuntimeDependencyHealthResponse["status"]): Intent {
  if (status === "healthy") return Intent.SUCCESS;
  if (status === "unavailable") return Intent.DANGER;
  return Intent.WARNING;
}

export function runtimeDependencyReasonLabel(
  dependency: PlatformRuntimeDependencyHealthResponse["dependencies"][number],
  i18n: I18nApi
): string | undefined {
  if (dependency.reason) return i18n.t(`aipControl.runtime.dependencyReason.${dependency.reason}`);
  return dependency.message;
}

export function runtimeDependencySchedulerMetrics(
  dependency: PlatformRuntimeDependencyHealthResponse["dependencies"][number],
  i18n: I18nApi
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

export function runtimeDiagnosticAlertLabel(event: PlatformRuntimeDiagnosticAlertEvent, i18n: I18nApi): string {
  return i18n.t(`aipControl.runtime.diagnosticAlertAction.${event.action}`);
}

export function byteSizeLabel(bytes: number, locale: string): string {
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(bytes / (1024 * 1024))} MiB`;
}

export function uptimeLabel(seconds: number, locale: string): string {
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  if (hours > 0) return `${new Intl.NumberFormat(locale).format(hours)} h ${minutes % 60} min`;
  return `${new Intl.NumberFormat(locale).format(minutes)} min`;
}

export function runtimeLifecycleEventLabel(event: PlatformRuntimeLifecycleEvent, i18n: I18nApi): string {
  if (event.event === "starting") return i18n.t("aipControl.runtime.eventStarting");
  if (event.event === "ready") return i18n.t("aipControl.runtime.eventReady");
  if (event.event === "draining") return i18n.t("aipControl.runtime.eventDraining");
  if (event.event === "stopped") return i18n.t("aipControl.runtime.eventStopped");
  if (event.event === "failed") return i18n.t("aipControl.runtime.eventFailed");
  return i18n.t("aipControl.runtime.eventRecovered");
}

export function validationIssueIntent(issue: RuntimeBusinessCapabilityValidationIssue): Intent {
  return issue.severity === "error" ? Intent.DANGER : Intent.WARNING;
}
