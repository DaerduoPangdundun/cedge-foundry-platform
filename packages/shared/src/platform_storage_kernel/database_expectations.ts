import {
  PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_INTEGRITY_INDEX_TABLE_ID,
  PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_INTEGRITY_TABLE_ID,
  PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID,
  PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID
} from "../platform_storage_kernel.js";

export function storageKernelDatabaseColumnIndex(
  tableId: string,
  columns: ReadonlyArray<{ id: string; type: string; required: boolean; allowedValues?: readonly string[] }>
): Record<string, { tableId: string; id: string; type: string; required: boolean; ordinal: number; allowedValues?: string[] }> {
  return Object.fromEntries(columns.map((column, index) => [
    column.id,
    {
      tableId,
      id: column.id,
      type: column.type,
      required: column.required,
      ordinal: index,
      ...(column.allowedValues?.length ? { allowedValues: [...column.allowedValues] } : {})
    }
  ]));
}

type StorageKernelDatabaseConstraintExpectation = {
  id: string;
  tableId: string;
  kind: "primary_key" | "foreign_key";
  columnIds: string[];
  referencedTableId?: string;
  referencedColumnIds?: string[];
  status: "ready" | "partial";
};

type StorageKernelDatabaseIndexExpectation = {
  id: string;
  tableId: string;
  kind: "primary_key" | "foreign_key";
  columnIds: string[];
  unique: boolean;
  constraintId: string;
  referencedTableId?: string;
  status: "ready" | "partial";
};

type StorageKernelDatabaseRelationEdgeExpectation = {
  id: string;
  constraintId: string;
  sourceTableId: string;
  sourceColumnIds: string[];
  targetTableId: string;
  targetColumnIds: string[];
  status: "ready" | "partial";
};

export function storageKernelDatabaseConstraintIndex(
  tableId: string,
  primaryKey: string,
  columns: ReadonlyArray<{ id: string }>
): Record<string, StorageKernelDatabaseConstraintExpectation> {
  const primaryKeyId = `${tableId}.primary_key`;
  const constraints: StorageKernelDatabaseConstraintExpectation[] = [{
      id: primaryKeyId,
      tableId,
      kind: "primary_key",
      columnIds: [primaryKey],
      status: columns.some((column) => column.id === primaryKey) ? "ready" : "partial"
  }, ...storageKernelDatabaseForeignKeyConstraints(tableId, columns)];
  return Object.fromEntries(constraints.map((constraint) => [constraint.id, constraint]));
}

export function storageKernelDatabaseConstraintIds(
  tableId: string,
  primaryKey: string,
  columns: ReadonlyArray<{ id: string }>
): string[] {
  return Object.keys(storageKernelDatabaseConstraintIndex(tableId, primaryKey, columns));
}

export function storageKernelDatabaseIndexCatalog(
  tableId: string,
  primaryKey: string,
  columns: ReadonlyArray<{ id: string }>
): Record<string, StorageKernelDatabaseIndexExpectation> {
  const constraints = Object.values(storageKernelDatabaseConstraintIndex(tableId, primaryKey, columns));
  const indexes = constraints.map((constraint): StorageKernelDatabaseIndexExpectation => ({
    id: constraint.kind === "primary_key"
      ? `${tableId}.index.primary_key`
      : `${tableId}.index.foreign_key.${constraint.columnIds.join("_")}`,
    tableId,
    kind: constraint.kind,
    columnIds: constraint.columnIds,
    unique: constraint.kind === "primary_key",
    constraintId: constraint.id,
    ...(constraint.referencedTableId ? { referencedTableId: constraint.referencedTableId } : {}),
    status: constraint.status
  }));
  return Object.fromEntries(indexes.map((index) => [index.id, index]));
}

export function storageKernelDatabaseIndexIds(
  tableId: string,
  primaryKey: string,
  columns: ReadonlyArray<{ id: string }>
): string[] {
  return Object.keys(storageKernelDatabaseIndexCatalog(tableId, primaryKey, columns));
}

