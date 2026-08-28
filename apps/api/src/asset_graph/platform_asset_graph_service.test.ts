import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  PlatformAssetGraphResponse,
  PlatformAssetGraphSource
} from "#shared/asset-graph";
import {
  platformDatasetKernelWriteProjectionFromAssetGraphSnapshot
} from "#shared/platform-dataset-kernel";
import type { PlatformAssetGraphPersistedSnapshot } from "./platform_asset_graph_persistence.js";
import type { PlatformPersistenceService } from "../core/persistence/platform_persistence_service.js";
import {
  appendPlatformDatasetKernelProjectionTestEntry,
  listPlatformDatasetKernelActiveViewTestRecords,
  listPlatformDatasetKernelProjectionTestEntries
} from "../core/persistence/platform_dataset_kernel_projection_test_support.js";
import { createMemoryPlatformPersistence } from "../core/persistence/platform_persistence_memory.test_support.js";
import {
  assetGraphPrimitiveActiveView,
  materializePlatformAssetGraph,
  platformAssetGraphCommitGatewayWriteProjection
} from "./platform_asset_graph.js";
import { createPlatformAssetGraphService } from "./platform_asset_graph_service.js";
import { summarizePlatformAssetGraph } from "../platform/assets/platform_asset_ontology.js";
import type { PlatformRuntime } from "../core/runtime/platform_runtime_core.js";

