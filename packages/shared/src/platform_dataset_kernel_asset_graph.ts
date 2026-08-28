import type {
  PlatformAssetGraphKernelReadModel,
  PlatformAssetGraphStorageKernelMetadata,
  PlatformAssetGraphStorageReadSurfaceSource
} from "./asset_graph.js";
import type {
  PlatformDatasetKernelActiveView,
  PlatformDatasetKernelRowEvent,
  PlatformDatasetKernelSchemaGovernance,
  PlatformDatasetKernelSourceRef
} from "./platform_dataset_kernel_core.js";
import {
  platformDatasetKernelActiveView,
  platformDatasetKernelLineageFromDataset,
  platformDatasetKernelRowEventFromProvider,
  platformDatasetKernelSchemaGovernance,
  platformDatasetKernelTransactionFromProvider
} from "./platform_dataset_kernel_runtime.js";
import {
  platformDatasetKernelReadModelFromTransactionProjectionPlan,
  platformDatasetKernelTransactionProjectionPlan,
  type PlatformDatasetKernelTransactionProjectionReadModel
} from "./platform_dataset_kernel_transaction_plan.js";
import {
  platformDatasetKernelFixedCollectionDigest,
  platformDatasetKernelFixedValueDigest
} from "./platform_dataset_kernel_fixed_digest.js";
import { platformStorageKernelReadSurfaceContract } from "./platform_storage_kernel.js";

interface AssetGraphStorageReadSurfaceDescriptor {
  surfaceId: string;
  readerId: string;
}

const ASSET_GRAPH_READ_SURFACES: Record<PlatformAssetGraphStorageReadSurfaceSource, AssetGraphStorageReadSurfaceDescriptor> = {
  asset_graph_materialized_graph: {
    surfaceId: "asset-graph.graph",
    readerId: "platform-asset-graph.materialize"
  },
  asset_graph_query: {
    surfaceId: "asset-graph.query",
    readerId: "platform-asset-graph.query"
  },
  asset_graph_lineage: {
    surfaceId: "asset-graph.lineage",
    readerId: "platform-asset-graph.lineage"
  },
  asset_graph_impact: {
    surfaceId: "asset-graph.impact",
    readerId: "platform-asset-graph.impact"
  }
};

export function platformDatasetKernelAssetGraphStorageMetadata(input: {
  source: PlatformAssetGraphStorageReadSurfaceSource;
  generatedAt: string;
  snapshotId?: string;
  activeView?: PlatformAssetGraphStorageKernelMetadata["activeView"];
  kernelRead?: PlatformAssetGraphStorageKernelMetadata["kernelRead"];
}): PlatformAssetGraphStorageKernelMetadata {
  const descriptor = ASSET_GRAPH_READ_SURFACES[input.source];
  const contract = platformStorageKernelReadSurfaceContract({
    ...descriptor,
    generatedAt: input.generatedAt
  });
  return {
    readSurface: {
      ...contract,
      source: input.source,
      ...(input.snapshotId ? { snapshotId: input.snapshotId } : {})
    },
    ...(input.activeView ? { activeView: input.activeView } : {}),
    ...(input.kernelRead ? { kernelRead: input.kernelRead } : {})
  };
}

export function platformDatasetKernelAssetGraphWithActiveView<T extends {
  kernel?: PlatformAssetGraphKernelReadModel;
  storage?: PlatformAssetGraphStorageKernelMetadata;
}>(
  graph: T,
  activeView: PlatformDatasetKernelActiveView | undefined
): T {
  if (!activeView) return graph;
  return {
    ...graph,
    ...(graph.kernel ? { kernel: { ...graph.kernel, activeView } } : {}),
    ...(graph.storage ? { storage: { ...graph.storage, activeView } } : {})
  };
}

export function platformDatasetKernelAssetGraphWithKernelRead<T extends {
  storage?: PlatformAssetGraphStorageKernelMetadata;
}>(
  graph: T,
  kernelRead: PlatformAssetGraphStorageKernelMetadata["kernelRead"] | undefined
): T {
  if (!kernelRead) return graph;
  return {
    ...graph,
    ...(graph.storage ? { storage: { ...graph.storage, kernelRead } } : {})
  };
}

export interface PlatformDatasetKernelAssetGraphSnapshotInput {
  snapshotId: string;
  persistedAt: string;
  runtimeId: string;
}

export interface PlatformDatasetKernelAssetGraphNodeInput {
  id: string;
  kind: string;
  sourceId: string;
  label: string;
  source: string;
  status?: string;
  route?: string;
  visibility?: string;
  metadata?: Record<string, string | number | boolean | string[]>;
}

