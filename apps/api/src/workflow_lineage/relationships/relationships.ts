import type {
  WorkflowLineageRelationshipHistoryItem,
  WorkflowLineageRelationshipQuery,
  WorkflowLineageRelationshipQueryRecord,
  WorkflowLineageRelationshipMutation,
  WorkflowLineageRelationshipRecord,
  WorkflowLineageRelationships
} from "#shared/workflow-lineage";
import {
  platformDatasetKernelWriteProjectionFromWorkflowLineageMutation,
  platformDatasetKernelWriteProjectionFromWorkflowLineageRebuild
} from "#shared/platform-dataset-kernel";
import type {
  PlatformDatasetKernelActiveView,
  PlatformDatasetKernelProjectionPublishReceipt,
  PlatformDatasetKernelTransactionProjectionReadModel
} from "#shared/platform-dataset-kernel";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../core/persistence/platform_persistence_service.js";
import {
  commitPlatformDatasetKernelProjectionWriteBatch
} from "../../core/persistence/platform_dataset_kernel_commit_gateway.js";
import {
  platformDatasetKernelProjectionResultWithActiveView,
  type PlatformDatasetKernelProjectionPublishResult
} from "../../core/persistence/platform_dataset_kernel_projection_writer.js";
import { rethrowConfiguredPersistenceError } from "../../core/persistence/platform_persistence_helpers.js";
import {
  assertExpectedUpdatedAt,
  boundedRelationshipHistoryLimit,
  boundedRelationshipQueryLimit,
  emptyRelationships,
  mergeRelationshipRecords,
  normalizeExpectedUpdatedAt,
  normalizeStoredRelationships,
  normalizeStoredRelationshipState,
  normalizeStoredRemovedEdgeState,
  normalizeWorkflowLineageRelationship,
  normalizeWorkflowLineageRelationshipId,
  relationshipHistoryItemFromQueryRecord,
  relationshipQueryRecordFromRelationship,
  relationshipQueryRecordFromState,
  relationshipRecordMatchesQuery,
  storedRelationshipsFromOverlay,
  uniqueStrings,
  WorkflowLineageRelationshipsError
} from "./relationship_model.js";
import type {
  RelationshipValidationOptions,
  StoredWorkflowLineageRelationships,
  StoredWorkflowLineageRelationshipState,
  StoredWorkflowLineageRemovedEdgeState,
  WorkflowLineageRelationshipQueryResult
} from "./relationship_model.js";
import type { PlatformWorkflowLineageRelationshipsSnapshot } from "../persistence/platform_workflow_lineage_persistence.js";
import {
  relationshipStateOperations,
  WORKFLOW_LINEAGE_AREA,
  workflowLineageNamespace
} from "./relationship_operations.js";
import {
  workflowLineageScopePayload,
  workflowLineageStorageRuntimeId,
  type WorkflowLineageStorageScope
} from "../persistence/workflow_lineage_scope.js";

export {
  normalizeWorkflowLineageRelationship,
  normalizeWorkflowLineageRelationshipId,
  WorkflowLineageRelationshipsError
} from "./relationship_model.js";
export type {
  RelationshipValidationOptions,
  WorkflowLineageRelationshipQueryResult
} from "./relationship_model.js";

export interface WorkflowLineageProjectionRebuildResult {
  ok: true;
  kind: "workflow_lineage_projection_rebuild";
  generatedAt: string;
  runtimeId: string;
  storageRuntimeId: string;
  snapshotId: string;
  writeProjection: PlatformDatasetKernelTransactionProjectionReadModel;
  publishReceipt: PlatformDatasetKernelProjectionPublishReceipt;
  activeView: PlatformDatasetKernelActiveView;
  relationshipCount: number;
  removedEdgeCount: number;
  updatedAt: string;
  updatedBy?: string;
}

export interface WorkflowLineageProjectionCompactResult {
  ok: true;
  kind: "workflow_lineage_projection_compaction";
  generatedAt: string;
  runtimeId: string;
  storageRuntimeId: string;
  snapshotId: string;
  relationshipRowsDeleted: number;
  removedEdgeRowsDeleted: number;
  updatedAtThrough: string;
}

type ConfirmedWorkflowLineageProjectionPublish = {
  publishReceipt: PlatformDatasetKernelProjectionPublishReceipt;
  activeView: PlatformDatasetKernelActiveView;
};

