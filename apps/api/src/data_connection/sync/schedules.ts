import { createHash } from "node:crypto";
import type {
  DataConnectionDatasetKernelReadPlanDiagnostic,
  DataConnectionRegistryResponse,
  DataConnectionSourceMirrorCheckpointRecord,
  DataConnectionSyncRunRequest,
  DataConnectionSyncRunResponse,
  DataConnectionSyncScheduleDrainRequest,
  DataConnectionSyncScheduleDrainResponse,
  DataConnectionSyncScheduleDrainResult,
  DataConnectionSyncScheduleDeleteResponse,
  DataConnectionSyncScheduleRecord,
  DataConnectionSyncScheduleResponse,
  DataConnectionSyncSchedulesResponse,
  DataConnectionSyncScheduleOperationalPolicy,
  DataConnectionSyncScheduleStatus,
  DataConnectionSyncScheduleUpsertRequest
} from "#shared/data-connection";
import {
  DATA_CONNECTION_SYNC_CONTRACT_PROJECT_REQUIRED_DIAGNOSTIC,
  DATA_CONNECTION_SYNC_PROJECT_SCOPE_REQUIRED_DIAGNOSTIC
} from "#shared/data-connection";
import {
  dataConnectionProjectScope,
  type DataConnectionProjectScope,
  type DataConnectionSyncScheduleListScope
} from "../scope/project_scope.js";
import { scopeDataConnectionSyncSchedules } from "../scope/scope.js";
import type { DataConnectionSyncScheduleStore } from "../storage/sync_schedule_store.js";
import type { DataConnectionSyncSchedulePageOptions } from "../storage/data_connection_audit_persistence.js";
import {
  dataConnectionSyncScheduleKernelReadDecision
} from "./kernel_read_policy.js";
import {
  DataConnectionSyncScheduleError,
  dataConnectionScheduleCadenceOffsets,
  failedOperationalOutcome,
  normalizeOperationalPolicy,
  successfulOperationalOutcome,
  withoutOperationalFailureState
} from "./schedule_operational_policy.js";

export { DataConnectionSyncScheduleError } from "./schedule_operational_policy.js";
export { dataConnectionScheduleCadenceOffsets } from "./schedule_operational_policy.js";

const MIN_SYNC_SCHEDULE_INTERVAL_MS = 60_000;
const MAX_SYNC_SCHEDULE_INTERVAL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_EXPLICIT_SYNC_SCHEDULE_IDS = 500;

export type DataConnectionSyncScheduleKernelReadResolver = (
  schedule: DataConnectionSyncScheduleRecord,
  run: DataConnectionSyncScheduleDrainResponse["runs"][number] | undefined
) => Promise<DataConnectionDatasetKernelReadPlanDiagnostic | undefined>;

export type DataConnectionScheduledSyncRunner = (
  request: DataConnectionSyncRunRequest,
  operationalPolicy?: DataConnectionSyncScheduleOperationalPolicy
) => Promise<DataConnectionSyncRunResponse>;

export interface DataConnectionSyncScheduleRecheckResult {
  ok: boolean;
  diagnostics: string[];
}

export type DataConnectionSyncScheduleRecheck = (
  schedule: DataConnectionSyncScheduleRecord
) => Promise<DataConnectionSyncScheduleRecheckResult>;

export async function listDataConnectionSyncSchedules(
  store: DataConnectionSyncScheduleStore,
  limit = 30,
  filters: DataConnectionSyncScheduleListScope = {}
): Promise<DataConnectionSyncSchedulesResponse> {
  const boundedLimit = boundedScheduleLimit(limit);
  const { cursor, ...scope } = filters;
  if (!store.summarize) {
    throw new DataConnectionSyncScheduleError("Data Connection sync schedule aggregate summary is unavailable.", 503);
  }
  const generatedAt = new Date().toISOString();
  const [page, summary] = await Promise.all([
    store.listPage({
      ...scope,
      limit: boundedLimit,
      ...(cursor ? { cursor } : {})
    }),
    store.summarize({ ...scope, dueAtOrBefore: generatedAt })
  ]);
  const schedules = scopeDataConnectionSyncSchedules(page.schedules, scope)
    .map(withDefaultForceBuild);
  return {
    ok: true,
    kind: "data_connection_sync_schedules",
    generatedAt,
    items: schedules,
    page: { limit: boundedLimit, nextCursor: page.nextCursor ?? null },
    summary
};
}

export async function listAllDataConnectionSyncScheduleRecords(
  store: DataConnectionSyncScheduleStore,
  filters: DataConnectionProjectScope = {}
): Promise<DataConnectionSyncScheduleRecord[]> {
  const schedules: DataConnectionSyncScheduleRecord[] = [];
  for await (const schedule of scanDataConnectionSyncSchedules(store, filters)) {
    schedules.push(schedule);
  }
  return schedules;
}

