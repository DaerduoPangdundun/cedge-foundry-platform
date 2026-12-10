import type {
  PlatformMaterializationObjectSecurityPrincipalResolver,
  PlatformMaterializationWorkerHandler
} from "../../../core/persistence/platform_materialization_worker.js";
import { PLATFORM_OBJECT_EVENT_REPLAY_MATERIALIZATION_JOB_KIND } from "../../../core/persistence/platform_materialization_persistence.js";
import type { PlatformObjectIndexAppendHistoricalProjectOperation } from "../index/platform_object_index_persistence.js";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import type { PlatformObjectService } from "../../../core/runtime/platform_runtime_services.js";
import type { PlatformProjectService } from "../../projects/platform_project_contract.js";
import { materializePlatformObjectRecords } from "../platform_object_provider.js";
import { createPlatformObjectEventReplayPreflightService } from "./platform_object_event_replay_preflight.js";
import { resolvePlatformObjectEventReplayAdapter } from "./platform_object_event_replay_adapters.js";
import {
  platformObjectEventReplayHistoricalLedgerOperations,
  type PlatformObjectEventReplayHistoricalLedgerInput
} from "./platform_object_event_replay_historical_ledger.js";
import { objectIndexRebuildPreflightMemberLimit } from "../index/platform_object_index_limits.js";
import { TRUSTED_OBJECT_INDEX_MAINTENANCE_SECURITY } from "../index/platform_object_index_security_plan.js";

export interface PlatformObjectEventReplayMaterializationPrepared {
  appendOperation: PlatformObjectIndexAppendHistoricalProjectOperation;
  ledger: PlatformObjectEventReplayHistoricalLedgerInput;
}

export type PlatformObjectEventReplayMaterializationPrepare = (
  job: Parameters<PlatformMaterializationWorkerHandler>[0],
  context: Parameters<PlatformMaterializationWorkerHandler>[1]
) => Promise<PlatformObjectEventReplayMaterializationPrepared>;

export function objectEventReplayMaterializationHandler(
  prepare: PlatformObjectEventReplayMaterializationPrepare
): PlatformMaterializationWorkerHandler {
  return async (job, context) => {
    assertReplayJob(job);
    const prepared = await prepare(job, context);
    assertPreparedMatchesJob(job, prepared);
    const historicalLedger = platformObjectEventReplayHistoricalLedgerOperations(prepared.ledger);
    return {
      output: {
        kind: "none",
        snapshotId: prepared.appendOperation.snapshot.snapshotId,
        transactionId: historicalLedger.receipt.transactionId,
        projectId: prepared.appendOperation.projectId
      },
      inputSnapshotId: prepared.appendOperation.baseSnapshotId,
      atomicOperations: [prepared.appendOperation, ...historicalLedger.operations],
      progress: {
        phase: "succeeded",
        current: prepared.appendOperation.objects.length,
        total: prepared.appendOperation.replaceRefs.length,
        message: `published historical replay snapshot ${prepared.appendOperation.snapshot.snapshotId} without changing current active view`
      },
      diagnostics: [
        `planDigest=${prepared.appendOperation.planDigest}`,
        `rollbackAnchorDigest=${prepared.appendOperation.rollbackAnchorDigest}`,
        `approvalId=${prepared.appendOperation.approvalId}`,
        `historicalTransactionId=${historicalLedger.receipt.transactionId}`,
        prepared.ledger.contract.diagnostics.activeViewUnchanged
      ]
    };
  };
}

