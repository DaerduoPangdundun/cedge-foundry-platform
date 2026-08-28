import {
  Button,
  Callout,
  FormGroup,
  HTMLSelect,
  Icon,
  InputGroup,
  NumericInput,
  Switch,
  Tag
} from "@blueprintjs/core";
import { useMemo, useState } from "react";
import type {
  PipelineBuildScheduleEventTrigger,
  PipelineBuildScheduleMutationRequest,
  PipelineBuildScheduleRecord,
  PipelineBuildScheduleTrigger,
  PipelineDataConnectionInputBinding
} from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import type { DataConnectionRegistryResponse } from "../../../shared/types";
import { pipelineScheduleRuntimeSummary } from "../scheduling/pipelineScheduleRuntimeModel";
import type { PipelineNode } from "../core/pipelineTypes";

function outputDisplayLabel(node: PipelineNode): string {
  const payload = node.payload as {
    target?: string;
    targetDatasetId?: string;
    targetObjectTypeId?: string;
  };
  return node.label || payload.targetObjectTypeId || payload.targetDatasetId || payload.target || node.id;
}

type ScheduleDraft = {
  cadence: "hourly" | "daily" | "weekly" | "monthly";
  dayOfMonth: number;
  dayOfWeek: number;
  enabled: boolean;
  hour: number;
  interval: number;
  minute: number;
  parentResourceId: string;
  jobResourceId: string;
  scheduleId: string;
  targetOutputId: string;
  timezone: string;
  triggerKind: PipelineBuildScheduleTrigger["kind"];
  compoundOperator: "and" | "or";
  compoundLeftKind: PipelineBuildScheduleEventTrigger["kind"];
  compoundLeftParentResourceId: string;
  compoundLeftJobResourceId: string;
  compoundLeftScheduleId: string;
  compoundRightKind: PipelineBuildScheduleEventTrigger["kind"];
  compoundRightParentResourceId: string;
  compoundRightJobResourceId: string;
  compoundRightScheduleId: string;
  /** Recursive condition tree used by the official compound trigger editor. */
  compoundTree: Extract<PipelineBuildScheduleTrigger, { kind: "compound" }>;
};

type ScheduleConditionDraft = PipelineBuildScheduleTrigger;
const MAX_SCHEDULE_CONDITION_DEPTH = 8;

const weekdayMessageKeys = [
  "pipeline.schedule.weekday.0",
  "pipeline.schedule.weekday.1",
  "pipeline.schedule.weekday.2",
  "pipeline.schedule.weekday.3",
  "pipeline.schedule.weekday.4",
  "pipeline.schedule.weekday.5",
  "pipeline.schedule.weekday.6"
] as const;

function defaultTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

export function newPipelineScheduleDraft(
  outputNodes: PipelineNode[],
  parentResourceIds: string[],
  preferredOutputId?: string | null,
  scheduleIds: string[] = []
): ScheduleDraft {
  const leftCondition: PipelineBuildScheduleTrigger = parentResourceIds.length
    ? { kind: "parent_update", parentResourceId: parentResourceIds[0]! }
    : { kind: "new_logic" };
  const rightCondition: PipelineBuildScheduleTrigger = { kind: "new_logic" };
  return {
    cadence: "daily",
    dayOfMonth: 1,
    dayOfWeek: 1,
    enabled: true,
    hour: 0,
    interval: 1,
    minute: 0,
    parentResourceId: parentResourceIds[0] ?? "",
    jobResourceId: outputNodes[0]?.id ?? "",
    scheduleId: scheduleIds[0] ?? "",
    targetOutputId: outputNodes.some((node) => node.id === preferredOutputId)
      ? preferredOutputId!
      : outputNodes[0]?.id ?? "",
    timezone: defaultTimezone(),
    triggerKind: parentResourceIds.length ? "parent_update" : "time",
    compoundOperator: "and",
    compoundLeftKind: parentResourceIds.length ? "parent_update" : "new_logic",
    compoundLeftParentResourceId: parentResourceIds[0] ?? "",
    compoundLeftJobResourceId: outputNodes[0]?.id ?? "",
    compoundLeftScheduleId: scheduleIds[0] ?? "",
    compoundRightKind: "new_logic",
    compoundRightParentResourceId: parentResourceIds[0] ?? "",
    compoundRightJobResourceId: outputNodes[0]?.id ?? "",
    compoundRightScheduleId: scheduleIds[0] ?? "",
    compoundTree: {
      kind: "compound",
      operator: "and",
      triggers: [leftCondition, rightCondition]
    }
  };
}

