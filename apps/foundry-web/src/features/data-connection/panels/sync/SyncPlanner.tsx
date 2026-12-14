import { useEffect, useRef, useState } from "react";
import { Button, Checkbox, HTMLSelect, Icon, InputGroup, Tag } from "@blueprintjs/core";
import type {
  DataConnectionSourceType,
  DataConnectionSourcePreviewResponse,
  DataConnectionSyncConfiguration,
  DataConnectionSyncScheduleOperationalPolicy,
  DataConnectionSyncScheduleRecord,
  DataConnectionSyncTimestampWithoutTimezoneMode,
  DataConnectionSyncTransactionType
} from "#shared/data-connection";
import { useI18n } from "../../../../i18n/context";
import { statusIntent } from "../../../../shared/utils";
import { dataConnectionText } from "../../i18n/dataConnectionI18n";
import {
  type SelectableKind,
  type Source,
  type Sync
} from "../../domain/dataConnectionModel";
import {
  syncScheduleDue,
  visibleDueScheduleIds,
  syncScheduleTimeLabel,
  syncRunnableBlocker,
  type SyncPlannerCounts
} from "../../domain/dataConnectionOperationsModel";
import { connectorTransactionTypeText } from "../source-live/sourceMirrorModeModel";
import { loadDataConnectionSyncPreview } from "../../shared/services/dataConnectionClient";

const SYNC_SCHEDULE_PRESET_INTERVALS = [
  15 * 60 * 1000,
  60 * 60 * 1000,
  6 * 60 * 60 * 1000,
  24 * 60 * 60 * 1000
] as const;

export function SyncPlanner(props: Parameters<typeof ProjectSyncPlanner>[0]) {
  return <ProjectSyncPlanner key={JSON.stringify(props.currentProjectId ?? null)} {...props} />;
}

