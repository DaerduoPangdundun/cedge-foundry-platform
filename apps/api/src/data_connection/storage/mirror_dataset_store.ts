import type {
  DataConnectionDatasetKernelReadPlanDiagnostic,
  DataConnectionGovernedDatasetQueryResponse,
  DataConnectionMirroredDatasetRowEventRecord,
  DataConnectionMirroredDatasetRowEventsResponse,
  DataConnectionMirroredDatasetRowRecord,
  DataConnectionMirroredDatasetRowsResponse,
  DataConnectionSourceMirrorGovernanceResponse
} from "#shared/data-connection";
import {
  platformDatasetKernelReadModelFromDataConnectionGovernedDataset,
  platformDatasetKernelReadModelFromDataConnectionRowEvents,
  platformDatasetKernelReadModelFromDataConnectionRows
} from "#shared/platform-dataset-kernel";
import type { PlatformDatasetKernelActiveView } from "#shared/platform-dataset-kernel";
import {
  platformMirrorKernelDataConnectionReadSurfaceMetadata,
  platformMirrorKernelDataConnectionWithActiveView
} from "#shared/platform-mirror-kernel";
import {
  executePlatformDatasetKernelReadPlan,
  planPlatformDatasetKernelGovernedActiveViewRead,
  type PlatformDatasetKernelReadPlanResult
} from "../../core/persistence/platform_dataset_kernel_read_planner.js";
import {
  persistenceNamespace,
  rethrowConfiguredPersistenceError
} from "../../core/persistence/platform_persistence_helpers.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type {
  DataConnectionMirroredDatasetRowPage,
  DataConnectionMirroredDatasetRowPageOptions,
  DataConnectionMirroredDatasetRowEventFilters,
  DataConnectionMirroredDatasetRowFilters
} from "./data_connection_mirror_dataset_persistence.js";

export interface DataConnectionMirrorDatasetStore {
  listRows(limit?: number, filters?: DataConnectionMirroredDatasetRowFilters): Promise<DataConnectionMirroredDatasetRowRecord[]>;
  listRowsPage(options?: DataConnectionMirroredDatasetRowPageOptions): Promise<DataConnectionMirroredDatasetRowPage>;
  listRowEvents(limit?: number, filters?: DataConnectionMirroredDatasetRowEventFilters): Promise<DataConnectionMirroredDatasetRowEventRecord[]>;
  activeViewRead(
    filters?: DataConnectionMirroredDatasetRowFilters,
    rows?: DataConnectionMirroredDatasetRowRecord[]
  ): Promise<DataConnectionMirrorDatasetActiveViewRead>;
  activeView(
    filters?: DataConnectionMirroredDatasetRowFilters,
    rows?: DataConnectionMirroredDatasetRowRecord[]
  ): Promise<PlatformDatasetKernelActiveView | undefined>;
}

export interface DataConnectionMirrorDatasetStoreOptions {
  storage?: PlatformStorageOptions;
  persistence?: PlatformPersistenceService;
}

export interface DataConnectionMirrorDatasetActiveViewRead {
  activeView?: PlatformDatasetKernelActiveView;
  kernelRead?: DataConnectionDatasetKernelReadPlanDiagnostic;
}

export function createDataConnectionMirrorDatasetStore(
  options: DataConnectionMirrorDatasetStoreOptions
): DataConnectionMirrorDatasetStore {
  const storage = options.storage ?? {};
  return {
    listRows: (limit = 50, filters = {}) =>
      listStoredDataConnectionMirroredDatasetRows(storage, options.persistence, limit, filters),
    listRowsPage: (pageOptions = {}) =>
      listStoredDataConnectionMirroredDatasetRowsPage(storage, options.persistence, pageOptions),
    listRowEvents: (limit = 50, filters = {}) =>
      listStoredDataConnectionMirroredDatasetRowEvents(storage, options.persistence, limit, filters),
    activeViewRead: (filters = {}, rows = []) =>
      dataConnectionMirrorDatasetActiveViewRead(storage, options.persistence, filters, rows),
    activeView: (filters = {}, rows = []) =>
      dataConnectionMirrorDatasetActiveView(storage, options.persistence, filters, rows)
  };
}


export async function listStoredDataConnectionMirroredDatasetRows(
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  limit: number,
  filters: DataConnectionMirroredDatasetRowFilters
): Promise<DataConnectionMirroredDatasetRowRecord[]> {
  const persistenceService = requireDataConnectionMirrorDatasetPersistence(persistence);
  const datasetPersistence = requireDedicatedDataConnectionMirrorDatasetPersistence(persistenceService);
  try {
    return await datasetPersistence.listRows(
      persistenceNamespace(storage.namespace),
      boundedMirrorDatasetLimit(limit),
      filters
    );
  } catch (error) {
    rethrowConfiguredPersistenceError(
      persistenceService,
      error,
      "List Data Connection mirrored dataset rows"
    );
    throw error;
  }
}

