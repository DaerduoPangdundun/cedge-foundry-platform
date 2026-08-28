import {
  platformStorageKernelCatalogReadModel,
  type PlatformStorageKernelCatalogInput,
  type PlatformStorageKernelCatalogReadModel
} from "./platform_storage_kernel_catalog.js";
import type {
  PlatformStorageKernelDatabaseColumnType,
  PlatformStorageKernelDatabasePrimaryKey,
  PlatformStorageKernelDatabaseTableColumn,
  PlatformStorageKernelDatabaseTableId
} from "./platform_storage_kernel_database_assembly.js";
import {
  platformStorageKernelDatabaseRecord,
  platformStorageKernelDatabaseReadPlan,
  platformStorageKernelDatabaseTable,
  platformStorageKernelDatabaseTableRecords,
  type PlatformStorageKernelDatabaseRecord,
  type PlatformStorageKernelDatabaseRecordLookupInput
} from "./platform_storage_kernel_database_access.js";
import type {
  PlatformStorageKernelDatabaseReadFilter,
  PlatformStorageKernelDatabaseReadPlan,
  PlatformStorageKernelDatabaseReadPlanDecision,
  PlatformStorageKernelDatabaseReadPlanInput,
  PlatformStorageKernelDatabaseReadPlanIssue
} from "./platform_storage_kernel_database_read_plan.js";
import {
  platformStorageKernelDatabaseReadFilterDigest
} from "./platform_storage_kernel_database_read_plan.js";
import type {
  PlatformStorageKernelSystemTableId,
  PlatformStorageKernelSystemTableRecord
} from "./platform_storage_kernel_system_tables.js";

export interface PlatformStorageKernelDatabaseReadResultInput extends Omit<
  PlatformStorageKernelDatabaseReadPlanInput,
  "catalog"
> {
  catalog?: Pick<PlatformStorageKernelCatalogReadModel, "database" | "projectionIntegrity" | "systemTableRecords">;
  catalogInput?: PlatformStorageKernelCatalogInput;
  limit?: number;
  afterRecordId?: string;
}

export interface PlatformStorageKernelDatabaseReadRow {
  recordId: string;
  values: Record<string, unknown>;
}

export type PlatformStorageKernelDatabaseReadRowIssueType =
  | "duplicate_primary_key"
  | "missing_record";

export interface PlatformStorageKernelDatabaseReadRowIssue {
  issueType: PlatformStorageKernelDatabaseReadRowIssueType;
  issueCount: number;
  recordId: string;
  primaryKey: string;
  occurrenceCount: number;
}

export type PlatformStorageKernelDatabaseReadColumn =
  PlatformStorageKernelDatabaseTableColumn & { primaryKey: boolean };

export interface PlatformStorageKernelDatabaseReadOrder {
  columnId: string;
  direction: "asc";
  unique: boolean;
}

export interface PlatformStorageKernelDatabaseReadPage {
  limit?: number;
  afterRecordId?: string;
  nextAfterRecordId: string | null;
}

export type PlatformStorageKernelDatabaseReadPageIssueType =
  | "invalid_limit"
  | "missing_after_record"
  | "point_read_paging_conflict";

export interface PlatformStorageKernelDatabaseReadPageIssue {
  issueType: PlatformStorageKernelDatabaseReadPageIssueType;
  issueCount: number;
  limit?: number;
  afterRecordId?: string;
  availableRecordCount: number;
}

export type PlatformStorageKernelDatabaseReadCellIssueType =
  | "missing_required_value"
  | "invalid_column_type"
  | "invalid_enum_value";

export interface PlatformStorageKernelDatabaseReadCellIssue {
  issueType: PlatformStorageKernelDatabaseReadCellIssueType;
  issueCount: number;
  recordId: string;
  columnId: string;
  expectedType?: PlatformStorageKernelDatabaseColumnType;
  actualType?: string;
  allowedValues?: string[];
  actualValue?: string;
}

export type PlatformStorageKernelDatabaseReadResultContractStatus = "serve_current_view" | "blocked_plan" | "partial_result";
export type PlatformStorageKernelDatabaseReadResultIssueType =
  | PlatformStorageKernelDatabaseReadPlanIssue["issueType"]
  | PlatformStorageKernelDatabaseReadPageIssueType
  | PlatformStorageKernelDatabaseReadRowIssueType
  | PlatformStorageKernelDatabaseReadCellIssueType;

export interface PlatformStorageKernelDatabaseReadResultIntegritySegment {
  status: PlatformStorageKernelDatabaseReadPlan["status"];
  issueCount: number;
}

export interface PlatformStorageKernelDatabaseReadResultIntegrityContract {
  issueCount: number;
  plan: PlatformStorageKernelDatabaseReadResultIntegritySegment;
  page: PlatformStorageKernelDatabaseReadResultIntegritySegment;
  row: PlatformStorageKernelDatabaseReadResultIntegritySegment;
  cell: PlatformStorageKernelDatabaseReadResultIntegritySegment;
  digest: string;
}

