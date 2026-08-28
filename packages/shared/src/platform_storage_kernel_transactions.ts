import type {
  PlatformDatasetKernelProvider,
  PlatformDatasetKernelReadModel,
  PlatformDatasetKernelRowEvent,
  PlatformDatasetKernelTransaction
} from "./platform_dataset_kernel_core.js";
import type { PlatformKernelCatalogCoverageStatus } from "./platform_kernel_catalog.js";
import {
  PLATFORM_STORAGE_KERNEL_VERSION
} from "./platform_storage_kernel_core.js";
import type {
  PlatformStorageKernelCapability,
  PlatformStorageKernelMember,
  PlatformStorageKernelProvider
} from "./platform_storage_kernel_core.js";
import type {
  PlatformStorageKernelTransactionRollbackManifest
} from "./platform_storage_kernel_transaction_views.js";

export type PlatformStorageKernelTransactionSourcePrimitive =
  | "dataset_transaction"
  | "row_event";
export type PlatformStorageKernelTransactionId =
  `platform_storage_kernel.transaction.${PlatformStorageKernelMember}.${PlatformStorageKernelProvider}.${PlatformStorageKernelTransactionSourcePrimitive}.${string}`;
export type PlatformStorageKernelTransactionStatus =
  | "open"
  | "committed"
  | "aborted";
export type PlatformStorageKernelTransactionLedgerEntryId =
  `${PlatformStorageKernelTransactionId}.ledger.${number}`;
export type PlatformStorageKernelTransactionLedgerCheckpointId =
  "platform_storage_kernel.transaction_ledger_checkpoint";
export type PlatformStorageKernelTransactionLedgerChainIssueType =
  | "non_contiguous_sequence"
  | "broken_previous_digest"
  | "broken_chain_digest";
export type PlatformStorageKernelTransactionLedgerCheckpointDriftIssueType =
  "changed_checkpoint";
export type PlatformStorageKernelTransactionLedgerCheckpointReconciliationDecision =
  | "accept"
  | "block";
export type PlatformStorageKernelTransactionLedgerCheckpointReconciliationBlockerType =
  | "ledger_chain_issue"
  | "checkpoint_drift";

export interface PlatformStorageKernelTransactionRecord {
  id: PlatformStorageKernelTransactionId;
  kind: "platform_storage_kernel_transaction";
  kernelVersion: string;
  member: PlatformStorageKernelMember;
  provider: PlatformDatasetKernelProvider;
  primitive: Extract<PlatformStorageKernelCapability, PlatformStorageKernelTransactionSourcePrimitive>;
  sourceTableId?: string;
  sourceRecordId?: string;
  sourceTransactionId?: string;
  sourceEventId?: string;
  datasetId: string;
  operation: string;
  status: PlatformStorageKernelTransactionStatus;
  committedAt: string;
  lineageEvidence: string[];
  digest: string;
}

export type PlatformStorageKernelTransactionRecordDigestInput =
  Omit<PlatformStorageKernelTransactionRecord, "digest">;

export interface PlatformStorageKernelTransactionLedgerEntry {
  id: PlatformStorageKernelTransactionLedgerEntryId;
  kind: "platform_storage_kernel_transaction_ledger_entry";
  sequence: number;
  transactionId: PlatformStorageKernelTransactionId;
  datasetId: string;
  provider: PlatformStorageKernelTransactionRecord["provider"];
  primitive: PlatformStorageKernelTransactionRecord["primitive"];
  operation: string;
  status: PlatformStorageKernelTransactionRecord["status"];
  committedAt: string;
  transactionDigest: string;
  previousLedgerDigest?: string;
  ledgerDigest: string;
  chainDigest: string;
}

export interface PlatformStorageKernelTransactionLedgerChainIssue {
  issueType: PlatformStorageKernelTransactionLedgerChainIssueType;
  entryId: PlatformStorageKernelTransactionLedgerEntryId;
  expectedSequence?: number;
  actualSequence?: number;
  expectedPreviousLedgerDigest?: string;
  actualPreviousLedgerDigest?: string;
  expectedChainDigest?: string;
  actualChainDigest?: string;
}

export interface PlatformStorageKernelTransactionLedgerChainAudit {
  status: PlatformKernelCatalogCoverageStatus;
  entryCount: number;
  issueCount: number;
  nonContiguousSequenceCount: number;
  brokenPreviousDigestCount: number;
  brokenChainDigestCount: number;
  issues: PlatformStorageKernelTransactionLedgerChainIssue[];
}

