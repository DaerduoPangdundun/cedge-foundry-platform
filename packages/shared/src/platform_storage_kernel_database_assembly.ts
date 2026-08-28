import type { PlatformKernelCatalogCoverageStatus } from "./platform_kernel_catalog.js";
import type {
  PlatformStorageKernelCapability
} from "./platform_storage_kernel_core.js";
import type {
  PlatformStorageKernelPrimitiveTableColumnType,
  PlatformStorageKernelPrimitiveTableId
} from "./platform_storage_kernel_catalog_contract.js";
import type {
  PlatformStorageKernelSystemTable,
  PlatformStorageKernelSystemTableColumnType,
  PlatformStorageKernelSystemTableId,
  PlatformStorageKernelSystemTableSource
} from "./platform_storage_kernel_system_tables.js";
import type {
  PlatformStorageKernelDatabaseSchemaId,
  PlatformStorageKernelDatabaseTableSchemaEntry
} from "./platform_storage_kernel_database_schema.js";
import type {
  PlatformStorageKernelDatabaseRelationEdge,
  PlatformStorageKernelDatabaseRelationEdgeId,
  PlatformStorageKernelDatabaseRelationGraphBaseline
} from "./platform_storage_kernel_database_relation_graph.js";

export type PlatformStorageKernelDatabaseTableId =
  | PlatformStorageKernelSystemTableId
  | PlatformStorageKernelPrimitiveTableId;
export type PlatformStorageKernelDatabaseTableKind = "system" | "primitive";
export type PlatformStorageKernelDatabasePrimaryKey = PlatformStorageKernelSystemTable["primaryKey"] | "recordId";
export type PlatformStorageKernelDatabaseConstraintKind = "primary_key" | "foreign_key";
export type PlatformStorageKernelDatabaseConstraintId =
  | `${PlatformStorageKernelDatabaseTableId}.primary_key`
  | `${PlatformStorageKernelDatabaseTableId}.foreign_key.${string}`;
export type PlatformStorageKernelDatabaseIndexKind = "primary_key" | "foreign_key";
export type PlatformStorageKernelDatabaseIndexId =
  `${PlatformStorageKernelDatabaseTableId}.index.${string}`;
export type PlatformStorageKernelDatabaseColumnType =
  | PlatformStorageKernelSystemTableColumnType
  | PlatformStorageKernelPrimitiveTableColumnType;
export type PlatformStorageKernelDatabaseConstraintIntegrityIssueType =
  | "missing_table"
  | "missing_column"
  | "missing_referenced_table"
  | "missing_referenced_column";

export interface PlatformStorageKernelDatabaseTableColumn {
  tableId: PlatformStorageKernelDatabaseTableId;
  id: string;
  type: PlatformStorageKernelDatabaseColumnType;
  required: boolean;
  ordinal: number;
  allowedValues?: string[];
}

export interface PlatformStorageKernelDatabaseTableConstraint {
  id: PlatformStorageKernelDatabaseConstraintId;
  tableId: PlatformStorageKernelDatabaseTableId;
  kind: PlatformStorageKernelDatabaseConstraintKind;
  columnIds: string[];
  referencedTableId?: PlatformStorageKernelDatabaseTableId;
  referencedColumnIds?: string[];
  status: PlatformKernelCatalogCoverageStatus;
}

export interface PlatformStorageKernelDatabaseTableIndex {
  id: PlatformStorageKernelDatabaseIndexId;
  tableId: PlatformStorageKernelDatabaseTableId;
  kind: PlatformStorageKernelDatabaseIndexKind;
  columnIds: string[];
  unique: boolean;
  constraintId: PlatformStorageKernelDatabaseConstraintId;
  referencedTableId?: PlatformStorageKernelDatabaseTableId;
  status: PlatformKernelCatalogCoverageStatus;
}