export interface PlatformStorageKernelDatabaseReadResultScopeContract {
  databaseId: PlatformStorageKernelDatabaseReadPlan["databaseId"];
  databaseVersion: PlatformStorageKernelDatabaseReadPlan["databaseVersion"];
  tableId: PlatformStorageKernelDatabaseTableId;
  recordId?: string;
  schemaId?: PlatformStorageKernelDatabaseReadPlan["schemaId"];
  schemaDigest?: string;
  requestedColumnIds: string[];
  availableColumnIds: string[];
  missingColumnIds: string[];
  duplicateColumnIds: string[];
  recordAccessMode: PlatformStorageKernelDatabaseReadPlan["recordAccessMode"];
  recordAccessIndexIds: PlatformStorageKernelDatabaseReadPlan["recordAccessIndexIds"];
  filters: PlatformStorageKernelDatabaseReadFilter[];
  missingFilterColumnIds: string[];
  filterIndexStatus: PlatformStorageKernelDatabaseReadPlan["filterIndexStatus"];
  filterIndexIds: PlatformStorageKernelDatabaseReadPlan["filterIndexIds"];
  readableColumnIds: string[];
  page: PlatformStorageKernelDatabaseReadPage;
  scannedRecordCount: number;
  matchedRecordCount: number;
  recordCount: number;
  rowCount: number;
  digest: string;
}

export interface PlatformStorageKernelDatabaseReadResultPlanningContract {
  decision: PlatformStorageKernelDatabaseReadPlanDecision;
  recommendedAction: PlatformStorageKernelDatabaseReadPlan["recommendedAction"];
  planDigest: PlatformStorageKernelDatabaseReadPlan["planDigest"];
  planContractDigest: PlatformStorageKernelDatabaseReadPlan["contract"]["digest"];
  scopeContractDigest: PlatformStorageKernelDatabaseReadPlan["contract"]["scope"]["digest"];
  governanceContractDigest: PlatformStorageKernelDatabaseReadPlan["contract"]["governance"]["digest"];
  actionContractDigest: PlatformStorageKernelDatabaseReadPlan["contract"]["recommendedAction"]["digest"];
  governanceStatus: PlatformStorageKernelDatabaseReadPlan["contract"]["governance"]["status"];
  governanceIssueTypes: PlatformStorageKernelDatabaseReadPlan["contract"]["governance"]["issueTypes"];
  actionIssueTypes: PlatformStorageKernelDatabaseReadPlan["contract"]["recommendedAction"]["issueTypes"];
  digest: string;
}

export interface PlatformStorageKernelDatabaseReadResultContract {
  status: PlatformStorageKernelDatabaseReadResultContractStatus;
  resultDigest: PlatformStorageKernelDatabaseReadResult["resultDigest"];
  planning: PlatformStorageKernelDatabaseReadResultPlanningContract;
  scope: PlatformStorageKernelDatabaseReadResultScopeContract;
  integrity: PlatformStorageKernelDatabaseReadResultIntegrityContract;
  issueTypes: PlatformStorageKernelDatabaseReadResultIssueType[];
  digest: string;
}

export interface PlatformStorageKernelDatabaseReadResult {
  id: `platform_storage_kernel.database.read_result.${string}`;
  kind: "platform_storage_kernel_database_read_result";
  status: PlatformStorageKernelDatabaseReadPlan["status"];
  issueCount: number;
  readContract: PlatformStorageKernelDatabaseReadResultContract;
  decision: PlatformStorageKernelDatabaseReadPlanDecision;
  plan: PlatformStorageKernelDatabaseReadPlan;
  tableId: PlatformStorageKernelDatabaseTableId;
  recordId?: string;
  readableColumnIds: string[];
  orderBy: PlatformStorageKernelDatabaseReadOrder[];
  page: PlatformStorageKernelDatabaseReadPage;
  columnCount: number;
  columns: PlatformStorageKernelDatabaseReadColumn[];
  resultDigest: string;
  scannedRecordCount: number;
  matchedRecordCount: number;
  recordCount: number;
  records: PlatformStorageKernelDatabaseRecord[];
  record?: PlatformStorageKernelDatabaseRecord;
  rowCount: number;
  rows: PlatformStorageKernelDatabaseReadRow[];
  row?: PlatformStorageKernelDatabaseReadRow;
  pageIntegrityStatus: "ready" | "partial";
  pageIssueCount: number;
  pageIssues: PlatformStorageKernelDatabaseReadPageIssue[];
  rowIntegrityStatus: "ready" | "partial";
  rowIssueCount: number;
  rowIssues: PlatformStorageKernelDatabaseReadRowIssue[];
  cellIntegrityStatus: "ready" | "partial";
  cellIssueCount: number;
  cellIssues: PlatformStorageKernelDatabaseReadCellIssue[];
}

