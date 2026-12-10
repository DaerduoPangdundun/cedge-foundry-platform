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
import type {
  PlatformWorkflowLineageProjectionCompactOptions,
  PlatformWorkflowLineageProjectionRebuildOptions
} from "../../core/runtime/platform_runtime_services.js";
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
import type {
  PlatformWorkflowLineageOverlayCompactionResult,
  PlatformWorkflowLineageRelationshipsSnapshot
} from "../persistence/platform_workflow_lineage_persistence.js";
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

async function readWorkflowLineageRelationshipFrame(
  runtimeId: string,
  persistence: PlatformPersistenceService,
  scope: WorkflowLineageStorageScope = {},
  archiveQuery?: { from?: string; to?: string; relationType?: string; limit: number }
): Promise<{
  current: WorkflowLineageRelationships;
  relationshipStates: StoredWorkflowLineageRelationshipState[];
  compactedRelationshipStates: StoredWorkflowLineageRelationshipState[];
  snapshotVersion?: string | null;
}> {
  const namespace = workflowLineageNamespace();
  const scopePayload = workflowLineageScopePayload(scope);
  const workflowLineage = requirePagedWorkflowLineagePersistence(persistence);
  const read = async () => {
    const head = workflowLineage.getRelationshipsSnapshotHead
      ? await workflowLineage.getRelationshipsSnapshotHead(namespace, runtimeId, scopePayload)
      : { snapshot: await workflowLineage.getRelationshipsSnapshot(namespace, runtimeId, scopePayload) };
    const aggregate = normalizeStoredRelationships(head.snapshot) ?? emptyRelationships();
    const relationshipStates = await listAllWorkflowLineageRelationshipStates(workflowLineage, namespace, runtimeId, scopePayload);
    const removedEdgeStates = await listAllWorkflowLineageRemovedEdgeStates(workflowLineage, namespace, runtimeId, scopePayload);
    const normalized = head.snapshot && "storageMode" in head.snapshot && head.snapshot.storageMode === "normalized_rows";
    const archived = archiveQuery && normalized && workflowLineage.listCompactedRelationshipStates
      ? await workflowLineage.listCompactedRelationshipStates(namespace, runtimeId, scopePayload, archiveQuery)
      : [];
    return {
      current: mergeRelationshipRecords(aggregate, relationshipStates, removedEdgeStates),
      relationshipStates,
      compactedRelationshipStates: archived.map(normalizeStoredRelationshipState)
        .filter((state): state is StoredWorkflowLineageRelationshipState => state !== null),
      ...("version" in head ? { snapshotVersion: head.version } : {})
    };
  };
  try {
    return await (workflowLineage.withRelationshipReadSnapshot
      ? workflowLineage.withRelationshipReadSnapshot(scopePayload, read)
      : read());
  } catch (error) {
    rethrowConfiguredPersistenceError(persistence, error, "Read workflow lineage relationships");
    throw error;
  }
}

