import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type Dispatch,
  type SetStateAction
} from "react";
import type { I18nApi } from "../../../i18n";
import type {
  DataConnectionSyncRunExecutionScope,
  DataConnectionSyncRunRecord,
  DataConnectionSyncRunResponse
} from "../../../shared/types";
import type { ScopedPipelineUrl } from "../clients/pipelineApiClient";
import { loadPipelineRuns, runPipelineSyncs } from "../clients/pipelineDataConnectionClient";
import type {
  PipelineSyncReadMode,
  PipelineSyncTransactionType,
  Source,
  Sync
} from "../core/pipelineTypes";
import { pipelineSyncTransactionType } from "../domain/pipelineSyncReadModeModel";

export interface PipelineRunSyncSelectionInput {
  activeSyncId: string | null;
  runnableSyncIds: string[];
  selectedSyncIds: string[];
}

export interface PipelineRunSyncBatch {
  syncIds: string[];
  transactionType: PipelineSyncTransactionType;
}

export interface PipelineRunStrategySummary {
  incremental: number;
  snapshot: number;
  syncIds: string[];
  total: number;
}

export interface UsePipelineRunsControllerInput {
  activeBranchName: string;
  i18n: I18nApi;
  onNotice: (notice: string | null) => void;
  onRunCompleted?: (response: DataConnectionSyncRunResponse) => void;
  scopedPipelineUrl: ScopedPipelineUrl;
  sources: Source[];
  syncs: Sync[];
  syncReadModes: Record<string, PipelineSyncReadMode>;
}

export interface PipelineRunsController {
  running: boolean;
  runnableSyncIds: string[];
  runs: DataConnectionSyncRunRecord[];
  selectedRunnableCount: number;
  selectedSyncIds: string[];
  runSelectedSyncs: (activeSyncId: string | null, executionScope?: DataConnectionSyncRunExecutionScope) => Promise<void>;
  setRunning: Dispatch<SetStateAction<boolean>>;
  setSelectedSyncIds: Dispatch<SetStateAction<string[]>>;
}

const PIPELINE_SOURCE_HEALTH_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export function runnablePipelineSyncIds(
  syncs: Sync[],
  sources: Source[] = [],
  nowMs = Date.now()
): string[] {
  const sourceById = new Map(sources.map((source) => [source.id, source]));
  return syncs.filter((sync) => {
    if (sync.status !== "ready" || sync.blockers.length) return false;
    if (sync.readiness?.missingObjectRefs.length || sync.readiness?.unknownDomains.length) return false;
    if (!sources.length) return true;
    const source = sourceById.get(sync.sourceId);
    if (!source || source.status !== "ready" || !source.health.configured) return false;
    const lastCheckedAtMs = source.health.lastCheckedAt
      ? Date.parse(source.health.lastCheckedAt)
      : NaN;
    return !Number.isFinite(lastCheckedAtMs)
      || nowMs - lastCheckedAtMs <= PIPELINE_SOURCE_HEALTH_MAX_AGE_MS;
  }).map((sync) => sync.id);
}

export function pipelineRunSyncSelection({
  activeSyncId,
  runnableSyncIds,
  selectedSyncIds
}: PipelineRunSyncSelectionInput): string[] {
  const runnableSyncIdSet = new Set(runnableSyncIds);
  const selectedRunnableSyncIds = selectedSyncIds.filter((syncId) => runnableSyncIdSet.has(syncId));
  if (selectedRunnableSyncIds.length) return selectedRunnableSyncIds;
  if (activeSyncId && runnableSyncIdSet.has(activeSyncId)) return [activeSyncId];
  return [];
}

export function pipelineRunSyncBatches(
  syncIds: string[],
  syncReadModes: Record<string, PipelineSyncReadMode>
): PipelineRunSyncBatch[] {
  const batches: PipelineRunSyncBatch[] = [];
  const effectiveSyncReadModes = syncReadModes ?? {};
  for (const syncId of syncIds) {
    const transactionType = pipelineSyncTransactionType(effectiveSyncReadModes[syncId]);
    const batch = batches.find((candidate) => candidate.transactionType === transactionType);
    if (batch) {
      batch.syncIds.push(syncId);
    } else {
      batches.push({ syncIds: [syncId], transactionType });
    }
  }
  return batches;
}

