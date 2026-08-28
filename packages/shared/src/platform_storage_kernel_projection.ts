import type { PlatformKernelCatalogCoverageStatus } from "./platform_kernel_catalog.js";
import type {
  PlatformStorageKernelCapability,
  PlatformStorageKernelMember,
  PlatformStorageKernelProvider
} from "./platform_storage_kernel_core.js";
import type {
  PlatformStorageKernelPrimitiveTable,
  PlatformStorageKernelPrimitiveTableId
} from "./platform_storage_kernel_catalog_contract.js";

export type PlatformStorageKernelProjectionMember = PlatformStorageKernelMember;

export interface PlatformStorageKernelPrimitiveProjectionRecord {
  tableId?: string;
  recordId?: string;
  member?: PlatformStorageKernelProjectionMember;
  provider?: PlatformStorageKernelProvider;
  payload?: unknown;
}

export interface PlatformStorageKernelPrimitiveProjectionRecordInput<TPayload extends { tableId?: string; recordId?: string }> {
  member: PlatformStorageKernelProjectionMember;
  provider: PlatformStorageKernelProvider;
  payload: TPayload;
}

export type PlatformStorageKernelPrimitiveProjectionRecordMap = Partial<
  Record<PlatformStorageKernelCapability, readonly PlatformStorageKernelPrimitiveProjectionRecord[]>
>;
export type PlatformStorageKernelPrimitiveProjectionIssueType =
  | "missing_table_id"
  | "mismatched_table_id"
  | "missing_record_id"
  | "missing_member"
  | "missing_provider"
  | "missing_payload"
  | "invalid_member"
  | "invalid_provider"
  | "invalid_provider_member"
  | "duplicate_record_id";

export interface PlatformStorageKernelPrimitiveProjectionIssue {
  issueId: string;
  primitive: PlatformStorageKernelCapability;
  tableId: PlatformStorageKernelPrimitiveTableId;
  issueType: PlatformStorageKernelPrimitiveProjectionIssueType;
  recordId?: string;
  actualTableId?: string;
  member?: PlatformStorageKernelProjectionMember;
  provider?: PlatformStorageKernelProvider;
}

export interface PlatformStorageKernelPrimitiveProjectionTableAudit {
  primitive: PlatformStorageKernelCapability;
  tableId: PlatformStorageKernelPrimitiveTableId;
  status: PlatformKernelCatalogCoverageStatus;
  recordCount: number;
  recordIndexCount: number;
  recordIndex: Record<string, PlatformStorageKernelPrimitiveProjectionRecord>;
  issueCount: number;
  missingTableIdCount: number;
  mismatchedTableIdCount: number;
  missingRecordIdCount: number;
  missingMemberCount: number;
  missingProviderCount: number;
  missingPayloadCount: number;
  invalidMemberCount: number;
  invalidProviderCount: number;
  invalidProviderMemberCount: number;
  duplicateRecordIdCount: number;
  duplicateRecordIds: string[];
  issues: PlatformStorageKernelPrimitiveProjectionIssue[];
}

export interface PlatformStorageKernelPrimitiveProjectionAudit {
  status: PlatformKernelCatalogCoverageStatus;
  tableCount: number;
  recordCount: number;
  recordIndexCount: number;
  issueCount: number;
  missingTableIdCount: number;
  mismatchedTableIdCount: number;
  missingRecordIdCount: number;
  missingMemberCount: number;
  missingProviderCount: number;
  missingPayloadCount: number;
  invalidMemberCount: number;
  invalidProviderCount: number;
  invalidProviderMemberCount: number;
  duplicateRecordIdCount: number;
  issues: PlatformStorageKernelPrimitiveProjectionIssue[];
  issueIndexCount: number;
  issueIndex: Record<string, PlatformStorageKernelPrimitiveProjectionIssue>;
  tables: PlatformStorageKernelPrimitiveProjectionTableAudit[];
}

