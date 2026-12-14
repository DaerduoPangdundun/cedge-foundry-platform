import type {
  DataConnectionConnectorPlanSyncResponse,
  DataConnectionConnectorSyncPlan,
  DataConnectionOperationRecord,
  DataConnectionOperationType,
  DataConnectionSyncScheduleDrainResponse,
  DataConnectionSyncScheduleRecord
} from "#shared/data-connection";
import type { I18nApi } from "../../../i18n";
import type { DataConnectionSyncRunRecord } from "../../../shared/types";
import type { OperationRecord, Source, Sync } from "./dataConnectionModel";
import { customerFacingConnectionText } from "../source-creation/domain/sourceCreationModel";

export const operationLogLimit = 30;
export const initialOperationLogLimit = 8;

export type OperationRecordPayload = Omit<OperationRecord, "id" | "createdAt">;

export type OperationLogEntry = {
  createdAt: string;
  record: OperationRecord;
};

export type SyncPlannerCounts = {
  selected: number;
  runnable: number;
  blocked: number;
  total: number;
  visible: number;
};

export type SyncPlannerViewState = {
  counts: SyncPlannerCounts;
  visibleSyncs: Sync[];
};

export type DataConnectionSyncRunProgressStage = "planning" | "running";

export type DataConnectionSyncRunProgress = {
  stage: DataConnectionSyncRunProgressStage;
  step: number;
  totalSteps: number;
};

export function dataConnectionSyncRunProgress(stage: DataConnectionSyncRunProgressStage): DataConnectionSyncRunProgress {
  return stage === "planning"
    ? { stage, step: 1, totalSteps: 2 }
    : { stage, step: 2, totalSteps: 2 };
}

export function dataConnectionSyncReadinessSummary(sync: Sync, i18n: I18nApi): string | undefined {
  if (sync.status !== "partial" && sync.status !== "blocked") return undefined;
  const segments: string[] = [];
  if (sync.readiness?.availableObjectRefs.length) {
    segments.push(i18n.t("dataConnection.syncReadiness.available", {
      objectRefs: sync.readiness.availableObjectRefs.map(readinessObjectRefLabel).join(", ")
    }));
  }
  if (sync.readiness?.missingObjectRefs.length) {
    segments.push(i18n.t("dataConnection.syncReadiness.missing", {
      objectRefs: sync.readiness.missingObjectRefs.map(readinessObjectRefLabel).join(", ")
    }));
  }
  if (sync.readiness?.unknownDomains.length) {
    segments.push(i18n.t("dataConnection.syncReadiness.unknown", {
      domains: sync.readiness.unknownDomains.join(", ")
    }));
  }
  if (segments.length) return segments.join(" · ");
  return sync.status === "blocked" && sync.blockers.length
    ? sync.blockers.join("; ")
    : undefined;
}

function readinessObjectRefLabel(objectRef: string): string {
  return objectRef.replace(/^(?:entityset|navigation|table):/, "");
}

export const defaultSyncScheduleIntervalMs = 60 * 60 * 1000;

function matchesPlannerQuery(query: string, ...values: unknown[]): boolean {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return true;
  const text = values
    .filter((value) => value !== undefined && value !== null)
    .map((value) => typeof value === "string" ? value : JSON.stringify(value))
    .join(" ")
    .toLowerCase();
  return terms.every((term) => text.includes(term));
}

export function syncRunnableBlocker(sync: Sync, source?: Pick<Source, "status" | "health"> | null): string | undefined {
  if (sync.mode === "streaming") {
    return "Streaming Syncs use continuous Start, Pause, Resume, and Stop controls instead of batch runs.";
  }
  if (sync.status === "blocked") {
    return customerFacingConnectionText(sync.blockers[0], "Sync is blocked by source health or connection policy.");
  }
  if (source?.status === "blocked") {
    return customerFacingConnectionText(source.health.summary ?? source.health.diagnostics[0], "Source is blocked.");
  }
  if (source?.health.configured === false) {
    return customerFacingConnectionText(source.health.summary ?? source.health.diagnostics[0], "Source health check is missing.");
  }
  return undefined;
}

export function isRunnableSync(sync: Sync, source?: Pick<Source, "status" | "health"> | null): boolean {
  return !syncRunnableBlocker(sync, source);
}