function draftFromSchedule(schedule: PipelineBuildScheduleRecord): ScheduleDraft {
  const trigger = schedule.trigger;
  const left = trigger.kind === "compound" ? trigger.triggers[0] : undefined;
  const right = trigger.kind === "compound" ? trigger.triggers[1] : undefined;
  return {
    cadence: trigger.kind === "time" ? trigger.cadence : "daily",
    dayOfMonth: trigger.kind === "time" ? trigger.dayOfMonth ?? 1 : 1,
    dayOfWeek: trigger.kind === "time" ? trigger.dayOfWeek ?? 1 : 1,
    enabled: schedule.enabled,
    hour: trigger.kind === "time" ? trigger.hour ?? 0 : 0,
    interval: trigger.kind === "time" ? trigger.interval : 1,
    minute: trigger.kind === "time" ? trigger.minute : 0,
    parentResourceId: trigger.kind === "parent_update" ? trigger.parentResourceId : "",
    jobResourceId: trigger.kind === "job_succeeded" ? trigger.jobResourceId : "",
    scheduleId: trigger.kind === "schedule_succeeded" ? trigger.scheduleId : "",
    targetOutputId: schedule.targetOutputId,
    timezone: trigger.kind === "time" ? trigger.timezone : defaultTimezone(),
    triggerKind: trigger.kind,
    compoundOperator: trigger.kind === "compound" ? trigger.operator : "and",
    compoundLeftKind: eventTriggerKind(left),
    compoundLeftParentResourceId: left?.kind === "parent_update" ? left.parentResourceId : "",
    compoundLeftJobResourceId: left?.kind === "job_succeeded" ? left.jobResourceId : "",
    compoundLeftScheduleId: left?.kind === "schedule_succeeded" ? left.scheduleId : "",
    compoundRightKind: eventTriggerKind(right),
    compoundRightParentResourceId: right?.kind === "parent_update" ? right.parentResourceId : "",
    compoundRightJobResourceId: right?.kind === "job_succeeded" ? right.jobResourceId : "",
    compoundRightScheduleId: right?.kind === "schedule_succeeded" ? right.scheduleId : "",
    compoundTree: trigger.kind === "compound"
      ? trigger
      : {
          kind: "compound",
          operator: "and",
          triggers: [
            { kind: "new_logic" },
            { kind: "new_logic" }
          ]
        }
  };
}

function eventTriggerKind(trigger: PipelineBuildScheduleTrigger | undefined): PipelineBuildScheduleEventTrigger["kind"] {
  if (trigger?.kind === "parent_update" || trigger?.kind === "new_logic" || trigger?.kind === "job_succeeded" || trigger?.kind === "schedule_succeeded") {
    return trigger.kind;
  }
  return "new_logic";
}

function eventTriggerFromDraft(
  kind: PipelineBuildScheduleEventTrigger["kind"],
  parentResourceId: string,
  jobResourceId: string,
  scheduleId: string
): PipelineBuildScheduleEventTrigger {
  if (kind === "parent_update") return { kind, parentResourceId };
  if (kind === "job_succeeded") return { kind, jobResourceId };
  if (kind === "schedule_succeeded") return { kind, scheduleId };
  return { kind: "new_logic" };
}

function defaultConditionForKind(
  kind: ScheduleConditionDraft["kind"],
  parents: Array<{ id: string; label: string }>,
  jobOptions: Array<{ id: string; label: string }>,
  scheduleOptions: Array<{ id: string; label: string }>
): ScheduleConditionDraft {
  if (kind === "parent_update") return { kind, parentResourceId: parents[0]?.id ?? "" };
  if (kind === "job_succeeded") return { kind, jobResourceId: jobOptions[0]?.id ?? "" };
  if (kind === "schedule_succeeded") return { kind, scheduleId: scheduleOptions[0]?.id ?? "" };
  if (kind === "time") {
    return {
      kind,
      cadence: "daily",
      interval: 1,
      minute: 0,
      hour: 0,
      timezone: defaultTimezone()
    };
  }
  if (kind === "compound") {
    return {
      kind,
      operator: "and",
      triggers: [
        defaultConditionForKind(parents.length ? "parent_update" : "new_logic", parents, jobOptions, scheduleOptions),
        { kind: "new_logic" }
      ]
    };
  }
  return { kind: "new_logic" };
}

function scheduleConditionReady(
  condition: ScheduleConditionDraft,
  currentScheduleId: string | undefined,
  depth = 0
): boolean {
  if (depth >= MAX_SCHEDULE_CONDITION_DEPTH) return false;
  if (condition.kind === "new_logic") return true;
  if (condition.kind === "parent_update") return Boolean(condition.parentResourceId.trim());
  if (condition.kind === "job_succeeded") return Boolean(condition.jobResourceId.trim());
  if (condition.kind === "schedule_succeeded") {
    return Boolean(condition.scheduleId.trim()) && condition.scheduleId !== currentScheduleId;
  }
  if (condition.kind === "time") {
    return Boolean(
      condition.timezone.trim()
      && Number.isInteger(condition.interval)
      && condition.interval >= 1
      && Number.isInteger(condition.minute)
      && condition.minute >= 0
      && condition.minute <= 59
      && (condition.cadence === "hourly"
        || (Number.isInteger(condition.hour) && condition.hour !== undefined && condition.hour >= 0 && condition.hour <= 23))
      && (condition.cadence !== "weekly"
        || (Number.isInteger(condition.dayOfWeek) && condition.dayOfWeek !== undefined && condition.dayOfWeek >= 0 && condition.dayOfWeek <= 6))
      && (condition.cadence !== "monthly"
        || (Number.isInteger(condition.dayOfMonth) && condition.dayOfMonth !== undefined && condition.dayOfMonth >= 1 && condition.dayOfMonth <= 28))
    );
  }
  return condition.triggers.length === 2
    && scheduleConditionReady(condition.triggers[0], currentScheduleId, depth + 1)
    && scheduleConditionReady(condition.triggers[1], currentScheduleId, depth + 1);
}

