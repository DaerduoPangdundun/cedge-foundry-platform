import type {
  ActionMonitoringRuleDefinition,
  WriteExecutionOutboxRecord
} from "#shared/actions";

export interface ActionMonitoringSnapshot {
  from: string;
  to: string;
  completedRuns: number;
  durationP95Ms?: number;
  objectWriteFailures: number;
  postEffectFailedRuns: number;
  failures: number;
}

export interface ActionMonitoringRuleEvaluation {
  rule: ActionMonitoringRuleDefinition;
  snapshot: ActionMonitoringSnapshot;
  triggered: boolean;
}

export function actionMonitoringSnapshot(
  outboxes: WriteExecutionOutboxRecord[],
  windowMinutes: number,
  now = new Date()
): ActionMonitoringSnapshot {
  const to = now.toISOString();
  const fromDate = new Date(now.getTime() - windowMinutes * 60_000);
  const from = fromDate.toISOString();
  const inWindow = outboxes.filter((outbox) => timestamp(outbox.updatedAt) >= fromDate.getTime());
  const durations = inWindow.flatMap((outbox) => {
    const startedAt = timestamp(outbox.executorExecution?.startedAt);
    const executedAt = timestamp(outbox.executorExecution?.executedAt);
    return Number.isFinite(startedAt) && Number.isFinite(executedAt) && executedAt >= startedAt
      ? [executedAt - startedAt]
      : [];
  }).sort((left, right) => left - right);
  const objectWriteFailures = inWindow.filter((outbox) => outbox.status === "failed").length;
  const postEffectFailedRuns = inWindow.filter(actionOutboxHasPostEffectFailure).length;
  return {
    from,
    to,
    completedRuns: durations.length,
    ...(durations.length ? {
      durationP95Ms: durations[Math.max(0, Math.ceil(durations.length * 0.95) - 1)]
    } : {}),
    objectWriteFailures,
    postEffectFailedRuns,
    failures: inWindow.filter((outbox) =>
      outbox.status === "failed" || actionOutboxHasPostEffectFailure(outbox)
    ).length
  };
}

export function actionOutboxHasPostEffectFailure(outbox: WriteExecutionOutboxRecord): boolean {
  return (outbox.sideEffectExecutions ?? []).some((execution) =>
    execution.phase === "post_object_write" && execution.status === "failed"
  );
}

export function evaluateActionMonitoringRule(
  rule: ActionMonitoringRuleDefinition,
  outboxes: WriteExecutionOutboxRecord[],
  now = new Date()
): ActionMonitoringRuleEvaluation {
  const snapshot = actionMonitoringSnapshot(outboxes, rule.windowMinutes, now);
  return {
    rule,
    snapshot,
    triggered: rule.enabled && (rule.kind === "duration_p95"
      ? snapshot.durationP95Ms !== undefined && snapshot.durationP95Ms >= rule.thresholdMs
      : snapshot.failures >= rule.thresholdCount)
  };
}

export function actionMonitoringRuleIssues(
  rules: ActionMonitoringRuleDefinition[]
): string[] {
  const issues: string[] = [];
  const ids = new Set<string>();
  for (const rule of rules) {
    const id = rule.id.trim();
    if (!id) issues.push("A monitor rule ID is required.");
    if (ids.has(id)) issues.push(`Monitor rule ID '${id}' is duplicated.`);
    ids.add(id);
    if (!Number.isInteger(rule.windowMinutes) || rule.windowMinutes <= 0) {
      issues.push(`Monitor '${id || "unnamed"}' requires a positive whole-minute window.`);
    }
    if (rule.kind === "duration_p95") {
      if (!Number.isInteger(rule.thresholdMs) || rule.thresholdMs <= 0) {
        issues.push(`Monitor '${id || "unnamed"}' requires a positive millisecond threshold.`);
      }
    } else if (!Number.isInteger(rule.thresholdCount) || rule.thresholdCount <= 0) {
      issues.push(`Monitor '${id || "unnamed"}' requires a positive failure threshold.`);
    }
  }
  return issues;
}

export function newActionMonitoringRule(
  kind: ActionMonitoringRuleDefinition["kind"],
  existing: ActionMonitoringRuleDefinition[]
): ActionMonitoringRuleDefinition {
  const base = kind === "duration_p95" ? "duration_p95" : "failures";
  let id = base;
  let suffix = 2;
  while (existing.some((rule) => rule.id === id)) {
    id = `${base}_${suffix}`;
    suffix += 1;
  }
  return kind === "duration_p95"
    ? {
        id,
        kind,
        windowMinutes: 60,
        thresholdMs: 5_000,
        severity: "warning",
        enabled: true
      }
    : {
        id,
        kind,
        windowMinutes: 60,
        thresholdCount: 1,
        severity: "warning",
        enabled: true
      };
}

function timestamp(value: string | undefined): number {
  if (!value) return Number.NaN;
  return Date.parse(value);
}