export function objectEventReplayRuntimeMaterializationHandler(options: {
  objects: PlatformObjectService;
  projects: PlatformProjectService;
  persistence: PlatformPersistenceService;
  resolveObjectSecurityPrincipal: PlatformMaterializationObjectSecurityPrincipalResolver;
}): PlatformMaterializationWorkerHandler {
  return objectEventReplayMaterializationHandler(async (job, context) => {
    assertReplayJob(job);
    const target = job.target;
    const actor = job.createdBy?.trim();
    if (!actor || !target.historicalLedgerContract) {
      throw new Error("historical replay materialization requires requester identity and an approved ledger contract");
    }
    const principal = await options.resolveObjectSecurityPrincipal(actor, context.tenant ?? {});
    if (!principal) {
      throw new Error("historical replay materialization requester is no longer active");
    }
    if (!principal.id?.trim() || principal.id.trim() !== actor) {
      throw new Error("historical replay materialization requester does not match the current principal");
    }
    const access = {
      mode: "read" as const,
      principal,
      projectId: target.projectId!,
      scope: "project" as const,
      ...(context.tenant ?? {}),
      datasourceAccess: {
        source: "project_acl" as const,
        projectIds: [target.projectId!],
        verifiedAt: new Date().toISOString()
      }
    };
    const prepared = await createPlatformObjectEventReplayPreflightService({
      objects: options.objects,
      projects: options.projects
    }).prepare(target.objectSetId!, {
      at: target.replayAt!,
      objectTypeId: target.objectTypeId,
      longitudePropertyId: target.longitudePropertyId!,
      latitudePropertyId: target.latitudePropertyId!
    }, access);
    const plan = prepared.preflight.replayPlan;
    const staging = prepared.preflight.staging;
    const source = prepared.executionSource;
    const base = prepared.preflight.publicationGate.historicalBase;
    if (!plan || !staging || !source || !base || staging.blockers.length) {
      throw new Error("historical replay immutable source or base can no longer be prepared");
    }
    if (
      plan.planDigest !== target.planDigest ||
      plan.membershipVersion !== target.membershipVersion ||
      staging.identityDigest !== prepared.preflight.staging?.identityDigest ||
      base.snapshotId !== target.baseSnapshotId ||
      base.rollbackAnchorDigest !== target.rollbackAnchorDigest ||
      plan.target.expectedObjectIndexSnapshotId !== target.expectedSnapshotId
    ) throw new Error("historical replay preflight changed after approval");
    const adapter = resolvePlatformObjectEventReplayAdapter(source.input.declaration);
    if (!adapter || adapter.descriptor.adapterId !== plan.adapter.adapterId || adapter.descriptor.version !== plan.adapter.version) {
      throw new Error("approved historical replay adapter is unavailable");
    }
    const state = adapter.materialize(source.input);
    if (state.identityDigest !== staging.identityDigest) {
      throw new Error("historical replay materialized identity differs from approved staging");
    }
    const provider = source.provider;
    const objects = materializePlatformObjectRecords({
      generatedAt: target.replayAt!,
      sourceSystem: target.historicalLedgerContract.sourceSystem,
      providers: [{ provider: { ...provider, links: undefined }, rows: state.upsertRows }]
    });
    const deletedRefs = state.deletedRows.map((row) => ({
      objectTypeId: provider.objectTypeId,
      objectId: String(row[provider.primaryKey] ?? "").trim()
    }));
    if (deletedRefs.some((ref) => !ref.objectId)) {
      throw new Error("historical replay delete event has no provider primary key");
    }
    const replaceRefs = uniqueRefs([
      ...objects.map((record) => ({ objectTypeId: record.objectTypeId, objectId: record.objectId })),
      ...deletedRefs
    ]);
    const baseFrame = await options.persistence.objectIndex?.readObjectFrame(
      context.namespace,
      replaceRefs,
      target.replayAt!,
      { ...context.tenant, security: TRUSTED_OBJECT_INDEX_MAINTENANCE_SECURITY }
    );
    if (!baseFrame?.snapshot || baseFrame.snapshot.snapshotId !== target.baseSnapshotId) {
      throw new Error("historical replay retained base snapshot changed or is unavailable");
    }
    const allowedMembership = await loadCompleteReplayMembership(options.objects, target.objectSetId!, target.objectTypeId!, target.replayAt!, access);
    if (replaceRefs.some((ref) => !allowedMembership.has(objectRefKey(ref)))) {
      throw new Error("historical replay state escaped the approved Saved ObjectSet membership");
    }
    const baseKeys = new Set(baseFrame.records.map(objectRefKey));
    const upsertKeys = new Set(objects.map(objectRefKey));
    const deletedExisting = deletedRefs.filter((ref) => baseKeys.has(objectRefKey(ref))).length;
    const inserted = objects.filter((record) => !baseKeys.has(objectRefKey(record))).length;
    const snapshotId = job.jobId;
    const snapshot = {
      snapshotId,
      indexedAt: target.replayAt!,
      totalObjects: baseFrame.snapshot.totalObjects - deletedExisting + inserted,
      totalLinks: baseFrame.snapshot.totalLinks,
      objectTypes: { ...baseFrame.snapshot.objectTypes }
    };
    for (const ref of replaceRefs) {
      const key = ref.objectTypeId;
      if (baseKeys.has(objectRefKey(ref)) && !upsertKeys.has(objectRefKey(ref))) snapshot.objectTypes[key] = Math.max(0, (snapshot.objectTypes[key] ?? 0) - 1);
      if (!baseKeys.has(objectRefKey(ref)) && upsertKeys.has(objectRefKey(ref))) snapshot.objectTypes[key] = (snapshot.objectTypes[key] ?? 0) + 1;
    }
    const appendOperation: PlatformObjectIndexAppendHistoricalProjectOperation = {
      kind: "object-index.append-historical-project",
      namespace: context.namespace,
      ...context.tenant,
      projectId: target.projectId!,
      baseSnapshotId: target.baseSnapshotId!,
      expectedLatestSnapshotId: target.expectedSnapshotId!,
      rollbackAnchorDigest: target.rollbackAnchorDigest!,
      planDigest: target.planDigest!,
      approvalId: target.approvalId!,
      indexedAt: target.replayAt!,
      replaceRefs,
      providers: [provider],
      objects,
      links: [],
      snapshot
    };
    return {
      appendOperation,
      ledger: {
        contract: target.historicalLedgerContract,
        namespace: context.namespace,
        ...context.tenant,
        projectId: target.projectId!,
        objectSetId: target.objectSetId!,
        objectTypeId: target.objectTypeId!,
        replayAt: target.replayAt!,
        transactionId: target.historicalTransactionId!,
        snapshotId,
        baseSnapshotId: target.baseSnapshotId!,
        planDigest: target.planDigest!,
        rollbackAnchorDigest: target.rollbackAnchorDigest!,
        approvalId: target.approvalId!,
        actor,
        objects,
        deletedRefs
      }
    };
  });
}