function requireWorkflowLineageRelationshipPersistence(
  persistence: PlatformPersistenceService | undefined
): PlatformPersistenceService {
  if (!persistence) {
    throw new WorkflowLineageRelationshipsError("PostgreSQL persistence is required for workflow lineage relationships", 503);
  }
  return persistence;
}

function requireDedicatedWorkflowLineagePersistence(
  persistence: PlatformPersistenceService
): NonNullable<PlatformPersistenceService["workflowLineage"]> {
  if (!persistence.workflowLineage) {
    throw new WorkflowLineageRelationshipsError("PostgreSQL workflow lineage persistence is required", 503);
  }
  return persistence.workflowLineage;
}

type PagedWorkflowLineagePersistence =
  NonNullable<PlatformPersistenceService["workflowLineage"]> &
  Required<Pick<NonNullable<PlatformPersistenceService["workflowLineage"]>, "listRelationshipStatesPage" | "listRemovedEdgeStatesPage">>;

const WORKFLOW_LINEAGE_REBUILD_PAGE_SIZE = 1000;
const WORKFLOW_LINEAGE_REBUILD_MAX_ROWS = 50_000;
const WORKFLOW_LINEAGE_REBUILD_MAX_PAGES = 1_000;

function requirePagedWorkflowLineagePersistence(
  persistence: PlatformPersistenceService
): PagedWorkflowLineagePersistence {
  const workflowLineage = requireDedicatedWorkflowLineagePersistence(persistence);
  if (!workflowLineage.listRelationshipStatesPage || !workflowLineage.listRemovedEdgeStatesPage) {
    throw new WorkflowLineageRelationshipsError("PostgreSQL workflow lineage paged persistence is required for projection rebuild", 503);
  }
  return workflowLineage as PagedWorkflowLineagePersistence;
}

type CompactingWorkflowLineagePersistence =
  NonNullable<PlatformPersistenceService["workflowLineage"]> &
  Required<Pick<NonNullable<PlatformPersistenceService["workflowLineage"]>, "compactRelationshipOverlays">>;

function requireCompactingWorkflowLineagePersistence(
  persistence: PlatformPersistenceService
): CompactingWorkflowLineagePersistence {
  const workflowLineage = requireDedicatedWorkflowLineagePersistence(persistence);
  if (!workflowLineage.compactRelationshipOverlays) {
    throw new WorkflowLineageRelationshipsError("PostgreSQL workflow lineage compaction persistence is required", 503);
  }
  return workflowLineage as CompactingWorkflowLineagePersistence;
}

async function readWorkflowLineageRelationshipRecordOverlay(
  runtimeId: string,
  persistence: PlatformPersistenceService,
  scope: WorkflowLineageStorageScope = {}
): Promise<{
  relationshipStates: StoredWorkflowLineageRelationshipState[];
  removedEdgeStates: StoredWorkflowLineageRemovedEdgeState[];
}> {
  const namespace = workflowLineageNamespace();
  const scopePayload = workflowLineageScopePayload(scope);
  const workflowLineage = requirePagedWorkflowLineagePersistence(persistence);
  const [relationshipStates, removedEdgeStates] = await Promise.all([
    listAllWorkflowLineageRelationshipStates(workflowLineage, namespace, runtimeId, scopePayload),
    listAllWorkflowLineageRemovedEdgeStates(workflowLineage, namespace, runtimeId, scopePayload)
  ]);
  return {
    relationshipStates: relationshipStates
      .map((state) => normalizeStoredRelationshipState(state))
      .filter((record): record is StoredWorkflowLineageRelationshipState => Boolean(record)),
    removedEdgeStates: removedEdgeStates
      .map((state) => normalizeStoredRemovedEdgeState(state))
      .filter((record): record is StoredWorkflowLineageRemovedEdgeState => Boolean(record))
  };
}