export async function reconcileDataConnectionSyncScheduleHealth(
  store: DataConnectionSyncScheduleStore,
  registry: DataConnectionRegistryResponse,
  filters: DataConnectionProjectScope = {}
): Promise<void> {
  const now = new Date().toISOString();
  for await (const schedule of scanDataConnectionSyncSchedules(store, filters)) {
    const diagnostics = scheduleDiagnostics(registry, schedule.syncId, schedule.objectRefs);
    if (diagnostics.length) {
      const blockerKind = scheduleDiagnosticBlockerKind(registry, schedule.syncId, schedule.objectRefs) ?? "source_health";
      if (schedule.status === "paused" || schedule.blockerKind === "kernel_read") continue;
      if (schedule.status === "blocked" && schedule.blockerKind === blockerKind
        && sameStrings(schedule.diagnostics, diagnostics)) continue;
      await store.write({
        ...schedule,
        status: "blocked",
        blockerKind,
        diagnostics,
        updatedAt: now
      }, filters);
      continue;
    }
    if (schedule.status === "blocked" && (schedule.blockerKind === "source_health" || schedule.blockerKind === "configuration")) {
      const { blockerKind: _removedBlockerKind, ...recovered } = schedule;
      await store.write({
        ...recovered,
        status: "active",
        diagnostics: [],
        updatedAt: now
      }, filters);
    }
  }
}

export async function upsertDataConnectionSyncSchedule(
  store: DataConnectionSyncScheduleStore,
  registry: DataConnectionRegistryResponse,
  request: DataConnectionSyncScheduleUpsertRequest,
  filters: DataConnectionProjectScope = {},
  recheck?: DataConnectionSyncScheduleRecheck,
  authorize?: () => Promise<void>
): Promise<DataConnectionSyncScheduleResponse> {
  const scope = dataConnectionProjectScope({ ...request, ...filters });
  const syncId = cleanRequiredString(request.syncId, "syncId");
  const { sync, source } = registrySyncSource(registry, syncId);
  const intervalMs = boundedScheduleInterval(request.intervalMs);
  const existing = await findExistingSchedule(store, request.scheduleId, scheduleIdForRequest(request, scope), scope);
  const now = new Date();
  const requestedObjectRefs = "objectRefs" in request ? uniqueObjectRefs(request.objectRefs) : existing?.objectRefs;
  const projectScopeDiagnostic = scheduleProjectScopeDiagnostic(source, scope);
  const diagnostics = [
    ...(projectScopeDiagnostic ? [projectScopeDiagnostic] : []),
    ...scheduleDiagnostics(registry, syncId, requestedObjectRefs)
  ];
  const diagnosticsBlockerKind = projectScopeDiagnostic
    ? "configuration" as const
    : scheduleDiagnosticBlockerKind(registry, syncId, requestedObjectRefs);
  const requestedStatus = request.status ?? (existing?.status === "paused" ? "paused" : "active");
  const forceBuild = request.forceBuild ?? existing?.forceBuild ?? true;
  if (!forceBuild) {
    throw new DataConnectionSyncScheduleError(
      "Data Connection sync schedules require forceBuild=true because external inputs are always treated as up to date.",
      400
    );
  }
  const operationalPolicy = normalizeOperationalPolicy(
    request.operationalPolicy ?? existing?.operationalPolicy,
    intervalMs,
    request.transactionType ?? existing?.transactionType ?? sync.transactionType ?? "snapshot"
  );
  const operationalRecheckRequired = requestedStatus === "active"
    && existing?.blockerKind === "operational_policy"
    && diagnostics.length === 0;
  const operationalRecheck = operationalRecheckRequired
    ? recheck
      ? await recheck(existing)
      : {
          ok: false,
          diagnostics: ["A governed source connection recheck is required before this operational-policy circuit can be reactivated."]
        }
    : undefined;
  const resetOperationalFailure = operationalRecheckRequired && operationalRecheck?.ok === true;
  const preservePausedOutcome = requestedStatus === "paused" && diagnostics.length === 0;
  const status: DataConnectionSyncScheduleStatus = requestedStatus !== "paused"
    && (diagnostics.length > 0 || operationalRecheck?.ok === false)
      ? "blocked"
      : requestedStatus;
  const nextRunAt = parseIsoTimestamp(request.nextRunAt)
    ?? existing?.nextRunAt
    ?? new Date(now.getTime() + intervalMs).toISOString();
  const schedule: DataConnectionSyncScheduleRecord = {
    scheduleId: existing?.scheduleId ?? scheduleIdForRequest(request, scope),
    ...scheduleScopeFields(scope),
    syncId: sync.id,
    syncName: sync.name,
    sourceId: source.id,
    sourceName: source.name,
    status,
    schedule: scheduleLabel(intervalMs),
    intervalMs,
    nextRunAt,
    ...(existing?.lastRunAt ? { lastRunAt: existing.lastRunAt } : {}),
    ...(existing?.lastRunId ? { lastRunId: existing.lastRunId } : {}),
    ...(existing?.lastStatus ? { lastStatus: existing.lastStatus } : {}),
    dryRun: request.dryRun ?? existing?.dryRun ?? true,
    forceBuild: true,
    ...(request.transactionType ?? existing?.transactionType
      ? { transactionType: request.transactionType ?? existing?.transactionType }
      : {}),
    ...(operationalPolicy ? { operationalPolicy } : {}),
    ...(!resetOperationalFailure && existing?.consecutiveFailures
      ? { consecutiveFailures: existing.consecutiveFailures }
      : {}),
    ...(!resetOperationalFailure && existing?.lastFailureAt ? { lastFailureAt: existing.lastFailureAt } : {}),
    ...optionalObjectRefs("objectRefs" in request ? request.objectRefs : existing?.objectRefs),
    ...(request.requestedBy ?? existing?.requestedBy ? { requestedBy: request.requestedBy ?? existing?.requestedBy } : {}),
    createdAt: existing?.createdAt ?? now.toISOString(),
    updatedAt: now.toISOString(),
    ...(preservePausedOutcome && existing?.kernelRead ? { kernelRead: existing.kernelRead } : {}),
    ...(preservePausedOutcome && existing?.blockerKind ? { blockerKind: existing.blockerKind } : {}),
    diagnostics: preservePausedOutcome
      ? existing?.diagnostics ?? []
      : operationalRecheck?.ok === false
        ? operationalRecheck.diagnostics
        : diagnostics
  };
  if (status === "blocked") {
    schedule.blockerKind = operationalRecheck?.ok === false
      ? "operational_policy"
      : diagnosticsBlockerKind ?? "source_health";
  }
  await authorize?.();
  await store.write(schedule, scope);
  return {
    ok: true,
    kind: "data_connection_sync_schedule",
    generatedAt: new Date().toISOString(),
    schedule
  };
}

