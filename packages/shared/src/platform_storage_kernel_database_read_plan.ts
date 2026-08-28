import type {
  PlatformStorageKernelCatalogInput,
  PlatformStorageKernelCatalogReadModel
} from "./platform_storage_kernel_catalog.js";
import type {
  PlatformStorageKernelDatabase,
  PlatformStorageKernelDatabaseConstraintIntegrityAudit,
  PlatformStorageKernelDatabaseIndexId,
  PlatformStorageKernelDatabasePrimaryKey,
  PlatformStorageKernelDatabaseTable,
  PlatformStorageKernelDatabaseTableId
} from "./platform_storage_kernel_database_assembly.js";
import type {
  PlatformStorageKernelDatabaseRelationGraphBaseline,
  PlatformStorageKernelDatabaseRelationGraphDriftAudit
} from "./platform_storage_kernel_database_relation_graph.js";
import {
  platformStorageKernelDatabaseRelationGraphDriftAuditFromDatabase
} from "./platform_storage_kernel_database_relation_graph.js";
import type {
  PlatformStorageKernelDatabaseSchemaBaseline,
  PlatformStorageKernelDatabaseSchemaDriftAudit,
  PlatformStorageKernelDatabaseSchemaExpectation,
  PlatformStorageKernelDatabaseSchemaId
} from "./platform_storage_kernel_database_schema.js";
import {
  platformStorageKernelDatabaseSchemaDriftAuditFromDatabase
} from "./platform_storage_kernel_database_schema.js";

export type PlatformStorageKernelDatabaseReadPlanDecision =
  | "allow"
  | "block";
export type PlatformStorageKernelDatabaseReadPlanAction =
  | "serve_current_view"
  | "refresh_materialization"
  | "repair_projection"
  | "repair_governance";
export type PlatformStorageKernelDatabaseReadPlanGovernanceContractStatus =
  | "ready"
  | "partial";
export type PlatformStorageKernelDatabaseReadPlanIssueType =
  | "database_not_ready"
  | "table_not_ready"
  | "missing_table"
  | "missing_column"
  | "missing_filter_column"
  | "invalid_filter_column_type"
  | "invalid_filter_operator"
  | "invalid_filter_value"
  | "invalid_filter_enum_value"
  | "duplicate_filter_column"
  | "point_read_filter_conflict"
  | "duplicate_column"
  | "empty_projection"
  | "constraint_integrity_issue"
  | "schema_drift"
  | "relation_graph_drift"
  | "dependency_cycle";
export type PlatformStorageKernelDatabaseReadPlanGovernanceContractIssueType = Extract<
  PlatformStorageKernelDatabaseReadPlanIssueType,
  "constraint_integrity_issue" | "schema_drift" | "relation_graph_drift" | "dependency_cycle"
>;

export interface PlatformStorageKernelDatabaseReadPlanInput {
  catalog?: Pick<PlatformStorageKernelCatalogReadModel, "database">;
  catalogInput?: PlatformStorageKernelCatalogInput;
  tableId: PlatformStorageKernelDatabaseTableId;
  columnIds?: readonly string[];
  filters?: readonly PlatformStorageKernelDatabaseReadFilter[];
  recordId?: string;
  requireReadyDatabase?: boolean;
  requireReadyTable?: boolean;
  requireConstraintIntegrity?: boolean;
  requireSchemaDriftCheck?: boolean;
  expectedSchemaBaseline?: PlatformStorageKernelDatabaseSchemaBaseline;
  expectedSchemas?: readonly PlatformStorageKernelDatabaseSchemaExpectation[];
  requireRelationGraphDriftCheck?: boolean;
  expectedRelationGraphBaseline?: PlatformStorageKernelDatabaseRelationGraphBaseline;
  requireAcyclicDependencies?: boolean;
}

export type PlatformStorageKernelDatabaseReadFilterOperator = "equals";
export type PlatformStorageKernelDatabaseReadFilterIndexStatus = "none" | "indexed" | "residual" | "scan";
export type PlatformStorageKernelDatabaseReadRecordAccessMode = "table_scan" | "point_lookup";

export interface PlatformStorageKernelDatabaseReadFilter {
  columnId: string;
  operator: PlatformStorageKernelDatabaseReadFilterOperator;
  value: string;
}

export interface PlatformStorageKernelDatabaseReadPlanIssue {
  issueType: PlatformStorageKernelDatabaseReadPlanIssueType;
  issueCount: number;
  tableId?: PlatformStorageKernelDatabaseTableId;
  columnId?: string;
  status?: PlatformStorageKernelDatabase["status"];
  tableIds?: PlatformStorageKernelDatabaseTableId[];
  schemaIds?: PlatformStorageKernelDatabaseSchemaId[];
}

export interface PlatformStorageKernelDatabaseReadPlanGovernanceContract {
  status: PlatformStorageKernelDatabaseReadPlanGovernanceContractStatus;
  issueTypes: PlatformStorageKernelDatabaseReadPlanGovernanceContractIssueType[];
  digest: string;
}

export interface PlatformStorageKernelDatabaseReadPlanRecommendedActionContract {
  action: PlatformStorageKernelDatabaseReadPlanAction;
  issueTypes: PlatformStorageKernelDatabaseReadPlanIssueType[];
  digest: string;
}