function ProjectSyncPlanner({
  currentProjectId = null,
  isRunning,
  counts,
  planQuery,
  selectedSyncIds,
  sourceMap,
  sourceTypeMap,
  syncScheduleBySyncId,
  syncScheduleDrainPending,
  syncScheduleLoading,
  syncScheduleIntervalMs = 60 * 60 * 1000,
  syncScheduleIntervalMixed = false,
  syncSchedulePendingIds,
  visibleSyncs,
  onClearSelection,
  onClose,
  onDrainDueSchedules,
  onPlanQueryChange,
  onRunSelected,
  onRemoveSchedule,
  onScheduleSelected,
  onScheduleIntervalChange = () => undefined,
  onSaveSyncConfiguration,
  onSaveSchedulePolicy,
  onSetScheduleStatus,
  onSelectAll,
  onSelectRelated,
  onToggleSync
}: {
  currentProjectId?: string | null;
  counts: SyncPlannerCounts;
  isRunning: boolean;
  planQuery: string;
  selectedSyncIds: Set<string>;
  sourceMap: Map<string, Source>;
  sourceTypeMap?: ReadonlyMap<string, DataConnectionSourceType>;
  syncScheduleBySyncId: ReadonlyMap<string, DataConnectionSyncScheduleRecord>;
  syncScheduleDrainPending: boolean;
  syncScheduleLoading: boolean;
  syncScheduleIntervalMs?: number;
  syncScheduleIntervalMixed?: boolean;
  syncSchedulePendingIds: ReadonlySet<string>;
  visibleSyncs: Sync[];
  onClearSelection: () => void;
  onClose: () => void;
  onDrainDueSchedules: (scheduleIds: readonly string[]) => void;
  onPlanQueryChange: (query: string) => void;
  onRunSelected: () => void;
  onRemoveSchedule?: (schedule: DataConnectionSyncScheduleRecord) => void;
  onScheduleSelected: () => void;
  onScheduleIntervalChange?: (intervalMs: number) => void;
  onSaveSyncConfiguration?: (sync: Sync, configuration: DataConnectionSyncConfiguration) => Promise<void>;
  onSaveSchedulePolicy?: (
    schedule: DataConnectionSyncScheduleRecord,
    policy: DataConnectionSyncScheduleOperationalPolicy
  ) => Promise<void>;
  onSetScheduleStatus: (
    schedule: DataConnectionSyncScheduleRecord,
    status: "active" | "paused"
  ) => void;
  onSelectAll: () => void;
  onSelectRelated: (kind: SelectableKind, id: string) => void;
  onToggleSync: (sync: Sync) => void;
}) {
  const i18n = useI18n();
  const [bulkScheduleArmed, setBulkScheduleArmed] = useState(false);
  const [dueExecutionArmed, setDueExecutionArmed] = useState(false);
  const [removeScheduleArmedId, setRemoveScheduleArmedId] = useState<string | null>(null);
  const [syncPreviewById, setSyncPreviewById] = useState<Record<string, SyncPreviewState>>({});
  const previews = useRef(new Map<string, AbortController>());
  useEffect(() => {
    const requests = previews.current;
    return () => {
      requests.forEach((request) => request.abort());
      requests.clear();
    };
  }, []);
  const [customScheduleCadence, setCustomScheduleCadence] = useState(
    !syncScheduleIntervalMixed && !SYNC_SCHEDULE_PRESET_INTERVALS.includes(syncScheduleIntervalMs)
  );
  const selectedSyncSignature = JSON.stringify([[...selectedSyncIds].sort(), syncScheduleIntervalMs, syncScheduleIntervalMixed]);
  useEffect(() => {
    if (syncScheduleIntervalMixed) {
      setCustomScheduleCadence(false);
      return;
    }
    setCustomScheduleCadence(!SYNC_SCHEDULE_PRESET_INTERVALS.includes(syncScheduleIntervalMs));
  }, [syncScheduleIntervalMixed, syncScheduleIntervalMs]);
  useEffect(() => {
    setBulkScheduleArmed(false);
  }, [selectedSyncSignature]);
  const visibleScheduleCount = visibleSyncs.filter((sync) => syncScheduleBySyncId.has(sync.id)).length;
  const dueScheduleIds = visibleDueScheduleIds(visibleSyncs, syncScheduleBySyncId);
  const visibleDueCount = dueScheduleIds.length;
  const dueScheduleSignature = JSON.stringify([...dueScheduleIds].sort());
  useEffect(() => {
    setDueExecutionArmed(false);
  }, [dueScheduleSignature]);

  async function previewSync(sync: Sync) {
    previews.current.get(sync.id)?.abort();
    const controller = new AbortController();
    previews.current.set(sync.id, controller);
    setSyncPreviewById((current) => ({ ...current, [sync.id]: { status: "loading" } }));
    try {
      const preview = await loadDataConnectionSyncPreview({
        fieldNames: [],
        limit: 20,
        projectId: currentProjectId,
        signal: controller.signal,
        syncId: sync.id,
        transactionType: sync.transactionType
      });
      if (controller.signal.aborted) return;
      setSyncPreviewById((current) => ({ ...current, [sync.id]: { status: "ready", preview } }));
    } catch (error) {
      if (controller.signal.aborted) return;
      setSyncPreviewById((current) => ({
        ...current,
        [sync.id]: {
          status: "error",
          error: error instanceof Error ? error.message : String(error)
        }
      }));
    } finally {
      if (previews.current.get(sync.id) === controller) previews.current.delete(sync.id);
    }
  }

  return (
    <div className="dc-drawer" role="dialog" aria-label={i18n.t("dataConnection.configureSyncs")}>
      <div className="dc-drawer-header">
        <div>
          <strong>{i18n.t("dataConnection.configureSyncs")}</strong>
          <span>{i18n.t("dataConnection.syncPlanSubtitle")}</span>
        </div>
        <Button icon="cross" minimal onClick={onClose} title={i18n.t("dataConnection.closePlanner")} />
      </div>
      <div className="dc-plan-summary">
        <div><span>{i18n.t("dataConnection.planSelected")}</span><strong>{counts.selected}</strong></div>
        <div><span>{i18n.t("dataConnection.planRunnable")}</span><strong>{counts.runnable}</strong></div>
        <div><span>{i18n.t("dataConnection.planBlocked")}</span><strong>{counts.blocked}</strong></div>
      </div>
      <div className="dc-plan-schedule-summary">
        <div>
          <Icon icon="time" />
          <span>
            <strong>{i18n.t("dataConnection.planScheduled")}: {syncScheduleLoading ? i18n.status("loading") : visibleScheduleCount}</strong>
            <small>{i18n.t("dataConnection.syncScheduleBackendOwned")}</small>
          </span>
          {visibleDueCount > 0 ? <Tag minimal intent="warning">{i18n.t("dataConnection.planDue")}: {visibleDueCount}</Tag> : null}
        </div>
        <HTMLSelect
          aria-label={i18n.t("dataConnection.syncScheduleCadence")}
          disabled={isRunning || syncScheduleLoading}
          onChange={(event) => {
            if (event.currentTarget.value === "custom") {
              setCustomScheduleCadence(true);
              return;
            }
            setCustomScheduleCadence(false);
            onScheduleIntervalChange(Number(event.currentTarget.value));
          }}
          value={syncScheduleIntervalMixed ? "" : customScheduleCadence ? "custom" : syncScheduleIntervalMs}
        >
          {syncScheduleIntervalMixed ? (
            <option disabled value="">{i18n.t("dataConnection.syncScheduleMixedCadence")}</option>
          ) : null}
          <option value={15 * 60 * 1000}>{i18n.t("dataConnection.syncScheduleEvery15Minutes")}</option>
          <option value={60 * 60 * 1000}>{i18n.t("dataConnection.syncScheduleHourly")}</option>
          <option value={6 * 60 * 60 * 1000}>{i18n.t("dataConnection.syncScheduleEvery6Hours")}</option>
          <option value={24 * 60 * 60 * 1000}>{i18n.t("dataConnection.syncScheduleDaily")}</option>
          <option value="custom">{i18n.t("dataConnection.syncScheduleCustom")}</option>
        </HTMLSelect>
        {customScheduleCadence ? (
          <InputGroup
            aria-label={i18n.t("dataConnection.syncScheduleCustomMinutes")}
            disabled={isRunning || syncScheduleLoading}
            min={1}
            max={30 * 24 * 60}
            onChange={(event) => {
              const minutes = Number(event.currentTarget.value);
              if (!Number.isInteger(minutes) || minutes < 1 || minutes > 30 * 24 * 60) return;
              onScheduleIntervalChange(minutes * 60 * 1000);
            }}
            rightElement={<span className="dc-plan-schedule-custom-unit">{i18n.t("dataConnection.syncScheduleMinutes")}</span>}
            type="number"
            value={String(Math.max(1, Math.round(syncScheduleIntervalMs / 60_000)))}
          />
        ) : null}
        <Button
          disabled={isRunning || syncScheduleLoading || counts.selected === 0 || syncScheduleIntervalMixed}
          icon="time"
          intent={bulkScheduleArmed ? "warning" : "none"}
          loading={syncSchedulePendingIds.size > 0}
          onClick={() => {
            if (counts.selected > 1 && !bulkScheduleArmed) {
              setBulkScheduleArmed(true);
              return;
            }
            setBulkScheduleArmed(false);
            onScheduleSelected();
          }}
          small
          text={bulkScheduleArmed
            ? i18n.t("dataConnection.syncScheduleConfirmBulk", { count: counts.selected })
            : i18n.t("dataConnection.syncScheduleApplySelected")}
        />
        {syncScheduleIntervalMixed ? (
          <Tag minimal intent="warning">{i18n.t("dataConnection.syncScheduleChooseCadence")}</Tag>
        ) : null}
        <Button
          disabled={isRunning || syncScheduleLoading || visibleDueCount === 0}
          icon="play"
          intent={dueExecutionArmed ? "warning" : "none"}
          loading={syncScheduleDrainPending}
          onClick={() => {
            if (visibleDueCount > 1 && !dueExecutionArmed) {
              setDueExecutionArmed(true);
              return;
            }
            setDueExecutionArmed(false);
            onDrainDueSchedules(dueScheduleIds);
          }}
          small
          text={dueExecutionArmed
            ? i18n.t("dataConnection.syncScheduleConfirmRunDue", { count: visibleDueCount })
            : i18n.t("dataConnection.syncScheduleRunDue")}
        />
      </div>
      <div className="dc-plan-actions">
        <InputGroup
          leftIcon="search"
          onChange={(event) => onPlanQueryChange(event.currentTarget.value)}
          placeholder={i18n.t("dataConnection.searchSyncsPlaceholder")}
          rightElement={planQuery ? <Button icon="cross" minimal onClick={() => onPlanQueryChange("")} title={i18n.t("dataConnection.clearSearch")} /> : undefined}
          value={planQuery}
        />
        <Button icon="select" onClick={onSelectAll} small text={i18n.t("dataConnection.selectRunnable")} />
        <Button icon="disable" onClick={onClearSelection} small text={i18n.t("dataConnection.clearSelection")} />
      </div>
      <div className="dc-plan-list">
        {visibleSyncs.map((sync) => {
          const source = sourceMap.get(sync.sourceId);
          const blocker = syncRunnableBlocker(sync, source);
          const disabled = Boolean(blocker);
          const schedule = syncScheduleBySyncId.get(sync.id);
          return (
            <div className={disabled ? "dc-plan-row disabled" : "dc-plan-row"} key={sync.id}>
              <Checkbox
                aria-label={dataConnectionText(i18n, sync.name)}
                checked={selectedSyncIds.has(sync.id)}
                disabled={disabled}
                onChange={() => onToggleSync(sync)}
              />
              <Icon icon="flow-linear" />
              <span>
                <strong>{dataConnectionText(i18n, sync.name)}</strong>
                <small>{dataConnectionText(i18n, source?.name ?? sync.sourceId)} - {connectorTransactionTypeText(i18n, source?.kind ?? "", sync.transactionType)} - {dataConnectionText(i18n, sync.mode)} - {dataConnectionText(i18n, sync.schedule)}</small>
              </span>
              <Tag minimal intent={statusIntent(sync.status)}>{i18n.status(sync.status)}</Tag>
              <SyncScheduleTag i18n={i18n} schedule={schedule} />
              <div className="dc-plan-row-actions">
                {schedule ? (
                  <>
                    <Button
                      aria-label={syncScheduleActionLabel(schedule, i18n)}
                      disabled={syncSchedulePendingIds.has(sync.id)}
                      icon={schedule.status === "active" ? "pause" : schedule.status === "paused" ? "play" : "refresh"}
                      minimal
                      onClick={() => onSetScheduleStatus(schedule, schedule.status === "active" ? "paused" : "active")}
                      small
                      title={syncScheduleActionLabel(schedule, i18n)}
                    />
                    <Button
                      aria-label={i18n.t(removeScheduleArmedId === schedule.scheduleId
                        ? "dataConnection.syncScheduleConfirmRemove"
                        : "dataConnection.syncScheduleRemove")}
                      disabled={syncSchedulePendingIds.has(sync.id)}
                      icon="trash"
                      intent={removeScheduleArmedId === schedule.scheduleId ? "danger" : "none"}
                      minimal
                      onClick={() => {
                        if (removeScheduleArmedId !== schedule.scheduleId) {
                          setRemoveScheduleArmedId(schedule.scheduleId);
                          return;
                        }
                        setRemoveScheduleArmedId(null);
                        onRemoveSchedule?.(schedule);
                      }}
                      small
                      title={i18n.t(removeScheduleArmedId === schedule.scheduleId
                        ? "dataConnection.syncScheduleConfirmRemove"
                        : "dataConnection.syncScheduleRemove")}
                    />
                  </>
                ) : null}
                <Button
                  aria-label={i18n.t("dataConnection.syncPreviewButton")}
                  disabled={isRunning}
                  icon="eye-open"
                  loading={syncPreviewById[sync.id]?.status === "loading"}
                  minimal
                  onClick={() => void previewSync(sync)}
                  small
                  title={i18n.t("dataConnection.syncPreviewButton")}
                />
                <Button icon="arrow-right" minimal onClick={() => onSelectRelated("sync", sync.id)} small title={i18n.t("dataConnection.inspectSync")} />
              </div>
              <SyncScheduleDetail i18n={i18n} pending={syncSchedulePendingIds.has(sync.id)} schedule={schedule} />
              <SyncPreviewDetail i18n={i18n} state={syncPreviewById[sync.id]} />
              <SyncSchedulePolicyDetail
                disabled={isRunning || syncSchedulePendingIds.has(sync.id)}
                i18n={i18n}
                onSave={onSaveSchedulePolicy}
                schedule={schedule}
              />
              <SyncContractDetail
                disabled={isRunning}
                i18n={i18n}
                onSave={onSaveSyncConfiguration}
                sourceKind={source?.kind ?? ""}
                sync={sync}
                transactionTypes={syncContractTransactionTypes(sourceTypeMap?.get(source?.kind ?? ""))}
              />
              {blocker ? <small className="dc-plan-blocker">{dataConnectionText(i18n, blocker)}</small> : null}
            </div>
          );
        })}
        {!visibleSyncs.length ? <div className="dc-browser-empty">{i18n.t("dataConnection.noMatches")}</div> : null}
      </div>
      <div className="dc-drawer-footer">
        <Button disabled={isRunning || counts.selected === 0} icon="play" intent="primary" loading={isRunning} onClick={onRunSelected} text={i18n.t("dataConnection.runSelectedSyncs")} />
        <Button disabled={isRunning} onClick={onClose} text={i18n.t("dataConnection.closePlanner")} />
      </div>
    </div>
  );
}