export async function deleteDataConnectionSyncSchedule(
  store: DataConnectionSyncScheduleStore,
  scheduleId: string,
  filters: DataConnectionProjectScope = {}
): Promise<DataConnectionSyncScheduleDeleteResponse> {
  const id = cleanRequiredString(scheduleId, "scheduleId");
  const schedule = await store.get(id, filters);
  if (!schedule) throw new DataConnectionSyncScheduleError(`Unknown Data Connection sync schedule id: ${id}`, 404);
  if (!store.remove) throw new DataConnectionSyncScheduleError("Data Connection sync schedule removal is unavailable.", 503);
  await store.remove(schedule, filters);
  return {
    ok: true,
    kind: "data_connection_sync_schedule_deleted",
    generatedAt: new Date().toISOString(),
    scheduleId: schedule.scheduleId,
    syncId: schedule.syncId
  };
}

export async function deleteDataConnectionSourceSyncSchedules(
  store: DataConnectionSyncScheduleStore,
  sourceId: string,
  filters: DataConnectionProjectScope = {}
): Promise<number> {
  const id = cleanRequiredString(sourceId, "sourceId");
  if (!store.remove) throw new DataConnectionSyncScheduleError("Data Connection source schedule removal is unavailable.", 503);
  let removed = 0;
  for await (const schedule of scanDataConnectionSyncSchedules(store, { ...filters, sourceId: id })) {
    await store.remove(schedule, filters);
    removed += 1;
  }
  return removed;
}