export function platformStorageKernelDatabaseReadResult(
  input: PlatformStorageKernelDatabaseReadResultInput
): PlatformStorageKernelDatabaseReadResult {
  const plan = platformStorageKernelDatabaseReadPlan(input);
  const records = plan.decision === "allow"
    ? platformStorageKernelDatabaseReadResultRecords(input, plan)
    : [];
  const orderBy = platformStorageKernelDatabaseReadResultOrder(plan);
  const columns = platformStorageKernelDatabaseReadResultColumns(input, plan);
  const filterColumns = platformStorageKernelDatabaseReadResultFilterColumns(input, plan);
  const filteredRecords = platformStorageKernelDatabaseReadResultFilteredRecords(records, plan.filters, filterColumns);
  const orderedRecords = platformStorageKernelDatabaseReadResultOrderedRecords(filteredRecords, orderBy);
  const pageIssues = plan.decision === "allow"
    ? platformStorageKernelDatabaseReadResultPageIssues(input, orderedRecords, plan.primaryKey)
    : [];
  const page = platformStorageKernelDatabaseReadResultPage(input, orderedRecords, plan.primaryKey);
  const pageRecords = pageIssues.length
    ? []
    : platformStorageKernelDatabaseReadResultPageRecords(input, orderedRecords, plan.primaryKey);
  const record = input.recordId !== undefined ? pageRecords.find((candidate, index) =>
    platformStorageKernelDatabaseReadRowId(candidate, index, plan.primaryKey) === input.recordId
  ) : undefined;
  const rowIssues = plan.decision === "allow"
    ? platformStorageKernelDatabaseReadResultRowIssues(input, orderedRecords, plan.primaryKey, records)
    : [];
  const rows = platformStorageKernelDatabaseReadResultRows(pageRecords, plan.readableColumnIds, plan.primaryKey);
  const row = input.recordId !== undefined ? rows.find((candidate) => candidate.recordId === input.recordId) : undefined;
  const cellIssues = platformStorageKernelDatabaseReadResultCellIssues(rows, columns);
  const pageIssueCount = pageIssues.reduce((total, issue) => total + issue.issueCount, 0);
  const pageIntegrityStatus = pageIssues.length ? "partial" : "ready";
  const rowIssueCount = rowIssues.reduce((total, issue) => total + issue.issueCount, 0);
  const rowIntegrityStatus = rowIssueCount ? "partial" : "ready";
  const cellIssueCount = cellIssues.reduce((total, issue) => total + issue.issueCount, 0);
  const cellIntegrityStatus = cellIssueCount ? "partial" : "ready";
  const issueCount = plan.issueCount + pageIssueCount + rowIssueCount + cellIssueCount;
  const resultDigest = platformStorageKernelDatabaseReadResultDigest(
    plan,
    page,
    rows,
    pageIssues,
    rowIssues,
    rowIntegrityStatus,
    cellIntegrityStatus,
    cellIssues
  );
  const readContract = platformStorageKernelDatabaseReadResultContract({
    plan,
    issueCount,
    resultDigest,
    pageIssues,
    rowIssues,
    cellIssues,
    page,
    scannedRecordCount: records.length,
    matchedRecordCount: filteredRecords.length,
    recordCount: pageRecords.length,
    rowCount: rows.length,
    pageIntegrityStatus,
    rowIntegrityStatus,
    cellIntegrityStatus
  });
  return {
    id: platformStorageKernelDatabaseReadResultId(plan),
    kind: "platform_storage_kernel_database_read_result",
    status: issueCount > 0 ? "partial" : "ready",
    issueCount,
    readContract,
    decision: plan.decision,
    plan,
    tableId: input.tableId,
    ...(input.recordId !== undefined ? { recordId: input.recordId } : {}),
    readableColumnIds: [...plan.readableColumnIds],
    orderBy,
    page,
    columnCount: columns.length,
    columns,
    resultDigest,
    scannedRecordCount: records.length,
    matchedRecordCount: filteredRecords.length,
    recordCount: pageRecords.length,
    records: pageRecords,
    ...(record ? { record } : {}),
    rowCount: rows.length,
    rows,
    ...(row ? { row } : {}),
    pageIntegrityStatus,
    pageIssueCount,
    pageIssues,
    rowIntegrityStatus,
    rowIssueCount,
    rowIssues,
    cellIntegrityStatus,
    cellIssueCount,
    cellIssues
  };
}