export async function loadCompleteReplayMembership(
  objects: PlatformObjectService,
  objectSetId: string,
  objectTypeId: string,
  at: string,
  access: Parameters<NonNullable<PlatformObjectService["historyFrame"]>>[2]
): Promise<Set<string>> {
  if (!objects.historyFrame) throw new Error("object service does not expose historical ObjectSet frames");
  const memberLimit = objectIndexRebuildPreflightMemberLimit();
  const keys = new Set<string>();
  const cursors = new Set<string>();
  let cursor: string | undefined;
  let pageCount = 0;
  do {
    pageCount += 1;
    if (pageCount > memberLimit) {
      throw new Error("historical replay Saved ObjectSet membership pagination exceeded the preflight budget");
    }
    const frame = await objects.historyFrame(objectSetId, { at, objectTypeId, limit: 100, ...(cursor ? { cursor } : {}) }, access);
    if (!frame || frame.membership.version.length === 0) throw new Error("historical replay Saved ObjectSet membership is unavailable");
    if (frame.membership.total > memberLimit) {
      throw new Error("historical replay Saved ObjectSet membership exceeds the approved preflight budget");
    }
    for (const member of frame.items) {
      const key = objectRefKey({ objectTypeId: member.objectTypeId ?? objectTypeId, objectId: member.objectId });
      if (!keys.has(key) && keys.size >= memberLimit) {
        throw new Error("historical replay Saved ObjectSet membership exceeds the approved preflight budget");
      }
      keys.add(key);
    }
    if (frame.page.nextCursor === null) break;
    if (keys.size >= memberLimit) {
      throw new Error("historical replay Saved ObjectSet membership exceeds the approved preflight budget");
    }
    if (!frame.page.nextCursor || cursors.has(frame.page.nextCursor)) {
      throw new Error("historical replay Saved ObjectSet membership pagination cursor did not advance");
    }
    cursors.add(frame.page.nextCursor);
    cursor = frame.page.nextCursor;
  } while (cursor);
  return keys;
}