export function platformStorageKernelPrimitiveProjectionAuditFromTables(
  primitiveTables: readonly PlatformStorageKernelPrimitiveTable[],
  records: PlatformStorageKernelPrimitiveProjectionRecordMap = {}
): PlatformStorageKernelPrimitiveProjectionAudit {
  const tables = primitiveTables.map((table) =>
    platformStorageKernelPrimitiveProjectionTableAudit(table, records[table.primitive] ?? [])
  );
  const totals = tables.reduce((accumulator, table) => ({
    recordCount: accumulator.recordCount + table.recordCount,
    recordIndexCount: accumulator.recordIndexCount + table.recordIndexCount,
    issueCount: accumulator.issueCount + table.issueCount,
    missingTableIdCount: accumulator.missingTableIdCount + table.missingTableIdCount,
    mismatchedTableIdCount: accumulator.mismatchedTableIdCount + table.mismatchedTableIdCount,
    missingRecordIdCount: accumulator.missingRecordIdCount + table.missingRecordIdCount,
    missingMemberCount: accumulator.missingMemberCount + table.missingMemberCount,
    missingProviderCount: accumulator.missingProviderCount + table.missingProviderCount,
    missingPayloadCount: accumulator.missingPayloadCount + table.missingPayloadCount,
    invalidMemberCount: accumulator.invalidMemberCount + table.invalidMemberCount,
    invalidProviderCount: accumulator.invalidProviderCount + table.invalidProviderCount,
    invalidProviderMemberCount: accumulator.invalidProviderMemberCount + table.invalidProviderMemberCount,
    duplicateRecordIdCount: accumulator.duplicateRecordIdCount + table.duplicateRecordIdCount,
    issues: [...accumulator.issues, ...table.issues]
  }), {
    recordCount: 0,
    recordIndexCount: 0,
    issueCount: 0,
    missingTableIdCount: 0,
    mismatchedTableIdCount: 0,
    missingRecordIdCount: 0,
    missingMemberCount: 0,
    missingProviderCount: 0,
    missingPayloadCount: 0,
    invalidMemberCount: 0,
    invalidProviderCount: 0,
    invalidProviderMemberCount: 0,
    duplicateRecordIdCount: 0,
    issues: [] as PlatformStorageKernelPrimitiveProjectionIssue[]
  });
  return {
    status: totals.issueCount ? "partial" : "ready",
    tableCount: tables.length,
    ...totals,
    issueIndexCount: totals.issues.length,
    issueIndex: platformStorageKernelPrimitiveProjectionIssueIndex(totals.issues),
    tables
  };
}

export function platformStorageKernelPrimitiveProjectionRecord<TPayload extends { tableId?: string; recordId?: string }>(
  input: PlatformStorageKernelPrimitiveProjectionRecordInput<TPayload>
): PlatformStorageKernelPrimitiveProjectionRecord {
  return {
    tableId: input.payload.tableId,
    recordId: input.payload.recordId,
    member: input.member,
    provider: input.provider,
    payload: input.payload
  };
}

