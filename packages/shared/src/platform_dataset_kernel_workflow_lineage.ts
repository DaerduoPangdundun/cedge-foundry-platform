import type {
  WorkflowLineageEdge,
  WorkflowLineageNode,
  WorkflowLineageRelationshipRecord,
  WorkflowLineageRelationshipQueryRecord,
  WorkflowLineageRelationships,
  WorkflowLineageStorageKernelMetadata,
  WorkflowLineageStorageReadSurfaceSource
} from "./workflow_lineage.js";
import type {
  PlatformDatasetKernelActiveView,
  PlatformDatasetKernelActiveViewReadModel,
  PlatformDatasetKernelDatasetRef,
  PlatformDatasetKernelLineageContract,
  PlatformDatasetKernelReadModel,
  PlatformDatasetKernelRowEvent,
  PlatformDatasetKernelSchemaGovernance
} from "./platform_dataset_kernel_core.js";
import {
  platformDatasetKernelActiveView,
  platformDatasetKernelActiveViewReadModelFromProvider,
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
import { platformStorageKernelReadSurfaceContract } from "./platform_storage_kernel.js";

interface WorkflowLineageReadSurfaceDescriptor {
  surfaceId: string;
  readerId: string;
}

const WORKFLOW_LINEAGE_READ_SURFACES: Record<
  WorkflowLineageStorageReadSurfaceSource,
  WorkflowLineageReadSurfaceDescriptor
> = {
  workflow_lineage_graph: {
    surfaceId: "workflow-lineage.graph",
    readerId: "workflow-lineage.graph.read"
  },
  workflow_lineage_relationships: {
    surfaceId: "workflow-lineage.relationships",
    readerId: "workflow-lineage.relationships.read"
  }
};

export function platformDatasetKernelWorkflowLineageStorageMetadata(input: {
  source: WorkflowLineageStorageReadSurfaceSource;
  generatedAt: string;
  activeView?: WorkflowLineageStorageKernelMetadata["activeView"];
  kernelRead?: WorkflowLineageStorageKernelMetadata["kernelRead"];
}): WorkflowLineageStorageKernelMetadata {
  const descriptor = WORKFLOW_LINEAGE_READ_SURFACES[input.source];
  return {
    readSurface: {
      ...platformStorageKernelReadSurfaceContract({
        ...descriptor,
        generatedAt: input.generatedAt
      }),
      source: input.source
    },
    ...(input.activeView ? { activeView: input.activeView } : {}),
    ...(input.kernelRead ? { kernelRead: input.kernelRead } : {})
  };
}

export function platformDatasetKernelWorkflowLineageWithActiveView<T extends {
  kernel?: PlatformDatasetKernelReadModel;
  storage?: WorkflowLineageStorageKernelMetadata;
}>(
  envelope: T,
  activeView: PlatformDatasetKernelActiveView | undefined
): T {
  if (!activeView) return envelope;
  return {
    ...envelope,
    ...(envelope.kernel ? { kernel: { ...envelope.kernel, activeView } } : {}),
    ...(envelope.storage ? { storage: { ...envelope.storage, activeView } } : {})
  } as T;
}

export function platformDatasetKernelWorkflowLineageWithKernelRead<T extends {
  storage?: WorkflowLineageStorageKernelMetadata;
}>(
  envelope: T,
  kernelRead: WorkflowLineageStorageKernelMetadata["kernelRead"] | undefined
): T {
  if (!kernelRead) return envelope;
  return {
    ...envelope,
    ...(envelope.storage ? { storage: { ...envelope.storage, kernelRead } } : {})
  };
}

export function platformDatasetKernelReadModelFromWorkflowLineageGraph(options: {
  generatedAt: string;
  runtimeId: string;
  projectId?: string;
  nodes: WorkflowLineageNode[];
  edges: WorkflowLineageEdge[];
  relationships: WorkflowLineageRelationships;
}): PlatformDatasetKernelActiveViewReadModel {
  const activeView = platformDatasetKernelActiveViewFromWorkflowLineage({
    generatedAt: options.generatedAt,
    runtimeId: options.runtimeId,
    projectId: options.projectId,
    nodeCount: options.nodes.length,
    edgeCount: options.edges.length,
    relationshipCount: options.relationships.relationships.length,
    removedEdgeCount: options.relationships.removedEdgeIds.length,
    contentDigest: workflowLineageGraphContentDigest(options.nodes, options.edges, options.relationships)
  });
  return platformDatasetKernelActiveViewReadModelFromProvider("workflow_lineage", {
    generatedAt: options.generatedAt,
    dataset: activeView.dataset,
    activeView,
    lineage: platformDatasetKernelLineageFromWorkflowLineageGraph({
      runtimeId: options.runtimeId,
      dataset: activeView.dataset,
      nodes: options.nodes,
      edges: options.edges,
      relationships: options.relationships
    })
  });
}

export function platformDatasetKernelReadModelFromWorkflowLineageRelationships(options: {
  generatedAt: string;
  runtimeId: string;
  projectId?: string;
  relationships: WorkflowLineageRelationships;
  relationshipRecords?: WorkflowLineageRelationshipQueryRecord[];
}): PlatformDatasetKernelActiveViewReadModel {
  const relationshipCount = options.relationshipRecords?.length ?? options.relationships.relationships.length;
  const contentDigest = workflowLineageRelationshipsContentDigest(options.relationships, options.relationshipRecords);
  const activeView = platformDatasetKernelActiveViewFromWorkflowLineage({
    generatedAt: options.generatedAt,
    runtimeId: options.runtimeId,
    projectId: options.projectId,
    relationshipCount: options.relationships.relationships.length,
    removedEdgeCount: options.relationships.removedEdgeIds.length,
    rowCount: relationshipCount + options.relationships.removedEdgeIds.length,
    contentDigest
  });
  return platformDatasetKernelActiveViewReadModelFromProvider("workflow_lineage", {
    generatedAt: options.generatedAt,
    dataset: activeView.dataset,
    activeView,
    lineage: platformDatasetKernelLineageFromDataset({
      dataset: activeView.dataset,
      upstream: [{
        provider: "workflow_lineage",
        sourceId: "workflow_lineage.relationships",
        sourceSystem: "workflow_lineage",
        runId: options.runtimeId
      }],
      evidence: [contentDigest]
    })
  });
}

export function platformDatasetKernelWriteProjectionFromWorkflowLineageRebuild(options: {
  generatedAt: string;
  runtimeId: string;
  storageRuntimeId?: string;
  projectId?: string;
  snapshotId: string;
  relationships: WorkflowLineageRelationships;
}): PlatformDatasetKernelTransactionProjectionReadModel {
  const dataset = platformDatasetKernelDatasetRefFromWorkflowLineage(options.runtimeId, options.projectId);
  const schemaGovernance = platformDatasetKernelSchemaGovernanceFromWorkflowLineageRelationships(options);
  const rowEvents = workflowLineageProjectionRowEvents({
    dataset,
    runtimeId: options.storageRuntimeId ?? options.runtimeId,
    snapshotId: options.snapshotId,
    committedAt: options.generatedAt,
    relationships: options.relationships,
    schemaGovernance
  });
  const contentDigest = workflowLineageRelationshipsContentDigest(options.relationships);
  const activeView = platformDatasetKernelActiveView({
    dataset,
    viewId: `workflow-lineage:active-view:${dataset.datasetId}`,
    transactionId: options.snapshotId,
    transactionCommittedAt: options.generatedAt,
    rowCount: rowEvents.length,
    contentDigest,
    schemaDigest: schemaGovernance.schemaDigest,
    generatedAt: options.generatedAt
  });
  const transaction = platformDatasetKernelTransactionFromProvider("workflow_lineage", {
    transactionId: options.snapshotId,
    dataset,
    operation: "snapshot",
    status: "committed",
    committedAt: options.generatedAt,
    createdAt: options.generatedAt,
    actor: "system:workflow_lineage",
    source: {
      sourceId: "workflow_lineage.relationships",
      sourceSystem: "workflow_lineage",
      runId: options.storageRuntimeId ?? options.runtimeId
    },
    metrics: {
      rowCount: rowEvents.length
    },
    schemaGovernance
  });
  return platformDatasetKernelReadModelFromTransactionProjectionPlan(platformDatasetKernelTransactionProjectionPlan({
    provider: "workflow_lineage",
    generatedAt: options.generatedAt,
    transaction,
    rowEvents,
    activeView,
    schemaGovernance,
    lineage: platformDatasetKernelLineageFromDataset({
      dataset,
      upstream: [{
        provider: "workflow_lineage",
        sourceId: "workflow_lineage.relationships",
        sourceSystem: "workflow_lineage",
        runId: options.storageRuntimeId ?? options.runtimeId
      }],
      evidence: [`workflow-lineage-snapshot:${options.snapshotId}`, contentDigest]
    })
  }));
}

export function platformDatasetKernelWriteProjectionFromWorkflowLineageMutation(options: {
  generatedAt: string;
  runtimeId: string;
  storageRuntimeId?: string;
  projectId?: string;
  transactionId: string;
  relationships: WorkflowLineageRelationships;
  changes: Array<
    | { kind: "upsert"; relationship: WorkflowLineageRelationshipRecord }
    | { kind: "delete"; edgeId: string }
  >;
}): PlatformDatasetKernelTransactionProjectionReadModel {
  const dataset = platformDatasetKernelDatasetRefFromWorkflowLineage(options.runtimeId, options.projectId);
  const schemaGovernance = platformDatasetKernelSchemaGovernanceFromWorkflowLineageRelationships({
    runtimeId: options.runtimeId,
    ...(options.projectId ? { projectId: options.projectId } : {}),
    snapshotId: options.transactionId,
    relationships: options.relationships
  });
  const rowEventOptions = {
    dataset,
    runtimeId: options.storageRuntimeId ?? options.runtimeId,
    snapshotId: options.transactionId,
    committedAt: options.generatedAt,
    schemaGovernance
  };
  const rowEvents = options.changes.map((change) => change.kind === "upsert"
    ? workflowLineageRelationshipRowEvent(change.relationship, rowEventOptions)
    : workflowLineageRemovedEdgeRowEvent(change.edgeId, rowEventOptions));
  const contentDigest = workflowLineageRelationshipsContentDigest(options.relationships);
  const activeView = platformDatasetKernelActiveView({
    dataset,
    viewId: `workflow-lineage:active-view:${dataset.datasetId}`,
    transactionId: options.transactionId,
    transactionCommittedAt: options.generatedAt,
    rowCount: options.relationships.relationships.length + options.relationships.removedEdgeIds.length,
    contentDigest,
    schemaDigest: schemaGovernance.schemaDigest,
    generatedAt: options.generatedAt
  });
  const transaction = platformDatasetKernelTransactionFromProvider("workflow_lineage", {
    transactionId: options.transactionId,
    dataset,
    operation: options.changes.some((change) => change.kind === "upsert") ? "update" : "delete",
    status: "committed",
    committedAt: options.generatedAt,
    createdAt: options.generatedAt,
    actor: "system:workflow_lineage",
    source: {
      sourceId: "workflow_lineage.relationships",
      sourceSystem: "workflow_lineage",
      runId: options.storageRuntimeId ?? options.runtimeId
    },
    metrics: { rowCount: rowEvents.length },
    schemaGovernance
  });
  return platformDatasetKernelReadModelFromTransactionProjectionPlan(platformDatasetKernelTransactionProjectionPlan({
    provider: "workflow_lineage",
    generatedAt: options.generatedAt,
    transaction,
    rowEvents,
    activeView,
    schemaGovernance,
    lineage: platformDatasetKernelLineageFromDataset({
      dataset,
      upstream: [{
        provider: "workflow_lineage",
        sourceId: "workflow_lineage.relationships",
        sourceSystem: "workflow_lineage",
        runId: options.storageRuntimeId ?? options.runtimeId
      }],
      evidence: [`workflow-lineage-mutation:${options.transactionId}`, contentDigest]
    })
  }));
}

export function platformDatasetKernelSchemaGovernanceFromWorkflowLineageRelationships(options: {
  runtimeId: string;
  projectId?: string;
  snapshotId: string;
  relationships: WorkflowLineageRelationships;
}): PlatformDatasetKernelSchemaGovernance {
  const dataset = platformDatasetKernelDatasetRefFromWorkflowLineage(options.runtimeId, options.projectId);
  const fieldFingerprint = workflowLineageRelationshipsSchemaFingerprint(options.relationships);
  return platformDatasetKernelSchemaGovernance({
    schemaDigest: [
      "workflow-lineage",
      dataset.datasetId,
      "relationships",
      fieldFingerprint
    ].join(":"),
    schemaVersion: "workflow-lineage.relationships.v1",
    fieldFingerprint,
    reviewState: "workflow_lineage_schema_tracked",
    changeStatus: "unchanged",
    evidence: [
      `workflow-lineage-schema:${options.snapshotId}`,
      ...workflowLineageRelationshipsSchemaEntries(options.relationships).map((entry) =>
        `workflow-lineage-shape:${entry}`)
    ]
  });
}

function platformDatasetKernelActiveViewFromWorkflowLineage(options: {
  generatedAt: string;
  runtimeId: string;
  projectId?: string;
  nodeCount?: number;
  edgeCount?: number;
  relationshipCount?: number;
  removedEdgeCount?: number;
  rowCount?: number;
  contentDigest: string;
}): PlatformDatasetKernelActiveView {
  const dataset = platformDatasetKernelDatasetRefFromWorkflowLineage(options.runtimeId, options.projectId);
  const rowCount = options.rowCount
    ?? (options.nodeCount ?? 0)
      + (options.edgeCount ?? 0)
      + (options.relationshipCount ?? 0)
      + (options.removedEdgeCount ?? 0);
  return platformDatasetKernelActiveView({
    dataset,
    viewId: `workflow-lineage:active-view:${dataset.datasetId}`,
    rowCount,
    contentDigest: options.contentDigest,
    generatedAt: options.generatedAt
  });
}

function platformDatasetKernelLineageFromWorkflowLineageGraph(options: {
  runtimeId: string;
  dataset: PlatformDatasetKernelDatasetRef;
  nodes: WorkflowLineageNode[];
  edges: WorkflowLineageEdge[];
  relationships: WorkflowLineageRelationships;
}): PlatformDatasetKernelLineageContract {
  const contentDigest = workflowLineageGraphContentDigest(
    options.nodes,
    options.edges,
    options.relationships
  );
  return platformDatasetKernelLineageFromDataset({
    dataset: options.dataset,
    upstream: [
      ...options.nodes.map((node) => ({
        provider: "workflow_lineage" as const,
        sourceId: node.provenance.sourceContract,
        sourceSystem: node.kind,
        runId: options.runtimeId
      })),
      ...options.edges.map((edge) => ({
        provider: "workflow_lineage" as const,
        sourceId: edge.provenance.sourceContract,
        sourceSystem: edge.relationType,
        runId: options.runtimeId
      })),
      ...(options.relationships.relationships.length || options.relationships.removedEdgeIds.length ? [{
        provider: "workflow_lineage" as const,
        sourceId: "workflow_lineage.relationships",
        sourceSystem: "workflow_lineage",
        runId: options.runtimeId
      }] : [])
    ],
    evidence: [contentDigest]
  });
}

function workflowLineageProjectionRowEvents(options: {
  dataset: PlatformDatasetKernelDatasetRef;
  runtimeId: string;
  snapshotId: string;
  committedAt: string;
  relationships: WorkflowLineageRelationships;
  schemaGovernance?: PlatformDatasetKernelSchemaGovernance;
}): PlatformDatasetKernelRowEvent[] {
  return [
    ...options.relationships.relationships.map((relationship) =>
      workflowLineageRelationshipRowEvent(relationship, options)),
    ...options.relationships.removedEdgeIds.map((edgeId) =>
      workflowLineageRemovedEdgeRowEvent(edgeId, options))
  ];
}

function workflowLineageRelationshipRowEvent(
  relationship: WorkflowLineageRelationshipRecord,
  options: {
    dataset: PlatformDatasetKernelDatasetRef;
    runtimeId: string;
    snapshotId: string;
    committedAt: string;
    schemaGovernance?: PlatformDatasetKernelSchemaGovernance;
  }
): PlatformDatasetKernelRowEvent {
  return platformDatasetKernelRowEventFromProvider("workflow_lineage", {
    eventId: `workflow-lineage:${options.snapshotId}:relationship:${relationship.id}`,
    rowId: relationship.id,
    dataset: options.dataset,
    operation: "upsert",
    transactionId: options.snapshotId,
    sourcePrimaryKey: relationship.id,
    contentDigest: workflowLineageRelationshipContentDigest(relationship),
    payload: relationship as unknown as Record<string, unknown>,
    committedAt: options.committedAt,
    diagnostics: [],
    source: {
      sourceId: "workflow_lineage.relationships",
      sourceSystem: "workflow_lineage",
      runId: options.runtimeId
    },
    ...(options.schemaGovernance ? { schemaGovernance: options.schemaGovernance } : {}),
    lineage: platformDatasetKernelLineageFromDataset({
      dataset: options.dataset,
      upstream: [{
        provider: "workflow_lineage",
        sourceId: "workflow_lineage.relationships",
        sourceSystem: "workflow_lineage",
        runId: options.runtimeId
      }],
      evidence: [`workflow-lineage-relationship:${relationship.id}`]
    })
  });
}

function workflowLineageRemovedEdgeRowEvent(
  edgeId: string,
  options: {
    dataset: PlatformDatasetKernelDatasetRef;
    runtimeId: string;
    snapshotId: string;
    committedAt: string;
    schemaGovernance?: PlatformDatasetKernelSchemaGovernance;
  }
): PlatformDatasetKernelRowEvent {
  return platformDatasetKernelRowEventFromProvider("workflow_lineage", {
    eventId: `workflow-lineage:${options.snapshotId}:removed-edge:${edgeId}`,
    rowId: edgeId,
    dataset: options.dataset,
    operation: "delete",
    transactionId: options.snapshotId,
    sourcePrimaryKey: edgeId,
    contentDigest: `workflow-lineage-removed-edge:${edgeId}`,
    payload: { edgeId },
    committedAt: options.committedAt,
    deletedAt: options.committedAt,
    diagnostics: [],
    source: {
      sourceId: "workflow_lineage.relationships",
      sourceSystem: "workflow_lineage",
      runId: options.runtimeId
    },
    ...(options.schemaGovernance ? { schemaGovernance: options.schemaGovernance } : {}),
    lineage: platformDatasetKernelLineageFromDataset({
      dataset: options.dataset,
      upstream: [{
        provider: "workflow_lineage",
        sourceId: "workflow_lineage.relationships",
        sourceSystem: "workflow_lineage",
        runId: options.runtimeId
      }],
      evidence: [`workflow-lineage-removed-edge:${edgeId}`]
    })
  });
}

export function platformDatasetKernelDatasetRefFromWorkflowLineage(
  runtimeId: string,
  projectId?: string
): PlatformDatasetKernelDatasetRef {
  return {
    datasetId: projectId ? `workflow-lineage:${projectId}:${runtimeId}` : `workflow-lineage:${runtimeId}`,
    ...(projectId ? { projectId } : {}),
    resourceType: "workflow-lineage"
  };
}

function workflowLineageRelationshipsSchemaFingerprint(relationships: WorkflowLineageRelationships): string {
  return workflowLineageRelationshipsSchemaEntries(relationships).join("|");
}

function workflowLineageRelationshipsSchemaEntries(relationships: WorkflowLineageRelationships): string[] {
  if (!relationships.relationships.length && !relationships.removedEdgeIds.length) {
    return ["relationships:empty"];
  }
  const entries = relationships.relationships.length
    ? ["relationship:branchState,from,id,label,relationType,to,updatedAt,updatedBy"]
    : [];
  return [
    ...entries,
    ...(relationships.removedEdgeIds.length ? ["removed-edge:edgeId"] : [])
  ].sort();
}

function workflowLineageGraphContentDigest(
  nodes: WorkflowLineageNode[],
  edges: WorkflowLineageEdge[],
  relationships: WorkflowLineageRelationships
): string {
  return fixedWorkflowLineageCollectionDigest([
    ["nodes", ids(nodes)],
    ["edges", ids(edges)],
    ["relationships", ids(relationships.relationships)],
    ["removed", relationships.removedEdgeIds]
  ]);
}

function workflowLineageRelationshipsContentDigest(
  relationships: WorkflowLineageRelationships,
  relationshipRecords?: WorkflowLineageRelationshipQueryRecord[]
): string {
  return fixedWorkflowLineageCollectionDigest([
    ["relationships", relationshipRecords ? ids(relationshipRecords) : ids(relationships.relationships)],
    ["removed", relationships.removedEdgeIds]
  ]);
}

function* ids(values: Iterable<{ id: string }>): Generator<string> {
  for (const value of values) yield value.id;
}

const WORKFLOW_LINEAGE_FNV_1A_128_OFFSET = 0x6c62272e07bb014262b821756295c58dn;
const WORKFLOW_LINEAGE_FNV_1A_128_PRIME = 0x0000000001000000000000000000013bn;
const WORKFLOW_LINEAGE_UINT128_MASK = (1n << 128n) - 1n;

function fixedWorkflowLineageCollectionDigest(
  sections: Iterable<readonly [string, Iterable<string>]>
): string {
  let digest = WORKFLOW_LINEAGE_FNV_1A_128_OFFSET;
  for (const [section, values] of sections) {
    let count = 0;
    let xor = 0n;
    let sum = 0n;
    for (const value of values) {
      const valueDigest = workflowLineageFNV1a128(`${section}\u0000${value}`);
      count += 1;
      xor ^= valueDigest;
      sum = (sum + valueDigest) & WORKFLOW_LINEAGE_UINT128_MASK;
    }
    digest = workflowLineageFNV1a128(
      `${section}\u0000${count}\u0000${xor.toString(16)}\u0000${sum.toString(16)}`,
      digest
    );
  }
  return `workflow-lineage:fnv1a128:${digest.toString(16).padStart(32, "0")}`;
}

function workflowLineageFNV1a128(value: string, initial = WORKFLOW_LINEAGE_FNV_1A_128_OFFSET): bigint {
  let hash = initial;
  for (const byte of new TextEncoder().encode(value)) {
    hash ^= BigInt(byte);
    hash = (hash * WORKFLOW_LINEAGE_FNV_1A_128_PRIME) & WORKFLOW_LINEAGE_UINT128_MASK;
  }
  return hash;
}

function workflowLineageRelationshipContentDigest(relationship: WorkflowLineageRelationshipRecord): string {
  return [
    "workflow-lineage-relationship",
    relationship.id,
    stableWorkflowLineageFingerprint(relationship)
  ].join(":");
}

function stableWorkflowLineageFingerprint(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableWorkflowLineageFingerprint).join(",")}]`;
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).sort().map((key) =>
      `${key}:${stableWorkflowLineageFingerprint(record[key])}`
    ).join(",")}}`;
  }
  return JSON.stringify(value);
}