export function storageKernelDatabaseTableSchemaEntry(
  tableId: string,
  tableKind: "system" | "primitive",
  primaryKey: string,
  columns: ReadonlyArray<{ id: string; type?: string; required?: boolean; allowedValues?: readonly string[] }>,
  status: "ready" | "partial"
): {
  id: string;
  tableId: string;
  tableKind: "system" | "primitive";
  primaryKey: string;
  columnIds: string[];
  constraintIds: string[];
  indexIds: string[];
  schemaDigest: string;
  status: "ready" | "partial";
} {
  const columnIds = columns.map((column) => column.id);
  const constraintIds = storageKernelDatabaseConstraintIds(tableId, primaryKey, columns);
  const indexIds = storageKernelDatabaseIndexIds(tableId, primaryKey, columns);
  return {
    id: `${tableId}.schema`,
    tableId,
    tableKind,
    primaryKey,
    columnIds,
    constraintIds,
    indexIds,
    schemaDigest: [
      tableId,
      tableKind,
      primaryKey,
      columns.map(storageKernelDatabaseColumnDigest).join(","),
      constraintIds.join(","),
      indexIds.join(",")
    ].join("|"),
    status
  };
}

function storageKernelDatabaseColumnDigest(column: {
  id: string;
  type?: string;
  required?: boolean;
  allowedValues?: readonly string[];
}): string {
  return [
    column.id,
    column.type ?? "unknown",
    column.required === false ? "optional" : "required",
    column.allowedValues?.length ? column.allowedValues.join(",") : "any"
  ].join(":");
}

export function storageKernelDatabaseReferencedByConstraintIndex(
  constraints: readonly StorageKernelDatabaseConstraintExpectation[]
): Partial<Record<string, string[]>> {
  return constraints.reduce((index, constraint) => {
    if (!constraint.referencedTableId) return index;
    index[constraint.referencedTableId] = [
      ...(index[constraint.referencedTableId] ?? []),
      constraint.id
    ];
    return index;
  }, {} as Partial<Record<string, string[]>>);
}

export function storageKernelDatabaseRelationEdges(
  constraints: readonly StorageKernelDatabaseConstraintExpectation[]
): StorageKernelDatabaseRelationEdgeExpectation[] {
  return constraints.flatMap((constraint) => {
    if (constraint.kind !== "foreign_key" || !constraint.referencedTableId || !constraint.referencedColumnIds) {
      return [];
    }
    return [{
      id: `${constraint.id}.edge`,
      constraintId: constraint.id,
      sourceTableId: constraint.tableId,
      sourceColumnIds: constraint.columnIds,
      targetTableId: constraint.referencedTableId,
      targetColumnIds: constraint.referencedColumnIds,
      status: constraint.status
    }];
  });
}

export function storageKernelDatabaseRelationEdgeTableIndex(
  relationEdges: readonly StorageKernelDatabaseRelationEdgeExpectation[],
  direction: "source" | "target"
): Partial<Record<string, string[]>> {
  return relationEdges.reduce((index, edge) => {
    const tableId = direction === "source" ? edge.sourceTableId : edge.targetTableId;
    index[tableId] = [...(index[tableId] ?? []), edge.id];
    return index;
  }, {} as Partial<Record<string, string[]>>);
}

export function storageKernelDatabaseTableDependencyLineageIndex(
  tableIds: readonly string[],
  relationEdges: readonly StorageKernelDatabaseRelationEdgeExpectation[],
  direction: "upstream" | "downstream"
): Partial<Record<string, string[]>> {
  const adjacency = relationEdges.reduce((index, edge) => {
    const sourceTableId = direction === "upstream" ? edge.sourceTableId : edge.targetTableId;
    const targetTableId = direction === "upstream" ? edge.targetTableId : edge.sourceTableId;
    index[sourceTableId] = [...(index[sourceTableId] ?? []), targetTableId];
    return index;
  }, {} as Partial<Record<string, string[]>>);
  return Object.fromEntries(tableIds.flatMap((tableId) => {
    const reachableTableIds = storageKernelDatabaseReachableTableIds(tableId, adjacency);
    const orderedTableIds = tableIds.filter((candidateTableId) =>
      candidateTableId !== tableId && reachableTableIds.has(candidateTableId)
    );
    return orderedTableIds.length > 0 ? [[tableId, orderedTableIds]] : [];
  }));
}

