import type { PlatformKernelCatalogCoverageStatus } from "./platform_kernel_catalog.js";
import type {
  PlatformStorageKernelCapability
} from "./platform_storage_kernel_core.js";
import type {
  PlatformStorageKernelDatabase,
  PlatformStorageKernelDatabaseColumnType,
  PlatformStorageKernelDatabaseConstraintId,
  PlatformStorageKernelDatabaseIndexId,
  PlatformStorageKernelDatabasePrimaryKey,
  PlatformStorageKernelDatabaseTable,
  PlatformStorageKernelDatabaseTableColumn,
  PlatformStorageKernelDatabaseTableConstraint,
  PlatformStorageKernelDatabaseTableIndex,
  PlatformStorageKernelDatabaseTableId,
  PlatformStorageKernelDatabaseTableKind
} from "./platform_storage_kernel_database_assembly.js";
import type { PlatformStorageKernelSystemTableSource } from "./platform_storage_kernel_system_tables.js";

export type PlatformStorageKernelDatabaseSchemaId =
  `${PlatformStorageKernelDatabaseTableId}.schema`;
export type PlatformStorageKernelDatabaseSchemaBaselineId =
  "platform_storage_kernel.database.schema_baseline";
export type PlatformStorageKernelDatabaseSchemaDriftIssueType =
  | "missing_schema"
  | "unexpected_schema"
  | "changed_schema";

export interface PlatformStorageKernelDatabaseTableSchemaEntry {
  id: PlatformStorageKernelDatabaseSchemaId;
  tableId: PlatformStorageKernelDatabaseTableId;
  tableKind: PlatformStorageKernelDatabaseTableKind;
  primaryKey: PlatformStorageKernelDatabasePrimaryKey;
  columnIds: string[];
  constraintIds: PlatformStorageKernelDatabaseConstraintId[];
  indexIds: PlatformStorageKernelDatabaseIndexId[];
  schemaDigest: string;
  status: PlatformKernelCatalogCoverageStatus;
}

export interface PlatformStorageKernelDatabaseSchemaExpectation {
  schemaId: PlatformStorageKernelDatabaseSchemaId;
  schemaDigest: string;
}

export interface PlatformStorageKernelDatabaseSchemaBaseline {
  id: PlatformStorageKernelDatabaseSchemaBaselineId;
  kind: "platform_storage_kernel_database_schema_baseline";
  databaseId: "platform_storage_kernel.database";
  databaseVersion: string;
  schemaCount: number;
  schemaIds: PlatformStorageKernelDatabaseSchemaId[];
  schemaDigest: string;
  schemas: PlatformStorageKernelDatabaseSchemaExpectation[];
}

export interface PlatformStorageKernelDatabaseSchemaDriftIssue {
  schemaId: PlatformStorageKernelDatabaseSchemaId;
  tableId?: PlatformStorageKernelDatabaseTableId;
  issueType: PlatformStorageKernelDatabaseSchemaDriftIssueType;
  expectedDigest?: string;
  actualDigest?: string;
}

export interface PlatformStorageKernelDatabaseSchemaDriftAudit {
  status: PlatformKernelCatalogCoverageStatus;
  baselineId?: PlatformStorageKernelDatabaseSchemaBaselineId;
  baselineDigest?: string;
  expectedSchemaCount: number;
  actualSchemaCount: number;
  issueCount: number;
  missingSchemaCount: number;
  unexpectedSchemaCount: number;
  changedSchemaCount: number;
  issues: PlatformStorageKernelDatabaseSchemaDriftIssue[];
}

export interface PlatformStorageKernelDatabaseSchemaDriftAuditFromDatabaseInput {
  database: PlatformStorageKernelDatabase;
  expectedSchemaBaseline?: PlatformStorageKernelDatabaseSchemaBaseline;
  expectedSchemas?: readonly PlatformStorageKernelDatabaseSchemaExpectation[];
}