export async function readWorkflowLineageRelationships(
  runtimeId: string,
  persistence?: PlatformPersistenceService,
  scope: WorkflowLineageStorageScope = {}
): Promise<WorkflowLineageRelationships> {
  const storageRuntimeId = workflowLineageStorageRuntimeId(runtimeId, scope);
  const scopePayload = workflowLineageScopePayload(scope);
  const persistenceService = requireWorkflowLineageRelationshipPersistence(persistence);
  const workflowLineage = requireDedicatedWorkflowLineagePersistence(persistenceService);
  try {
    const persisted = await workflowLineage.getRelationshipsSnapshot(
      workflowLineageNamespace(),
      storageRuntimeId,
      scopePayload
    );
    const aggregate = normalizeStoredRelationships(persisted);
    const recordOverlay = await readWorkflowLineageRelationshipRecordOverlay(storageRuntimeId, persistenceService, scopePayload);
    return mergeRelationshipRecords(aggregate ?? emptyRelationships(), recordOverlay.relationshipStates, recordOverlay.removedEdgeStates);
  } catch (error) {
    rethrowConfiguredPersistenceError(persistenceService, error, "Read workflow lineage relationships");
    throw error;
  }
}

async function listAllWorkflowLineageRelationshipStates(
  workflowLineage: PagedWorkflowLineagePersistence,
  namespace: string,
  runtimeId: string,
  scope: WorkflowLineageStorageScope
): Promise<StoredWorkflowLineageRelationshipState[]> {
  const states: StoredWorkflowLineageRelationshipState[] = [];
  const seenCursors = new Set<string>();
  let cursor: { updatedAt: string; id: string } | undefined;
  let scannedRows = 0;
  let pageCount = 0;
  do {
    pageCount += 1;
    assertWorkflowLineagePaginationBudget(scannedRows, pageCount, "relationship state");
    const page = await workflowLineage.listRelationshipStatesPage(namespace, runtimeId, scope, {
      limit: WORKFLOW_LINEAGE_REBUILD_PAGE_SIZE,
      ...(cursor ? { cursor } : {})
    });
    scannedRows += page.states.length;
    assertWorkflowLineagePaginationBudget(scannedRows, pageCount, "relationship state");
    states.push(...page.states
      .map((state) => normalizeStoredRelationshipState(state))
      .filter((state): state is StoredWorkflowLineageRelationshipState => Boolean(state)));
    cursor = nextWorkflowLineagePaginationCursor(page.nextCursor, seenCursors, "relationship state");
    if (cursor && scannedRows >= WORKFLOW_LINEAGE_REBUILD_MAX_ROWS) {
      throw new Error("workflow lineage relationship state pagination exceeded the rebuild row budget");
    }
  } while (cursor);
  return states;
}

async function listAllWorkflowLineageRemovedEdgeStates(
  workflowLineage: PagedWorkflowLineagePersistence,
  namespace: string,
  runtimeId: string,
  scope: WorkflowLineageStorageScope
): Promise<StoredWorkflowLineageRemovedEdgeState[]> {
  const states: StoredWorkflowLineageRemovedEdgeState[] = [];
  const seenCursors = new Set<string>();
  let cursor: { updatedAt: string; id: string } | undefined;
  let scannedRows = 0;
  let pageCount = 0;
  do {
    pageCount += 1;
    assertWorkflowLineagePaginationBudget(scannedRows, pageCount, "removed edge state");
    const page = await workflowLineage.listRemovedEdgeStatesPage(namespace, runtimeId, scope, {
      limit: WORKFLOW_LINEAGE_REBUILD_PAGE_SIZE,
      ...(cursor ? { cursor } : {})
    });
    scannedRows += page.states.length;
    assertWorkflowLineagePaginationBudget(scannedRows, pageCount, "removed edge state");
    states.push(...page.states
      .map((state) => normalizeStoredRemovedEdgeState(state))
      .filter((state): state is StoredWorkflowLineageRemovedEdgeState => Boolean(state)));
    cursor = nextWorkflowLineagePaginationCursor(page.nextCursor, seenCursors, "removed edge state");
    if (cursor && scannedRows >= WORKFLOW_LINEAGE_REBUILD_MAX_ROWS) {
      throw new Error("workflow lineage removed edge state pagination exceeded the rebuild row budget");
    }
  } while (cursor);
  return states;
}

