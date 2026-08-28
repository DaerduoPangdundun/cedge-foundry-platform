import type { PlatformKernelCatalogCoverageStatus } from "./platform_kernel_catalog.js";
import type {
  PlatformStorageKernelDatabase,
  PlatformStorageKernelDatabaseConstraintId,
  PlatformStorageKernelDatabaseTableConstraint,
  PlatformStorageKernelDatabaseTableId
} from "./platform_storage_kernel_database_assembly.js";

export type PlatformStorageKernelDatabaseRelationEdgeId =
  `${PlatformStorageKernelDatabaseTableId}.foreign_key.${string}.edge`;
export type PlatformStorageKernelDatabaseRelationGraphBaselineId =
  "platform_storage_kernel.database.relation_graph_baseline";
export type PlatformStorageKernelDatabaseRelationGraphDriftIssueType =
  "changed_relation_graph";

export interface PlatformStorageKernelDatabaseRelationEdge {
  id: PlatformStorageKernelDatabaseRelationEdgeId;
  constraintId: PlatformStorageKernelDatabaseConstraintId;
  sourceTableId: PlatformStorageKernelDatabaseTableId;
  sourceColumnIds: string[];
  targetTableId: PlatformStorageKernelDatabaseTableId;
  targetColumnIds: string[];
  status: PlatformKernelCatalogCoverageStatus;
}

export interface PlatformStorageKernelDatabaseRelationGraphBaseline {
  id: PlatformStorageKernelDatabaseRelationGraphBaselineId;
  kind: "platform_storage_kernel_database_relation_graph_baseline";
  databaseId: "platform_storage_kernel.database";
  databaseVersion: string;
  relationEdgeCount: number;
  relationEdgeIds: PlatformStorageKernelDatabaseRelationEdgeId[];
  tableDependencyOrder: PlatformStorageKernelDatabaseTableId[];
  tableDependencyCycleTableIds: PlatformStorageKernelDatabaseTableId[];
  upstreamDependencyDigest: string;
  downstreamDependencyDigest: string;
  relationGraphDigest: string;
}

export interface PlatformStorageKernelDatabaseRelationGraphDriftIssue {
  issueType: PlatformStorageKernelDatabaseRelationGraphDriftIssueType;
  expectedDigest: string;
  actualDigest: string;
  expectedRelationEdgeCount: number;
  actualRelationEdgeCount: number;
  expectedCycleCount: number;
  actualCycleCount: number;
}

export interface PlatformStorageKernelDatabaseRelationGraphDriftAudit {
  status: PlatformKernelCatalogCoverageStatus;
  baselineId?: PlatformStorageKernelDatabaseRelationGraphBaselineId;
  baselineDigest?: string;
  expectedRelationEdgeCount: number;
  actualRelationEdgeCount: number;
  expectedCycleCount: number;
  actualCycleCount: number;
  issueCount: number;
  changedRelationGraphCount: number;
  issues: PlatformStorageKernelDatabaseRelationGraphDriftIssue[];
}

const PLATFORM_STORAGE_KERNEL_DATABASE_RELATION_GRAPH_BASELINE_ID =
  "platform_storage_kernel.database.relation_graph_baseline";

export function platformStorageKernelDatabaseRelationEdgesFromConstraints(
  constraints: readonly PlatformStorageKernelDatabaseTableConstraint[]
): PlatformStorageKernelDatabaseRelationEdge[] {
  return constraints.flatMap((constraint) => {
    if (
      constraint.kind !== "foreign_key" ||
      !constraint.referencedTableId ||
      !constraint.referencedColumnIds
    ) {
      return [];
    }
    return [{
      id: `${constraint.id}.edge` as PlatformStorageKernelDatabaseRelationEdgeId,
      constraintId: constraint.id,
      sourceTableId: constraint.tableId,
      sourceColumnIds: constraint.columnIds,
      targetTableId: constraint.referencedTableId,
      targetColumnIds: constraint.referencedColumnIds,
      status: constraint.status
    }];
  });
}

