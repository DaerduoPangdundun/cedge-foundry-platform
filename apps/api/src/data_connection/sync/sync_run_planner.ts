import { randomUUID } from "node:crypto";
import type {
  DataConnectionRegistryResponse,
  DataConnectionSource,
  DataConnectionSync,
  DataConnectionSyncRunRecord,
  DataConnectionSyncRunRequest,
  DataConnectionSyncRunResponse
} from "#shared/data-connection";
import type { DataConnectionProjectScope } from "../scope/project_scope.js";
import { dataConnectionScopeFromRecord } from "../scope/scope.js";
import {
  buildDataConnectionSyncSnapshot,
  dataConnectionSourceInstanceId,
  dataConnectionSyncSnapshotId
} from "./lineage.js";
import { dataConnectionSyncTransactionType } from "./transaction_type.js";

export interface DataConnectionSyncRunPlannerOptions {
  now?: () => string;
  randomId?: () => string;
  signal?: AbortSignal;
}

export interface PlannedDataConnectionSyncRuns {
  runs: DataConnectionSyncRunRecord[];
  snapshots: NonNullable<DataConnectionSyncRunResponse["snapshots"]>;
  summary: DataConnectionSyncRunResponse["summary"];
}

interface SyncRunPlanningContext {
  dryRun: boolean;
  scope: DataConnectionProjectScope;
  startedAt: string;
  now: () => string;
  randomId: () => string;
  request: DataConnectionSyncRunRequest;
}

function syncRunArtifactScope(
  scope: DataConnectionProjectScope
): Pick<DataConnectionSyncRunRecord, "projectId" | "resourceId" | "resourceType" | "branchName"> {
  return {
    ...(scope.projectId ? { projectId: scope.projectId } : {}),
    ...(scope.resourceId ? { resourceId: scope.resourceId } : {}),
    ...(scope.resourceType ? { resourceType: scope.resourceType } : {}),
    ...(scope.branchName ? { branchName: scope.branchName } : {})
  };
}

function summarizeSyncRuns(runs: DataConnectionSyncRunRecord[]): DataConnectionSyncRunResponse["summary"] {
  return {
    requested: runs.length,
    completed: runs.filter((run) => run.status === "completed").length,
    blocked: runs.filter((run) => run.status === "blocked").length,
    queued: runs.filter((run) => run.status === "queued").length,
    rows: runs.reduce((total, run) => total + (run.rows ?? 0), 0)
  };
}

function uniqueSyncIds(syncIds: string[]): string[] {
  const seen = new Set<string>();
  const values: string[] = [];
  for (const syncId of syncIds.map((value) => String(value ?? "").trim()).filter(Boolean)) {
    if (seen.has(syncId)) continue;
    seen.add(syncId);
    values.push(syncId);
  }
  return values;
}

function plannedRunDetail(sync: DataConnectionSync, dryRun: boolean): string {
  if (sync.status === "planned") {
    return "Sync is planned and has been queued as a governed Data Connection run record.";
  }
  if (sync.blockers.length) {
    return dryRun
      ? `Dry-run plan recorded with ${sync.blockers.length} known blocker or warning item(s).`
      : `Run request recorded with ${sync.blockers.length} known blocker or warning item(s).`;
  }
  return dryRun
    ? "Dry-run sync plan recorded; no external source mutation was performed."
    : "On-demand sync run record created; execution remains governed by source-specific tools.";
}

function buildSyncRunRecord(
  sync: DataConnectionSync,
  source: DataConnectionSource,
  context: SyncRunPlanningContext
): DataConnectionSyncRunRecord {
  const blocked = sync.status === "blocked" || source.status === "blocked";
  const status = blocked ? "blocked" : sync.status === "planned" ? "queued" : "completed";
  const runId = context.randomId();
  return {
    runId,
    ...syncRunArtifactScope(context.scope),
    sourceInstanceId: dataConnectionSourceInstanceId(source.id),
    snapshotId: dataConnectionSyncSnapshotId(runId),
    syncId: sync.id,
    syncName: sync.name,
    sourceId: source.id,
    sourceName: source.name,
    status,
    mode: sync.mode,
    transactionType: dataConnectionSyncTransactionType({ request: context.request, sync }),
    ...(context.request.executionScope ? { executionScope: context.request.executionScope } : {}),
    ...syncRunObjectRefFields(context.request, sync),
    target: sync.target,
    dryRun: context.dryRun,
    rows: status === "completed" ? sync.rows : undefined,
    startedAt: context.startedAt,
    finishedAt: context.now(),
    detail: blocked
      ? sync.blockers[0] ?? source.health.diagnostics[0] ?? "Sync is blocked by source health or connection policy."
      : plannedRunDetail(sync, context.dryRun),
    blockers: sync.blockers,
    toolNames: sync.tools
  };
}