function ScheduleConditionEditor({
  condition,
  depth,
  i18n,
  jobOptions,
  pathLabel,
  onChange,
  parents,
  scheduleOptions
}: {
  condition: ScheduleConditionDraft;
  depth: number;
  i18n: I18nApi;
  jobOptions: Array<{ id: string; label: string }>;
  pathLabel?: string;
  onChange: (condition: ScheduleConditionDraft) => void;
  parents: Array<{ id: string; label: string }>;
  scheduleOptions: Array<{ id: string; label: string }>;
}) {
  const selectKind = (kind: ScheduleConditionDraft["kind"]) => {
    if (kind === "compound" && depth >= MAX_SCHEDULE_CONDITION_DEPTH - 1) return;
    onChange(defaultConditionForKind(kind, parents, jobOptions, scheduleOptions));
  };
  const updateTime = (patch: Partial<Extract<ScheduleConditionDraft, { kind: "time" }>>) => {
    if (condition.kind === "time") onChange({ ...condition, ...patch });
  };
  return (
    <div className="pipeline-schedule-condition" data-condition-depth={depth}>
      {pathLabel ? <small className="pipeline-schedule-condition-label">{i18n.t("pipeline.schedule.compoundCondition", { index: pathLabel })}</small> : null}
      {depth > 0 ? (
        <HTMLSelect
          fill
          value={condition.kind}
          onChange={(event) => selectKind(event.target.value as ScheduleConditionDraft["kind"])}
        >
          <option value="parent_update" disabled={!parents.length}>{i18n.t("pipeline.schedule.parentUpdate")}</option>
          <option value="new_logic">{i18n.t("pipeline.schedule.newLogic")}</option>
          <option value="job_succeeded">{i18n.t("pipeline.schedule.jobSucceeded")}</option>
          <option value="schedule_succeeded" disabled={!scheduleOptions.length}>{i18n.t("pipeline.schedule.scheduleSucceeded")}</option>
          <option value="time">{i18n.t("pipeline.schedule.specificTime")}</option>
          <option value="compound" disabled={depth >= MAX_SCHEDULE_CONDITION_DEPTH - 1}>{i18n.t("pipeline.schedule.compound")}</option>
        </HTMLSelect>
      ) : null}

      {condition.kind === "compound" ? (
        <>
          <HTMLSelect
            fill
            value={condition.operator}
            onChange={(event) => onChange({ ...condition, operator: event.target.value as "and" | "or" })}
          >
            <option value="and">{i18n.t("pipeline.schedule.compoundAnd")}</option>
            <option value="or">{i18n.t("pipeline.schedule.compoundOr")}</option>
          </HTMLSelect>
          <ScheduleConditionEditor
            condition={condition.triggers[0]}
            depth={depth + 1}
            i18n={i18n}
            jobOptions={jobOptions}
            pathLabel={pathLabel ? `${pathLabel}.1` : "1"}
            onChange={(child) => onChange({ ...condition, triggers: [child, condition.triggers[1]] })}
            parents={parents}
            scheduleOptions={scheduleOptions}
          />
          <ScheduleConditionEditor
            condition={condition.triggers[1]}
            depth={depth + 1}
            i18n={i18n}
            jobOptions={jobOptions}
            pathLabel={pathLabel ? `${pathLabel}.2` : "2"}
            onChange={(child) => onChange({ ...condition, triggers: [condition.triggers[0], child] })}
            parents={parents}
            scheduleOptions={scheduleOptions}
          />
        </>
      ) : condition.kind === "parent_update" ? (
        <HTMLSelect
          fill
          value={condition.parentResourceId}
          onChange={(event) => onChange({ ...condition, parentResourceId: event.target.value })}
        >
          {parents.map((parent) => <option key={parent.id} value={parent.id}>{parent.label}</option>)}
        </HTMLSelect>
      ) : condition.kind === "job_succeeded" ? (
        <HTMLSelect
          fill
          value={condition.jobResourceId}
          onChange={(event) => onChange({ ...condition, jobResourceId: event.target.value })}
        >
          {!jobOptions.length ? <option value="">{i18n.t("pipeline.schedule.noJobs")}</option> : null}
          {jobOptions.map((job) => <option key={job.id} value={job.id}>{job.label}</option>)}
        </HTMLSelect>
      ) : condition.kind === "schedule_succeeded" ? (
        <HTMLSelect
          fill
          value={condition.scheduleId}
          onChange={(event) => onChange({ ...condition, scheduleId: event.target.value })}
        >
          {!scheduleOptions.length ? <option value="">{i18n.t("pipeline.schedule.noSchedules")}</option> : null}
          {scheduleOptions.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
        </HTMLSelect>
      ) : condition.kind === "new_logic" ? (
        <Callout icon="code" intent="primary" title={i18n.t("pipeline.schedule.newLogic")}>
          {i18n.t("pipeline.schedule.newLogicHelp")}
        </Callout>
      ) : (
        <div className="pipeline-schedule-time-grid">
          <FormGroup label={i18n.t("pipeline.schedule.cadence")}>
            <HTMLSelect
              fill
              value={condition.cadence}
              onChange={(event) => updateTime({ cadence: event.target.value as Extract<ScheduleConditionDraft, { kind: "time" }>["cadence"] })}
            >
              {(["hourly", "daily", "weekly", "monthly"] as const).map((cadence) => (
                <option key={cadence} value={cadence}>{i18n.t(`pipeline.schedule.cadence.${cadence}`)}</option>
              ))}
            </HTMLSelect>
          </FormGroup>
          <FormGroup label={i18n.t("pipeline.schedule.interval")}>
            <NumericInput fill min={1} value={condition.interval} onValueChange={(value) => updateTime({ interval: Math.max(1, value || 1) })} />
          </FormGroup>
          {condition.cadence !== "hourly" ? (
            <FormGroup label={i18n.t("pipeline.schedule.hour")}>
              <NumericInput fill max={23} min={0} value={condition.hour ?? 0} onValueChange={(value) => updateTime({ hour: Math.min(23, Math.max(0, value || 0)) })} />
            </FormGroup>
          ) : null}
          <FormGroup label={i18n.t("pipeline.schedule.minute")}>
            <NumericInput fill max={59} min={0} value={condition.minute} onValueChange={(value) => updateTime({ minute: Math.min(59, Math.max(0, value || 0)) })} />
          </FormGroup>
          {condition.cadence === "weekly" ? (
            <FormGroup label={i18n.t("pipeline.schedule.dayOfWeek")}>
              <HTMLSelect fill value={condition.dayOfWeek ?? 1} onChange={(event) => updateTime({ dayOfWeek: Number(event.target.value) })}>
                {weekdayMessageKeys.map((messageKey, day) => <option key={day} value={day}>{i18n.t(messageKey)}</option>)}
              </HTMLSelect>
            </FormGroup>
          ) : null}
          {condition.cadence === "monthly" ? (
            <FormGroup label={i18n.t("pipeline.schedule.dayOfMonth")}>
              <NumericInput fill max={28} min={1} value={condition.dayOfMonth ?? 1} onValueChange={(value) => updateTime({ dayOfMonth: Math.min(28, Math.max(1, value || 1)) })} />
            </FormGroup>
          ) : null}
          <FormGroup className="pipeline-schedule-timezone" label={i18n.t("pipeline.schedule.timezone")}>
            <InputGroup fill value={condition.timezone} onChange={(event) => updateTime({ timezone: event.target.value })} />
          </FormGroup>
        </div>
      )}
    </div>
  );
}

function triggerFromDraft(draft: ScheduleDraft): PipelineBuildScheduleTrigger {
  if (draft.triggerKind === "parent_update") {
    return {
      kind: "parent_update",
      parentResourceId: draft.parentResourceId
    };
  }
  if (draft.triggerKind === "new_logic") {
    return { kind: "new_logic" };
  }
  if (draft.triggerKind === "job_succeeded") {
    return { kind: "job_succeeded", jobResourceId: draft.jobResourceId };
  }
  if (draft.triggerKind === "schedule_succeeded") {
    return { kind: "schedule_succeeded", scheduleId: draft.scheduleId };
  }
  if (draft.triggerKind === "compound") {
    if (draft.compoundTree.kind === "compound") return draft.compoundTree;
    return {
      kind: "compound",
      operator: draft.compoundOperator,
      triggers: [
        eventTriggerFromDraft(draft.compoundLeftKind, draft.compoundLeftParentResourceId, draft.compoundLeftJobResourceId, draft.compoundLeftScheduleId),
        eventTriggerFromDraft(draft.compoundRightKind, draft.compoundRightParentResourceId, draft.compoundRightJobResourceId, draft.compoundRightScheduleId)
      ]
    };
  }
  return {
    kind: "time",
    cadence: draft.cadence,
    interval: draft.interval,
    minute: draft.minute,
    ...(draft.cadence === "hourly" ? {} : { hour: draft.hour }),
    ...(draft.cadence === "weekly" ? { dayOfWeek: draft.dayOfWeek } : {}),
    ...(draft.cadence === "monthly" ? { dayOfMonth: draft.dayOfMonth } : {}),
    timezone: draft.timezone.trim()
  };
}

export function pipelineScheduleParentOptions(
  dataConnection: DataConnectionRegistryResponse,
  dataConnectionInputs: PipelineDataConnectionInputBinding[]
): Array<{ id: string; label: string }> {
  const allowedIds = new Set(dataConnectionInputs.flatMap((input) => [input.sourceId, ...input.syncIds]));
  const sources = dataConnection.sources.filter((source) => allowedIds.has(source.id)).map((source) => ({
    id: source.id,
    label: source.name
  }));
  const syncs = dataConnection.syncs.filter((sync) => allowedIds.has(sync.id)).map((sync) => ({
    id: sync.id,
    label: sync.name
  }));
  return [...sources, ...syncs].filter(
    (option, index, options) => options.findIndex((candidate) => candidate.id === option.id) === index
  );
}

function scheduleTriggerSummary(
  schedule: PipelineBuildScheduleRecord,
  parents: Map<string, string>,
  i18n: I18nApi
): string {
  const trigger = schedule.trigger;
  const eventSummary = (event: PipelineBuildScheduleTrigger): string => {
    if (event.kind === "parent_update") return i18n.t("pipeline.schedule.parentSummary", {
      parent: parents.get(event.parentResourceId) ?? event.parentResourceId
    });
    if (event.kind === "new_logic") return i18n.t("pipeline.schedule.newLogicSummary");
    if (event.kind === "job_succeeded") return i18n.t("pipeline.schedule.jobSucceededSummary", {
      job: event.jobResourceId
    });
    if (event.kind === "schedule_succeeded") return i18n.t("pipeline.schedule.scheduleSucceededSummary", { schedule: event.scheduleId });
    if (event.kind === "compound") return i18n.t("pipeline.schedule.compoundSummary", {
      operator: event.operator.toUpperCase(),
      left: eventSummary(event.triggers[0]),
      right: eventSummary(event.triggers[1])
    });
    return i18n.t("pipeline.schedule.timeSummary", {
      cadence: i18n.t(`pipeline.schedule.cadence.${event.cadence}`),
      interval: i18n.number(event.interval),
      timezone: event.timezone
    });
  };
  if (trigger.kind === "parent_update") {
    return i18n.t("pipeline.schedule.parentSummary", {
      parent: parents.get(trigger.parentResourceId) ?? trigger.parentResourceId
    });
  }
  if (trigger.kind === "new_logic") {
    return i18n.t("pipeline.schedule.newLogicSummary");
  }
  if (trigger.kind === "job_succeeded") {
    return i18n.t("pipeline.schedule.jobSucceededSummary", { job: trigger.jobResourceId });
  }
  if (trigger.kind === "schedule_succeeded") {
    return i18n.t("pipeline.schedule.scheduleSucceededSummary", { schedule: trigger.scheduleId });
  }
  if (trigger.kind === "compound") {
    return i18n.t("pipeline.schedule.compoundSummary", {
      operator: trigger.operator.toUpperCase(),
      left: eventSummary(trigger.triggers[0]),
      right: eventSummary(trigger.triggers[1])
    });
  }
  return i18n.t("pipeline.schedule.timeSummary", {
    cadence: i18n.t(`pipeline.schedule.cadence.${trigger.cadence}`),
    interval: i18n.number(trigger.interval),
    timezone: trigger.timezone
  });
}

function scheduleTimeLabel(value: string, locale: string): string {
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? date.toLocaleString(locale, { dateStyle: "short", timeStyle: "short" })
    : value;
}

export function PipelineSchedulesPanel({
  dataConnection,
  dataConnectionInputs,
  i18n,
  loading,
  mutating,
  outputNodes,
  requestedTargetOutputId,
  schedules,
  onBackToOutputs,
  onCollapsedChange,
  onMutate
}: {
  dataConnection: DataConnectionRegistryResponse;
  dataConnectionInputs: PipelineDataConnectionInputBinding[];
  i18n: I18nApi;
  loading: boolean;
  mutating: boolean;
  outputNodes: PipelineNode[];
  requestedTargetOutputId?: string | null;
  schedules: PipelineBuildScheduleRecord[];
  onBackToOutputs: () => void;
  onCollapsedChange: (collapsed: boolean) => void;
  onMutate: (request: PipelineBuildScheduleMutationRequest) => Promise<boolean>;
}) {
  const parents = useMemo(
    () => pipelineScheduleParentOptions(dataConnection, dataConnectionInputs),
    [dataConnection, dataConnectionInputs]
  );
  const parentLabels = useMemo(
    () => new Map(parents.map((parent) => [parent.id, parent.label])),
    [parents]
  );
  const jobOptions = useMemo(
    () => outputNodes.map((node) => ({ id: node.id, label: outputDisplayLabel(node) })),
    [outputNodes]
  );
  const [editing, setEditing] = useState<PipelineBuildScheduleRecord | null | "new">(
    requestedTargetOutputId ? "new" : null
  );
  const scheduleOptions = useMemo(
    () => schedules
      .filter((schedule) => editing === "new" || !editing || schedule.scheduleId !== editing.scheduleId)
      .map((schedule) => ({ id: schedule.scheduleId, label: schedule.targetOutputName })),
    [editing, schedules]
  );
  const [draft, setDraft] = useState<ScheduleDraft>(() =>
    newPipelineScheduleDraft(outputNodes, parents.map((parent) => parent.id), requestedTargetOutputId, schedules.map((schedule) => schedule.scheduleId))
  );
  const outputNameById = useMemo(
    () => new Map(outputNodes.map((node) => [node.id, outputDisplayLabel(node)])),
    [outputNodes]
  );
  const updateDraft = (patch: Partial<ScheduleDraft>) => setDraft((current) => ({ ...current, ...patch }));
  const startCreate = () => {
    setDraft(newPipelineScheduleDraft(outputNodes, parents.map((parent) => parent.id), undefined, schedules.map((schedule) => schedule.scheduleId)));
    setEditing("new");
  };
  const startEdit = (schedule: PipelineBuildScheduleRecord) => {
    setDraft(draftFromSchedule(schedule));
    setEditing(schedule);
  };
  const canSave = Boolean(
    draft.targetOutputId
      && (draft.triggerKind === "parent_update"
        ? draft.parentResourceId
        : draft.triggerKind === "new_logic"
          ? true
          : draft.triggerKind === "job_succeeded"
              ? draft.jobResourceId
            : draft.triggerKind === "schedule_succeeded"
              ? draft.scheduleId && draft.scheduleId !== (editing !== "new" && editing ? editing.scheduleId : undefined)
          : draft.triggerKind === "compound"
            ? scheduleConditionReady(draft.compoundTree, editing !== "new" && editing ? editing.scheduleId : undefined)
            : draft.timezone.trim())
  );
  const save = async () => {
    if (!canSave) return;
    const request: PipelineBuildScheduleMutationRequest = editing === "new"
      ? {
          operation: "create",
          enabled: draft.enabled,
          targetOutputId: draft.targetOutputId,
          trigger: triggerFromDraft(draft)
        }
      : {
          operation: "update",
          enabled: draft.enabled,
          expectedUpdatedAt: editing!.updatedAt,
          scheduleId: editing!.scheduleId,
          trigger: triggerFromDraft(draft)
        };
    if (await onMutate(request)) setEditing(null);
  };
  const remove = async (schedule: PipelineBuildScheduleRecord) => {
    if (!window.confirm(i18n.t("pipeline.schedule.deleteConfirm", { name: schedule.targetOutputName }))) return;
    await onMutate({
      operation: "delete",
      expectedUpdatedAt: schedule.updatedAt,
      scheduleId: schedule.scheduleId
    });
  };

  return (
    <aside className="pipeline-outputs-panel pipeline-schedules-panel">
      <header>
        <Button icon="arrow-left" minimal onClick={onBackToOutputs} small />
        <Icon icon="calendar" />
        <strong>{i18n.t("pipeline.schedule.title")}</strong>
        <Button
          aria-label={i18n.t("pipeline.output.collapse")}
          icon="chevron-right"
          minimal
          onClick={() => onCollapsedChange(true)}
          small
        />
      </header>

      <div className="pipeline-schedules-content">
        {!outputNodes.length ? (
          <Callout icon="lock" intent="warning" title={i18n.t("pipeline.schedule.deploymentRequired")}>
            {i18n.t("pipeline.schedule.deploymentRequiredDescription")}
          </Callout>
        ) : null}
        {editing ? (
          <section className="pipeline-schedule-editor">
            <div className="pipeline-schedule-section-heading">
              <div>
                <strong>{editing === "new" ? i18n.t("pipeline.schedule.create") : i18n.t("pipeline.schedule.edit")}</strong>
                <small>{i18n.t("pipeline.schedule.editorDescription")}</small>
              </div>
              <Tag minimal>{i18n.t("pipeline.schedule.basic")}</Tag>
            </div>

            <FormGroup label={i18n.t("pipeline.schedule.targetOutput")}>
              <HTMLSelect
                disabled={editing !== "new"}
                fill
                value={draft.targetOutputId}
                onChange={(event) => updateDraft({ targetOutputId: event.target.value })}
              >
                {!outputNodes.length ? <option value="">{i18n.t("pipeline.schedule.noOutputs")}</option> : null}
                {outputNodes.map((node) => (
                  <option key={node.id} value={node.id}>{outputDisplayLabel(node)}</option>
                ))}
              </HTMLSelect>
            </FormGroup>

            <FormGroup label={i18n.t("pipeline.schedule.trigger")}>
              <div className="pipeline-schedule-trigger-options">
                <Button
                  active={draft.triggerKind === "parent_update"}
                  disabled={!parents.length}
                  icon="data-lineage"
                  onClick={() => updateDraft({ triggerKind: "parent_update" })}
                  small
                >
                  {i18n.t("pipeline.schedule.parentUpdate")}
                </Button>
                <Button
                  active={draft.triggerKind === "new_logic"}
                  icon="code"
                  onClick={() => updateDraft({ triggerKind: "new_logic" })}
                  small
                >
                  {i18n.t("pipeline.schedule.newLogic")}
                </Button>
                <Button
                  active={draft.triggerKind === "job_succeeded"}
                  icon="tick-circle"
                  onClick={() => updateDraft({ triggerKind: "job_succeeded" })}
                  small
                >
                  {i18n.t("pipeline.schedule.jobSucceeded")}
                </Button>
                <Button
                  active={draft.triggerKind === "schedule_succeeded"}
                  disabled={!scheduleOptions.length}
                  icon="history"
                  onClick={() => updateDraft({ triggerKind: "schedule_succeeded" })}
                  small
                >
                  {i18n.t("pipeline.schedule.scheduleSucceeded")}
                </Button>
                <Button
                  active={draft.triggerKind === "compound"}
                  icon="flow-linear"
                  onClick={() => updateDraft({ triggerKind: "compound" })}
                  small
                >
                  {i18n.t("pipeline.schedule.compound")}
                </Button>
                <Button
                  active={draft.triggerKind === "time"}
                  icon="time"
                  onClick={() => updateDraft({ triggerKind: "time" })}
                  small
                >
                  {i18n.t("pipeline.schedule.specificTime")}
                </Button>
              </div>
            </FormGroup>

            {draft.triggerKind === "compound" ? (
              <>
                <Callout icon="flow-linear" intent="primary" title={i18n.t("pipeline.schedule.compound")}>{i18n.t("pipeline.schedule.compoundHelp")}</Callout>
                <ScheduleConditionEditor
                  condition={draft.compoundTree}
                  depth={0}
                  i18n={i18n}
                  jobOptions={jobOptions}
                  onChange={(condition) => {
                    if (condition.kind === "compound") {
                      updateDraft({
                        compoundTree: condition,
                        compoundOperator: condition.operator
                      });
                    }
                  }}
                  parents={parents}
                  scheduleOptions={scheduleOptions}
                />
              </>
            ) : draft.triggerKind === "parent_update" ? (
              <FormGroup
                helperText={i18n.t("pipeline.schedule.parentHelp")}
                label={i18n.t("pipeline.schedule.parentResource")}
              >
                <HTMLSelect
                  fill
                  value={draft.parentResourceId}
                  onChange={(event) => updateDraft({ parentResourceId: event.target.value })}
                >
                  {parents.map((parent) => (
                    <option key={parent.id} value={parent.id}>{parent.label}</option>
                  ))}
                </HTMLSelect>
              </FormGroup>
            ) : draft.triggerKind === "new_logic" ? (
              <Callout icon="code" intent="primary" title={i18n.t("pipeline.schedule.newLogic")}>
                {i18n.t("pipeline.schedule.newLogicHelp")}
              </Callout>
            ) : draft.triggerKind === "job_succeeded" ? (
              <FormGroup label={i18n.t("pipeline.schedule.jobSucceeded")}>
                <HTMLSelect
                  fill
                  value={draft.jobResourceId}
                  onChange={(event) => updateDraft({ jobResourceId: event.target.value })}
                >
                  {!jobOptions.length ? <option value="">{i18n.t("pipeline.schedule.noJobs")}</option> : null}
                  {jobOptions.map((job) => <option key={job.id} value={job.id}>{job.label}</option>)}
                </HTMLSelect>
              </FormGroup>
            ) : draft.triggerKind === "schedule_succeeded" ? (
              <FormGroup label={i18n.t("pipeline.schedule.scheduleSucceeded")}>
                <HTMLSelect
                  fill
                  value={draft.scheduleId}
                  onChange={(event) => updateDraft({ scheduleId: event.target.value })}
                >
                  {!scheduleOptions.length ? <option value="">{i18n.t("pipeline.schedule.noSchedules")}</option> : null}
                  {scheduleOptions.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
                </HTMLSelect>
              </FormGroup>
            ) : (
              <div className="pipeline-schedule-time-grid">
                <FormGroup label={i18n.t("pipeline.schedule.cadence")}>
                  <HTMLSelect
                    fill
                    value={draft.cadence}
                    onChange={(event) => updateDraft({ cadence: event.target.value as ScheduleDraft["cadence"] })}
                  >
                    {(["hourly", "daily", "weekly", "monthly"] as const).map((cadence) => (
                      <option key={cadence} value={cadence}>{i18n.t(`pipeline.schedule.cadence.${cadence}`)}</option>
                    ))}
                  </HTMLSelect>
                </FormGroup>
                <FormGroup label={i18n.t("pipeline.schedule.interval")}>
                  <NumericInput
                    fill
                    min={1}
                    value={draft.interval}
                    onValueChange={(value) => updateDraft({ interval: Math.max(1, value || 1) })}
                  />
                </FormGroup>
                {draft.cadence !== "hourly" ? (
                  <FormGroup label={i18n.t("pipeline.schedule.hour")}>
                    <NumericInput
                      fill
                      max={23}
                      min={0}
                      value={draft.hour}
                      onValueChange={(value) => updateDraft({ hour: Math.min(23, Math.max(0, value || 0)) })}
                    />
                  </FormGroup>
                ) : null}
                <FormGroup label={i18n.t("pipeline.schedule.minute")}>
                  <NumericInput
                    fill
                    max={59}
                    min={0}
                    value={draft.minute}
                    onValueChange={(value) => updateDraft({ minute: Math.min(59, Math.max(0, value || 0)) })}
                  />
                </FormGroup>
                {draft.cadence === "weekly" ? (
                  <FormGroup label={i18n.t("pipeline.schedule.dayOfWeek")}>
                    <HTMLSelect
                      fill
                      value={draft.dayOfWeek}
                      onChange={(event) => updateDraft({ dayOfWeek: Number(event.target.value) })}
                    >
                      {weekdayMessageKeys.map((messageKey, day) => (
                        <option key={day} value={day}>{i18n.t(messageKey)}</option>
                      ))}
                    </HTMLSelect>
                  </FormGroup>
                ) : null}
                {draft.cadence === "monthly" ? (
                  <FormGroup label={i18n.t("pipeline.schedule.dayOfMonth")}>
                    <NumericInput
                      fill
                      max={28}
                      min={1}
                      value={draft.dayOfMonth}
                      onValueChange={(value) => updateDraft({ dayOfMonth: Math.min(28, Math.max(1, value || 1)) })}
                    />
                  </FormGroup>
                ) : null}
                <FormGroup className="pipeline-schedule-timezone" label={i18n.t("pipeline.schedule.timezone")}>
                  <InputGroup
                    fill
                    value={draft.timezone}
                    onChange={(event) => updateDraft({ timezone: event.target.value })}
                  />
                </FormGroup>
              </div>
            )}

            <Switch
              checked={draft.enabled}
              label={i18n.t("pipeline.schedule.enabled")}
              onChange={(event) => updateDraft({ enabled: event.currentTarget.checked })}
            />
            <div className="pipeline-schedule-editor-actions">
              <Button disabled={mutating} onClick={() => setEditing(null)}>
                {i18n.t("common.cancel")}
              </Button>
              <Button disabled={!canSave} intent="primary" loading={mutating} onClick={() => void save()}>
                {i18n.t("common.save")}
              </Button>
            </div>
          </section>
        ) : (
          <>
            <section className="pipeline-schedules-intro">
              <div>
                <strong>{i18n.t("pipeline.schedule.basicSchedules")}</strong>
                <p>{i18n.t("pipeline.schedule.description")}</p>
              </div>
              <Button
                disabled={!outputNodes.length}
                icon="add"
                intent="primary"
                onClick={startCreate}
                small
              >
                {i18n.t("pipeline.schedule.add")}
              </Button>
            </section>
            {loading ? (
              <div className="loading-state" role="status">{i18n.t("common.loading")}</div>
            ) : schedules.length ? (
              <div className="pipeline-schedule-list">
                {schedules.map((schedule) => {
                  const runtime = pipelineScheduleRuntimeSummary(schedule);
                  return (
                  <article key={schedule.scheduleId}>
                    <div className="pipeline-schedule-list-icon"><Icon icon="calendar" /></div>
                    <div>
                      <strong>{outputNameById.get(schedule.targetOutputId) ?? schedule.targetOutputName}</strong>
                      <small>{scheduleTriggerSummary(schedule, parentLabels, i18n)}</small>
                      <Tag intent={schedule.enabled ? "success" : "none"} minimal>
                        {schedule.enabled ? i18n.t("pipeline.schedule.active") : i18n.t("pipeline.schedule.paused")}
                      </Tag>
                      {runtime.nextRunAt ? (
                        <small className="pipeline-schedule-runtime">
                          {i18n.t("pipeline.schedule.nextRun", {
                            time: scheduleTimeLabel(runtime.nextRunAt, i18n.locale)
                          })}
                        </small>
                      ) : null}
                      {runtime.statusAt ? (
                        <small className={`pipeline-schedule-runtime is-${runtime.status}`}>
                          {i18n.t(
                            runtime.status === "succeeded"
                              ? "pipeline.schedule.lastRunSucceeded"
                              : "pipeline.schedule.lastRunFailed",
                            { time: scheduleTimeLabel(runtime.statusAt, i18n.locale) }
                          )}
                        </small>
                      ) : runtime.observedParentUpdateAt ? (
                        <small className="pipeline-schedule-runtime">
                          {i18n.t("pipeline.schedule.parentBaseline", {
                            time: scheduleTimeLabel(runtime.observedParentUpdateAt, i18n.locale)
                          })}
                        </small>
                      ) : runtime.observedLogicUpdateAt ? (
                        <small className="pipeline-schedule-runtime">
                          {i18n.t("pipeline.schedule.logicBaseline", {
                            time: scheduleTimeLabel(runtime.observedLogicUpdateAt, i18n.locale)
                          })}
                        </small>
                      ) : runtime.observedEventAt ? (
                        <small className="pipeline-schedule-runtime">
                          {i18n.t("pipeline.schedule.eventBaseline", {
                            time: scheduleTimeLabel(runtime.observedEventAt, i18n.locale)
                          })}
                        </small>
                      ) : runtime.observedTriggerAtByIndex ? (
                        <small className="pipeline-schedule-runtime">
                          {i18n.t("pipeline.schedule.compoundBaseline")}
                        </small>
                      ) : null}
                    </div>
                    <div className="pipeline-schedule-row-actions">
                      <Button icon="edit" minimal onClick={() => startEdit(schedule)} small />
                      <Button icon="trash" intent="danger" minimal onClick={() => void remove(schedule)} small />
                    </div>
                  </article>
                  );
                })}
              </div>
            ) : (
              <Callout icon="calendar" title={i18n.t("pipeline.schedule.emptyTitle")}>
                {i18n.t("pipeline.schedule.emptyDescription")}
              </Callout>
            )}
          </>
        )}
      </div>
    </aside>
  );
}