export interface PlatformStorageKernelTransactionLedgerCheckpoint {
  id: PlatformStorageKernelTransactionLedgerCheckpointId;
  kind: "platform_storage_kernel_transaction_ledger_checkpoint";
  status: PlatformKernelCatalogCoverageStatus;
  entryCount: number;
  issueCount: number;
  headEntryId?: PlatformStorageKernelTransactionLedgerEntryId;
  headSequence?: number;
  headLedgerDigest?: string;
  headChainDigest?: string;
  checkpointDigest: string;
}

export interface PlatformStorageKernelTransactionLedgerCheckpointDriftIssue {
  issueType: PlatformStorageKernelTransactionLedgerCheckpointDriftIssueType;
  expectedDigest: string;
  actualDigest: string;
  expectedEntryCount: number;
  actualEntryCount: number;
  expectedIssueCount: number;
  actualIssueCount: number;
  expectedHeadChainDigest?: string;
  actualHeadChainDigest?: string;
}

export interface PlatformStorageKernelTransactionLedgerCheckpointDriftAudit {
  status: PlatformKernelCatalogCoverageStatus;
  checkpointId?: PlatformStorageKernelTransactionLedgerCheckpointId;
  checkpointDigest?: string;
  expectedCheckpointDigest: string;
  actualCheckpointDigest: string;
  issueCount: number;
  changedCheckpointCount: number;
  issues: PlatformStorageKernelTransactionLedgerCheckpointDriftIssue[];
}

export interface PlatformStorageKernelTransactionLedgerCheckpointReconciliationBlocker {
  blockerType: PlatformStorageKernelTransactionLedgerCheckpointReconciliationBlockerType;
  issueCount: number;
}

export interface PlatformStorageKernelTransactionLedgerCheckpointReconciliationGate {
  status: PlatformKernelCatalogCoverageStatus;
  decision: PlatformStorageKernelTransactionLedgerCheckpointReconciliationDecision;
  chainAuditStatus: PlatformKernelCatalogCoverageStatus;
  chainAuditIssueCount: number;
  checkpointDriftStatus: PlatformKernelCatalogCoverageStatus;
  checkpointDriftIssueCount: number;
  blockerCount: number;
  blockers: PlatformStorageKernelTransactionLedgerCheckpointReconciliationBlocker[];
}

const PLATFORM_STORAGE_KERNEL_TRANSACTION_LEDGER_CHECKPOINT_ID =
  "platform_storage_kernel.transaction_ledger_checkpoint";

export function platformStorageKernelTransactionFromDatasetTransaction(
  transaction: PlatformDatasetKernelTransaction
): PlatformStorageKernelTransactionRecord {
  return platformStorageKernelTransactionRecord({
    member: "dataset",
    provider: transaction.source.provider,
    primitive: "dataset_transaction",
    sourceTableId: transaction.tableId,
    sourceRecordId: transaction.recordId,
    sourceTransactionId: transaction.transactionId,
    datasetId: transaction.dataset.datasetId,
    operation: transaction.operation,
    status: transaction.status,
    committedAt: transaction.committedAt,
    lineageEvidence: transaction.lineage?.evidence ?? []
  });
}

export function platformStorageKernelTransactionFromRowEvent(
  rowEvent: PlatformDatasetKernelRowEvent
): PlatformStorageKernelTransactionRecord {
  return platformStorageKernelTransactionRecord({
    member: "dataset",
    provider: rowEvent.source.provider,
    primitive: "row_event",
    sourceTableId: rowEvent.tableId,
    sourceRecordId: rowEvent.recordId,
    sourceTransactionId: rowEvent.transactionId,
    sourceEventId: rowEvent.eventId,
    datasetId: rowEvent.dataset.datasetId,
    operation: rowEvent.operation,
    status: "committed",
    committedAt: rowEvent.committedAt,
    lineageEvidence: rowEvent.lineage?.evidence ?? []
  });
}

export function platformStorageKernelTransactionsFromDatasetKernelReadModel(
  readModel: Pick<PlatformDatasetKernelReadModel, "transactions" | "rowEvents">
): PlatformStorageKernelTransactionRecord[] {
  return [
    ...(readModel.transactions ?? []).map(platformStorageKernelTransactionFromDatasetTransaction),
    ...(readModel.rowEvents ?? []).map(platformStorageKernelTransactionFromRowEvent)
  ];
}