async function findWorkflowLineageRelationshipStateById(
  workflowLineage: PagedWorkflowLineagePersistence,
  namespace: string,
  runtimeId: string,
  relationshipId: string,
  scope: WorkflowLineageStorageScope
): Promise<StoredWorkflowLineageRelationshipState | null> {
  const seenCursors = new Set<string>();
  let cursor: { updatedAt: string; id: string } | undefined;
  let scannedRows = 0;
  let pageCount = 0;
  do {
    pageCount += 1;
    assertWorkflowLineagePaginationBudget(scannedRows, pageCount, "relationship lookup");
    const page = await workflowLineage.listRelationshipStatesPage(namespace, runtimeId, scope, {
      limit: WORKFLOW_LINEAGE_REBUILD_PAGE_SIZE,
      ...(cursor ? { cursor } : {})
    });
    scannedRows += page.states.length;
    assertWorkflowLineagePaginationBudget(scannedRows, pageCount, "relationship lookup");
    for (const state of page.states) {
      const normalized = normalizeStoredRelationshipState(state);
      if (normalized?.relationshipId === relationshipId) {
        return normalized;
      }
    }
    cursor = nextWorkflowLineagePaginationCursor(page.nextCursor, seenCursors, "relationship lookup");
    if (cursor && scannedRows >= WORKFLOW_LINEAGE_REBUILD_MAX_ROWS) {
      throw new Error("workflow lineage relationship lookup pagination exceeded the rebuild row budget");
    }
  } while (cursor);
  return null;
}

function assertWorkflowLineagePaginationBudget(
  scannedRows: number,
  pageCount: number,
  subject: string
): void {
  if (scannedRows > WORKFLOW_LINEAGE_REBUILD_MAX_ROWS) {
    throw new Error(`workflow lineage ${subject} pagination exceeded the rebuild row budget`);
  }
  if (pageCount > WORKFLOW_LINEAGE_REBUILD_MAX_PAGES) {
    throw new Error(`workflow lineage ${subject} pagination exceeded the rebuild page budget`);
  }
}

function nextWorkflowLineagePaginationCursor(
  nextCursor: { updatedAt: string; id: string } | undefined,
  seenCursors: Set<string>,
  subject: string
): { updatedAt: string; id: string } | undefined {
  if (!nextCursor) return undefined;
  const cursorKey = `${nextCursor.updatedAt}\0${nextCursor.id}`;
  if (seenCursors.has(cursorKey)) {
    throw new Error(`workflow lineage ${subject} pagination cursor did not advance`);
  }
  seenCursors.add(cursorKey);
  return nextCursor;
}