function uniqueRefs<T extends { objectTypeId: string; objectId: string }>(refs: T[]): T[] {
  return [...new Map(refs.map((ref) => [objectRefKey(ref), ref])).values()];
}

function objectRefKey(ref: { objectTypeId: string; objectId: string }): string {
  return `${ref.objectTypeId}:${ref.objectId}`;
}

function assertReplayJob(job: Parameters<PlatformMaterializationWorkerHandler>[0]): void {
  const target = job.target;
  if (
    job.kind !== PLATFORM_OBJECT_EVENT_REPLAY_MATERIALIZATION_JOB_KIND ||
    target.kind !== "object_set" ||
    !target.projectId ||
    !target.objectSetId ||
    !target.objectTypeId ||
    !target.approvalId ||
    !target.planDigest ||
    !target.membershipVersion ||
    !target.baseSnapshotId ||
    !target.expectedSnapshotId ||
    !target.rollbackAnchorDigest ||
    !target.replayAt ||
    !target.historicalTransactionId
    || !target.longitudePropertyId
    || !target.latitudePropertyId
    || !target.historicalLedgerContract
  ) {
    throw new Error("historical replay materialization target is incomplete");
  }
  if (Number.isNaN(Date.parse(target.replayAt))) throw new Error("historical replay materialization replayAt is invalid");
}

function assertPreparedMatchesJob(
  job: Parameters<PlatformMaterializationWorkerHandler>[0],
  prepared: PlatformObjectEventReplayMaterializationPrepared
): void {
  const target = job.target;
  const operation = prepared.appendOperation;
  const ledger = prepared.ledger;
  const matches = operation.projectId === target.projectId &&
    operation.baseSnapshotId === target.baseSnapshotId &&
    operation.expectedLatestSnapshotId === target.expectedSnapshotId &&
    operation.rollbackAnchorDigest === target.rollbackAnchorDigest &&
    operation.planDigest === target.planDigest &&
    operation.approvalId === target.approvalId &&
    operation.indexedAt === target.replayAt &&
    ledger.projectId === target.projectId &&
    ledger.objectSetId === target.objectSetId &&
    ledger.objectTypeId === target.objectTypeId &&
    ledger.replayAt === target.replayAt &&
    ledger.transactionId === target.historicalTransactionId &&
    ledger.snapshotId === operation.snapshot.snapshotId &&
    ledger.baseSnapshotId === operation.baseSnapshotId &&
    ledger.planDigest === operation.planDigest &&
    ledger.rollbackAnchorDigest === operation.rollbackAnchorDigest &&
    ledger.approvalId === operation.approvalId;
  const dataset = ledger.contract.dataset;
  const contractMatches = dataset.projectId === target.projectId &&
    dataset.resourceId === target.objectSetId &&
    dataset.objectTypeId === target.objectTypeId;
  if (!matches || !contractMatches) throw new Error("prepared historical replay does not match the immutable materialization target");
  const replaced = new Set(operation.replaceRefs.map((ref) => `${ref.objectTypeId}:${ref.objectId}`));
  if (ledger.objects.some((record) => !replaced.has(`${record.objectTypeId}:${record.objectId}`))) {
    throw new Error("historical replay ledger contains an object outside the approved replace refs");
  }
}
