import { createHash, randomUUID } from "node:crypto";
import type {
  DataConnectionConnectorDiagnostic,
  DataConnectionConnectorPlanSyncResponse,
  DataConnectionConnectorRunSyncResponse,
  DataConnectionConnectorSyncPlan,
  DataConnectionRegistryResponse,
  DataConnectionSource,
  DataConnectionSourceAccessPolicy,
  DataConnectionSync,
  DataConnectionSyncRunRecord,
  DataConnectionSyncRunRequest,
  DataConnectionSyncRunResponse,
  DataConnectionSyncTransactionType
} from "#shared/data-connection";
import { dataConnectionSourceInstanceId, dataConnectionSyncSnapshotId } from "../sync/lineage.js";
import type { DataConnectionProjectScope } from "../scope/project_scope.js";
import { dataConnectionScopeFromRecord } from "../scope/scope.js";
import {
  uniqueSyncIds,
  type DataConnectionSyncRunPlannerOptions,
  type PlannedDataConnectionSyncRuns
} from "../sync/sync_run_planner.js";
import { dataConnectionSyncTransactionType } from "../sync/transaction_type.js";
import type { DataConnectionConnectorAdapter } from "./adapter.js";
import type { DataConnectionConnectorArtifactStore } from "./connector_artifact_store.js";
import {
  connectorBudgetBlocker,
  createDataConnectionConnectorBudgetRuntime,
  maxConnectorSyncs,
  type DataConnectionConnectorExecutionBudget
} from "./execution_budget.js";
import { createDataConnectionConnectorRegistry } from "./registry.js";
import { connectorTransactionTypeBlocker } from "./transaction_capability.js";
import { sourceAclPublicationBlocker } from "./source_acl_publication_policy.js";

export interface ConnectorSyncExecutorOptions extends DataConnectionSyncRunPlannerOptions {
  budget?: DataConnectionConnectorExecutionBudget;
  artifactStore?: DataConnectionConnectorArtifactStore;
}