type SyncPreviewState =
  | { status: "loading" }
  | { status: "ready"; preview: DataConnectionSourcePreviewResponse }
  | { status: "error"; error: string };

function SyncPreviewDetail({
  i18n,
  state
}: {
  i18n: ReturnType<typeof useI18n>;
  state?: SyncPreviewState;
}) {
  if (!state) return null;
  if (state.status === "loading") {
    return <small className="dc-plan-sync-preview" role="status">{i18n.t("dataConnection.syncPreviewLoading")}</small>;
  }
  if (state.status === "error") {
    return <small className="dc-plan-sync-preview error" role="alert">{i18n.t("dataConnection.syncPreviewError", { error: state.error })}</small>;
  }
  const preview = state.preview;
  return (
    <div className="dc-plan-sync-preview">
      <small>
        {i18n.t("dataConnection.syncPreviewRows", { count: preview.rowCount })}
        {preview.provenance.snapshotId ? ` - ${preview.provenance.snapshotId}` : ""}
      </small>
      {preview.rows.length ? (
        <div className="dc-plan-sync-preview-table">
          <table>
            <thead>
              <tr>{preview.fields.map((field) => <th key={field.name}>{field.name}</th>)}</tr>
            </thead>
            <tbody>
              {preview.rows.map((row, rowIndex) => (
                <tr key={`${rowIndex}-${row.join("\u0000")}`}>
                  {row.map((value, columnIndex) => <td key={`${columnIndex}-${value}`}>{value}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <small className="muted">{i18n.t("dataConnection.syncPreviewNoSnapshot")}</small>
      )}
    </div>
  );
}

function SyncScheduleTag({
  i18n,
  schedule
}: {
  i18n: ReturnType<typeof useI18n>;
  schedule?: DataConnectionSyncScheduleRecord;
}) {
  if (!schedule) return <Tag className="dc-plan-schedule-tag" minimal>{i18n.t("dataConnection.syncScheduleNoSchedule")}</Tag>;
  const due = syncScheduleDue(schedule);
  const retryScheduled = schedule.status === "active" && schedule.lastStatus === "blocked";
  return (
    <Tag className="dc-plan-schedule-tag" minimal intent={schedule.status === "blocked" ? "danger" : retryScheduled || due ? "warning" : "success"}>
      {retryScheduled
        ? i18n.t("dataConnection.syncScheduleRetryScheduled")
        : due ? i18n.t("dataConnection.syncScheduleDueNow") : syncScheduleStatusLabel(schedule, i18n)}
    </Tag>
  );
}

function SyncScheduleDetail({
  i18n,
  pending,
  schedule
}: {
  i18n: ReturnType<typeof useI18n>;
  pending: boolean;
  schedule?: DataConnectionSyncScheduleRecord;
}) {
  if (pending) {
    return <small className="dc-plan-schedule-detail">{i18n.status("loading")}</small>;
  }
  if (!schedule) {
    return <small className="dc-plan-schedule-detail muted">{i18n.t("dataConnection.syncScheduleNoSchedule")}</small>;
  }
  const next = schedule.status === "active" ? syncScheduleTimeLabel(schedule.nextRunAt, i18n.locale) : "";
  const last = syncScheduleTimeLabel(schedule.lastRunAt, i18n.locale);
  const lastResult = schedule.lastStatus ? i18n.status(schedule.lastStatus) : "";
  const diagnostic = schedule.diagnostics[0] ? dataConnectionText(i18n, schedule.diagnostics[0]) : "";
  const forceBuild = schedule.forceBuild === false
    ? i18n.t("dataConnection.syncScheduleForceBuildRequired")
    : i18n.t("dataConnection.syncScheduleForceBuildEnabled");
  return (
    <small className="dc-plan-schedule-detail">
      {syncScheduleFrequencyLabel(schedule, i18n)}
      {` - ${forceBuild}`}
      {next ? ` - ${i18n.t("dataConnection.syncScheduleNextRun", { time: next })}` : ""}
      {last ? ` - ${i18n.t("dataConnection.syncScheduleLastRun", { time: last })}` : ""}
      {lastResult ? ` - ${i18n.t("dataConnection.syncScheduleLastResult", { status: lastResult })}` : ""}
      {diagnostic ? ` - ${diagnostic}` : ""}
    </small>
  );
}

type SyncSchedulePolicyDraft = {
  ingestionSemantics: DataConnectionSyncScheduleOperationalPolicy["ingestionSemantics"];
  eventTimeMode: DataConnectionSyncScheduleOperationalPolicy["eventTime"]["mode"];
  eventTimeField: string;
  maxLatenessSeconds: string;
  maxDataAgeSeconds: string;
  upstreamSlaVerified: boolean;
  upstreamSlaEvidence: string;
  maxConnectorCalls: string;
  maxWallClockSeconds: string;
  maxConsecutiveFailures: string;
  initialBackoffSeconds: string;
  maxBackoffSeconds: string;
};

function SyncSchedulePolicyDetail({
  disabled,
  i18n,
  onSave,
  schedule
}: {
  disabled: boolean;
  i18n: ReturnType<typeof useI18n>;
  onSave?: (
    schedule: DataConnectionSyncScheduleRecord,
    policy: DataConnectionSyncScheduleOperationalPolicy
  ) => Promise<void>;
  schedule?: DataConnectionSyncScheduleRecord;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<SyncSchedulePolicyDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!editing && schedule) setDraft(syncSchedulePolicyDraft(schedule));
  }, [editing, schedule]);

  if (!schedule) return null;
  const policy = schedule.operationalPolicy;
  const summary = policy
    ? i18n.t("dataConnection.syncSchedulePolicySummary", {
        ingestion: syncSchedulePolicyIngestionLabel(i18n, policy.ingestionSemantics),
        freshness: policy.freshnessObjective.maxDataAgeSeconds,
        failures: policy.failurePolicy.maxConsecutiveFailures
      })
    : i18n.t("dataConnection.syncSchedulePolicyMissing");

  async function savePolicy() {
    if (!onSave || !draft || !schedule) return;
    const currentSchedule = schedule;
    const result = syncSchedulePolicyFromDraft(draft, currentSchedule);
    if ("error" in result) {
      setError(i18n.t(result.error));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave(currentSchedule, result.policy);
      setEditing(false);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : String(saveError));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="dc-plan-schedule-policy">
      <div className={policy ? "" : "muted"}>
        <small>
          {i18n.t("dataConnection.syncSchedulePolicyLabel")}: {summary}
          {policy?.retention ? ` - ${i18n.t("dataConnection.syncScheduleRetentionApprovalOnly")}` : ""}
        </small>
        {onSave ? (
          <Button
            disabled={disabled || saving}
            loading={saving}
            minimal
            onClick={() => {
              setError(null);
              setDraft(syncSchedulePolicyDraft(schedule));
              setEditing((current) => !current);
            }}
            small
            text={editing
              ? i18n.t("dataConnection.syncSchedulePolicyCancel")
              : policy
                ? i18n.t("dataConnection.syncSchedulePolicyEdit")
                : i18n.t("dataConnection.syncSchedulePolicyConfigure")}
          />
        ) : null}
      </div>
      {editing && draft ? (
        <div className="dc-plan-contract-editor dc-plan-schedule-policy-editor">
          <label>
            <span>{i18n.t("dataConnection.syncSchedulePolicyIngestion")}</span>
            <HTMLSelect
              aria-label={i18n.t("dataConnection.syncSchedulePolicyIngestion")}
              disabled={saving}
              onChange={(event) => setDraft((current) => current ? {
                ...current,
                ingestionSemantics: event.currentTarget.value as SyncSchedulePolicyDraft["ingestionSemantics"]
              } : current)}
              value={draft.ingestionSemantics}
            >
              {schedulePolicyIngestionOptions(schedule).map((option) => (
                <option key={option} value={option}>{syncSchedulePolicyIngestionLabel(i18n, option)}</option>
              ))}
            </HTMLSelect>
          </label>
          <label>
            <span>{i18n.t("dataConnection.syncSchedulePolicyEventTime")}</span>
            <HTMLSelect
              aria-label={i18n.t("dataConnection.syncSchedulePolicyEventTime")}
              disabled={saving}
              onChange={(event) => setDraft((current) => current ? {
                ...current,
                eventTimeMode: event.currentTarget.value as SyncSchedulePolicyDraft["eventTimeMode"]
              } : current)}
              value={draft.eventTimeMode}
            >
              <option value="processing_time">processing_time</option>
              <option value="source_event_time">source_event_time</option>
            </HTMLSelect>
          </label>
          {draft.eventTimeMode === "source_event_time" ? (
            <>
              <label>
                <span>{i18n.t("dataConnection.syncSchedulePolicyEventField")}</span>
                <InputGroup
                  disabled={saving}
                  onChange={(event) => setDraft((current) => current ? ({ ...current, eventTimeField: event.currentTarget.value }) : current)}
                  value={draft.eventTimeField}
                />
              </label>
              <label>
                <span>{i18n.t("dataConnection.syncSchedulePolicyMaxLateness")}</span>
                <InputGroup
                  disabled={saving}
                  onChange={(event) => setDraft((current) => current ? ({ ...current, maxLatenessSeconds: event.currentTarget.value }) : current)}
                  type="number"
                  value={draft.maxLatenessSeconds}
                />
              </label>
            </>
          ) : null}
          <label>
            <span>{i18n.t("dataConnection.syncSchedulePolicyFreshness")}</span>
            <InputGroup
              disabled={saving}
              onChange={(event) => setDraft((current) => current ? ({ ...current, maxDataAgeSeconds: event.currentTarget.value }) : current)}
              type="number"
              value={draft.maxDataAgeSeconds}
            />
          </label>
          <Checkbox
            checked={draft.upstreamSlaVerified}
            disabled={saving}
            label={i18n.t("dataConnection.syncSchedulePolicyUpstreamSla")}
            onChange={() => setDraft((current) => current ? ({ ...current, upstreamSlaVerified: !current.upstreamSlaVerified }) : current)}
          />
          {draft.upstreamSlaVerified ? (
            <label>
              <span>{i18n.t("dataConnection.syncSchedulePolicySlaEvidence")}</span>
              <InputGroup
                disabled={saving}
                onChange={(event) => setDraft((current) => current ? ({ ...current, upstreamSlaEvidence: event.currentTarget.value }) : current)}
                value={draft.upstreamSlaEvidence}
              />
            </label>
          ) : null}
          <label>
            <span>{i18n.t("dataConnection.syncSchedulePolicyConnectorCalls")}</span>
            <InputGroup
              disabled={saving}
              onChange={(event) => setDraft((current) => current ? ({ ...current, maxConnectorCalls: event.currentTarget.value }) : current)}
              type="number"
              value={draft.maxConnectorCalls}
            />
          </label>
          <label>
            <span>{i18n.t("dataConnection.syncSchedulePolicyWallClock")}</span>
            <InputGroup
              disabled={saving}
              onChange={(event) => setDraft((current) => current ? ({ ...current, maxWallClockSeconds: event.currentTarget.value }) : current)}
              type="number"
              value={draft.maxWallClockSeconds}
            />
          </label>
          <label>
            <span>{i18n.t("dataConnection.syncSchedulePolicyMaxFailures")}</span>
            <InputGroup
              disabled={saving}
              onChange={(event) => setDraft((current) => current ? ({ ...current, maxConsecutiveFailures: event.currentTarget.value }) : current)}
              type="number"
              value={draft.maxConsecutiveFailures}
            />
          </label>
          <label>
            <span>{i18n.t("dataConnection.syncSchedulePolicyInitialBackoff")}</span>
            <InputGroup
              disabled={saving}
              onChange={(event) => setDraft((current) => current ? ({ ...current, initialBackoffSeconds: event.currentTarget.value }) : current)}
              type="number"
              value={draft.initialBackoffSeconds}
            />
          </label>
          <label>
            <span>{i18n.t("dataConnection.syncSchedulePolicyMaxBackoff")}</span>
            <InputGroup
              disabled={saving}
              onChange={(event) => setDraft((current) => current ? ({ ...current, maxBackoffSeconds: event.currentTarget.value }) : current)}
              type="number"
              value={draft.maxBackoffSeconds}
            />
          </label>
          {error ? <small className="dc-plan-contract-error" role="alert">{error}</small> : null}
          <Button
            disabled={saving}
            intent="primary"
            loading={saving}
            onClick={() => void savePolicy()}
            small
            text={i18n.t("dataConnection.syncSchedulePolicySave")}
          />
        </div>
      ) : null}
    </div>
  );
}

function syncSchedulePolicyDraft(schedule: DataConnectionSyncScheduleRecord): SyncSchedulePolicyDraft {
  const policy = schedule.operationalPolicy ?? defaultSyncSchedulePolicy(schedule);
  const eventTime = policy.eventTime;
  return {
    ingestionSemantics: policy.ingestionSemantics,
    eventTimeMode: eventTime.mode,
    eventTimeField: eventTime.mode === "source_event_time" ? eventTime.field : "",
    maxLatenessSeconds: eventTime.mode === "source_event_time" ? String(eventTime.maxLatenessSeconds) : "0",
    maxDataAgeSeconds: String(policy.freshnessObjective.maxDataAgeSeconds),
    upstreamSlaVerified: policy.freshnessObjective.upstreamSlaVerified,
    upstreamSlaEvidence: policy.freshnessObjective.upstreamSlaEvidence ?? "",
    maxConnectorCalls: String(policy.executionBudget.maxConnectorCalls),
    maxWallClockSeconds: String(Math.trunc(policy.executionBudget.maxWallClockMs / 1000)),
    maxConsecutiveFailures: String(policy.failurePolicy.maxConsecutiveFailures),
    initialBackoffSeconds: String(Math.trunc(policy.failurePolicy.initialBackoffMs / 1000)),
    maxBackoffSeconds: String(Math.trunc(policy.failurePolicy.maxBackoffMs / 1000))
  };
}

function defaultSyncSchedulePolicy(schedule: DataConnectionSyncScheduleRecord): DataConnectionSyncScheduleOperationalPolicy {
  const transactionType = schedule.transactionType;
  const ingestionSemantics = transactionType === "snapshot"
    ? "snapshot_polling"
    : transactionType === "update"
      ? "change_data_capture"
      : "incremental_polling";
  return {
    ingestionSemantics,
    eventTime: { mode: "processing_time" },
    freshnessObjective: {
      kind: "internal_slo",
      maxDataAgeSeconds: Math.max(60, Math.ceil(schedule.intervalMs / 1000) * 2),
      upstreamSlaVerified: false
    },
    executionBudget: {
      maxConnectorCalls: 1000,
      maxWallClockMs: 15 * 60 * 1000
    },
    failurePolicy: {
      maxConsecutiveFailures: 3,
      initialBackoffMs: 30 * 1000,
      maxBackoffMs: 15 * 60 * 1000
    },
    ...(schedule.operationalPolicy?.retention ? { retention: schedule.operationalPolicy.retention } : {})
  };
}

function schedulePolicyIngestionOptions(schedule: DataConnectionSyncScheduleRecord): Array<SyncSchedulePolicyDraft["ingestionSemantics"]> {
  if (schedule.transactionType === "snapshot") return ["snapshot_polling"];
  if (schedule.transactionType === "update") return ["change_data_capture", "incremental_polling"];
  return ["incremental_polling", "change_data_capture"];
}

function syncSchedulePolicyIngestionLabel(
  i18n: ReturnType<typeof useI18n>,
  value: SyncSchedulePolicyDraft["ingestionSemantics"]
): string {
  if (value === "snapshot_polling") return i18n.t("dataConnection.syncSchedulePolicySnapshotPolling");
  if (value === "change_data_capture") return i18n.t("dataConnection.syncSchedulePolicyChangeDataCapture");
  return i18n.t("dataConnection.syncSchedulePolicyIncrementalPolling");
}

function syncSchedulePolicyFromDraft(
  draft: SyncSchedulePolicyDraft,
  schedule: DataConnectionSyncScheduleRecord
): { policy: DataConnectionSyncScheduleOperationalPolicy } | {
  error:
    | "dataConnection.syncSchedulePolicyInvalidNumber"
    | "dataConnection.syncSchedulePolicyEventFieldRequired"
    | "dataConnection.syncSchedulePolicyFreshnessTooLow"
    | "dataConnection.syncSchedulePolicyEvidenceRequired"
    | "dataConnection.syncSchedulePolicyBackoffOrder"
} {
  const parsePositiveInteger = (value: string) => {
    const parsed = Number(value.trim());
    return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
  };
  const maxLatenessSeconds = Number(draft.maxLatenessSeconds.trim());
  const maxDataAgeSeconds = parsePositiveInteger(draft.maxDataAgeSeconds);
  const maxConnectorCalls = parsePositiveInteger(draft.maxConnectorCalls);
  const maxWallClockSeconds = parsePositiveInteger(draft.maxWallClockSeconds);
  const maxConsecutiveFailures = parsePositiveInteger(draft.maxConsecutiveFailures);
  const initialBackoffSeconds = parsePositiveInteger(draft.initialBackoffSeconds);
  const maxBackoffSeconds = parsePositiveInteger(draft.maxBackoffSeconds);
  if (
    !maxDataAgeSeconds
    || !maxConnectorCalls
    || !maxWallClockSeconds
    || !maxConsecutiveFailures
    || !initialBackoffSeconds
    || !maxBackoffSeconds
    || !Number.isInteger(maxLatenessSeconds)
    || maxLatenessSeconds < 0
  ) return { error: "dataConnection.syncSchedulePolicyInvalidNumber" };
  if (draft.eventTimeMode === "source_event_time" && !draft.eventTimeField.trim()) {
    return { error: "dataConnection.syncSchedulePolicyEventFieldRequired" };
  }
  if (maxDataAgeSeconds < Math.ceil(schedule.intervalMs / 1000)) {
    return { error: "dataConnection.syncSchedulePolicyFreshnessTooLow" };
  }
  if (draft.upstreamSlaVerified && !draft.upstreamSlaEvidence.trim()) {
    return { error: "dataConnection.syncSchedulePolicyEvidenceRequired" };
  }
  if (maxBackoffSeconds < initialBackoffSeconds) {
    return { error: "dataConnection.syncSchedulePolicyBackoffOrder" };
  }
  return {
    policy: {
      ingestionSemantics: draft.ingestionSemantics,
      eventTime: draft.eventTimeMode === "processing_time"
        ? { mode: "processing_time" }
        : {
            mode: "source_event_time",
            field: draft.eventTimeField.trim(),
            maxLatenessSeconds
          },
      freshnessObjective: {
        kind: "internal_slo",
        maxDataAgeSeconds,
        upstreamSlaVerified: draft.upstreamSlaVerified,
        ...(draft.upstreamSlaEvidence.trim() ? { upstreamSlaEvidence: draft.upstreamSlaEvidence.trim() } : {})
      },
      executionBudget: {
        maxConnectorCalls,
        maxWallClockMs: maxWallClockSeconds * 1000
      },
      failurePolicy: {
        maxConsecutiveFailures,
        initialBackoffMs: initialBackoffSeconds * 1000,
        maxBackoffMs: maxBackoffSeconds * 1000
      },
      ...(schedule.operationalPolicy?.retention ? { retention: schedule.operationalPolicy.retention } : {})
    }
  };
}

type SyncContractDraft = {
  allowSchemaChanges: boolean;
  maximumDurationSeconds: string;
  timestampMode: DataConnectionSyncTimestampWithoutTimezoneMode | "";
  timezone: string;
  transactionType: DataConnectionSyncTransactionType;
};

const SYNC_CONTRACT_TRANSACTION_TYPES: DataConnectionSyncTransactionType[] = ["snapshot", "append", "update"];

function syncContractTransactionTypes(sourceType?: DataConnectionSourceType): DataConnectionSyncTransactionType[] {
  const advertised = sourceType?.capabilityContracts
    ?.filter((contract) => contract.kind === "batch_sync" || contract.kind === "cdc_sync" || contract.kind === "iceberg_sync")
    .flatMap((contract) => contract.transactionTypes ?? []);
  const supported = Array.from(new Set(advertised ?? []));
  if (!supported.length) return [...SYNC_CONTRACT_TRANSACTION_TYPES];
  return SYNC_CONTRACT_TRANSACTION_TYPES.filter((transactionType) => supported.includes(transactionType));
}

function syncContractDraft(sync: Sync, transactionTypes: DataConnectionSyncTransactionType[] = SYNC_CONTRACT_TRANSACTION_TYPES): SyncContractDraft {
  const configuration = sync.configuration;
  const configuredTransactionType = configuration?.transactionType ?? sync.transactionType;
  return {
    allowSchemaChanges: configuration?.allowSchemaChanges ?? false,
    maximumDurationSeconds: configuration?.maximumDurationMs
      ? String(configuration.maximumDurationMs / 1000)
      : "",
    timestampMode: configuration?.timestampWithoutTimezone?.mode ?? "",
    timezone: configuration?.timestampWithoutTimezone?.timezone ?? "",
    transactionType: configuredTransactionType && transactionTypes.includes(configuredTransactionType)
      ? configuredTransactionType
      : transactionTypes[0] ?? "snapshot"
  };
}

function syncContractConfigurationFromDraft(
  draft: SyncContractDraft
): { configuration: DataConnectionSyncConfiguration } | { error: "dataConnection.syncContractInvalidDuration" | "dataConnection.syncContractTimezoneRequired" } {
  const durationText = draft.maximumDurationSeconds.trim();
  let maximumDurationMs: number | undefined;
  if (durationText) {
    const seconds = Number(durationText);
    maximumDurationMs = Math.trunc(seconds * 1000);
    if (!Number.isFinite(seconds) || seconds <= 0 || maximumDurationMs <= 0) {
      return { error: "dataConnection.syncContractInvalidDuration" };
    }
  }
  const timezone = draft.timezone.trim();
  if (draft.timestampMode === "timestamp" && !timezone) {
    return { error: "dataConnection.syncContractTimezoneRequired" };
  }
  return {
    configuration: {
      version: 1,
      transactionType: draft.transactionType,
      allowSchemaChanges: draft.allowSchemaChanges,
      ...(maximumDurationMs !== undefined ? { maximumDurationMs } : {}),
      ...(draft.timestampMode
        ? {
            timestampWithoutTimezone: {
              mode: draft.timestampMode,
              ...(timezone ? { timezone } : {})
            }
          }
        : {})
    }
  };
}

function SyncContractDetail({
  disabled = false,
  i18n,
  onSave,
  sourceKind,
  sync,
  transactionTypes
}: {
  disabled?: boolean;
  i18n: ReturnType<typeof useI18n>;
  onSave?: (sync: Sync, configuration: DataConnectionSyncConfiguration) => Promise<void>;
  sourceKind: string;
  sync: Sync;
  transactionTypes: DataConnectionSyncTransactionType[];
}) {
  const configuration = sync.configuration;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<SyncContractDraft>(() => syncContractDraft(sync, transactionTypes));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!editing) setDraft(syncContractDraft(sync, transactionTypes));
  }, [editing, sync.configuration, sync.id, sync.transactionType, transactionTypes]);

  const timestampMode = configuration?.timestampWithoutTimezone
    ? configuration.timestampWithoutTimezone.timezone
      ? i18n.t("dataConnection.syncContractTimestampWithTimezone", {
        mode: configuration.timestampWithoutTimezone.mode,
        timezone: configuration.timestampWithoutTimezone.timezone
      })
      : configuration.timestampWithoutTimezone.mode
    : i18n.t("dataConnection.syncContractTimestampNotConfigured");

  async function saveConfiguration() {
    if (!onSave) return;
    const result = syncContractConfigurationFromDraft(draft);
    if ("error" in result) {
      setError(i18n.t(result.error));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave(sync, result.configuration);
      setEditing(false);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : String(saveError));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="dc-plan-contract-detail">
      <div className={configuration ? "" : "muted"}>
        <small>
          {configuration
            ? `${i18n.t("dataConnection.syncContractPersisted")} - ${i18n.t("dataConnection.syncContractDetails", {
              transaction: connectorTransactionTypeText(i18n, sourceKind, configuration.transactionType),
              duration: syncContractDurationLabel(i18n, configuration.maximumDurationMs),
              schemaChanges: i18n.t(configuration.allowSchemaChanges
                ? "dataConnection.syncContractSchemaAllowed"
                : "dataConnection.syncContractSchemaBlocked"),
              timestampMode
            })}`
            : i18n.t("dataConnection.syncContractMissing")}
        </small>
        {onSave ? (
          <Button
            disabled={disabled || saving}
            loading={saving}
            minimal
            onClick={() => {
              setError(null);
              setEditing((current) => !current);
            }}
            small
            text={editing
              ? i18n.t("dataConnection.syncContractCancel")
              : configuration
                ? i18n.t("dataConnection.syncContractEdit")
                : i18n.t("dataConnection.syncContractConfigure")}
          />
        ) : null}
      </div>
      {editing && onSave ? (
        <div className="dc-plan-contract-editor">
          <label>
            <span>{i18n.t("dataConnection.syncContractTransactionType")}</span>
            <HTMLSelect
              aria-label={i18n.t("dataConnection.syncContractTransactionType")}
              disabled={saving}
              onChange={(event) => setDraft((current) => ({
                ...current,
                transactionType: event.currentTarget.value as DataConnectionSyncTransactionType
              }))}
              value={draft.transactionType}
            >
              {transactionTypes.map((transactionType) => (
                <option key={transactionType} value={transactionType}>
                  {connectorTransactionTypeText(i18n, sourceKind, transactionType)}
                </option>
              ))}
            </HTMLSelect>
          </label>
          <label>
            <span>{i18n.t("dataConnection.syncContractMaximumDuration")}</span>
            <InputGroup
              disabled={saving}
              onChange={(event) => setDraft((current) => ({
                ...current,
                maximumDurationSeconds: event.currentTarget.value
              }))}
              type="number"
              value={draft.maximumDurationSeconds}
            />
          </label>
          <Checkbox
            checked={draft.allowSchemaChanges}
            disabled={saving}
            label={i18n.t("dataConnection.syncContractAllowSchemaChanges")}
            onChange={() => setDraft((current) => ({
              ...current,
              allowSchemaChanges: !current.allowSchemaChanges
            }))}
          />
          <label>
            <span>{i18n.t("dataConnection.syncContractTimestampMode")}</span>
            <HTMLSelect
              aria-label={i18n.t("dataConnection.syncContractTimestampMode")}
              disabled={saving}
              onChange={(event) => setDraft((current) => ({
                ...current,
                timestampMode: event.currentTarget.value as SyncContractDraft["timestampMode"]
              }))}
              value={draft.timestampMode}
            >
              <option value="">{i18n.t("dataConnection.syncContractTimestampNotConfigured")}</option>
              <option value="string">STRING</option>
              <option value="timestamp">TIMESTAMP</option>
              <option value="long">LONG</option>
            </HTMLSelect>
          </label>
          {draft.timestampMode ? (
            <label>
              <span>{i18n.t("dataConnection.syncContractTimezone")}</span>
              <InputGroup
                disabled={saving}
                onChange={(event) => setDraft((current) => ({
                  ...current,
                  timezone: event.currentTarget.value
                }))}
                placeholder="UTC"
                value={draft.timezone}
              />
            </label>
          ) : null}
          {error ? <small className="dc-plan-contract-error" role="alert">{error}</small> : null}
          <Button
            disabled={saving}
            intent="primary"
            loading={saving}
            onClick={() => void saveConfiguration()}
            small
            text={i18n.t("dataConnection.syncContractSave")}
          />
        </div>
      ) : null}
    </div>
  );
}

