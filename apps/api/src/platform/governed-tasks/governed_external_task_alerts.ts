import type {
  GovernedExternalTaskAlertEvent,
  GovernedExternalTaskAlertKind,
  GovernedExternalTaskAlertRecord,
  GovernedExternalTaskAlertResponse,
  GovernedExternalTaskAlertSeverity,
  GovernedExternalTaskAlertThresholds,
  GovernedExternalTaskRunRecord,
  GovernedExternalTaskWorkerRecord
} from "#shared";
import {
  GOVERNED_EXTERNAL_TASK_ALERT_EVENT_TYPE,
  GOVERNED_EXTERNAL_TASK_ALERT_RECORD_TYPE,
  type PlatformGovernedExternalTaskMutation,
  type PlatformGovernedExternalTaskPersistence,
  type PlatformGovernedExternalTaskRecord
} from "../../core/persistence/platform_governed_external_task_persistence.js";
import { GovernedExternalTaskServiceError } from "./governed_external_task_service.js";

export {
  GOVERNED_EXTERNAL_TASK_ALERT_EVENT_TYPE,
  GOVERNED_EXTERNAL_TASK_ALERT_RECORD_TYPE
} from "../../core/persistence/platform_governed_external_task_persistence.js";

interface AlertCandidate {
  kind: GovernedExternalTaskAlertKind;
  severity: GovernedExternalTaskAlertSeverity;
  subjectId: string;
  message: string;
  metadata: Record<string, string | number | boolean | null>;
}

export async function reconcileGovernedExternalTaskAlerts(options: {
  persistence: PlatformGovernedExternalTaskPersistence;
  namespace: string;
  runs: GovernedExternalTaskRunRecord[];
  workers: GovernedExternalTaskWorkerRecord[];
  thresholds: GovernedExternalTaskAlertThresholds;
  limit?: number;
  now?: Date;
}): Promise<GovernedExternalTaskAlertResponse> {
  const { persistence, namespace, thresholds } = options;
  const now = options.now ?? new Date();
  const nowIso = now.toISOString();
  const stored = await persistence.listAlerts(namespace);
  const existing = new Map(stored.map((record) => [record.recordId, record]));
  const candidates = new Map(alertCandidates(options.runs, options.workers, thresholds, now.getTime()).map((candidate) => [
    alertId(candidate.kind, candidate.subjectId),
    candidate
  ]));
  const operations: PlatformGovernedExternalTaskMutation[] = [];
  for (const [id, candidate] of candidates) {
    const current = existing.get(id);
    if (current?.payload.active) continue;
    const payload: GovernedExternalTaskAlertRecord = {
      alertId: id,
      ...candidate,
      active: true,
      firstOpenedAt: current?.payload.firstOpenedAt ?? nowIso,
      lastChangedAt: nowIso
    };
    operations.push(...transitionOperations(id, payload, "opened", nowIso, current));
  }
  for (const [id, current] of existing) {
    if (!current.payload.active || candidates.has(id)) continue;
    const payload: GovernedExternalTaskAlertRecord = {
      ...current.payload,
      active: false,
      lastChangedAt: nowIso,
      resolvedAt: nowIso
    };
    operations.push(...transitionOperations(id, payload, "resolved", nowIso, current));
  }
  if (operations.length) await persistence.commit(namespace, operations);
  const activeAlerts = [...candidates].map(([id, candidate]) => {
    const current = existing.get(id)?.payload;
    return current?.active ? current : {
      alertId: id,
      ...candidate,
      active: true,
      firstOpenedAt: current?.firstOpenedAt ?? nowIso,
      lastChangedAt: nowIso
    };
  }).sort((left, right) => right.lastChangedAt.localeCompare(left.lastChangedAt));
  const events = await persistence.listEvents(namespace, {
    eventTypes: [GOVERNED_EXTERNAL_TASK_ALERT_EVENT_TYPE],
    limit: boundedLimit(options.limit)
  });
  return {
    ok: true,
    kind: "governed_external_task_alerts",
    generatedAt: nowIso,
    thresholds,
    activeAlerts,
    summary: {
      warning: activeAlerts.filter((alert) => alert.severity === "warning").length,
      critical: activeAlerts.filter((alert) => alert.severity === "critical").length
    },
    events: events.map((event) => event.payload as unknown as GovernedExternalTaskAlertEvent).map((event, index) => ({
      ...event,
      eventId: events[index]?.eventId ?? event.eventId,
      timestamp: events[index]?.createdAt ?? event.timestamp
    }))
  };
}

