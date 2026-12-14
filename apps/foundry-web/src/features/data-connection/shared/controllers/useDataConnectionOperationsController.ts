import { useEffect, useMemo, useState } from "react";
import { useDataConnectionScope } from "./useDataConnectionScope";
import { dataConnectionRefresh } from "./dataConnectionRefresh";
import type {
  DataConnectionOperationType,
  DataConnectionSyncConfiguration,
  DataConnectionSyncScheduleOperationalPolicy,
  DataConnectionSyncScheduleRecord,
  DataConnectionSyncScheduleStatus,
  DataConnectionSyncTransactionType,
  DataConnectionWriteBackProposalFieldReconciliation,
  DataConnectionWriteBackProposalQueueSummary,
  DataConnectionWriteBackProposalRecord
} from "#shared/data-connection";
import type { I18nApi } from "../../../../i18n";
import type { DataConnectionRegistryResponse } from "../../../../shared/types";
import { mapWithConcurrency } from "../../../../shared/mapWithConcurrency";
import { type Source } from "../../source-creation/domain/sourceCreationModel";
import { dataConnectionText } from "../../i18n/dataConnectionI18n";
import {
  dataConnectionSyncRunProgress,
  defaultSyncScheduleIntervalMs,
  mergeSyncSchedules,
  mergeOperationLog,
  mergePersistedOperationHistory,
  operationFromBackend,
  operationFromSyncSchedule,
  operationFromSyncScheduleDrain,
  operationFromSyncPlan,
  operationFromRun,
  operationHistoryRecords,
  operationRecordsFromPayloads,
  operationTimeLabel,
  pruneSelectedSyncIds,
  runnableSyncIds as getRunnableSyncIds,
  selectedRunnableSyncs,
  syncScheduleBySyncId as buildSyncScheduleBySyncId,
  syncPlannerScheduleCadence,
  syncPlannerSelection,
  syncPlannerSyncsForSource,
  syncPlannerViewState,
  visibleDueScheduleIds,
  syncRunnableBlocker,
  toggleSelectedSyncId,
  type DataConnectionSyncRunProgress,
  type OperationRecordPayload
} from "../../domain/dataConnectionOperationsModel";
import type {
  Agent,
  OperationRecord,
  Sync,
  Webhook
} from "../../domain/dataConnectionModel";
import {
  decideDataConnectionWriteBackProposal,
  deleteDataConnectionSyncSchedule,
  drainDataConnectionSyncSchedules,
  drainDataConnectionWriteBackProjectionWorker,
  drainDataConnectionWriteBackProposals,
  executeDataConnectionWriteBackProposal,
  loadDataConnectionSyncSchedules,
  loadDataConnectionOperationHistory,
  loadDataConnectionWriteBackProposals,
  reconcileDataConnectionWriteBackProposalRevision,
  requestDataConnectionOperation,
  requestDataConnectionSyncPlan,
  requestDataConnectionSyncRun,
  requestDataConnectionWriteBackPlan,
  upsertDataConnectionSyncSchedule
} from "../services/dataConnectionClient";
import {
  sourceLiveSyncConfigurationSnapshot,
  writeSourceLiveSyncConfiguration
} from "../services/sourceLiveSyncConfigurationResource";

type WriteBackProposalDecisionInput = {
  changeTicket?: string;
  reason?: string;
};

export const DATA_CONNECTION_SCHEDULE_UPSERT_CONCURRENCY = 4;

export interface DataConnectionRunSyncOptions {
  dryRun?: boolean;
  objectRefs?: string[];
  transactionType?: DataConnectionSyncTransactionType;
}

