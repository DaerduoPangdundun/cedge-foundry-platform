import type { PipelineBuildScheduleRecord } from "#shared/pipeline";

export interface PipelineScheduleRuntimeSummary {
  status: "never_run" | "succeeded" | "failed";
  statusAt?: string;
  nextRunAt?: string;
  observedParentUpdateAt?: string;
  observedLogicUpdateAt?: string;
  observedEventAt?: string;
  observedTriggerAtByIndex?: Record<string, string>;
}

export function pipelineScheduleRuntimeSummary(
  schedule: PipelineBuildScheduleRecord
): PipelineScheduleRuntimeSummary {
  return {
    status: schedule.lastRun?.status ?? "never_run",
    ...(schedule.lastRun?.finishedAt ? { statusAt: schedule.lastRun.finishedAt } : {}),
    ...(schedule.enabled && schedule.nextRunAt ? { nextRunAt: schedule.nextRunAt } : {}),
    ...(schedule.lastObservedParentUpdateAt
      ? { observedParentUpdateAt: schedule.lastObservedParentUpdateAt }
      : {}),
    ...(schedule.lastObservedLogicUpdateAt
      ? { observedLogicUpdateAt: schedule.lastObservedLogicUpdateAt }
      : {}),
    ...(schedule.lastObservedEventAt
      ? { observedEventAt: schedule.lastObservedEventAt }
      : {}),
    ...(schedule.lastObservedTriggerAtByIndex
      ? { observedTriggerAtByIndex: schedule.lastObservedTriggerAtByIndex }
      : {})
  };
}
