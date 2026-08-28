import { randomUUID } from "node:crypto";
import type {
  PipelineBuildScheduleEventTrigger,
  PipelineBuildScheduleMutationRequest,
  PipelineBuildSchedulePendingRunRecord,
  PipelineBuildScheduleRecord,
  PipelineBuildScheduleRunRecord,
  PipelineBuildScheduleTrigger,
  PipelineDeploymentRecord
} from "#shared/pipeline";
import { nextPipelineScheduleTime } from "./schedule_time.js";

type ScheduleError = Error & { status?: number };
export const PIPELINE_BUILD_SCHEDULES_METADATA_KEY = "pipelineBuildSchedules";
const MAX_PIPELINE_SCHEDULE_TRIGGER_DEPTH = 8;

export interface PipelineBuildScheduleTarget {
  id: string;
  targetName: string;
}

export function pipelineBuildScheduleTargetsFromDeployment(
  deployment: PipelineDeploymentRecord | undefined
): PipelineBuildScheduleTarget[] {
  if (deployment?.status !== "succeeded") return [];
  return (deployment.artifacts ?? [])
    .filter((artifact) => artifact.nodeKind === "output" || artifact.nodeKind === "localOutput")
    .map((artifact) => ({
      id: artifact.targetId,
      targetName: artifact.datasetName
    }));
}