export function platformStorageKernelDatabaseTableSchema(input: {
  id: PlatformStorageKernelDatabaseTableId;
  tableKind: PlatformStorageKernelDatabaseTableKind;
  source?: PlatformStorageKernelSystemTableSource;
  primitive?: PlatformStorageKernelCapability;
  primaryKey: PlatformStorageKernelDatabasePrimaryKey;
  columns: ReadonlyArray<{
    id: string;
    type: PlatformStorageKernelDatabaseColumnType;
    required: boolean;
    allowedValues?: readonly string[];
  }>;
  foreignKeys?: ReadonlyArray<{
    id: string;
    columnIds: string[];
    referencedTableId: PlatformStorageKernelDatabaseTableId;
    referencedColumnIds: string[];
  }>;
  rowCount: number;
  status: PlatformKernelCatalogCoverageStatus;
}): PlatformStorageKernelDatabaseTable {
  const columnIds = input.columns.map((column) => column.id);
  const columnIndex = platformStorageKernelDatabaseColumnIndex(input.id, input.columns);
  const constraintIndex = platformStorageKernelDatabaseConstraintIndex(input.id, input.primaryKey, columnIndex, input.foreignKeys ?? []);
  const indexCatalog = platformStorageKernelDatabaseIndexCatalog(input.id, constraintIndex);
  const schema = platformStorageKernelDatabaseTableSchemaEntry({
    tableId: input.id,
    tableKind: input.tableKind,
    primaryKey: input.primaryKey,
    columns: input.columns,
    constraintIds: Object.keys(constraintIndex) as PlatformStorageKernelDatabaseConstraintId[],
    indexIds: Object.keys(indexCatalog) as PlatformStorageKernelDatabaseIndexId[],
    status: input.status
  });
  return {
    id: input.id,
    kind: "platform_storage_kernel_database_table",
    tableKind: input.tableKind,
    ...(input.source ? { source: input.source } : {}),
    ...(input.primitive ? { primitive: input.primitive } : {}),
    primaryKey: input.primaryKey,
    columnCount: input.columns.length,
    columnIds,
    columnIndex,
    constraintCount: Object.keys(constraintIndex).length,
    constraintIds: Object.keys(constraintIndex) as PlatformStorageKernelDatabaseConstraintId[],
    constraintIndex,
    referencedByConstraintIds: [],
    outgoingRelationEdgeIds: [],
    incomingRelationEdgeIds: [],
    indexCount: Object.keys(indexCatalog).length,
    indexIds: Object.keys(indexCatalog) as PlatformStorageKernelDatabaseIndexId[],
    indexCatalog,
    rowCount: input.rowCount,
    schemaId: schema.id,
    schemaDigest: schema.schemaDigest,
    schema,
    status: input.status
  };
}

