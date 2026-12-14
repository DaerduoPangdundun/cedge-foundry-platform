import type {
  PipelineBuildScheduleRecord,
  PipelineBuildSchedulePendingRunRecord,
  PipelineBuildScheduleRunRecord,
  PipelineBuildScheduleEventTrigger,
  PipelineBuildScheduleTrigger,
  PipelineBuildScheduleTimeTrigger
} from "#shared/pipeline";
import type { DataConnectionRegistryResponse } from "#shared/data-connection";
import { nextPipelineScheduleTime } from "./schedule_time.js";

export type PipelineScheduleDecision =
  | { status: "disabled" | "idle" | "unavailable" }
  | {
      status: "baseline";
      triggerKind: "parent_update" | "new_logic" | "job_succeeded" | "schedule_succeeded" | "compound";
      observedParentUpdateAt?: string;
      observedLogicUpdateAt?: string;
      observedEventAt?: string;
      observedTriggerAtByIndex?: Record<string, string>;
    }
  | {
      status: "due";
      triggerKind: PipelineBuildScheduleRunRecord["triggerKind"];
      observedParentUpdateAt?: string;
      observedLogicUpdateAt?: string;
      observedEventAt?: string;
      observedTriggerAtByIndex?: Record<string, string>;
      scheduledFor?: string;
    };

export interface PipelineScheduleEventContext {
  /** Current native project resource revisions, scoped to the Pipeline's project. */
  parentUpdatedAtByResourceId?: Record<string, string>;
  jobSucceededAtByResourceId?: Record<string, string>;
  scheduleSucceededAtById?: Record<string, string>;
}

export function pipelineScheduleWithPendingRun(
  schedule: PipelineBuildScheduleRecord,
  pendingRun: PipelineBuildSchedulePendingRunRecord
): PipelineBuildScheduleRecord {
  return {
    ...schedule,
    pendingRun,
    runtimeUpdatedAt: pendingRun.startedAt
  };
}

export function pipelineScheduleDecision(
  schedule: PipelineBuildScheduleRecord,
  registry: DataConnectionRegistryResponse | undefined,
  nowIso: string,
  logicUpdatedAt?: string,
  eventContext?: PipelineScheduleEventContext
): PipelineScheduleDecision {
  if (!schedule.enabled) return { status: "disabled" };
  if (schedule.trigger.kind === "time") {
    const nextRunAt = schedule.nextRunAt
      ?? nextPipelineScheduleTime(schedule.trigger, schedule.createdAt);
    return nextRunAt <= nowIso
      ? { status: "due", triggerKind: "time", scheduledFor: nextRunAt }
      : { status: "idle" };
  }
  if (schedule.trigger.kind === "new_logic") {
    const observedLogicUpdateAt = logicUpdatedAt?.trim();
    if (!observedLogicUpdateAt) return { status: "unavailable" };
    if (!schedule.lastObservedLogicUpdateAt) {
      return { status: "baseline", triggerKind: "new_logic", observedLogicUpdateAt };
    }
    return observedLogicUpdateAt > schedule.lastObservedLogicUpdateAt
      ? { status: "due", triggerKind: "new_logic", observedLogicUpdateAt }
      : { status: "idle" };
  }
  if (schedule.trigger.kind === "compound") {
    return compoundScheduleDecision(schedule, registry, nowIso, logicUpdatedAt, eventContext);
  }
  if (schedule.trigger.kind === "parent_update") {
    const observedParentUpdateAt = parentUpdateAt(schedule.trigger.parentResourceId, registry, eventContext);
    if (!observedParentUpdateAt) return { status: "unavailable" };
    if (!schedule.lastObservedParentUpdateAt) {
      return { status: "baseline", triggerKind: "parent_update", observedParentUpdateAt };
    }
    return observedParentUpdateAt > schedule.lastObservedParentUpdateAt
      ? { status: "due", triggerKind: "parent_update", observedParentUpdateAt }
      : { status: "idle" };
  }
  const observedEventAt = eventTriggerAt(schedule.trigger, registry, logicUpdatedAt, eventContext);
  if (!observedEventAt) return { status: "unavailable" };
  if (!schedule.lastObservedEventAt) {
    return { status: "baseline", triggerKind: schedule.trigger.kind, observedEventAt };
  }
  return observedEventAt > schedule.lastObservedEventAt
    ? { status: "due", triggerKind: schedule.trigger.kind, observedEventAt }
    : { status: "idle" };
}