export async function planConnectorBackedDataConnectionSyncs(
  registry: DataConnectionRegistryResponse,
  adapters: DataConnectionConnectorAdapter[],
  request: DataConnectionSyncRunRequest,
  options: ConnectorSyncExecutorOptions = {}
): Promise<DataConnectionConnectorPlanSyncResponse> {
  const syncIds = uniqueSyncIds(request.syncIds);
  const maxSyncs = maxConnectorSyncs(options.budget);
  if (maxSyncs !== undefined && syncIds.length > maxSyncs) {
    return budgetExceededPlanResponse(registry, request, syncIds, `Data Connection connector sync budget exceeded: ${syncIds.length}/${maxSyncs}.`);
  }
  const connectorRegistry = createDataConnectionConnectorRegistry({ adapters });
  const syncMap = new Map(registry.syncs.map((sync) => [sync.id, sync]));
  const sourceMap = new Map(registry.sources.map((source) => [source.id, source]));
  const plansBySyncId = new Map<string, DataConnectionConnectorSyncPlan>();
  const groups = new Map<string, {
    adapter: DataConnectionConnectorAdapter;
    source: DataConnectionSource;
    syncs: DataConnectionSync[];
    transactionType: ReturnType<typeof dataConnectionSyncTransactionType>;
  }>();
  const diagnostics: DataConnectionConnectorDiagnostic[] = [];
  const requestObjectRefs = uniqueObjectRefs(request.objectRefs ?? []);
  const connectorIds = new Set<string>();
  const sourceTypeIds = new Set<string>();

  for (const syncId of syncIds) {
    const sync = syncMap.get(syncId);
    const source = sync ? sourceMap.get(sync.sourceId) : undefined;
    const adapter = source
      ? adapters.find((candidate) => candidate.sourceIds?.includes(source.id))
        ?? connectorRegistry.findBySourceTypeId(source.kind)
      : undefined;
    if (!sync || !source || !adapter) {
      plansBySyncId.set(syncId, sync
        ? blockedPlan(sync, ["No connector sync runtime is available for this source."])
        : missingSyncPlan(syncId));
      continue;
    }

    connectorIds.add(adapter.manifest.id);
    sourceTypeIds.add(adapter.manifest.sourceTypeId);
    if (!adapter.sync?.plan) {
      plansBySyncId.set(syncId, blockedPlan(sync, ["Connector runtime does not implement planSync."]));
      continue;
    }
    const sourceAclBlocker = sourceAclPublicationBlocker(source);
    if (sourceAclBlocker) {
      plansBySyncId.set(sync.id, blockedPlan(sync, [sourceAclBlocker]));
      continue;
    }

    const transactionType = dataConnectionSyncTransactionType({ request, sync });
    const transactionBlocker = unsupportedTransactionTypeBlocker(adapter, transactionType);
    if (transactionBlocker) {
      plansBySyncId.set(sync.id, blockedPlan(sync, [transactionBlocker], transactionType));
      continue;
    }
    // A connector plan request has one transaction type. Keep syncs with
    // different resolved contracts in separate groups so a SNAPSHOT plan
    // cannot silently be reused for an APPEND or UPDATE sync in the same
    // source.
    const key = `${adapter.manifest.id}:${adapter.manifest.sourceTypeId}:${source.id}:${transactionType}`;
    const group = groups.get(key);
    if (group) {
      group.syncs.push(sync);
    } else {
      groups.set(key, { adapter, source, syncs: [sync], transactionType });
    }
  }

  const budgetRuntime = createDataConnectionConnectorBudgetRuntime(options.budget, options.signal);
  try {
    for (const group of groups.values()) {
      const budgetError = budgetRuntime.consumeConnectorCall();
      if (budgetError) {
        const blocker = connectorBudgetBlocker(budgetError);
        diagnostics.push(budgetDiagnostic(blocker));
        for (const sync of group.syncs) {
          plansBySyncId.set(sync.id, blockedPlan(sync, [blocker]));
        }
        continue;
      }
      const response = await group.adapter.sync!.plan!({
        operation: "planSync",
        connectorId: group.adapter.manifest.id,
        sourceTypeId: group.adapter.manifest.sourceTypeId,
        ...(request.idempotencyKey ? { idempotencyKey: `${request.idempotencyKey}:plan:${group.source.id}` } : {}),
        sourceId: group.source.id,
        objectRefs: requestObjectRefs.length
          ? requestObjectRefs
          : uniqueObjectRefs(group.syncs.flatMap((sync) => syncObjectRefs(sync))),
        ...(group.syncs.length === 1 ? { targetFolder: group.syncs[0]?.target, mode: group.syncs[0]?.mode } : {}),
        transactionType: group.transactionType,
        ...requestedByField(request),
        ...dataConnectionScopeFromRecord(request)
      }, {
        signal: budgetRuntime.signal
      });
      diagnostics.push(...response.diagnostics.filter((diagnostic) => !diagnostics.some((existing) => sameDiagnostic(existing, diagnostic))));
      const responsePlans = new Map(response.plans.map((plan) => [plan.syncId, plan]));
      for (const sync of group.syncs) {
        const responsePlan = planForSync(responsePlans, sync);
        plansBySyncId.set(sync.id, responsePlan
          ? { ...responsePlan, syncId: sync.id, sourceId: sync.sourceId }
          : blockedPlan(
              sync,
              response.diagnostics.length
                ? response.diagnostics.map((diagnostic) => diagnostic.message)
                : ["Connector planning did not return a plan for this sync."]
            ));
      }
    }
  } finally {
    budgetRuntime.dispose();
  }

  const plans = syncIds.map((syncId) => plansBySyncId.get(syncId) ?? missingSyncPlan(syncId));
  return {
    ok: plans.length > 0 && plans.every((plan) => plan.blockers.length === 0),
    kind: "data_connection_connector_response",
    generatedAt: new Date().toISOString(),
    connectorId: connectorIds.size === 1 ? Array.from(connectorIds)[0]! : "data-connection",
    sourceTypeId: sourceTypeIds.size === 1 ? Array.from(sourceTypeIds)[0]! : "mixed",
    operation: "planSync",
    diagnostics,
    plans
  };
}