function platformStorageKernelDatabaseColumnIndex(
  tableId: PlatformStorageKernelDatabaseTableId,
  columns: ReadonlyArray<{
    id: string;
    type: PlatformStorageKernelDatabaseColumnType;
    required: boolean;
    allowedValues?: readonly string[];
  }>
): Record<string, PlatformStorageKernelDatabaseTableColumn> {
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

function platformStorageKernelDatabaseConstraintIndex(
  tableId: PlatformStorageKernelDatabaseTableId,
  primaryKey: PlatformStorageKernelDatabasePrimaryKey,
  columnIndex: Record<string, PlatformStorageKernelDatabaseTableColumn>,
  foreignKeys: ReadonlyArray<{
    id: string;
    columnIds: string[];
    referencedTableId: PlatformStorageKernelDatabaseTableId;
    referencedColumnIds: string[];
  }>
): Record<PlatformStorageKernelDatabaseConstraintId, PlatformStorageKernelDatabaseTableConstraint> {
  const primaryKeyId = `${tableId}.primary_key` as PlatformStorageKernelDatabaseConstraintId;
  const constraints: PlatformStorageKernelDatabaseTableConstraint[] = [{
      id: primaryKeyId,
      tableId,
      kind: "primary_key",
      columnIds: [primaryKey],
      status: columnIndex[primaryKey] ? "ready" : "partial"
  }, ...foreignKeys.map((foreignKey): PlatformStorageKernelDatabaseTableConstraint => ({
    id: `${tableId}.foreign_key.${foreignKey.id}` as PlatformStorageKernelDatabaseConstraintId,
    tableId,
    kind: "foreign_key",
    columnIds: foreignKey.columnIds,
    referencedTableId: foreignKey.referencedTableId,
    referencedColumnIds: foreignKey.referencedColumnIds,
    status: foreignKey.columnIds.every((columnId) => columnIndex[columnId]) ? "ready" : "partial"
  }))];
  return Object.fromEntries(constraints.map((constraint) => [constraint.id, constraint])) as Record<
    PlatformStorageKernelDatabaseConstraintId,
    PlatformStorageKernelDatabaseTableConstraint
  >;
}

function platformStorageKernelDatabaseIndexCatalog(
  tableId: PlatformStorageKernelDatabaseTableId,
  constraintIndex: Record<PlatformStorageKernelDatabaseConstraintId, PlatformStorageKernelDatabaseTableConstraint>
): Record<PlatformStorageKernelDatabaseIndexId, PlatformStorageKernelDatabaseTableIndex> {
  const indexes = Object.values(constraintIndex).map((constraint): PlatformStorageKernelDatabaseTableIndex => {
    const indexId = platformStorageKernelDatabaseIndexId(tableId, constraint);
    return {
      id: indexId,
      tableId,
      kind: constraint.kind,
      columnIds: constraint.columnIds,
      unique: constraint.kind === "primary_key",
      constraintId: constraint.id,
      ...(constraint.referencedTableId ? { referencedTableId: constraint.referencedTableId } : {}),
      status: constraint.status
    };
  });
  return Object.fromEntries(indexes.map((index) => [index.id, index])) as Record<
    PlatformStorageKernelDatabaseIndexId,
    PlatformStorageKernelDatabaseTableIndex
  >;
}

function platformStorageKernelDatabaseIndexId(
  tableId: PlatformStorageKernelDatabaseTableId,
  constraint: PlatformStorageKernelDatabaseTableConstraint
): PlatformStorageKernelDatabaseIndexId {
  if (constraint.kind === "primary_key") {
    return `${tableId}.index.primary_key` as PlatformStorageKernelDatabaseIndexId;
  }
  return `${tableId}.index.foreign_key.${constraint.columnIds.join("_")}` as PlatformStorageKernelDatabaseIndexId;
}

function platformStorageKernelDatabaseTableSchemaEntry(input: {
  tableId: PlatformStorageKernelDatabaseTableId;
  tableKind: PlatformStorageKernelDatabaseTableKind;
  primaryKey: PlatformStorageKernelDatabasePrimaryKey;
  columns: ReadonlyArray<{
    id: string;
    type: PlatformStorageKernelDatabaseColumnType;
    required: boolean;
    allowedValues?: readonly string[];
  }>;
  constraintIds: PlatformStorageKernelDatabaseConstraintId[];
  indexIds: PlatformStorageKernelDatabaseIndexId[];
  status: PlatformKernelCatalogCoverageStatus;
}): PlatformStorageKernelDatabaseTableSchemaEntry {
  const id = `${input.tableId}.schema` as PlatformStorageKernelDatabaseSchemaId;
  const columnIds = input.columns.map((column) => column.id);
  return {
    id,
    tableId: input.tableId,
    tableKind: input.tableKind,
    primaryKey: input.primaryKey,
    columnIds,
    constraintIds: input.constraintIds,
    indexIds: input.indexIds,
    schemaDigest: platformStorageKernelDatabaseTableSchemaDigest(input),
    status: input.status
  };
}

function platformStorageKernelDatabaseTableSchemaDigest(input: {
  tableId: PlatformStorageKernelDatabaseTableId;
  tableKind: PlatformStorageKernelDatabaseTableKind;
  primaryKey: PlatformStorageKernelDatabasePrimaryKey;
  columns: ReadonlyArray<{
    id: string;
    type: PlatformStorageKernelDatabaseColumnType;
    required: boolean;
    allowedValues?: readonly string[];
  }>;
  constraintIds: PlatformStorageKernelDatabaseConstraintId[];
  indexIds: PlatformStorageKernelDatabaseIndexId[];
}): string {
  return [
    input.tableId,
    input.tableKind,
    input.primaryKey,
    input.columns.map(platformStorageKernelDatabaseColumnDigest).join(","),
    input.constraintIds.join(","),
    input.indexIds.join(",")
  ].join("|");
}

function platformStorageKernelDatabaseColumnDigest(input: {
  id: string;
  type: PlatformStorageKernelDatabaseColumnType;
  required: boolean;
  allowedValues?: readonly string[];
}): string {
  return [
    input.id,
    input.type,
    input.required ? "required" : "optional",
    input.allowedValues?.length ? input.allowedValues.join(",") : "any"
  ].join(":");
}

export function platformStorageKernelDatabaseSchemaBaselineFromDatabase(input: {
  database: PlatformStorageKernelDatabase;
  baselineId?: PlatformStorageKernelDatabaseSchemaBaselineId;
}): PlatformStorageKernelDatabaseSchemaBaseline {
  const schemas = input.database.schemaIds.map((schemaId) => ({
    schemaId,
    schemaDigest: input.database.schemaCatalog[schemaId].schemaDigest
  }));
  return {
    id: input.baselineId ?? "platform_storage_kernel.database.schema_baseline",
    kind: "platform_storage_kernel_database_schema_baseline",
    databaseId: input.database.id,
    databaseVersion: input.database.version,
    schemaCount: schemas.length,
    schemaIds: schemas.map((schema) => schema.schemaId),
    schemaDigest: platformStorageKernelDatabaseSchemaBaselineDigest(schemas),
    schemas
  };
}

export function platformStorageKernelDatabaseSchemaDriftAuditFromDatabase(
  input: PlatformStorageKernelDatabaseSchemaDriftAuditFromDatabaseInput
): PlatformStorageKernelDatabaseSchemaDriftAudit {
  const expectedSchemas = input.expectedSchemaBaseline?.schemas ?? input.expectedSchemas ?? input.database.schemaIds.map((schemaId) => ({
    schemaId,
    schemaDigest: input.database.schemaCatalog[schemaId].schemaDigest
  }));
  const expectedIndex = Object.fromEntries(expectedSchemas.map((schema) => [schema.schemaId, schema]));
  const issues: PlatformStorageKernelDatabaseSchemaDriftIssue[] = [];
  for (const expected of expectedSchemas) {
    const actual = input.database.schemaCatalog[expected.schemaId];
    if (!actual) {
      issues.push({
        schemaId: expected.schemaId,
        issueType: "missing_schema",
        expectedDigest: expected.schemaDigest
      });
    } else if (actual.schemaDigest !== expected.schemaDigest) {
      issues.push({
        schemaId: expected.schemaId,
        tableId: actual.tableId,
        issueType: "changed_schema",
        expectedDigest: expected.schemaDigest,
        actualDigest: actual.schemaDigest
      });
    }
  }
  for (const schemaId of input.database.schemaIds) {
    if (expectedIndex[schemaId]) continue;
    const actual = input.database.schemaCatalog[schemaId];
    issues.push({
      schemaId,
      tableId: actual.tableId,
      issueType: "unexpected_schema",
      actualDigest: actual.schemaDigest
    });
  }
  return {
    status: issues.length ? "partial" : "ready",
    ...(input.expectedSchemaBaseline ? {
      baselineId: input.expectedSchemaBaseline.id,
      baselineDigest: input.expectedSchemaBaseline.schemaDigest
    } : {}),
    expectedSchemaCount: expectedSchemas.length,
    actualSchemaCount: input.database.schemaIds.length,
    issueCount: issues.length,
    missingSchemaCount: issues.filter((issue) => issue.issueType === "missing_schema").length,
    unexpectedSchemaCount: issues.filter((issue) => issue.issueType === "unexpected_schema").length,
    changedSchemaCount: issues.filter((issue) => issue.issueType === "changed_schema").length,
    issues
  };
}

function platformStorageKernelDatabaseSchemaBaselineDigest(
  schemas: ReadonlyArray<{ schemaId: string; schemaDigest: string }>
): string {
  return schemas.map((schema) => `${schema.schemaId}:${schema.schemaDigest}`).join("|");
}