describe("platform asset graph service", () => {
  it("returns latest persisted snapshots with visibility projection", async () => {
    const persistence = assetGraphMemoryPersistence(persistedSnapshot(graphWithNodes([
      runtimeCapabilityNode("core.asset-graph"),
      restrictedDataConnectionNode("source-windchill")
    ])));
    await seedAssetGraphActiveView(persistence, ASSET_GRAPH_TENANT);
    const service = createPlatformAssetGraphService(runtimeWithSnapshot(persistence));

    const result = await service.latestSnapshot({
      projectScope: ASSET_GRAPH_TENANT,
      visibility: { mode: "internal" }
    });

    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.status, 200);
    assert.equal(result.body.snapshotId, "snapshot-1");
    assert.equal(result.body.nodes, 1);
    assert.equal(result.body.graph.provenance.visibility?.mode, "internal");
    assert.equal(result.body.graph.nodes[0]?.id, "runtime_capability:core.asset-graph");
    assert.equal(result.body.graph.storage?.activeView?.transactionId, "snapshot-1");
    const graphKernelRead = result.body.graph.storage?.kernelRead;
    assert.ok(graphKernelRead);
    assert.equal(graphKernelRead.kind, "platform_asset_graph_dataset_kernel_read_diagnostic");
    assert.equal(graphKernelRead.datasetId, "asset-graph:runtime-1");
    assert.equal(graphKernelRead.status, "ready");
    assert.equal(graphKernelRead.recommendedAction, "serve_current_view");
    assert.equal(graphKernelRead.activeViewTransactionId, "snapshot-1");
    assert.equal("writeProjection" in result.body, false);
    assert.equal(Boolean(result.body.graph.writeProjection), false);
  });

  it("surfaces Asset Graph read-plan repair diagnostics when active view is missing", async () => {
    const persistence = assetGraphMemoryPersistence(persistedSnapshot(graphWithNodes([
      runtimeCapabilityNode("core.asset-graph")
    ])));
    const service = createPlatformAssetGraphService(runtimeWithSnapshot(persistence));

    const result = await service.latestSnapshot({
      projectScope: ASSET_GRAPH_TENANT
    });

    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.body.graph.storage?.activeView, undefined);
    const graphKernelRead = result.body.graph.storage?.kernelRead;
    assert.ok(graphKernelRead);
    assert.equal(graphKernelRead.kind, "platform_asset_graph_dataset_kernel_read_diagnostic");
    assert.equal(graphKernelRead.datasetId, "asset-graph:runtime-1");
    assert.equal(graphKernelRead.status, "missing_active_view");
    assert.equal(graphKernelRead.recommendedAction, "refresh_materialization");
    assert.equal(graphKernelRead.failedProofStep, "active_view");
  });

  it("persists materialized snapshots into dataset kernel active views", async () => {
    const persistence = assetGraphMemoryPersistence();
    const service = createPlatformAssetGraphService(runtimeWithAssetGraphPersistence(persistence));

    const result = await service.materialize({
      persist: true,
      projectScope: ASSET_GRAPH_TENANT
    });

    const activeView = result.activeView;
    const publishReceipt = result.publishReceipt;
    assert.ok(activeView);
    assert.ok(publishReceipt);
    assert.equal(activeView.transactionId, "snapshot-materialized");
    assert.equal(result.storage?.activeView?.transactionId, activeView.transactionId);
    assert.equal(publishReceipt.kind, "platform_dataset_kernel_projection_publish_receipt");
    assert.equal(publishReceipt.status, "published");
    assert.equal(publishReceipt.provider, "asset_graph");
    assert.equal(publishReceipt.transactionId, "snapshot-materialized");
    assert.equal(publishReceipt.ledgerTransactionId, "dataset-kernel:asset_graph:snapshot-materialized");
    const receiptActiveView = publishReceipt.activeView;
    assert.ok(receiptActiveView);
    assert.equal(receiptActiveView.transactionId, activeView.transactionId);
    const activeViews = await listPlatformDatasetKernelActiveViewTestRecords(persistence, {
      namespace: "runtime-1",
      ...ASSET_GRAPH_TENANT,
      datasetId: "asset-graph:runtime-1",
      limit: 1
    });
    assert.equal(activeViews[0]?.payload.dataset.datasetId, "asset-graph:runtime-1");
    assert.equal(activeViews[0]?.payload.viewId, "asset-graph:active-view:runtime-1");
    assert.equal(activeViews[0]?.payload.transactionId, "snapshot-materialized");
    assert.equal(publishReceipt.rowEventCount, activeViews[0]?.payload.rowCount);
    assert.deepEqual(result.storage?.activeView, activeViews[0]?.payload);
    assert.deepEqual(result.activeView, activeViews[0]?.payload);
    const materializedKernelRead = result.storage?.kernelRead;
    assert.ok(materializedKernelRead);
    assert.equal(materializedKernelRead.status, "ready");
    assert.equal(materializedKernelRead.recommendedAction, "serve_current_view");
    assert.equal(materializedKernelRead.activeViewTransactionId, "snapshot-materialized");

    const second = await service.materialize({
      persist: true,
      projectScope: ASSET_GRAPH_TENANT
    });
    const ledgerEntries = await listPlatformDatasetKernelProjectionTestEntries(persistence, {
      namespace: "runtime-1",
      ...ASSET_GRAPH_TENANT
    });

    const secondPublishReceipt = second.publishReceipt;
    assert.ok(secondPublishReceipt);
    assert.equal(secondPublishReceipt.status, "already_published");
    assert.equal(secondPublishReceipt.ledgerTransactionId, "dataset-kernel:asset_graph:snapshot-materialized");
    assert.equal(second.activeView?.transactionId, "snapshot-materialized");
    const alreadyPublishedKernelRead = second.storage?.kernelRead;
    assert.ok(alreadyPublishedKernelRead);
    assert.equal(alreadyPublishedKernelRead.status, "ready");
    assert.equal(alreadyPublishedKernelRead.recommendedAction, "serve_current_view");
    assert.equal(alreadyPublishedKernelRead.activeViewTransactionId, "snapshot-materialized");
    assert.equal(ledgerEntries.length, 1);
  });

  it("requires materialized Asset Graph write contracts before visibility projection", async () => {
    const persistence = assetGraphMemoryPersistence();
    const result = await materializePlatformAssetGraph(runtimeWithAssetGraphPersistence(persistence), {
      persist: true,
      projectScope: ASSET_GRAPH_TENANT
    });

    const writeProjection = result.writeProjection;
    assert.ok(writeProjection);
    assert.equal(writeProjection.projectionPlan.provider, "asset_graph");
    assert.equal(writeProjection.projectionPlan.status, "ready");
    assert.equal(writeProjection.transactions[0]?.transactionId, "snapshot-materialized");
    assert.equal(writeProjection.transactions[0]?.operation, "snapshot");
    assert.equal(writeProjection.activeView.transactionId, "snapshot-materialized");
    const activeView = result.activeView;
    const publishReceipt = result.publishReceipt;
    assert.ok(activeView);
    assert.ok(publishReceipt);
    assert.equal(activeView.transactionId, writeProjection.activeView.transactionId);
    assert.equal(result.storage?.activeView?.transactionId, activeView.transactionId);
    assert.equal(publishReceipt.transactionId, writeProjection.transactions[0]?.transactionId);
  });

  it("keeps materialized Asset Graph DatasetKernel active views isolated by tenant", async () => {
    const persistence = assetGraphMemoryPersistence();
    const runtime = runtimeWithAssetGraphPersistence(persistence);
    const service = createPlatformAssetGraphService(runtime);
    const tenantA = { organizationId: "org-asset-a", spaceId: "space-asset-a" };
    const tenantB = { organizationId: "org-asset-b", spaceId: "space-asset-b" };

    const materializedA = await service.materialize({
      persist: true,
      projectScope: tenantA
    });
    const materializedB = await service.materialize({
      persist: true,
      projectScope: tenantB
    });
    const ledgerA = await listPlatformDatasetKernelProjectionTestEntries(persistence, {
      namespace: "runtime-1",
      ...tenantA
    });
    const ledgerB = await listPlatformDatasetKernelProjectionTestEntries(persistence, {
      namespace: "runtime-1",
      ...tenantB
    });
    const activeViewsA = await listPlatformDatasetKernelActiveViewTestRecords(persistence, {
      namespace: "runtime-1",
      datasetId: "asset-graph:runtime-1",
      limit: 10,
      ...tenantA
    });
    const activeViewsB = await listPlatformDatasetKernelActiveViewTestRecords(persistence, {
      namespace: "runtime-1",
      datasetId: "asset-graph:runtime-1",
      limit: 10,
      ...tenantB
    });
    const readActiveViewA = await assetGraphPrimitiveActiveView(runtime, tenantA);
    const readActiveViewB = await assetGraphPrimitiveActiveView(runtime, tenantB);

    const publishReceiptA = materializedA.publishReceipt;
    const publishReceiptB = materializedB.publishReceipt;
    assert.ok(publishReceiptA);
    assert.ok(publishReceiptB);
    assert.equal(publishReceiptA.status, "published");
    assert.equal(publishReceiptB.status, "published");
    assert.equal(materializedA.storage?.activeView?.transactionId, "snapshot-materialized");
    assert.equal(materializedB.storage?.activeView?.transactionId, "snapshot-materialized");
    assert.deepEqual(ledgerA.map((entry) => entry.transactionId), [
      "dataset-kernel:asset_graph:snapshot-materialized"
    ]);
    assert.deepEqual(ledgerB.map((entry) => entry.transactionId), [
      "dataset-kernel:asset_graph:snapshot-materialized"
    ]);
    assert.equal(activeViewsA[0]?.organizationId, tenantA.organizationId);
    assert.equal(activeViewsB[0]?.organizationId, tenantB.organizationId);
    assert.deepEqual(activeViewsA.map((record) => record.payload.transactionId), ["snapshot-materialized"]);
    assert.deepEqual(activeViewsB.map((record) => record.payload.transactionId), ["snapshot-materialized"]);
    assert.deepEqual(readActiveViewA, activeViewsA[0]?.payload);
    assert.deepEqual(readActiveViewB, activeViewsB[0]?.payload);
  });

  it("returns a route-level not found result when no persisted snapshot exists", async () => {
    const service = createPlatformAssetGraphService(runtimeWithSnapshot(null));

    const result = await service.latestSnapshot({});

    assert.equal(result.ok, false);
    assert.equal(result.status, 404);
    assert.equal(result.body.error, "latest asset graph snapshot not found");
  });

  it("does not disguise persistence readiness failures as missing snapshots", async () => {
    const persistence = {
      ...assetGraphMemoryPersistence(),
      ready: async () => { throw new Error("database unavailable"); }
    } as PlatformPersistenceService;
    const service = createPlatformAssetGraphService(runtimeWithSnapshot(persistence));

    await assert.rejects(service.latestSnapshot({}), /database unavailable/);
  });

  it("does not disguise snapshot read failures as missing snapshots", async () => {
    const persistence = assetGraphMemoryPersistence();
    persistence.assetGraph!.readLatestSnapshot = async () => {
      throw new Error("snapshot query failed");
    };
    const service = createPlatformAssetGraphService(runtimeWithSnapshot(persistence));

    await assert.rejects(service.latestSnapshot({}), /snapshot query failed/);
  });

  it("runs graph queries through the persisted graph when requested", async () => {
    const persistence = assetGraphMemoryPersistence(persistedSnapshot(graphWithNodes([
      runtimeCapabilityNode("core.asset-graph")
    ])));
    await seedAssetGraphActiveView(persistence, ASSET_GRAPH_TENANT);
    const service = createPlatformAssetGraphService(runtimeWithSnapshot(persistence));

    const result = await service.query({
      projectScope: ASSET_GRAPH_TENANT,
      scope: "latest_persisted",
      nodeKinds: ["runtime_capability"],
      includeNeighbors: false,
      limit: 10
    });

    assert.equal(result.kind, "platform_asset_graph_query");
    assert.equal(result.provenance.snapshotId, "snapshot-1");
    assert.equal(result.nodes.length, 1);
    assert.equal(result.storage?.activeView?.transactionId, "snapshot-1");
    const queryKernelRead = result.storage?.kernelRead;
    assert.ok(queryKernelRead);
    assert.equal(queryKernelRead.status, "ready");
    assert.equal(queryKernelRead.recommendedAction, "serve_current_view");
    assert.equal(result.validation.ok, true);
  });

  it("uses latest persisted graph for validation when scope requests it", async () => {
    const service = createPlatformAssetGraphService(runtimeWithSnapshot(persistedSnapshot(graphWithNodes([
      runtimeCapabilityNode("core.asset-graph")
    ]))));

    const result = await service.validate({
      scope: "latest_persisted",
      limit: 10
    });

    assert.equal(result.ok, true);
    assert.equal(result.summary.nodes, 1);
  });
});