export async function drainDataConnectionSyncSchedules(
  store: DataConnectionSyncScheduleStore,
  registry: DataConnectionRegistryResponse,
  request: DataConnectionSyncScheduleDrainRequest,
  filters: DataConnectionProjectScope = {},
  runSyncs: DataConnectionScheduledSyncRunner,
  kernelRead?: DataConnectionSyncScheduleKernelReadResolver,
  candidates?: DataConnectionSyncScheduleRecord[]
): Promise<DataConnectionSyncScheduleDrainResponse> {
  const now = parseIsoTimestamp(request.now) ?? new Date().toISOString();
  const nowDate = new Date(now);
  const started = performance.now();
  const elapsedAt = () => new Date(nowDate.getTime() + (performance.now() - started)).toISOString();
  const limit = boundedScheduleDrainLimit(request.limit);
  const due = scopeDataConnectionSyncSchedules(
    candidates ?? await loadDataConnectionSyncScheduleDrainCandidates(store, request, filters),
    filters
  )
    .map(withDefaultForceBuild)
    .filter((schedule) => scheduleDue(schedule, nowDate))
    .sort(compareSchedules)
    .slice(0, limit);
  const cadenceOffsets = dataConnectionScheduleCadenceOffsets(due);
  const updatedById = new Map<string, DataConnectionSyncScheduleRecord>();
  const runs: DataConnectionSyncScheduleDrainResponse["runs"] = [];
  const results: DataConnectionSyncScheduleDrainResult[] = [];

  async function persistBlocked(record: DataConnectionSyncScheduleRecord) {
    await store.write(record, filters);
    updatedById.set(record.scheduleId, record);
    results.push({
      scheduleId: record.scheduleId,
      syncId: record.syncId,
      status: "blocked",
      diagnostics: record.diagnostics
    });
  }

  for (const schedule of due) {
    if (schedule.forceBuild === false) {
      const diagnostics = [
        "Data Connection sync schedules require forceBuild=true because external inputs are always treated as up to date."
      ];
      const updated = {
        ...schedule,
        status: "blocked" as const,
        blockerKind: "operational_policy" as const,
        updatedAt: now,
        diagnostics
      };
      await persistBlocked(updated);
      continue;
    }
    const projectScopeDiagnostic = scheduleExecutionProjectScopeDiagnostic(registry, schedule, filters);
    if (projectScopeDiagnostic) {
      const diagnostics = [projectScopeDiagnostic];
      const updated = {
        ...schedule,
        forceBuild: schedule.forceBuild ?? true,
        status: "blocked" as const,
        blockerKind: "configuration" as const,
        updatedAt: now,
        diagnostics
      };
      await persistBlocked(updated);
      continue;
    }
    const missingDiagnostics = scheduleDiagnostics(registry, schedule.syncId, schedule.objectRefs);
    if (missingDiagnostics.length) {
      const updated = {
        ...schedule,
        forceBuild: schedule.forceBuild ?? true,
        status: "blocked" as const,
        blockerKind: scheduleDiagnosticBlockerKind(registry, schedule.syncId, schedule.objectRefs) ?? "source_health",
        updatedAt: now,
        diagnostics: missingDiagnostics
      };
      await persistBlocked(updated);
      continue;
    }

    let updated: DataConnectionSyncScheduleRecord;
    let result: DataConnectionSyncScheduleDrainResult;
    let outcomeAt = now;
    try {
      const response = await runSyncs({
        syncIds: [schedule.syncId],
        dryRun: request.dryRun ?? schedule.dryRun,
        ...(schedule.transactionType ? { transactionType: schedule.transactionType } : {}),
        ...optionalObjectRefs(schedule.objectRefs),
        ...(request.requestedBy ?? schedule.requestedBy ? { requestedBy: request.requestedBy ?? schedule.requestedBy } : {}),
        ...scheduleScopeFields(schedule)
      }, schedule.operationalPolicy);
      const firstRun = response.runs.find((run) => run.syncId === schedule.syncId);
      if (firstRun) runs.push(firstRun);
      // A slow connector may cross several cadence slots before returning.
      const finishedAt = parseIsoTimestamp(firstRun?.finishedAt) ?? elapsedAt();
      if (finishedAt > outcomeAt) outcomeAt = finishedAt;
      const runDiagnostics = firstRun?.blockers ?? [];
      const scheduleKernelRead = firstRun
        ? await dataConnectionSyncScheduleKernelRead(kernelRead, schedule, firstRun)
        : undefined;
      const kernelReadDecision = dataConnectionSyncScheduleKernelReadDecision(scheduleKernelRead);
      const diagnostics = [
        ...(
          firstRun
            ? runDiagnostics
            : ["Data Connection sync schedule drain returned no run record for the requested sync."]
        ),
        ...kernelReadDecision.diagnostics
      ];
      const resultStatus = !firstRun
        ? "skipped"
        : firstRun.status === "blocked" || !response.ok ? "blocked" : (kernelReadDecision.resultStatus ?? "completed");
      const executionFailed = !firstRun || firstRun.status === "blocked" || !response.ok;
      const operationalOutcome = executionFailed
        ? failedOperationalOutcome(schedule, new Date(outcomeAt), diagnostics)
        : successfulOperationalOutcome(schedule, new Date(outcomeAt), cadenceOffsets.get(schedule.scheduleId) ?? 0);
      const { circuitDiagnostic, ...operationalFields } = operationalOutcome;
      const persistedDiagnostics = circuitDiagnostic ? [...diagnostics, circuitDiagnostic] : diagnostics;
      updated = {
        ...withoutOperationalFailureState(schedule),
        forceBuild: schedule.forceBuild ?? true,
        ...operationalFields,
        ...(kernelReadDecision.status === "blocked"
          ? { status: "blocked" as const, blockerKind: "kernel_read" as const }
          : {}),
        ...(firstRun ? { lastRunAt: firstRun.finishedAt, lastRunId: firstRun.runId, lastStatus: firstRun.status } : {}),
        ...(scheduleKernelRead ? { kernelRead: scheduleKernelRead } : {}),
        updatedAt: outcomeAt,
        diagnostics: persistedDiagnostics
      };
      result = {
        scheduleId: schedule.scheduleId,
        syncId: schedule.syncId,
        status: resultStatus,
        ...(firstRun ? { runId: firstRun.runId } : {}),
        ...(scheduleKernelRead ? { kernelRead: scheduleKernelRead } : {}),
        diagnostics: persistedDiagnostics
      };
    } catch (error) {
      const failedAt = elapsedAt();
      if (failedAt > outcomeAt) outcomeAt = failedAt;
      const diagnostics = [error instanceof Error ? error.message : String(error)];
      const operationalOutcome = failedOperationalOutcome(schedule, new Date(outcomeAt), diagnostics);
      const { circuitDiagnostic, ...operationalFields } = operationalOutcome;
      const persistedDiagnostics = circuitDiagnostic ? [...diagnostics, circuitDiagnostic] : diagnostics;
      updated = {
        ...withoutOperationalFailureState(schedule),
        forceBuild: schedule.forceBuild ?? true,
        ...operationalFields,
        lastRunAt: outcomeAt,
        lastStatus: "blocked" as const,
        updatedAt: outcomeAt,
        diagnostics: persistedDiagnostics
      };
      result = {
        scheduleId: schedule.scheduleId,
        syncId: schedule.syncId,
        status: "blocked",
        diagnostics: persistedDiagnostics
      };
    }
    // An ambiguous persistence error must not turn a committed sync into a retry.
    await store.write(updated, filters);
    updatedById.set(updated.scheduleId, updated);
    results.push(result);
  }

  const returnedSchedules = due.map((schedule) => updatedById.get(schedule.scheduleId) ?? schedule);
  const nextRunAt = (await store.listPage({ ...filters, status: "active", limit: 1 })).schedules[0]?.nextRunAt;

  return {
    ok: results.every((result) => result.status === "completed"),
    kind: "data_connection_sync_schedule_drain",
    generatedAt: now,
    schedules: returnedSchedules,
    runs,
    results,
    summary: {
      due: due.length,
      drained: results.length,
      completed: results.filter((result) => result.status === "completed").length,
      blocked: results.filter((result) => result.status === "blocked").length,
      skipped: results.filter((result) => result.status === "skipped").length,
      rows: runs.reduce((total, run) => total + (run.rows ?? 0), 0),
      ...(nextRunAt ? { nextRunAt } : {})
    }
  };
}