export async function runConnectorBackedDataConnectionSyncs(
  registry: DataConnectionRegistryResponse,
  adapters: DataConnectionConnectorAdapter[],
  request: DataConnectionSyncRunRequest,
  options: ConnectorSyncExecutorOptions = {}
): Promise<PlannedDataConnectionSyncRuns> {
  const syncIds = uniqueSyncIds(request.syncIds);
  if (!syncIds.length) {
    return { runs: [], snapshots: [], summary: summarize([]) };
  }
  const maxSyncs = maxConnectorSyncs(options.budget);

  const connectorRegistry = createDataConnectionConnectorRegistry({ adapters });
  const syncMap = new Map(registry.syncs.map((sync) => [sync.id, sync]));
  const sourceMap = new Map(registry.sources.map((source) => [source.id, source]));
  const context = {
    startedAt: (options.now ?? (() => new Date().toISOString()))(),
    now: options.now ?? (() => new Date().toISOString()),
    randomId: options.randomId ?? randomUUID,
    scope: dataConnectionScopeFromRecord(request),
    dryRun: request.dryRun ?? true,
    request
  };
  const runs: DataConnectionSyncRunRecord[] = [];
  const requestObjectRefs = uniqueObjectRefs(request.objectRefs ?? []);
  if (maxSyncs !== undefined && syncIds.length > maxSyncs) {
    const blocker = `Data Connection connector sync budget exceeded: ${syncIds.length}/${maxSyncs}.`;
    const blockedRuns = syncIds.map((syncId) => {
      const sync = syncMap.get(syncId);
      const source = sync ? sourceMap.get(sync.sourceId) : undefined;
      return budgetBlockedSyncRun(syncId, sync, source, context, blocker);
    });
    return {
      runs: blockedRuns,
      snapshots: blockedRuns.map((run) => buildConnectorSyncSnapshot(registry, run)),
      summary: summarize(blockedRuns)
    };
  }

  const budgetRuntime = createDataConnectionConnectorBudgetRuntime(options.budget, options.signal);
  try {
    for (const syncId of syncIds) {
      const sync = syncMap.get(syncId);
      const source = sync ? sourceMap.get(sync.sourceId) : undefined;
      const adapter = source
        ? adapters.find((candidate) => candidate.sourceIds?.includes(source.id))
          ?? connectorRegistry.findBySourceTypeId(source.kind)
        : undefined;
      if (!sync || !source || !adapter) {
        runs.push(missingConnectorRuntimeSyncRun(syncId, sync, source, context));
        continue;
      }

      const sourceAclBlocker = sourceAclPublicationBlocker(source);
      if (sourceAclBlocker) {
        runs.push(missingConnectorRuntimeSyncRun(syncId, sync, source, context, sourceAclBlocker));
        continue;
      }

      const transactionType = dataConnectionSyncTransactionType({ request, sync });
      const transactionBlocker = unsupportedTransactionTypeBlocker(adapter, transactionType);
      if (transactionBlocker) {
        runs.push(missingConnectorRuntimeSyncRun(syncId, sync, source, context, transactionBlocker));
        continue;
      }

      if (adapter.sync?.run) {
        const budgetError = budgetRuntime.consumeConnectorCall();
        if (budgetError) {
          runs.push(budgetBlockedSyncRun(syncId, sync, source, context, connectorBudgetBlocker(budgetError)));
          continue;
        }
        const response = await adapter.sync.run({
          operation: "runSync",
          connectorId: adapter.manifest.id,
          sourceTypeId: adapter.manifest.sourceTypeId,
          ...(request.idempotencyKey ? { idempotencyKey: `${request.idempotencyKey}:run:${syncId}` } : {}),
          sourceId: source.id,
          syncIds: [connectorSyncId(sync)],
          objectRefs: requestObjectRefs.length ? requestObjectRefs : syncObjectRefs(sync),
          dryRun: context.dryRun,
          transactionType,
          ...connectorCursorFields(request),
          ...requestedByField(request),
          ...context.scope
        }, {
          signal: budgetRuntime.signal,
          artifactStore: options.artifactStore
        });
        runs.push(...normalizeRunSyncResponse(response, sync, source, context));
        continue;
      }

      if (adapter.sync?.plan) {
        if (!context.dryRun) {
          runs.push(missingConnectorRuntimeSyncRun(
            syncId,
            sync,
            source,
            context,
            "This connector supports sync planning but has no runSync runtime for live execution."
          ));
          continue;
        }
        const budgetError = budgetRuntime.consumeConnectorCall();
        if (budgetError) {
          runs.push(budgetBlockedSyncRun(syncId, sync, source, context, connectorBudgetBlocker(budgetError)));
          continue;
        }
        const response = await adapter.sync.plan({
          operation: "planSync",
          connectorId: adapter.manifest.id,
          sourceTypeId: adapter.manifest.sourceTypeId,
          ...(request.idempotencyKey ? { idempotencyKey: `${request.idempotencyKey}:plan:${syncId}` } : {}),
          sourceId: source.id,
          objectRefs: requestObjectRefs.length ? requestObjectRefs : [connectorSyncId(sync)],
          targetFolder: sync.target,
          mode: sync.mode,
          transactionType,
          ...requestedByField(request),
          ...context.scope
        }, {
          signal: budgetRuntime.signal
        });
        const plan = planForSync(new Map(response.plans.map((candidate) => [candidate.syncId, candidate])), sync);
        if (!plan) {
          const diagnostics = response.diagnostics.map((diagnostic) => diagnostic.message).filter(Boolean);
          runs.push(missingConnectorRuntimeSyncRun(
            syncId,
            sync,
            source,
            context,
            diagnostics[0] ?? "Connector planning returned no executable sync plan."
          ));
          continue;
        }
        runs.push(syncRunFromPlan(plan, sync, source, context));
        continue;
      }

      runs.push(missingConnectorRuntimeSyncRun(syncId, sync, source, context));
    }
  } finally {
    budgetRuntime.dispose();
  }

  return {
    runs,
    snapshots: runs.map((run) => buildConnectorSyncSnapshot(registry, run)),
    summary: summarize(runs)
  };
}

