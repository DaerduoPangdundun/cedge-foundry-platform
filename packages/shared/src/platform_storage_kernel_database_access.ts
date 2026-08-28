import {
  platformStorageKernelCatalogReadModel,
  type PlatformStorageKernelCatalogInput,
  type PlatformStorageKernelCatalogReadModel
} from "./platform_storage_kernel_catalog.js";
import type {
  PlatformStorageKernelDatabase,
  PlatformStorageKernelDatabaseConstraintId,
  PlatformStorageKernelDatabaseIndexId,
  PlatformStorageKernelDatabasePrimaryKey,
  PlatformStorageKernelDatabaseTable,
  PlatformStorageKernelDatabaseTableColumn,
  PlatformStorageKernelDatabaseTableConstraint,
  PlatformStorageKernelDatabaseTableId,
  PlatformStorageKernelDatabaseTableIndex,
  PlatformStorageKernelDatabaseConstraintIntegrityAudit
} from "./platform_storage_kernel_database_assembly.js";
import type {
  PlatformStorageKernelDatabaseRelationEdge,
  PlatformStorageKernelDatabaseRelationEdgeId,
  PlatformStorageKernelDatabaseRelationGraphBaseline
} from "./platform_storage_kernel_database_relation_graph.js";
import type {
  PlatformStorageKernelDatabaseSchemaId,
  PlatformStorageKernelDatabaseTableSchemaEntry
} from "./platform_storage_kernel_database_schema.js";
import type {
  PlatformStorageKernelDatabaseReadPlan,
  PlatformStorageKernelDatabaseReadPlanInput
} from "./platform_storage_kernel_database_read_plan.js";
import {
  platformStorageKernelDatabaseReadPlanFromDatabase,
} from "./platform_storage_kernel_database_read_plan.js";
import type {
  PlatformStorageKernelPrimitiveProjectionAudit,
  PlatformStorageKernelPrimitiveProjectionRecord
} from "./platform_storage_kernel_projection.js";
import type {
  PlatformStorageKernelSystemTableId,
  PlatformStorageKernelSystemTableRecord
} from "./platform_storage_kernel_system_tables.js";

export interface PlatformStorageKernelDatabaseAccessInput {
  catalog?: Pick<PlatformStorageKernelCatalogReadModel, "database">;
  catalogInput?: PlatformStorageKernelCatalogInput;
}

export interface PlatformStorageKernelDatabaseTableAccessInput extends PlatformStorageKernelDatabaseAccessInput {
  tableId: PlatformStorageKernelDatabaseTableId;
}

export interface PlatformStorageKernelDatabaseColumnAccessInput extends PlatformStorageKernelDatabaseTableAccessInput {
  columnId: string;
}

export interface PlatformStorageKernelDatabaseConstraintAccessInput extends PlatformStorageKernelDatabaseAccessInput {
  constraintId: PlatformStorageKernelDatabaseConstraintId;
}

export interface PlatformStorageKernelDatabaseIndexAccessInput extends PlatformStorageKernelDatabaseAccessInput {
  indexId: PlatformStorageKernelDatabaseIndexId;
}

export interface PlatformStorageKernelDatabaseRelationEdgeAccessInput extends PlatformStorageKernelDatabaseAccessInput {
  relationEdgeId: PlatformStorageKernelDatabaseRelationEdgeId;
}

export interface PlatformStorageKernelDatabaseSchemaAccessInput extends PlatformStorageKernelDatabaseAccessInput {
  schemaId: PlatformStorageKernelDatabaseSchemaId;
}

export interface PlatformStorageKernelDatabaseRecordAccessInput {
  catalog?: Pick<PlatformStorageKernelCatalogReadModel, "database" | "projectionIntegrity" | "systemTableRecords">;
  catalogInput?: PlatformStorageKernelCatalogInput;
  tableId: PlatformStorageKernelDatabaseTableId;
}

export interface PlatformStorageKernelDatabaseRecordLookupInput extends PlatformStorageKernelDatabaseRecordAccessInput {
  recordId: string;
}