export function runnableSyncIds(syncs: Sync[], sourceMap?: ReadonlyMap<string, Pick<Source, "status" | "health">>): Set<string> {
  return new Set(syncs.filter((sync) => isRunnableSync(sync, sourceMap?.get(sync.sourceId))).map((sync) => sync.id));
}

export function selectedRunnableSyncs(syncs: Sync[], selectedSyncIds: ReadonlySet<string>, sourceMap?: ReadonlyMap<string, Pick<Source, "status" | "health">>): Sync[] {
  return syncs.filter((sync) => selectedSyncIds.has(sync.id) && isRunnableSync(sync, sourceMap?.get(sync.sourceId)));
}

export function syncPlannerSyncsForSource(
  syncs: Sync[],
  source: Pick<Source, "id" | "syncIds"> | null | undefined
): Sync[] {
  if (!source) return [];
  const declaredSyncIds = new Set(source.syncIds);
  return declaredSyncIds.size
    ? syncs.filter((sync) => declaredSyncIds.has(sync.id))
    : syncs.filter((sync) => sync.sourceId === source.id);
}

export function pruneSelectedSyncIds(current: Set<string>, runnableIds: ReadonlySet<string>): Set<string> {
  let changed = false;
  const next = new Set<string>();
  current.forEach((id) => {
    if (runnableIds.has(id)) {
      next.add(id);
    } else {
      changed = true;
    }
  });
  return changed ? next : current;
}

export function syncPlannerSelection(current: Set<string>, runnableIds: ReadonlySet<string>): Set<string> {
  const pruned = pruneSelectedSyncIds(current, runnableIds);
  if (pruned.size) return pruned;
  return runnableIds.size === 1 ? new Set(runnableIds) : new Set();
}

export function syncPlannerScheduleCadence(
  selectedSyncIds: ReadonlySet<string>,
  schedulesBySyncId: ReadonlyMap<string, DataConnectionSyncScheduleRecord>,
  fallbackIntervalMs = defaultSyncScheduleIntervalMs
): { intervalMs: number; mixed: boolean } {
  const intervals = new Set<number>();
  selectedSyncIds.forEach((syncId) => {
    const intervalMs = schedulesBySyncId.get(syncId)?.intervalMs;
    if (intervalMs) intervals.add(intervalMs);
  });
  if (intervals.size === 1) return { intervalMs: [...intervals][0]!, mixed: false };
  return { intervalMs: fallbackIntervalMs, mixed: intervals.size > 1 };
}

export function toggleSelectedSyncId(current: Set<string>, sync: Sync, source?: Pick<Source, "status" | "health"> | null): Set<string> {
  if (!isRunnableSync(sync, source)) return current;
  const next = new Set(current);
  if (next.has(sync.id)) {
    next.delete(sync.id);
  } else {
    next.add(sync.id);
  }
  return next;
}

export function syncPlannerViewState({
  syncs,
  sourceMap,
  selectedSyncIds,
  query
}: {
  syncs: Sync[];
  sourceMap: ReadonlyMap<string, Pick<Source, "name" | "status" | "health">>;
  selectedSyncIds: ReadonlySet<string>;
  query: string;
}): SyncPlannerViewState {
  const runnable = syncs.filter((sync) => isRunnableSync(sync, sourceMap.get(sync.sourceId)));
  const visibleSyncs = syncs.filter((sync) => {
    const source = sourceMap.get(sync.sourceId);
    return matchesPlannerQuery(query, sync.name, sync.mode, sync.target, sync.schedule, sync.description, source?.name, sync.blockers);
  });
  return {
    counts: {
      selected: selectedRunnableSyncs(syncs, selectedSyncIds, sourceMap).length,
      runnable: runnable.length,
      blocked: syncs.length - runnable.length,
      total: syncs.length,
      visible: visibleSyncs.length
    },
    visibleSyncs
  };
}

export function syncScheduleBySyncId(
  schedules: DataConnectionSyncScheduleRecord[]
): Map<string, DataConnectionSyncScheduleRecord> {
  const selected = new Map<string, DataConnectionSyncScheduleRecord>();
  for (const schedule of [...schedules].sort(compareSyncScheduleRecords)) {
    if (!selected.has(schedule.syncId)) selected.set(schedule.syncId, schedule);
  }
  return selected;
}

