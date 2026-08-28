const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;

export const defaultBackupDurationTrendOptions = {
  restoreWarningMs: 10 * MINUTE_MS,
  restoreCriticalMs: 15 * MINUTE_MS,
  scheduleIntervalMs: 12 * HOUR_MS,
  scheduleWarningRatio: 0.5,
  scheduleCriticalRatio: 0.8,
  minimumTrendSamples: 4,
  trendWindowSize: 3,
  trendWarningRatio: 1.5,
  trendMinimumIncreaseMs: 30 * 1000
};

function finding(severity, code, message) {
  return { severity, code, message };
}

function finiteDuration(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

function median(values) {
  if (!values.length) return undefined;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function percentile(values, quantile) {
  if (!values.length) return undefined;
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.max(0, Math.ceil(sorted.length * quantile) - 1)];
}

function durationSamples(runs, selector) {
  return (Array.isArray(runs) ? runs : [])
    .filter((run) => run?.status === "ok" && run?.outcome === "completed")
    .map((run) => ({
      completedAt: Date.parse(run.completedAt ?? ""),
      durationMs: finiteDuration(selector(run))
    }))
    .filter((sample) => Number.isFinite(sample.completedAt) && sample.durationMs !== undefined)
    .sort((left, right) => left.completedAt - right.completedAt);
}

function trendSummary(samples, options) {
  if (samples.length < options.minimumTrendSamples) {
    return {
      status: "insufficient",
      olderMedianMs: undefined,
      newerMedianMs: undefined,
      changeRatio: undefined,
      absoluteChangeMs: undefined
    };
  }
  const windowSize = Math.min(options.trendWindowSize, Math.floor(samples.length / 2));
  const olderMedianMs = median(samples.slice(0, windowSize).map((sample) => sample.durationMs));
  const newerMedianMs = median(samples.slice(-windowSize).map((sample) => sample.durationMs));
  const changeRatio = olderMedianMs > 0 ? newerMedianMs / olderMedianMs : newerMedianMs === 0 ? 1 : undefined;
  const absoluteChangeMs = newerMedianMs - olderMedianMs;
  const worsening = changeRatio !== undefined
    && changeRatio >= options.trendWarningRatio
    && absoluteChangeMs >= options.trendMinimumIncreaseMs;
  const improving = changeRatio !== undefined && changeRatio <= 1 / options.trendWarningRatio;
  return {
    status: worsening ? "worsening" : improving ? "improving" : "stable",
    olderMedianMs,
    newerMedianMs,
    changeRatio,
    absoluteChangeMs
  };
}

function sampleSummary(samples, options) {
  const values = samples.map((sample) => sample.durationMs);
  return {
    samples: samples.length,
    latestMs: samples.at(-1)?.durationMs,
    medianMs: median(values),
    p95Ms: percentile(values, 0.95),
    maxMs: values.length ? Math.max(...values) : undefined,
    ...trendSummary(samples, options)
  };
}

function budgetStatus(value, warning, critical) {
  if (value === undefined) return "unknown";
  if (value >= critical) return "critical";
  if (value >= warning) return "attention";
  return "ok";
}

export function summarizeBackupDurationTrend(runs, options = {}) {
  const resolved = { ...defaultBackupDurationTrendOptions, ...options };
  if (resolved.restoreCriticalMs <= resolved.restoreWarningMs) {
    resolved.restoreCriticalMs = resolved.restoreWarningMs + MINUTE_MS;
  }
  if (resolved.scheduleCriticalRatio <= resolved.scheduleWarningRatio) {
    resolved.scheduleCriticalRatio = Math.min(1, resolved.scheduleWarningRatio + 0.1);
  }
  const completedRuns = (Array.isArray(runs) ? runs : [])
    .filter((run) => run?.status === "ok" && run?.outcome === "completed")
    .filter((run) => Number.isFinite(Date.parse(run.completedAt ?? "")))
    .sort((left, right) => Date.parse(left.completedAt ?? "") - Date.parse(right.completedAt ?? ""));
  const restoreSamples = durationSamples(completedRuns, (run) => run.steps?.find((step) => step.id === "isolated-restore-verification")?.durationMs);
  const cycleSamples = durationSamples(completedRuns, (run) => run.durationMs);
  const restore = sampleSummary(restoreSamples, resolved);
  const cycle = sampleSummary(cycleSamples, resolved);
  const restoreObservedMs = Math.max(restore.latestMs ?? 0, restore.p95Ms ?? 0);
  const scheduleWarningMs = resolved.scheduleIntervalMs * resolved.scheduleWarningRatio;
  const scheduleCriticalMs = resolved.scheduleIntervalMs * resolved.scheduleCriticalRatio;
  const cycleObservedMs = Math.max(cycle.latestMs ?? 0, cycle.p95Ms ?? 0);
  restore.warningBudgetMs = resolved.restoreWarningMs;
  restore.criticalBudgetMs = resolved.restoreCriticalMs;
  restore.budgetUtilization = restore.latestMs === undefined ? undefined : restore.latestMs / resolved.restoreCriticalMs;
  restore.budgetStatus = budgetStatus(restoreObservedMs || undefined, resolved.restoreWarningMs, resolved.restoreCriticalMs);
  cycle.scheduleIntervalMs = resolved.scheduleIntervalMs;
  cycle.warningBudgetMs = scheduleWarningMs;
  cycle.criticalBudgetMs = scheduleCriticalMs;
  cycle.budgetUtilization = cycle.latestMs === undefined ? undefined : cycle.latestMs / resolved.scheduleIntervalMs;
  cycle.budgetStatus = budgetStatus(cycleObservedMs || undefined, scheduleWarningMs, scheduleCriticalMs);

  const findings = [];
  const latestCompleted = completedRuns.at(-1);
  const latestRestoreDurationMs = finiteDuration(latestCompleted?.steps?.find((step) => step.id === "isolated-restore-verification")?.durationMs);
  const latestCycleDurationMs = finiteDuration(latestCompleted?.durationMs);
  if (latestCompleted && latestRestoreDurationMs === undefined) {
    findings.push(finding("critical", "backup_scheduler_restore_duration_missing", "latest completed backup cycle has no bounded restore duration evidence"));
  }
  if (latestCompleted && latestCycleDurationMs === undefined) {
    findings.push(finding("critical", "backup_scheduler_cycle_duration_missing", "latest completed backup cycle has no bounded total duration evidence"));
  }
  if (restore.budgetStatus === "critical") findings.push(finding("critical", "backup_scheduler_restore_duration_budget_exceeded", "recent restore verification duration reached the RTO budget"));
  else if (restore.budgetStatus === "attention") findings.push(finding("attention", "backup_scheduler_restore_duration_budget_pressure", "recent restore verification duration is approaching the RTO budget"));
  if (cycle.budgetStatus === "critical") findings.push(finding("critical", "backup_scheduler_cycle_schedule_budget_exceeded", "recent backup cycle duration consumed the critical scheduler interval budget"));
  else if (cycle.budgetStatus === "attention") findings.push(finding("attention", "backup_scheduler_cycle_schedule_budget_pressure", "recent backup cycle duration is consuming scheduler interval headroom"));
  if (restore.status === "worsening") findings.push(finding("attention", "backup_scheduler_restore_duration_worsening", "restore verification duration increased materially across recent windows"));
  if (cycle.status === "worsening") findings.push(finding("attention", "backup_scheduler_cycle_duration_worsening", "backup cycle duration increased materially across recent windows"));

  return {
    status: findings.some((item) => item.severity === "critical") ? "critical" : findings.length ? "attention" : "ok",
    completedRuns: completedRuns.length,
    restore,
    cycle,
    findings
  };
}