export interface PlatformDatasetKernelAssetGraphEdgeInput {
  id: string;
  from: string;
  to: string;
  kind: string;
  label?: string;
  required?: boolean;
  source: string;
  visibility?: string;
  metadata?: Record<string, string | number | boolean | string[]>;
}

export function platformDatasetKernelWriteProjectionFromAssetGraphSnapshot(
  snapshot: PlatformDatasetKernelAssetGraphSnapshotInput,
  graph: {
    nodes: PlatformDatasetKernelAssetGraphNodeInput[];
    edges: PlatformDatasetKernelAssetGraphEdgeInput[];
  },
  options: { generatedAt: string }
): PlatformDatasetKernelTransactionProjectionReadModel {
  const dataset = assetGraphDataset(snapshot.runtimeId);
  const schemaGovernance = platformDatasetKernelSchemaGovernanceFromAssetGraphSnapshot(snapshot, graph);
  const contentDigest = assetGraphContentDigest(graph.nodes, graph.edges);
  const transactionSource: PlatformDatasetKernelSourceRef = {
    provider: "asset_graph",
    sourceId: "platform.asset-graph",
    sourceSystem: "asset_graph",
    runId: snapshot.runtimeId
  };
  const rowEvents = assetGraphKindSummaryRowEvents(snapshot, graph, dataset, transactionSource, schemaGovernance);
  const activeView = platformDatasetKernelActiveView({
    dataset,
    viewId: `asset-graph:active-view:${snapshot.runtimeId}`,
    transactionId: snapshot.snapshotId,
    transactionCommittedAt: snapshot.persistedAt,
    rowCount: graph.nodes.length + graph.edges.length,
    contentDigest,
    schemaDigest: schemaGovernance.schemaDigest,
    generatedAt: options.generatedAt
  });
  const transaction = platformDatasetKernelTransactionFromProvider("asset_graph", {
    transactionId: snapshot.snapshotId,
    dataset,
    operation: "snapshot",
    status: "committed",
    committedAt: snapshot.persistedAt,
    createdAt: snapshot.persistedAt,
    actor: "system:asset_graph",
    source: transactionSource,
    metrics: {
      rowCount: rowEvents.length
    },
    schemaGovernance
  });
  return platformDatasetKernelReadModelFromTransactionProjectionPlan(platformDatasetKernelTransactionProjectionPlan({
    provider: "asset_graph",
    generatedAt: options.generatedAt,
    transaction,
    rowEvents,
    activeView,
    schemaGovernance,
    lineage: platformDatasetKernelLineageFromDataset({
      dataset,
      upstream: [transaction.source],
      evidence: [`asset-graph-snapshot:${snapshot.snapshotId}`, contentDigest]
    })
  }));
}

export function platformDatasetKernelSchemaGovernanceFromAssetGraphSnapshot(
  snapshot: PlatformDatasetKernelAssetGraphSnapshotInput,
  graph: {
    nodes: PlatformDatasetKernelAssetGraphNodeInput[];
    edges: PlatformDatasetKernelAssetGraphEdgeInput[];
  }
): PlatformDatasetKernelSchemaGovernance {
  const fieldFingerprint = assetGraphSchemaFingerprint(graph.nodes, graph.edges);
  return platformDatasetKernelSchemaGovernance({
    schemaDigest: [
      "asset-graph",
      snapshot.runtimeId,
      graph.nodes.length,
      graph.edges.length,
      fieldFingerprint
    ].join(":"),
    schemaVersion: "asset-graph.v1",
    fieldFingerprint,
    reviewState: "asset_graph_schema_tracked",
    changeStatus: "unchanged",
    evidence: [
      `asset-graph-schema:${snapshot.snapshotId}`,
      ...assetGraphSchemaEntries(graph.nodes, graph.edges).map((entry) => `asset-graph-shape:${entry}`)
    ]
  });
}