export interface PlatformStorageKernelDatabaseReadPlanScopeContract {
  databaseId: PlatformStorageKernelDatabase["id"];
  databaseVersion: string;
  tableId: PlatformStorageKernelDatabaseTableId;
  recordId?: string;
  schemaId?: PlatformStorageKernelDatabaseSchemaId;
  schemaDigest?: string;
  requestedColumnIds: string[];
  availableColumnIds: string[];
  missingColumnIds: string[];
  duplicateColumnIds: string[];
  recordAccessMode: PlatformStorageKernelDatabaseReadRecordAccessMode;
  recordAccessIndexIds: PlatformStorageKernelDatabaseIndexId[];
  filters: PlatformStorageKernelDatabaseReadFilter[];
  missingFilterColumnIds: string[];
  filterIndexStatus: PlatformStorageKernelDatabaseReadFilterIndexStatus;
  filterIndexIds: PlatformStorageKernelDatabaseIndexId[];
  readableColumnIds: string[];
  digest: string;
}

export interface PlatformStorageKernelDatabaseReadPlanContract {
  digest: string;
  scope: PlatformStorageKernelDatabaseReadPlanScopeContract;
  governance: PlatformStorageKernelDatabaseReadPlanGovernanceContract;
  recommendedAction: PlatformStorageKernelDatabaseReadPlanRecommendedActionContract;
}

export interface PlatformStorageKernelDatabaseReadPlanContext {
  database: PlatformStorageKernelDatabase;
  table: PlatformStorageKernelDatabaseTable | undefined;
  tableId: PlatformStorageKernelDatabaseTableId;
  recordId?: string;
  columnIds?: readonly string[];
  filters: readonly PlatformStorageKernelDatabaseReadFilter[];
  requestedColumnIds: readonly string[];
  availableColumnIds: readonly string[];
  missingColumnIds: readonly string[];
  duplicateColumnIds: readonly string[];
  recordAccessMode: PlatformStorageKernelDatabaseReadRecordAccessMode;
  recordAccessIndexIds: readonly PlatformStorageKernelDatabaseIndexId[];
  filterColumnIds: readonly string[];
  missingFilterColumnIds: readonly string[];
  filterIndexStatus: PlatformStorageKernelDatabaseReadFilterIndexStatus;
  filterIndexIds: readonly PlatformStorageKernelDatabaseIndexId[];
  schemaDriftAudit: PlatformStorageKernelDatabaseSchemaDriftAudit;
  relationGraphDriftAudit: PlatformStorageKernelDatabaseRelationGraphDriftAudit;
  issues: readonly PlatformStorageKernelDatabaseReadPlanIssue[];
}

export interface PlatformStorageKernelDatabaseReadPlan {
  id: `platform_storage_kernel.database.read_plan.${string}`;
  kind: "platform_storage_kernel_database_read_plan";
  status: PlatformStorageKernelDatabase["status"];
  decision: PlatformStorageKernelDatabaseReadPlanDecision;
  recommendedAction: PlatformStorageKernelDatabaseReadPlanAction;
  planDigest: string;
  contract: PlatformStorageKernelDatabaseReadPlanContract;
  databaseId: PlatformStorageKernelDatabase["id"];
  databaseVersion: string;
  tableId: PlatformStorageKernelDatabaseTableId;
  tableStatus?: PlatformStorageKernelDatabaseTable["status"];
  recordId?: string;
  primaryKey?: PlatformStorageKernelDatabasePrimaryKey;
  schemaId?: PlatformStorageKernelDatabaseSchemaId;
  schemaDigest?: string;
  requestedColumnIds: string[];
  availableColumnIds: string[];
  missingColumnIds: string[];
  duplicateColumnIds: string[];
  recordAccessMode: PlatformStorageKernelDatabaseReadRecordAccessMode;
  recordAccessIndexIds: PlatformStorageKernelDatabaseIndexId[];
  filters: PlatformStorageKernelDatabaseReadFilter[];
  filterColumnIds: string[];
  missingFilterColumnIds: string[];
  filterIndexStatus: PlatformStorageKernelDatabaseReadFilterIndexStatus;
  filterIndexIds: PlatformStorageKernelDatabaseIndexId[];
  readableColumnIds: string[];
  constraintIntegrityStatus: PlatformStorageKernelDatabaseConstraintIntegrityAudit["status"];
  constraintIntegrityIssueCount: number;
  schemaDriftStatus: PlatformStorageKernelDatabaseSchemaDriftAudit["status"];
  schemaDriftIssueCount: number;
  schemaDriftSchemaIds: PlatformStorageKernelDatabaseSchemaId[];
  schemaBaselineId?: PlatformStorageKernelDatabaseSchemaBaseline["id"];
  schemaBaselineDigest?: string;
  relationGraphDriftStatus: PlatformStorageKernelDatabaseRelationGraphDriftAudit["status"];
  relationGraphDriftIssueCount: number;
  relationGraphBaselineId?: PlatformStorageKernelDatabaseRelationGraphBaseline["id"];
  relationGraphBaselineDigest?: string;
  dependencyCycleCount: number;
  dependencyCycleTableIds: PlatformStorageKernelDatabaseTableId[];
  issueCount: number;
  issues: PlatformStorageKernelDatabaseReadPlanIssue[];
}