function storageKernelDatabaseReachableTableIds(
  tableId: string,
  adjacency: Partial<Record<string, string[]>>
): Set<string> {
  const reachableTableIds = new Set<string>();
  const queue = [...(adjacency[tableId] ?? [])];
  for (const reachableTableId of queue) {
    if (reachableTableIds.has(reachableTableId)) continue;
    reachableTableIds.add(reachableTableId);
    queue.push(...(adjacency[reachableTableId] ?? []));
  }
  return reachableTableIds;
}

export function storageKernelDatabaseRelationGraphDigest(input: {
  relationEdges: readonly StorageKernelDatabaseRelationEdgeExpectation[];
  tableDependencyOrder: readonly string[];
  tableDependencyCycleTableIds: readonly string[];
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

export function storageKernelDatabaseTableDependencyIndexDigest(
  index: Partial<Record<string, string[]>>
): string {
  return Object.entries(index).map(([tableId, tableIds]) => `${tableId}:${(tableIds ?? []).join(",")}`).join("|");
}

export function storageKernelDatabaseTableDependencyOrder(
  tableIds: readonly string[],
  relationEdges: readonly StorageKernelDatabaseRelationEdgeExpectation[]
): string[] {
  const traversal = storageKernelDatabaseTableDependencyTraversal(tableIds, relationEdges);
  return [...traversal.orderedTableIds, ...traversal.cycleTableIds];
}

export function storageKernelDatabaseTableDependencyCycleTableIds(
  tableIds: readonly string[],
  relationEdges: readonly StorageKernelDatabaseRelationEdgeExpectation[]
): string[] {
  return storageKernelDatabaseTableDependencyTraversal(tableIds, relationEdges).cycleTableIds;
}

function storageKernelDatabaseTableDependencyTraversal(
  tableIds: readonly string[],
  relationEdges: readonly StorageKernelDatabaseRelationEdgeExpectation[]
): {
  orderedTableIds: string[];
  cycleTableIds: string[];
} {
  const dependentsByTable = relationEdges.reduce((index, edge) => {
    index[edge.targetTableId] = [...(index[edge.targetTableId] ?? []), edge.sourceTableId];
    return index;
  }, {} as Partial<Record<string, string[]>>);
  const dependencyCounts = Object.fromEntries(tableIds.map((tableId) => [tableId, 0])) as Record<string, number>;
  for (const edge of relationEdges) {
    dependencyCounts[edge.sourceTableId] = (dependencyCounts[edge.sourceTableId] ?? 0) + 1;
  }
  const queue = tableIds.filter((tableId) => dependencyCounts[tableId] === 0);
  const ordered: string[] = [];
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
    cycleTableIds: tableIds.filter((tableId) => !orderedSet.has(tableId))
  };
}

function storageKernelDatabaseForeignKeyConstraints(
  tableId: string,
  columns: ReadonlyArray<{ id: string }>
): Array<{
  id: string;
  tableId: string;
  kind: "foreign_key";
  columnIds: string[];
  referencedTableId: string;
  referencedColumnIds: string[];
  status: "ready" | "partial";
}> {
  if (tableId === PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID) {
    return [{
      id: `${tableId}.foreign_key.relationId`,
      tableId,
      kind: "foreign_key",
      columnIds: ["relationId"],
      referencedTableId: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID,
      referencedColumnIds: ["id"],
      status: columns.some((column) => column.id === "relationId") ? "ready" : "partial"
    }];
  }
  if (tableId === PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_INTEGRITY_INDEX_TABLE_ID) {
    return [{
      id: `${tableId}.foreign_key.issueId`,
      tableId,
      kind: "foreign_key",
      columnIds: ["issueId"],
      referencedTableId: PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_INTEGRITY_TABLE_ID,
      referencedColumnIds: ["issueId"],
      status: columns.some((column) => column.id === "issueId") ? "ready" : "partial"
    }];
  }
  return [];
}