function platformStorageKernelPrimitiveProjectionTableAudit(
  table: PlatformStorageKernelPrimitiveTable,
  records: readonly PlatformStorageKernelPrimitiveProjectionRecord[]
): PlatformStorageKernelPrimitiveProjectionTableAudit {
  const seenRecordIds = new Set<string>();
  const duplicateRecordIds = new Set<string>();
  const issues: PlatformStorageKernelPrimitiveProjectionIssue[] = [];
  let missingTableIdCount = 0;
  let mismatchedTableIdCount = 0;
  let missingRecordIdCount = 0;
  let missingMemberCount = 0;
  let missingProviderCount = 0;
  let missingPayloadCount = 0;
  let invalidMemberCount = 0;
  let invalidProviderCount = 0;
  let invalidProviderMemberCount = 0;

  for (const [index, record] of records.entries()) {
    if (!record.tableId) {
      missingTableIdCount += 1;
      issues.push(platformStorageKernelPrimitiveProjectionIssue(table, "missing_table_id", index, record));
    } else if (record.tableId !== table.id) {
      mismatchedTableIdCount += 1;
      issues.push(platformStorageKernelPrimitiveProjectionIssue(table, "mismatched_table_id", index, record));
    }
    if (!record.recordId) {
      missingRecordIdCount += 1;
      issues.push(platformStorageKernelPrimitiveProjectionIssue(table, "missing_record_id", index, record));
    } else if (seenRecordIds.has(record.recordId)) {
      duplicateRecordIds.add(record.recordId);
    } else {
      seenRecordIds.add(record.recordId);
    }
    if (!record.member) {
      missingMemberCount += 1;
      issues.push(platformStorageKernelPrimitiveProjectionIssue(table, "missing_member", index, record));
    } else if (!table.members.includes(record.member)) {
      invalidMemberCount += 1;
      issues.push(platformStorageKernelPrimitiveProjectionIssue(table, "invalid_member", index, record));
    }
    if (!record.provider) {
      missingProviderCount += 1;
      issues.push(platformStorageKernelPrimitiveProjectionIssue(table, "missing_provider", index, record));
    } else if (!table.providers.includes(record.provider)) {
      invalidProviderCount += 1;
      issues.push(platformStorageKernelPrimitiveProjectionIssue(table, "invalid_provider", index, record));
    } else if (record.member && table.providerMembers[record.provider] !== record.member) {
      invalidProviderMemberCount += 1;
      issues.push(platformStorageKernelPrimitiveProjectionIssue(table, "invalid_provider_member", index, record));
    }
    if (record.payload === undefined) {
      missingPayloadCount += 1;
      issues.push(platformStorageKernelPrimitiveProjectionIssue(table, "missing_payload", index, record));
    }
  }

  const duplicateRecordIdCount = duplicateRecordIds.size;
  for (const recordId of duplicateRecordIds) {
    issues.push(platformStorageKernelPrimitiveProjectionIssue(table, "duplicate_record_id", recordId));
  }
  const recordIndex = platformStorageKernelPrimitiveProjectionRecordIndex(records, duplicateRecordIds);
  const issueCount = missingTableIdCount + mismatchedTableIdCount + missingRecordIdCount +
    missingMemberCount + missingProviderCount + missingPayloadCount +
    invalidMemberCount + invalidProviderCount + invalidProviderMemberCount + duplicateRecordIdCount;
  return {
    primitive: table.primitive,
    tableId: table.id,
    status: issueCount ? "partial" : "ready",
    recordCount: records.length,
    recordIndexCount: Object.keys(recordIndex).length,
    recordIndex,
    issueCount,
    missingTableIdCount,
    mismatchedTableIdCount,
    missingRecordIdCount,
    missingMemberCount,
    missingProviderCount,
    missingPayloadCount,
    invalidMemberCount,
    invalidProviderCount,
    invalidProviderMemberCount,
    duplicateRecordIdCount,
    duplicateRecordIds: [...duplicateRecordIds],
    issues
  };
}

function platformStorageKernelPrimitiveProjectionRecordIndex(
  records: readonly PlatformStorageKernelPrimitiveProjectionRecord[],
  duplicateRecordIds: ReadonlySet<string>
): Record<string, PlatformStorageKernelPrimitiveProjectionRecord> {
  return Object.fromEntries(records
    .filter((record): record is PlatformStorageKernelPrimitiveProjectionRecord & { recordId: string } =>
      Boolean(record.recordId) && !duplicateRecordIds.has(record.recordId as string)
    )
    .map((record) => [record.recordId, record]));
}

function platformStorageKernelPrimitiveProjectionIssue(
  table: PlatformStorageKernelPrimitiveTable,
  issueType: PlatformStorageKernelPrimitiveProjectionIssueType,
  source: number | string,
  record?: PlatformStorageKernelPrimitiveProjectionRecord
): PlatformStorageKernelPrimitiveProjectionIssue {
  return {
    issueId: `${table.id}:${issueType}:${typeof source === "number" ? `record:${source + 1}` : source}`,
    primitive: table.primitive,
    tableId: table.id,
    issueType,
    ...(record?.tableId && record.tableId !== table.id ? { actualTableId: record.tableId } : {}),
    ...(record?.recordId ? { recordId: record.recordId } : typeof source === "string" ? { recordId: source } : {}),
    ...(record?.member ? { member: record.member } : {}),
    ...(record?.provider ? { provider: record.provider } : {})
  };
}

function platformStorageKernelPrimitiveProjectionIssueIndex(
  issues: readonly PlatformStorageKernelPrimitiveProjectionIssue[]
): Record<string, PlatformStorageKernelPrimitiveProjectionIssue> {
  return Object.fromEntries(issues.map((issue) => [issue.issueId, issue]));
}