const ASSET_GRAPH_TENANT = {
  organizationId: "org-asset-graph",
  spaceId: "space-asset-graph"
};

function runtimeWithSnapshot(snapshotOrPersistence: PlatformAssetGraphPersistedSnapshot | PlatformPersistenceService | null): PlatformRuntime {
  const persistence = isPersistence(snapshotOrPersistence)
    ? snapshotOrPersistence
    : assetGraphMemoryPersistence(snapshotOrPersistence);
  return {
    id: "runtime-1",
    title: "Runtime 1",
    services: {
      persistence
    },
    capabilities: {
      list: () => [],
      has: () => false,
      getDescriptor: () => undefined,
      getService: () => undefined
    },
    async metadata() {
      throw new Error("not used");
    },
    async rebuildIndexes() {
      throw new Error("not used");
    }
  } as unknown as PlatformRuntime;
}

function runtimeWithAssetGraphPersistence(persistence: PlatformPersistenceService): PlatformRuntime {
  return {
    ...runtimeWithSnapshot(persistence),
    capabilities: {
      list: () => [{
        id: "core.asset-graph",
        title: { default: "Asset Graph" },
        description: { default: "Asset graph capability" },
        category: "core",
        routes: ["/api/assets/graph"]
      }],
      has: () => true,
      getDescriptor: () => undefined,
      getService: () => undefined
    },
    async metadata() {
      return {
        sections: [],
        scenarioAssets: [],
        businessCapabilities: [],
        marketplaceProducts: []
      };
    }
  } as unknown as PlatformRuntime;
}