export function platformStorageKernelDatabaseRelationEdgeTableIndex(
  relationEdges: readonly PlatformStorageKernelDatabaseRelationEdge[],
  direction: "source" | "target"
): Partial<Record<PlatformStorageKernelDatabaseTableId, PlatformStorageKernelDatabaseRelationEdgeId[]>> {
  return relationEdges.reduce((index, edge) => {
    const tableId = direction === "source" ? edge.sourceTableId : edge.targetTableId;
    index[tableId] = [...(index[tableId] ?? []), edge.id];
    return index;
  }, {} as Partial<Record<PlatformStorageKernelDatabaseTableId, PlatformStorageKernelDatabaseRelationEdgeId[]>>);
}

export function platformStorageKernelDatabaseTableDependencyLineageIndex(input: {
  tableIds: readonly PlatformStorageKernelDatabaseTableId[];
  relationEdges: readonly PlatformStorageKernelDatabaseRelationEdge[];
  direction: "upstream" | "downstream";
}): Partial<Record<PlatformStorageKernelDatabaseTableId, PlatformStorageKernelDatabaseTableId[]>> {
  const adjacency = platformStorageKernelDatabaseTableDependencyAdjacency(input.relationEdges, input.direction);
  return Object.fromEntries(input.tableIds.flatMap((tableId) => {
    const reachableTableIds = platformStorageKernelDatabaseReachableTableIds(tableId, adjacency);
    const orderedTableIds = input.tableIds.filter((candidateTableId) =>
      candidateTableId !== tableId && reachableTableIds.has(candidateTableId)
    );
    return orderedTableIds.length > 0 ? [[tableId, orderedTableIds]] : [];
  })) as Partial<Record<PlatformStorageKernelDatabaseTableId, PlatformStorageKernelDatabaseTableId[]>>;
}

export function platformStorageKernelDatabaseRelationGraphBaselineFromEdges(input: {
  databaseVersion: string;
  relationEdges: readonly PlatformStorageKernelDatabaseRelationEdge[];
  tableDependencyOrder: readonly PlatformStorageKernelDatabaseTableId[];
  tableDependencyCycleTableIds: readonly PlatformStorageKernelDatabaseTableId[];
  upstreamTableDependencyIndex: Partial<Record<PlatformStorageKernelDatabaseTableId, PlatformStorageKernelDatabaseTableId[]>>;
  downstreamTableDependencyIndex: Partial<Record<PlatformStorageKernelDatabaseTableId, PlatformStorageKernelDatabaseTableId[]>>;
  baselineId?: PlatformStorageKernelDatabaseRelationGraphBaselineId;
}): PlatformStorageKernelDatabaseRelationGraphBaseline {
  const upstreamDependencyDigest = platformStorageKernelDatabaseTableDependencyIndexDigest(
    input.upstreamTableDependencyIndex
  );
  const downstreamDependencyDigest = platformStorageKernelDatabaseTableDependencyIndexDigest(
    input.downstreamTableDependencyIndex
  );
  return {
    id: input.baselineId ?? PLATFORM_STORAGE_KERNEL_DATABASE_RELATION_GRAPH_BASELINE_ID,
    kind: "platform_storage_kernel_database_relation_graph_baseline",
    databaseId: "platform_storage_kernel.database",
    databaseVersion: input.databaseVersion,
    relationEdgeCount: input.relationEdges.length,
    relationEdgeIds: input.relationEdges.map((edge) => edge.id),
    tableDependencyOrder: [...input.tableDependencyOrder],
    tableDependencyCycleTableIds: [...input.tableDependencyCycleTableIds],
    upstreamDependencyDigest,
    downstreamDependencyDigest,
    relationGraphDigest: platformStorageKernelDatabaseRelationGraphDigest({
      relationEdges: input.relationEdges,
      tableDependencyOrder: input.tableDependencyOrder,
      tableDependencyCycleTableIds: input.tableDependencyCycleTableIds,
      upstreamDependencyDigest,
      downstreamDependencyDigest
    })
  };
}