export function pipelineRunStrategySummary(input: PipelineRunSyncSelectionInput & {
  syncReadModes: Record<string, PipelineSyncReadMode>;
}): PipelineRunStrategySummary {
  const syncIds = pipelineRunSyncSelection(input);
  const batches = pipelineRunSyncBatches(syncIds, input.syncReadModes ?? {});
  const snapshot = batches.find((batch) => batch.transactionType === "snapshot")?.syncIds.length ?? 0;
  const incremental = batches.find((batch) => batch.transactionType === "append")?.syncIds.length ?? 0;
  return {
    incremental,
    snapshot,
    syncIds,
    total: syncIds.length
  };
}

export function mergePipelineSyncRunResponses(
  responses: DataConnectionSyncRunResponse[]
): DataConnectionSyncRunResponse {
  const [first] = responses;
  return {
    ok: responses.every((response) => response.ok),
    kind: "data_connection_sync_run",
    generatedAt: first?.generatedAt ?? new Date(0).toISOString(),
    root: first?.root ?? "/",
    runs: responses.flatMap((response) => response.runs),
    snapshots: responses.flatMap((response) => response.snapshots ?? []),
    summary: {
      requested: responses.reduce((sum, response) => sum + response.summary.requested, 0),
      completed: responses.reduce((sum, response) => sum + response.summary.completed, 0),
      blocked: responses.reduce((sum, response) => sum + response.summary.blocked, 0),
      queued: responses.reduce((sum, response) => sum + response.summary.queued, 0),
      rows: responses.reduce((sum, response) => sum + response.summary.rows, 0)
    }
  };
}

export function usePipelineRunsController({
  activeBranchName,
  i18n,
  onNotice,
  onRunCompleted,
  scopedPipelineUrl,
  sources,
  syncs,
  syncReadModes
}: UsePipelineRunsControllerInput): PipelineRunsController {
  const [selectedSyncIds, setSelectedSyncIds] = useState<string[]>([]);
  const [runs, setRuns] = useState<DataConnectionSyncRunRecord[]>([]);
  const [running, setRunning] = useState(false);
  const runnableSyncIds = useMemo(
    () => runnablePipelineSyncIds(syncs, sources),
    [sources, syncs]
  );
  const runnableSyncIdSet = useMemo(() => new Set(runnableSyncIds), [runnableSyncIds]);
  const selectedRunnableCount = useMemo(
    () => selectedSyncIds.filter((syncId) => runnableSyncIdSet.has(syncId)).length,
    [runnableSyncIdSet, selectedSyncIds]
  );

  useEffect(() => {
    const controller = new AbortController();
    loadPipelineRuns(scopedPipelineUrl, 12, activeBranchName, controller.signal)
      .then((response) => {
        if (!controller.signal.aborted) setRuns(response.items);
      })
      .catch(() => {
        if (!controller.signal.aborted) setRuns([]);
      });
    return () => controller.abort();
  }, [activeBranchName, scopedPipelineUrl]);

  const runSelectedSyncs = useCallback(async (
    activeSyncId: string | null,
    executionScope?: DataConnectionSyncRunExecutionScope
  ) => {
    const syncIds = pipelineRunSyncSelection({
      activeSyncId,
      runnableSyncIds,
      selectedSyncIds
    });

    if (!syncIds.length) {
      onNotice(i18n.t("pipeline.notice.noRunnable"));
      return;
    }
    setRunning(true);
    onNotice(null);
    try {
      const results: DataConnectionSyncRunResponse[] = [];
      for (const batch of pipelineRunSyncBatches(syncIds, syncReadModes ?? {})) {
        results.push(await runPipelineSyncs(
          scopedPipelineUrl,
          batch.syncIds,
          batch.transactionType,
          false,
          executionScope,
          activeBranchName
        ));
      }
      const result = mergePipelineSyncRunResponses(results);
      setRuns((current) => [...result.runs, ...current].slice(0, 12));
      onRunCompleted?.(result);
      onNotice(i18n.t("pipeline.notice.recordedRuns", {
        requested: i18n.number(result.summary.requested),
        completed: i18n.number(result.summary.completed),
        blocked: i18n.number(result.summary.blocked)
      }));
    } catch (err) {
      onNotice(err instanceof Error ? err.message : i18n.t("pipeline.notice.runFailed"));
    } finally {
      setRunning(false);
    }
  }, [
    activeBranchName,
    i18n,
    onNotice,
    onRunCompleted,
    runnableSyncIds,
    scopedPipelineUrl,
    selectedSyncIds,
    syncReadModes
  ]);

  return {
    running,
    runnableSyncIds,
    runs,
    selectedRunnableCount,
    selectedSyncIds,
    runSelectedSyncs,
    setRunning,
    setSelectedSyncIds
  };
}