export function platformStorageKernelDatabaseReadPlanFromDatabase(
  input: PlatformStorageKernelDatabaseReadPlanInput & {
    database: PlatformStorageKernelDatabase;
    table?: PlatformStorageKernelDatabaseTable;
  }
): PlatformStorageKernelDatabaseReadPlan {
  const requestedColumnIds = input.columnIds ? [...input.columnIds] : [...(input.table?.columnIds ?? [])];
  const availableColumnIds = input.table
    ? requestedColumnIds.filter((columnId) => Boolean(input.table?.columnIndex[columnId]))
    : [];
  const missingColumnIds = input.table
    ? requestedColumnIds.filter((columnId) => !input.table?.columnIndex[columnId])
    : requestedColumnIds;
  const duplicateColumnIds = platformStorageKernelDatabaseReadDuplicateColumnIds(requestedColumnIds);
  const filters = [...(input.filters ?? [])];
  const filterColumnIds = filters.map((filter) => filter.columnId);
  const duplicateFilterColumnIds = platformStorageKernelDatabaseReadDuplicateColumnIds(filterColumnIds);
  const primaryKeyFilterValue = input.table
    ? platformStorageKernelDatabaseReadPrimaryKeyFilterValue(input.table, filters, duplicateFilterColumnIds)
    : undefined;
  const recordAccessMode = input.recordId !== undefined || primaryKeyFilterValue !== undefined ? "point_lookup" : "table_scan";
  const recordAccessIndexIds = input.table && recordAccessMode === "point_lookup"
    ? platformStorageKernelDatabaseReadPrimaryKeyIndexIds(input.table)
    : [];
  const missingFilterColumnIds = input.table
    ? filterColumnIds.filter((columnId) => !input.table?.columnIndex[columnId])
    : filterColumnIds;
  const invalidFilterColumnTypeIds = input.table
    ? filterColumnIds.filter((columnId) => input.table?.columnIndex[columnId]?.type === "json")
    : [];
  const invalidFilterOperatorColumnIds = filters
    .filter((filter) => (filter as { operator?: unknown }).operator !== "equals")
    .map((filter) => filter.columnId);
  const invalidFilterValueColumnIds = filters
    .filter((filter) => typeof (filter as { value?: unknown }).value !== "string")
    .map((filter) => filter.columnId);
  const invalidFilterEnumValueColumnIds = input.table
    ? filters
      .filter((filter) => {
        const column = input.table?.columnIndex[filter.columnId];
        return column?.type === "enum" &&
          typeof (filter as { value?: unknown }).value === "string" &&
          Boolean(column.allowedValues?.length) &&
          !column.allowedValues?.includes(filter.value);
      })
      .map((filter) => filter.columnId)
    : [];
  const pointReadFilterConflictColumnIds = input.table && input.recordId !== undefined
    ? filters
      .filter((filter) => filter.columnId === input.table?.primaryKey && filter.value !== input.recordId)
      .map((filter) => filter.columnId)
    : [];
  const filterIndexIds = input.table ? platformStorageKernelDatabaseReadFilterIndexIds(input.table, filterColumnIds) : [];
  const indexedFilterColumnCount = new Set(filterColumnIds).size;
  const filterIndexStatus = !filters.length
    ? "none"
    : filterIndexIds.length === indexedFilterColumnCount ? "indexed" :
      recordAccessMode === "point_lookup" ? "residual" : "scan";
  const emptyProjection = Boolean(input.columnIds && requestedColumnIds.length === 0);
  const requireReadyDatabase = input.requireReadyDatabase ?? true;
  const requireReadyTable = input.requireReadyTable ?? true;
  const requireConstraintIntegrity = input.requireConstraintIntegrity ?? true;
  const requireSchemaDriftCheck = input.requireSchemaDriftCheck ??
    Boolean(input.expectedSchemaBaseline || input.expectedSchemas?.length);
  const requireRelationGraphDriftCheck = input.requireRelationGraphDriftCheck ??
    Boolean(input.expectedRelationGraphBaseline);
  const requireAcyclicDependencies = input.requireAcyclicDependencies ?? true;
  const schemaDriftAudit = platformStorageKernelDatabaseSchemaDriftAuditFromDatabase({
    database: input.database,
    expectedSchemaBaseline: input.expectedSchemaBaseline,
    expectedSchemas: input.expectedSchemas
  });
  const relationGraphDriftAudit = platformStorageKernelDatabaseRelationGraphDriftAuditFromDatabase({
    database: input.database,
    expectedRelationGraphBaseline: input.expectedRelationGraphBaseline
  });
  const issues = platformStorageKernelDatabaseReadPlanIssues({
    database: input.database,
    table: input.table,
    tableId: input.tableId,
    missingColumnIds,
    duplicateColumnIds,
    missingFilterColumnIds,
    duplicateFilterColumnIds,
    invalidFilterColumnTypeIds,
    invalidFilterOperatorColumnIds,
    invalidFilterValueColumnIds,
    invalidFilterEnumValueColumnIds,
    pointReadFilterConflictColumnIds,
    emptyProjection,
    requireReadyDatabase,
    requireReadyTable,
    requireConstraintIntegrity,
    requireSchemaDriftCheck,
    schemaDriftAudit,
    requireRelationGraphDriftCheck,
    relationGraphDriftAudit,
    requireAcyclicDependencies
  });
  return platformStorageKernelDatabaseReadPlanFromContext({
    database: input.database,
    table: input.table,
    tableId: input.tableId,
    recordId: input.recordId,
    columnIds: input.columnIds,
    filters,
    requestedColumnIds,
    availableColumnIds,
    missingColumnIds,
    duplicateColumnIds,
    recordAccessMode,
    recordAccessIndexIds,
    filterColumnIds,
    missingFilterColumnIds,
    filterIndexStatus,
    filterIndexIds,
    schemaDriftAudit,
    relationGraphDriftAudit,
    issues
  });
}