export async function rebuildWorkflowLineageRelationshipsProjection(
  runtimeId: string,
  persistence: PlatformPersistenceService | undefined,
  scope: WorkflowLineageStorageScope = {},
  options: { actor?: string } = {}
): Promise<WorkflowLineageProjectionRebuildResult> {
  const generatedAt = new Date().toISOString();
  const persistenceService = requireWorkflowLineageRelationshipPersistence(persistence);
  const workflowLineage = requirePagedWorkflowLineagePersistence(persistenceService);
  const namespace = workflowLineageNamespace();
  const storageRuntimeId = workflowLineageStorageRuntimeId(runtimeId, scope);
  const scopePayload = workflowLineageScopePayload(scope);
  const actor = options.actor?.trim() || "materialization-worker";
  const aggregate = normalizeStoredRelationships(await workflowLineage.getRelationshipsSnapshot(
    namespace,
    storageRuntimeId,
    scopePayload
  )) ?? emptyRelationships();
  const relationshipStates = await listAllWorkflowLineageRelationshipStates(
    workflowLineage,
    namespace,
    storageRuntimeId,
    scopePayload
  );
  const removedEdgeStates = await listAllWorkflowLineageRemovedEdgeStates(
    workflowLineage,
    namespace,
    storageRuntimeId,
    scopePayload
  );
  const relationships = mergeRelationshipRecords(
    aggregate,
    relationshipStates,
    removedEdgeStates
  );
  const snapshot: PlatformWorkflowLineageRelationshipsSnapshot = {
    ...storedRelationshipsFromOverlay(relationships),
    runtimeId: storageRuntimeId,
    ...scopePayload
  };
  const snapshotId = `${storageRuntimeId}@${relationships.updatedAt}`;
  const writeProjection = platformDatasetKernelWriteProjectionFromWorkflowLineageRebuild({
    generatedAt,
    runtimeId,
    storageRuntimeId,
    ...(scopePayload.projectId ? { projectId: scopePayload.projectId } : {}),
    snapshotId,
    relationships
  });
  const tenant = {
    ...(scopePayload.organizationId ? { organizationId: scopePayload.organizationId } : {}),
    ...(scopePayload.spaceId ? { spaceId: scopePayload.spaceId } : {})
  };
  const operations: PlatformPersistenceWriteOperation[] = [
    {
      kind: "workflow-lineage.relationships.upsert",
      namespace,
      snapshot
    },
    {
      kind: "event.append",
      event: {
        namespace,
        area: WORKFLOW_LINEAGE_AREA,
        eventType: "workflow-lineage.projection.rebuilt",
        recordId: storageRuntimeId,
        organizationId: scopePayload.organizationId,
        spaceId: scopePayload.spaceId,
        payload: {
          runtimeId,
          ...(storageRuntimeId !== runtimeId ? { storageRuntimeId } : {}),
          ...scopePayload,
          relationshipCount: relationships.relationships.length,
          removedEdgeCount: relationships.removedEdgeIds.length,
          updatedAt: relationships.updatedAt,
          updatedBy: actor,
          rebuiltAt: generatedAt
        }
      }
    }
  ];
  const projectionLedger: PlatformDatasetKernelProjectionPublishResult =
    await commitPlatformDatasetKernelProjectionWriteBatch(persistenceService, operations, writeProjection, {
        namespace,
        ...tenant,
        actor
      });
  const confirmedProjectionPublish = confirmedWorkflowLineageProjectionPublish(projectionLedger);
  return {
    ok: true,
    kind: "workflow_lineage_projection_rebuild",
    generatedAt,
    runtimeId,
    storageRuntimeId,
    snapshotId,
    writeProjection,
    publishReceipt: confirmedProjectionPublish.publishReceipt,
    activeView: confirmedProjectionPublish.activeView,
    relationshipCount: relationships.relationships.length,
    removedEdgeCount: relationships.removedEdgeIds.length,
    updatedAt: relationships.updatedAt,
    ...(relationships.updatedBy ? { updatedBy: relationships.updatedBy } : {})
  };
}

function confirmedWorkflowLineageProjectionPublish(
  result: PlatformDatasetKernelProjectionPublishResult
): ConfirmedWorkflowLineageProjectionPublish {
  const activeView = result.activeView;
  if (!activeView) {
    throw new WorkflowLineageRelationshipsError("DatasetKernel projection did not publish an active view for workflow lineage rebuild", 500);
  }
  if (!result.receipt?.activeView) {
    throw new WorkflowLineageRelationshipsError("DatasetKernel projection did not publish a receipt for workflow lineage rebuild", 500);
  }
  return platformDatasetKernelProjectionResultWithActiveView({
    publishReceipt: result.receipt,
    activeView
  }, activeView);
}

export async function compactWorkflowLineageRelationshipsProjection(
  runtimeId: string,
  persistence: PlatformPersistenceService | undefined,
  scope: WorkflowLineageStorageScope = {},
  options: { actor?: string; limit?: number } = {}
): Promise<WorkflowLineageProjectionCompactResult> {
  const generatedAt = new Date().toISOString();
  const persistenceService = requireWorkflowLineageRelationshipPersistence(persistence);
  const workflowLineage = requireCompactingWorkflowLineagePersistence(persistenceService);
  const namespace = workflowLineageNamespace();
  const storageRuntimeId = workflowLineageStorageRuntimeId(runtimeId, scope);
  const scopePayload = workflowLineageScopePayload(scope);
  const snapshot = normalizeStoredRelationships(await workflowLineage.getRelationshipsSnapshot(
    namespace,
    storageRuntimeId,
    scopePayload
  ));
  if (!snapshot) {
    throw new WorkflowLineageRelationshipsError("workflow lineage projection snapshot is required before compaction", 409);
  }
  const compaction = await workflowLineage.compactRelationshipOverlays(
    namespace,
    storageRuntimeId,
    scopePayload,
    {
      updatedAtThrough: snapshot.updatedAt,
      ...(options.limit !== undefined ? { limit: options.limit } : {})
    }
  );
  const actor = options.actor?.trim() || "materialization-worker";
  await persistenceService.writeBatch([{
    kind: "event.append",
    event: {
      namespace,
      area: WORKFLOW_LINEAGE_AREA,
      eventType: "workflow-lineage.projection.compacted",
      recordId: storageRuntimeId,
      organizationId: scopePayload.organizationId,
      spaceId: scopePayload.spaceId,
      payload: {
        runtimeId,
        ...(storageRuntimeId !== runtimeId ? { storageRuntimeId } : {}),
        ...scopePayload,
        relationshipRowsDeleted: compaction.relationshipRowsDeleted,
        removedEdgeRowsDeleted: compaction.removedEdgeRowsDeleted,
        updatedAtThrough: compaction.updatedAtThrough,
        compactedAt: generatedAt,
        compactedBy: actor
      }
    }
  }]);
  return {
    ok: true,
    kind: "workflow_lineage_projection_compaction",
    generatedAt,
    runtimeId,
    storageRuntimeId,
    snapshotId: `${storageRuntimeId}@${snapshot.updatedAt}`,
    relationshipRowsDeleted: compaction.relationshipRowsDeleted,
    removedEdgeRowsDeleted: compaction.removedEdgeRowsDeleted,
    updatedAtThrough: compaction.updatedAtThrough
  };
}