export function useDataConnectionOperationsController({
  currentProjectId,
  dataConnection,
  i18n,
  onDataConnectionChanged,
  sourceMap
}: {
  currentProjectId: string | null;
  dataConnection: DataConnectionRegistryResponse | null;
  dataConnectionTitle?: string;
  i18n: I18nApi;
  onDataConnectionChanged?: () => void;
  sourceMap: Map<string, Source>;
}) {
  const [showSyncPlanner, setShowSyncPlanner] = useState(false);
  const [syncPlannerSourceId, setSyncPlannerSourceId] = useState<string | null>(null);
  const [syncPlannerObjectRefs, setSyncPlannerObjectRefs] = useState<string[]>([]);
  const [syncPlannerQuery, setSyncPlannerQuery] = useState("");
  const [selectedSyncIds, setSelectedSyncIds] = useState<Set<string>>(new Set());
  const isCurrentProject = useDataConnectionScope(currentProjectId);
  const pendingSyncIds = useMemo(() => new Set<string>(), [currentProjectId]);
  const requests = useMemo(() => ({
    operations: new Set<string>(),
    proposals: new Set<string>(),
    schedules: new Set<string>(),
    proposalRefresh: dataConnectionRefresh(),
    scheduleRefresh: dataConnectionRefresh(),
    drainingSchedules: false,
    drainingProposals: false,
    planningWriteBack: false
  }), [currentProjectId]);
  const [writeBackPlanPending, setWriteBackPlanPending] = useState(false);
  const [syncRunProgressById, setSyncRunProgressById] = useState<ReadonlyMap<string, DataConnectionSyncRunProgress>>(new Map());
  const syncRunPendingIds = useMemo(() => new Set(syncRunProgressById.keys()), [syncRunProgressById]);
  const syncRunPending = syncRunPendingIds.size > 0 || writeBackPlanPending;
  const [syncSchedules, setSyncSchedules] = useState<DataConnectionSyncScheduleRecord[]>([]);
  const [syncScheduleLoading, setSyncScheduleLoading] = useState(false);
  const [syncScheduleIntervalMs, setSyncScheduleIntervalMs] = useState(defaultSyncScheduleIntervalMs);
  const [syncScheduleIntervalMixed, setSyncScheduleIntervalMixed] = useState(false);
  const [syncSchedulePendingIds, setSyncSchedulePendingIds] = useState<Set<string>>(new Set());
  const [syncScheduleDrainPending, setSyncScheduleDrainPending] = useState(false);
  const [operationLog, setOperationLog] = useState<OperationRecord[]>([]);
  const [operationError, setOperationError] = useState<string | null>(null);
  const [operationPendingKeys, setOperationPendingKeys] = useState<Set<string>>(new Set());
  const [writeBackProposals, setWriteBackProposals] = useState<DataConnectionWriteBackProposalRecord[]>([]);
  const [writeBackProposalSummary, setWriteBackProposalSummary] = useState<DataConnectionWriteBackProposalQueueSummary>(emptyWriteBackProposalSummary());
  const [writeBackProposalLoading, setWriteBackProposalLoading] = useState(false);
  const [writeBackDrainPending, setWriteBackDrainPending] = useState(false);
  const [writeBackProposalPendingIds, setWriteBackProposalPendingIds] = useState<Set<string>>(new Set());
  const [showOperationLog, setShowOperationLog] = useState(false);
  const runnableSyncIdSet = useMemo(
    () => getRunnableSyncIds(dataConnection?.syncs ?? [], sourceMap),
    [dataConnection, sourceMap]
  );
  const syncPlannerSyncs = useMemo(
    () => {
      const syncs = dataConnection?.syncs ?? [];
      return syncPlannerSourceId
        ? syncPlannerSyncsForSource(syncs, sourceMap.get(syncPlannerSourceId))
        : syncs;
    },
    [dataConnection, sourceMap, syncPlannerSourceId]
  );
  const syncPlannerView = useMemo(
    () => syncPlannerViewState({
      query: syncPlannerQuery,
      selectedSyncIds,
      sourceMap,
      syncs: syncPlannerSyncs
    }),
    [selectedSyncIds, sourceMap, syncPlannerQuery, syncPlannerSyncs]
  );
  const syncScheduleBySyncId = useMemo(
    () => buildSyncScheduleBySyncId(syncSchedules),
    [syncSchedules]
  );

  useEffect(() => {
    setOperationLog([]);
    setOperationError(null);
    setOperationPendingKeys(new Set());
    setSyncRunProgressById(new Map());
    setSelectedSyncIds(new Set());
    setShowSyncPlanner(false);
    setSyncPlannerSourceId(null);
    setSyncPlannerObjectRefs([]);
    setSyncPlannerQuery("");
    setSyncSchedules([]);
    setSyncScheduleDrainPending(false);
    setSyncSchedulePendingIds(new Set());
    setWriteBackPlanPending(false);
    setWriteBackDrainPending(false);
    setWriteBackProposalLoading(false);
    setSyncScheduleLoading(false);
    setWriteBackProposalPendingIds(new Set());
    setWriteBackProposals([]);
    setWriteBackProposalSummary(emptyWriteBackProposalSummary());
  }, [currentProjectId]);

  useEffect(() => {
    if (!currentProjectId) return undefined;
    let cancelled = false;
    loadDataConnectionOperationHistory(currentProjectId)
      .then(({ operations, runs }) => {
        if (cancelled) return;
        const records = operationHistoryRecords(operations, runs, i18n);
        if (!records.length) return;
        setOperationLog((current) => mergePersistedOperationHistory(current, records));
      })
      .catch((error: unknown) => {
        if (!cancelled) reportOperationError(error);
      });
    return () => {
      cancelled = true;
    };
  }, [currentProjectId, i18n]);

  useEffect(() => {
    void refreshSyncSchedules();
    void refreshWriteBackProposals();
  }, [currentProjectId]);

  useEffect(() => {
    setSelectedSyncIds((current) => pruneSelectedSyncIds(current, runnableSyncIdSet));
  }, [runnableSyncIdSet]);

  function addOperations(operations: OperationRecordPayload[]) {
    const records = operationRecordsFromPayloads(operations, operationTimeLabel(new Date(), i18n.locale), Date.now());
    setOperationLog((current) => mergeOperationLog(current, records));
  }

  function reportOperationError(error: unknown) {
    if (!isCurrentProject()) return;
    setOperationError(error instanceof Error ? error.message : String(error || i18n.t("dataConnection.operationRequestFailed")));
  }

  function addBackendOperations(operations: Awaited<ReturnType<typeof requestDataConnectionOperation>>["operation"][]) {
    const records = operations.map((operation) => operationFromBackend(operation, i18n));
    setOperationLog((current) => mergeOperationLog(current, records));
  }

  function addRunOperations(runs: Awaited<ReturnType<typeof requestDataConnectionSyncRun>>["runs"]) {
    const records = runs.map((run) => operationFromRun(run, i18n));
    setOperationLog((current) => mergeOperationLog(current, records));
  }

  function addScheduleOperations(schedules: DataConnectionSyncScheduleRecord[]) {
    requests.scheduleRefresh.invalidate();
    setSyncScheduleLoading(false);
    const records = schedules.map((schedule) => operationFromSyncSchedule(schedule, i18n));
    setOperationLog((current) => mergeOperationLog(current, records));
  }

  function replaceWriteBackProposal(proposal: DataConnectionWriteBackProposalRecord) {
    if (!isCurrentProject()) return;
    requests.proposalRefresh.invalidate();
    setWriteBackProposalLoading(false);
    setWriteBackProposals((current) => {
      const next = current.filter((item) => item.proposalId !== proposal.proposalId);
      return [proposal, ...next].sort((left, right) => right.createdAt.localeCompare(left.createdAt));
    });
  }

  async function refreshWriteBackProposals() {
    if (!currentProjectId || !isCurrentProject()) return;
    await requests.proposalRefresh.load(
      () => loadDataConnectionWriteBackProposals(currentProjectId, 20),
      response => {
        setWriteBackProposals(response.proposals);
        setWriteBackProposalSummary(response.summary);
      },
      setWriteBackProposalLoading, reportOperationError, isCurrentProject
    );
  }

  async function withProposalPending(proposalId: string, task: () => Promise<void>) {
    if (!isCurrentProject() || !currentProjectId || requests.drainingProposals || requests.proposals.has(proposalId)) return;
    requests.proposals.add(proposalId);
    setWriteBackProposalPendingIds((current) => new Set(current).add(proposalId));
    try {
      await task();
    } finally {
      requests.proposals.delete(proposalId);
      if (isCurrentProject()) setWriteBackProposalPendingIds((current) => {
        const next = new Set(current);
        next.delete(proposalId);
        return next;
      });
    }
  }

  function addPlanOperation(plan: Awaited<ReturnType<typeof requestDataConnectionSyncPlan>>): boolean {
    const record = operationFromSyncPlan(plan, i18n);
    if (record) {
      setOperationLog((current) => mergeOperationLog(current, [record]));
    }
    return plan.ok && plan.plans.every((syncPlan) => syncPlan.blockers.length === 0);
  }

  async function runDataConnectionOperation(
    operationType: DataConnectionOperationType,
    targetId: string | undefined,
    options: { refreshRegistry?: boolean } = {}
  ) {
    const pendingKey = dataConnectionOperationPendingKey(operationType, targetId);
    if (!isCurrentProject() || requests.operations.has(pendingKey)) return;
    requests.operations.add(pendingKey);
    setOperationError(null);
    setOperationPendingKeys((current) => new Set(current).add(pendingKey));
    try {
      const response = await requestDataConnectionOperation({
        operationType,
        projectId: currentProjectId,
        targetId
      });
      if (!isCurrentProject()) return;
      addBackendOperations([response.operation]);
      if (options.refreshRegistry) onDataConnectionChanged?.();
    } catch (error) {
      reportOperationError(error);
    } finally {
      requests.operations.delete(pendingKey);
      if (isCurrentProject()) setOperationPendingKeys((current) => {
        const next = new Set(current);
        next.delete(pendingKey);
        return next;
      });
    }
  }

  function updateSyncProgress(syncIds: string[], stage?: DataConnectionSyncRunProgress["stage"]) {
    if (!isCurrentProject()) return;
    setSyncRunProgressById(current => {
      const next = new Map(current);
      for (const syncId of syncIds) {
        if (stage) next.set(syncId, dataConnectionSyncRunProgress(stage));
        else next.delete(syncId);
      }
      return next;
    });
  }

  async function runSyncs(syncs: Sync[], options: DataConnectionRunSyncOptions = {}): Promise<boolean> {
    if (!isCurrentProject()) return false;
    if (!currentProjectId) {
      reportOperationError(i18n.t("dataConnection.noProjectSelected"));
      return false;
    }
    // A connector alias can be shared by several configured sources.
    // The project registry id identifies the source selected by the user.
    const syncIds = syncs.map(sync => sync.id);
    if (!syncIds.length || syncIds.some(id => pendingSyncIds.has(id))) return false;
    for (const id of syncIds) pendingSyncIds.add(id);
    setOperationError(null);
    updateSyncProgress(syncIds, "planning");
    const objectRefs = options.objectRefs ?? [];
    try {
      const plan = await requestDataConnectionSyncPlan(syncIds, currentProjectId, objectRefs, options.transactionType);
      if (!isCurrentProject() || !addPlanOperation(plan)) return false;
      // A newly discovered object may have just acquired a project-scoped
      // registry id. Pin the run to that exact plan, including its source.
      const plannedIds = plan.plans.map(item => item.syncId);
      const remaining = new Set(plannedIds);
      for (const sync of syncs) {
        if (remaining.delete(sync.id)) continue;
        if (sync.connectorSyncId !== sync.id) break;
        const projected = plan.plans.find(item => item.syncId === `${item.sourceId}:${sync.id}`);
        if (!projected || !remaining.delete(projected.syncId)) break;
      }
      if (remaining.size || plannedIds.length !== syncs.length || new Set(plannedIds).size !== syncs.length) {
        reportOperationError(i18n.t("dataConnection.operationRequestFailed"));
        return false;
      }
      updateSyncProgress(syncIds, "running");
      const response = await requestDataConnectionSyncRun(plannedIds, currentProjectId, objectRefs, options.transactionType, {
        dryRun: options.dryRun ?? false
      });
      if (!isCurrentProject()) return false;
      if (response.runs.length) {
        addRunOperations(response.runs);
        onDataConnectionChanged?.();
        return response.ok && plannedIds.every(id => response.runs.some(run => run.syncId === id))
          && response.runs.every(run => run.status === "completed");
      } else {
        reportOperationError(i18n.t("dataConnection.noSyncsSelected"));
        return false;
      }
    } catch (error) {
      reportOperationError(error);
      return false;
    } finally {
      for (const id of syncIds) pendingSyncIds.delete(id);
      updateSyncProgress(syncIds);
    }
  }

  async function saveSyncConfiguration(
    sync: Sync,
    configuration: DataConnectionSyncConfiguration
  ): Promise<void> {
    if (!currentProjectId) {
      throw new Error("A project is required before saving a Data Connection sync contract.");
    }
    const source = sourceMap.get(sync.sourceId);
    if (!source) {
      throw new Error(`Sync ${sync.id} references an unavailable source ${sync.sourceId}.`);
    }
    await writeSourceLiveSyncConfiguration({
      projectId: currentProjectId,
      configuration: sourceLiveSyncConfigurationSnapshot({
        allowSchemaChanges: configuration.allowSchemaChanges,
        objectRefs: sync.objectRefs ?? [],
        maximumDurationMs: configuration.maximumDurationMs,
        plan: null,
        savedAt: new Date().toISOString(),
        sourceId: sync.sourceId,
        sourceName: source.name,
        syncId: sync.id,
        syncName: sync.name,
        target: sync.target,
        timestampWithoutTimezone: configuration.timestampWithoutTimezone,
        transactionType: configuration.transactionType
      })
    });
    if (isCurrentProject()) onDataConnectionChanged?.();
  }

  async function planConnectorWriteBack({
    currentValue,
    fieldName,
    objectRef,
    recordId,
    source,
    value
  }: {
    currentValue?: string;
    fieldName: string;
    objectRef: string;
    recordId: string;
    source: Source;
    value: string;
  }) {
    if (!isCurrentProject() || !currentProjectId || requests.planningWriteBack) return;
    const sourceTypeId = connectorSourceTypeIdForSource(source);
    if (!sourceTypeId) {
      reportOperationError(i18n.t("dataConnection.writebackUnsupportedSource"));
      return;
    }

    requests.planningWriteBack = true;
    setWriteBackPlanPending(true);
    try {
      const response = await requestDataConnectionWriteBackPlan({
        fieldName,
        currentValue,
        justification: i18n.t("dataConnection.writebackDryRunJustification"),
        objectRef,
        projectId: currentProjectId,
        recordId,
        sourceTypeId,
        value
      });
      if (!isCurrentProject()) return;
      addBackendOperations([response.operation]);
      if (response.proposal) {
        requests.proposalRefresh.invalidate();
        void refreshWriteBackProposals();
      }
    } catch (error) {
      reportOperationError(error);
    } finally {
      requests.planningWriteBack = false;
      if (isCurrentProject()) setWriteBackPlanPending(false);
    }
  }

  async function approveWriteBackProposal(proposalId: string, input: WriteBackProposalDecisionInput = {}) {
    await withProposalPending(proposalId, async () => {
      try {
        const response = await decideDataConnectionWriteBackProposal({
          decision: "approve",
          projectId: currentProjectId,
          proposalId,
          reason: decisionReason(input, i18n.t("dataConnection.writebackDryRunJustification")),
          changeTicket: optionalDecisionText(input.changeTicket)
        });
        replaceWriteBackProposal(response.proposal);
      } catch (error) {
        addWriteBackProposalError(proposalId, error);
      }
    });
  }

  async function rejectWriteBackProposal(proposalId: string, input: WriteBackProposalDecisionInput = {}) {
    await withProposalPending(proposalId, async () => {
      try {
        const response = await decideDataConnectionWriteBackProposal({
          decision: "reject",
          projectId: currentProjectId,
          proposalId,
          reason: decisionReason(input, i18n.t("dataConnection.writebackDryRunJustification")),
          changeTicket: optionalDecisionText(input.changeTicket)
        });
        replaceWriteBackProposal(response.proposal);
      } catch (error) {
        addWriteBackProposalError(proposalId, error);
      }
    });
  }

  async function executeWriteBackProposal(proposalId: string) {
    await withProposalPending(proposalId, async () => {
      try {
        const response = await executeDataConnectionWriteBackProposal({
          projectId: currentProjectId,
          proposalId,
          reason: i18n.t("dataConnection.writebackDryRunJustification")
        });
        if (!isCurrentProject()) return;
        replaceWriteBackProposal(response.proposal);
        addBackendOperations([response.operation]);
      } catch (error) {
        addWriteBackProposalError(proposalId, error);
      }
    });
  }

  async function reconcileWriteBackProposal(
    proposalId: string,
    input: { fieldResolutions?: DataConnectionWriteBackProposalFieldReconciliation[]; reason?: string } = {}
  ) {
    await withProposalPending(proposalId, async () => {
      try {
        const response = await reconcileDataConnectionWriteBackProposalRevision({
          fieldResolutions: input.fieldResolutions,
          projectId: currentProjectId,
          proposalId,
          reason: input.reason ?? i18n.t("dataConnection.writebackDryRunJustification")
        });
        replaceWriteBackProposal(response.proposal);
      } catch (error) {
        addWriteBackProposalError(proposalId, error);
      }
    });
  }

  async function drainWriteBackQueue(run: () => Promise<void>) {
    if (!isCurrentProject() || !currentProjectId || requests.drainingProposals || requests.proposals.size) return;
    requests.drainingProposals = true;
    setWriteBackDrainPending(true);
    try {
      await run();
      if (!isCurrentProject()) return;
      requests.proposalRefresh.invalidate();
      await refreshWriteBackProposals();
    } catch (error) {
      reportOperationError(error);
    } finally {
      requests.drainingProposals = false;
      if (isCurrentProject()) setWriteBackDrainPending(false);
    }
  }

  async function drainWriteBackProposals() {
    await drainWriteBackQueue(async () => {
      const response = await drainDataConnectionWriteBackProposals({
        projectId: currentProjectId,
        reason: i18n.t("dataConnection.writebackDryRunJustification")
      });
      if (!isCurrentProject()) return;
      response.executions.forEach((execution) => replaceWriteBackProposal(execution.proposal));
      addBackendOperations(response.executions.map((execution) => execution.operation));
    });
  }

  async function drainWriteBackProjectionWorker() {
    await drainWriteBackQueue(async () => {
      const response = await drainDataConnectionWriteBackProjectionWorker({ maxBatchesPerWorker: 1 });
      if (!isCurrentProject()) return;
      addOperations([{
        title: i18n.t("dataConnection.operationWritebackRecords"),
        target: i18n.t("dataConnection.writebackProjectionWorker"),
        status: response.summary.errors > 0 ? "blocked" : "completed",
        detail: i18n.t("dataConnection.writebackProjectionDrainSummary", {
          errors: response.summary.errors,
          transactions: response.summary.transactions
        }),
        icon: response.summary.errors > 0 ? "error" : "play"
      }]);
    });
  }

  function addWriteBackProposalError(target: string, error: unknown) {
    void target;
    reportOperationError(error);
  }

  async function runSync(sync: Sync, options: DataConnectionRunSyncOptions = {}): Promise<boolean> {
    const blocker = syncRunnableBlocker(sync, sourceMap.get(sync.sourceId));
    if (blocker) {
      reportOperationError(dataConnectionText(i18n, blocker));
      return false;
    }
    return runSyncs([sync], options);
  }

  async function runSelectedSyncs() {
    if (!dataConnection) return;
    const selected = selectedRunnableSyncs(syncPlannerSyncs, selectedSyncIds, sourceMap);
    if (!selected.length) {
      reportOperationError(i18n.t("dataConnection.noSyncsSelected"));
      return;
    }
    const completed = await runSyncs(selected, {
      dryRun: true,
      objectRefs: syncPlannerObjectRefs
    });
    if (!isCurrentProject() || !completed) return;
    setShowSyncPlanner(false);
    setSyncPlannerObjectRefs([]);
  }

  async function refreshSyncSchedules() {
    if (!isCurrentProject() || !currentProjectId) return;
    await requests.scheduleRefresh.load(
      () => loadDataConnectionSyncSchedules(currentProjectId, 100),
      response => setSyncSchedules(response.items),
      setSyncScheduleLoading, reportOperationError, isCurrentProject
    );
  }

  function beginScheduleChange(ids: string[]) {
    if (requests.drainingSchedules || ids.some(id => requests.schedules.has(id))) return false;
    ids.forEach(id => requests.schedules.add(id));
    setSyncSchedulePendingIds(new Set(requests.schedules));
    return true;
  }

  function finishScheduleChange(ids: string[]) {
    ids.forEach(id => requests.schedules.delete(id));
    if (isCurrentProject()) setSyncSchedulePendingIds(new Set(requests.schedules));
  }

  async function scheduleSelectedSyncs() {
    if (!dataConnection || !isCurrentProject() || !currentProjectId) return;
    const selected = selectedRunnableSyncs(syncPlannerSyncs, selectedSyncIds, sourceMap);
    if (!selected.length) {
      reportOperationError(i18n.t("dataConnection.noSyncsSelected"));
      return;
    }

    const pendingIds = selected.map((sync) => sync.id);
    if (!beginScheduleChange(pendingIds)) return;
    try {
      const nextRunAt = new Date(Date.now() + syncScheduleIntervalMs).toISOString();
      const upserted = await mapWithConcurrency(
        selected,
        DATA_CONNECTION_SCHEDULE_UPSERT_CONCURRENCY,
        async (sync) => {
          if (!isCurrentProject()) return;
          const existing = syncScheduleBySyncId.get(sync.id);
          const response = await upsertDataConnectionSyncSchedule(currentProjectId, {
            ...(existing ? { scheduleId: existing.scheduleId } : {}),
            syncId: sync.id,
            intervalMs: syncScheduleIntervalMs,
            nextRunAt: existing?.intervalMs === syncScheduleIntervalMs && existing?.status !== "paused"
              ? existing.nextRunAt
              : nextRunAt,
            status: "active",
            dryRun: existing?.dryRun ?? false,
            forceBuild: true,
            transactionType: sync.configuration?.transactionType ?? sync.transactionType,
            objectRefs: syncPlannerObjectRefs.length ? syncPlannerObjectRefs : sync.objectRefs,
            requestedBy: "data-connection-ui"
          }).catch((error: unknown) => {
            // A rejected worker must not release the other schedules' locks.
            reportOperationError(error);
            return null;
          });
          return response?.schedule;
        }
      );
      if (!isCurrentProject()) return;
      const saved = upserted.filter((schedule): schedule is DataConnectionSyncScheduleRecord => Boolean(schedule));
      if (!saved.length) return;
      setSyncSchedules((current) => mergeSyncSchedules(current, saved));
      addScheduleOperations(saved);
    } catch (error) {
      reportOperationError(error);
    } finally {
      finishScheduleChange(pendingIds);
    }
  }

  async function setSyncScheduleStatus(
    schedule: DataConnectionSyncScheduleRecord,
    status: Extract<DataConnectionSyncScheduleStatus, "active" | "paused">
  ) {
    if (!isCurrentProject() || !currentProjectId) return;
    if (!beginScheduleChange([schedule.syncId])) return;
    try {
      const response = await upsertDataConnectionSyncSchedule(currentProjectId, {
        scheduleId: schedule.scheduleId,
        syncId: schedule.syncId,
        intervalMs: schedule.intervalMs,
        nextRunAt: status === "active"
          ? new Date(Date.now() + schedule.intervalMs).toISOString()
          : schedule.nextRunAt,
        status,
        dryRun: schedule.dryRun,
        forceBuild: schedule.forceBuild ?? true,
        transactionType: schedule.transactionType,
        objectRefs: schedule.objectRefs,
        operationalPolicy: schedule.operationalPolicy,
        requestedBy: "data-connection-ui"
      });
      if (!isCurrentProject()) return;
      setSyncSchedules((current) => mergeSyncSchedules(current, [response.schedule]));
      addScheduleOperations([response.schedule]);
    } catch (error) {
      reportOperationError(error);
    } finally {
      finishScheduleChange([schedule.syncId]);
    }
  }

  async function saveSyncSchedulePolicy(
    schedule: DataConnectionSyncScheduleRecord,
    operationalPolicy: DataConnectionSyncScheduleOperationalPolicy
  ) {
    if (!isCurrentProject() || !currentProjectId) return;
    if (!beginScheduleChange([schedule.syncId])) return;
    try {
      const response = await upsertDataConnectionSyncSchedule(currentProjectId, {
        scheduleId: schedule.scheduleId,
        syncId: schedule.syncId,
        intervalMs: schedule.intervalMs,
        nextRunAt: schedule.nextRunAt,
        status: schedule.status,
        dryRun: schedule.dryRun,
        forceBuild: schedule.forceBuild ?? true,
        transactionType: schedule.transactionType,
        objectRefs: schedule.objectRefs,
        operationalPolicy,
        requestedBy: "data-connection-ui"
      });
      if (!isCurrentProject()) return;
      setSyncSchedules((current) => mergeSyncSchedules(current, [response.schedule]));
      addScheduleOperations([response.schedule]);
    } catch (error) {
      reportOperationError(error);
      throw error;
    } finally {
      finishScheduleChange([schedule.syncId]);
    }
  }

  async function removeSyncSchedule(schedule: DataConnectionSyncScheduleRecord) {
    if (!isCurrentProject() || !currentProjectId) return;
    if (!beginScheduleChange([schedule.syncId])) return;
    try {
      await deleteDataConnectionSyncSchedule(currentProjectId, schedule.scheduleId);
      if (!isCurrentProject()) return;
      requests.scheduleRefresh.invalidate();
      setSyncScheduleLoading(false);
      setSyncSchedules((current) => current.filter((candidate) => candidate.scheduleId !== schedule.scheduleId));
    } catch (error) {
      reportOperationError(error);
    } finally {
      finishScheduleChange([schedule.syncId]);
    }
  }

  async function drainDueSyncSchedules(confirmedIds?: readonly string[]) {
    if (!isCurrentProject() || !currentProjectId || requests.drainingSchedules || requests.schedules.size) return;
    const confirmed = confirmedIds && new Set(confirmedIds);
    const scheduleIds = visibleDueScheduleIds(syncPlannerView.visibleSyncs, syncScheduleBySyncId)
      .filter((id) => !confirmed || confirmed.has(id));
    if (!scheduleIds.length) return;
    requests.drainingSchedules = true;
    setSyncScheduleDrainPending(true);
    try {
      const response = await drainDataConnectionSyncSchedules({
        dryRun: false,
        limit: 10,
        projectId: currentProjectId,
        scheduleIds
      });
      if (!isCurrentProject()) return;
      setSyncSchedules((current) => mergeSyncSchedules(current, response.schedules));
      if (response.runs.length) {
        addRunOperations(response.runs);
        onDataConnectionChanged?.();
      }
      setOperationLog((current) => mergeOperationLog(current, [operationFromSyncScheduleDrain(response, i18n)]));
      requests.scheduleRefresh.invalidate();
      await refreshSyncSchedules();
    } catch (error) {
      reportOperationError(error);
    } finally {
      requests.drainingSchedules = false;
      if (isCurrentProject()) setSyncScheduleDrainPending(false);
    }
  }

  function runnableSyncIdsForSource(sourceId: string | null): Set<string> {
    if (!sourceId || !dataConnection) return runnableSyncIdSet;
    const sourceSyncs = syncPlannerSyncsForSource(dataConnection.syncs, sourceMap.get(sourceId));
    const syncIds = sourceSyncs
      .filter((sync) => runnableSyncIdSet.has(sync.id))
      .map((sync) => sync.id);
    return new Set(syncIds);
  }

  function openSyncPlanner(sourceId: string | null = null, objectRefs: string[] = []) {
    const scopedRunnableSyncIds = runnableSyncIdsForSource(sourceId);
    setSyncPlannerSourceId(sourceId);
    setSyncPlannerObjectRefs(uniqueObjectRefs(objectRefs));
    setSyncPlannerQuery("");
    setSelectedSyncIds((current) => {
      const next = syncPlannerSelection(current, scopedRunnableSyncIds);
      hydrateSyncScheduleCadence(next);
      return next;
    });
    setShowSyncPlanner(true);
  }

  function toggleSyncSelection(sync: Sync) {
    setSelectedSyncIds((current) => {
      const next = toggleSelectedSyncId(current, sync, sourceMap.get(sync.sourceId));
      hydrateSyncScheduleCadence(next);
      return next;
    });
  }

  function selectAllRunnableSyncs() {
    const next = new Set(runnableSyncIdsForSource(syncPlannerSourceId));
    hydrateSyncScheduleCadence(next);
    setSelectedSyncIds(next);
  }

  function hydrateSyncScheduleCadence(syncIds: ReadonlySet<string>) {
    const cadence = syncPlannerScheduleCadence(syncIds, syncScheduleBySyncId);
    setSyncScheduleIntervalMs(cadence.intervalMs);
    setSyncScheduleIntervalMixed(cadence.mixed);
  }

  function selectSyncScheduleInterval(intervalMs: number) {
    setSyncScheduleIntervalMs(intervalMs);
    setSyncScheduleIntervalMixed(false);
  }

  function testSource(source: Source): Promise<void> {
    return runDataConnectionOperation("test_source", source.id, {
      refreshRegistry: true
    });
  }

  function checkAgent(agent: Agent) {
    void runDataConnectionOperation("check_agent", agent.id);
  }

  function testWebhook(webhook: Webhook) {
    void runDataConnectionOperation("test_webhook", webhook.id);
  }

  function validateConfig() {
    if (!dataConnection) return;
    void runDataConnectionOperation("validate_config", undefined);
  }

  return {
    operationLog,
    operationError,
    operationPending: (operationType: DataConnectionOperationType, targetId?: string) =>
      operationPendingKeys.has(dataConnectionOperationPendingKey(operationType, targetId)),
    runnableSyncIdSet,
    selectedSyncIds,
    showOperationLog,
    showSyncPlanner,
    syncPlannerCounts: syncPlannerView.counts,
    syncPlannerQuery,
    syncPlannerSourceId,
    syncRunPending,
    syncRunPendingIds,
    syncRunProgressById,
    syncScheduleBySyncId,
    syncScheduleDrainPending,
    syncScheduleLoading,
    syncScheduleIntervalMs,
    syncScheduleIntervalMixed,
    syncSchedulePendingIds,
    syncPlannerVisibleSyncs: syncPlannerView.visibleSyncs,
    writeBackProposalLoading: writeBackProposalLoading || writeBackDrainPending,
    writeBackProposalPendingIds,
    writeBackProposalSummary,
    writeBackProposals,
    approveWriteBackProposal,
    checkAgent,
    clearSyncSelection: () => setSelectedSyncIds(new Set()),
    clearOperationLog: () => setOperationLog([]),
    clearOperationError: () => setOperationError(null),
    closeSyncPlanner: () => {
      setShowSyncPlanner(false);
      setSyncPlannerSourceId(null);
      setSyncPlannerObjectRefs([]);
      setSyncPlannerQuery("");
    },
    openSyncPlanner,
    planConnectorWriteBack,
    drainWriteBackProjectionWorker,
    drainWriteBackProposals,
    executeWriteBackProposal,
    reconcileWriteBackProposal,
    rejectWriteBackProposal,
    refreshWriteBackProposals,
    runSelectedSyncs,
    runSync,
    saveSyncConfiguration,
    saveSyncSchedulePolicy,
    removeSyncSchedule,
    scheduleSelectedSyncs,
    setSyncScheduleStatus,
    setSyncScheduleIntervalMs: selectSyncScheduleInterval,
    selectAllRunnableSyncs,
    testSource,
    testWebhook,
    setSyncPlannerQuery,
    drainDueSyncSchedules,
    toggleOperationLog: () => setShowOperationLog((visible) => !visible),
    toggleSyncSelection,
    validateConfig
  };
}