function normalizeRunSyncResponse(
  response: DataConnectionConnectorRunSyncResponse,
  sync: DataConnectionSync,
  source: DataConnectionSource,
  context: ConnectorSyncContext
): DataConnectionSyncRunRecord[] {
  const errorDiagnostics = response.diagnostics
    .filter((diagnostic) => diagnostic.severity === "error")
    .map((diagnostic) => diagnostic.message);
  if (response.runs.length) {
    return response.runs.map((run) => {
      const unsuccessfulResponseBlocker = !response.ok && !run.blockers.length && !errorDiagnostics.length
        ? ["Connector runSync reported an unsuccessful response."]
        : [];
      const incompleteArtifactBlockers = context.dryRun
        ? []
        : blockersForIncompleteArtifacts(run.artifacts);
      const blockers = uniqueBlockers([
        ...run.blockers,
        ...errorDiagnostics,
        ...unsuccessfulResponseBlocker,
        ...incompleteArtifactBlockers
      ]);
      const forcedBlocked = blockers.length > 0;
      return {
        ...run,
        ...context.scope,
        syncId: sync.id,
        syncName: run.syncName || sync.name,
        sourceId: source.id,
        sourceName: source.name,
        sourceInstanceId: run.sourceInstanceId ?? dataConnectionSourceInstanceId(source.id),
        snapshotId: run.snapshotId ?? dataConnectionSyncSnapshotId(run.runId),
        ...sourceSecurityField(source.security),
        ...(run.artifacts?.length && !forcedBlocked
          ? { artifacts: connectorSyncArtifactsWithSecurity(connectorSyncArtifacts(run.artifacts, sync.id), source.security) }
          : { artifacts: [] }),
        dryRun: context.dryRun,
        transactionType: dataConnectionSyncTransactionType({ request: context.request, sync }),
        ...runCursorFields(run, context.request),
        ...(context.request.executionScope ? { executionScope: context.request.executionScope } : {}),
        ...connectorRunObjectRefFields(context.request, sync),
        status: forcedBlocked ? "blocked" as const : run.status,
        detail: forcedBlocked && run.status !== "blocked" ? blockers[0] ?? run.detail : run.detail,
        blockers
      };
    });
  }
  return [missingConnectorRuntimeSyncRun(
    sync.id,
    sync,
    source,
    context,
    errorDiagnostics[0] ?? "Connector runSync returned no sync run records."
  )];
}

function blockersForIncompleteArtifacts(
  artifacts: DataConnectionSyncRunRecord["artifacts"]
): string[] {
  const incompleteArtifacts = (artifacts ?? [])
    .filter(artifactIsIncomplete)
    .map((artifact) => `${artifact.artifactId}${artifact.truncated === true ? " (truncated)" : " (rowCount inconsistent)"}`);
  if (!incompleteArtifacts.length) return [];
  return [
    `Live Data Connection sync blocked because connector artifact(s) were incomplete (truncated or rowCount inconsistent): ${incompleteArtifacts.join(", ")}. Previous governed mirror state was retained.`
  ];
}

