import type { PipelineBuildScheduleRecord, PipelineBuildScheduleTrigger } from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";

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

export function pipelineScheduleTriggerSummary(
  trigger: PipelineBuildScheduleTrigger,
  i18n: I18nApi,
  parentLabels?: ReadonlyMap<string, string>
): string {
  switch (trigger.kind) {
    case "parent_update":
      return i18n.t("pipeline.schedule.parentSummary", {
        parent: parentLabels?.get(trigger.parentResourceId) ?? trigger.parentResourceId
      });
    case "new_logic":
      return i18n.t("pipeline.schedule.newLogicSummary");
    case "job_succeeded":
      return i18n.t("pipeline.schedule.jobSucceededSummary", { job: trigger.jobResourceId });
    case "schedule_succeeded":
      return i18n.t("pipeline.schedule.scheduleSucceededSummary", { schedule: trigger.scheduleId });
    case "compound":
      return i18n.t("pipeline.schedule.compoundSummary", {
        operator: trigger.operator.toUpperCase(),
        left: pipelineScheduleTriggerSummary(trigger.triggers[0], i18n, parentLabels),
        right: pipelineScheduleTriggerSummary(trigger.triggers[1], i18n, parentLabels)
      });
    case "time":
      return i18n.t("pipeline.schedule.timeSummary", {
        cadence: i18n.t(`pipeline.schedule.cadence.${trigger.cadence}`),
        interval: i18n.number(trigger.interval),
        timezone: trigger.timezone
      });
  }
}

export function pipelineScheduleTimeLabel(value: string, locale: string): string {
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? date.toLocaleString(locale, { dateStyle: "short", timeStyle: "short" })
    : value;
}
