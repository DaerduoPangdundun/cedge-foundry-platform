import { useEffect, useMemo, useState } from "react";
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
  const [syncRunPending, setSyncRunPending] = useState(false);
  const [syncRunPendingIds, setSyncRunPendingIds] = useState<Set<string>>(new Set());
  const [syncRunProgressById, setSyncRunProgressById] = useState<ReadonlyMap<string, DataConnectionSyncRunProgress>>(new Map());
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
    setSyncSchedules([]);
    setSyncSchedulePendingIds(new Set());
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
    if (!currentProjectId) {
      setSyncScheduleLoading(false);
      setSyncSchedules([]);
      return undefined;
    }
    let cancelled = false;
    setSyncScheduleLoading(true);
    loadDataConnectionSyncSchedules(currentProjectId, 100)
      .then((response) => {
        if (!cancelled) setSyncSchedules(response.items);
      })
      .catch(() => {
        if (!cancelled) setSyncSchedules([]);
      })
      .finally(() => {
        if (!cancelled) setSyncScheduleLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [currentProjectId]);

  useEffect(() => {
    if (!currentProjectId) {
      setWriteBackProposalLoading(false);
      setWriteBackProposals([]);
      setWriteBackProposalSummary(emptyWriteBackProposalSummary());
      return undefined;
    }
    let cancelled = false;
    setWriteBackProposalLoading(true);
    loadDataConnectionWriteBackProposals(currentProjectId, 20)
      .then((response) => {
        if (!cancelled) {
          setWriteBackProposals(response.proposals);
          setWriteBackProposalSummary(response.summary);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setWriteBackProposals([]);
          setWriteBackProposalSummary(emptyWriteBackProposalSummary());
        }
      })
      .finally(() => {
        if (!cancelled) setWriteBackProposalLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [currentProjectId]);

  useEffect(() => {
    setSelectedSyncIds((current) => pruneSelectedSyncIds(current, runnableSyncIdSet));
  }, [runnableSyncIdSet]);

  function addOperations(operations: OperationRecordPayload[]) {
    const records = operationRecordsFromPayloads(operations, operationTimeLabel(new Date(), i18n.locale), Date.now());
    setOperationLog((current) => mergeOperationLog(current, records));
  }

  function reportOperationError(error: unknown) {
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
    const records = schedules.map((schedule) => operationFromSyncSchedule(schedule, i18n));
    setOperationLog((current) => mergeOperationLog(current, records));
  }

  function replaceWriteBackProposal(proposal: DataConnectionWriteBackProposalRecord) {
    setWriteBackProposals((current) => {
      const next = current.filter((item) => item.proposalId !== proposal.proposalId);
      return [proposal, ...next].sort((left, right) => right.createdAt.localeCompare(left.createdAt));
    });
  }

  async function refreshWriteBackProposals() {
    if (!currentProjectId) {
      setWriteBackProposalLoading(false);
      setWriteBackProposals([]);
      setWriteBackProposalSummary(emptyWriteBackProposalSummary());
      return;
    }
    setWriteBackProposalLoading(true);
    try {
      const response = await loadDataConnectionWriteBackProposals(currentProjectId, 20);
      setWriteBackProposals(response.proposals);
      setWriteBackProposalSummary(response.summary);
    } catch {
      setWriteBackProposals([]);
      setWriteBackProposalSummary(emptyWriteBackProposalSummary());
    } finally {
      setWriteBackProposalLoading(false);
    }
  }

  async function withProposalPending(proposalId: string, task: () => Promise<void>) {
    setWriteBackProposalPendingIds((current) => new Set(current).add(proposalId));
    try {
      await task();
    } finally {
      setWriteBackProposalPendingIds((current) => {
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
    setOperationError(null);
    const pendingKey = dataConnectionOperationPendingKey(operationType, targetId);
    setOperationPendingKeys((current) => new Set(current).add(pendingKey));
    try {
      const response = await requestDataConnectionOperation({
        operationType,
        projectId: currentProjectId,
        targetId
      });
      addBackendOperations([response.operation]);
      if (options.refreshRegistry) onDataConnectionChanged?.();
    } catch (error) {
      reportOperationError(error);
    } finally {
      setOperationPendingKeys((current) => {
        const next = new Set(current);
        next.delete(pendingKey);
        return next;
      });
    }
  }

  async function runSyncIds(
    syncIds: string[],
    options: DataConnectionRunSyncOptions = {},
    displaySyncIds: string[] = syncIds
  ): Promise<boolean> {
    setOperationError(null);
    setSyncRunPending(true);
    setSyncRunPendingIds(new Set(displaySyncIds));
    setSyncRunProgressById(new Map(displaySyncIds.map((syncId) => [syncId, dataConnectionSyncRunProgress("planning")])));
    const objectRefs = options.objectRefs ?? [];
    try {
      const plan = await requestDataConnectionSyncPlan(syncIds, currentProjectId, objectRefs, options.transactionType);
      if (!addPlanOperation(plan)) return false;
      setSyncRunProgressById(new Map(displaySyncIds.map((syncId) => [syncId, dataConnectionSyncRunProgress("running")])));
      const response = await requestDataConnectionSyncRun(syncIds, currentProjectId, objectRefs, options.transactionType, {
        dryRun: options.dryRun ?? false
      });
      if (response.runs.length) {
        addRunOperations(response.runs);
        onDataConnectionChanged?.();
        return response.runs.every((run) => run.status === "completed");
      } else {
        reportOperationError(i18n.t("dataConnection.noSyncsSelected"));
        return false;
      }
    } catch (error) {
      reportOperationError(error);
      return false;
    } finally {
      setSyncRunProgressById(new Map());
      setSyncRunPendingIds(new Set());
      setSyncRunPending(false);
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
    onDataConnectionChanged?.();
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
    const sourceTypeId = connectorSourceTypeIdForSource(source);
    if (!sourceTypeId) {
      reportOperationError(i18n.t("dataConnection.writebackUnsupportedSource"));
      return;
    }

    setSyncRunPending(true);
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
      addBackendOperations([response.operation]);
      if (response.proposal) {
        void refreshWriteBackProposals();
      }
    } catch (error) {
      reportOperationError(error);
    } finally {
      setSyncRunPending(false);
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

  async function drainWriteBackProposals() {
    setWriteBackProposalLoading(true);
    try {
      const response = await drainDataConnectionWriteBackProposals({
        projectId: currentProjectId,
        reason: i18n.t("dataConnection.writebackDryRunJustification")
      });
      response.executions.forEach((execution) => replaceWriteBackProposal(execution.proposal));
      addBackendOperations(response.executions.map((execution) => execution.operation));
      const refreshed = await loadDataConnectionWriteBackProposals(currentProjectId, 20);
      setWriteBackProposals(refreshed.proposals);
      setWriteBackProposalSummary(refreshed.summary);
    } catch (error) {
      addWriteBackProposalError(i18n.t("dataConnection.operationWritebackRecords"), error);
    } finally {
      setWriteBackProposalLoading(false);
    }
  }

  async function drainWriteBackProjectionWorker() {
    setWriteBackProposalLoading(true);
    try {
      const response = await drainDataConnectionWriteBackProjectionWorker({ maxBatchesPerWorker: 1 });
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
      const refreshed = await loadDataConnectionWriteBackProposals(currentProjectId, 20);
      setWriteBackProposals(refreshed.proposals);
      setWriteBackProposalSummary(refreshed.summary);
    } catch (error) {
      addWriteBackProposalError(i18n.t("dataConnection.writebackProjectionWorker"), error);
    } finally {
      setWriteBackProposalLoading(false);
    }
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
    return await runSyncIds([sync.connectorSyncId ?? sync.id], options, [sync.id]);
  }

  async function runSelectedSyncs() {
    if (!dataConnection) return;
    const selected = selectedRunnableSyncs(syncPlannerSyncs, selectedSyncIds, sourceMap);
    if (!selected.length) {
      reportOperationError(i18n.t("dataConnection.noSyncsSelected"));
      return;
    }
    await runSyncIds(selected.map((sync) => sync.connectorSyncId ?? sync.id), {
      dryRun: true,
      objectRefs: syncPlannerObjectRefs
    }, selected.map((sync) => sync.id));
    setShowSyncPlanner(false);
    setSyncPlannerObjectRefs([]);
  }

  async function refreshSyncSchedules() {
    setSyncScheduleLoading(true);
    try {
      const response = await loadDataConnectionSyncSchedules(currentProjectId, 100);
      setSyncSchedules(response.items);
    } catch {
      setSyncSchedules([]);
    } finally {
      setSyncScheduleLoading(false);
    }
  }

  async function scheduleSelectedSyncs() {
    if (!dataConnection) return;
    const selected = selectedRunnableSyncs(syncPlannerSyncs, selectedSyncIds, sourceMap);
    if (!selected.length) {
      reportOperationError(i18n.t("dataConnection.noSyncsSelected"));
      return;
    }

    const pendingIds = selected.map((sync) => sync.id);
    setSyncSchedulePendingIds((current) => new Set([...current, ...pendingIds]));
    try {
      const nextRunAt = new Date(Date.now() + syncScheduleIntervalMs).toISOString();
      const upserted = await mapWithConcurrency(
        selected,
        DATA_CONNECTION_SCHEDULE_UPSERT_CONCURRENCY,
        async (sync) => {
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
          });
          return response.schedule;
        }
      );
      setSyncSchedules((current) => mergeSyncSchedules(current, upserted));
      addScheduleOperations(upserted);
    } catch (error) {
      reportOperationError(error);
    } finally {
      setSyncSchedulePendingIds((current) => {
        const next = new Set(current);
        pendingIds.forEach((syncId) => next.delete(syncId));
        return next;
      });
    }
  }

  async function setSyncScheduleStatus(
    schedule: DataConnectionSyncScheduleRecord,
    status: Extract<DataConnectionSyncScheduleStatus, "active" | "paused">
  ) {
    setSyncSchedulePendingIds((current) => new Set([...current, schedule.syncId]));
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
      setSyncSchedules((current) => mergeSyncSchedules(current, [response.schedule]));
      addScheduleOperations([response.schedule]);
    } catch (error) {
      reportOperationError(error);
    } finally {
      setSyncSchedulePendingIds((current) => {
        const next = new Set(current);
        next.delete(schedule.syncId);
        return next;
      });
    }
  }

  async function saveSyncSchedulePolicy(
    schedule: DataConnectionSyncScheduleRecord,
    operationalPolicy: DataConnectionSyncScheduleOperationalPolicy
  ) {
    setSyncSchedulePendingIds((current) => new Set([...current, schedule.syncId]));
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
      setSyncSchedules((current) => mergeSyncSchedules(current, [response.schedule]));
      addScheduleOperations([response.schedule]);
    } catch (error) {
      reportOperationError(error);
      throw error;
    } finally {
      setSyncSchedulePendingIds((current) => {
        const next = new Set(current);
        next.delete(schedule.syncId);
        return next;
      });
    }
  }

  async function removeSyncSchedule(schedule: DataConnectionSyncScheduleRecord) {
    setSyncSchedulePendingIds((current) => new Set([...current, schedule.syncId]));
    try {
      await deleteDataConnectionSyncSchedule(currentProjectId, schedule.scheduleId);
      setSyncSchedules((current) => current.filter((candidate) => candidate.scheduleId !== schedule.scheduleId));
    } catch (error) {
      reportOperationError(error);
    } finally {
      setSyncSchedulePendingIds((current) => {
        const next = new Set(current);
        next.delete(schedule.syncId);
        return next;
      });
    }
  }

  async function drainDueSyncSchedules() {
    setSyncScheduleDrainPending(true);
    try {
      const response = await drainDataConnectionSyncSchedules({
        dryRun: false,
        limit: 10,
        projectId: currentProjectId,
        scheduleIds: syncPlannerSyncs
          .map((sync) => syncScheduleBySyncId.get(sync.id)?.scheduleId)
          .filter((scheduleId): scheduleId is string => Boolean(scheduleId))
      });
      setSyncSchedules((current) => mergeSyncSchedules(current, response.schedules));
      if (response.runs.length) {
        addRunOperations(response.runs);
        onDataConnectionChanged?.();
      }
      setOperationLog((current) => mergeOperationLog(current, [operationFromSyncScheduleDrain(response, i18n)]));
      void refreshSyncSchedules();
    } catch (error) {
      reportOperationError(error);
    } finally {
      setSyncScheduleDrainPending(false);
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
    writeBackProposalLoading,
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