export async function loadDataConnectionSyncScheduleDrainCandidates(
  store: DataConnectionSyncScheduleStore,
  request: DataConnectionSyncScheduleDrainRequest,
  filters: DataConnectionProjectScope = {}
): Promise<DataConnectionSyncScheduleRecord[]> {
  const now = parseIsoTimestamp(request.now) ?? new Date().toISOString();
  const nowDate = new Date(now);
  const limit = boundedScheduleDrainLimit(request.limit);
  if (Array.isArray(request.scheduleIds)) {
    const requestedScheduleIds = uniqueScheduleIds(request.scheduleIds);
    if (requestedScheduleIds.length > MAX_EXPLICIT_SYNC_SCHEDULE_IDS) {
      throw new DataConnectionSyncScheduleError(
        `Data Connection sync schedule drain accepts at most ${MAX_EXPLICIT_SYNC_SCHEDULE_IDS} explicit schedule ids`,
        400
      );
    }
    const schedules: DataConnectionSyncScheduleRecord[] = [];
    for (const scheduleId of requestedScheduleIds) {
      const schedule = await store.get(scheduleId, filters);
      if (!schedule) {
        throw new DataConnectionSyncScheduleError(`Unknown scoped Data Connection sync schedule id: ${scheduleId}`, 404);
      }
      schedules.push(schedule);
    }
    return scopeDataConnectionSyncSchedules(schedules, filters)
      .map(withDefaultForceBuild)
      .filter((schedule) => scheduleDue(schedule, nowDate))
      .sort(compareSchedules)
      .slice(0, limit);
  }
  const page = await store.listPage({
    ...filters,
    status: "active",
    dueAtOrBefore: now,
    limit
  });
  return scopeDataConnectionSyncSchedules(page.schedules, filters)
    .map(withDefaultForceBuild)
    .filter((schedule) => scheduleDue(schedule, nowDate))
    .sort(compareSchedules)
    .slice(0, limit);
}