function unknownSyncRunRecord(
  syncId: string,
  context: SyncRunPlanningContext
): DataConnectionSyncRunRecord {
  const runId = context.randomId();
  return {
    runId,
    ...syncRunArtifactScope(context.scope),
    sourceInstanceId: dataConnectionSourceInstanceId("unknown"),
    snapshotId: dataConnectionSyncSnapshotId(runId),
    syncId,
    syncName: syncId,
    sourceId: "unknown",
    sourceName: "Unknown source",
    status: "blocked",
    mode: "manual",
    transactionType: dataConnectionSyncTransactionType({ request: context.request }),
    ...(context.request.executionScope ? { executionScope: context.request.executionScope } : {}),
    ...syncRunObjectRefFields(context.request),
    target: "Data Connection registry",
    dryRun: context.dryRun,
    startedAt: context.startedAt,
    finishedAt: context.now(),
    detail: `Unknown Data Connection sync id: ${syncId}`,
    blockers: [`Unknown Data Connection sync id: ${syncId}`],
    toolNames: []
  };
}

function missingSourceSyncRunRecord(
  sync: DataConnectionSync,
  context: SyncRunPlanningContext
): DataConnectionSyncRunRecord {
  const runId = context.randomId();
  return {
    runId,
    ...syncRunArtifactScope(context.scope),
    sourceInstanceId: dataConnectionSourceInstanceId(sync.sourceId),
    snapshotId: dataConnectionSyncSnapshotId(runId),
    syncId: sync.id,
    syncName: sync.name,
    sourceId: sync.sourceId,
    sourceName: sync.sourceId,
    status: "blocked",
    mode: sync.mode,
    transactionType: dataConnectionSyncTransactionType({ request: context.request, sync }),
    ...(context.request.executionScope ? { executionScope: context.request.executionScope } : {}),
    ...syncRunObjectRefFields(context.request, sync),
    target: sync.target,
    dryRun: context.dryRun,
    startedAt: context.startedAt,
    finishedAt: context.now(),
    detail: `Sync ${sync.id} references unknown source: ${sync.sourceId}`,
    blockers: [`Sync ${sync.id} references unknown source: ${sync.sourceId}`],
    toolNames: sync.tools
  };
}

function syncRunObjectRefFields(
  request: DataConnectionSyncRunRequest,
  sync?: DataConnectionSync
): Pick<DataConnectionSyncRunRecord, "objectRefs"> {
  const refs = request.objectRefs?.length ? request.objectRefs : sync?.objectRefs ?? [];
  const objectRefs = Array.from(new Set(refs.map((value) => String(value ?? "").trim()).filter(Boolean)));
  return objectRefs.length ? { objectRefs } : {};
}

export function planDataConnectionSyncRunsForRegistry(
  registry: DataConnectionRegistryResponse,
  request: DataConnectionSyncRunRequest,
  options: DataConnectionSyncRunPlannerOptions = {}
): PlannedDataConnectionSyncRuns {
  const syncIds = uniqueSyncIds(request.syncIds);
  const runs: DataConnectionSyncRunRecord[] = [];
  if (!syncIds.length) {
    return {
      runs,
      snapshots: [],
      summary: summarizeSyncRuns(runs)
    };
  }

  const syncMap = new Map(registry.syncs.map((sync) => [sync.id, sync]));
  const sourceMap = new Map(registry.sources.map((source) => [source.id, source]));
  const context: SyncRunPlanningContext = {
    dryRun: request.dryRun ?? true,
    scope: dataConnectionScopeFromRecord(request),
    startedAt: (options.now ?? (() => new Date().toISOString()))(),
    now: options.now ?? (() => new Date().toISOString()),
    randomId: options.randomId ?? randomUUID,
    request
  };

  for (const syncId of syncIds) {
    const sync = syncMap.get(syncId);
    if (!sync) {
      runs.push(unknownSyncRunRecord(syncId, context));
      continue;
    }
    const source = sourceMap.get(sync.sourceId);
    if (!source) {
      runs.push(missingSourceSyncRunRecord(sync, context));
      continue;
    }
    runs.push(buildSyncRunRecord(sync, source, context));
  }

  return {
    runs,
    snapshots: runs.map((run) => buildDataConnectionSyncSnapshot(registry, run)),
    summary: summarizeSyncRuns(runs)
  };
}