export async function listStoredDataConnectionMirroredDatasetRowsPage(
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  options: DataConnectionMirroredDatasetRowPageOptions
): Promise<DataConnectionMirroredDatasetRowPage> {
  const persistenceService = requireDataConnectionMirrorDatasetPersistence(persistence);
  const datasetPersistence = requireDedicatedDataConnectionMirrorDatasetPersistence(persistenceService);
  try {
    return await datasetPersistence.listRowsPage(
      persistenceNamespace(storage.namespace),
      {
        ...options,
        limit: boundedMirrorDatasetLimit(options.limit ?? 50)
      }
    );
  } catch (error) {
    rethrowConfiguredPersistenceError(
      persistenceService,
      error,
      "List Data Connection mirrored dataset row page"
    );
    throw error;
  }
}


export async function listStoredDataConnectionMirroredDatasetRowEvents(
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  limit: number,
  filters: DataConnectionMirroredDatasetRowEventFilters
): Promise<DataConnectionMirroredDatasetRowEventRecord[]> {
  const persistenceService = requireDataConnectionMirrorDatasetPersistence(persistence);
  const datasetPersistence = requireDedicatedDataConnectionMirrorDatasetPersistence(persistenceService);
  try {
    return await datasetPersistence.listRowEvents(
      persistenceNamespace(storage.namespace),
      boundedMirrorDatasetLimit(limit),
      filters
    );
  } catch (error) {
    rethrowConfiguredPersistenceError(
      persistenceService,
      error,
      "List Data Connection mirrored dataset row events"
    );
    throw error;
  }
}


export function dataConnectionMirroredDatasetRowsResponse(
  page: DataConnectionMirroredDatasetRowPage | DataConnectionMirroredDatasetRowRecord[],
  options: {
    activeView?: PlatformDatasetKernelActiveView;
    kernelRead?: DataConnectionDatasetKernelReadPlanDiagnostic;
  } = {}
): DataConnectionMirroredDatasetRowsResponse {
  const rows = Array.isArray(page) ? page : page.rows;
  const generatedAt = new Date().toISOString();
  const kernel = platformDatasetKernelReadModelFromDataConnectionRows(rows, { generatedAt });
  const summary = Array.isArray(page)
    ? {
      total: rows.length,
      active: rows.filter((row) => row.active).length,
      deleted: rows.filter((row) => !row.active).length,
      totalMode: "exact" as const
    }
    : page.summary ?? {
      total: rows.length,
      active: rows.filter((row) => row.active).length,
      deleted: rows.filter((row) => !row.active).length,
      totalMode: "exact" as const
    };
  return platformMirrorKernelDataConnectionWithActiveView({
    ok: true,
    kind: "data_connection_mirrored_dataset_rows",
    generatedAt,
    items: rows,
    page: {
      limit: Array.isArray(page) ? rows.length : page.limit,
      nextCursor: Array.isArray(page) ? null : page.nextCursor ?? null,
    },
    kernel,
    storage: {
        ...platformMirrorKernelDataConnectionReadSurfaceMetadata({
            source: "mirrored_dataset_rows",
            generatedAt
        }),
        ...(options.kernelRead ? { kernelRead: options.kernelRead } : {})
    },
    summary
}, options.activeView);
}

export function dataConnectionGovernedDatasetQueryResponse(
  page: DataConnectionMirroredDatasetRowPage,
  governance: DataConnectionSourceMirrorGovernanceResponse,
  options: {
    activeView?: PlatformDatasetKernelActiveView;
    kernelRead?: DataConnectionDatasetKernelReadPlanDiagnostic;
  } = {}
): DataConnectionGovernedDatasetQueryResponse {
  const rows = page.rows;
  const generatedAt = new Date().toISOString();
  const latestRowUpdatedAt = latestTimestamp(rows.map((row) => row.updatedAt));
  const latestGovernanceAt = latestTimestamp([
    governance.summary.mirrors.latestSuccessfulRunAt,
    governance.summary.mirrors.checkpoints.latestSuccessfulRunAt,
    governance.summary.schemaReviews.latestPendingRequestedAt,
    governance.summary.schemaReviews.latestDecidedAt,
    governance.summary.schemaSnapshots.latestRecordedAt
  ]);
  const kernel = platformDatasetKernelReadModelFromDataConnectionGovernedDataset(rows, governance, { generatedAt });
  return platformMirrorKernelDataConnectionWithActiveView({
    ok: governance.ok,
    kind: "data_connection_governed_dataset_query",
    generatedAt,
    items: rows,
    page: { limit: page.limit, nextCursor: page.nextCursor ?? null },
    governance: {
        health: governance.health,
        summary: governance.summary
    },
    kernel,
    storage: {
        ...platformMirrorKernelDataConnectionReadSurfaceMetadata({
            source: "governed_dataset_query",
            generatedAt
        }),
        ...(options.kernelRead ? { kernelRead: options.kernelRead } : {})
    },
    summary: {
        total: rows.length,
        active: rows.filter((row) => row.active).length,
        deleted: rows.filter((row) => !row.active).length,
        mirrors: governance.summary.mirrors.totalMirrors,
        staleMirrors: governance.summary.mirrors.staleMirrors,
        pendingSchemaReviews: governance.summary.schemaReviews.pending,
        changedSchemaReviews: governance.summary.schemaReviews.changed,
        changedSchemaSnapshots: governance.summary.schemaSnapshots.changed,
        artifactCount: governance.summary.schemaSnapshots.artifactCount,
        fieldCount: governance.summary.schemaSnapshots.fieldCount,
        ...(latestRowUpdatedAt ? { latestRowUpdatedAt } : {}),
        ...(latestGovernanceAt ? { latestGovernanceAt } : {})
    }
}, options.activeView);
}