export function platformStorageKernelDatabaseReadPlanFromContext(
  input: PlatformStorageKernelDatabaseReadPlanContext
): PlatformStorageKernelDatabaseReadPlan {
  const decision: PlatformStorageKernelDatabaseReadPlanDecision = input.issues.length ? "block" : "allow";
  const recommendedAction = platformStorageKernelDatabaseReadPlanRecommendedAction(input.issues);
  const governanceContract = platformStorageKernelDatabaseReadPlanGovernanceContract(input);
  const planId = platformStorageKernelDatabaseReadPlanId(input);
  const planDigest = platformStorageKernelDatabaseReadPlanDigest({
    ...input,
    decision,
    recommendedAction
  });
  const scopeContract = platformStorageKernelDatabaseReadPlanScopeContract({
    ...input,
    decision
  });
  const recommendedActionContract = platformStorageKernelDatabaseReadPlanRecommendedActionContract({
    database: input.database,
    planId,
    planDigest,
    tableId: input.tableId,
    decision,
    recommendedAction,
    governanceContract,
    issues: input.issues
  });
  const contract = platformStorageKernelDatabaseReadPlanContract({
    planDigest,
    scopeContract,
    governanceContract,
    recommendedActionContract
  });
  return {
    id: planId,
    kind: "platform_storage_kernel_database_read_plan",
    status: input.issues.length ? "partial" : "ready",
    decision,
    recommendedAction,
    planDigest,
    contract,
    databaseId: input.database.id,
    databaseVersion: input.database.version,
    tableId: input.tableId,
    ...(input.table ? {
      tableStatus: input.table.status,
      primaryKey: input.table.primaryKey,
      schemaId: input.table.schemaId,
      schemaDigest: input.table.schemaDigest
    } : {}),
    ...(input.recordId !== undefined ? { recordId: input.recordId } : {}),
    requestedColumnIds: [...input.requestedColumnIds],
    availableColumnIds: [...input.availableColumnIds],
    missingColumnIds: [...input.missingColumnIds],
    duplicateColumnIds: [...input.duplicateColumnIds],
    recordAccessMode: input.recordAccessMode,
    recordAccessIndexIds: [...input.recordAccessIndexIds],
    filters: input.filters.map((filter) => ({ ...filter })),
    filterColumnIds: [...input.filterColumnIds],
    missingFilterColumnIds: [...input.missingFilterColumnIds],
    filterIndexStatus: input.filterIndexStatus,
    filterIndexIds: [...input.filterIndexIds],
    readableColumnIds: decision === "allow" ? [...input.availableColumnIds] : [],
    constraintIntegrityStatus: input.database.constraintIntegrity.status,
    constraintIntegrityIssueCount: input.database.constraintIntegrity.issueCount,
    schemaDriftStatus: input.schemaDriftAudit.status,
    schemaDriftIssueCount: input.schemaDriftAudit.issueCount,
    schemaDriftSchemaIds: input.schemaDriftAudit.issues.map((issue) => issue.schemaId),
    ...(input.schemaDriftAudit.baselineId ? { schemaBaselineId: input.schemaDriftAudit.baselineId } : {}),
    ...(input.schemaDriftAudit.baselineDigest ? { schemaBaselineDigest: input.schemaDriftAudit.baselineDigest } : {}),
    relationGraphDriftStatus: input.relationGraphDriftAudit.status,
    relationGraphDriftIssueCount: input.relationGraphDriftAudit.issueCount,
    ...(input.relationGraphDriftAudit.baselineId ? { relationGraphBaselineId: input.relationGraphDriftAudit.baselineId } : {}),
    ...(input.relationGraphDriftAudit.baselineDigest ? { relationGraphBaselineDigest: input.relationGraphDriftAudit.baselineDigest } : {}),
    dependencyCycleCount: input.database.tableDependencyCycleCount,
    dependencyCycleTableIds: [...input.database.tableDependencyCycleTableIds],
    issueCount: input.issues.reduce((total, issue) => total + issue.issueCount, 0),
    issues: [...input.issues]
  };
}