function platformStorageKernelDatabaseReadResultContract(input: {
  plan: PlatformStorageKernelDatabaseReadPlan;
  issueCount: number;
  resultDigest: string;
  pageIssues: readonly PlatformStorageKernelDatabaseReadPageIssue[];
  rowIssues: readonly PlatformStorageKernelDatabaseReadRowIssue[];
  cellIssues: readonly PlatformStorageKernelDatabaseReadCellIssue[];
  page: PlatformStorageKernelDatabaseReadPage;
  scannedRecordCount: number;
  matchedRecordCount: number;
  recordCount: number;
  rowCount: number;
  pageIntegrityStatus: PlatformStorageKernelDatabaseReadResult["pageIntegrityStatus"];
  rowIntegrityStatus: PlatformStorageKernelDatabaseReadResult["rowIntegrityStatus"];
  cellIntegrityStatus: PlatformStorageKernelDatabaseReadResult["cellIntegrityStatus"];
}): PlatformStorageKernelDatabaseReadResultContract {
  const status = input.plan.decision === "block"
    ? "blocked_plan"
    : input.issueCount > 0 ? "partial_result" : "serve_current_view";
  const issueTypes = [...new Set<PlatformStorageKernelDatabaseReadResultIssueType>([
    ...input.plan.issues.map((issue) => issue.issueType),
    ...input.pageIssues.map((issue) => issue.issueType),
    ...input.rowIssues.map((issue) => issue.issueType),
    ...input.cellIssues.map((issue) => issue.issueType)
  ])];
  const planning = platformStorageKernelDatabaseReadResultPlanningContract({
    decision: input.plan.decision,
    recommendedAction: input.plan.recommendedAction,
    planDigest: input.plan.planDigest,
    planContractDigest: input.plan.contract.digest,
    scopeContractDigest: input.plan.contract.scope.digest,
    governanceContractDigest: input.plan.contract.governance.digest,
    actionContractDigest: input.plan.contract.recommendedAction.digest,
    governanceStatus: input.plan.contract.governance.status,
    governanceIssueTypes: [...input.plan.contract.governance.issueTypes],
    actionIssueTypes: [...input.plan.contract.recommendedAction.issueTypes]
  });
  const scope = platformStorageKernelDatabaseReadResultScopeContract({
    databaseId: input.plan.databaseId,
    databaseVersion: input.plan.databaseVersion,
    tableId: input.plan.tableId,
    ...(input.plan.recordId !== undefined ? { recordId: input.plan.recordId } : {}),
    ...(input.plan.schemaId ? { schemaId: input.plan.schemaId } : {}),
    ...(input.plan.schemaDigest ? { schemaDigest: input.plan.schemaDigest } : {}),
    requestedColumnIds: [...input.plan.requestedColumnIds],
    availableColumnIds: [...input.plan.availableColumnIds],
    missingColumnIds: [...input.plan.missingColumnIds],
    duplicateColumnIds: [...input.plan.duplicateColumnIds],
    recordAccessMode: input.plan.recordAccessMode,
    recordAccessIndexIds: [...input.plan.recordAccessIndexIds],
    filters: input.plan.filters.map((filter) => ({ ...filter })),
    missingFilterColumnIds: [...input.plan.missingFilterColumnIds],
    filterIndexStatus: input.plan.filterIndexStatus,
    filterIndexIds: [...input.plan.filterIndexIds],
    readableColumnIds: [...input.plan.readableColumnIds],
    page: { ...input.page },
    scannedRecordCount: input.scannedRecordCount,
    matchedRecordCount: input.matchedRecordCount,
    recordCount: input.recordCount,
    rowCount: input.rowCount
  });
  const integrity = platformStorageKernelDatabaseReadResultIntegrityContract({
    issueCount: input.issueCount,
    plan: {
      status: input.plan.status,
      issueCount: input.plan.issueCount
    },
    page: {
      status: input.pageIntegrityStatus,
      issueCount: input.pageIssues.reduce((total, issue) => total + issue.issueCount, 0)
    },
    row: {
      status: input.rowIntegrityStatus,
      issueCount: input.rowIssues.reduce((total, issue) => total + issue.issueCount, 0)
    },
    cell: {
      status: input.cellIntegrityStatus,
      issueCount: input.cellIssues.reduce((total, issue) => total + issue.issueCount, 0)
    }
  });
  return {
    status,
    resultDigest: input.resultDigest,
    planning,
    scope,
    integrity,
    issueTypes,
    digest: [
      "platform_storage_kernel.database.read_contract",
      input.plan.contract.digest,
      input.resultDigest,
      planning.digest,
      scope.digest,
      status,
      issueTypes.join(",") || "none",
      integrity.digest
    ].join("|")
  };
}

function platformStorageKernelDatabaseReadResultPlanningContract(
  planning: Omit<PlatformStorageKernelDatabaseReadResultPlanningContract, "digest">
): PlatformStorageKernelDatabaseReadResultPlanningContract {
  return {
    ...planning,
    digest: platformStorageKernelDatabaseReadResultPlanningDigest(planning)
  };
}

function platformStorageKernelDatabaseReadResultScopeContract(
  scope: Omit<PlatformStorageKernelDatabaseReadResultScopeContract, "digest">
): PlatformStorageKernelDatabaseReadResultScopeContract {
  return {
    ...scope,
    digest: platformStorageKernelDatabaseReadResultScopeDigest(scope)
  };
}

function platformStorageKernelDatabaseReadResultPlanningDigest(
  planning: Omit<PlatformStorageKernelDatabaseReadResultPlanningContract, "digest">
): string {
  return [
    `decision:${planning.decision}`,
    `action:${planning.recommendedAction}`,
    `plan:${planning.planDigest}`,
    `contract:${planning.planContractDigest}`,
    `scope_contract:${planning.scopeContractDigest}`,
    `governance_contract:${planning.governanceContractDigest}`,
    `action_contract:${planning.actionContractDigest}`,
    `governance:${planning.governanceStatus}:${planning.governanceIssueTypes.join(",") || "none"}`,
    `action_issues:${planning.actionIssueTypes.join(",") || "none"}`
  ].join("|");
}

function platformStorageKernelDatabaseReadResultIntegrityContract(
  integrity: Omit<PlatformStorageKernelDatabaseReadResultIntegrityContract, "digest">
): PlatformStorageKernelDatabaseReadResultIntegrityContract {
  return {
    ...integrity,
    digest: platformStorageKernelDatabaseReadResultIntegrityDigest(integrity)
  };
}

function platformStorageKernelDatabaseReadResultScopeDigest(
  scope: Omit<PlatformStorageKernelDatabaseReadResultScopeContract, "digest">
): string {
  return [
    `database:${scope.databaseId}:${scope.databaseVersion}`,
    `table:${scope.tableId}`,
    `record:${scope.recordId ?? "table"}`,
    `schema:${scope.schemaId ?? "no_schema"}:${scope.schemaDigest ?? "no_schema_digest"}`,
    `requested:${scope.requestedColumnIds.join(",") || "none"}`,
    `available:${scope.availableColumnIds.join(",") || "none"}`,
    `missing:${scope.missingColumnIds.join(",") || "none"}`,
    `duplicate:${scope.duplicateColumnIds.join(",") || "none"}`,
    `record_access:${scope.recordAccessMode}:${scope.recordAccessIndexIds.join(",") || "none"}`,
    `filters:${platformStorageKernelDatabaseReadFilterDigest(scope.filters)}`,
    `missing_filters:${scope.missingFilterColumnIds.join(",") || "none"}`,
    `filter_index:${scope.filterIndexStatus}:${scope.filterIndexIds.join(",") || "none"}`,
    `readable:${scope.readableColumnIds.join(",") || "none"}`,
    `page:${platformStorageKernelDatabaseReadResultPageDigest(scope.page)}`,
    `scanned:${scope.scannedRecordCount}`,
    `matched:${scope.matchedRecordCount}`,
    `records:${scope.recordCount}`,
    `rows:${scope.rowCount}`
  ].join("|");
}