export type PlatformStorageKernelDatabaseRecord =
  | PlatformStorageKernelSystemTableRecord
  | PlatformStorageKernelPrimitiveProjectionRecord;
export type PlatformStorageKernelDatabaseRecordIndex = Record<string, PlatformStorageKernelDatabaseRecord>;

export function platformStorageKernelDatabaseReadModel(input: PlatformStorageKernelDatabaseAccessInput = {}): PlatformStorageKernelDatabase {
  return platformStorageKernelDatabaseFromInput(input);
}

export function platformStorageKernelDatabaseTables(input: PlatformStorageKernelDatabaseAccessInput = {}): PlatformStorageKernelDatabaseTable[] {
  return [...platformStorageKernelDatabaseFromInput(input).tables];
}

export function platformStorageKernelDatabaseTable(input: PlatformStorageKernelDatabaseTableAccessInput): PlatformStorageKernelDatabaseTable | undefined {
  return platformStorageKernelDatabaseFromInput(input).tableIndex[input.tableId];
}

export function platformStorageKernelDatabasePrimaryKey(input: PlatformStorageKernelDatabaseTableAccessInput): PlatformStorageKernelDatabasePrimaryKey | undefined {
  return platformStorageKernelDatabaseFromInput(input).primaryKeyIndex[input.tableId];
}

export function platformStorageKernelDatabaseTableConstraints(input: PlatformStorageKernelDatabaseTableAccessInput): PlatformStorageKernelDatabaseTableConstraint[] {
  const table = platformStorageKernelDatabaseTable(input);
  return table ? table.constraintIds.map((constraintId) => table.constraintIndex[constraintId]) : [];
}

export function platformStorageKernelDatabaseReferencedByConstraints(input: PlatformStorageKernelDatabaseTableAccessInput): PlatformStorageKernelDatabaseTableConstraint[] {
  const database = platformStorageKernelDatabaseFromInput(input);
  return (database.referencedByConstraintIndex[input.tableId] ?? []).map((constraintId) =>
    database.constraintIndex[constraintId]
  );
}

export function platformStorageKernelDatabaseTableIndexes(input: PlatformStorageKernelDatabaseTableAccessInput): PlatformStorageKernelDatabaseTableIndex[] {
  const table = platformStorageKernelDatabaseTable(input);
  return table ? table.indexIds.map((indexId) => table.indexCatalog[indexId]) : [];
}

export function platformStorageKernelDatabaseIndexes(input: PlatformStorageKernelDatabaseAccessInput = {}): PlatformStorageKernelDatabaseTableIndex[] {
  const database = platformStorageKernelDatabaseFromInput(input);
  return database.indexIds.map((indexId) => database.indexCatalog[indexId]);
}

export function platformStorageKernelDatabaseIndex(input: PlatformStorageKernelDatabaseIndexAccessInput): PlatformStorageKernelDatabaseTableIndex | undefined {
  return platformStorageKernelDatabaseFromInput(input).indexCatalog[input.indexId];
}

export function platformStorageKernelDatabaseRelationEdges(input: PlatformStorageKernelDatabaseAccessInput = {}): PlatformStorageKernelDatabaseRelationEdge[] {
  const database = platformStorageKernelDatabaseFromInput(input);
  return database.relationEdgeIds.map((relationEdgeId) => database.relationEdgeIndex[relationEdgeId]);
}

export function platformStorageKernelDatabaseRelationEdge(input: PlatformStorageKernelDatabaseRelationEdgeAccessInput): PlatformStorageKernelDatabaseRelationEdge | undefined {
  return platformStorageKernelDatabaseFromInput(input).relationEdgeIndex[input.relationEdgeId];
}

export function platformStorageKernelDatabaseRelationGraphBaseline(input: PlatformStorageKernelDatabaseAccessInput = {}): PlatformStorageKernelDatabaseRelationGraphBaseline {
  return platformStorageKernelDatabaseFromInput(input).relationGraphBaseline;
}

export function platformStorageKernelDatabaseTableDependencyOrder(input: PlatformStorageKernelDatabaseAccessInput = {}): PlatformStorageKernelDatabaseTableId[] {
  return [...platformStorageKernelDatabaseFromInput(input).tableDependencyOrder];
}