export async function queryWorkflowLineageRelationships(
  runtimeId: string,
  query: WorkflowLineageRelationshipQuery,
  persistence?: PlatformPersistenceService,
  scope: WorkflowLineageStorageScope = {}
): Promise<WorkflowLineageRelationshipQueryResult> {
  const normalizedQuery: WorkflowLineageRelationshipQuery = {
    ...(query.from ? { from: query.from } : {}),
    ...(query.to ? { to: query.to } : {}),
    ...(query.relationType ? { relationType: query.relationType } : {}),
    ...(query.state ? { state: query.state } : {}),
    includeDeleted: Boolean(query.includeDeleted || query.state === "deleted"),
    limit: boundedRelationshipQueryLimit(query.limit)
  };
  const storageRuntimeId = workflowLineageStorageRuntimeId(runtimeId, scope);
  const current = await readWorkflowLineageRelationships(runtimeId, persistence, scope);
  const records = new Map<string, WorkflowLineageRelationshipQueryRecord>();
  for (const relationship of current.relationships) {
    records.set(relationship.id, relationshipQueryRecordFromRelationship(relationship));
  }
  if (normalizedQuery.includeDeleted) {
    const persistenceService = requireWorkflowLineageRelationshipPersistence(persistence);
    try {
      const overlay = await readWorkflowLineageRelationshipRecordOverlay(storageRuntimeId, persistenceService, scope);
      for (const state of overlay.relationshipStates) {
        if (state.state === "deleted") {
          records.set(state.relationshipId, relationshipQueryRecordFromState(state));
        }
      }
    } catch (error) {
      rethrowConfiguredPersistenceError(persistenceService, error, "Query workflow lineage relationships");
    }
  }
  const relationshipRecords = [...records.values()]
    .filter((record) => relationshipRecordMatchesQuery(record, normalizedQuery))
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || left.id.localeCompare(right.id))
    .slice(0, normalizedQuery.limit);
  return {
    query: normalizedQuery,
    relationshipRecords,
    relationships: {
      relationships: relationshipRecords
        .filter((record) => record.state === "active" && record.relationship)
        .map((record) => record.relationship as WorkflowLineageRelationshipRecord),
      removedEdgeIds: current.removedEdgeIds,
      updatedAt: current.updatedAt,
      updatedBy: current.updatedBy
    }
  };
}