export function platformStorageKernelDatabaseReadPlanIssues(input: {
  database: PlatformStorageKernelDatabase;
  table: PlatformStorageKernelDatabaseTable | undefined;
  tableId: PlatformStorageKernelDatabaseTableId;
  missingColumnIds: readonly string[];
  duplicateColumnIds: readonly string[];
  missingFilterColumnIds: readonly string[];
  duplicateFilterColumnIds: readonly string[];
  invalidFilterColumnTypeIds: readonly string[];
  invalidFilterOperatorColumnIds: readonly string[];
  invalidFilterValueColumnIds: readonly string[];
  invalidFilterEnumValueColumnIds: readonly string[];
  pointReadFilterConflictColumnIds: readonly string[];
  emptyProjection: boolean;
  requireReadyDatabase: boolean;
  requireReadyTable: boolean;
  requireConstraintIntegrity: boolean;
  requireSchemaDriftCheck: boolean;
  schemaDriftAudit: PlatformStorageKernelDatabaseSchemaDriftAudit;
  requireRelationGraphDriftCheck: boolean;
  relationGraphDriftAudit: PlatformStorageKernelDatabaseRelationGraphDriftAudit;
  requireAcyclicDependencies: boolean;
}): PlatformStorageKernelDatabaseReadPlanIssue[] {
  return [
    ...(input.requireReadyDatabase && input.database.status !== "ready" ? [{
      issueType: "database_not_ready" as const,
      issueCount: 1,
      status: input.database.status
    }] : []),
    ...(!input.table ? [{
      issueType: "missing_table" as const,
      issueCount: 1,
      tableId: input.tableId
    }] : []),
    ...(input.table && input.requireReadyTable && input.table.status !== "ready" ? [{
      issueType: "table_not_ready" as const,
      issueCount: 1,
      tableId: input.table.id,
      status: input.table.status
    }] : []),
    ...input.missingColumnIds.map((columnId) => ({
      issueType: "missing_column" as const,
      issueCount: 1,
      tableId: input.tableId,
      columnId
    })),
    ...input.missingFilterColumnIds.map((columnId) => ({
      issueType: "missing_filter_column" as const,
      issueCount: 1,
      tableId: input.tableId,
      columnId
    })),
    ...input.invalidFilterColumnTypeIds.map((columnId) => ({
      issueType: "invalid_filter_column_type" as const,
      issueCount: 1,
      tableId: input.tableId,
      columnId
    })),
    ...input.invalidFilterOperatorColumnIds.map((columnId) => ({
      issueType: "invalid_filter_operator" as const,
      issueCount: 1,
      tableId: input.tableId,
      columnId
    })),
    ...input.invalidFilterValueColumnIds.map((columnId) => ({
      issueType: "invalid_filter_value" as const,
      issueCount: 1,
      tableId: input.tableId,
      columnId
    })),
    ...input.invalidFilterEnumValueColumnIds.map((columnId) => ({
      issueType: "invalid_filter_enum_value" as const,
      issueCount: 1,
      tableId: input.tableId,
      columnId
    })),
    ...input.duplicateFilterColumnIds.map((columnId) => ({
      issueType: "duplicate_filter_column" as const,
      issueCount: 1,
      tableId: input.tableId,
      columnId
    })),
    ...input.pointReadFilterConflictColumnIds.map((columnId) => ({
      issueType: "point_read_filter_conflict" as const,
      issueCount: 1,
      tableId: input.tableId,
      columnId
    })),
    ...input.duplicateColumnIds.map((columnId) => ({
      issueType: "duplicate_column" as const,
      issueCount: 1,
      tableId: input.tableId,
      columnId
    })),
    ...(input.emptyProjection ? [{
      issueType: "empty_projection" as const,
      issueCount: 1,
      tableId: input.tableId
    }] : []),
    ...(input.requireConstraintIntegrity && input.database.constraintIntegrity.issueCount > 0 ? [{
      issueType: "constraint_integrity_issue" as const,
      issueCount: input.database.constraintIntegrity.issueCount,
      status: input.database.constraintIntegrity.status
    }] : []),
    ...(input.requireSchemaDriftCheck && input.schemaDriftAudit.issueCount > 0 ? [{
      issueType: "schema_drift" as const,
      issueCount: input.schemaDriftAudit.issueCount,
      status: input.schemaDriftAudit.status,
      schemaIds: input.schemaDriftAudit.issues.map((issue) => issue.schemaId)
    }] : []),
    ...(input.requireRelationGraphDriftCheck && input.relationGraphDriftAudit.issueCount > 0 ? [{
      issueType: "relation_graph_drift" as const,
      issueCount: input.relationGraphDriftAudit.issueCount,
      status: input.relationGraphDriftAudit.status
    }] : []),
    ...(input.requireAcyclicDependencies && input.database.tableDependencyCycleCount > 0 ? [{
      issueType: "dependency_cycle" as const,
      issueCount: input.database.tableDependencyCycleCount,
      tableIds: [...input.database.tableDependencyCycleTableIds]
    }] : [])
  ];
}

export function platformStorageKernelDatabaseReadPlanRecommendedAction(
  issues: readonly PlatformStorageKernelDatabaseReadPlanIssue[]
): PlatformStorageKernelDatabaseReadPlanAction {
  if (!issues.length) return "serve_current_view";
  if (issues.some((issue) => issue.issueType === "database_not_ready" || issue.issueType === "table_not_ready")) {
    return "refresh_materialization";
  }
  if (issues.some((issue) =>
    issue.issueType === "missing_table" ||
    issue.issueType === "missing_column" ||
    issue.issueType === "missing_filter_column" ||
    issue.issueType === "invalid_filter_column_type" ||
    issue.issueType === "invalid_filter_operator" ||
    issue.issueType === "invalid_filter_value" ||
    issue.issueType === "invalid_filter_enum_value" ||
    issue.issueType === "duplicate_filter_column" ||
    issue.issueType === "point_read_filter_conflict" ||
    issue.issueType === "duplicate_column" ||
    issue.issueType === "empty_projection"
  )) {
    return "repair_projection";
  }
  return "repair_governance";
}

export function platformStorageKernelDatabaseReadPlanRecommendedActionIssueTypes(
  issues: readonly PlatformStorageKernelDatabaseReadPlanIssue[]
): PlatformStorageKernelDatabaseReadPlanIssueType[] {
  return [...new Set(issues.map((issue) => issue.issueType))];
}

