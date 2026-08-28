import type {
  PlatformKernelCatalogCoverageStatus
} from "./platform_kernel_catalog.js";
import type {
  PlatformStorageKernelActiveViewReadReceiptRefReadReceiptId
} from "./platform_storage_kernel_proof_receipt_ref_read_receipts.js";
import type {
  PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerCheckpointReconciliationGate,
  PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadManifest,
  PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadManifestId
} from "./platform_storage_kernel_proof_view_reads.js";
import type {
  PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefTrustDecision
} from "./platform_storage_kernel_proof_view_refs.js";

export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptId =
  `${PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadManifestId}.receipt`;
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptBlockerType =
  | "read_manifest_blocked"
  | "read_ledger_checkpoint_not_trusted";

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptBlocker {
  blockerType: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptBlockerType;
  issueCount: number;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceipt {
  id: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptId;
  kind: "platform_storage_kernel_active_view_read_receipt_ref_read_receipt_view_ref_read_receipt";
  status: PlatformKernelCatalogCoverageStatus;
  decision: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefTrustDecision;
  readId: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadManifestId;
  readDigest: string;
  snapshotId: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadManifest["snapshotId"];
  snapshotDigest: string;
  refId: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadManifest["refId"];
  viewId: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadManifest["viewId"];
  readerId: string;
  surfaceId: string;
  requestedAt: string;
  readLedgerCheckpointDecision: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefTrustDecision;
  headReceiptId?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptId;
  readableReceiptIds: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptId[];
  acceptedReceiptIds: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptId[];
  blockedReceiptIds: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptId[];
  blockerCount: number;
  blockers: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptBlocker[];
  receiptDigest: string;
}

export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerEntryId =
  `${PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptId}.ledger.${number}`;
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerCheckpointId =
  "platform_storage_kernel.active_view_read_receipt_ref_read_receipt_view_ref_read_receipt_ledger_checkpoint";
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerChainIssueType =
  | "non_contiguous_sequence"
  | "broken_previous_digest"
  | "broken_chain_digest";
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerCheckpointDriftIssueType =
  "changed_checkpoint";
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerCheckpointReconciliationDecision =
  | "accept"
  | "block";
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerCheckpointReconciliationBlockerType =
  | "ledger_chain_issue"
  | "checkpoint_drift";

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerEntry {
  id: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerEntryId;
  kind: "platform_storage_kernel_active_view_read_receipt_ref_read_receipt_view_ref_read_receipt_ledger_entry";
  sequence: number;
  receiptId: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptId;
  readId: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceipt["readId"];
  snapshotId: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceipt["snapshotId"];
  refId: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceipt["refId"];
  viewId: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceipt["viewId"];
  decision: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceipt["decision"];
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

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerChainIssue {
  issueType: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerChainIssueType;
  entryId: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerEntryId;
  expectedSequence?: number;
  actualSequence?: number;
  expectedPreviousLedgerDigest?: string;
  actualPreviousLedgerDigest?: string;
  expectedChainDigest?: string;
  actualChainDigest?: string;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerChainAudit {
  status: PlatformKernelCatalogCoverageStatus;
  entryCount: number;
  issueCount: number;
  nonContiguousSequenceCount: number;
  brokenPreviousDigestCount: number;
  brokenChainDigestCount: number;
  issues: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerChainIssue[];
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerCheckpoint {
  id: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerCheckpointId;
  kind: "platform_storage_kernel_active_view_read_receipt_ref_read_receipt_view_ref_read_receipt_ledger_checkpoint";
  status: PlatformKernelCatalogCoverageStatus;
  entryCount: number;
  issueCount: number;
  headEntryId?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerEntryId;
  headSequence?: number;
  headLedgerDigest?: string;
  headChainDigest?: string;
  checkpointDigest: string;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerCheckpointDriftIssue {
  issueType: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerCheckpointDriftIssueType;
  expectedDigest: string;
  actualDigest: string;
  expectedEntryCount: number;
  actualEntryCount: number;
  expectedIssueCount: number;
  actualIssueCount: number;
  expectedHeadChainDigest?: string;
  actualHeadChainDigest?: string;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerCheckpointDriftAudit {
  status: PlatformKernelCatalogCoverageStatus;
  checkpointId?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerCheckpointId;
  checkpointDigest?: string;
  expectedCheckpointDigest: string;
  actualCheckpointDigest: string;
  issueCount: number;
  changedCheckpointCount: number;
  issues: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerCheckpointDriftIssue[];
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerCheckpointReconciliationBlocker {
  blockerType: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerCheckpointReconciliationBlockerType;
  issueCount: number;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerCheckpointReconciliationGate {
  status: PlatformKernelCatalogCoverageStatus;
  decision: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerCheckpointReconciliationDecision;
  chainAuditStatus: PlatformKernelCatalogCoverageStatus;
  chainAuditIssueCount: number;
  checkpointDriftStatus: PlatformKernelCatalogCoverageStatus;
  checkpointDriftIssueCount: number;
  blockerCount: number;
  blockers: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerCheckpointReconciliationBlocker[];
}

export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewId =
  `platform_storage_kernel.active_view_read_receipt_ref_read_receipt_view_ref_read_receipt_view.${string}`;
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewTargetKind =
  | "head"
  | "sequence"
  | "receipt";
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewIssueType =
  | "missing_target"
  | "receipt_ledger_checkpoint_not_trusted";
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewDriftIssueType =
  "changed_view";
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewReconciliationDecision =
  | "accept"
  | "block";
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewReconciliationBlockerType =
  | "receipt_view_blocked"
  | "view_drift";

export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewTarget =
  | { kind: "head" }
  | { kind: "sequence"; sequence: number }
  | { kind: "receipt"; receiptId: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptId };

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewIssue {
  issueType: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewIssueType;
  targetKind: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewTargetKind;
  targetSequence?: number;
  targetReceiptId?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptId;
  issueCount?: number;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptView {
  id: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewId;
  kind: "platform_storage_kernel_active_view_read_receipt_ref_read_receipt_view_ref_read_receipt_view";
  status: PlatformKernelCatalogCoverageStatus;
  targetKind: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewTargetKind;
  targetSequence?: number;
  targetReceiptId?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptId;
  entryCount: number;
  candidateEntryCount: number;
  hiddenEntryCount: number;
  receiptLedgerCheckpointDecision: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerCheckpointReconciliationDecision;
  receiptLedgerCheckpointBlockerCount: number;
  checkpoint: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerCheckpoint;
  headEntryId?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerEntry["id"];
  headSequence?: number;
  headReceiptId?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptId;
  headLedgerDigest?: string;
  headChainDigest?: string;
  visibleReceiptIds: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptId[];
  acceptedReceiptIds: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptId[];
  blockedReceiptIds: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptId[];
  issueCount: number;
  issues: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewIssue[];
  viewDigest: string;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewDriftIssue {
  issueType: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewDriftIssueType;
  expectedDigest: string;
  actualDigest: string;
  expectedHeadReceiptId?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptId;
  actualHeadReceiptId?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptId;
  expectedVisibleReceiptCount: number;
  actualVisibleReceiptCount: number;
  expectedAcceptedReceiptCount: number;
  actualAcceptedReceiptCount: number;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewDriftAudit {
  status: PlatformKernelCatalogCoverageStatus;
  viewId?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewId;
  viewDigest?: string;
  expectedViewDigest: string;
  actualViewDigest: string;
  issueCount: number;
  changedViewCount: number;
  issues: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewDriftIssue[];
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewReconciliationBlocker {
  blockerType: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewReconciliationBlockerType;
  issueCount: number;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewReconciliationGate {
  status: PlatformKernelCatalogCoverageStatus;
  decision: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewReconciliationDecision;
  viewStatus: PlatformKernelCatalogCoverageStatus;
  viewIssueCount: number;
  viewDriftStatus: PlatformKernelCatalogCoverageStatus;
  viewDriftIssueCount: number;
  blockerCount: number;
  blockers: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewReconciliationBlocker[];
}

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceipt(input: {
  manifest: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadManifest;
  readLedgerGate: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerCheckpointReconciliationGate;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceipt {
  const blockers = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptBlockers(input);
  const accepted = blockers.length === 0;
  const receipt = {
    id: `${input.manifest.id}.receipt` as PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceipt["id"],
    kind: "platform_storage_kernel_active_view_read_receipt_ref_read_receipt_view_ref_read_receipt" as const,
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
    receiptDigest: platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptDigest(receipt)
  };
}

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptBlockers(input: {
  manifest: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadManifest;
  readLedgerGate: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerCheckpointReconciliationGate;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptBlocker[] {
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

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptDigest(
  receipt: Omit<PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceipt, "receiptDigest">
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

const PLATFORM_STORAGE_KERNEL_ACTIVE_VIEW_READ_RECEIPT_REF_READ_RECEIPT_VIEW_REF_READ_RECEIPT_LEDGER_CHECKPOINT_ID =
  "platform_storage_kernel.active_view_read_receipt_ref_read_receipt_view_ref_read_receipt_ledger_checkpoint";

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerEntryFromReceipt(input: {
  receipt: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceipt;
  sequence?: number;
  previousLedgerDigest?: string;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerEntry {
  const sequence = input.sequence ?? 0;
  const ledgerDigest = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerDigest({
    receipt: input.receipt,
    sequence
  });
  return {
    id: `${input.receipt.id}.ledger.${sequence}`,
    kind: "platform_storage_kernel_active_view_read_receipt_ref_read_receipt_view_ref_read_receipt_ledger_entry",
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
    chainDigest: platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerChainDigest({
      ledgerDigest,
      previousLedgerDigest: input.previousLedgerDigest
    })
  };
}

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerEntriesFromReceipts(
  receipts: readonly PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceipt[]
): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerEntry[] {
  const orderedReceipts = [...receipts].sort(
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptOrder
  );
  const entries: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerEntry[] = [];
  for (const [sequence, receipt] of orderedReceipts.entries()) {
    entries.push(platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerEntryFromReceipt({
      receipt,
      sequence,
      previousLedgerDigest: entries[sequence - 1]?.ledgerDigest
    }));
  }
  return entries;
}

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerChainAuditFromEntries(input: {
  entries: readonly PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerEntry[];
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerChainAudit {
  const entries = [...input.entries].sort((left, right) => left.sequence - right.sequence);
  const issues = entries.flatMap((entry, index) =>
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerChainIssues(
      entry,
      entries[index - 1],
      index
    )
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

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerCheckpointFromEntries(input: {
  entries: readonly PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerEntry[];
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerCheckpoint {
  const entries = [...input.entries].sort((left, right) => left.sequence - right.sequence);
  const headEntry = entries[entries.length - 1];
  const chainAudit =
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerChainAuditFromEntries({ entries });
  return {
    id: PLATFORM_STORAGE_KERNEL_ACTIVE_VIEW_READ_RECEIPT_REF_READ_RECEIPT_VIEW_REF_READ_RECEIPT_LEDGER_CHECKPOINT_ID,
    kind: "platform_storage_kernel_active_view_read_receipt_ref_read_receipt_view_ref_read_receipt_ledger_checkpoint",
    status: chainAudit.status,
    entryCount: chainAudit.entryCount,
    issueCount: chainAudit.issueCount,
    ...(headEntry ? {
      headEntryId: headEntry.id,
      headSequence: headEntry.sequence,
      headLedgerDigest: headEntry.ledgerDigest,
      headChainDigest: headEntry.chainDigest
    } : {}),
    checkpointDigest: platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerCheckpointDigest({
      chainAudit,
      headEntry
    })
  };
}

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerCheckpointDriftAuditFromEntries(input: {
  entries: readonly PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerEntry[];
  expectedCheckpoint?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerCheckpoint;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerCheckpointDriftAudit {
  const actualCheckpoint =
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerCheckpointFromEntries(input);
  const expectedCheckpoint = input.expectedCheckpoint ?? actualCheckpoint;
  const issues = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerCheckpointDriftIssues(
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

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerCheckpointReconciliationGateFromEntries(input: {
  entries: readonly PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerEntry[];
  expectedCheckpoint?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerCheckpoint;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerCheckpointReconciliationGate {
  const chainAudit =
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerChainAuditFromEntries(input);
  const checkpointDrift =
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerCheckpointDriftAuditFromEntries(input);
  const blockers =
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerCheckpointReconciliationBlockers({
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

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerChainIssues(
  entry: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerEntry,
  previousEntry: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerEntry | undefined,
  expectedSequence: number
): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerChainIssue[] {
  const expectedPreviousLedgerDigest = previousEntry?.ledgerDigest;
  const expectedChainDigest = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerChainDigest({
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

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerCheckpointDriftIssues(
  expectedCheckpoint: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerCheckpoint,
  actualCheckpoint: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerCheckpoint
): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerCheckpointDriftIssue[] {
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

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerCheckpointReconciliationBlockers(input: {
  chainAudit: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerChainAudit;
  checkpointDrift: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerCheckpointDriftAudit;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerCheckpointReconciliationBlocker[] {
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

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerDigest(input: {
  receipt: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceipt;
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

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerChainDigest(input: {
  ledgerDigest: string;
  previousLedgerDigest?: string;
}): string {
  return [
    input.previousLedgerDigest ?? "root",
    input.ledgerDigest
  ].join("||");
}

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerCheckpointDigest(input: {
  chainAudit: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerChainAudit;
  headEntry?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerEntry;
}): string {
  return [
    input.chainAudit.entryCount,
    input.chainAudit.status,
    input.chainAudit.issueCount,
    input.headEntry?.id ?? "none",
    input.headEntry?.chainDigest ?? "root"
  ].join("||");
}

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptOrder(
  left: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceipt,
  right: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceipt
): number {
  return left.requestedAt.localeCompare(right.requestedAt) || left.id.localeCompare(right.id);
}

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptHeadViewFromEntries(input: {
  entries: readonly PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerEntry[];
  receiptLedgerGate: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerCheckpointReconciliationGate;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptView {
  return platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewFromEntries({
    entries: input.entries,
    receiptLedgerGate: input.receiptLedgerGate,
    target: { kind: "head" }
  });
}

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewFromEntries(input: {
  entries: readonly PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerEntry[];
  receiptLedgerGate: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerCheckpointReconciliationGate;
  target?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewTarget;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptView {
  const target = input.target ?? { kind: "head" };
  const entries = [...input.entries].sort((left, right) => left.sequence - right.sequence);
  const targetEntry = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewTargetEntry(
    entries,
    target
  );
  const candidateEntries = targetEntry ? entries.filter((entry) => entry.sequence <= targetEntry.sequence) : [];
  const checkpoint = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerCheckpointFromEntries({
    entries: candidateEntries
  });
  const issues = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewIssues({
    target,
    targetEntry,
    receiptLedgerGate: input.receiptLedgerGate
  });
  const trusted = issues.length === 0;
  const headEntry = candidateEntries[candidateEntries.length - 1];
  const view = {
    id: platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewId(target),
    kind: "platform_storage_kernel_active_view_read_receipt_ref_read_receipt_view_ref_read_receipt_view" as const,
    status: trusted ? "ready" as const : "partial" as const,
    targetKind: target.kind,
    ...platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewTargetFields(target),
    entryCount: entries.length,
    candidateEntryCount: candidateEntries.length,
    hiddenEntryCount: entries.length - candidateEntries.length,
    receiptLedgerCheckpointDecision: input.receiptLedgerGate.decision,
    receiptLedgerCheckpointBlockerCount: input.receiptLedgerGate.blockerCount,
    checkpoint,
    ...(headEntry ? {
      headEntryId: headEntry.id,
      headSequence: headEntry.sequence,
      headReceiptId: headEntry.receiptId,
      headLedgerDigest: headEntry.ledgerDigest,
      headChainDigest: headEntry.chainDigest
    } : {}),
    visibleReceiptIds: trusted ? candidateEntries.map((entry) => entry.receiptId) : [],
    acceptedReceiptIds: trusted
      ? candidateEntries.filter((entry) => entry.decision === "accept").map((entry) => entry.receiptId)
      : [],
    blockedReceiptIds: trusted
      ? candidateEntries.filter((entry) => entry.decision === "block").map((entry) => entry.receiptId)
      : [],
    issueCount: issues.length,
    issues
  };
  return {
    ...view,
    viewDigest: platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewDigest(view)
  };
}

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewDriftAudit(input: {
  actualView: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptView;
  expectedView?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptView;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewDriftAudit {
  const expectedView = input.expectedView ?? input.actualView;
  const issues = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewDriftIssues(
    expectedView,
    input.actualView
  );
  return {
    status: issues.length ? "partial" : "ready",
    ...(input.expectedView ? {
      viewId: input.expectedView.id,
      viewDigest: input.expectedView.viewDigest
    } : {}),
    expectedViewDigest: expectedView.viewDigest,
    actualViewDigest: input.actualView.viewDigest,
    issueCount: issues.length,
    changedViewCount: issues.length,
    issues
  };
}

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewReconciliationGate(input: {
  actualView: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptView;
  expectedView?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptView;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewReconciliationGate {
  const viewDrift = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewDriftAudit(input);
  const blockers = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewReconciliationBlockers({
    actualView: input.actualView,
    viewDrift
  });
  return {
    status: blockers.length ? "partial" : "ready",
    decision: blockers.length ? "block" : "accept",
    viewStatus: input.actualView.status,
    viewIssueCount: input.actualView.issueCount,
    viewDriftStatus: viewDrift.status,
    viewDriftIssueCount: viewDrift.issueCount,
    blockerCount: blockers.length,
    blockers
  };
}

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewTargetEntry(
  entries: readonly PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerEntry[],
  target: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewTarget
): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerEntry | undefined {
  if (target.kind === "head") {
    return entries[entries.length - 1];
  }
  if (target.kind === "sequence") {
    return entries.find((entry) => entry.sequence === target.sequence);
  }
  return entries.find((entry) => entry.receiptId === target.receiptId);
}

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewIssues(input: {
  target: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewTarget;
  targetEntry?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerEntry;
  receiptLedgerGate: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerCheckpointReconciliationGate;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewIssue[] {
  return [
    ...(!input.targetEntry ? [{
      issueType: "missing_target" as const,
      targetKind: input.target.kind,
      ...platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewTargetFields(input.target)
    }] : []),
    ...(input.receiptLedgerGate.decision !== "accept" ? [{
      issueType: "receipt_ledger_checkpoint_not_trusted" as const,
      targetKind: input.target.kind,
      ...platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewTargetFields(input.target),
      issueCount: Math.max(input.receiptLedgerGate.blockerCount, 1)
    }] : [])
  ];
}

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewDriftIssues(
  expectedView: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptView,
  actualView: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptView
): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewDriftIssue[] {
  if (expectedView.viewDigest === actualView.viewDigest) {
    return [];
  }
  return [{
    issueType: "changed_view",
    expectedDigest: expectedView.viewDigest,
    actualDigest: actualView.viewDigest,
    expectedHeadReceiptId: expectedView.headReceiptId,
    actualHeadReceiptId: actualView.headReceiptId,
    expectedVisibleReceiptCount: expectedView.visibleReceiptIds.length,
    actualVisibleReceiptCount: actualView.visibleReceiptIds.length,
    expectedAcceptedReceiptCount: expectedView.acceptedReceiptIds.length,
    actualAcceptedReceiptCount: actualView.acceptedReceiptIds.length
  }];
}

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewReconciliationBlockers(input: {
  actualView: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptView;
  viewDrift: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewDriftAudit;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewReconciliationBlocker[] {
  return [
    ...(input.actualView.status !== "ready" ? [{
      blockerType: "receipt_view_blocked" as const,
      issueCount: Math.max(input.actualView.issueCount, 1)
    }] : []),
    ...(input.viewDrift.issueCount > 0 ? [{
      blockerType: "view_drift" as const,
      issueCount: input.viewDrift.issueCount
    }] : [])
  ];
}

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewTargetFields(
  target: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewTarget
): Pick<PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptView, "targetSequence" | "targetReceiptId"> {
  if (target.kind === "sequence") {
    return { targetSequence: target.sequence };
  }
  if (target.kind === "receipt") {
    return { targetReceiptId: target.receiptId };
  }
  return {};
}

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewId(
  target: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewTarget
): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptView["id"] {
  if (target.kind === "sequence") {
    return `platform_storage_kernel.active_view_read_receipt_ref_read_receipt_view_ref_read_receipt_view.sequence.${target.sequence}`;
  }
  if (target.kind === "receipt") {
    return `platform_storage_kernel.active_view_read_receipt_ref_read_receipt_view_ref_read_receipt_view.receipt.${target.receiptId}`;
  }
  return "platform_storage_kernel.active_view_read_receipt_ref_read_receipt_view_ref_read_receipt_view.head";
}

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewDigest(
  view: Omit<PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptView, "viewDigest">
): string {
  return [
    view.status,
    view.targetKind,
    view.targetSequence ?? "",
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewDigestValue(view.targetReceiptId),
    view.entryCount,
    view.candidateEntryCount,
    view.hiddenEntryCount,
    view.receiptLedgerCheckpointDecision,
    view.receiptLedgerCheckpointBlockerCount,
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewDigestValue(
      view.checkpoint.checkpointDigest
    ),
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewDigestValue(view.headEntryId),
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewDigestValue(view.headChainDigest),
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewListDigest(view.visibleReceiptIds),
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewListDigest(view.acceptedReceiptIds),
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewListDigest(view.blockedReceiptIds),
    view.issueCount,
    ...view.issues.map((issue) => `${issue.issueType}:${issue.issueCount ?? 0}`)
  ].join("||");
}

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewListDigest(
  values: readonly string[]
): string {
  return [
    values.length,
    ...values.map(platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewDigestValue)
  ].join("|");
}

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewDigestValue(
  value: string | undefined
): string {
  if (!value) {
    return "";
  }
  return [
    value.length,
    value.slice(0, 64),
    value.slice(-64)
  ].join(":");
}