export function platformStorageKernelTransactionFromRollbackManifest(input: {
  manifest: PlatformStorageKernelTransactionRollbackManifest;
  provider: PlatformStorageKernelTransactionRecord["provider"];
  datasetId: string;
  committedAt: string;
  rollbackTransactionId?: string;
}): PlatformStorageKernelTransactionRecord {
  return platformStorageKernelTransactionRecord({
    member: "dataset",
    provider: input.provider,
    primitive: "dataset_transaction",
    sourceTableId: "platform_storage_kernel.transaction_rollback_manifest",
    sourceRecordId: input.manifest.id,
    sourceTransactionId: input.rollbackTransactionId ?? input.manifest.id,
    datasetId: input.datasetId,
    operation: "rollback",
    status: input.manifest.decision === "accept" ? "committed" : "aborted",
    committedAt: input.committedAt,
    lineageEvidence: [
      `transaction-rollback-manifest:${input.manifest.id}`,
      `transaction-rollback-digest:${input.manifest.rollbackDigest}`,
      ...(input.manifest.targetHeadTransactionId
        ? [`transaction-rollback-target:${input.manifest.targetHeadTransactionId}`]
        : []),
      ...input.manifest.rolledBackTransactionIds.map((transactionId) =>
        `transaction-rollback-reverts:${transactionId}`
      )
    ]
  });
}

export function platformStorageKernelTransactionDigest(
  transaction: PlatformStorageKernelTransactionRecordDigestInput
): string {
  return [
    transaction.kernelVersion,
    transaction.member,
    transaction.provider,
    transaction.primitive,
    transaction.sourceTableId ?? "",
    transaction.sourceRecordId ?? "",
    transaction.sourceTransactionId ?? "",
    transaction.sourceEventId ?? "",
    transaction.datasetId,
    transaction.operation,
    transaction.status,
    transaction.committedAt,
    transaction.lineageEvidence.join("|")
  ].join("||");
}

export function platformStorageKernelTransactionLedgerEntryFromRecord(input: {
  transaction: PlatformStorageKernelTransactionRecord;
  sequence?: number;
  previousLedgerDigest?: string;
}): PlatformStorageKernelTransactionLedgerEntry {
  const sequence = input.sequence ?? 0;
  const ledgerDigest = platformStorageKernelTransactionLedgerDigest({
    transaction: input.transaction,
    sequence
  });
  return {
    id: `${input.transaction.id}.ledger.${sequence}`,
    kind: "platform_storage_kernel_transaction_ledger_entry",
    sequence,
    transactionId: input.transaction.id,
    datasetId: input.transaction.datasetId,
    provider: input.transaction.provider,
    primitive: input.transaction.primitive,
    operation: input.transaction.operation,
    status: input.transaction.status,
    committedAt: input.transaction.committedAt,
    transactionDigest: input.transaction.digest,
    ...(input.previousLedgerDigest ? { previousLedgerDigest: input.previousLedgerDigest } : {}),
    ledgerDigest,
    chainDigest: platformStorageKernelTransactionLedgerChainDigest({
      ledgerDigest,
      previousLedgerDigest: input.previousLedgerDigest
    })
  };
}

export function platformStorageKernelTransactionLedgerEntriesFromRecords(
  transactions: readonly PlatformStorageKernelTransactionRecord[]
): PlatformStorageKernelTransactionLedgerEntry[] {
  const orderedTransactions = [...transactions].sort(platformStorageKernelTransactionRecordOrder);
  const entries: PlatformStorageKernelTransactionLedgerEntry[] = [];
  for (const [sequence, transaction] of orderedTransactions.entries()) {
    const previousLedgerDigest = entries[sequence - 1]?.ledgerDigest;
    entries.push(platformStorageKernelTransactionLedgerEntryFromRecord({
      transaction,
      sequence,
      previousLedgerDigest
    }));
  }
  return entries;
}

export function platformStorageKernelTransactionLedgerChainAuditFromEntries(input: {
  entries: readonly PlatformStorageKernelTransactionLedgerEntry[];
}): PlatformStorageKernelTransactionLedgerChainAudit {
  const entries = [...input.entries].sort((left, right) => left.sequence - right.sequence);
  const issues = entries.flatMap((entry, index) =>
    platformStorageKernelTransactionLedgerChainIssues(entry, entries[index - 1], index)
  );
  return {
    status: issues.length ? "partial" : "ready",
    entryCount: entries.length,
    issueCount: issues.length,
    nonContiguousSequenceCount: issues.filter((issue) => issue.issueType === "non_contiguous_sequence").length,
    brokenPreviousDigestCount: issues.filter((issue) => issue.issueType === "broken_previous_digest").length,
    brokenChainDigestCount: issues.filter((issue) => issue.issueType === "broken_chain_digest").length,
    issues
  };
}