export async function readWorkflowLineageRelationshipHistory(
  runtimeId: string,
  relationshipId: string,
  limit?: number,
  persistence?: PlatformPersistenceService,
  scope: WorkflowLineageStorageScope = {}
): Promise<WorkflowLineageRelationshipHistoryItem[]> {
  const id = normalizeWorkflowLineageRelationshipId(relationshipId);
  const normalizedLimit = boundedRelationshipHistoryLimit(limit);
  const storageRuntimeId = workflowLineageStorageRuntimeId(runtimeId, scope);
  if (persistence?.workflowLineage) {
    try {
      const history = await persistence.workflowLineage.listRelationshipHistory(
        workflowLineageNamespace(),
        storageRuntimeId,
        id,
        workflowLineageScopePayload(scope),
        normalizedLimit
      );
      if (history.length) return history;
    } catch (error) {
      rethrowConfiguredPersistenceError(persistence, error, "Read workflow lineage relationship history");
    }
  }

  const persistenceService = requireWorkflowLineageRelationshipPersistence(persistence);
  const workflowLineage = requirePagedWorkflowLineagePersistence(persistenceService);
  let record: WorkflowLineageRelationshipQueryRecord | null = null;
  try {
    const state = await findWorkflowLineageRelationshipStateById(
      workflowLineage,
      workflowLineageNamespace(),
      storageRuntimeId,
      id,
      workflowLineageScopePayload(scope)
    );
    record = state ? relationshipQueryRecordFromState(state) : null;
  } catch (error) {
    rethrowConfiguredPersistenceError(persistenceService, error, "Read workflow lineage relationship history fallback");
  }
  return record ? [relationshipHistoryItemFromQueryRecord(runtimeId, id, record)].slice(0, normalizedLimit) : [];
}

async function persistWorkflowLineageRelationships(
  runtimeId: string,
  relationships: WorkflowLineageRelationships,
  eventType: "workflow-lineage.relationship.upserted" | "workflow-lineage.relationship.deleted",
  actor: string,
  eventDetails: Record<string, unknown>,
  persistence?: PlatformPersistenceService,
  scope: WorkflowLineageStorageScope = {}
): Promise<WorkflowLineageRelationships> {
  const storageRuntimeId = workflowLineageStorageRuntimeId(runtimeId, scope);
  const scopePayload = workflowLineageScopePayload(scope);
  const payload = storedRelationshipsFromOverlay(relationships);
  const persistenceService = requireWorkflowLineageRelationshipPersistence(persistence);
  requireDedicatedWorkflowLineagePersistence(persistenceService);
  const snapshot: PlatformWorkflowLineageRelationshipsSnapshot = {
    version: payload.version,
    runtimeId: storageRuntimeId,
    relationships: payload.relationships,
    removedEdgeIds: payload.removedEdgeIds,
    updatedAt: payload.updatedAt,
    updatedBy: payload.updatedBy,
    ...scopePayload
  };
  try {
    const namespace = workflowLineageNamespace();
    const generatedAt = new Date().toISOString();
    const transactionId = `${storageRuntimeId}@${relationships.updatedAt}`;
    const changedRelationship = eventType === "workflow-lineage.relationship.upserted"
      ? relationships.relationships.find((relationship) => (
          relationship.id === (eventDetails.relationship as { id?: unknown } | undefined)?.id
        ))
      : undefined;
    const changes = eventType === "workflow-lineage.relationship.upserted"
      ? changedRelationship
        ? [{ kind: "upsert" as const, relationship: changedRelationship }]
        : []
      : typeof eventDetails.relationshipId === "string"
        ? [{ kind: "delete" as const, edgeId: eventDetails.relationshipId }]
        : [];
    const writeProjection = platformDatasetKernelWriteProjectionFromWorkflowLineageMutation({
      generatedAt,
      runtimeId,
      storageRuntimeId,
      ...(scopePayload.projectId ? { projectId: scopePayload.projectId } : {}),
      transactionId,
      relationships,
      changes
    });
    const tenant = {
      ...(scopePayload.organizationId ? { organizationId: scopePayload.organizationId } : {}),
      ...(scopePayload.spaceId ? { spaceId: scopePayload.spaceId } : {})
    };
    const operations: PlatformPersistenceWriteOperation[] = [
      {
        kind: "workflow-lineage.relationships.upsert",
        namespace,
        snapshot
      },
      ...relationshipStateOperations(storageRuntimeId, relationships, eventType, actor, eventDetails, scopePayload),
      {
        kind: "event.append",
        event: {
          namespace,
          area: WORKFLOW_LINEAGE_AREA,
          eventType,
          recordId: storageRuntimeId,
          organizationId: scopePayload.organizationId,
          spaceId: scopePayload.spaceId,
          payload: {
            runtimeId,
            ...(storageRuntimeId !== runtimeId ? { storageRuntimeId } : {}),
            ...scopePayload,
            relationshipCount: relationships.relationships.length,
            removedEdgeCount: relationships.removedEdgeIds.length,
            updatedAt: relationships.updatedAt,
            updatedBy: actor,
            ...eventDetails
          }
        }
      }
    ];
    await commitPlatformDatasetKernelProjectionWriteBatch(persistenceService, operations, writeProjection, {
      namespace,
      ...tenant,
      actor,
      confirmActiveView: false
    });
    return relationships;
  } catch (error) {
    rethrowConfiguredPersistenceError(persistenceService, error, "Persist workflow lineage relationships");
    throw error;
  }
}