export async function findDataConnectionSyncScheduleForCheckpoint(
  store: DataConnectionSyncScheduleStore,
  checkpoint: DataConnectionSourceMirrorCheckpointRecord,
  syncId: string,
  filters: DataConnectionProjectScope = {}
): Promise<DataConnectionSyncScheduleRecord | undefined> {
  const scopedFilters = {
    ...filters,
    syncId,
    sourceId: checkpoint.sourceId,
    ...(checkpoint.projectId ? { projectId: checkpoint.projectId } : {}),
    ...(checkpoint.resourceId ? { resourceId: checkpoint.resourceId } : {}),
    ...(checkpoint.resourceType ? { resourceType: checkpoint.resourceType } : {})
  };
  for await (const schedule of scanDataConnectionSyncSchedules(store, scopedFilters)) {
    const refs = new Set((schedule.objectRefs ?? []).map((value) => value.trim()).filter(Boolean));
    if (!refs.size
      || (checkpoint.targetObjectTypeId && refs.has(checkpoint.targetObjectTypeId))
      || (checkpoint.targetDatasetId && refs.has(checkpoint.targetDatasetId))) {
      return schedule;
    }
  }
  return undefined;
}

async function* scanDataConnectionSyncSchedules(
  store: DataConnectionSyncScheduleStore,
  filters: Omit<DataConnectionSyncSchedulePageOptions, "limit" | "cursor">
): AsyncGenerator<DataConnectionSyncScheduleRecord> {
  const seenCursors = new Set<string>();
  let cursor: DataConnectionSyncSchedulePageOptions["cursor"];
  do {
    const page = await store.listPage({
      ...filters,
      limit: 500,
      ...(cursor ? { cursor } : {})
    });
    for (const schedule of scopeDataConnectionSyncSchedules(page.schedules, filters)
      .filter((candidate) => syncScheduleMatchesPageFilters(candidate, filters))) {
      yield withDefaultForceBuild(schedule);
    }
    const nextCursor = page.nextCursor;
    const cursorKey = nextCursor ? `${nextCursor.nextRunAt}:${nextCursor.scheduleId}` : "";
    if (!nextCursor) {
      cursor = undefined;
    } else if (!cursorKey || seenCursors.has(cursorKey)) {
      throw new DataConnectionSyncScheduleError("sync schedule pagination cursor did not advance", 503);
    } else {
      seenCursors.add(cursorKey);
      cursor = nextCursor;
    }
  } while (cursor);
}

function syncScheduleMatchesPageFilters(
  schedule: DataConnectionSyncScheduleRecord,
  filters: Omit<DataConnectionSyncSchedulePageOptions, "limit" | "cursor">
): boolean {
  return (!filters.sourceId || schedule.sourceId === filters.sourceId)
    && (!filters.syncId || schedule.syncId === filters.syncId)
    && (!filters.status || schedule.status === filters.status)
    && (!filters.dueAtOrBefore || schedule.nextRunAt <= filters.dueAtOrBefore);
}

function registrySyncSource(registry: DataConnectionRegistryResponse, syncId: string) {
  const sync = registry.syncs.find((candidate) => candidate.id === syncId);
  if (!sync) throw new DataConnectionSyncScheduleError(`Unknown Data Connection sync id: ${syncId}`, 404);
  const source = registry.sources.find((candidate) => candidate.id === sync.sourceId);
  if (!source) throw new DataConnectionSyncScheduleError(`Sync ${sync.id} references unknown source: ${sync.sourceId}`, 409);
  return { sync, source };
}

async function findExistingSchedule(
  store: DataConnectionSyncScheduleStore,
  requestedScheduleId: string | undefined,
  fallbackScheduleId: string,
  scope: DataConnectionProjectScope
): Promise<DataConnectionSyncScheduleRecord | undefined> {
  const scheduleId = cleanString(requestedScheduleId) ?? fallbackScheduleId;
  return await store.get(scheduleId, scope);
}

function scheduleDiagnostics(
  registry: DataConnectionRegistryResponse,
  syncId: string,
  objectRefs: string[] | undefined = undefined
): string[] {
  const sync = registry.syncs.find((candidate) => candidate.id === syncId);
  if (!sync) return [`Unknown Data Connection sync id: ${syncId}`];
  const source = registry.sources.find((candidate) => candidate.id === sync.sourceId);
  if (!source) return [`Sync ${sync.id} references unknown source: ${sync.sourceId}`];
  const diagnostics: string[] = [];
  if (source.status === "blocked") {
    diagnostics.push(source.health.summary ?? source.health.diagnostics[0] ?? "Source is blocked.");
  }
  if (sync.status === "blocked") {
    diagnostics.push(sync.blockers[0] ?? "Sync is blocked by source health or connection policy.");
  }
  const requestedObjectRefs = uniqueObjectRefs(objectRefs);
  const readiness = sync.readiness;
  if (requestedObjectRefs.length && readiness) {
    const unavailable = requestedObjectRefs.filter((objectRef) => !readiness.availableObjectRefs.includes(objectRef));
    if (unavailable.length) {
      diagnostics.push(`Scheduled object scope is not currently ready: ${unavailable.join(", ")}.`);
    }
  }
  if (sourceRequiresProjectSyncContract(source) && !sync.configuration) {
    diagnostics.push(DATA_CONNECTION_SYNC_CONTRACT_PROJECT_REQUIRED_DIAGNOSTIC);
  }
  return diagnostics;
}