export async function readWorkflowLineageRelationships(
  runtimeId: string,
  persistence?: PlatformPersistenceService,
  scope: WorkflowLineageStorageScope = {}
): Promise<WorkflowLineageRelationships> {
  const storageRuntimeId = workflowLineageStorageRuntimeId(runtimeId, scope);
  const persistenceService = requireWorkflowLineageRelationshipPersistence(persistence);
  return (await readWorkflowLineageRelationshipFrame(storageRuntimeId, persistenceService, scope)).current;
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
  options: PlatformWorkflowLineageProjectionRebuildOptions = {}
): Promise<WorkflowLineageProjectionRebuildResult> {
  const generatedAt = new Date().toISOString();
  const persistenceService = requireWorkflowLineageRelationshipPersistence(persistence);
  const namespace = workflowLineageNamespace();
  const storageRuntimeId = workflowLineageStorageRuntimeId(runtimeId, scope);
  const scopePayload = workflowLineageScopePayload(scope);
  const actor = options.actor?.trim() || "materialization-worker";
  const { current: relationships, snapshotVersion } = await readWorkflowLineageRelationshipFrame(storageRuntimeId, persistenceService, scope);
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
  const outcome: Omit<WorkflowLineageProjectionRebuildResult, "publishReceipt" | "activeView"> = {
    ok: true,
    kind: "workflow_lineage_projection_rebuild",
    generatedAt,
    runtimeId,
    storageRuntimeId,
    snapshotId,
    writeProjection,
    relationshipCount: relationships.relationships.length,
    removedEdgeCount: relationships.removedEdgeIds.length,
    updatedAt: relationships.updatedAt,
    ...(relationships.updatedBy ? { updatedBy: relationships.updatedBy } : {})
  };
  const completion = options.prepareCompletion?.(outcome);
  const operations: PlatformPersistenceWriteOperation[] = [
    ...(completion ? [completion] : []),
    {
      kind: "workflow-lineage.relationships.upsert",
      namespace,
      ...tenant,
      snapshot,
      ...(snapshotVersion !== undefined ? { expectedSnapshotVersion: snapshotVersion } : {})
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
  return { ...outcome, ...confirmedProjectionPublish };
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
  options: PlatformWorkflowLineageProjectionCompactOptions = {}
): Promise<WorkflowLineageProjectionCompactResult> {
  const generatedAt = new Date().toISOString();
  const persistenceService = requireWorkflowLineageRelationshipPersistence(persistence);
  const workflowLineage = requireCompactingWorkflowLineagePersistence(persistenceService);
  const namespace = workflowLineageNamespace();
  const storageRuntimeId = workflowLineageStorageRuntimeId(runtimeId, scope);
  const scopePayload = workflowLineageScopePayload(scope);
  const head = workflowLineage.getRelationshipsSnapshotHead
    ? await workflowLineage.getRelationshipsSnapshotHead(namespace, storageRuntimeId, scopePayload)
    : { snapshot: await workflowLineage.getRelationshipsSnapshot(namespace, storageRuntimeId, scopePayload), version: undefined };
  const snapshot = normalizeStoredRelationships(head.snapshot);
  if (!snapshot) {
    throw new WorkflowLineageRelationshipsError("workflow lineage projection snapshot is required before compaction", 409);
  }
  const outcome = (result: PlatformWorkflowLineageOverlayCompactionResult): WorkflowLineageProjectionCompactResult => ({
    ok: true,
    kind: "workflow_lineage_projection_compaction",
    generatedAt,
    runtimeId,
    storageRuntimeId,
    snapshotId: `${storageRuntimeId}@${snapshot.updatedAt}`,
    ...result
  });
  const prepareCompletion = options.prepareCompletion;
  const compaction = await workflowLineage.compactRelationshipOverlays(
    namespace,
    storageRuntimeId,
    scopePayload,
    {
      updatedAtThrough: snapshot.updatedAt,
      ...(head.version !== undefined && head.version !== null ? { expectedSnapshotVersion: head.version } : {}),
      ...(options.limit !== undefined ? { limit: options.limit } : {}),
      ...(prepareCompletion ? { prepareCompletion: (result) => prepareCompletion(outcome(result)) } : {}),
      audit: {
        runtimeId,
        compactedAt: generatedAt,
        compactedBy: options.actor?.trim() || "materialization-worker"
      }
    }
  );
  return outcome(compaction);
}

export async function queryWorkflowLineageRelationships(
  runtimeId: string,
  query: WorkflowLineageRelationshipQuery,
  persistence?: PlatformPersistenceService,
  scope: WorkflowLineageStorageScope = {}
): Promise<WorkflowLineageRelationshipQueryResult> {
  const normalizedQuery: WorkflowLineageRelationshipQuery & { limit: number } = {
    ...(query.from ? { from: query.from } : {}),
    ...(query.to ? { to: query.to } : {}),
    ...(query.relationType ? { relationType: query.relationType } : {}),
    ...(query.state ? { state: query.state } : {}),
    includeDeleted: Boolean(query.includeDeleted || query.state === "deleted"),
    limit: boundedRelationshipQueryLimit(query.limit)
  };
  const storageRuntimeId = workflowLineageStorageRuntimeId(runtimeId, scope);
  const persistenceService = requireWorkflowLineageRelationshipPersistence(persistence);
  const archiveQuery = normalizedQuery.includeDeleted && normalizedQuery.state !== "active" ? normalizedQuery : undefined;
  const { current, relationshipStates, compactedRelationshipStates } = await readWorkflowLineageRelationshipFrame(
    storageRuntimeId, persistenceService, scope, archiveQuery
  );
  const records = new Map<string, WorkflowLineageRelationshipQueryRecord>();
  for (const relationship of current.relationships) {
    records.set(relationship.id, relationshipQueryRecordFromRelationship(relationship));
  }
  if (normalizedQuery.includeDeleted) {
    for (const state of relationshipStates) {
      if (state.state === "deleted") {
        records.set(state.relationshipId, relationshipQueryRecordFromState(state));
      }
    }
    for (const state of compactedRelationshipStates) {
      if (!records.has(state.relationshipId)) {
        records.set(state.relationshipId, relationshipQueryRecordFromState(state));
      }
    }
  }
  const relationshipRecords = [...records.values()]
    .filter((record) => relationshipRecordMatchesQuery(record, normalizedQuery))
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt)
      || (archiveQuery ? Buffer.compare(Buffer.from(left.id), Buffer.from(right.id)) : left.id.localeCompare(right.id)))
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
  let record: WorkflowLineageRelationshipQueryRecord | null = null;
  try {
    const workflowLineage = requireDedicatedWorkflowLineagePersistence(persistenceService);
    const namespace = workflowLineageNamespace();
    const scopePayload = workflowLineageScopePayload(scope);
    const state = workflowLineage.getRelationshipState
      ? normalizeStoredRelationshipState(await workflowLineage.getRelationshipState(namespace, storageRuntimeId, id, scopePayload))
      : await findWorkflowLineageRelationshipStateById(
          requirePagedWorkflowLineagePersistence(persistenceService), namespace, storageRuntimeId, id, scopePayload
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
  persistenceService: PlatformPersistenceService,
  scope: WorkflowLineageStorageScope,
  expectedSnapshotVersion?: string | null
): Promise<WorkflowLineageRelationships> {
  const storageRuntimeId = workflowLineageStorageRuntimeId(runtimeId, scope);
  const scopePayload = workflowLineageScopePayload(scope);
  const payload = storedRelationshipsFromOverlay(relationships);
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
        ...tenant,
        snapshot,
        ...(expectedSnapshotVersion !== undefined ? { expectedSnapshotVersion } : {})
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
  const persistenceService = requireWorkflowLineageRelationshipPersistence(persistence);
  const { current, snapshotVersion } = await readWorkflowLineageRelationshipFrame(
    workflowLineageStorageRuntimeId(runtimeId, scope), persistenceService, scope
  );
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
    persistenceService,
    scope,
    snapshotVersion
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
  const persistenceService = requireWorkflowLineageRelationshipPersistence(persistence);
  const { current, snapshotVersion } = await readWorkflowLineageRelationshipFrame(
    workflowLineageStorageRuntimeId(runtimeId, scope), persistenceService, scope
  );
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
    persistenceService,
    scope,
    snapshotVersion
  );
}