function platformStorageKernelDatabaseReadResultFilteredRecords(
  records: readonly PlatformStorageKernelDatabaseRecord[],
  filters: readonly PlatformStorageKernelDatabaseReadFilter[],
  columns: readonly PlatformStorageKernelDatabaseReadColumn[]
): PlatformStorageKernelDatabaseRecord[] {
  if (!filters.length) return [...records];
  return records.filter((record) => filters.every((filter) =>
    platformStorageKernelDatabaseReadResultFilterMatches(record, filter, columns)
  ));
}

function platformStorageKernelDatabaseReadResultFilterMatches(
  record: PlatformStorageKernelDatabaseRecord,
  filter: PlatformStorageKernelDatabaseReadFilter,
  columns: readonly PlatformStorageKernelDatabaseReadColumn[]
): boolean {
  const column = columns.find((candidate) => candidate.id === filter.columnId);
  if (!column || filter.operator !== "equals") return false;
  const value = (record as Record<string, unknown>)[filter.columnId];
  if (!platformStorageKernelDatabaseReadResultValueMatchesColumn(column, value)) return false;
  if (column.type === "enum" && column.allowedValues?.length && !column.allowedValues.includes(value as string)) {
    return false;
  }
  return value === filter.value;
}

function platformStorageKernelDatabaseReadResultIntegrityDigest(
  integrity: Omit<PlatformStorageKernelDatabaseReadResultIntegrityContract, "digest">
): string {
  return [
    `issues:${integrity.issueCount}`,
    `plan:${integrity.plan.status}:${integrity.plan.issueCount}`,
    `page:${integrity.page.status}:${integrity.page.issueCount}`,
    `row:${integrity.row.status}:${integrity.row.issueCount}`,
    `cell:${integrity.cell.status}:${integrity.cell.issueCount}`
  ].join(",");
}

function platformStorageKernelDatabaseReadResultRecords(
  input: PlatformStorageKernelDatabaseReadResultInput,
  plan: PlatformStorageKernelDatabaseReadPlan
): PlatformStorageKernelDatabaseRecord[] {
  const pointLookupRecordId = platformStorageKernelDatabaseReadResultPointLookupRecordId(input, plan);
  const systemRecords = platformStorageKernelDatabaseSystemTableRecords(input);
  if (systemRecords) {
    const table = platformStorageKernelDatabaseTable(input);
    return pointLookupRecordId !== undefined ? systemRecords.filter((record, index) =>
      platformStorageKernelDatabaseReadRowId(record, index, table?.primaryKey) === pointLookupRecordId
    ) : [...systemRecords];
  }
  if (pointLookupRecordId !== undefined) {
    const record = platformStorageKernelDatabaseRecord({
      ...input,
      recordId: pointLookupRecordId
    } as PlatformStorageKernelDatabaseRecordLookupInput);
    return record ? [record] : [];
  }
  return platformStorageKernelDatabaseTableRecords(input);
}

function platformStorageKernelDatabaseReadResultPointLookupRecordId(
  input: PlatformStorageKernelDatabaseReadResultInput,
  plan: PlatformStorageKernelDatabaseReadPlan
): string | undefined {
  if (input.recordId !== undefined) return input.recordId;
  if (plan.recordAccessMode !== "point_lookup" || !plan.primaryKey) return undefined;
  return plan.filters.find((filter) =>
    filter.columnId === plan.primaryKey && filter.operator === "equals"
  )?.value;
}

function platformStorageKernelDatabaseReadResultOrder(
  plan: PlatformStorageKernelDatabaseReadPlan
): PlatformStorageKernelDatabaseReadOrder[] {
  return plan.decision === "allow" && plan.primaryKey
    ? [{ columnId: plan.primaryKey, direction: "asc", unique: true }]
    : [];
}

function platformStorageKernelDatabaseReadResultOrderedRecords(
  records: readonly PlatformStorageKernelDatabaseRecord[],
  orderBy: readonly PlatformStorageKernelDatabaseReadOrder[]
): PlatformStorageKernelDatabaseRecord[] {
  const [order] = orderBy;
  if (!order) return [...records];
  return [...records].sort((left, right) =>
    platformStorageKernelDatabaseReadResultOrderValue(left, order.columnId)
      .localeCompare(platformStorageKernelDatabaseReadResultOrderValue(right, order.columnId))
  );
}

function platformStorageKernelDatabaseReadResultOrderValue(
  record: PlatformStorageKernelDatabaseRecord,
  columnId: string
): string {
  return String(
    (record as Record<string, unknown>)[columnId] ??
    (record as { recordId?: string }).recordId ??
    ("issueId" in record ? record.issueId : "")
  );
}