export function platformStorageKernelDatabaseReadPlanRecommendedActionContract(input: {
  database: PlatformStorageKernelDatabase;
  planId: PlatformStorageKernelDatabaseReadPlan["id"];
  planDigest: PlatformStorageKernelDatabaseReadPlan["planDigest"];
  tableId: PlatformStorageKernelDatabaseTableId;
  decision: PlatformStorageKernelDatabaseReadPlanDecision;
  recommendedAction: PlatformStorageKernelDatabaseReadPlanAction;
  governanceContract: PlatformStorageKernelDatabaseReadPlanGovernanceContract;
  issues: readonly PlatformStorageKernelDatabaseReadPlanIssue[];
}): PlatformStorageKernelDatabaseReadPlanRecommendedActionContract {
  const issueTypes = platformStorageKernelDatabaseReadPlanRecommendedActionIssueTypes(input.issues);
  return {
    action: input.recommendedAction,
    issueTypes,
    digest: platformStorageKernelDatabaseReadPlanRecommendedActionDigest({
      ...input,
      recommendedActionIssueTypes: issueTypes
    })
  };
}

export function platformStorageKernelDatabaseReadPlanRecommendedActionDigest(input: {
  database: PlatformStorageKernelDatabase;
  planId: PlatformStorageKernelDatabaseReadPlan["id"];
  planDigest: PlatformStorageKernelDatabaseReadPlan["planDigest"];
  tableId: PlatformStorageKernelDatabaseTableId;
  decision: PlatformStorageKernelDatabaseReadPlanDecision;
  recommendedAction: PlatformStorageKernelDatabaseReadPlanAction;
  recommendedActionIssueTypes: readonly PlatformStorageKernelDatabaseReadPlanIssueType[];
  governanceContract: PlatformStorageKernelDatabaseReadPlanGovernanceContract;
  issues: readonly PlatformStorageKernelDatabaseReadPlanIssue[];
}): string {
  return [
    "platform_storage_kernel.database.read_action",
    input.database.version,
    input.planId,
    input.planDigest,
    input.tableId,
    input.decision,
    input.recommendedAction,
    input.recommendedActionIssueTypes.join(",") || "no_action_issues",
    input.governanceContract.digest,
    platformStorageKernelDatabaseReadPlanIssueDigest(input.issues)
  ].join("|");
}

export function platformStorageKernelDatabaseReadPlanContract(input: {
  planDigest: PlatformStorageKernelDatabaseReadPlan["planDigest"];
  scopeContract: PlatformStorageKernelDatabaseReadPlanScopeContract;
  governanceContract: PlatformStorageKernelDatabaseReadPlanGovernanceContract;
  recommendedActionContract: PlatformStorageKernelDatabaseReadPlanRecommendedActionContract;
}): PlatformStorageKernelDatabaseReadPlanContract {
  return {
    digest: [
      "platform_storage_kernel.database.read_plan_contract",
      input.planDigest,
      input.scopeContract.digest,
      input.governanceContract.digest,
      input.recommendedActionContract.digest
    ].join("|"),
    scope: input.scopeContract,
    governance: input.governanceContract,
    recommendedAction: input.recommendedActionContract
  };
}

export function platformStorageKernelDatabaseReadPlanScopeContract(input: {
  database: PlatformStorageKernelDatabase;
  table: PlatformStorageKernelDatabaseTable | undefined;
  tableId: PlatformStorageKernelDatabaseTableId;
  recordId?: string;
  requestedColumnIds: readonly string[];
  availableColumnIds: readonly string[];
  missingColumnIds: readonly string[];
  duplicateColumnIds: readonly string[];
  recordAccessMode: PlatformStorageKernelDatabaseReadRecordAccessMode;
  recordAccessIndexIds: readonly PlatformStorageKernelDatabaseIndexId[];
  filters: readonly PlatformStorageKernelDatabaseReadFilter[];
  missingFilterColumnIds: readonly string[];
  filterIndexStatus: PlatformStorageKernelDatabaseReadFilterIndexStatus;
  filterIndexIds: readonly PlatformStorageKernelDatabaseIndexId[];
  decision: PlatformStorageKernelDatabaseReadPlanDecision;
}): PlatformStorageKernelDatabaseReadPlanScopeContract {
  const scope: Omit<PlatformStorageKernelDatabaseReadPlanScopeContract, "digest"> = {
    databaseId: input.database.id,
    databaseVersion: input.database.version,
    tableId: input.tableId,
    ...(input.recordId !== undefined ? { recordId: input.recordId } : {}),
    ...(input.table?.schemaId ? { schemaId: input.table.schemaId } : {}),
    ...(input.table?.schemaDigest ? { schemaDigest: input.table.schemaDigest } : {}),
    requestedColumnIds: [...input.requestedColumnIds],
    availableColumnIds: [...input.availableColumnIds],
    missingColumnIds: [...input.missingColumnIds],
    duplicateColumnIds: [...input.duplicateColumnIds],
    recordAccessMode: input.recordAccessMode,
    recordAccessIndexIds: [...input.recordAccessIndexIds],
    filters: input.filters.map((filter) => ({ ...filter })),
    missingFilterColumnIds: [...input.missingFilterColumnIds],
    filterIndexStatus: input.filterIndexStatus,
    filterIndexIds: [...input.filterIndexIds],
    readableColumnIds: input.decision === "allow" ? [...input.availableColumnIds] : []
  };
  return {
    ...scope,
    digest: platformStorageKernelDatabaseReadPlanScopeDigest(scope)
  };
}

