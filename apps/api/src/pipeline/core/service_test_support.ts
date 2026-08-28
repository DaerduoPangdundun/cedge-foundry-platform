import assert from "node:assert/strict";
import type {
  DataConnectionMirroredDatasetRowRecord,
  DataConnectionRegistryResponse,
  DataConnectionSourcePreviewRequest,
  DataConnectionSourcePreviewResponse
} from "#shared/data-connection";
import type { PlatformDataConnectionService } from "../../core/runtime/platform_runtime_services.js";
import type { DataConnectionProjectScope } from "../../data_connection/scope/project_scope.js";
import type { DataConnectionMirrorDatasetPersistence } from "../../data_connection/storage/data_connection_mirror_dataset_persistence.js";

export interface DataConnectionServiceOptions {
  missingSyncPreview?: boolean;
  previewLimits?: number[];
  previewScopes?: DataConnectionProjectScope[];
  registry?: DataConnectionRegistryResponse;
  syncPreviewRequests?: DataConnectionSourcePreviewRequest[];
}

export function dataConnectionService(
  options: DataConnectionServiceOptions = {}
): PlatformDataConnectionService {
  return {
    registry: async () => options.registry ?? registry(),
    sourceSchema: async () => null,
    sourcePreview: async (sourceId, request = {}, filters = {}) => {
      assert.equal(filters.resourceType, undefined);
      options.previewScopes?.push(filters);
      if (options.previewLimits) options.previewLimits.push(request.limit ?? 3);
      return sourceId === "orders-source" ? preview(request.limit ?? 3) : null;
    },
    syncPreview: async (syncId, request = {}, filters = {}) => {
      assert.equal(filters.resourceType, undefined);
      options.previewScopes?.push(filters);
      if (options.previewLimits) options.previewLimits.push(request.limit ?? 3);
      options.syncPreviewRequests?.push(request);
      if (options.missingSyncPreview) return null;
      return syncId === "orders-sync" ? syncPreview(request.limit ?? 3) : null;
    },
    listRuns: async () => ({
    ok: true,
    kind: "data_connection_sync_runs",
    generatedAt: new Date().toISOString(),
    root: "",
    items: [],
    page: { limit: 30, nextCursor: null }
}),
    runSyncs: async () => ({
      ok: true,
      kind: "data_connection_sync_run",
      generatedAt: new Date().toISOString(),
      root: "",
      runs: [],
      summary: { requested: 0, completed: 0, blocked: 0, queued: 0, rows: 0 }
    })
  };
}

export function mirrorDatasetPersistence(
  rows: DataConnectionMirroredDatasetRowRecord[]
): DataConnectionMirrorDatasetPersistence {
  return {
    listRows: async (_namespace, limit = rows.length, filters = {}) =>
      filterMirrorRows(rows, filters).slice(0, limit),
    listRowsPage: async (_namespace, options = {}) => {
      const filtered = filterMirrorRows(rows, options.filters ?? {});
      const matching = options.activeOnly ? filtered.filter((row) => row.active) : filtered;
      const limit = options.limit ?? matching.length;
      const cursorIndex = options.cursor
        ? matching.findIndex((row) =>
          row.updatedAt === options.cursor?.updatedAt
          && row.rowId === options.cursor?.rowId
        )
        : -1;
      const start = cursorIndex >= 0 ? cursorIndex + 1 : 0;
      const pageRows = matching.slice(start, start + limit);
      const lastRow = pageRows.at(-1);
      const hasMore = start + pageRows.length < matching.length;
      return {
        rows: pageRows,
        limit,
        ...(hasMore && lastRow ? {
          nextCursor: {
            updatedAt: lastRow.updatedAt,
            rowId: lastRow.rowId
          }
        } : {}),
        summary: {
          total: matching.length,
          active: matching.filter((row) => row.active).length,
          deleted: matching.filter((row) => !row.active).length
        }
      };
    },
    listRowEvents: async () => []
  };
}

function filterMirrorRows(
  rows: DataConnectionMirroredDatasetRowRecord[],
  filters: Parameters<DataConnectionMirrorDatasetPersistence["listRows"]>[2] = {}
): DataConnectionMirroredDatasetRowRecord[] {
  return rows.filter((row) =>
    (!filters.projectId || row.projectId === filters.projectId)
    && (!filters.resourceId || row.resourceId === filters.resourceId)
    && (!filters.resourceType || row.resourceType === filters.resourceType)
    && (!filters.sourceId || row.sourceId === filters.sourceId)
    && (!filters.targetDatasetId || row.targetDatasetId === filters.targetDatasetId)
    && (!filters.targetObjectTypeId || row.targetObjectTypeId === filters.targetObjectTypeId)
    && (filters.active === undefined || row.active === filters.active)
  );
}