export function platformStorageKernelDatabaseTableDependencyOrder(input: {
  tableIds: readonly PlatformStorageKernelDatabaseTableId[];
  relationEdges: readonly PlatformStorageKernelDatabaseRelationEdge[];
}): PlatformStorageKernelDatabaseTableId[] {
  const traversal = platformStorageKernelDatabaseTableDependencyTraversal(input);
  return [...traversal.orderedTableIds, ...traversal.cycleTableIds];
}

function platformStorageKernelDatabaseRelationGraphDigest(input: {
  relationEdges: readonly PlatformStorageKernelDatabaseRelationEdge[];
  tableDependencyOrder: readonly PlatformStorageKernelDatabaseTableId[];
  tableDependencyCycleTableIds: readonly PlatformStorageKernelDatabaseTableId[];
  upstreamDependencyDigest: string;
  downstreamDependencyDigest: string;
}): string {
  return [
    input.relationEdges.map((edge) => [
      edge.id,
      edge.sourceTableId,
      edge.sourceColumnIds.join(","),
      edge.targetTableId,
      edge.targetColumnIds.join(","),
      edge.status
    ].join(":")).join("|"),
    input.tableDependencyOrder.join(","),
    input.tableDependencyCycleTableIds.join(","),
    input.upstreamDependencyDigest,
    input.downstreamDependencyDigest
  ].join("||");
}

function platformStorageKernelDatabaseTableDependencyIndexDigest(
  index: Partial<Record<PlatformStorageKernelDatabaseTableId, PlatformStorageKernelDatabaseTableId[]>>
): string {
  return Object.entries(index).map(([tableId, tableIds]) =>
    `${tableId}:${(tableIds ?? []).join(",")}`
  ).join("|");
}

export function platformStorageKernelDatabaseTableDependencyCycleTableIds(input: {
  tableIds: readonly PlatformStorageKernelDatabaseTableId[];
  relationEdges: readonly PlatformStorageKernelDatabaseRelationEdge[];
}): PlatformStorageKernelDatabaseTableId[] {
  return platformStorageKernelDatabaseTableDependencyTraversal(input).cycleTableIds;
}

function platformStorageKernelDatabaseTableDependencyTraversal(input: {
  tableIds: readonly PlatformStorageKernelDatabaseTableId[];
  relationEdges: readonly PlatformStorageKernelDatabaseRelationEdge[];
}): {
  orderedTableIds: PlatformStorageKernelDatabaseTableId[];
  cycleTableIds: PlatformStorageKernelDatabaseTableId[];
} {
  const dependentsByTable = input.relationEdges.reduce((index, edge) => {
    index[edge.targetTableId] = [...(index[edge.targetTableId] ?? []), edge.sourceTableId];
    return index;
  }, {} as Partial<Record<PlatformStorageKernelDatabaseTableId, PlatformStorageKernelDatabaseTableId[]>>);
  const dependencyCounts = Object.fromEntries(input.tableIds.map((tableId) => [tableId, 0])) as Record<
    PlatformStorageKernelDatabaseTableId,
    number
  >;
  for (const edge of input.relationEdges) {
    dependencyCounts[edge.sourceTableId] = (dependencyCounts[edge.sourceTableId] ?? 0) + 1;
  }
  const queue = input.tableIds.filter((tableId) => dependencyCounts[tableId] === 0);
  const ordered: PlatformStorageKernelDatabaseTableId[] = [];
  for (const tableId of queue) {
    ordered.push(tableId);
    for (const dependentTableId of dependentsByTable[tableId] ?? []) {
      dependencyCounts[dependentTableId] -= 1;
      if (dependencyCounts[dependentTableId] === 0) {
        queue.push(dependentTableId);
      }
    }
  }
  const orderedSet = new Set(ordered);
  return {
    orderedTableIds: ordered,
    cycleTableIds: input.tableIds.filter((tableId) => !orderedSet.has(tableId))
  };
}