export function mergeSyncSchedules(
  current: DataConnectionSyncScheduleRecord[],
  incoming: DataConnectionSyncScheduleRecord[]
): DataConnectionSyncScheduleRecord[] {
  const byId = new Map(current.map((schedule) => [schedule.scheduleId, schedule]));
  incoming.forEach((schedule) => byId.set(schedule.scheduleId, schedule));
  return [...byId.values()].sort(compareSyncScheduleRecords);
}

export function syncScheduleDue(
  schedule: DataConnectionSyncScheduleRecord,
  now: Date = new Date()
): boolean {
  const nextRunMs = Date.parse(schedule.nextRunAt);
  return schedule.status === "active" && Number.isFinite(nextRunMs) && nextRunMs <= now.getTime();
}

export function visibleDueScheduleIds(
  visibleSyncs: readonly Sync[],
  schedules: ReadonlyMap<string, DataConnectionSyncScheduleRecord>,
  now = new Date()
): string[] {
  return visibleSyncs.flatMap((sync) => {
    const schedule = schedules.get(sync.id);
    return schedule && syncScheduleDue(schedule, now) ? [schedule.scheduleId] : [];
  });
}

export function syncScheduleTimeLabel(value: string | undefined, locale: string): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(locale, { month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}

export function operationTimeLabel(value: string | Date, locale: string): string {
  return new Date(value).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export function operationTitle(operationType: DataConnectionOperationType, i18n: I18nApi): string {
  const titles: Record<DataConnectionOperationType, string> = {
    test_source: i18n.t("dataConnection.operationTestConnection"),
    check_agent: i18n.t("dataConnection.operationCheckAgent"),
    function_source_request: "Request function source access",
    test_webhook: i18n.t("dataConnection.operationTestWebhook"),
    validate_config: i18n.t("dataConnection.operationValidateConfig"),
    writeback_records: i18n.t("dataConnection.operationWritebackRecords")
  };
  return titles[operationType];
}

function proposalStatusLabel(status: NonNullable<DataConnectionOperationRecord["writeBackProposal"]>["status"]): string {
  return status.replace(/_/g, " ");
}

function operationBadge(operation: DataConnectionOperationRecord, i18n: I18nApi): string | undefined {
  if (operation.operationType !== "writeback_records") return undefined;
  const label = i18n.t("dataConnection.writebackProposalBadge");
  return operation.writeBackProposal ? `${label}: ${proposalStatusLabel(operation.writeBackProposal.status)}` : label;
}

function operationRunDetail(run: DataConnectionSyncRunRecord, i18n: I18nApi): string {
  const detail = windchillRunDetail(run, i18n)
    ?? postgresRunDetail(run, i18n)
    ?? customerFacingConnectionText(run.detail, run.detail);
  const runDetail = !run.dryRun || run.status === "blocked"
    ? detail
    : (() => {
      const preflightDetail = typeof run.rows === "number" && run.rows > 0
        ? i18n.t("dataConnection.operationRowsPreviewed", { count: run.rows })
        : detail;
      const noImportDetail = i18n.t("dataConnection.operationDryRunNoImport");
      return preflightDetail.includes(noImportDetail) ? preflightDetail : `${preflightDetail} ${noImportDetail}`;
    })();
  if (!run.objectRefs?.length) return runDetail;
  const scope = run.objectRefs.map(readinessObjectRefLabel).join(", ");
  return `${runDetail} ${i18n.t("dataConnection.syncScope")}: ${scope}`;
}

function postgresRunDetail(run: DataConnectionSyncRunRecord, i18n: I18nApi): string | null {
  if (run.detail.trim() === "PostgreSQL incremental transactions are unavailable because the instance adapter publishes full table snapshots and does not provide a reliable change cursor.") {
    return i18n.t("dataConnection.operationPostgresIncrementalUnsupported");
  }
  const match = /^Materialized (\d+) PostgreSQL table snapshot\(s\)\.$/.exec(run.detail.trim());
  return match
    ? i18n.t("dataConnection.operationPostgresTableSnapshotsMirrored", { count: Number(match[1]) })
    : null;
}

function syncRunTarget(run: DataConnectionSyncRunRecord, i18n: I18nApi): string {
  const match = /^(.+) table snapshot$/.exec(run.syncName.trim());
  return match
    ? i18n.t("dataConnection.postgresTableSnapshotSyncName", { source: match[1] })
    : customerFacingConnectionText(run.syncName, run.syncName);
}

function windchillRunDetail(run: DataConnectionSyncRunRecord, i18n: I18nApi): string | null {
  const detail = run.detail.trim();
  if (detail === "Windchill APPEND is unavailable because the configured WRS runtime does not provide reliable LastModified cursor semantics.") {
    return i18n.t("dataConnection.operationWindchillAppendUnsupported");
  }
  const incrementalUpserts = /^Windchill WRS materialized (\d+) incremental upserts?; insert\/update attribution and delete capture are unavailable from (?:modified-field|LastModified) polling\.$/i.exec(detail);
  if (incrementalUpserts) {
    return i18n.t("dataConnection.operationWindchillIncrementalUpserts", { count: Number(incrementalUpserts[1]) });
  }
  if (/Windchill WRS sync materialized \d+ rows? into governed mirror artifacts\./i.test(detail)) {
    return i18n.t("dataConnection.operationWindchillRowsMirrored", { count: run.rows ?? 0 });
  }
  if (detail === "Windchill WRS sync materialized selected object references into governed sample artifacts.") {
    return i18n.t("dataConnection.operationWindchillRowsMirrored", { count: run.rows ?? 0 });
  }
  if (
    detail === "Windchill WRS sync completed with no materialized rows for the selected object references." ||
    detail === "Windchill WRS incremental sync completed with no new rows after the checkpoint; the existing mirror remains unchanged." ||
    detail === "Windchill incremental sync completed with no new rows after the checkpoint; the existing mirror remains unchanged."
  ) {
    return i18n.t("dataConnection.operationWindchillNoNewRowsAfterCheckpoint");
  }
  return null;
}

export function operationFromRun(run: DataConnectionSyncRunRecord, i18n: I18nApi): OperationRecord {
  const detail = operationRunDetail(run, i18n);
  const diagnostics = Array.from(new Set(run.blockers
    .map((blocker) => customerFacingConnectionText(blocker, blocker).trim())
    .filter((blocker) => blocker && blocker !== detail)));
  return {
    id: run.runId,
    title: run.dryRun ? i18n.t("dataConnection.operationDryRunSync") : i18n.t("dataConnection.operationRunSync"),
    target: syncRunTarget(run, i18n),
    status: run.status,
    detail,
    ...(diagnostics.length ? { diagnostics } : {}),
    createdAt: operationTimeLabel(run.startedAt, i18n.locale),
    icon: run.status === "blocked" ? "error" : run.status === "queued" ? "time" : run.dryRun ? "clipboard" : "play",
    badge: run.dryRun ? i18n.t("dataConnection.operationDryRunBadge") : undefined,
    scope: { kind: "sync", syncId: run.syncId, sourceId: run.sourceId }
  };
}

export function operationFromBackend(operation: DataConnectionOperationRecord, i18n: I18nApi): OperationRecord {
  const detail = customerFacingConnectionText(operation.detail, operation.detail);
  const diagnostics = Array.from(new Set((operation.diagnostics ?? [])
    .map((diagnostic) => customerFacingConnectionText(diagnostic, diagnostic).trim())
    .filter((diagnostic) => diagnostic && diagnostic !== detail)));
  return {
    id: operation.operationId,
    title: operationTitle(operation.operationType, i18n),
    target: customerFacingConnectionText(operation.targetName, operation.targetName),
    status: operation.status,
    detail,
    ...(diagnostics.length ? { diagnostics } : {}),
    createdAt: operationTimeLabel(operation.createdAt, i18n.locale),
    icon: operation.icon,
    badge: operationBadge(operation, i18n),
    ...(operation.targetKind === "source"
      ? { scope: { kind: "source" as const, sourceId: operation.targetId } }
      : {})
  };
}

export function operationFromSyncPlan(
  response: DataConnectionConnectorPlanSyncResponse,
  i18n: I18nApi
): OperationRecord | null {
  const blockers = response.plans.flatMap((plan) => plan.blockers.map((blocker) => ({
    plan,
    message: blocker
  })));
  const warnings = response.diagnostics.filter((diagnostic) => diagnostic.severity !== "info");
  if (!blockers.length && !warnings.length) return null;
  const blocked = blockers.length > 0;
  const onlyPlan = response.plans.length === 1 ? response.plans[0] : undefined;
  return {
    id: `sync-plan-${response.generatedAt}`,
    title: i18n.t("dataConnection.operationDryRunSync"),
    target: syncPlanTarget(response.plans, i18n),
    status: blocked ? "blocked" : "completed",
    detail: blocked
      ? blockers.map(({ message }) => customerFacingConnectionText(message, message)).join(" ")
      : warnings.map((diagnostic) => customerFacingConnectionText(diagnostic.message, diagnostic.message)).join(" "),
    createdAt: operationTimeLabel(response.generatedAt, i18n.locale),
    icon: blocked ? "error" : "info-sign",
    badge: blocked ? undefined : i18n.t("dataConnection.operationDryRunBadge"),
    ...(onlyPlan ? { scope: { kind: "sync" as const, syncId: onlyPlan.syncId } } : {})
  };
}

export function operationFromSyncSchedule(
  schedule: DataConnectionSyncScheduleRecord,
  i18n: I18nApi
): OperationRecord {
  const nextRunAt = syncScheduleTimeLabel(schedule.nextRunAt, i18n.locale);
  return {
    id: `sync-schedule-${schedule.scheduleId}-${schedule.updatedAt}`,
    title: i18n.t("dataConnection.operationScheduleSync"),
    target: customerFacingConnectionText(schedule.syncName, schedule.syncName),
    status: schedule.status === "blocked" ? "blocked" : "completed",
    detail: i18n.t("dataConnection.syncScheduleCreatedDetail", {
      schedule: customerFacingConnectionText(schedule.schedule, schedule.schedule),
      nextRunAt
    }),
    createdAt: operationTimeLabel(schedule.updatedAt, i18n.locale),
    icon: schedule.status === "blocked" ? "error" : "time",
    badge: schedule.dryRun ? i18n.t("dataConnection.syncScheduleDryRun") : undefined,
    scope: { kind: "sync", syncId: schedule.syncId }
  };
}

export function operationFromSyncScheduleDrain(
  response: DataConnectionSyncScheduleDrainResponse,
  i18n: I18nApi
): OperationRecord {
  const blocked = response.summary.blocked > 0 || !response.ok;
  const diagnostics = Array.from(new Set((response.results ?? [])
    .filter(result => result.status !== "completed")
    .flatMap(result => result.diagnostics)
    .map(message => customerFacingConnectionText(message, message).trim())
    .filter(Boolean)));
  return {
    id: `sync-schedule-drain-${response.generatedAt}`,
    title: i18n.t("dataConnection.operationScheduleSync"),
    target: i18n.t("dataConnection.syncScheduleRunDue"),
    status: blocked ? "blocked" : "completed",
    detail: response.summary.due === 0
      ? i18n.t("dataConnection.syncScheduleDrainNoDue")
      : i18n.t("dataConnection.syncScheduleDrainSummary", {
          drained: response.summary.drained,
          completed: response.summary.completed,
          blocked: response.summary.blocked,
          rows: response.summary.rows
        }),
    createdAt: operationTimeLabel(response.generatedAt, i18n.locale),
    icon: blocked ? "error" : "play",
    ...(diagnostics.length ? { diagnostics } : {}),
    badge: response.runs.length > 0 && response.runs.every(run => run.dryRun === true)
      ? i18n.t("dataConnection.syncScheduleDryRun")
      : undefined
  };
}

function syncPlanTarget(plans: DataConnectionConnectorSyncPlan[], i18n: I18nApi): string {
  if (!plans.length) return i18n.t("dataConnection.configureSyncs");
  if (plans.length === 1) return customerFacingConnectionText(plans[0]?.name, plans[0]?.name ?? plans[0]?.syncId ?? "");
  return `${plans.length} ${i18n.t("dataConnection.syncs")}`;
}

function operationTimestamp(value: string): number {
  const timestamp = new Date(value).getTime();
  return Number.isNaN(timestamp) ? Number.NEGATIVE_INFINITY : timestamp;
}

export function mergeOperationLogEntries(entries: OperationLogEntry[], limit = initialOperationLogLimit): OperationRecord[] {
  return [...entries]
    .sort((left, right) => {
      const timeDifference = operationTimestamp(right.createdAt) - operationTimestamp(left.createdAt);
      return timeDifference || right.createdAt.localeCompare(left.createdAt);
    })
    .slice(0, limit)
    .map(({ record }) => record);
}

export function operationHistoryRecords(
  operations: DataConnectionOperationRecord[],
  runs: DataConnectionSyncRunRecord[],
  i18n: I18nApi,
  limit = initialOperationLogLimit
): OperationRecord[] {
  return mergeOperationLogEntries([
    ...operations.map((operation) => ({
      createdAt: operation.createdAt,
      record: operationFromBackend(operation, i18n)
    })),
    ...runs.map((run) => ({
      createdAt: run.startedAt,
      record: operationFromRun(run, i18n)
    }))
  ], limit);
}

export function operationRecordsFromPayloads(
  payloads: OperationRecordPayload[],
  createdAt: string,
  idSeed: string | number
): OperationRecord[] {
  return payloads.map((payload, index) => ({
    ...payload,
    createdAt,
    id: `${idSeed}-${index}-${payload.target}`
  }));
}

export function mergeOperationLog(
  current: OperationRecord[],
  incoming: OperationRecord[],
  limit = operationLogLimit
): OperationRecord[] {
  return [...incoming, ...current].slice(0, limit);
}

export function mergePersistedOperationHistory(
  current: OperationRecord[],
  persisted: OperationRecord[],
  limit = operationLogLimit
): OperationRecord[] {
  const seen = new Set<string>();
  return [...current, ...persisted]
    .filter((record) => {
      if (seen.has(record.id)) return false;
      seen.add(record.id);
      return true;
    })
    .slice(0, limit);
}

export function operationLogForSource(
  operations: OperationRecord[],
  source: Pick<Source, "id" | "objectRefs">,
  syncs: Array<Pick<Sync, "id" | "sourceId" | "connectorSourceId" | "connectorSyncId">>
): OperationRecord[] {
  const syncIds = new Set(syncs.flatMap((sync) =>
    [sync.id, sync.connectorSyncId].filter((id): id is string => Boolean(id))
  ));
  const sourceIds = new Set([
    source.id,
    ...(source.objectRefs ?? []),
    ...syncs.flatMap((sync) => [sync.sourceId, sync.connectorSourceId])
  ].filter((id): id is string => Boolean(id)));
  return operations.filter((operation) => {
    if (operation.scope?.kind === "source") return sourceIds.has(operation.scope.sourceId);
    if (operation.scope?.kind === "sync") {
      return Boolean(operation.scope.sourceId && sourceIds.has(operation.scope.sourceId))
        || syncIds.has(operation.scope.syncId);
    }
    return false;
  });
}

export function operationLogForSync(
  operations: OperationRecord[],
  sync: Pick<Sync, "id" | "connectorSyncId">
): OperationRecord[] {
  const syncIds = new Set([sync.id, sync.connectorSyncId].filter((id): id is string => Boolean(id)));
  return operations.filter((operation) => operation.scope?.kind === "sync" && syncIds.has(operation.scope.syncId));
}

function compareSyncScheduleRecords(
  left: DataConnectionSyncScheduleRecord,
  right: DataConnectionSyncScheduleRecord
): number {
  return syncScheduleRank(left) - syncScheduleRank(right)
    || timestampRank(left.nextRunAt) - timestampRank(right.nextRunAt)
    || right.updatedAt.localeCompare(left.updatedAt)
    || left.scheduleId.localeCompare(right.scheduleId);
}

function syncScheduleRank(schedule: DataConnectionSyncScheduleRecord): number {
  if (schedule.status === "active") return 0;
  if (schedule.status === "blocked") return 1;
  return 2;
}

function timestampRank(value: string | undefined): number {
  const timestamp = value ? Date.parse(value) : Number.POSITIVE_INFINITY;
  return Number.isFinite(timestamp) ? timestamp : Number.POSITIVE_INFINITY;
}