function scheduleDiagnosticBlockerKind(
  registry: DataConnectionRegistryResponse,
  syncId: string,
  objectRefs: string[] | undefined = undefined
): DataConnectionSyncScheduleRecord["blockerKind"] | undefined {
  const sync = registry.syncs.find((candidate) => candidate.id === syncId);
  if (!sync) return "source_health";
  const source = registry.sources.find((candidate) => candidate.id === sync.sourceId);
  if (!source) return "source_health";
  if (source.status === "blocked" || sync.status === "blocked") return "source_health";
  const requestedObjectRefs = uniqueObjectRefs(objectRefs);
  const readiness = sync.readiness;
  if (requestedObjectRefs.length && readiness
    && requestedObjectRefs.some((objectRef) => !readiness.availableObjectRefs.includes(objectRef))) {
    return "source_health";
  }
  if (sourceRequiresProjectSyncContract(source) && !sync.configuration) return "configuration";
  return undefined;
}

function sourceRequiresProjectSyncContract(
  source: DataConnectionRegistryResponse["sources"][number]
): boolean {
  return source.projectBindings?.some((binding) =>
    binding.origin === "configured_source" && binding.configurationOwner !== "runtime"
  ) ?? false;
}

function sourceRequiresProjectScope(
  source: DataConnectionRegistryResponse["sources"][number]
): boolean {
  return source.projectBindings?.some((binding) => binding.origin === "configured_source") ?? false;
}

function scheduleProjectScopeDiagnostic(
  source: DataConnectionRegistryResponse["sources"][number],
  scope: DataConnectionProjectScope
): string | undefined {
  return sourceRequiresProjectScope(source) && !scope.projectId
    ? DATA_CONNECTION_SYNC_PROJECT_SCOPE_REQUIRED_DIAGNOSTIC
    : undefined;
}

function scheduleExecutionProjectScopeDiagnostic(
  registry: DataConnectionRegistryResponse,
  schedule: DataConnectionSyncScheduleRecord,
  scope: DataConnectionProjectScope
): string | undefined {
  const sync = registry.syncs.find((candidate) => candidate.id === schedule.syncId);
  const source = sync ? registry.sources.find((candidate) => candidate.id === sync.sourceId) : undefined;
  if (!source || !sourceRequiresProjectScope(source)) return undefined;
  if (!scope.projectId) return DATA_CONNECTION_SYNC_PROJECT_SCOPE_REQUIRED_DIAGNOSTIC;
  if (!schedule.projectId || schedule.projectId !== scope.projectId) {
    return `Data Connection sync schedule ${schedule.scheduleId} is not bound to the requested project scope.`;
  }
  return undefined;
}

async function dataConnectionSyncScheduleKernelRead(
  resolver: DataConnectionSyncScheduleKernelReadResolver | undefined,
  schedule: DataConnectionSyncScheduleRecord,
  run: DataConnectionSyncScheduleDrainResponse["runs"][number] | undefined
): Promise<DataConnectionDatasetKernelReadPlanDiagnostic | undefined> {
  if (!resolver) return undefined;
  try {
    return await resolver(schedule, run);
  } catch (error) {
    return {
      kind: "data_connection_dataset_kernel_read_diagnostics",
      planId: `data-connection:sync-schedule:${schedule.scheduleId}:kernel-read-unavailable`,
      strategy: "governed_active_view",
      datasetId: `data-connection:${schedule.sourceId}`,
      generatedAt: new Date().toISOString(),
      status: "kernel_read_unavailable",
      recommendedAction: "repair_projection",
      provider: "data_connection_mirror"
    };
  }
}

function scheduleIdForRequest(
  request: DataConnectionSyncScheduleUpsertRequest,
  scope: DataConnectionProjectScope
): string {
  const explicit = cleanString(request.scheduleId);
  if (explicit) return explicit;
  const digest = createHash("sha256")
    .update([
      cleanRequiredString(request.syncId, "syncId"),
      scope.projectId ?? "",
      scope.resourceId ?? "",
      scope.resourceType ?? "",
      uniqueObjectRefs(request.objectRefs).join("\n")
    ].join("\0"))
    .digest("hex")
    .slice(0, 16);
  return `dc-sync-schedule-${digest}`;
}