function platformStorageKernelDatabaseReadResultPage(
  input: PlatformStorageKernelDatabaseReadResultInput,
  records: readonly PlatformStorageKernelDatabaseRecord[],
  primaryKey?: PlatformStorageKernelDatabasePrimaryKey
): PlatformStorageKernelDatabaseReadPage {
  const limit = platformStorageKernelDatabaseReadResultLimit(input.limit);
  const start = platformStorageKernelDatabaseReadResultPageStart(input, records, primaryKey);
  const pageRecords = platformStorageKernelDatabaseReadResultPageRecords(input, records, primaryKey);
  const nextAfterRecordId = limit && pageRecords.length && records.length > start + pageRecords.length
    ? platformStorageKernelDatabaseReadRowId(pageRecords[pageRecords.length - 1], start + pageRecords.length - 1, primaryKey)
    : undefined;
  return {
    ...(limit ? { limit } : {}),
    ...(input.afterRecordId ? { afterRecordId: input.afterRecordId } : {}),
    nextAfterRecordId: nextAfterRecordId ?? null
  };
}

function platformStorageKernelDatabaseReadResultPageRecords(
  input: PlatformStorageKernelDatabaseReadResultInput,
  records: readonly PlatformStorageKernelDatabaseRecord[],
  primaryKey?: PlatformStorageKernelDatabasePrimaryKey
): PlatformStorageKernelDatabaseRecord[] {
  const start = platformStorageKernelDatabaseReadResultPageStart(input, records, primaryKey);
  const limit = platformStorageKernelDatabaseReadResultLimit(input.limit);
  return records.slice(start, limit ? start + limit : undefined);
}

function platformStorageKernelDatabaseReadResultPageStart(
  input: PlatformStorageKernelDatabaseReadResultInput,
  records: readonly PlatformStorageKernelDatabaseRecord[],
  primaryKey?: PlatformStorageKernelDatabasePrimaryKey
): number {
  if (!input.afterRecordId) return 0;
  const index = records.findIndex((record, recordIndex) =>
    platformStorageKernelDatabaseReadRowId(record, recordIndex, primaryKey) === input.afterRecordId
  );
  return index >= 0 ? index + 1 : records.length;
}

function platformStorageKernelDatabaseReadResultLimit(limit: number | undefined): number | undefined {
  return typeof limit === "number" && Number.isInteger(limit) && limit > 0 ? limit : undefined;
}

function platformStorageKernelDatabaseReadResultPageIssues(
  input: PlatformStorageKernelDatabaseReadResultInput,
  records: readonly PlatformStorageKernelDatabaseRecord[],
  primaryKey?: PlatformStorageKernelDatabasePrimaryKey
): PlatformStorageKernelDatabaseReadPageIssue[] {
  return [
    ...(input.recordId !== undefined && (input.limit !== undefined || input.afterRecordId) ? [{
      issueType: "point_read_paging_conflict" as const,
      issueCount: 1,
      ...(input.limit !== undefined ? { limit: input.limit } : {}),
      ...(input.afterRecordId ? { afterRecordId: input.afterRecordId } : {}),
      availableRecordCount: records.length
    }] : []),
    ...(input.limit !== undefined && !platformStorageKernelDatabaseReadResultLimit(input.limit) ? [{
      issueType: "invalid_limit" as const,
      issueCount: 1,
      limit: input.limit,
      availableRecordCount: records.length
    }] : []),
    ...(input.afterRecordId && !platformStorageKernelDatabaseReadResultPageHasRecord(input.afterRecordId, records, primaryKey) ? [{
      issueType: "missing_after_record" as const,
      issueCount: 1,
      afterRecordId: input.afterRecordId,
      availableRecordCount: records.length
    }] : [])
  ];
}

function platformStorageKernelDatabaseReadResultPageHasRecord(
  recordId: string,
  records: readonly PlatformStorageKernelDatabaseRecord[],
  primaryKey?: PlatformStorageKernelDatabasePrimaryKey
): boolean {
  return records.some((record, index) =>
    platformStorageKernelDatabaseReadRowId(record, index, primaryKey) === recordId
  );
}

function platformStorageKernelDatabaseReadResultColumns(
  input: PlatformStorageKernelDatabaseReadResultInput,
  plan: PlatformStorageKernelDatabaseReadPlan
): PlatformStorageKernelDatabaseReadColumn[] {
  const table = platformStorageKernelDatabaseTable(input);
  if (!table || plan.decision !== "allow") return [];
  return plan.readableColumnIds.flatMap((columnId) => {
    const column = table.columnIndex[columnId];
    return column ? [{
      ...column,
      primaryKey: column.id === table.primaryKey
    }] : [];
  });
}

function platformStorageKernelDatabaseReadResultFilterColumns(
  input: PlatformStorageKernelDatabaseReadResultInput,
  plan: PlatformStorageKernelDatabaseReadPlan
): PlatformStorageKernelDatabaseReadColumn[] {
  const table = platformStorageKernelDatabaseTable(input);
  if (!table || plan.decision !== "allow") return [];
  return plan.filterColumnIds.flatMap((columnId) => {
    const column = table.columnIndex[columnId];
    return column ? [{
      ...column,
      primaryKey: column.id === table.primaryKey
    }] : [];
  });
}