function scheduleError(message: string, status: number): ScheduleError {
  const error = new Error(message) as ScheduleError;
  error.status = status;
  return error;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function pipelineBuildSchedulesFromUnknown(value: unknown): PipelineBuildScheduleRecord[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((candidate) => {
    if (!isRecord(candidate)) return [];
    const trigger = pipelineScheduleTriggerFromUnknown(candidate.trigger);
    if (
      typeof candidate.scheduleId !== "string"
      || typeof candidate.targetOutputId !== "string"
      || typeof candidate.targetOutputName !== "string"
      || typeof candidate.createdAt !== "string"
      || typeof candidate.createdBy !== "string"
      || typeof candidate.updatedAt !== "string"
      || typeof candidate.updatedBy !== "string"
      || !trigger
    ) {
      return [];
    }
    return [{
      scheduleId: candidate.scheduleId,
      targetOutputId: candidate.targetOutputId,
      targetOutputName: candidate.targetOutputName,
      enabled: candidate.enabled !== false,
      trigger,
      createdAt: candidate.createdAt,
      createdBy: candidate.createdBy,
      updatedAt: candidate.updatedAt,
      updatedBy: candidate.updatedBy,
      ...(typeof candidate.nextRunAt === "string" ? { nextRunAt: candidate.nextRunAt } : {}),
      ...(typeof candidate.lastObservedParentUpdateAt === "string"
        ? { lastObservedParentUpdateAt: candidate.lastObservedParentUpdateAt }
        : {}),
      ...(typeof candidate.lastObservedLogicUpdateAt === "string"
        ? { lastObservedLogicUpdateAt: candidate.lastObservedLogicUpdateAt }
        : {}),
      ...(typeof candidate.lastObservedEventAt === "string"
        ? { lastObservedEventAt: candidate.lastObservedEventAt }
        : {}),
      ...(stringRecordFromUnknown(candidate.lastObservedTriggerAtByIndex)
        ? { lastObservedTriggerAtByIndex: stringRecordFromUnknown(candidate.lastObservedTriggerAtByIndex)! }
        : {}),
      ...(pipelineSchedulePendingRunFromUnknown(candidate.pendingRun)
        ? { pendingRun: pipelineSchedulePendingRunFromUnknown(candidate.pendingRun)! }
        : {}),
      ...(pipelineScheduleRunFromUnknown(candidate.lastRun)
        ? { lastRun: pipelineScheduleRunFromUnknown(candidate.lastRun)! }
        : {}),
      ...(typeof candidate.runtimeUpdatedAt === "string"
        ? { runtimeUpdatedAt: candidate.runtimeUpdatedAt }
        : {})
    }];
  });
}

export function mutatePipelineBuildSchedules(
  current: PipelineBuildScheduleRecord[],
  request: PipelineBuildScheduleMutationRequest,
  context: {
    actor: string;
    outputs: PipelineBuildScheduleTarget[];
    parentResourceIds: string[];
    now?: string;
    scheduleId?: string;
  }
): PipelineBuildScheduleRecord[] {
  const actor = context.actor.trim();
  if (!actor) throw scheduleError("pipeline schedule mutation requires verified actor", 401);
  const now = context.now ?? new Date().toISOString();

  if (request.operation === "create") {
    const output = context.outputs.find((candidate) => candidate.id === request.targetOutputId);
    if (!output) throw scheduleError(`pipeline schedule output ${request.targetOutputId} was not found`, 404);
    const trigger = validatePipelineScheduleTrigger(request.trigger, context.parentResourceIds, context.scheduleId);
    const scheduleId = context.scheduleId ?? `pipeline-schedule-${randomUUID()}`;
    if (current.some((candidate) => candidate.scheduleId === scheduleId)) {
      throw scheduleError(`pipeline schedule ${scheduleId} already exists`, 409);
    }
    return [...current, {
      scheduleId,
      targetOutputId: output.id,
      targetOutputName: output.targetName,
      enabled: request.enabled !== false,
      trigger,
      createdAt: now,
      createdBy: actor,
      updatedAt: now,
      updatedBy: actor,
      ...(trigger.kind === "time" ? { nextRunAt: nextPipelineScheduleTime(trigger, now) } : {})
    }];
  }

  const index = current.findIndex((candidate) => candidate.scheduleId === request.scheduleId);
  if (index < 0) throw scheduleError(`pipeline schedule ${request.scheduleId} was not found`, 404);
  const existing = current[index]!;
  if (existing.updatedAt !== request.expectedUpdatedAt) {
    throw scheduleError(`pipeline schedule ${request.scheduleId} changed before this mutation`, 409);
  }
  if (request.operation === "delete") {
    return current.filter((candidate) => candidate.scheduleId !== request.scheduleId);
  }
  const trigger = validatePipelineScheduleTrigger(request.trigger, context.parentResourceIds, request.scheduleId);
  return current.map((candidate, candidateIndex) => {
    if (candidateIndex !== index) return candidate;
    const {
      nextRunAt: _nextRunAt,
      lastObservedParentUpdateAt: _lastObservedParentUpdateAt,
      lastObservedLogicUpdateAt: _lastObservedLogicUpdateAt,
      lastObservedEventAt: _lastObservedEventAt,
      lastObservedTriggerAtByIndex: _lastObservedTriggerAtByIndex,
      pendingRun: _pendingRun,
      runtimeUpdatedAt: _runtimeUpdatedAt,
      ...preserved
    } = existing;
    return {
      ...preserved,
      enabled: request.enabled,
      trigger,
      updatedAt: now,
      updatedBy: actor,
      ...(trigger.kind === "time" ? { nextRunAt: nextPipelineScheduleTime(trigger, now) } : {})
    };
  });
}

function pipelineSchedulePendingRunFromUnknown(value: unknown): PipelineBuildSchedulePendingRunRecord | null {
  if (!isRecord(value)) return null;
  if (
    typeof value.runId !== "string"
    || typeof value.executionId !== "string"
    || !["parent_update", "new_logic", "job_succeeded", "schedule_succeeded", "compound", "time"].includes(String(value.triggerKind))
    || typeof value.startedAt !== "string"
  ) {
    return null;
  }
  return {
    runId: value.runId,
    executionId: value.executionId,
    triggerKind: value.triggerKind as PipelineBuildSchedulePendingRunRecord["triggerKind"],
    startedAt: value.startedAt,
    ...(typeof value.scheduledFor === "string" ? { scheduledFor: value.scheduledFor } : {}),
    ...(typeof value.observedParentUpdateAt === "string"
      ? { observedParentUpdateAt: value.observedParentUpdateAt }
      : {}),
    ...(typeof value.observedLogicUpdateAt === "string"
      ? { observedLogicUpdateAt: value.observedLogicUpdateAt }
      : {}),
    ...(typeof value.observedEventAt === "string"
      ? { observedEventAt: value.observedEventAt }
      : {}),
    ...(stringRecordFromUnknown(value.observedTriggerAtByIndex)
      ? { observedTriggerAtByIndex: stringRecordFromUnknown(value.observedTriggerAtByIndex)! }
      : {})
  };
}

function pipelineScheduleRunFromUnknown(value: unknown): PipelineBuildScheduleRunRecord | null {
  if (!isRecord(value)) return null;
  if (
    typeof value.runId !== "string"
    || !["parent_update", "new_logic", "job_succeeded", "schedule_succeeded", "compound", "time"].includes(String(value.triggerKind))
    || !["succeeded", "failed"].includes(String(value.status))
    || typeof value.startedAt !== "string"
    || typeof value.finishedAt !== "string"
  ) {
    return null;
  }
  return {
    runId: value.runId,
    triggerKind: value.triggerKind as PipelineBuildScheduleRunRecord["triggerKind"],
    status: value.status as PipelineBuildScheduleRunRecord["status"],
    startedAt: value.startedAt,
    finishedAt: value.finishedAt,
    ...(typeof value.executionId === "string" ? { executionId: value.executionId } : {}),
    ...(typeof value.observedParentUpdateAt === "string"
      ? { observedParentUpdateAt: value.observedParentUpdateAt }
      : {}),
    ...(typeof value.observedLogicUpdateAt === "string"
      ? { observedLogicUpdateAt: value.observedLogicUpdateAt }
      : {}),
    ...(typeof value.observedEventAt === "string"
      ? { observedEventAt: value.observedEventAt }
      : {}),
    ...(stringRecordFromUnknown(value.observedTriggerAtByIndex)
      ? { observedTriggerAtByIndex: stringRecordFromUnknown(value.observedTriggerAtByIndex)! }
      : {}),
    ...(typeof value.error === "string" ? { error: value.error } : {})
  };
}

function pipelineScheduleTriggerFromUnknown(value: unknown): PipelineBuildScheduleTrigger | null {
  return pipelineScheduleConditionFromUnknown(value, 0);
}

function pipelineScheduleConditionFromUnknown(
  value: unknown,
  depth: number
): PipelineBuildScheduleTrigger | null {
  if (!isRecord(value)) return null;
  if (
    value.kind === "compound"
    && (value.operator === "and" || value.operator === "or")
    && Array.isArray(value.triggers)
    && value.triggers.length === 2
  ) {
    if (depth >= MAX_PIPELINE_SCHEDULE_TRIGGER_DEPTH) return null;
    const left = pipelineScheduleConditionFromUnknown(value.triggers[0], depth + 1);
    const right = pipelineScheduleConditionFromUnknown(value.triggers[1], depth + 1);
    return left && right
      ? { kind: "compound", operator: value.operator, triggers: [left, right] }
      : null;
  }
  const eventTrigger = pipelineScheduleEventTriggerFromUnknown(value);
  if (eventTrigger) return eventTrigger;
  if (
    value.kind !== "time"
    || !["hourly", "daily", "weekly", "monthly"].includes(String(value.cadence))
    || typeof value.interval !== "number"
    || typeof value.minute !== "number"
    || typeof value.timezone !== "string"
  ) {
    return null;
  }
  return {
    kind: "time",
    cadence: value.cadence as Extract<PipelineBuildScheduleTrigger, { kind: "time" }>["cadence"],
    interval: value.interval,
    minute: value.minute,
    ...(typeof value.hour === "number" ? { hour: value.hour } : {}),
    ...(typeof value.dayOfWeek === "number" ? { dayOfWeek: value.dayOfWeek } : {}),
    ...(typeof value.dayOfMonth === "number" ? { dayOfMonth: value.dayOfMonth } : {}),
    timezone: value.timezone
  };
}

function pipelineScheduleEventTriggerFromUnknown(
  value: unknown
): PipelineBuildScheduleEventTrigger | null {
  if (!isRecord(value)) return null;
  if (value.kind === "new_logic") return { kind: "new_logic" };
  if (value.kind === "parent_update" && typeof value.parentResourceId === "string" && value.parentResourceId.trim()) {
    return { kind: "parent_update", parentResourceId: value.parentResourceId.trim() };
  }
  if (value.kind === "job_succeeded" && typeof value.jobResourceId === "string" && value.jobResourceId.trim()) {
    return { kind: "job_succeeded", jobResourceId: value.jobResourceId.trim() };
  }
  return value.kind === "schedule_succeeded" && typeof value.scheduleId === "string" && value.scheduleId.trim()
    ? { kind: "schedule_succeeded", scheduleId: value.scheduleId.trim() }
    : null;
}

function validatePipelineScheduleTrigger(
  value: PipelineBuildScheduleTrigger,
  parentResourceIds: string[],
  scheduleId?: string,
  depth = 0
): PipelineBuildScheduleTrigger {
  if (value.kind === "compound") {
    if (depth >= MAX_PIPELINE_SCHEDULE_TRIGGER_DEPTH) {
      throw scheduleError(`pipeline compound schedule nesting cannot exceed ${MAX_PIPELINE_SCHEDULE_TRIGGER_DEPTH} levels`, 422);
    }
    if (value.operator !== "and" && value.operator !== "or") {
      throw scheduleError("pipeline compound schedule operator must be AND or OR", 422);
    }
    if (value.triggers.length !== 2) {
      throw scheduleError("pipeline compound schedule requires exactly two conditions", 422);
    }
    const triggers = value.triggers.map((trigger) => validatePipelineScheduleTrigger(
      trigger,
      parentResourceIds,
      scheduleId,
      depth + 1
    )) as [PipelineBuildScheduleTrigger, PipelineBuildScheduleTrigger];
    return { kind: "compound", operator: value.operator, triggers };
  }
  if (value.kind !== "time") {
    return validatePipelineScheduleEventTrigger(value, parentResourceIds, scheduleId);
  }
  if (!Number.isInteger(value.interval) || value.interval < 1 || value.interval > 365) {
    throw scheduleError("pipeline schedule interval must be an integer between 1 and 365", 422);
  }
  if (!Number.isInteger(value.minute) || value.minute < 0 || value.minute > 59) {
    throw scheduleError("pipeline schedule minute must be an integer between 0 and 59", 422);
  }
  if (value.cadence !== "hourly" && (!Number.isInteger(value.hour) || value.hour! < 0 || value.hour! > 23)) {
    throw scheduleError("pipeline schedule hour must be an integer between 0 and 23", 422);
  }
  if (value.cadence === "weekly" && (!Number.isInteger(value.dayOfWeek) || value.dayOfWeek! < 0 || value.dayOfWeek! > 6)) {
    throw scheduleError("pipeline weekly schedule dayOfWeek must be between 0 and 6", 422);
  }
  if (value.cadence === "monthly" && (!Number.isInteger(value.dayOfMonth) || value.dayOfMonth! < 1 || value.dayOfMonth! > 28)) {
    throw scheduleError("pipeline monthly schedule dayOfMonth must be between 1 and 28", 422);
  }
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value.timezone }).format();
  } catch {
    throw scheduleError(`pipeline schedule timezone ${value.timezone} is invalid`, 422);
  }
  return {
    kind: "time",
    cadence: value.cadence,
    interval: value.interval,
    minute: value.minute,
    ...(value.cadence !== "hourly" ? { hour: value.hour } : {}),
    ...(value.cadence === "weekly" ? { dayOfWeek: value.dayOfWeek } : {}),
    ...(value.cadence === "monthly" ? { dayOfMonth: value.dayOfMonth } : {}),
    timezone: value.timezone
  };
}