function alertCandidates(
  runs: GovernedExternalTaskRunRecord[],
  workers: GovernedExternalTaskWorkerRecord[],
  thresholds: GovernedExternalTaskAlertThresholds,
  nowMs: number
): AlertCandidate[] {
  const candidates: AlertCandidate[] = [];
  for (const worker of workers) {
    const heartbeatAgeMs = Math.max(0, nowMs - Date.parse(worker.lastHeartbeatAt));
    if (worker.status === "offline") candidates.push(candidate("worker_offline", "critical", worker.workerId, `Worker ${worker.workerId} is offline.`, { heartbeatAgeMs }));
    if (worker.desiredState === "disabled") candidates.push(candidate("worker_disabled", "warning", worker.workerId, `Worker ${worker.workerId} is disabled.`, { desiredState: worker.desiredState }));
    if (heartbeatAgeMs >= thresholds.workerHeartbeatStaleAfterMs) {
      candidates.push(candidate("worker_heartbeat_stale", "warning", worker.workerId, `Worker ${worker.workerId} heartbeat is stale.`, { heartbeatAgeMs, thresholdMs: thresholds.workerHeartbeatStaleAfterMs }));
    }
  }
  const retriedRunIds = new Set(runs.flatMap((run) => run.retryOfRunId ? [run.retryOfRunId] : []));
  for (const run of runs) {
    if (run.status === "failed" && !retriedRunIds.has(run.runId)) {
      candidates.push(candidate("run_failed", "critical", run.runId, `Governed task ${run.taskId} failed.`, { taskId: run.taskId, attempt: run.attempt, maxAttempts: run.maxAttempts }));
    }
    const queueAgeMs = Math.max(0, nowMs - Date.parse(run.queuedAt));
    if (run.status === "queued" && queueAgeMs >= thresholds.queueAgeWarningMs) {
      candidates.push(candidate("queue_age_exceeded", "warning", run.runId, `Governed task ${run.taskId} exceeded the queue-age threshold.`, { taskId: run.taskId, queueAgeMs, thresholdMs: thresholds.queueAgeWarningMs }));
    }
  }
  return candidates;
}

function candidate(
  kind: GovernedExternalTaskAlertKind,
  severity: GovernedExternalTaskAlertSeverity,
  subjectId: string,
  message: string,
  metadata: Record<string, string | number | boolean | null>
): AlertCandidate {
  return { kind, severity, subjectId, message, metadata };
}

function transitionOperations(
  id: string,
  payload: GovernedExternalTaskAlertRecord,
  action: "opened" | "resolved",
  timestamp: string,
  current?: PlatformGovernedExternalTaskRecord<GovernedExternalTaskAlertRecord>
): PlatformGovernedExternalTaskMutation[] {
  const record: PlatformGovernedExternalTaskRecord<GovernedExternalTaskAlertRecord> = {
    recordId: id,
    payload,
    createdAt: current?.createdAt ?? timestamp,
    updatedAt: timestamp
  };
  const event: GovernedExternalTaskAlertEvent = {
    eventId: "persisted-event-id",
    alertId: id,
    kind: payload.kind,
    severity: payload.severity,
    subjectId: payload.subjectId,
    action,
    message: payload.message,
    timestamp,
    metadata: payload.metadata
  };
  return [{
    kind: "alert.upsert",
    record,
    ...(current ? { expected: { updatedAt: current.updatedAt } } : {})
  }, {
    kind: "event.append",
    event: {
      eventType: GOVERNED_EXTERNAL_TASK_ALERT_EVENT_TYPE,
      recordId: id,
      payload: event as unknown as Record<string, unknown>
    }
  }];
}

function alertId(kind: GovernedExternalTaskAlertKind, subjectId: string): string {
  return `${kind}:${subjectId}`;
}

function boundedLimit(limit: number | undefined): number {
  if (limit === undefined) return 50;
  if (!Number.isInteger(limit) || limit < 1 || limit > 500) throw new GovernedExternalTaskServiceError("alert limit must be an integer between 1 and 500", 400);
  return limit;
}
