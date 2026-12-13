import type {
  DataConnectionMirroredDatasetRowEventRecord,
  DataConnectionSyncRunCursor,
  DataConnectionSyncRunRecord
} from "#shared/data-connection";
import type {
  PipelineDefaultWriteModeEvidence,
  PipelineSyncReadMode
} from "#shared/pipeline";
import type { PlatformDataConnectionService } from "../../core/runtime/platform_runtime_services.js";
import { mapWithConcurrency } from "../../core/limits/platform_concurrency.js";
import type { DataConnectionMirrorDatasetPersistence } from "../../data_connection/storage/data_connection_mirror_dataset_persistence.js";
import type { DataConnectionProjectScope } from "../../data_connection/scope/project_scope.js";
import { syncRunFinishedAfter } from "../../data_connection/scope/sync_run_window.js";

export const PIPELINE_INCREMENTAL_SYNC_WINDOW_CONCURRENCY = 8;

interface PipelineIncrementalSyncWindow {
  evidence: PipelineDefaultWriteModeEvidence;
  events: DataConnectionMirroredDatasetRowEventRecord[];
}

export interface PipelineIncrementalWriteWindow {
  bySyncId: Map<string, PipelineIncrementalSyncWindow>;
}

async function syncRunsSince(
  dataConnection: PlatformDataConnectionService,
  syncId: string,
  since: string,
  scope: DataConnectionProjectScope
): Promise<DataConnectionSyncRunRecord[]> {
  const runs: DataConnectionSyncRunRecord[] = [];
  let cursor: DataConnectionSyncRunCursor | undefined;
  const seenCursors = new Set<string>();
  do {
    const page = await dataConnection.listRuns(200, { ...scope, syncId, finishedAfter: since, ...(cursor ? { cursor } : {}) });
    runs.push(...page.items.filter((run) => syncRunFinishedAfter(run.finishedAt, since)));
    const next = page.page.nextCursor;
    // Runs are paged by start time. A long-running sync can finish after the
    // build even beyond an old or authorization-filtered page.
    if (!next) break;
    const cursorKey = JSON.stringify([next.startedAt, next.runId]);
    if (seenCursors.has(cursorKey)) throw new Error("Pipeline incremental sync run cursor did not advance.");
    seenCursors.add(cursorKey);
    cursor = next;
  } while (cursor);
  return runs;
}

async function syncWindow(input: {
  dataConnection: PlatformDataConnectionService;
  mirrorDataset?: DataConnectionMirrorDatasetPersistence;
  namespace: string;
  previousBuildAt?: string;
  scope: DataConnectionProjectScope;
  syncId: string;
  eventConcurrency: number;
}): Promise<PipelineIncrementalSyncWindow> {
  if (!input.previousBuildAt) return {
    events: [],
    evidence: {
      incrementalSyncIds: [input.syncId],
      runs: [],
      appendEligible: false,
      deltaMaterialized: false,
      reasons: ["No previous successful pipeline build exists; initialize with a SNAPSHOT transaction."]
    }
  };
  const mirrorDataset = input.mirrorDataset;
  if (!mirrorDataset) return {
    events: [],
    evidence: {
      previousBuildAt: input.previousBuildAt,
      incrementalSyncIds: [input.syncId],
      runs: [],
      appendEligible: false,
      deltaMaterialized: false,
      reasons: ["Data Connection mirror row-event persistence is unavailable."]
    }
  };

  const runs = await syncRunsSince(input.dataConnection, input.syncId, input.previousBuildAt, input.scope);
  const events: DataConnectionMirroredDatasetRowEventRecord[] = [];
  const evidenceRuns = [];
  const reasons: string[] = [];
  // Preserve history order even when later reads finish first. Stop scheduling
  // additional pages on failure instead of draining the remaining history.
  for (let offset = 0; offset < runs.length; offset += input.eventConcurrency) {
    const batch = runs.slice(offset, offset + input.eventConcurrency);
    const pages = await Promise.all(batch.map(run =>
      mirrorDataset.listRowEvents(input.namespace, 1_000, { ...input.scope, runId: run.runId })
    ));
    for (const [index, run] of batch.entries()) {
      const runEvents = pages[index]!;
      evidenceRuns.push({
        syncId: input.syncId,
        runId: run.runId,
        transactionType: run.transactionType,
        status: run.status,
        finishedAt: run.finishedAt,
        ...(run.rows !== undefined ? { rowCount: run.rows } : {}),
        mirroredEventCount: runEvents.length
      });
      if (run.status !== "completed") reasons.push(`Sync run ${run.runId} is ${run.status}.`);
      if (run.dryRun) reasons.push(`Sync run ${run.runId} was a dry run.`);
      if (run.transactionType !== "append") reasons.push(`Sync run ${run.runId} used ${run.transactionType ?? "unknown"} semantics.`);
      if (runEvents.some((event) => event.operation !== "upsert")) reasons.push(`Sync run ${run.runId} contains non-additive row events.`);
      const uniqueEvents = new Set(runEvents.map(item => JSON.stringify([item.mirrorId, item.eventId])));
      if (uniqueEvents.size !== runEvents.length) reasons.push(`Sync run ${run.runId} contains duplicate mirror events.`);
      if ((run.rows !== undefined && runEvents.length < run.rows) || (run.rows === undefined && runEvents.length === 1_000)) {
        reasons.push(`Sync run ${run.runId} has incomplete mirrored row-event evidence.`);
      }
      // Keep counts for diagnostics without retaining unusable payloads for a snapshot.
      if (reasons.length) events.length = 0;
      else events.push(...runEvents);
    }
  }
  return {
    events,
    evidence: {
      previousBuildAt: input.previousBuildAt,
      incrementalSyncIds: [input.syncId],
      runs: evidenceRuns,
      appendEligible: reasons.length === 0,
      deltaMaterialized: false,
      reasons: reasons.length ? [...new Set(reasons)] : ["All incremental input transactions since the previous build are complete APPEND transactions."]
    }
  };
}