function syncContractDurationLabel(i18n: ReturnType<typeof useI18n>, durationMs?: number): string {
  if (!durationMs || !Number.isFinite(durationMs) || durationMs <= 0) {
    return i18n.t("dataConnection.syncContractDurationNotSpecified");
  }
  const durationSeconds = durationMs / 1000;
  if (durationSeconds >= 60 && durationSeconds % 60 === 0) {
    return i18n.t("dataConnection.syncContractDurationMinutes", { count: durationSeconds / 60 });
  }
  return i18n.t("dataConnection.syncContractDurationSeconds", { count: durationSeconds });
}

function syncScheduleActionLabel(
  schedule: DataConnectionSyncScheduleRecord,
  i18n: ReturnType<typeof useI18n>
): string {
  if (schedule.status === "blocked") return i18n.t("dataConnection.syncScheduleRecheck");
  return i18n.t(schedule.status === "paused" ? "dataConnection.syncScheduleResume" : "dataConnection.syncSchedulePause");
}

function syncScheduleStatusLabel(
  schedule: DataConnectionSyncScheduleRecord,
  i18n: ReturnType<typeof useI18n>
): string {
  if (schedule.status === "active") return i18n.t("dataConnection.syncScheduleStatusActive");
  if (schedule.status === "paused") return i18n.t("dataConnection.syncScheduleStatusPaused");
  return i18n.status(schedule.status);
}

function syncScheduleFrequencyLabel(
  schedule: DataConnectionSyncScheduleRecord,
  i18n: ReturnType<typeof useI18n>
): string {
  if (schedule.intervalMs === 15 * 60 * 1000) return i18n.t("dataConnection.syncScheduleEvery15Minutes");
  if (schedule.intervalMs === 60 * 60 * 1000) return i18n.t("dataConnection.syncScheduleHourly");
  if (schedule.intervalMs === 6 * 60 * 60 * 1000) return i18n.t("dataConnection.syncScheduleEvery6Hours");
  if (schedule.intervalMs === 24 * 60 * 60 * 1000) return i18n.t("dataConnection.syncScheduleDaily");
  return dataConnectionText(i18n, schedule.schedule);
}