export interface PlatformStorageKernelDatabaseTable {
  id: PlatformStorageKernelDatabaseTableId;
  kind: "platform_storage_kernel_database_table";
  tableKind: PlatformStorageKernelDatabaseTableKind;
  source?: PlatformStorageKernelSystemTableSource;
  primitive?: PlatformStorageKernelCapability;
  primaryKey: PlatformStorageKernelDatabasePrimaryKey;
  columnCount: number;
  columnIds: string[];
  columnIndex: Record<string, PlatformStorageKernelDatabaseTableColumn>;
  constraintCount: number;
  constraintIds: PlatformStorageKernelDatabaseConstraintId[];
  constraintIndex: Record<PlatformStorageKernelDatabaseConstraintId, PlatformStorageKernelDatabaseTableConstraint>;
  referencedByConstraintIds: PlatformStorageKernelDatabaseConstraintId[];
  outgoingRelationEdgeIds: PlatformStorageKernelDatabaseRelationEdgeId[];
  incomingRelationEdgeIds: PlatformStorageKernelDatabaseRelationEdgeId[];
  indexCount: number;
  indexIds: PlatformStorageKernelDatabaseIndexId[];
  indexCatalog: Record<PlatformStorageKernelDatabaseIndexId, PlatformStorageKernelDatabaseTableIndex>;
  rowCount: number;
  schemaId: PlatformStorageKernelDatabaseSchemaId;
  schemaDigest: string;
  schema: PlatformStorageKernelDatabaseTableSchemaEntry;
  status: PlatformKernelCatalogCoverageStatus;
}

export interface PlatformStorageKernelDatabase {
  id: "platform_storage_kernel.database";
  kind: "platform_storage_kernel_database";
  version: string;
  status: PlatformKernelCatalogCoverageStatus;
  tableCount: number;
  systemTableCount: number;
  primitiveTableCount: number;
  tableIds: PlatformStorageKernelDatabaseTableId[];
  systemTableIds: PlatformStorageKernelSystemTableId[];
  primitiveTableIds: PlatformStorageKernelPrimitiveTableId[];
  constraintCount: number;
  constraintIds: PlatformStorageKernelDatabaseConstraintId[];
  constraintIntegrity: PlatformStorageKernelDatabaseConstraintIntegrityAudit;
  indexCount: number;
  indexIds: PlatformStorageKernelDatabaseIndexId[];
  relationEdgeCount: number;
  relationEdgeIds: PlatformStorageKernelDatabaseRelationEdgeId[];
  relationGraphBaseline: PlatformStorageKernelDatabaseRelationGraphBaseline;
  tableDependencyOrder: PlatformStorageKernelDatabaseTableId[];
  tableDependencyIndex: Record<PlatformStorageKernelDatabaseTableId, number>;
  tableDependencyCycleCount: number;
  tableDependencyCycleTableIds: PlatformStorageKernelDatabaseTableId[];
  upstreamTableDependencyIndex: Partial<Record<PlatformStorageKernelDatabaseTableId, PlatformStorageKernelDatabaseTableId[]>>;
  downstreamTableDependencyIndex: Partial<Record<PlatformStorageKernelDatabaseTableId, PlatformStorageKernelDatabaseTableId[]>>;
  schemaCount: number;
  schemaIds: PlatformStorageKernelDatabaseSchemaId[];
  tableIndex: Record<PlatformStorageKernelDatabaseTableId, PlatformStorageKernelDatabaseTable>;
  constraintIndex: Record<PlatformStorageKernelDatabaseConstraintId, PlatformStorageKernelDatabaseTableConstraint>;
  indexCatalog: Record<PlatformStorageKernelDatabaseIndexId, PlatformStorageKernelDatabaseTableIndex>;
  relationEdgeIndex: Record<PlatformStorageKernelDatabaseRelationEdgeId, PlatformStorageKernelDatabaseRelationEdge>;
  outgoingRelationEdgeIndex: Partial<Record<PlatformStorageKernelDatabaseTableId, PlatformStorageKernelDatabaseRelationEdgeId[]>>;
  incomingRelationEdgeIndex: Partial<Record<PlatformStorageKernelDatabaseTableId, PlatformStorageKernelDatabaseRelationEdgeId[]>>;
  schemaCatalog: Record<PlatformStorageKernelDatabaseSchemaId, PlatformStorageKernelDatabaseTableSchemaEntry>;
  primaryKeyIndex: Record<PlatformStorageKernelDatabaseTableId, PlatformStorageKernelDatabasePrimaryKey>;
  referencedByConstraintIndex: Partial<Record<PlatformStorageKernelDatabaseTableId, PlatformStorageKernelDatabaseConstraintId[]>>;
  tables: PlatformStorageKernelDatabaseTable[];
}

export interface PlatformStorageKernelDatabaseConstraintIntegrityIssue {
  constraintId: PlatformStorageKernelDatabaseConstraintId;
  tableId: PlatformStorageKernelDatabaseTableId;
  issueType: PlatformStorageKernelDatabaseConstraintIntegrityIssueType;
  columnId?: string;
  referencedTableId?: PlatformStorageKernelDatabaseTableId;
  referencedColumnId?: string;
}