export async function buildPipelineIncrementalWriteWindow(input: {
  dataConnection: PlatformDataConnectionService;
  mirrorDataset?: DataConnectionMirrorDatasetPersistence;
  namespace: string;
  previousBuildAt?: string;
  scope: DataConnectionProjectScope;
  syncReadModes?: Record<string, PipelineSyncReadMode>;
}): Promise<PipelineIncrementalWriteWindow> {
  const syncIds = Object.entries(input.syncReadModes ?? {})
    .filter(([, mode]) => mode === "incremental")
    .map(([syncId]) => syncId);
  // Divide one database budget between independent syncs and their runs.
  const eventConcurrency = Math.max(1, Math.floor(PIPELINE_INCREMENTAL_SYNC_WINDOW_CONCURRENCY / Math.max(1, syncIds.length)));
  const entries = await mapWithConcurrency(syncIds, PIPELINE_INCREMENTAL_SYNC_WINDOW_CONCURRENCY, async (syncId) => [
    syncId,
    await syncWindow({ ...input, syncId, eventConcurrency })
  ] as const);
  return { bySyncId: new Map(entries) };
}

export function pipelineDefaultWriteModeEvidence(
  window: PipelineIncrementalWriteWindow,
  syncIds: string[],
  deltaMaterialized: boolean
): PipelineDefaultWriteModeEvidence | undefined {
  const selected = [...new Set(syncIds)].flatMap((syncId) => {
    const value = window.bySyncId.get(syncId);
    return value ? [value] : [];
  });
  if (!selected.length) return undefined;
  return {
    ...(selected[0]?.evidence.previousBuildAt ? { previousBuildAt: selected[0].evidence.previousBuildAt } : {}),
    incrementalSyncIds: selected.flatMap((item) => item.evidence.incrementalSyncIds),
    runs: selected.flatMap((item) => item.evidence.runs),
    appendEligible: selected.every((item) => item.evidence.appendEligible),
    deltaMaterialized,
    reasons: [...new Set(selected.flatMap((item) => item.evidence.reasons))]
  };
}

export function pipelineIncrementalEvents(
  window: PipelineIncrementalWriteWindow,
  syncId: string
): DataConnectionMirroredDatasetRowEventRecord[] | undefined {
  const selected = window.bySyncId.get(syncId);
  return selected?.evidence.appendEligible ? selected.events : undefined;
}