export async function dataConnectionMirrorDatasetActiveView(
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  filters: DataConnectionMirroredDatasetRowFilters = {},
  rows: DataConnectionMirroredDatasetRowRecord[] = []
): Promise<PlatformDatasetKernelActiveView | undefined> {
  return (await dataConnectionMirrorDatasetActiveViewRead(storage, persistence, filters, rows)).activeView;
}

export async function dataConnectionMirrorDatasetActiveViewRead(
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  filters: DataConnectionMirroredDatasetRowFilters = {},
  rows: DataConnectionMirroredDatasetRowRecord[] = []
): Promise<DataConnectionMirrorDatasetActiveViewRead> {
  if (!persistence || typeof persistence.listRecords !== "function") return {};
  const datasetId = filters.targetDatasetId ?? rows[0]?.targetDatasetId ?? rows[0]?.mirrorId;
  if (!datasetId) return {};
  const plan = planPlatformDatasetKernelGovernedActiveViewRead({
    datasetId,
    ...(filters.targetObjectTypeId ? { objectTypeId: filters.targetObjectTypeId } : {})
  }, {
    namespace: persistenceNamespace(storage.namespace),
    provider: "data_connection_mirror",
    ...(filters.organizationId ? { organizationId: filters.organizationId } : {}),
    ...(filters.spaceId ? { spaceId: filters.spaceId } : {}),
    limit: 1
  }, { proofMode: "projection_head" });
  const result = await executePlatformDatasetKernelReadPlan(persistence, plan);
  return {
    ...(result.read.activeView ? { activeView: result.read.activeView } : {}),
    kernelRead: dataConnectionDatasetKernelReadPlanDiagnostic(result)
  };
}

function dataConnectionDatasetKernelReadPlanDiagnostic(
  result: PlatformDatasetKernelReadPlanResult
): DataConnectionDatasetKernelReadPlanDiagnostic {
  return {
    kind: "data_connection_dataset_kernel_read_diagnostics",
    planId: result.plan.planId,
    strategy: result.plan.strategy,
    datasetId: result.plan.dataset.datasetId,
    generatedAt: result.read.generatedAt,
    status: result.read.status,
    recommendedAction: result.recommendedAction,
    ...(result.read.activeView?.transactionId ? { activeViewTransactionId: result.read.activeView.transactionId } : {}),
    ...(result.read.ledgerTransactionId ? { ledgerTransactionId: result.read.ledgerTransactionId } : {}),
    ...(result.read.provider ? { provider: result.read.provider } : {})
  };
}

export function dataConnectionMirroredDatasetRowEventsResponse(
  events: DataConnectionMirroredDatasetRowEventRecord[]
): DataConnectionMirroredDatasetRowEventsResponse {
  const generatedAt = new Date().toISOString();
  const latestCommittedAt = events
    .map((event) => event.committedAt)
    .sort((left, right) => right.localeCompare(left))[0];
  return {
    ok: true,
    kind: "data_connection_mirrored_dataset_row_events",
    generatedAt,
    events,
    kernel: platformDatasetKernelReadModelFromDataConnectionRowEvents(events, { generatedAt }),
    summary: {
      total: events.length,
      upserted: events.filter((event) => event.operation === "upsert").length,
      deleted: events.filter((event) => event.operation === "delete").length,
      ...(latestCommittedAt ? { latestCommittedAt } : {})
    }
  };
}


function requireDataConnectionMirrorDatasetPersistence(
  persistence: PlatformPersistenceService | undefined
): PlatformPersistenceService {
  if (!persistence) {
    throw new Error("PostgreSQL persistence is required for Data Connection mirror dataset storage");
  }
  return persistence;
}

function requireDedicatedDataConnectionMirrorDatasetPersistence(
  persistence: PlatformPersistenceService
): NonNullable<PlatformPersistenceService["dataConnectionMirrorDataset"]> {
  if (!persistence.dataConnectionMirrorDataset) {
    throw new Error("PostgreSQL Data Connection mirror dataset persistence is required");
  }
  return persistence.dataConnectionMirrorDataset;
}

function boundedMirrorDatasetLimit(limit = 50): number {
  return Math.max(1, Math.min(Number.isFinite(limit) ? Math.floor(limit) : 50, 1000));
}

function latestTimestamp(values: Array<string | undefined>): string | undefined {
  return values.filter(Boolean).sort((left, right) => right!.localeCompare(left!))[0];
}