function artifactIsIncomplete(
  artifact: NonNullable<DataConnectionSyncRunRecord["artifacts"]>[number]
): boolean {
  if (artifact.kind !== "snapshot_table" && artifact.kind !== "change_events") return false;
  if (artifact.truncated === true) return true;
  const materializedRowCount = artifact.rowDataReference?.rowCount ?? artifact.rows?.length ?? 0;
  return typeof artifact.rowCount === "number"
    && artifact.rowCount !== materializedRowCount;
}

interface ConnectorSyncContext {
  startedAt: string;
  now: () => string;
  randomId: () => string;
  scope: DataConnectionProjectScope;
  dryRun: boolean;
  request: DataConnectionSyncRunRequest;
}

function syncRunFromPlan(
  plan: DataConnectionConnectorSyncPlan,
  sync: DataConnectionSync,
  source: DataConnectionSource,
  context: ConnectorSyncContext
): DataConnectionSyncRunRecord {
  const runId = context.randomId();
  const blockers = uniqueBlockers([...sync.blockers, ...plan.blockers]);
  const status = blockers.length ? "blocked" : sync.status === "planned" ? "queued" : "completed";
  return {
    runId,
    ...context.scope,
    sourceInstanceId: dataConnectionSourceInstanceId(source.id),
    snapshotId: dataConnectionSyncSnapshotId(runId),
    syncId: sync.id,
    syncName: plan.name || sync.name,
    sourceId: source.id,
    sourceName: source.name,
    status,
    mode: plan.mode ?? sync.mode,
    transactionType: dataConnectionSyncTransactionType({ plan, request: context.request, sync }),
    ...connectorRunCursorFields(context.request),
    ...(context.request.executionScope ? { executionScope: context.request.executionScope } : {}),
    ...connectorRunObjectRefFields(context.request, sync),
    target: plan.target || sync.target,
    dryRun: context.dryRun,
    rows: status === "completed" ? sync.rows : undefined,
    startedAt: context.startedAt,
    finishedAt: context.now(),
    detail: status === "blocked"
      ? blockers[0] ?? "Connector sync plan is blocked."
      : context.dryRun
        ? "Connector sync plan completed as a dry run."
        : "Connector sync run completed through the connector runtime.",
    blockers,
    toolNames: sync.tools,
    ...sourceSecurityField(source.security)
  };
}

function missingConnectorRuntimeSyncRun(
  syncId: string,
  sync: DataConnectionSync | undefined,
  source: DataConnectionSource | undefined,
  context: ConnectorSyncContext,
  blocker = sync ? "No connector sync runtime is available for this source." : `Unknown Data Connection sync id: ${syncId}`
): DataConnectionSyncRunRecord {
  const runId = context.randomId();
  return {
    runId,
    ...context.scope,
    sourceInstanceId: dataConnectionSourceInstanceId(source?.id ?? sync?.sourceId ?? "unknown"),
    snapshotId: dataConnectionSyncSnapshotId(runId),
    syncId,
    syncName: sync?.name ?? syncId,
    sourceId: source?.id ?? sync?.sourceId ?? "unknown",
    sourceName: source?.name ?? sync?.sourceId ?? "Unknown source",
    status: "blocked",
    mode: sync?.mode ?? "manual",
    transactionType: dataConnectionSyncTransactionType({ request: context.request, sync }),
    ...connectorRunCursorFields(context.request),
    ...(context.request.executionScope ? { executionScope: context.request.executionScope } : {}),
    ...connectorRunObjectRefFields(context.request, sync),
    target: sync?.target ?? "Data Connection registry",
    dryRun: context.dryRun,
    startedAt: context.startedAt,
    finishedAt: context.now(),
    detail: blocker,
    blockers: [blocker],
    toolNames: sync?.tools ?? [],
    ...sourceSecurityField(source?.security)
  };
}