function platformStorageKernelDatabaseReadResultRows(
  records: readonly PlatformStorageKernelDatabaseRecord[],
  readableColumnIds: readonly string[],
  primaryKey?: PlatformStorageKernelDatabasePrimaryKey
): PlatformStorageKernelDatabaseReadRow[] {
  return records.map((record, index) => ({
    recordId: platformStorageKernelDatabaseReadRowId(record, index, primaryKey),
    values: Object.fromEntries(readableColumnIds.map((columnId) => [
      columnId,
      (record as Record<string, unknown>)[columnId]
    ]))
  }));
}

function platformStorageKernelDatabaseReadResultRowIssues(
  input: PlatformStorageKernelDatabaseReadResultInput,
  records: readonly PlatformStorageKernelDatabaseRecord[],
  primaryKey?: PlatformStorageKernelDatabasePrimaryKey,
  pointReadRecords: readonly PlatformStorageKernelDatabaseRecord[] = records
): PlatformStorageKernelDatabaseReadRowIssue[] {
  if (!primaryKey) return [];
  const counts = new Map<string, number>();
  for (const [index, record] of records.entries()) {
    const recordId = platformStorageKernelDatabaseReadRowId(record, index, primaryKey);
    counts.set(recordId, (counts.get(recordId) ?? 0) + 1);
  }
  const pointReadCounts = new Map<string, number>();
  for (const [index, record] of pointReadRecords.entries()) {
    const recordId = platformStorageKernelDatabaseReadRowId(record, index, primaryKey);
    pointReadCounts.set(recordId, (pointReadCounts.get(recordId) ?? 0) + 1);
  }
  return [
    ...(input.recordId !== undefined && !pointReadCounts.has(input.recordId) ? [{
      issueType: "missing_record" as const,
      issueCount: 1,
      recordId: input.recordId,
      primaryKey,
      occurrenceCount: 0
    }] : []),
    ...[...counts.entries()].flatMap(([recordId, occurrenceCount]) =>
      occurrenceCount > 1 ? [{
        issueType: "duplicate_primary_key" as const,
        issueCount: occurrenceCount - 1,
        recordId,
        primaryKey,
        occurrenceCount
      }] : []
    )
  ];
}

function platformStorageKernelDatabaseReadResultCellIssues(
  rows: readonly PlatformStorageKernelDatabaseReadRow[],
  columns: readonly PlatformStorageKernelDatabaseReadColumn[]
): PlatformStorageKernelDatabaseReadCellIssue[] {
  return rows.flatMap((row) =>
    columns.flatMap((column) => platformStorageKernelDatabaseReadResultCellIssue(row, column))
  );
}

function platformStorageKernelDatabaseReadResultCellIssue(
  row: PlatformStorageKernelDatabaseReadRow,
  column: PlatformStorageKernelDatabaseReadColumn
): PlatformStorageKernelDatabaseReadCellIssue[] {
  const value = row.values[column.id];
  if (value === undefined) {
    return column.required ? [{
      issueType: "missing_required_value",
      issueCount: 1,
      recordId: row.recordId,
      columnId: column.id
    }] : [];
  }
  if (column.type === "enum" && typeof value === "string" && column.allowedValues?.length &&
    !column.allowedValues.includes(value)) {
    return [{
      issueType: "invalid_enum_value",
      issueCount: 1,
      recordId: row.recordId,
      columnId: column.id,
      expectedType: column.type,
      actualType: "string",
      allowedValues: [...column.allowedValues],
      actualValue: value
    }];
  }
  return platformStorageKernelDatabaseReadResultValueMatchesColumn(column, value) ? [] : [{
    issueType: "invalid_column_type",
    issueCount: 1,
    recordId: row.recordId,
    columnId: column.id,
    expectedType: column.type,
    actualType: platformStorageKernelDatabaseReadResultValueType(value)
  }];
}

function platformStorageKernelDatabaseReadResultValueMatchesColumn(
  column: PlatformStorageKernelDatabaseReadColumn,
  value: unknown
): boolean {
  if (column.type === "json") {
    return platformStorageKernelDatabaseReadResultIsJsonValue(value);
  }
  return typeof value === "string";
}

function platformStorageKernelDatabaseReadResultIsJsonValue(value: unknown): boolean {
  if (value === null) return true;
  if (["string", "number", "boolean"].includes(typeof value)) return true;
  if (Array.isArray(value)) return value.every(platformStorageKernelDatabaseReadResultIsJsonValue);
  if (typeof value !== "object") return false;
  return Object.values(value as Record<string, unknown>).every(platformStorageKernelDatabaseReadResultIsJsonValue);
}

function platformStorageKernelDatabaseReadResultValueType(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
}

function platformStorageKernelDatabaseReadRowId(
  record: PlatformStorageKernelDatabaseRecord,
  index: number,
  primaryKey?: string
): string {
  const value = primaryKey ? (record as Record<string, unknown>)[primaryKey] : undefined;
  return String(value ?? (record as { recordId?: string }).recordId ?? ("issueId" in record ? record.issueId : `row-${index}`));
}