export function platformStorageKernelDatabaseTableDependencyCycleTableIds(input: PlatformStorageKernelDatabaseAccessInput = {}): PlatformStorageKernelDatabaseTableId[] {
  return [...platformStorageKernelDatabaseFromInput(input).tableDependencyCycleTableIds];
}

export function platformStorageKernelDatabaseUpstreamDependencyTableIds(input: PlatformStorageKernelDatabaseTableAccessInput): PlatformStorageKernelDatabaseTableId[] {
  return [...(platformStorageKernelDatabaseFromInput(input).upstreamTableDependencyIndex[input.tableId] ?? [])];
}

export function platformStorageKernelDatabaseDownstreamDependencyTableIds(input: PlatformStorageKernelDatabaseTableAccessInput): PlatformStorageKernelDatabaseTableId[] {
  return [...(platformStorageKernelDatabaseFromInput(input).downstreamTableDependencyIndex[input.tableId] ?? [])];
}

export function platformStorageKernelDatabaseOutgoingRelationEdges(
  input: PlatformStorageKernelDatabaseTableAccessInput
): PlatformStorageKernelDatabaseRelationEdge[] {
  const database = platformStorageKernelDatabaseFromInput(input);
  return (database.outgoingRelationEdgeIndex[input.tableId] ?? []).map((relationEdgeId) =>
    database.relationEdgeIndex[relationEdgeId]
  );
}

export function platformStorageKernelDatabaseIncomingRelationEdges(
  input: PlatformStorageKernelDatabaseTableAccessInput
): PlatformStorageKernelDatabaseRelationEdge[] {
  const database = platformStorageKernelDatabaseFromInput(input);
  return (database.incomingRelationEdgeIndex[input.tableId] ?? []).map((relationEdgeId) =>
    database.relationEdgeIndex[relationEdgeId]
  );
}

export function platformStorageKernelDatabaseTableSchemaEntry(input: PlatformStorageKernelDatabaseTableAccessInput): PlatformStorageKernelDatabaseTableSchemaEntry | undefined {
  return platformStorageKernelDatabaseTable(input)?.schema;
}

export function platformStorageKernelDatabaseSchemas(input: PlatformStorageKernelDatabaseAccessInput = {}): PlatformStorageKernelDatabaseTableSchemaEntry[] {
  const database = platformStorageKernelDatabaseFromInput(input);
  return database.schemaIds.map((schemaId) => database.schemaCatalog[schemaId]);
}

export function platformStorageKernelDatabaseSchema(input: PlatformStorageKernelDatabaseSchemaAccessInput): PlatformStorageKernelDatabaseTableSchemaEntry | undefined {
  return platformStorageKernelDatabaseFromInput(input).schemaCatalog[input.schemaId];
}

export function platformStorageKernelDatabaseConstraints(input: PlatformStorageKernelDatabaseAccessInput = {}): PlatformStorageKernelDatabaseTableConstraint[] {
  const database = platformStorageKernelDatabaseFromInput(input);
  return database.constraintIds.map((constraintId) => database.constraintIndex[constraintId]);
}

export function platformStorageKernelDatabaseConstraintIntegrityAudit(input: PlatformStorageKernelDatabaseAccessInput = {}): PlatformStorageKernelDatabaseConstraintIntegrityAudit {
  return platformStorageKernelDatabaseFromInput(input).constraintIntegrity;
}

export function platformStorageKernelDatabaseConstraint(input: PlatformStorageKernelDatabaseConstraintAccessInput): PlatformStorageKernelDatabaseTableConstraint | undefined {
  return platformStorageKernelDatabaseFromInput(input).constraintIndex[input.constraintId];
}

export function platformStorageKernelDatabaseTableColumns(input: PlatformStorageKernelDatabaseTableAccessInput): PlatformStorageKernelDatabaseTableColumn[] {
  const table = platformStorageKernelDatabaseTable(input);
  return table ? table.columnIds.map((columnId) => table.columnIndex[columnId]) : [];
}