export function pipelineScheduleAfterRun(
  schedule: PipelineBuildScheduleRecord,
  run: PipelineBuildScheduleRunRecord
): PipelineBuildScheduleRecord {
  const { pendingRun: _pendingRun, ...completedSchedule } = schedule;
  if (schedule.trigger.kind === "parent_update") {
    return {
      ...completedSchedule,
      ...(run.observedParentUpdateAt
        ? { lastObservedParentUpdateAt: run.observedParentUpdateAt }
        : {}),
      lastRun: run,
      runtimeUpdatedAt: run.finishedAt
    };
  }
  if (schedule.trigger.kind === "new_logic") {
    return {
      ...completedSchedule,
      ...(run.observedLogicUpdateAt
        ? { lastObservedLogicUpdateAt: run.observedLogicUpdateAt }
        : {}),
      lastRun: run,
      runtimeUpdatedAt: run.finishedAt
    };
  }
  if (schedule.trigger.kind === "job_succeeded" || schedule.trigger.kind === "schedule_succeeded") {
    return {
      ...completedSchedule,
      ...(run.observedEventAt ? { lastObservedEventAt: run.observedEventAt } : {}),
      lastRun: run,
      runtimeUpdatedAt: run.finishedAt
    };
  }
  if (schedule.trigger.kind === "compound") {
    return {
      ...completedSchedule,
      ...(run.observedTriggerAtByIndex
        ? { lastObservedTriggerAtByIndex: run.observedTriggerAtByIndex }
        : {}),
      lastRun: run,
      runtimeUpdatedAt: run.finishedAt
    };
  }
  let nextRunAt = schedule.nextRunAt
    ?? nextPipelineScheduleTime(schedule.trigger, schedule.createdAt);
  let advances = 0;
  while (nextRunAt <= run.finishedAt) {
    nextRunAt = nextPipelineScheduleTime(schedule.trigger, nextRunAt);
    advances += 1;
    if (advances > 100_000) {
      throw new Error(`Pipeline schedule ${schedule.scheduleId} could not advance beyond its completed run.`);
    }
  }
  return {
    ...completedSchedule,
    nextRunAt,
    lastRun: run,
    runtimeUpdatedAt: run.finishedAt
  };
}

export function pipelineScheduleAfterBaseline(
  schedule: PipelineBuildScheduleRecord,
  observedAt: string | undefined,
  recordedAt: string,
  triggerKind: "parent_update" | "new_logic" | "job_succeeded" | "schedule_succeeded" | "compound" = "parent_update",
  observedTriggerAtByIndex?: Record<string, string>
): PipelineBuildScheduleRecord {
  if (triggerKind === "compound") {
    return {
      ...schedule,
      lastObservedTriggerAtByIndex: observedTriggerAtByIndex ?? {},
      runtimeUpdatedAt: recordedAt
    };
  }
  if (!observedAt) {
    throw new Error(`Pipeline schedule ${schedule.scheduleId} baseline did not include an observed event.`);
  }
  if (triggerKind === "new_logic") {
    return {
      ...schedule,
      lastObservedLogicUpdateAt: observedAt,
      runtimeUpdatedAt: recordedAt
    };
  }
  if (triggerKind === "job_succeeded" || triggerKind === "schedule_succeeded") {
    return {
      ...schedule,
      lastObservedEventAt: observedAt,
      runtimeUpdatedAt: recordedAt
    };
  }
  return {
    ...schedule,
    lastObservedParentUpdateAt: observedAt,
    runtimeUpdatedAt: recordedAt
  };
}

function compoundScheduleDecision(
  schedule: PipelineBuildScheduleRecord,
  registry: DataConnectionRegistryResponse | undefined,
  nowIso: string,
  logicUpdatedAt?: string,
  eventContext?: PipelineScheduleEventContext
): PipelineScheduleDecision {
  const trigger = schedule.trigger;
  if (trigger.kind !== "compound") return { status: "unavailable" };
  const evaluation = evaluateScheduleCondition(
    trigger,
    "",
    schedule.createdAt,
    nowIso,
    registry,
    logicUpdatedAt,
    eventContext
  );
  if (evaluation.missingEvent && !evaluation.satisfied) return { status: "unavailable" };
  const observedTriggerAtByIndex = evaluation.observedAtByPath;
  if (schedule.lastObservedTriggerAtByIndex === undefined) {
    return {
      status: "baseline",
      triggerKind: "compound",
      observedTriggerAtByIndex
    };
  }
  const due = scheduleConditionIsFresh(
    trigger,
    "",
    observedTriggerAtByIndex,
    schedule.lastObservedTriggerAtByIndex
  );
  return due
    ? {
        status: "due",
        triggerKind: "compound",
        observedTriggerAtByIndex
      }
    : { status: "idle" };
}

interface ScheduleConditionEvaluation {
  satisfied: boolean;
  missingEvent: boolean;
  observedAtByPath: Record<string, string>;
}