export function platformStorageKernelTransactionLedgerCheckpointFromEntries(input: {
  entries: readonly PlatformStorageKernelTransactionLedgerEntry[];
}): PlatformStorageKernelTransactionLedgerCheckpoint {
  const entries = [...input.entries].sort((left, right) => left.sequence - right.sequence);
  const headEntry = entries[entries.length - 1];
  const chainAudit = platformStorageKernelTransactionLedgerChainAuditFromEntries({ entries });
  return {
    id: PLATFORM_STORAGE_KERNEL_TRANSACTION_LEDGER_CHECKPOINT_ID,
    kind: "platform_storage_kernel_transaction_ledger_checkpoint",
    status: chainAudit.status,
    entryCount: chainAudit.entryCount,
    issueCount: chainAudit.issueCount,
    ...(headEntry ? {
      headEntryId: headEntry.id,
      headSequence: headEntry.sequence,
      headLedgerDigest: headEntry.ledgerDigest,
      headChainDigest: headEntry.chainDigest
    } : {}),
    checkpointDigest: platformStorageKernelTransactionLedgerCheckpointDigest({
      chainAudit,
      headEntry
    })
  };
}

export function platformStorageKernelTransactionLedgerCheckpointDriftAuditFromEntries(input: {
  entries: readonly PlatformStorageKernelTransactionLedgerEntry[];
  expectedCheckpoint?: PlatformStorageKernelTransactionLedgerCheckpoint;
}): PlatformStorageKernelTransactionLedgerCheckpointDriftAudit {
  const actualCheckpoint = platformStorageKernelTransactionLedgerCheckpointFromEntries(input);
  const expectedCheckpoint = input.expectedCheckpoint ?? actualCheckpoint;
  const issues = platformStorageKernelTransactionLedgerCheckpointDriftIssues(
    expectedCheckpoint,
    actualCheckpoint
  );
  return {
    status: issues.length ? "partial" : "ready",
    ...(input.expectedCheckpoint ? {
      checkpointId: input.expectedCheckpoint.id,
      checkpointDigest: input.expectedCheckpoint.checkpointDigest
    } : {}),
    expectedCheckpointDigest: expectedCheckpoint.checkpointDigest,
    actualCheckpointDigest: actualCheckpoint.checkpointDigest,
    issueCount: issues.length,
    changedCheckpointCount: issues.length,
    issues
  };
}

export function platformStorageKernelTransactionLedgerCheckpointReconciliationGateFromEntries(input: {
  entries: readonly PlatformStorageKernelTransactionLedgerEntry[];
  expectedCheckpoint?: PlatformStorageKernelTransactionLedgerCheckpoint;
}): PlatformStorageKernelTransactionLedgerCheckpointReconciliationGate {
  const chainAudit = platformStorageKernelTransactionLedgerChainAuditFromEntries(input);
  const checkpointDrift = platformStorageKernelTransactionLedgerCheckpointDriftAuditFromEntries(input);
  const blockers = platformStorageKernelTransactionLedgerCheckpointReconciliationBlockers({
    chainAudit,
    checkpointDrift
  });
  return {
    status: blockers.length ? "partial" : "ready",
    decision: blockers.length ? "block" : "accept",
    chainAuditStatus: chainAudit.status,
    chainAuditIssueCount: chainAudit.issueCount,
    checkpointDriftStatus: checkpointDrift.status,
    checkpointDriftIssueCount: checkpointDrift.issueCount,
    blockerCount: blockers.length,
    blockers
  };
}

function platformStorageKernelTransactionRecord(
  input: Omit<PlatformStorageKernelTransactionRecordDigestInput, "id" | "kind" | "kernelVersion">
): PlatformStorageKernelTransactionRecord {
  const record: PlatformStorageKernelTransactionRecordDigestInput = {
    id: platformStorageKernelTransactionId(input),
    kind: "platform_storage_kernel_transaction",
    kernelVersion: PLATFORM_STORAGE_KERNEL_VERSION,
    ...input
  };
  return {
    ...record,
    digest: platformStorageKernelTransactionDigest(record)
  };
}

function platformStorageKernelTransactionId(input: {
  member: PlatformStorageKernelTransactionRecord["member"];
  provider: PlatformStorageKernelTransactionRecord["provider"];
  primitive: PlatformStorageKernelTransactionSourcePrimitive;
  sourceRecordId?: string;
  sourceTransactionId?: string;
  sourceEventId?: string;
}): PlatformStorageKernelTransactionId {
  const sourceId = input.sourceRecordId ?? input.sourceTransactionId ?? input.sourceEventId ?? "unknown";
  return `platform_storage_kernel.transaction.${input.member}.${input.provider}.${input.primitive}.${sourceId}`;
}