function budgetBlockedSyncRun(
  syncId: string,
  sync: DataConnectionSync | undefined,
  source: DataConnectionSource | undefined,
  context: ConnectorSyncContext,
  blocker: string
): DataConnectionSyncRunRecord {
  const runId = context.randomId();
  return {
    runId,
    ...context.scope,
    sourceInstanceId: dataConnectionSourceInstanceId(source?.id ?? sync?.sourceId ?? "unknown"),
    snapshotId: dataConnectionSyncSnapshotId(runId),
    syncId,
    syncName: sync?.name ?? syncId,
    sourceId: source?.id ?? sync?.sourceId ?? "unknown",
    sourceName: source?.name ?? sync?.sourceId ?? "Unknown source",
    status: "blocked",
    mode: sync?.mode ?? "manual",
    transactionType: dataConnectionSyncTransactionType({ request: context.request, sync }),
    ...connectorRunCursorFields(context.request),
    ...(context.request.executionScope ? { executionScope: context.request.executionScope } : {}),
    ...connectorRunObjectRefFields(context.request, sync),
    target: sync?.target ?? "Data Connection registry",
    dryRun: context.dryRun,
    startedAt: context.startedAt,
    finishedAt: context.now(),
    detail: blocker,
    blockers: [blocker],
    toolNames: sync?.tools ?? [],
    ...sourceSecurityField(source?.security)
  };
}

function blockedPlan(
  sync: DataConnectionSync,
  blockers: string[],
  transactionType: DataConnectionSyncTransactionType = sync.transactionType ?? "snapshot"
): DataConnectionConnectorSyncPlan {
  return {
    syncId: sync.id,
    sourceId: sync.sourceId,
    name: sync.name,
    mode: sync.mode,
    transactionType,
    target: sync.target,
    objectRefs: [sync.id],
    blockers
  };
}

function unsupportedTransactionTypeBlocker(
  adapter: DataConnectionConnectorAdapter,
  transactionType: DataConnectionSyncTransactionType
): string | undefined {
  return connectorTransactionTypeBlocker(adapter, transactionType);
}

function missingSyncPlan(syncId: string): DataConnectionConnectorSyncPlan {
  return {
    syncId,
    sourceId: "unknown",
    name: syncId,
    mode: "manual",
    transactionType: "snapshot",
    target: "Data Connection registry",
    objectRefs: [],
    blockers: [`Unknown Data Connection sync id: ${syncId}`]
  };
}

function budgetDiagnostic(message: string): DataConnectionConnectorDiagnostic {
  return {
    severity: "error",
    code: "connector.execution_budget_exceeded",
    message
  };
}

function budgetExceededPlanResponse(
  registry: DataConnectionRegistryResponse,
  request: DataConnectionSyncRunRequest,
  syncIds: string[],
  blocker: string
): DataConnectionConnectorPlanSyncResponse {
  const syncMap = new Map(registry.syncs.map((sync) => [sync.id, sync]));
  const plans = syncIds.map((syncId) => {
    const sync = syncMap.get(syncId);
    return sync ? blockedPlan(sync, [blocker]) : missingSyncPlan(syncId);
  });
  return {
    ok: false,
    kind: "data_connection_connector_response",
    generatedAt: new Date().toISOString(),
    connectorId: "data-connection",
    sourceTypeId: "mixed",
    operation: "planSync",
    diagnostics: [budgetDiagnostic(blocker)],
    plans
  };
}

function sameDiagnostic(
  left: DataConnectionConnectorDiagnostic,
  right: DataConnectionConnectorDiagnostic
): boolean {
  return left.severity === right.severity &&
    left.code === right.code &&
    left.target === right.target &&
    left.message === right.message;
}

function syncObjectRefs(sync: DataConnectionSync): string[] {
  return uniqueObjectRefs(sync.objectRefs ?? []);
}

function connectorSyncId(sync: DataConnectionSync): string {
  if (sync.connectorSyncId) return sync.connectorSyncId;
  const virtualPrefix = `${sync.sourceId}:`;
  return sync.id.startsWith(virtualPrefix) ? sync.id.slice(virtualPrefix.length) : sync.id;
}