export function platformStorageKernelDatabaseReadPlanGovernanceContract(input: {
  database: PlatformStorageKernelDatabase;
  schemaDriftAudit: PlatformStorageKernelDatabaseSchemaDriftAudit;
  relationGraphDriftAudit: PlatformStorageKernelDatabaseRelationGraphDriftAudit;
  issues: readonly PlatformStorageKernelDatabaseReadPlanIssue[];
}): PlatformStorageKernelDatabaseReadPlanGovernanceContract {
  const issueTypes = input.issues.flatMap((issue) =>
    issue.issueType === "constraint_integrity_issue" || issue.issueType === "schema_drift" ||
    issue.issueType === "relation_graph_drift" || issue.issueType === "dependency_cycle" ? [issue.issueType] : []
  );
  const status = input.database.constraintIntegrity.issueCount || input.schemaDriftAudit.issueCount ||
    input.relationGraphDriftAudit.issueCount || input.database.tableDependencyCycleCount ? "partial" : "ready";
  return {
    status,
    issueTypes,
    digest: [
      "platform_storage_kernel.database.read_governance",
      input.database.version,
      status,
      issueTypes.join(",") || "no_governance_issues",
      `${input.database.constraintIntegrity.status}:${input.database.constraintIntegrity.issueCount}`,
      `${input.schemaDriftAudit.baselineDigest ?? "current"}:${input.schemaDriftAudit.status}:${input.schemaDriftAudit.issueCount}`,
      `${input.relationGraphDriftAudit.baselineDigest ?? "current"}:${input.relationGraphDriftAudit.status}:${input.relationGraphDriftAudit.issueCount}`,
      input.database.tableDependencyCycleTableIds.join(",") || "no_cycles"
    ].join("|")
  };
}

export function platformStorageKernelDatabaseReadPlanDigest(input: {
  database: PlatformStorageKernelDatabase;
  table: PlatformStorageKernelDatabaseTable | undefined;
  tableId: PlatformStorageKernelDatabaseTableId;
  recordId?: string;
  requestedColumnIds: readonly string[];
  availableColumnIds: readonly string[];
  missingColumnIds: readonly string[];
  duplicateColumnIds: readonly string[];
  recordAccessMode: PlatformStorageKernelDatabaseReadRecordAccessMode;
  recordAccessIndexIds: readonly PlatformStorageKernelDatabaseIndexId[];
  filters: readonly PlatformStorageKernelDatabaseReadFilter[];
  missingFilterColumnIds: readonly string[];
  filterIndexStatus: PlatformStorageKernelDatabaseReadFilterIndexStatus;
  filterIndexIds: readonly PlatformStorageKernelDatabaseIndexId[];
  decision: PlatformStorageKernelDatabaseReadPlanDecision;
  recommendedAction: PlatformStorageKernelDatabaseReadPlanAction;
  schemaDriftAudit: PlatformStorageKernelDatabaseSchemaDriftAudit;
  relationGraphDriftAudit: PlatformStorageKernelDatabaseRelationGraphDriftAudit;
  issues: readonly PlatformStorageKernelDatabaseReadPlanIssue[];
}): string {
  return [
    "platform_storage_kernel.database.read_plan",
    input.database.id,
    input.database.version,
    input.tableId,
    input.recordId ?? "table",
    input.table?.schemaDigest ?? "no_schema",
    `requested:${input.requestedColumnIds.join(",") || "none"}`,
    `available:${input.availableColumnIds.join(",") || "none"}`,
    `missing:${input.missingColumnIds.join(",") || "none"}`,
    `duplicate:${input.duplicateColumnIds.join(",") || "none"}`,
    `record_access:${input.recordAccessMode}:${input.recordAccessIndexIds.join(",") || "none"}`,
    `filters:${platformStorageKernelDatabaseReadFilterDigest(input.filters)}`,
    `missing_filters:${input.missingFilterColumnIds.join(",") || "none"}`,
    `filter_index:${input.filterIndexStatus}:${input.filterIndexIds.join(",") || "none"}`,
    `decision:${input.decision}`,
    `action:${input.recommendedAction}`,
    `constraint:${input.database.constraintIntegrity.status}:${input.database.constraintIntegrity.issueCount}`,
    `schema:${input.schemaDriftAudit.baselineDigest ?? "current"}:${input.schemaDriftAudit.status}:${input.schemaDriftAudit.issueCount}`,
    `relation:${input.relationGraphDriftAudit.baselineDigest ?? "current"}:${input.relationGraphDriftAudit.status}:${input.relationGraphDriftAudit.issueCount}`,
    `cycles:${input.database.tableDependencyCycleTableIds.join(",") || "none"}`,
    `issues:${platformStorageKernelDatabaseReadPlanIssueDigest(input.issues)}`
  ].join("|");
}