export function mirroredRow(
  overrides: Partial<DataConnectionMirroredDatasetRowRecord> = {}
): DataConnectionMirroredDatasetRowRecord {
  const now = "2026-06-03T00:00:00.000Z";
  return {
    rowId: "mirrored-row-order-101",
    mirrorId: "source-mirror:project-1:dataset:orders-output:orders-source:orders-sync",
    projectId: "project-1",
    resourceId: "orders-output",
    resourceType: "dataset",
    sourceId: "orders-source",
    sourceInstanceId: "source-instance:orders-source",
    sourcePrimaryKey: "orders:orders-sync:order-101",
    targetDatasetId: "orders_output",
    targetObjectTypeId: "orders_output",
    schemaVersion: "v1",
    schemaDigest: "schema-orders",
    contentDigest: "content-orders-101",
    payload: {
      "Order ID": "order-101",
      Amount: 99.5
    },
    latestEventId: "event-order-101",
    lastRunId: "run-order-101",
    active: true,
    firstSeenAt: now,
    updatedAt: now,
    diagnostics: [],
    provenance: {
      provider: "source_mirror",
      sourceSystem: "Orders"
    },
    ...overrides
  };
}

export function registry(): DataConnectionRegistryResponse {
  return {
    ok: true,
    kind: "data_connection_registry",
    generatedAt: new Date().toISOString(),
    version: "test-registry",
    summary: {
      sources: 1,
      syncs: 1,
      agents: 0,
      webhooks: 0,
      ready: 2,
      partial: 0,
      blocked: 0,
      planned: 0
    },
    sources: [{
      id: "orders-source",
      name: "Orders",
      kind: "local_store",
      status: "ready",
      runtime: "local_store",
      system: "test",
      description: "Orders source",
      owner: "tester",
      authMode: "none",
      ontologyDataSources: ["dataset:project-1:orders"],
      capabilities: ["read"],
      syncIds: ["orders-sync"],
      agentIds: [],
      webhookIds: [],
      health: { configured: true, diagnostics: [] }
    }],
    sourceInstances: [],
    syncs: [{
      id: "orders-sync",
      sourceId: "orders-source",
      name: "Orders sync",
      mode: "manual",
      status: "ready",
      target: "orders_output",
      description: "Orders sync",
      schedule: "manual",
      tools: [],
      blockers: [],
      rows: 2
    }],
    agents: [],
    webhooks: [],
    configuration: {
      configured: true,
      root: "",
      mode: "configuration_required",
      files: [],
      validation: { ok: true, errors: [], warnings: [] }
    },
    governance: {
      credentialStorage: "test",
      writebackPolicy: "read-only",
      audit: []
    },
    gaps: [],
    nextActions: []
  };
}

function preview(limit: number): DataConnectionSourcePreviewResponse {
  const rows = [
    ["order-1", "ready"],
    ["order-2", "blocked"],
    ["order-3", "ready"]
  ].slice(0, limit);
  return {
    ok: true,
    kind: "data_connection_source_preview",
    generatedAt: new Date().toISOString(),
    sourceId: "orders-source",
    sourceName: "Orders",
    sampledAt: new Date().toISOString(),
    fields: [
      { name: "id", type: "String", nullable: false, origin: "provider", linked: 1, sourceField: "id" },
      { name: "status", type: "String", nullable: false, origin: "provider", linked: 1, sourceField: "status" }
    ],
    rows,
    rowCount: rows.length,
    masked: false,
    provenance: {
      provider: "connector_preview",
      actionable: true,
      actionability: "actionable_snapshot",
      syncIds: ["orders-sync"],
      ontologyDataSources: ["dataset:project-1:orders"]
    }
  };
}

function syncPreview(limit: number): DataConnectionSourcePreviewResponse {
  const rows = [
    ["order-1", "17.25"],
    ["order-2", "44.50"],
    ["order-3", "19.00"]
  ].slice(0, limit);
  return {
    ok: true,
    kind: "data_connection_source_preview",
    generatedAt: new Date().toISOString(),
    sourceId: "orders-source",
    sourceName: "Orders sync",
    sampledAt: new Date().toISOString(),
    fields: [
      { name: "Order ID", type: "String", nullable: false, origin: "sync artifact", linked: 1, sourceField: "order_id" },
      { name: "Amount", type: "Decimal", nullable: false, origin: "sync artifact", linked: 1, sourceField: "amount" }
    ],
    rows,
    rowCount: rows.length,
    masked: false,
    provenance: {
      provider: "connector_snapshot",
      actionable: true,
      actionability: "actionable_snapshot",
      syncIds: ["orders-sync"],
      ontologyDataSources: ["dataset:project-1:orders_sync"],
      diagnostics: ["Loaded preview rows from sync artifact artifact-orders."]
    }
  };
}