export interface PlatformStorageKernelDatabaseConstraintIntegrityAudit {
  status: PlatformKernelCatalogCoverageStatus;
  constraintCount: number;
  issueCount: number;
  missingTableCount: number;
  missingColumnCount: number;
  missingReferencedTableCount: number;
  missingReferencedColumnCount: number;
  issues: PlatformStorageKernelDatabaseConstraintIntegrityIssue[];
}

import type {
  PlatformStorageKernelPrimitiveTable
} from "./platform_storage_kernel_catalog_contract.js";
import type {
  PlatformStorageKernelPrimitiveProjectionAudit
} from "./platform_storage_kernel_projection.js";
import { platformStorageKernelDatabaseTableSchema } from "./platform_storage_kernel_database_schema.js";
import {
  platformStorageKernelDatabaseRelationGraphBaselineFromEdges,
  platformStorageKernelDatabaseRelationEdgesFromConstraints,
  platformStorageKernelDatabaseRelationEdgeTableIndex,
  platformStorageKernelDatabaseTableDependencyLineageIndex,
  platformStorageKernelDatabaseTableDependencyCycleTableIds,
  platformStorageKernelDatabaseTableDependencyOrder
} from "./platform_storage_kernel_database_relation_graph.js";

export function platformStorageKernelDatabase(input: {
  version: string;
  status: PlatformKernelCatalogCoverageStatus;
  systemTables: readonly PlatformStorageKernelSystemTable[];
  primitiveTables: readonly PlatformStorageKernelPrimitiveTable[];
  projectionIntegrity: PlatformStorageKernelPrimitiveProjectionAudit;
}): PlatformStorageKernelDatabase {
  const primitiveRowCounts = Object.fromEntries(
    input.projectionIntegrity.tables.map((table) => [table.primitive, table.recordIndexCount])
  ) as Partial<Record<PlatformStorageKernelCapability, number>>;
  const schemaTables: PlatformStorageKernelDatabaseTable[] = [
    ...input.systemTables.map((table) => platformStorageKernelDatabaseTableSchema({
      id: table.id,
      tableKind: "system",
      source: table.source,
      primaryKey: table.primaryKey,
      columns: table.columns,
      foreignKeys: platformStorageKernelDatabaseSystemTableForeignKeys(table.source),
      rowCount: table.rowCount,
      status: table.status
    })),
    ...input.primitiveTables.map((table) => platformStorageKernelDatabaseTableSchema({
      id: table.id,
      tableKind: "primitive",
      primitive: table.primitive,
      primaryKey: table.primaryKey,
      columns: table.columns,
      rowCount: primitiveRowCounts[table.primitive] ?? 0,
      status: table.status
    }))
  ];
  const constraints = schemaTables.flatMap((table) => Object.values(table.constraintIndex));
  const referencedByConstraintIndex = platformStorageKernelDatabaseReferencedByConstraintIndex(constraints);
  const relationEdges = platformStorageKernelDatabaseRelationEdgesFromConstraints(constraints);
  const outgoingRelationEdgeIndex = platformStorageKernelDatabaseRelationEdgeTableIndex(relationEdges, "source");
  const incomingRelationEdgeIndex = platformStorageKernelDatabaseRelationEdgeTableIndex(relationEdges, "target");
  const upstreamTableDependencyIndex = platformStorageKernelDatabaseTableDependencyLineageIndex({
    tableIds: schemaTables.map((table) => table.id),
    relationEdges,
    direction: "upstream"
  });
  const downstreamTableDependencyIndex = platformStorageKernelDatabaseTableDependencyLineageIndex({
    tableIds: schemaTables.map((table) => table.id),
    relationEdges,
    direction: "downstream"
  });
  const tables = schemaTables.map((table) => ({
    ...table,
    referencedByConstraintIds: referencedByConstraintIndex[table.id] ?? [],
    outgoingRelationEdgeIds: outgoingRelationEdgeIndex[table.id] ?? [],
    incomingRelationEdgeIds: incomingRelationEdgeIndex[table.id] ?? []
  }));
  const indexes = tables.flatMap((table) => Object.values(table.indexCatalog));
  const schemas = tables.map((table) => table.schema);
  const constraintIntegrity = platformStorageKernelDatabaseConstraintIntegrityAuditFromTables(tables);
  const tableDependencyOrder = platformStorageKernelDatabaseTableDependencyOrder({
    tableIds: tables.map((table) => table.id),
    relationEdges
  });
  const tableDependencyCycleTableIds = platformStorageKernelDatabaseTableDependencyCycleTableIds({
    tableIds: tables.map((table) => table.id),
    relationEdges
  });
  const relationGraphBaseline = platformStorageKernelDatabaseRelationGraphBaselineFromEdges({
    databaseVersion: input.version,
    relationEdges,
    tableDependencyOrder,
    tableDependencyCycleTableIds,
    upstreamTableDependencyIndex,
    downstreamTableDependencyIndex
  });
  const status =
    input.status === "ready" &&
    constraintIntegrity.status === "ready" &&
    tableDependencyCycleTableIds.length === 0
      ? "ready"
      : "partial";
  const tableIndex = Object.fromEntries(tables.map((table) => [table.id, table])) as Record<
    PlatformStorageKernelDatabaseTableId,
    PlatformStorageKernelDatabaseTable
  >;
  return {
    id: "platform_storage_kernel.database",
    kind: "platform_storage_kernel_database",
    version: input.version,
    status,
    tableCount: tables.length,
    systemTableCount: input.systemTables.length,
    primitiveTableCount: input.primitiveTables.length,
    tableIds: tables.map((table) => table.id),
    systemTableIds: input.systemTables.map((table) => table.id),
    primitiveTableIds: input.primitiveTables.map((table) => table.id),
    constraintCount: constraints.length,
    constraintIds: constraints.map((constraint) => constraint.id),
    constraintIntegrity,
    indexCount: indexes.length,
    indexIds: indexes.map((index) => index.id),
    relationEdgeCount: relationEdges.length,
    relationEdgeIds: relationEdges.map((edge) => edge.id),
    relationGraphBaseline,
    tableDependencyOrder,
    tableDependencyIndex: Object.fromEntries(tableDependencyOrder.map((tableId, index) => [tableId, index])) as Record<
      PlatformStorageKernelDatabaseTableId,
      number
    >,
    tableDependencyCycleCount: tableDependencyCycleTableIds.length,
    tableDependencyCycleTableIds,
    upstreamTableDependencyIndex,
    downstreamTableDependencyIndex,
    schemaCount: schemas.length,
    schemaIds: schemas.map((schema) => schema.id),
    tableIndex,
    constraintIndex: Object.fromEntries(constraints.map((constraint) => [constraint.id, constraint])) as Record<
      PlatformStorageKernelDatabaseConstraintId,
      PlatformStorageKernelDatabaseTableConstraint
    >,
    indexCatalog: Object.fromEntries(indexes.map((index) => [index.id, index])) as Record<
      PlatformStorageKernelDatabaseIndexId,
      PlatformStorageKernelDatabaseTableIndex
    >,
    relationEdgeIndex: Object.fromEntries(relationEdges.map((edge) => [edge.id, edge])) as Record<
      PlatformStorageKernelDatabaseRelationEdgeId,
      PlatformStorageKernelDatabaseRelationEdge
    >,
    outgoingRelationEdgeIndex,
    incomingRelationEdgeIndex,
    schemaCatalog: Object.fromEntries(schemas.map((schema) => [schema.id, schema])) as Record<
      PlatformStorageKernelDatabaseSchemaId,
      PlatformStorageKernelDatabaseTableSchemaEntry
    >,
    primaryKeyIndex: Object.fromEntries(tables.map((table) => [table.id, table.primaryKey])) as Record<
      PlatformStorageKernelDatabaseTableId,
      PlatformStorageKernelDatabasePrimaryKey
    >,
    referencedByConstraintIndex,
    tables
  };
}