function evaluateScheduleCondition(
  trigger: PipelineBuildScheduleTrigger,
  path: string,
  createdAt: string,
  nowIso: string,
  registry: DataConnectionRegistryResponse | undefined,
  logicUpdatedAt?: string,
  eventContext?: PipelineScheduleEventContext
): ScheduleConditionEvaluation {
  if (trigger.kind === "compound") {
    const left = evaluateScheduleCondition(
      trigger.triggers[0],
      appendConditionPath(path, "0"),
      createdAt,
      nowIso,
      registry,
      logicUpdatedAt,
      eventContext
    );
    const right = evaluateScheduleCondition(
      trigger.triggers[1],
      appendConditionPath(path, "1"),
      createdAt,
      nowIso,
      registry,
      logicUpdatedAt,
      eventContext
    );
    return {
      satisfied: trigger.operator === "and"
        ? left.satisfied && right.satisfied
        : left.satisfied || right.satisfied,
      missingEvent: left.missingEvent || right.missingEvent,
      observedAtByPath: { ...left.observedAtByPath, ...right.observedAtByPath }
    };
  }
  const observedAt = trigger.kind === "time"
    ? latestPipelineScheduleTime(trigger, createdAt, nowIso)
    : eventTriggerAt(trigger, registry, logicUpdatedAt, eventContext);
  return {
    satisfied: Boolean(observedAt),
    missingEvent: trigger.kind !== "time" && !observedAt,
    observedAtByPath: observedAt ? { [path || "0"]: observedAt } : {}
  };
}

function scheduleConditionIsFresh(
  trigger: PipelineBuildScheduleTrigger,
  path: string,
  observedAtByPath: Record<string, string>,
  previousByPath: Record<string, string>
): boolean {
  if (trigger.kind === "compound") {
    const left = scheduleConditionIsFresh(
      trigger.triggers[0],
      appendConditionPath(path, "0"),
      observedAtByPath,
      previousByPath
    );
    const right = scheduleConditionIsFresh(
      trigger.triggers[1],
      appendConditionPath(path, "1"),
      observedAtByPath,
      previousByPath
    );
    return trigger.operator === "and" ? left && right : left || right;
  }
  const key = path || "0";
  const observedAt = observedAtByPath[key];
  if (!observedAt) return false;
  const previous = previousByPath[key];
  return !previous || observedAt > previous;
}

function appendConditionPath(path: string, index: string): string {
  return path ? `${path}.${index}` : index;
}

function latestPipelineScheduleTime(
  trigger: PipelineBuildScheduleTimeTrigger,
  createdAt: string,
  nowIso: string
): string | undefined {
  const anchorMs = Date.parse(createdAt);
  const nowMs = Date.parse(nowIso);
  if (!Number.isFinite(anchorMs) || !Number.isFinite(nowMs) || anchorMs > nowMs) return undefined;
  let cursor = new Date(anchorMs - 1).toISOString();
  let next = nextPipelineScheduleTime(trigger, cursor);
  let latest: string | undefined;
  let advances = 0;
  while (Date.parse(next) <= nowMs) {
    latest = next;
    cursor = next;
    next = nextPipelineScheduleTime(trigger, cursor);
    advances += 1;
    if (advances > 100_000) {
      throw new Error("Pipeline compound time condition could not find its latest occurrence.");
    }
  }
  return latest;
}

function eventTriggerAt(
  trigger: PipelineBuildScheduleEventTrigger,
  registry: DataConnectionRegistryResponse | undefined,
  logicUpdatedAt?: string,
  eventContext?: PipelineScheduleEventContext
): string | undefined {
  if (trigger.kind === "new_logic") return logicUpdatedAt?.trim() || undefined;
  if (trigger.kind === "parent_update") return parentUpdateAt(trigger.parentResourceId, registry, eventContext);
  if (trigger.kind === "job_succeeded") return eventContext?.jobSucceededAtByResourceId?.[trigger.jobResourceId];
  return eventContext?.scheduleSucceededAtById?.[trigger.scheduleId];
}

function parentUpdateAt(
  parentResourceId: string,
  registry: DataConnectionRegistryResponse | undefined,
  eventContext?: PipelineScheduleEventContext
): string | undefined {
  const nativeUpdate = eventContext?.parentUpdatedAtByResourceId?.[parentResourceId];
  if (nativeUpdate && Number.isFinite(Date.parse(nativeUpdate))) return nativeUpdate;
  if (!registry) throw new Error("Pipeline parent update requires the Data Connection registry.");
  const directSync = registry.syncs.find((sync) => sync.id === parentResourceId);
  if (directSync) return directSync.lastRunAt;
  const source = registry.sources.find((candidate) => candidate.id === parentResourceId);
  if (!source) return undefined;
  return registry.syncs
    .filter((sync) => sync.sourceId === source.id && sync.lastRunAt)
    .map((sync) => sync.lastRunAt!)
    .sort((left, right) => right.localeCompare(left))[0];
}