function assetGraphMemoryPersistence(
  snapshot: PlatformAssetGraphPersistedSnapshot | null = null
): PlatformPersistenceService {
  const memory = createMemoryPlatformPersistence();
  return {
    ...memory,
    assetGraph: {
      prepareSnapshot(namespace, graph) {
        assert.equal(namespace, "runtime-1");
        return {
          snapshotId: "snapshot-materialized",
          persistedAt: "2026-05-25T00:00:00.000Z",
          runtimeId: "runtime-1",
          nodes: graph.nodes.length,
          edges: graph.edges.length,
          graph
        };
      },
      async writeSnapshot(namespace, graph) {
        assert.equal(namespace, "runtime-1");
        return {
          snapshotId: "snapshot-materialized",
          persistedAt: "2026-05-25T00:00:00.000Z",
          runtimeId: "runtime-1",
          nodes: graph.nodes.length,
          edges: graph.edges.length
        };
      },
      async readLatestSnapshot(namespace) {
        assert.equal(namespace, "runtime-1");
        return snapshot;
      }
    }
  };
}

async function seedAssetGraphActiveView(
  persistence: PlatformPersistenceService,
  tenant: { organizationId?: string; spaceId?: string } = {}
): Promise<void> {
  const generatedAt = "2026-05-25T00:00:00.000Z";
  await appendPlatformDatasetKernelProjectionTestEntry(
    persistence,
    platformAssetGraphCommitGatewayWriteProjection(
      platformDatasetKernelWriteProjectionFromAssetGraphSnapshot({
        snapshotId: "snapshot-1",
        persistedAt: generatedAt,
        runtimeId: "runtime-1"
      }, graphWithNodes([runtimeCapabilityNode("core.asset-graph")]), {
        generatedAt
      })
    ),
    {
      namespace: "runtime-1",
      ...tenant,
      createdAt: generatedAt
    }
  );
}