export function platformStorageKernelDatabaseTableColumn(input: PlatformStorageKernelDatabaseColumnAccessInput): PlatformStorageKernelDatabaseTableColumn | undefined {
  return platformStorageKernelDatabaseTable(input)?.columnIndex[input.columnId];
}

export function platformStorageKernelDatabaseReadPlan(
  input: PlatformStorageKernelDatabaseReadPlanInput
): PlatformStorageKernelDatabaseReadPlan {
  const database = platformStorageKernelDatabaseFromInput(input);
  const table = database.tableIndex[input.tableId];
  return platformStorageKernelDatabaseReadPlanFromDatabase({
    ...input,
    database,
    table
  });
}

export function platformStorageKernelDatabaseTableRecordIndex(
  input: PlatformStorageKernelDatabaseRecordAccessInput
): PlatformStorageKernelDatabaseRecordIndex {
  const systemRecordIndex = platformStorageKernelDatabaseSystemTableRecordIndex(input);
  if (systemRecordIndex) return systemRecordIndex;
  const projectionIntegrity = platformStorageKernelProjectionAuditFromInput(input);
  const table = platformStorageKernelProjectionTableFromInput(input);
  return table ? { ...table.recordIndex } : {};
}

export function platformStorageKernelDatabaseTableRecords(
  input: PlatformStorageKernelDatabaseRecordAccessInput
): PlatformStorageKernelDatabaseRecord[] {
  return Object.values(platformStorageKernelDatabaseTableRecordIndex(input));
}

export function platformStorageKernelDatabaseRecord(
  input: PlatformStorageKernelDatabaseRecordLookupInput
): PlatformStorageKernelDatabaseRecord | undefined {
  return platformStorageKernelDatabaseTableRecordIndex(input)[input.recordId];
}

function platformStorageKernelDatabaseFromInput(
  input: PlatformStorageKernelDatabaseAccessInput
): PlatformStorageKernelDatabase {
  return input.catalog?.database ?? platformStorageKernelCatalogReadModel(input.catalogInput).database;
}

function platformStorageKernelProjectionAuditFromInput(
  input: PlatformStorageKernelDatabaseRecordAccessInput
): PlatformStorageKernelPrimitiveProjectionAudit {
  return input.catalog?.projectionIntegrity ?? platformStorageKernelCatalogReadModel(input.catalogInput).projectionIntegrity;
}

function platformStorageKernelDatabaseSystemTableRecordIndex(
  input: PlatformStorageKernelDatabaseRecordAccessInput
): PlatformStorageKernelDatabaseRecordIndex | undefined {
  const records = platformStorageKernelDatabaseSystemTableRecords(input);
  if (!records) return undefined;
  const table = platformStorageKernelDatabaseFromInput(input).tableIndex[input.tableId];
  return Object.fromEntries(records.map((record, index) => [
    platformStorageKernelDatabaseRecordId(record, index, table?.primaryKey),
    record
  ]));
}

function platformStorageKernelDatabaseSystemTableRecords(
  input: PlatformStorageKernelDatabaseRecordAccessInput
): PlatformStorageKernelSystemTableRecord[] | undefined {
  const systemTableRecords = input.catalog?.systemTableRecords ??
    platformStorageKernelCatalogReadModel(input.catalogInput).systemTableRecords;
  return systemTableRecords[input.tableId as PlatformStorageKernelSystemTableId];
}

function platformStorageKernelProjectionTableFromInput(
  input: PlatformStorageKernelDatabaseRecordAccessInput
): PlatformStorageKernelPrimitiveProjectionAudit["tables"][number] | undefined {
  return platformStorageKernelProjectionAuditFromInput(input).tables.find((table) => table.tableId === input.tableId);
}

function platformStorageKernelDatabaseRecordId(
  record: PlatformStorageKernelDatabaseRecord,
  index: number,
  primaryKey?: string
): string {
  const value = primaryKey ? (record as Record<string, unknown>)[primaryKey] : undefined;
  return String(value ?? (record as { recordId?: string }).recordId ?? ("issueId" in record ? record.issueId : `row-${index}`));
}