function platformStorageKernelDatabaseReadPlanScopeDigest(
  scope: Omit<PlatformStorageKernelDatabaseReadPlanScopeContract, "digest">
): string {
  return [
    "platform_storage_kernel.database.read_scope",
    scope.databaseId,
    scope.databaseVersion,
    scope.tableId,
    scope.recordId ?? "table",
    `${scope.schemaId ?? "no_schema"}:${scope.schemaDigest ?? "no_schema_digest"}`,
    `requested:${scope.requestedColumnIds.join(",") || "none"}`,
    `available:${scope.availableColumnIds.join(",") || "none"}`,
    `missing:${scope.missingColumnIds.join(",") || "none"}`,
    `duplicate:${scope.duplicateColumnIds.join(",") || "none"}`,
    `record_access:${scope.recordAccessMode}:${scope.recordAccessIndexIds.join(",") || "none"}`,
    `filters:${platformStorageKernelDatabaseReadFilterDigest(scope.filters)}`,
    `missing_filters:${scope.missingFilterColumnIds.join(",") || "none"}`,
    `filter_index:${scope.filterIndexStatus}:${scope.filterIndexIds.join(",") || "none"}`,
    `readable:${scope.readableColumnIds.join(",") || "none"}`
  ].join("|");
}

export function platformStorageKernelDatabaseReadFilterDigest(
  filters: readonly PlatformStorageKernelDatabaseReadFilter[]
): string {
  return filters.length
    ? [...filters]
      .map((filter) => `${filter.columnId}:${filter.operator}:${platformStorageKernelDatabaseReadFilterValueDigest(filter.value)}`)
      .sort()
      .join(";")
    : "none";
}

function platformStorageKernelDatabaseReadFilterValueDigest(value: string): string {
  return JSON.stringify(value);
}

export function platformStorageKernelDatabaseReadPlanId(input: {
  tableId: PlatformStorageKernelDatabaseTableId;
  columnIds?: readonly string[];
  recordId?: string;
}): PlatformStorageKernelDatabaseReadPlan["id"] {
  return [
    "platform_storage_kernel.database.read_plan",
    input.tableId,
    input.recordId ?? "table",
    ...(input.columnIds ? [input.columnIds.join("_") || "none"] : ["all"])
  ].join(".") as PlatformStorageKernelDatabaseReadPlan["id"];
}

function platformStorageKernelDatabaseReadPrimaryKeyIndexIds(
  table: PlatformStorageKernelDatabaseTable
): PlatformStorageKernelDatabaseIndexId[] {
  return platformStorageKernelDatabaseReadSortedIndexIds(Object.values(table.indexCatalog)
    .filter((candidate) => candidate.status === "ready" && candidate.kind === "primary_key")
    .map((index) => index.id));
}

function platformStorageKernelDatabaseReadFilterIndexIds(
  table: PlatformStorageKernelDatabaseTable,
  filterColumnIds: readonly string[]
): PlatformStorageKernelDatabaseIndexId[] {
  return platformStorageKernelDatabaseReadSortedIndexIds(filterColumnIds.flatMap((columnId) => {
    const index = Object.values(table.indexCatalog).find((candidate) =>
      candidate.status === "ready" &&
      candidate.columnIds.length === 1 &&
      candidate.columnIds[0] === columnId
    );
    return index ? [index.id] : [];
  }));
}

function platformStorageKernelDatabaseReadPrimaryKeyFilterValue(
  table: PlatformStorageKernelDatabaseTable,
  filters: readonly PlatformStorageKernelDatabaseReadFilter[],
  duplicateFilterColumnIds: readonly string[]
): string | undefined {
  if (duplicateFilterColumnIds.includes(table.primaryKey)) return undefined;
  const primaryKeyFilter = filters.find((filter) =>
    filter.columnId === table.primaryKey &&
    filter.operator === "equals" &&
    typeof (filter as { value?: unknown }).value === "string"
  );
  return primaryKeyFilter?.value;
}

function platformStorageKernelDatabaseReadSortedIndexIds(
  indexIds: readonly PlatformStorageKernelDatabaseIndexId[]
): PlatformStorageKernelDatabaseIndexId[] {
  return [...new Set(indexIds)].sort();
}

function platformStorageKernelDatabaseReadDuplicateColumnIds(
  columnIds: readonly string[]
): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const columnId of columnIds) {
    if (seen.has(columnId)) {
      duplicates.add(columnId);
    } else {
      seen.add(columnId);
    }
  }
  return [...duplicates];
}

function platformStorageKernelDatabaseReadPlanIssueDigest(
  issues: readonly PlatformStorageKernelDatabaseReadPlanIssue[]
): string {
  return issues.length
    ? issues.map((issue) => [
      issue.issueType,
      issue.issueCount,
      platformStorageKernelDatabaseReadPlanOptionalIssueDigestValue(issue.tableId, "no_table"),
      platformStorageKernelDatabaseReadPlanOptionalIssueDigestValue(issue.columnId, "no_column"),
      platformStorageKernelDatabaseReadPlanOptionalIssueDigestValue(issue.status, "no_status"),
      issue.tableIds ? platformStorageKernelDatabaseReadPlanIssueDigestValue(issue.tableIds) : "no_tables",
      issue.schemaIds ? platformStorageKernelDatabaseReadPlanIssueDigestValue(issue.schemaIds) : "no_schemas"
    ].join(":")).join(";")
    : "none";
}

function platformStorageKernelDatabaseReadPlanIssueDigestValue(value: unknown): string {
  return JSON.stringify(value);
}

function platformStorageKernelDatabaseReadPlanOptionalIssueDigestValue(value: unknown, missing: string): string {
  return value === undefined ? missing : platformStorageKernelDatabaseReadPlanIssueDigestValue(value);
}