function platformStorageKernelDatabaseTableDependencyAdjacency(
  relationEdges: readonly PlatformStorageKernelDatabaseRelationEdge[],
  direction: "upstream" | "downstream"
): Partial<Record<PlatformStorageKernelDatabaseTableId, PlatformStorageKernelDatabaseTableId[]>> {
  return relationEdges.reduce((index, edge) => {
    const sourceTableId = direction === "upstream" ? edge.sourceTableId : edge.targetTableId;
    const targetTableId = direction === "upstream" ? edge.targetTableId : edge.sourceTableId;
    index[sourceTableId] = [...(index[sourceTableId] ?? []), targetTableId];
    return index;
  }, {} as Partial<Record<PlatformStorageKernelDatabaseTableId, PlatformStorageKernelDatabaseTableId[]>>);
}

function platformStorageKernelDatabaseReachableTableIds(
  tableId: PlatformStorageKernelDatabaseTableId,
  adjacency: Partial<Record<PlatformStorageKernelDatabaseTableId, PlatformStorageKernelDatabaseTableId[]>>
): Set<PlatformStorageKernelDatabaseTableId> {
  const reachableTableIds = new Set<PlatformStorageKernelDatabaseTableId>();
  const queue = [...(adjacency[tableId] ?? [])];
  for (const reachableTableId of queue) {
    if (reachableTableIds.has(reachableTableId)) continue;
    reachableTableIds.add(reachableTableId);
    queue.push(...(adjacency[reachableTableId] ?? []));
  }
  return reachableTableIds;
}

export function platformStorageKernelDatabaseRelationGraphDriftAuditFromDatabase(input: {
  database: PlatformStorageKernelDatabase;
  expectedRelationGraphBaseline?: PlatformStorageKernelDatabaseRelationGraphBaseline;
}): PlatformStorageKernelDatabaseRelationGraphDriftAudit {
  const actualBaseline = input.database.relationGraphBaseline;
  const expectedBaseline = input.expectedRelationGraphBaseline ?? actualBaseline;
  const issues = platformStorageKernelDatabaseRelationGraphDriftIssues(expectedBaseline, actualBaseline);
  return {
    status: issues.length ? "partial" : "ready",
    ...(input.expectedRelationGraphBaseline ? {
      baselineId: input.expectedRelationGraphBaseline.id,
      baselineDigest: input.expectedRelationGraphBaseline.relationGraphDigest
    } : {}),
    expectedRelationEdgeCount: expectedBaseline.relationEdgeCount,
    actualRelationEdgeCount: actualBaseline.relationEdgeCount,
    expectedCycleCount: expectedBaseline.tableDependencyCycleTableIds.length,
    actualCycleCount: actualBaseline.tableDependencyCycleTableIds.length,
    issueCount: issues.length,
    changedRelationGraphCount: issues.length,
    issues
  };
}

function platformStorageKernelDatabaseRelationGraphDriftIssues(
  expectedBaseline: PlatformStorageKernelDatabaseRelationGraphBaseline,
  actualBaseline: PlatformStorageKernelDatabaseRelationGraphBaseline
): PlatformStorageKernelDatabaseRelationGraphDriftIssue[] {
  if (expectedBaseline.relationGraphDigest === actualBaseline.relationGraphDigest) {
    return [];
  }
  return [{
    issueType: "changed_relation_graph",
    expectedDigest: expectedBaseline.relationGraphDigest,
    actualDigest: actualBaseline.relationGraphDigest,
    expectedRelationEdgeCount: expectedBaseline.relationEdgeCount,
    actualRelationEdgeCount: actualBaseline.relationEdgeCount,
    expectedCycleCount: expectedBaseline.tableDependencyCycleTableIds.length,
    actualCycleCount: actualBaseline.tableDependencyCycleTableIds.length
  }];
}