function isPersistence(value: PlatformAssetGraphPersistedSnapshot | PlatformPersistenceService | null): value is PlatformPersistenceService {
  return Boolean(value && "writeBatch" in value);
}

function persistedSnapshot(graph: PlatformAssetGraphResponse): PlatformAssetGraphPersistedSnapshot {
  return {
    snapshotId: "snapshot-1",
    persistedAt: "2026-05-25T00:00:00.000Z",
    runtimeId: "runtime-1",
    nodes: graph.nodes.length,
    edges: graph.edges.length,
    graph
  };
}

function graphWithNodes(nodes: PlatformAssetGraphResponse["nodes"]): PlatformAssetGraphResponse {
  return {
    ok: true,
    kind: "platform_asset_graph",
    generatedAt: "2026-05-25T00:00:00.000Z",
    nodes,
    edges: [],
    summary: summarizePlatformAssetGraph(nodes, []),
    provenance: {
      source: "platform.asset-graph",
      runtimeId: "runtime-1",
      diagnostics: []
    }
  };
}

function runtimeCapabilityNode(sourceId: string): PlatformAssetGraphResponse["nodes"][number] {
  return {
    id: `runtime_capability:${sourceId}`,
    kind: "runtime_capability",
    sourceId,
    label: sourceId,
    source: "runtime.capabilities"
  };
}

function restrictedDataConnectionNode(sourceId: string): PlatformAssetGraphResponse["nodes"][number] {
  return {
    id: `data_connection_source:${sourceId}`,
    kind: "data_connection_source",
    sourceId,
    label: sourceId,
    source: "data-connection.registry" as PlatformAssetGraphSource,
    metadata: {
      authMode: "api_key"
    }
  };
}