function platformStorageKernelDatabaseReferencedByConstraintIndex(
  constraints: readonly PlatformStorageKernelDatabaseTableConstraint[]
): Partial<Record<PlatformStorageKernelDatabaseTableId, PlatformStorageKernelDatabaseConstraintId[]>> {
  return constraints.reduce((index, constraint) => {
    if (!constraint.referencedTableId) return index;
    index[constraint.referencedTableId] = [
      ...(index[constraint.referencedTableId] ?? []),
      constraint.id
    ];
    return index;
  }, {} as Partial<Record<PlatformStorageKernelDatabaseTableId, PlatformStorageKernelDatabaseConstraintId[]>>);
}

function platformStorageKernelDatabaseSystemTableForeignKeys(
  source: PlatformStorageKernelSystemTableSource
): Array<{
  id: string;
  columnIds: string[];
  referencedTableId: PlatformStorageKernelDatabaseTableId;
  referencedColumnIds: string[];
}> {
  if (source === "provider_primitive_relation_index") {
    return [{
      id: "relationId",
      columnIds: ["relationId"],
      referencedTableId: "platform_storage_kernel.provider_primitive_relations",
      referencedColumnIds: ["id"]
    }];
  }
  if (source === "primitive_projection_integrity_index") {
    return [{
      id: "issueId",
      columnIds: ["issueId"],
      referencedTableId: "platform_storage_kernel.primitive_projection_integrity",
      referencedColumnIds: ["issueId"]
    }];
  }
  return [];
}