function platformStorageKernelTransactionLedgerChainIssues(
  entry: PlatformStorageKernelTransactionLedgerEntry,
  previousEntry: PlatformStorageKernelTransactionLedgerEntry | undefined,
  expectedSequence: number
): PlatformStorageKernelTransactionLedgerChainIssue[] {
  const expectedPreviousLedgerDigest = previousEntry?.ledgerDigest;
  const expectedChainDigest = platformStorageKernelTransactionLedgerChainDigest({
    ledgerDigest: entry.ledgerDigest,
    previousLedgerDigest: expectedPreviousLedgerDigest
  });
  return [
    ...(entry.sequence !== expectedSequence ? [{
      issueType: "non_contiguous_sequence" as const,
      entryId: entry.id,
      expectedSequence,
      actualSequence: entry.sequence
    }] : []),
    ...(entry.previousLedgerDigest !== expectedPreviousLedgerDigest ? [{
      issueType: "broken_previous_digest" as const,
      entryId: entry.id,
      expectedPreviousLedgerDigest,
      actualPreviousLedgerDigest: entry.previousLedgerDigest
    }] : []),
    ...(entry.chainDigest !== expectedChainDigest ? [{
      issueType: "broken_chain_digest" as const,
      entryId: entry.id,
      expectedChainDigest,
      actualChainDigest: entry.chainDigest
    }] : [])
  ];
}

function platformStorageKernelTransactionLedgerCheckpointDriftIssues(
  expectedCheckpoint: PlatformStorageKernelTransactionLedgerCheckpoint,
  actualCheckpoint: PlatformStorageKernelTransactionLedgerCheckpoint
): PlatformStorageKernelTransactionLedgerCheckpointDriftIssue[] {
  if (expectedCheckpoint.checkpointDigest === actualCheckpoint.checkpointDigest) {
    return [];
  }
  return [{
    issueType: "changed_checkpoint",
    expectedDigest: expectedCheckpoint.checkpointDigest,
    actualDigest: actualCheckpoint.checkpointDigest,
    expectedEntryCount: expectedCheckpoint.entryCount,
    actualEntryCount: actualCheckpoint.entryCount,
    expectedIssueCount: expectedCheckpoint.issueCount,
    actualIssueCount: actualCheckpoint.issueCount,
    expectedHeadChainDigest: expectedCheckpoint.headChainDigest,
    actualHeadChainDigest: actualCheckpoint.headChainDigest
  }];
}

function platformStorageKernelTransactionLedgerCheckpointReconciliationBlockers(input: {
  chainAudit: PlatformStorageKernelTransactionLedgerChainAudit;
  checkpointDrift: PlatformStorageKernelTransactionLedgerCheckpointDriftAudit;
}): PlatformStorageKernelTransactionLedgerCheckpointReconciliationBlocker[] {
  return [
    ...(input.chainAudit.issueCount > 0 ? [{
      blockerType: "ledger_chain_issue" as const,
      issueCount: input.chainAudit.issueCount
    }] : []),
    ...(input.checkpointDrift.issueCount > 0 ? [{
      blockerType: "checkpoint_drift" as const,
      issueCount: input.checkpointDrift.issueCount
    }] : [])
  ];
}

function platformStorageKernelTransactionLedgerDigest(input: {
  transaction: PlatformStorageKernelTransactionRecord;
  sequence: number;
}): string {
  return [
    input.sequence,
    input.transaction.id,
    input.transaction.datasetId,
    input.transaction.provider,
    input.transaction.primitive,
    input.transaction.operation,
    input.transaction.status,
    input.transaction.committedAt,
    input.transaction.digest
  ].join("||");
}

function platformStorageKernelTransactionLedgerChainDigest(input: {
  ledgerDigest: string;
  previousLedgerDigest?: string;
}): string {
  return [
    input.previousLedgerDigest ?? "root",
    input.ledgerDigest
  ].join("||");
}

function platformStorageKernelTransactionLedgerCheckpointDigest(input: {
  chainAudit: PlatformStorageKernelTransactionLedgerChainAudit;
  headEntry?: PlatformStorageKernelTransactionLedgerEntry;
}): string {
  return [
    input.chainAudit.entryCount,
    input.chainAudit.status,
    input.chainAudit.issueCount,
    input.headEntry?.id ?? "none",
    input.headEntry?.chainDigest ?? "root"
  ].join("||");
}

function platformStorageKernelTransactionRecordOrder(
  left: PlatformStorageKernelTransactionRecord,
  right: PlatformStorageKernelTransactionRecord
): number {
  return left.committedAt.localeCompare(right.committedAt) || left.id.localeCompare(right.id);
}