function dataConnectionOperationPendingKey(operationType: DataConnectionOperationType, targetId?: string): string {
  return `${operationType}:${targetId ?? ""}`;
}

export type DataConnectionOperationsController = ReturnType<typeof useDataConnectionOperationsController>;

function decisionReason(input: WriteBackProposalDecisionInput, fallback: string): string {
  return optionalDecisionText(input.reason) ?? fallback;
}

function optionalDecisionText(value: string | undefined): string | undefined {
  const trimmed = String(value ?? "").trim();
  return trimmed.length ? trimmed : undefined;
}

function uniqueObjectRefs(objectRefs: string[]): string[] {
  const refs: string[] = [];
  const seen = new Set<string>();
  for (const ref of objectRefs.map((value) => String(value ?? "").trim()).filter(Boolean)) {
    if (seen.has(ref)) continue;
    seen.add(ref);
    refs.push(ref);
  }
  return refs;
}

function connectorSourceTypeIdForSource(source: Pick<Source, "kind">): string | null {
  if (source.kind === "codebeamer_rest" || source.kind === "codebeamer-rest") return "codebeamer-rest";
  if (source.kind === "windchill_wrs" || source.kind === "windchill-wrs") return "windchill-wrs";
  return null;
}

function emptyWriteBackProposalSummary(): DataConnectionWriteBackProposalQueueSummary {
  return {
    total: 0,
    review: 0,
    approved: 0,
    runnable: 0,
    waitingRetry: 0,
    failed: 0,
    executed: 0,
    rejected: 0,
    fieldConflicts: 0,
    editedResolutions: 0
  };
}