function assetGraphKindSummaryRowEvents(
  snapshot: PlatformDatasetKernelAssetGraphSnapshotInput,
  graph: {
    nodes: PlatformDatasetKernelAssetGraphNodeInput[];
    edges: PlatformDatasetKernelAssetGraphEdgeInput[];
  },
  dataset: PlatformDatasetKernelActiveView["dataset"],
  source: PlatformDatasetKernelSourceRef,
  schemaGovernance?: PlatformDatasetKernelSchemaGovernance
): PlatformDatasetKernelRowEvent[] {
  const counts = new Map<string, { recordType: "node" | "edge"; kind: string; count: number }>();
  for (const node of graph.nodes) incrementAssetGraphKindCount(counts, "node", node.kind);
  for (const edge of graph.edges) incrementAssetGraphKindCount(counts, "edge", edge.kind);
  return [...counts.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, summary]) => platformDatasetKernelRowEventFromProvider("asset_graph", {
      eventId: `asset-graph:${snapshot.snapshotId}:${summary.recordType}-kind:${summary.kind}`,
      rowId: `${summary.recordType}-kind:${summary.kind}`,
      dataset,
      operation: "upsert",
      transactionId: snapshot.snapshotId,
      sourcePrimaryKey: `${summary.recordType}-kind:${summary.kind}`,
      contentDigest: platformDatasetKernelFixedValueDigest("asset-graph-kind-row", [
        snapshot.snapshotId,
        summary.recordType,
        summary.kind,
        summary.count
      ]),
      payload: {
        recordType: summary.recordType,
        kind: summary.kind,
        recordCount: summary.count,
        snapshotId: snapshot.snapshotId
      },
      committedAt: snapshot.persistedAt,
      diagnostics: [],
      source,
      ...(schemaGovernance ? { schemaGovernance } : {}),
      lineage: platformDatasetKernelLineageFromDataset({
        dataset,
        upstream: [source],
        evidence: [`asset-graph-${key}`]
      })
    }));
}

function incrementAssetGraphKindCount(
  counts: Map<string, { recordType: "node" | "edge"; kind: string; count: number }>,
  recordType: "node" | "edge",
  kind: string
): void {
  const key = `${recordType}:${kind}`;
  const current = counts.get(key);
  if (current) current.count += 1;
  else counts.set(key, { recordType, kind, count: 1 });
}

export function platformDatasetKernelDatasetRefFromAssetGraph(
  runtimeId: string
): PlatformDatasetKernelActiveView["dataset"] {
  return {
    datasetId: `asset-graph:${runtimeId}`,
    resourceType: "asset-graph"
  };
}

const assetGraphDataset = platformDatasetKernelDatasetRefFromAssetGraph;

function assetGraphSourceRefs(
  nodes: PlatformDatasetKernelAssetGraphNodeInput[],
  edges: PlatformDatasetKernelAssetGraphEdgeInput[],
  runtimeId: string
): PlatformDatasetKernelSourceRef[] {
  const refs = new Map<string, PlatformDatasetKernelSourceRef>();
  for (const node of nodes) {
    const ref = assetGraphSourceRef(node.source, node.sourceId, runtimeId);
    refs.set(JSON.stringify(ref), ref);
  }
  for (const edge of edges) {
    const ref = assetGraphSourceRef(edge.source, edge.id, runtimeId);
    refs.set(JSON.stringify(ref), ref);
  }
  return Array.from(refs.values());
}

function assetGraphSourceRef(
  sourceSystem: string,
  sourceId: string,
  runId: string
): PlatformDatasetKernelSourceRef {
  return {
    provider: "asset_graph",
    sourceId,
    sourceSystem,
    runId
  };
}

function assetGraphContentDigest(
  nodes: PlatformDatasetKernelAssetGraphNodeInput[],
  edges: PlatformDatasetKernelAssetGraphEdgeInput[]
): string {
  if (!nodes.length && !edges.length) return "graph:empty";
  return platformDatasetKernelFixedCollectionDigest("asset-graph", assetGraphDigestEntries(nodes, edges));
}

function* assetGraphDigestEntries(
  nodes: PlatformDatasetKernelAssetGraphNodeInput[],
  edges: PlatformDatasetKernelAssetGraphEdgeInput[]
): Generator<unknown> {
  for (const node of nodes) yield ["node", node.id, node.kind, node.source, node.sourceId];
  for (const edge of edges) yield ["edge", edge.id, edge.from, edge.kind, edge.to, edge.source];
}

function assetGraphSchemaFingerprint(
  nodes: PlatformDatasetKernelAssetGraphNodeInput[],
  edges: PlatformDatasetKernelAssetGraphEdgeInput[]
): string {
  const entries = assetGraphSchemaEntries(nodes, edges);
  return entries.length ? entries.join("|") : "empty";
}

function assetGraphSchemaEntries(
  nodes: PlatformDatasetKernelAssetGraphNodeInput[],
  edges: PlatformDatasetKernelAssetGraphEdgeInput[]
): string[] {
  return [...new Set([
    ...nodes.map((node) => `node:${node.kind}:${node.source}`),
    ...edges.map((edge) => `edge:${edge.kind}:${edge.source}`)
  ])].sort();
}