function platformStorageKernelDatabaseReadResultDigest(
  plan: PlatformStorageKernelDatabaseReadPlan,
  page: PlatformStorageKernelDatabaseReadPage,
  rows: readonly PlatformStorageKernelDatabaseReadRow[],
  pageIssues: readonly PlatformStorageKernelDatabaseReadPageIssue[],
  rowIssues: readonly PlatformStorageKernelDatabaseReadRowIssue[],
  rowIntegrityStatus: PlatformStorageKernelDatabaseReadResult["rowIntegrityStatus"],
  cellIntegrityStatus: PlatformStorageKernelDatabaseReadResult["cellIntegrityStatus"],
  cellIssues: readonly PlatformStorageKernelDatabaseReadCellIssue[]
): string {
  return [
    "platform_storage_kernel.database.read_result",
    plan.contract.digest,
    plan.databaseId,
    plan.databaseVersion,
    plan.tableId,
    plan.schemaDigest ?? "no_schema",
    plan.readableColumnIds.join(",") || "no_columns",
    platformStorageKernelDatabaseReadResultPageDigest(page),
    `page_integrity:${pageIssues.reduce((total, issue) => total + issue.issueCount, 0)}:${platformStorageKernelDatabaseReadResultPageIssueDigest(pageIssues)}`,
    `row_integrity:${rowIntegrityStatus}:${rowIssues.reduce((total, issue) => total + issue.issueCount, 0)}:${platformStorageKernelDatabaseReadResultRowIssueDigest(rowIssues)}`,
    `cell_integrity:${cellIntegrityStatus}:${cellIssues.reduce((total, issue) => total + issue.issueCount, 0)}:${platformStorageKernelDatabaseReadResultCellIssueDigest(cellIssues)}`,
    rows.length,
    rows.length ? rows.map((row) =>
      `${platformStorageKernelDatabaseReadResultDigestValue(row.recordId)}:${platformStorageKernelDatabaseReadResultValueFingerprint(row.values)}`
    ).join(";") : "empty"
  ].join("|");
}

function platformStorageKernelDatabaseReadResultRowIssueDigest(
  rowIssues: readonly PlatformStorageKernelDatabaseReadRowIssue[]
): string {
  return rowIssues.length ? rowIssues.map((issue) =>
    `${issue.issueType}:${issue.issueCount}:${platformStorageKernelDatabaseReadResultDigestValue(issue.recordId)}:${platformStorageKernelDatabaseReadResultDigestValue(issue.primaryKey)}:${issue.occurrenceCount}`
  ).join(";") : "none";
}

function platformStorageKernelDatabaseReadResultPageIssueDigest(
  pageIssues: readonly PlatformStorageKernelDatabaseReadPageIssue[]
): string {
  return pageIssues.length ? pageIssues.map((issue) =>
    `${issue.issueType}:${issue.issueCount}:${issue.limit ?? "no_limit"}:${platformStorageKernelDatabaseReadResultOptionalDigestValue(issue.afterRecordId, "no_after_record")}:${issue.availableRecordCount}`
  ).join(";") : "none";
}

function platformStorageKernelDatabaseReadResultCellIssueDigest(
  cellIssues: readonly PlatformStorageKernelDatabaseReadCellIssue[]
): string {
  return cellIssues.length ? cellIssues.map((issue) =>
    `${issue.issueType}:${issue.issueCount}:${platformStorageKernelDatabaseReadResultDigestValue(issue.recordId)}:${platformStorageKernelDatabaseReadResultDigestValue(issue.columnId)}:${platformStorageKernelDatabaseReadResultOptionalDigestValue(issue.expectedType, "no_expected_type")}:${platformStorageKernelDatabaseReadResultOptionalDigestValue(issue.actualType, "no_actual_type")}:${issue.allowedValues ? platformStorageKernelDatabaseReadResultDigestValue(issue.allowedValues) : "no_allowed_values"}:${platformStorageKernelDatabaseReadResultOptionalDigestValue(issue.actualValue, "no_actual_value")}`
  ).join(";") : "none";
}

function platformStorageKernelDatabaseReadResultPageDigest(
  page: PlatformStorageKernelDatabaseReadPage
): string {
  return [
    `after:${platformStorageKernelDatabaseReadResultOptionalDigestValue(page.afterRecordId, "root")}`,
    `limit:${page.limit ?? "all"}`,
    `next:${platformStorageKernelDatabaseReadResultOptionalDigestValue(page.nextAfterRecordId, "none")}`
  ].join(",");
}

function platformStorageKernelDatabaseReadResultDigestValue(value: unknown): string {
  return JSON.stringify(value);
}

function platformStorageKernelDatabaseReadResultOptionalDigestValue(value: unknown, missing: string): string {
  return value === undefined || value === null ? missing : platformStorageKernelDatabaseReadResultDigestValue(value);
}

function platformStorageKernelDatabaseReadResultValueFingerprint(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(platformStorageKernelDatabaseReadResultValueFingerprint).join(",")}]`;
  }
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).sort().map((key) =>
      `${key}:${platformStorageKernelDatabaseReadResultValueFingerprint(record[key])}`
    ).join(",")}}`;
  }
  return platformStorageKernelDatabaseReadResultDigestValue(value);
}

function platformStorageKernelDatabaseReadResultId(
  plan: PlatformStorageKernelDatabaseReadPlan
): PlatformStorageKernelDatabaseReadResult["id"] {
  return plan.id.replace(
    "platform_storage_kernel.database.read_plan",
    "platform_storage_kernel.database.read_result"
  ) as PlatformStorageKernelDatabaseReadResult["id"];
}

function platformStorageKernelDatabaseSystemTableRecords(
  input: PlatformStorageKernelDatabaseReadResultInput
): PlatformStorageKernelSystemTableRecord[] | undefined {
  const systemTableRecords = input.catalog?.systemTableRecords ??
    platformStorageKernelCatalogReadModel(input.catalogInput).systemTableRecords;
  return systemTableRecords[input.tableId as PlatformStorageKernelSystemTableId];
}