function validatePipelineScheduleEventTrigger(
  value: PipelineBuildScheduleEventTrigger,
  parentResourceIds: string[],
  scheduleId?: string
): PipelineBuildScheduleEventTrigger {
  if (value.kind === "new_logic") return { kind: "new_logic" };
  if (value.kind === "parent_update") {
    if (!value.parentResourceId.trim() || !parentResourceIds.includes(value.parentResourceId)) {
      throw scheduleError(`pipeline schedule parent resource ${value.parentResourceId} is not an input to this pipeline`, 422);
    }
    return { kind: "parent_update", parentResourceId: value.parentResourceId };
  }
  if (value.kind === "job_succeeded") {
    if (!value.jobResourceId.trim()) {
      throw scheduleError("pipeline schedule job succeeded event requires a job resource", 422);
    }
    return { kind: "job_succeeded", jobResourceId: value.jobResourceId.trim() };
  }
  if (!value.scheduleId.trim()) {
    throw scheduleError("pipeline schedule succeeded event requires a schedule", 422);
  }
  if (scheduleId && value.scheduleId === scheduleId) {
    throw scheduleError("pipeline schedule cannot wait for itself to succeed", 422);
  }
  return { kind: "schedule_succeeded", scheduleId: value.scheduleId.trim() };
}

function stringRecordFromUnknown(value: unknown): Record<string, string> | null {
  if (!isRecord(value)) return null;
  const entries = Object.entries(value);
  if (entries.some(([key, item]) => !/^\d+(?:\.\d+)*$/.test(key) || typeof item !== "string" || !item.trim())) {
    return null;
  }
  return Object.fromEntries(entries.map(([key, item]) => [key, item as string]));
}