export async function upsertWorkflowLineageRelationship(
  runtimeId: string,
  request: WorkflowLineageRelationshipMutation,
  actor: string,
  options: RelationshipValidationOptions = {},
  persistence?: PlatformPersistenceService,
  scope: WorkflowLineageStorageScope = {}
): Promise<WorkflowLineageRelationships> {
  const current = await readWorkflowLineageRelationships(runtimeId, persistence, scope);
  const expectedUpdatedAt = normalizeExpectedUpdatedAt(request.expectedUpdatedAt);
  const relationship = normalizeWorkflowLineageRelationship(request, actor, options);
  const existingRelationship = current.relationships.find((item) => item.id === relationship.id);
  assertExpectedUpdatedAt(expectedUpdatedAt, existingRelationship?.updatedAt, "workflow lineage relationship");
  const now = relationship.updatedAt;
  const relationships = [
    ...current.relationships.filter((item) => item.id !== relationship.id),
    relationship
  ].sort((left, right) => left.id.localeCompare(right.id));
  const next: WorkflowLineageRelationships = {
    relationships,
    removedEdgeIds: current.removedEdgeIds.filter((edgeId) => edgeId !== relationship.id),
    updatedAt: now,
    updatedBy: actor
  };
  return persistWorkflowLineageRelationships(
    runtimeId,
    next,
    "workflow-lineage.relationship.upserted",
    actor,
    {
      relationship: {
        id: relationship.id,
        from: relationship.from,
        to: relationship.to,
        relationType: relationship.relationType,
        ...(relationship.label ? { label: relationship.label } : {}),
        ...(relationship.branchState ? { branchState: relationship.branchState } : {})
      }
    },
    persistence,
    scope
  );
}

export async function deleteWorkflowLineageRelationship(
  runtimeId: string,
  relationshipId: string,
  actor: string,
  options: { existingEdgeIds?: ReadonlySet<string>; expectedUpdatedAt?: string } = {},
  persistence?: PlatformPersistenceService,
  scope: WorkflowLineageStorageScope = {}
): Promise<WorkflowLineageRelationships> {
  const id = normalizeWorkflowLineageRelationshipId(relationshipId);
  const expectedUpdatedAt = normalizeExpectedUpdatedAt(options.expectedUpdatedAt);
  const current = await readWorkflowLineageRelationships(runtimeId, persistence, scope);
  const deletedRelationship = current.relationships.find((relationship) => relationship.id === id);
  const relationshipExists = Boolean(deletedRelationship);
  const generatedEdgeExists = options.existingEdgeIds?.has(id) ?? false;
  if (!relationshipExists && !generatedEdgeExists) {
    throw new WorkflowLineageRelationshipsError("workflow lineage relationship was not found", 404);
  }
  assertExpectedUpdatedAt(expectedUpdatedAt, deletedRelationship?.updatedAt, "workflow lineage relationship");
  const now = new Date().toISOString();
  const removedEdgeIds = !relationshipExists && generatedEdgeExists
    ? uniqueStrings([...current.removedEdgeIds, id])
    : current.removedEdgeIds.filter((edgeId) => edgeId !== id);
  const next: WorkflowLineageRelationships = {
    relationships: current.relationships.filter((relationship) => relationship.id !== id),
    removedEdgeIds,
    updatedAt: now,
    updatedBy: actor
  };
  return persistWorkflowLineageRelationships(
    runtimeId,
    next,
    "workflow-lineage.relationship.deleted",
    actor,
    {
      relationshipId: id,
      ...(deletedRelationship ? { relationship: deletedRelationship } : {}),
      relationshipExisted: relationshipExists,
      generatedEdgeRemoved: !relationshipExists && generatedEdgeExists
    },
    persistence,
    scope
  );
}