export function platformStorageKernelDatabaseConstraintIntegrityAuditFromTables(
  tables: readonly PlatformStorageKernelDatabaseTable[]
): PlatformStorageKernelDatabaseConstraintIntegrityAudit {
  const tableIndex = Object.fromEntries(tables.map((table) => [table.id, table])) as Record<
    PlatformStorageKernelDatabaseTableId,
    PlatformStorageKernelDatabaseTable
  >;
  const constraints = tables.flatMap((table) => Object.values(table.constraintIndex));
  const issues = constraints.flatMap((constraint) =>
    platformStorageKernelDatabaseConstraintIntegrityIssuesForConstraint(constraint, tableIndex)
  );
  return {
    status: issues.length === 0 ? "ready" : "partial",
    constraintCount: constraints.length,
    issueCount: issues.length,
    missingTableCount: platformStorageKernelDatabaseConstraintIntegrityIssueCount(issues, "missing_table"),
    missingColumnCount: platformStorageKernelDatabaseConstraintIntegrityIssueCount(issues, "missing_column"),
    missingReferencedTableCount: platformStorageKernelDatabaseConstraintIntegrityIssueCount(
      issues,
      "missing_referenced_table"
    ),
    missingReferencedColumnCount: platformStorageKernelDatabaseConstraintIntegrityIssueCount(
      issues,
      "missing_referenced_column"
    ),
    issues
  };
}

function platformStorageKernelDatabaseConstraintIntegrityIssuesForConstraint(
  constraint: PlatformStorageKernelDatabaseTableConstraint,
  tableIndex: Record<PlatformStorageKernelDatabaseTableId, PlatformStorageKernelDatabaseTable>
): PlatformStorageKernelDatabaseConstraintIntegrityIssue[] {
  const table = tableIndex[constraint.tableId];
  const issues: PlatformStorageKernelDatabaseConstraintIntegrityIssue[] = [];
  if (!table) {
    issues.push(platformStorageKernelDatabaseConstraintIntegrityIssue(constraint, "missing_table"));
    return issues;
  }
  for (const columnId of constraint.columnIds) {
    if (!table.columnIndex[columnId]) {
      issues.push(platformStorageKernelDatabaseConstraintIntegrityIssue(constraint, "missing_column", {
        columnId
      }));
    }
  }
  if (constraint.kind !== "foreign_key" || !constraint.referencedTableId) {
    return issues;
  }
  const referencedTable = tableIndex[constraint.referencedTableId];
  if (!referencedTable) {
    issues.push(platformStorageKernelDatabaseConstraintIntegrityIssue(constraint, "missing_referenced_table"));
    return issues;
  }
  for (const referencedColumnId of constraint.referencedColumnIds ?? []) {
    if (!referencedTable.columnIndex[referencedColumnId]) {
      issues.push(platformStorageKernelDatabaseConstraintIntegrityIssue(constraint, "missing_referenced_column", {
        referencedColumnId
      }));
    }
  }
  return issues;
}

function platformStorageKernelDatabaseConstraintIntegrityIssue(
  constraint: PlatformStorageKernelDatabaseTableConstraint,
  issueType: PlatformStorageKernelDatabaseConstraintIntegrityIssue["issueType"],
  issue: Partial<Pick<PlatformStorageKernelDatabaseConstraintIntegrityIssue, "columnId" | "referencedColumnId">> = {}
): PlatformStorageKernelDatabaseConstraintIntegrityIssue {
  return {
    constraintId: constraint.id,
    tableId: constraint.tableId,
    issueType,
    ...(constraint.referencedTableId ? { referencedTableId: constraint.referencedTableId } : {}),
    ...issue
  };
}

function platformStorageKernelDatabaseConstraintIntegrityIssueCount(
  issues: readonly PlatformStorageKernelDatabaseConstraintIntegrityIssue[],
  issueType: PlatformStorageKernelDatabaseConstraintIntegrityIssue["issueType"]
): number {
  return issues.filter((issue) => issue.issueType === issueType).length;
}
