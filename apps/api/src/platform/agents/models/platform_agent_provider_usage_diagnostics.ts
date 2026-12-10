import type {
  PlatformAgentProviderUsageAlertRecord,
  PlatformAgentProviderUsageAlertSummary,
  PlatformAgentProviderUsagePressure,
  PlatformAgentProviderUsageWindowSnapshot
} from "#shared/agents";

const PROVIDER_USAGE_WARNING_RATIO = 0.8;
const PROVIDER_USAGE_CRITICAL_RATIO = 1;
const PROVIDER_USAGE_RATIO_EPSILON = 1e-9;

export function platformAgentProviderUsagePressure(
  windows: PlatformAgentProviderUsageWindowSnapshot[]
): PlatformAgentProviderUsagePressure {
  const limitingWindow = windows.reduce<PlatformAgentProviderUsageWindowSnapshot | undefined>((current, window) =>
    !current || window.usageRatio > current.usageRatio ? window : current,
  undefined);
  const warningWindows = windows.filter((window) =>
    usageRatioAtLeast(window.usageRatio, PROVIDER_USAGE_WARNING_RATIO) &&
    !usageRatioAtLeast(window.usageRatio, PROVIDER_USAGE_CRITICAL_RATIO)
  ).length;
  const criticalWindows = windows.filter((window) => usageRatioAtLeast(window.usageRatio, PROVIDER_USAGE_CRITICAL_RATIO)).length;
  const overLimitWindows = windows.filter((window) => window.usageRatio > PROVIDER_USAGE_CRITICAL_RATIO + PROVIDER_USAGE_RATIO_EPSILON).length;
  const reasons = uniqueReasons(windows
    .filter((window) => usageRatioAtLeast(window.usageRatio, PROVIDER_USAGE_WARNING_RATIO))
    .map((window) => window.reason));
  const status = windows.length === 0
    ? "idle"
    : criticalWindows > 0
    ? "critical"
    : warningWindows > 0
    ? "warning"
    : "ok";
  return {
    status,
    reasons,
    windowCount: windows.length,
    maxUsageRatio: limitingWindow?.usageRatio ?? 0,
    warningWindows,
    criticalWindows,
    overLimitWindows,
    ...(limitingWindow ? { limitingReason: limitingWindow.reason } : {}),
    ...(limitingWindow?.resetAt ? { limitingResetAt: limitingWindow.resetAt } : {}),
    ...(limitingWindow?.resetInSeconds !== undefined ? { limitingResetInSeconds: limitingWindow.resetInSeconds } : {})
  };
}

export function platformAgentProviderUsageAlertSummary(
  alerts: PlatformAgentProviderUsageAlertRecord[]
): PlatformAgentProviderUsageAlertSummary {
  const limitingAlert = alerts.reduce<PlatformAgentProviderUsageAlertRecord | undefined>((current, alert) =>
    !current || alert.usageRatio > current.usageRatio ? alert : current,
  undefined);
  const warningAlerts = alerts.filter((alert) =>
    usageRatioAtLeast(alert.usageRatio, PROVIDER_USAGE_WARNING_RATIO) &&
    !usageRatioAtLeast(alert.usageRatio, PROVIDER_USAGE_CRITICAL_RATIO)
  ).length;
  const criticalAlerts = alerts.filter((alert) => usageRatioAtLeast(alert.usageRatio, PROVIDER_USAGE_CRITICAL_RATIO)).length;
  const overLimitAlerts = alerts.filter((alert) => alert.usageRatio > PROVIDER_USAGE_CRITICAL_RATIO + PROVIDER_USAGE_RATIO_EPSILON).length;
  const reasons = uniqueReasons(alerts
    .filter((alert) => usageRatioAtLeast(alert.usageRatio, PROVIDER_USAGE_WARNING_RATIO))
    .map((alert) => alert.reason));
  const status = alerts.length === 0
    ? "idle"
    : criticalAlerts > 0
    ? "critical"
    : "warning";
  return {
    status,
    reasons,
    alertCount: alerts.length,
    maxUsageRatio: limitingAlert?.usageRatio ?? 0,
    warningAlerts,
    criticalAlerts,
    overLimitAlerts,
    ...(limitingAlert ? { limitingReason: limitingAlert.reason } : {}),
    ...(limitingAlert?.resetAt ? { limitingResetAt: limitingAlert.resetAt } : {}),
    ...(limitingAlert ? { limitingAlertId: limitingAlert.alertId } : {})
  };
}

function usageRatioAtLeast(value: number, threshold: number): boolean {
  return value + PROVIDER_USAGE_RATIO_EPSILON >= threshold;
}

function uniqueReasons<T extends string>(reasons: T[]): T[] {
  return Array.from(new Set(reasons));
}