function planForSync(
  plans: ReadonlyMap<string, DataConnectionConnectorSyncPlan>,
  sync: DataConnectionSync
): DataConnectionConnectorSyncPlan | undefined {
  // A source-level object ref can return plans for several sibling syncs.
  return plans.get(sync.id) ?? plans.get(connectorSyncId(sync));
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

function connectorCursorFields(
  request: Pick<DataConnectionSyncRunRequest, "sourceCursor" | "checkpointBefore">
): { sourceCursor?: string; checkpointBefore?: string } {
  const sourceCursor = normalizedCursor(request.sourceCursor);
  const checkpointBefore = normalizedCursor(request.checkpointBefore);
  return {
    ...(sourceCursor ? { sourceCursor } : {}),
    ...(checkpointBefore ? { checkpointBefore } : {})
  };
}

function connectorRunCursorFields(
  request: Pick<DataConnectionSyncRunRequest, "sourceCursor" | "checkpointBefore">
): Pick<DataConnectionSyncRunRecord, "sourceCursor" | "checkpointBefore"> {
  const fields = connectorCursorFields(request);
  const checkpointBefore = fields.checkpointBefore ?? fields.sourceCursor;
  return {
    ...(fields.sourceCursor ? { sourceCursor: fields.sourceCursor } : {}),
    ...(checkpointBefore ? { checkpointBefore } : {})
  };
}

function runCursorFields(
  run: DataConnectionSyncRunRecord,
  request: Pick<DataConnectionSyncRunRequest, "sourceCursor" | "checkpointBefore">
): Pick<DataConnectionSyncRunRecord, "sourceCursor" | "checkpointBefore" | "checkpointAfter"> {
  const sourceCursor = normalizedCursor(run.sourceCursor)
    ?? normalizedCursor(run.checkpointAfter)
    ?? normalizedCursor(request.sourceCursor);
  const checkpointBefore = normalizedCursor(run.checkpointBefore)
    ?? normalizedCursor(request.checkpointBefore)
    ?? normalizedCursor(request.sourceCursor);
  const checkpointAfter = normalizedCursor(run.checkpointAfter);
  return {
    ...(sourceCursor ? { sourceCursor } : {}),
    ...(checkpointBefore ? { checkpointBefore } : {}),
    ...(checkpointAfter ? { checkpointAfter } : {})
  };
}

function normalizedCursor(value: string | undefined): string | undefined {
  const cursor = value?.trim();
  return cursor || undefined;
}

function connectorRunObjectRefFields(
  request: DataConnectionSyncRunRequest,
  sync?: DataConnectionSync
): Pick<DataConnectionSyncRunRecord, "objectRefs"> {
  const objectRefs = uniqueObjectRefs(request.objectRefs?.length ? request.objectRefs : sync ? syncObjectRefs(sync) : []);
  return objectRefs.length ? { objectRefs } : {};
}

function requestedByField(request: { requestedBy?: string }): { requestedBy?: string } {
  const requestedBy = String(request.requestedBy ?? "").trim();
  return requestedBy ? { requestedBy } : {};
}

function buildConnectorSyncSnapshot(
  registry: DataConnectionRegistryResponse,
  run: DataConnectionSyncRunRecord
): NonNullable<DataConnectionSyncRunResponse["snapshots"]>[number] {
  const source = registry.sources.find((candidate) => candidate.id === run.sourceId);
  const security = run.security ?? source?.security;
  const artifacts = run.artifacts?.length ? connectorSyncArtifactsWithSecurity(connectorSyncArtifacts(run.artifacts, run.syncId), security) : undefined;
  return {
    snapshotId: run.snapshotId ?? dataConnectionSyncSnapshotId(run.runId),
    ...(run.projectId ? { projectId: run.projectId } : {}),
    ...(run.resourceId ? { resourceId: run.resourceId } : {}),
    ...(run.resourceType ? { resourceType: run.resourceType } : {}),
    runId: run.runId,
    syncId: run.syncId,
    syncName: run.syncName,
    sourceId: run.sourceId,
    sourceInstanceId: run.sourceInstanceId ?? dataConnectionSourceInstanceId(run.sourceId),
    status: run.status,
    mode: run.mode,
    ...(run.transactionType ? { transactionType: run.transactionType } : {}),
    ...(run.executionScope ? { executionScope: run.executionScope } : {}),
    ...(run.objectRefs?.length ? { objectRefs: [...run.objectRefs] } : {}),
    target: run.target,
    dryRun: run.dryRun,
    ...(typeof run.rows === "number" ? { rows: run.rows } : {}),
    startedAt: run.startedAt,
    finishedAt: run.finishedAt,
    ontologyDataSources: source?.ontologyDataSources ?? [],
    toolNames: [...run.toolNames],
    blockers: [...run.blockers],
    ...sourceSecurityField(security),
    ...(artifacts?.length ? { artifacts } : {}),
    schemaDigest: `${registry.version}:${run.sourceId}:connector-schema`,
    contentDigest: connectorSnapshotContentDigest(run),
    // A fabricated cursor on a blocked/failed run would let consumers mistake
    // a no-op snapshot for progress; only completed runs advance the cursor.
    ...(run.status === "completed"
      ? { sourceCursor: run.sourceCursor ?? run.checkpointAfter ?? run.finishedAt }
      : {}),
    providerVersion: `${registry.version}:${run.syncId}`,
    diagnostics: [...run.blockers],
    provenance: {
      provider: "sync_run",
      registryVersion: registry.version,
      sourceInstanceId: run.sourceInstanceId ?? dataConnectionSourceInstanceId(run.sourceId)
    }
  };
}

function connectorSnapshotContentDigest(run: DataConnectionSyncRunRecord): string {
  // A real content fingerprint, not a run-identity label: any change to the
  // synchronized content (cursor, object set, per-artifact payload identity,
  // or inline rows) changes the digest, so downstream consumers can treat it
  // as an integrity credential over the mirrored snapshot content.
  const content = {
    sourceCursor: run.sourceCursor ?? run.checkpointAfter ?? null,
    objectRefs: [...(run.objectRefs ?? [])].sort(),
    artifacts: (run.artifacts ?? []).map((artifact) => ({
      artifactId: artifact.artifactId,
      kind: artifact.kind,
      rowCount: typeof artifact.rowCount === "number" ? artifact.rowCount : null,
      manifestSha256: artifact.metadata?.["manifestSha256"] ?? null,
      sha256: artifact.metadata?.["sha256"] ?? null,
      rows: artifact.rows ?? []
    }))
  };
  return `sha256:${createHash("sha256").update(JSON.stringify(content)).digest("hex")}`;
}

function connectorSyncArtifacts(
  artifacts: NonNullable<DataConnectionSyncRunRecord["artifacts"]>,
  syncId: string
): NonNullable<DataConnectionSyncRunRecord["artifacts"]> {
  return artifacts.map((artifact) => ({
    ...artifact,
    ...(artifact.fields ? { fields: artifact.fields.map((field) => ({ ...field })) } : {}),
    ...(artifact.rows ? { rows: artifact.rows.map((row) => [...row]) } : {}),
    metadata: {
      ...artifact.metadata,
      syncId
    }
  }));
}

function connectorSyncArtifactsWithSecurity(
  artifacts: NonNullable<DataConnectionSyncRunRecord["artifacts"]>,
  security?: DataConnectionSourceAccessPolicy
): NonNullable<DataConnectionSyncRunRecord["artifacts"]> {
  return artifacts.map((artifact) => ({
    ...artifact,
    ...sourceSecurityField(artifact.security ?? security)
  }));
}

function sourceSecurityField(
  security: DataConnectionSourceAccessPolicy | undefined
): { security?: DataConnectionSourceAccessPolicy } {
  return security ? { security: cloneSourceSecurity(security) } : {};
}

function cloneSourceSecurity(security: DataConnectionSourceAccessPolicy): DataConnectionSourceAccessPolicy {
  return {
    ...(security.policyId ? { policyId: security.policyId } : {}),
    markings: [...security.markings],
    ...(security.read ? { read: { actors: [...security.read.actors], groups: [...security.read.groups] } } : {}),
    ...(security.operate ? { operate: { actors: [...security.operate.actors], groups: [...security.operate.groups] } } : {}),
    ...(security.manage ? { manage: { actors: [...security.manage.actors], groups: [...security.manage.groups] } } : {})
  };
}

function summarize(runs: DataConnectionSyncRunRecord[]): DataConnectionSyncRunResponse["summary"] {
  return {
    requested: runs.length,
    completed: runs.filter((run) => run.status === "completed").length,
    blocked: runs.filter((run) => run.status === "blocked").length,
    queued: runs.filter((run) => run.status === "queued").length,
    rows: runs.reduce((total, run) => total + (run.rows ?? 0), 0)
  };
}

function uniqueBlockers(blockers: string[]): string[] {
  return Array.from(new Set(blockers.map((blocker) => blocker.trim()).filter(Boolean)));
}
