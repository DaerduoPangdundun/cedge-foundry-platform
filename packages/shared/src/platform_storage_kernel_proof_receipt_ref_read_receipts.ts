import type {
  PlatformKernelCatalogCoverageStatus
} from "./platform_kernel_catalog.js";
import type {
  PlatformStorageKernelActiveViewReadReceiptId
} from "./platform_storage_kernel_proof_active_view_reads.js";
import type {
  PlatformStorageKernelActiveViewReadReceiptRefTrustDecision
} from "./platform_storage_kernel_proof_receipt_refs.js";
import type {
  PlatformStorageKernelActiveViewReadReceiptRefReadLedgerCheckpointReconciliationGate,
  PlatformStorageKernelActiveViewReadReceiptRefReadManifest,
  PlatformStorageKernelActiveViewReadReceiptRefReadManifestId
} from "./platform_storage_kernel_proof_receipt_ref_reads.js";

export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptId =
  `${PlatformStorageKernelActiveViewReadReceiptRefReadManifestId}.receipt`;
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptBlockerType =
  | "read_manifest_blocked"
  | "read_ledger_checkpoint_not_trusted";

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptBlocker {
  blockerType: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptBlockerType;
  issueCount: number;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceipt {
  id: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptId;
  kind: "platform_storage_kernel_active_view_read_receipt_ref_read_receipt";
  status: PlatformKernelCatalogCoverageStatus;
  decision: PlatformStorageKernelActiveViewReadReceiptRefTrustDecision;
  readId: PlatformStorageKernelActiveViewReadReceiptRefReadManifestId;
  readDigest: string;
  snapshotId: PlatformStorageKernelActiveViewReadReceiptRefReadManifest["snapshotId"];
  snapshotDigest: string;
  refId: PlatformStorageKernelActiveViewReadReceiptRefReadManifest["refId"];
  viewId: PlatformStorageKernelActiveViewReadReceiptRefReadManifest["viewId"];
  readerId: string;
  surfaceId: string;
  requestedAt: string;
  readLedgerCheckpointDecision: PlatformStorageKernelActiveViewReadReceiptRefTrustDecision;
  headReceiptId?: PlatformStorageKernelActiveViewReadReceiptId;
  readableReceiptIds: PlatformStorageKernelActiveViewReadReceiptId[];
  acceptedReceiptIds: PlatformStorageKernelActiveViewReadReceiptId[];
  blockedReceiptIds: PlatformStorageKernelActiveViewReadReceiptId[];
  blockerCount: number;
  blockers: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptBlocker[];
  receiptDigest: string;
}

export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerEntryId =
  `${PlatformStorageKernelActiveViewReadReceiptRefReadReceiptId}.ledger.${number}`;
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpointId =
  "platform_storage_kernel.active_view_read_receipt_ref_read_receipt_ledger_checkpoint";
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerChainIssueType =
  | "non_contiguous_sequence"
  | "broken_previous_digest"
  | "broken_chain_digest";
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpointDriftIssueType =
  "changed_checkpoint";
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpointReconciliationDecision =
  | "accept"
  | "block";
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpointReconciliationBlockerType =
  | "ledger_chain_issue"
  | "checkpoint_drift";

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerEntry {
  id: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerEntryId;
  kind: "platform_storage_kernel_active_view_read_receipt_ref_read_receipt_ledger_entry";
  sequence: number;
  receiptId: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptId;
  readId: PlatformStorageKernelActiveViewReadReceiptRefReadReceipt["readId"];
  snapshotId: PlatformStorageKernelActiveViewReadReceiptRefReadReceipt["snapshotId"];
  refId: PlatformStorageKernelActiveViewReadReceiptRefReadReceipt["refId"];
  viewId: PlatformStorageKernelActiveViewReadReceiptRefReadReceipt["viewId"];
  decision: PlatformStorageKernelActiveViewReadReceiptRefReadReceipt["decision"];
  readerId: string;
  surfaceId: string;
  requestedAt: string;
  receiptDigest: string;
  readableReceiptCount: number;
  acceptedReceiptCount: number;
  blockedReceiptCount: number;
  blockerCount: number;
  previousLedgerDigest?: string;
  ledgerDigest: string;
  chainDigest: string;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerChainIssue {
  issueType: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerChainIssueType;
  entryId: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerEntryId;
  expectedSequence?: number;
  actualSequence?: number;
  expectedPreviousLedgerDigest?: string;
  actualPreviousLedgerDigest?: string;
  expectedChainDigest?: string;
  actualChainDigest?: string;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerChainAudit {
  status: PlatformKernelCatalogCoverageStatus;
  entryCount: number;
  issueCount: number;
  nonContiguousSequenceCount: number;
  brokenPreviousDigestCount: number;
  brokenChainDigestCount: number;
  issues: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerChainIssue[];
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpoint {
  id: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpointId;
  kind: "platform_storage_kernel_active_view_read_receipt_ref_read_receipt_ledger_checkpoint";
  status: PlatformKernelCatalogCoverageStatus;
  entryCount: number;
  issueCount: number;
  headEntryId?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerEntryId;
  headSequence?: number;
  headLedgerDigest?: string;
  headChainDigest?: string;
  checkpointDigest: string;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpointDriftIssue {
  issueType: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpointDriftIssueType;
  expectedDigest: string;
  actualDigest: string;
  expectedEntryCount: number;
  actualEntryCount: number;
  expectedIssueCount: number;
  actualIssueCount: number;
  expectedHeadChainDigest?: string;
  actualHeadChainDigest?: string;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpointDriftAudit {
  status: PlatformKernelCatalogCoverageStatus;
  checkpointId?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpointId;
  checkpointDigest?: string;
  expectedCheckpointDigest: string;
  actualCheckpointDigest: string;
  issueCount: number;
  changedCheckpointCount: number;
  issues: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpointDriftIssue[];
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpointReconciliationBlocker {
  blockerType: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpointReconciliationBlockerType;
  issueCount: number;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpointReconciliationGate {
  status: PlatformKernelCatalogCoverageStatus;
  decision: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpointReconciliationDecision;
  chainAuditStatus: PlatformKernelCatalogCoverageStatus;
  chainAuditIssueCount: number;
  checkpointDriftStatus: PlatformKernelCatalogCoverageStatus;
  checkpointDriftIssueCount: number;
  blockerCount: number;
  blockers: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpointReconciliationBlocker[];
}

export function platformStorageKernelActiveViewReadReceiptRefReadReceipt(input: {
  manifest: PlatformStorageKernelActiveViewReadReceiptRefReadManifest;
  readLedgerGate: PlatformStorageKernelActiveViewReadReceiptRefReadLedgerCheckpointReconciliationGate;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceipt {
  const blockers = platformStorageKernelActiveViewReadReceiptRefReadReceiptBlockers(input);
  const accepted = blockers.length === 0;
  const receipt = {
    id: `${input.manifest.id}.receipt` as PlatformStorageKernelActiveViewReadReceiptRefReadReceipt["id"],
    kind: "platform_storage_kernel_active_view_read_receipt_ref_read_receipt" as const,
    status: accepted ? "ready" as const : "partial" as const,
    decision: accepted ? "accept" as const : "block" as const,
    readId: input.manifest.id,
    readDigest: input.manifest.readDigest,
    snapshotId: input.manifest.snapshotId,
    snapshotDigest: input.manifest.snapshotDigest,
    refId: input.manifest.refId,
    viewId: input.manifest.viewId,
    readerId: input.manifest.readerId,
    surfaceId: input.manifest.surfaceId,
    requestedAt: input.manifest.requestedAt,
    readLedgerCheckpointDecision: input.readLedgerGate.decision,
    ...(accepted && input.manifest.headReceiptId ? {
      headReceiptId: input.manifest.headReceiptId
    } : {}),
    readableReceiptIds: accepted ? input.manifest.readableReceiptIds : [],
    acceptedReceiptIds: accepted ? input.manifest.acceptedReceiptIds : [],
    blockedReceiptIds: accepted ? input.manifest.blockedReceiptIds : [],
    blockerCount: blockers.length,
    blockers
  };
  return {
    ...receipt,
    receiptDigest: platformStorageKernelActiveViewReadReceiptRefReadReceiptDigest(receipt)
  };
}

function platformStorageKernelActiveViewReadReceiptRefReadReceiptBlockers(input: {
  manifest: PlatformStorageKernelActiveViewReadReceiptRefReadManifest;
  readLedgerGate: PlatformStorageKernelActiveViewReadReceiptRefReadLedgerCheckpointReconciliationGate;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptBlocker[] {
  return [
    ...(input.manifest.decision !== "accept" ? [{
      blockerType: "read_manifest_blocked" as const,
      issueCount: Math.max(input.manifest.blockerCount, 1)
    }] : []),
    ...(input.readLedgerGate.decision !== "accept" ? [{
      blockerType: "read_ledger_checkpoint_not_trusted" as const,
      issueCount: Math.max(input.readLedgerGate.blockerCount, 1)
    }] : [])
  ];
}

function platformStorageKernelActiveViewReadReceiptRefReadReceiptDigest(
  receipt: Omit<PlatformStorageKernelActiveViewReadReceiptRefReadReceipt, "receiptDigest">
): string {
  return [
    receipt.status,
    receipt.decision,
    receipt.readId,
    receipt.readDigest,
    receipt.snapshotId,
    receipt.snapshotDigest,
    receipt.refId,
    receipt.viewId,
    receipt.readerId,
    receipt.surfaceId,
    receipt.requestedAt,
    receipt.readLedgerCheckpointDecision,
    receipt.headReceiptId ?? "",
    receipt.readableReceiptIds.join("|"),
    receipt.acceptedReceiptIds.join("|"),
    receipt.blockedReceiptIds.join("|"),
    receipt.blockerCount,
    ...receipt.blockers.map((blocker) => `${blocker.blockerType}:${blocker.issueCount}`)
  ].join("||");
}

const PLATFORM_STORAGE_KERNEL_ACTIVE_VIEW_READ_RECEIPT_REF_READ_RECEIPT_LEDGER_CHECKPOINT_ID =
  "platform_storage_kernel.active_view_read_receipt_ref_read_receipt_ledger_checkpoint";

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerEntryFromReceipt(input: {
  receipt: PlatformStorageKernelActiveViewReadReceiptRefReadReceipt;
  sequence?: number;
  previousLedgerDigest?: string;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerEntry {
  const sequence = input.sequence ?? 0;
  const ledgerDigest = platformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerDigest({
    receipt: input.receipt,
    sequence
  });
  return {
    id: `${input.receipt.id}.ledger.${sequence}`,
    kind: "platform_storage_kernel_active_view_read_receipt_ref_read_receipt_ledger_entry",
    sequence,
    receiptId: input.receipt.id,
    readId: input.receipt.readId,
    snapshotId: input.receipt.snapshotId,
    refId: input.receipt.refId,
    viewId: input.receipt.viewId,
    decision: input.receipt.decision,
    readerId: input.receipt.readerId,
    surfaceId: input.receipt.surfaceId,
    requestedAt: input.receipt.requestedAt,
    receiptDigest: input.receipt.receiptDigest,
    readableReceiptCount: input.receipt.readableReceiptIds.length,
    acceptedReceiptCount: input.receipt.acceptedReceiptIds.length,
    blockedReceiptCount: input.receipt.blockedReceiptIds.length,
    blockerCount: input.receipt.blockerCount,
    ...(input.previousLedgerDigest ? { previousLedgerDigest: input.previousLedgerDigest } : {}),
    ledgerDigest,
    chainDigest: platformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerChainDigest({
      ledgerDigest,
      previousLedgerDigest: input.previousLedgerDigest
    })
  };
}

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerEntriesFromReceipts(
  receipts: readonly PlatformStorageKernelActiveViewReadReceiptRefReadReceipt[]
): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerEntry[] {
  const orderedReceipts = [...receipts].sort(platformStorageKernelActiveViewReadReceiptRefReadReceiptOrder);
  const entries: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerEntry[] = [];
  for (const [sequence, receipt] of orderedReceipts.entries()) {
    entries.push(platformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerEntryFromReceipt({
      receipt,
      sequence,
      previousLedgerDigest: entries[sequence - 1]?.ledgerDigest
    }));
  }
  return entries;
}

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerChainAuditFromEntries(input: {
  entries: readonly PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerEntry[];
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerChainAudit {
  const entries = [...input.entries].sort((left, right) => left.sequence - right.sequence);
  const issues = entries.flatMap((entry, index) =>
    platformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerChainIssues(entry, entries[index - 1], index)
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

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpointFromEntries(input: {
  entries: readonly PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerEntry[];
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpoint {
  const entries = [...input.entries].sort((left, right) => left.sequence - right.sequence);
  const headEntry = entries[entries.length - 1];
  const chainAudit = platformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerChainAuditFromEntries({ entries });
  return {
    id: PLATFORM_STORAGE_KERNEL_ACTIVE_VIEW_READ_RECEIPT_REF_READ_RECEIPT_LEDGER_CHECKPOINT_ID,
    kind: "platform_storage_kernel_active_view_read_receipt_ref_read_receipt_ledger_checkpoint",
    status: chainAudit.status,
    entryCount: chainAudit.entryCount,
    issueCount: chainAudit.issueCount,
    ...(headEntry ? {
      headEntryId: headEntry.id,
      headSequence: headEntry.sequence,
      headLedgerDigest: headEntry.ledgerDigest,
      headChainDigest: headEntry.chainDigest
    } : {}),
    checkpointDigest: platformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpointDigest({
      chainAudit,
      headEntry
    })
  };
}

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpointDriftAuditFromEntries(input: {
  entries: readonly PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerEntry[];
  expectedCheckpoint?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpoint;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpointDriftAudit {
  const actualCheckpoint = platformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpointFromEntries(input);
  const expectedCheckpoint = input.expectedCheckpoint ?? actualCheckpoint;
  const issues = platformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpointDriftIssues(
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

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpointReconciliationGateFromEntries(input: {
  entries: readonly PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerEntry[];
  expectedCheckpoint?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpoint;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpointReconciliationGate {
  const chainAudit = platformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerChainAuditFromEntries(input);
  const checkpointDrift = platformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpointDriftAuditFromEntries(input);
  const blockers = platformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpointReconciliationBlockers({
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

function platformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerChainIssues(
  entry: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerEntry,
  previousEntry: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerEntry | undefined,
  expectedSequence: number
): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerChainIssue[] {
  const expectedPreviousLedgerDigest = previousEntry?.ledgerDigest;
  const expectedChainDigest = platformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerChainDigest({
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

function platformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpointDriftIssues(
  expectedCheckpoint: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpoint,
  actualCheckpoint: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpoint
): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpointDriftIssue[] {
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

function platformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpointReconciliationBlockers(input: {
  chainAudit: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerChainAudit;
  checkpointDrift: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpointDriftAudit;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpointReconciliationBlocker[] {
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

function platformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerDigest(input: {
  receipt: PlatformStorageKernelActiveViewReadReceiptRefReadReceipt;
  sequence: number;
}): string {
  return [
    input.sequence,
    input.receipt.id,
    input.receipt.readId,
    input.receipt.snapshotId,
    input.receipt.refId,
    input.receipt.viewId,
    input.receipt.decision,
    input.receipt.readerId,
    input.receipt.surfaceId,
    input.receipt.requestedAt,
    input.receipt.readableReceiptIds.length,
    input.receipt.acceptedReceiptIds.length,
    input.receipt.blockedReceiptIds.length,
    input.receipt.blockerCount,
    input.receipt.receiptDigest
  ].join("||");
}

function platformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerChainDigest(input: {
  ledgerDigest: string;
  previousLedgerDigest?: string;
}): string {
  return [
    input.previousLedgerDigest ?? "root",
    input.ledgerDigest
  ].join("||");
}

function platformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpointDigest(input: {
  chainAudit: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerChainAudit;
  headEntry?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerEntry;
}): string {
  return [
    input.chainAudit.entryCount,
    input.chainAudit.status,
    input.chainAudit.issueCount,
    input.headEntry?.id ?? "none",
    input.headEntry?.chainDigest ?? "root"
  ].join("||");
}

function platformStorageKernelActiveViewReadReceiptRefReadReceiptOrder(
  left: PlatformStorageKernelActiveViewReadReceiptRefReadReceipt,
  right: PlatformStorageKernelActiveViewReadReceiptRefReadReceipt
): number {
  return left.requestedAt.localeCompare(right.requestedAt) || left.id.localeCompare(right.id);
}