function scheduleDue(schedule: DataConnectionSyncScheduleRecord, now: Date): boolean {
  if (schedule.status !== "active") return false;
  const nextRunMs = Date.parse(schedule.nextRunAt);
  return Number.isFinite(nextRunMs) && nextRunMs <= now.getTime();
}

function compareSchedules(left: DataConnectionSyncScheduleRecord, right: DataConnectionSyncScheduleRecord): number {
  return left.nextRunAt.localeCompare(right.nextRunAt) || left.scheduleId.localeCompare(right.scheduleId);
}

function withDefaultForceBuild(schedule: DataConnectionSyncScheduleRecord): DataConnectionSyncScheduleRecord {
  return schedule.forceBuild === undefined
    ? { ...schedule, forceBuild: true }
    : schedule;
}

function boundedScheduleLimit(limit = 30): number {
  return Math.max(1, Math.min(Number.isFinite(limit) ? Math.floor(limit) : 30, 200));
}

function boundedScheduleDrainLimit(limit = 10): number {
  return Math.max(1, Math.min(Number.isFinite(limit) ? Math.floor(limit) : 10, 50));
}

function boundedScheduleInterval(intervalMs: number): number {
  const value = Number(intervalMs);
  if (!Number.isFinite(value)) {
    throw new DataConnectionSyncScheduleError("Data Connection sync schedule intervalMs must be a finite number.", 400);
  }
  const rounded = Math.floor(value);
  if (rounded < MIN_SYNC_SCHEDULE_INTERVAL_MS) {
    throw new DataConnectionSyncScheduleError("Data Connection sync schedule intervalMs must be at least 60000.", 400);
  }
  if (rounded > MAX_SYNC_SCHEDULE_INTERVAL_MS) {
    throw new DataConnectionSyncScheduleError("Data Connection sync schedule intervalMs must be 30 days or less.", 400);
  }
  return rounded;
}

function scheduleLabel(intervalMs: number): string {
  const seconds = Math.round(intervalMs / 1000);
  if (seconds % 86_400 === 0) return plural("day", seconds / 86_400);
  if (seconds % 3_600 === 0) return plural("hour", seconds / 3_600);
  if (seconds % 60 === 0) return plural("minute", seconds / 60);
  return plural("second", seconds);
}

function plural(unit: string, count: number): string {
  return `Every ${count} ${unit}${count === 1 ? "" : "s"}`;
}

function parseIsoTimestamp(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : undefined;
}

function earliestTimestamp(values: Array<string | undefined>): string | undefined {
  let selected: { value: string; ms: number } | undefined;
  for (const value of values) {
    if (!value) continue;
    const ms = Date.parse(value);
    if (!Number.isFinite(ms)) continue;
    if (!selected || ms < selected.ms) selected = { value: new Date(ms).toISOString(), ms };
  }
  return selected?.value;
}

function scheduleScopeFields(
  scope: DataConnectionProjectScope
): { projectId?: string; resourceId?: string; resourceType?: string } {
  return {
    ...(scope.projectId ? { projectId: scope.projectId } : {}),
    ...(scope.resourceId ? { resourceId: scope.resourceId } : {}),
    ...(scope.resourceType ? { resourceType: scope.resourceType } : {})
  };
}

function optionalObjectRefs(objectRefs: string[] | undefined): { objectRefs?: string[] } {
  const values = uniqueObjectRefs(objectRefs);
  return values.length ? { objectRefs: values } : {};
}

function uniqueObjectRefs(objectRefs: string[] | undefined): string[] {
  const seen = new Set<string>();
  const values: string[] = [];
  for (const objectRef of (objectRefs ?? []).map(cleanString).filter((value): value is string => Boolean(value))) {
    if (seen.has(objectRef)) continue;
    seen.add(objectRef);
    values.push(objectRef);
  }
  return values;
}

function uniqueScheduleIds(scheduleIds: string[] | undefined): string[] {
  const seen = new Set<string>();
  const values: string[] = [];
  for (const scheduleId of (scheduleIds ?? []).map(cleanString).filter((value): value is string => Boolean(value))) {
    if (seen.has(scheduleId)) continue;
    seen.add(scheduleId);
    values.push(scheduleId);
  }
  return values;
}

function cleanRequiredString(value: unknown, field: string): string {
  const trimmed = cleanString(value);
  if (!trimmed) throw new DataConnectionSyncScheduleError(`Data Connection sync schedule ${field} is required.`, 400);
  return trimmed;
}

function cleanString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function sameStrings(left: string[], right: string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}
