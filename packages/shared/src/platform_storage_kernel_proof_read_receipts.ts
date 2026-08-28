import type { PlatformKernelCatalogCoverageStatus } from "./platform_kernel_catalog.js";
import type {
  PlatformStorageKernelActiveViewReadReceipt,
  PlatformStorageKernelActiveViewReadReceiptId
} from "./platform_storage_kernel_proof_active_view_reads.js";

export type PlatformStorageKernelActiveViewReadReceiptLedgerEntryId =
  `${PlatformStorageKernelActiveViewReadReceiptId}.ledger.${number}`;
export type PlatformStorageKernelActiveViewReadReceiptLedgerCheckpointId =
  "platform_storage_kernel.active_view_read_receipt_ledger_checkpoint";
export type PlatformStorageKernelActiveViewReadReceiptLedgerChainIssueType =
  | "non_contiguous_sequence"
  | "broken_previous_digest"
  | "broken_chain_digest";
export type PlatformStorageKernelActiveViewReadReceiptLedgerCheckpointDriftIssueType =
  "changed_checkpoint";
export type PlatformStorageKernelActiveViewReadReceiptLedgerCheckpointReconciliationDecision =
  | "accept"
  | "block";
export type PlatformStorageKernelActiveViewReadReceiptLedgerCheckpointReconciliationBlockerType =
  | "ledger_chain_issue"
  | "checkpoint_drift";

export type PlatformStorageKernelActiveViewReadReceiptViewId =
  `platform_storage_kernel.active_view_read_receipt_view.${string}`;
export type PlatformStorageKernelActiveViewReadReceiptViewTargetKind =
  | "head"
  | "sequence"
  | "receipt";
export type PlatformStorageKernelActiveViewReadReceiptViewIssueType =
  | "missing_target"
  | "receipt_ledger_checkpoint_not_trusted";
export type PlatformStorageKernelActiveViewReadReceiptViewDriftIssueType =
  "changed_view";
export type PlatformStorageKernelActiveViewReadReceiptViewReconciliationDecision =
  | "accept"
  | "block";
export type PlatformStorageKernelActiveViewReadReceiptViewReconciliationBlockerType =
  | "receipt_view_blocked"
  | "view_drift";

export type PlatformStorageKernelActiveViewReadReceiptViewTarget =
  | { kind: "head" }
  | { kind: "sequence"; sequence: number }
  | { kind: "receipt"; receiptId: PlatformStorageKernelActiveViewReadReceiptId };

export interface PlatformStorageKernelActiveViewReadReceiptLedgerEntry {
  id: PlatformStorageKernelActiveViewReadReceiptLedgerEntryId;
  kind: "platform_storage_kernel_active_view_read_receipt_ledger_entry";
  sequence: number;
  receiptId: PlatformStorageKernelActiveViewReadReceiptId;
  readId: PlatformStorageKernelActiveViewReadReceipt["readId"];
  snapshotId: PlatformStorageKernelActiveViewReadReceipt["snapshotId"];
  refId: PlatformStorageKernelActiveViewReadReceipt["refId"];
  viewId: PlatformStorageKernelActiveViewReadReceipt["viewId"];
  decision: PlatformStorageKernelActiveViewReadReceipt["decision"];
  readerId: string;
  surfaceId: string;
  requestedAt: string;
  receiptDigest: string;
  readableTransactionCount: number;
  blockerCount: number;
  previousLedgerDigest?: string;
  ledgerDigest: string;
  chainDigest: string;
}

export interface PlatformStorageKernelActiveViewReadReceiptLedgerChainIssue {
  issueType: PlatformStorageKernelActiveViewReadReceiptLedgerChainIssueType;
  entryId: PlatformStorageKernelActiveViewReadReceiptLedgerEntryId;
  expectedSequence?: number;
  actualSequence?: number;
  expectedPreviousLedgerDigest?: string;
  actualPreviousLedgerDigest?: string;
  expectedChainDigest?: string;
  actualChainDigest?: string;
}

export interface PlatformStorageKernelActiveViewReadReceiptLedgerChainAudit {
  status: PlatformKernelCatalogCoverageStatus;
  entryCount: number;
  issueCount: number;
  nonContiguousSequenceCount: number;
  brokenPreviousDigestCount: number;
  brokenChainDigestCount: number;
  issues: PlatformStorageKernelActiveViewReadReceiptLedgerChainIssue[];
}

export interface PlatformStorageKernelActiveViewReadReceiptLedgerCheckpoint {
  id: PlatformStorageKernelActiveViewReadReceiptLedgerCheckpointId;
  kind: "platform_storage_kernel_active_view_read_receipt_ledger_checkpoint";
  status: PlatformKernelCatalogCoverageStatus;
  entryCount: number;
  issueCount: number;
  headEntryId?: PlatformStorageKernelActiveViewReadReceiptLedgerEntryId;
  headSequence?: number;
  headLedgerDigest?: string;
  headChainDigest?: string;
  checkpointDigest: string;
}

export interface PlatformStorageKernelActiveViewReadReceiptLedgerCheckpointDriftIssue {
  issueType: PlatformStorageKernelActiveViewReadReceiptLedgerCheckpointDriftIssueType;
  expectedDigest: string;
  actualDigest: string;
  expectedEntryCount: number;
  actualEntryCount: number;
  expectedIssueCount: number;
  actualIssueCount: number;
  expectedHeadChainDigest?: string;
  actualHeadChainDigest?: string;
}

export interface PlatformStorageKernelActiveViewReadReceiptLedgerCheckpointDriftAudit {
  status: PlatformKernelCatalogCoverageStatus;
  checkpointId?: PlatformStorageKernelActiveViewReadReceiptLedgerCheckpointId;
  checkpointDigest?: string;
  expectedCheckpointDigest: string;
  actualCheckpointDigest: string;
  issueCount: number;
  changedCheckpointCount: number;
  issues: PlatformStorageKernelActiveViewReadReceiptLedgerCheckpointDriftIssue[];
}

export interface PlatformStorageKernelActiveViewReadReceiptLedgerCheckpointReconciliationBlocker {
  blockerType: PlatformStorageKernelActiveViewReadReceiptLedgerCheckpointReconciliationBlockerType;
  issueCount: number;
}

export interface PlatformStorageKernelActiveViewReadReceiptLedgerCheckpointReconciliationGate {
  status: PlatformKernelCatalogCoverageStatus;
  decision: PlatformStorageKernelActiveViewReadReceiptLedgerCheckpointReconciliationDecision;
  chainAuditStatus: PlatformKernelCatalogCoverageStatus;
  chainAuditIssueCount: number;
  checkpointDriftStatus: PlatformKernelCatalogCoverageStatus;
  checkpointDriftIssueCount: number;
  blockerCount: number;
  blockers: PlatformStorageKernelActiveViewReadReceiptLedgerCheckpointReconciliationBlocker[];
}

export interface PlatformStorageKernelActiveViewReadReceiptViewIssue {
  issueType: PlatformStorageKernelActiveViewReadReceiptViewIssueType;
  targetKind: PlatformStorageKernelActiveViewReadReceiptViewTargetKind;
  targetSequence?: number;
  targetReceiptId?: PlatformStorageKernelActiveViewReadReceiptId;
  issueCount?: number;
}

export interface PlatformStorageKernelActiveViewReadReceiptView {
  id: PlatformStorageKernelActiveViewReadReceiptViewId;
  kind: "platform_storage_kernel_active_view_read_receipt_view";
  status: PlatformKernelCatalogCoverageStatus;
  targetKind: PlatformStorageKernelActiveViewReadReceiptViewTargetKind;
  targetSequence?: number;
  targetReceiptId?: PlatformStorageKernelActiveViewReadReceiptId;
  entryCount: number;
  candidateEntryCount: number;
  hiddenEntryCount: number;
  receiptLedgerCheckpointDecision: PlatformStorageKernelActiveViewReadReceiptLedgerCheckpointReconciliationDecision;
  receiptLedgerCheckpointBlockerCount: number;
  checkpoint: PlatformStorageKernelActiveViewReadReceiptLedgerCheckpoint;
  headEntryId?: PlatformStorageKernelActiveViewReadReceiptLedgerEntry["id"];
  headSequence?: number;
  headReceiptId?: PlatformStorageKernelActiveViewReadReceiptId;
  headLedgerDigest?: string;
  headChainDigest?: string;
  visibleReceiptIds: PlatformStorageKernelActiveViewReadReceiptId[];
  acceptedReceiptIds: PlatformStorageKernelActiveViewReadReceiptId[];
  blockedReceiptIds: PlatformStorageKernelActiveViewReadReceiptId[];
  issueCount: number;
  issues: PlatformStorageKernelActiveViewReadReceiptViewIssue[];
  viewDigest: string;
}

export interface PlatformStorageKernelActiveViewReadReceiptViewDriftIssue {
  issueType: PlatformStorageKernelActiveViewReadReceiptViewDriftIssueType;
  expectedDigest: string;
  actualDigest: string;
  expectedHeadReceiptId?: PlatformStorageKernelActiveViewReadReceiptId;
  actualHeadReceiptId?: PlatformStorageKernelActiveViewReadReceiptId;
  expectedVisibleReceiptCount: number;
  actualVisibleReceiptCount: number;
  expectedAcceptedReceiptCount: number;
  actualAcceptedReceiptCount: number;
}

export interface PlatformStorageKernelActiveViewReadReceiptViewDriftAudit {
  status: PlatformKernelCatalogCoverageStatus;
  viewId?: PlatformStorageKernelActiveViewReadReceiptViewId;
  viewDigest?: string;
  expectedViewDigest: string;
  actualViewDigest: string;
  issueCount: number;
  changedViewCount: number;
  issues: PlatformStorageKernelActiveViewReadReceiptViewDriftIssue[];
}

export interface PlatformStorageKernelActiveViewReadReceiptViewReconciliationBlocker {
  blockerType: PlatformStorageKernelActiveViewReadReceiptViewReconciliationBlockerType;
  issueCount: number;
}

export interface PlatformStorageKernelActiveViewReadReceiptViewReconciliationGate {
  status: PlatformKernelCatalogCoverageStatus;
  decision: PlatformStorageKernelActiveViewReadReceiptViewReconciliationDecision;
  viewStatus: PlatformKernelCatalogCoverageStatus;
  viewIssueCount: number;
  viewDriftStatus: PlatformKernelCatalogCoverageStatus;
  viewDriftIssueCount: number;
  blockerCount: number;
  blockers: PlatformStorageKernelActiveViewReadReceiptViewReconciliationBlocker[];
}

const PLATFORM_STORAGE_KERNEL_ACTIVE_VIEW_READ_RECEIPT_LEDGER_CHECKPOINT_ID =
  "platform_storage_kernel.active_view_read_receipt_ledger_checkpoint";

export function platformStorageKernelActiveViewReadReceiptLedgerEntryFromReceipt(input: {
  receipt: PlatformStorageKernelActiveViewReadReceipt;
  sequence?: number;
  previousLedgerDigest?: string;
}): PlatformStorageKernelActiveViewReadReceiptLedgerEntry {
  const sequence = input.sequence ?? 0;
  const ledgerDigest = platformStorageKernelActiveViewReadReceiptLedgerDigest({
    receipt: input.receipt,
    sequence
  });
  return {
    id: `${input.receipt.id}.ledger.${sequence}`,
    kind: "platform_storage_kernel_active_view_read_receipt_ledger_entry",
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
    readableTransactionCount: input.receipt.readableTransactionIds.length,
    blockerCount: input.receipt.blockerCount,
    ...(input.previousLedgerDigest ? { previousLedgerDigest: input.previousLedgerDigest } : {}),
    ledgerDigest,
    chainDigest: platformStorageKernelActiveViewReadReceiptLedgerChainDigest({
      ledgerDigest,
      previousLedgerDigest: input.previousLedgerDigest
    })
  };
}

export function platformStorageKernelActiveViewReadReceiptLedgerEntriesFromReceipts(
  receipts: readonly PlatformStorageKernelActiveViewReadReceipt[]
): PlatformStorageKernelActiveViewReadReceiptLedgerEntry[] {
  const orderedReceipts = [...receipts].sort(platformStorageKernelActiveViewReadReceiptOrder);
  const entries: PlatformStorageKernelActiveViewReadReceiptLedgerEntry[] = [];
  for (const [sequence, receipt] of orderedReceipts.entries()) {
    entries.push(platformStorageKernelActiveViewReadReceiptLedgerEntryFromReceipt({
      receipt,
      sequence,
      previousLedgerDigest: entries[sequence - 1]?.ledgerDigest
    }));
  }
  return entries;
}

export function platformStorageKernelActiveViewReadReceiptLedgerChainAuditFromEntries(input: {
  entries: readonly PlatformStorageKernelActiveViewReadReceiptLedgerEntry[];
}): PlatformStorageKernelActiveViewReadReceiptLedgerChainAudit {
  const entries = [...input.entries].sort((left, right) => left.sequence - right.sequence);
  const issues = entries.flatMap((entry, index) =>
    platformStorageKernelActiveViewReadReceiptLedgerChainIssues(entry, entries[index - 1], index)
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

export function platformStorageKernelActiveViewReadReceiptLedgerCheckpointFromEntries(input: {
  entries: readonly PlatformStorageKernelActiveViewReadReceiptLedgerEntry[];
}): PlatformStorageKernelActiveViewReadReceiptLedgerCheckpoint {
  const entries = [...input.entries].sort((left, right) => left.sequence - right.sequence);
  const headEntry = entries[entries.length - 1];
  const chainAudit = platformStorageKernelActiveViewReadReceiptLedgerChainAuditFromEntries({ entries });
  return {
    id: PLATFORM_STORAGE_KERNEL_ACTIVE_VIEW_READ_RECEIPT_LEDGER_CHECKPOINT_ID,
    kind: "platform_storage_kernel_active_view_read_receipt_ledger_checkpoint",
    status: chainAudit.status,
    entryCount: chainAudit.entryCount,
    issueCount: chainAudit.issueCount,
    ...(headEntry ? {
      headEntryId: headEntry.id,
      headSequence: headEntry.sequence,
      headLedgerDigest: headEntry.ledgerDigest,
      headChainDigest: headEntry.chainDigest
    } : {}),
    checkpointDigest: platformStorageKernelActiveViewReadReceiptLedgerCheckpointDigest({
      chainAudit,
      headEntry
    })
  };
}

export function platformStorageKernelActiveViewReadReceiptLedgerCheckpointDriftAuditFromEntries(input: {
  entries: readonly PlatformStorageKernelActiveViewReadReceiptLedgerEntry[];
  expectedCheckpoint?: PlatformStorageKernelActiveViewReadReceiptLedgerCheckpoint;
}): PlatformStorageKernelActiveViewReadReceiptLedgerCheckpointDriftAudit {
  const actualCheckpoint = platformStorageKernelActiveViewReadReceiptLedgerCheckpointFromEntries(input);
  const expectedCheckpoint = input.expectedCheckpoint ?? actualCheckpoint;
  const issues = platformStorageKernelActiveViewReadReceiptLedgerCheckpointDriftIssues(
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

export function platformStorageKernelActiveViewReadReceiptLedgerCheckpointReconciliationGateFromEntries(input: {
  entries: readonly PlatformStorageKernelActiveViewReadReceiptLedgerEntry[];
  expectedCheckpoint?: PlatformStorageKernelActiveViewReadReceiptLedgerCheckpoint;
}): PlatformStorageKernelActiveViewReadReceiptLedgerCheckpointReconciliationGate {
  const chainAudit = platformStorageKernelActiveViewReadReceiptLedgerChainAuditFromEntries(input);
  const checkpointDrift = platformStorageKernelActiveViewReadReceiptLedgerCheckpointDriftAuditFromEntries(input);
  const blockers = platformStorageKernelActiveViewReadReceiptLedgerCheckpointReconciliationBlockers({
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

export function platformStorageKernelActiveViewReadReceiptHeadViewFromEntries(input: {
  entries: readonly PlatformStorageKernelActiveViewReadReceiptLedgerEntry[];
  receiptLedgerGate: PlatformStorageKernelActiveViewReadReceiptLedgerCheckpointReconciliationGate;
}): PlatformStorageKernelActiveViewReadReceiptView {
  return platformStorageKernelActiveViewReadReceiptViewFromEntries({
    entries: input.entries,
    receiptLedgerGate: input.receiptLedgerGate,
    target: { kind: "head" }
  });
}

export function platformStorageKernelActiveViewReadReceiptViewFromEntries(input: {
  entries: readonly PlatformStorageKernelActiveViewReadReceiptLedgerEntry[];
  receiptLedgerGate: PlatformStorageKernelActiveViewReadReceiptLedgerCheckpointReconciliationGate;
  target?: PlatformStorageKernelActiveViewReadReceiptViewTarget;
}): PlatformStorageKernelActiveViewReadReceiptView {
  const target = input.target ?? { kind: "head" };
  const entries = [...input.entries].sort((left, right) => left.sequence - right.sequence);
  const targetEntry = platformStorageKernelActiveViewReadReceiptViewTargetEntry(entries, target);
  const candidateEntries = targetEntry ? entries.filter((entry) => entry.sequence <= targetEntry.sequence) : [];
  const checkpoint = platformStorageKernelActiveViewReadReceiptLedgerCheckpointFromEntries({
    entries: candidateEntries
  });
  const issues = platformStorageKernelActiveViewReadReceiptViewIssues({
    target,
    targetEntry,
    receiptLedgerGate: input.receiptLedgerGate
  });
  const trusted = issues.length === 0;
  const headEntry = candidateEntries[candidateEntries.length - 1];
  const view = {
    id: platformStorageKernelActiveViewReadReceiptViewId(target),
    kind: "platform_storage_kernel_active_view_read_receipt_view" as const,
    status: trusted ? "ready" as const : "partial" as const,
    targetKind: target.kind,
    ...platformStorageKernelActiveViewReadReceiptViewTargetFields(target),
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
    viewDigest: platformStorageKernelActiveViewReadReceiptViewDigest(view)
  };
}

export function platformStorageKernelActiveViewReadReceiptViewDriftAudit(input: {
  actualView: PlatformStorageKernelActiveViewReadReceiptView;
  expectedView?: PlatformStorageKernelActiveViewReadReceiptView;
}): PlatformStorageKernelActiveViewReadReceiptViewDriftAudit {
  const expectedView = input.expectedView ?? input.actualView;
  const issues = platformStorageKernelActiveViewReadReceiptViewDriftIssues(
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

export function platformStorageKernelActiveViewReadReceiptViewReconciliationGate(input: {
  actualView: PlatformStorageKernelActiveViewReadReceiptView;
  expectedView?: PlatformStorageKernelActiveViewReadReceiptView;
}): PlatformStorageKernelActiveViewReadReceiptViewReconciliationGate {
  const viewDrift = platformStorageKernelActiveViewReadReceiptViewDriftAudit(input);
  const blockers = platformStorageKernelActiveViewReadReceiptViewReconciliationBlockers({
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

function platformStorageKernelActiveViewReadReceiptLedgerChainIssues(
  entry: PlatformStorageKernelActiveViewReadReceiptLedgerEntry,
  previousEntry: PlatformStorageKernelActiveViewReadReceiptLedgerEntry | undefined,
  expectedSequence: number
): PlatformStorageKernelActiveViewReadReceiptLedgerChainIssue[] {
  const expectedPreviousLedgerDigest = previousEntry?.ledgerDigest;
  const expectedChainDigest = platformStorageKernelActiveViewReadReceiptLedgerChainDigest({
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

function platformStorageKernelActiveViewReadReceiptLedgerCheckpointDriftIssues(
  expectedCheckpoint: PlatformStorageKernelActiveViewReadReceiptLedgerCheckpoint,
  actualCheckpoint: PlatformStorageKernelActiveViewReadReceiptLedgerCheckpoint
): PlatformStorageKernelActiveViewReadReceiptLedgerCheckpointDriftIssue[] {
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

function platformStorageKernelActiveViewReadReceiptLedgerCheckpointReconciliationBlockers(input: {
  chainAudit: PlatformStorageKernelActiveViewReadReceiptLedgerChainAudit;
  checkpointDrift: PlatformStorageKernelActiveViewReadReceiptLedgerCheckpointDriftAudit;
}): PlatformStorageKernelActiveViewReadReceiptLedgerCheckpointReconciliationBlocker[] {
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

function platformStorageKernelActiveViewReadReceiptViewTargetEntry(
  entries: readonly PlatformStorageKernelActiveViewReadReceiptLedgerEntry[],
  target: PlatformStorageKernelActiveViewReadReceiptViewTarget
): PlatformStorageKernelActiveViewReadReceiptLedgerEntry | undefined {
  if (target.kind === "head") {
    return entries[entries.length - 1];
  }
  if (target.kind === "sequence") {
    return entries.find((entry) => entry.sequence === target.sequence);
  }
  return entries.find((entry) => entry.receiptId === target.receiptId);
}

function platformStorageKernelActiveViewReadReceiptViewIssues(input: {
  target: PlatformStorageKernelActiveViewReadReceiptViewTarget;
  targetEntry?: PlatformStorageKernelActiveViewReadReceiptLedgerEntry;
  receiptLedgerGate: PlatformStorageKernelActiveViewReadReceiptLedgerCheckpointReconciliationGate;
}): PlatformStorageKernelActiveViewReadReceiptViewIssue[] {
  return [
    ...(!input.targetEntry ? [{
      issueType: "missing_target" as const,
      targetKind: input.target.kind,
      ...platformStorageKernelActiveViewReadReceiptViewTargetFields(input.target)
    }] : []),
    ...(input.receiptLedgerGate.decision !== "accept" ? [{
      issueType: "receipt_ledger_checkpoint_not_trusted" as const,
      targetKind: input.target.kind,
      ...platformStorageKernelActiveViewReadReceiptViewTargetFields(input.target),
      issueCount: Math.max(input.receiptLedgerGate.blockerCount, 1)
    }] : [])
  ];
}

function platformStorageKernelActiveViewReadReceiptViewDriftIssues(
  expectedView: PlatformStorageKernelActiveViewReadReceiptView,
  actualView: PlatformStorageKernelActiveViewReadReceiptView
): PlatformStorageKernelActiveViewReadReceiptViewDriftIssue[] {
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

function platformStorageKernelActiveViewReadReceiptViewReconciliationBlockers(input: {
  actualView: PlatformStorageKernelActiveViewReadReceiptView;
  viewDrift: PlatformStorageKernelActiveViewReadReceiptViewDriftAudit;
}): PlatformStorageKernelActiveViewReadReceiptViewReconciliationBlocker[] {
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

function platformStorageKernelActiveViewReadReceiptLedgerDigest(input: {
  receipt: PlatformStorageKernelActiveViewReadReceipt;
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
    input.receipt.readableTransactionIds.length,
    input.receipt.blockerCount,
    input.receipt.receiptDigest
  ].join("||");
}

function platformStorageKernelActiveViewReadReceiptLedgerChainDigest(input: {
  ledgerDigest: string;
  previousLedgerDigest?: string;
}): string {
  return [
    input.previousLedgerDigest ?? "root",
    input.ledgerDigest
  ].join("||");
}

function platformStorageKernelActiveViewReadReceiptLedgerCheckpointDigest(input: {
  chainAudit: PlatformStorageKernelActiveViewReadReceiptLedgerChainAudit;
  headEntry?: PlatformStorageKernelActiveViewReadReceiptLedgerEntry;
}): string {
  return [
    input.chainAudit.entryCount,
    input.chainAudit.status,
    input.chainAudit.issueCount,
    input.headEntry?.id ?? "none",
    input.headEntry?.chainDigest ?? "root"
  ].join("||");
}

function platformStorageKernelActiveViewReadReceiptViewTargetFields(
  target: PlatformStorageKernelActiveViewReadReceiptViewTarget
): Pick<PlatformStorageKernelActiveViewReadReceiptView, "targetSequence" | "targetReceiptId"> {
  if (target.kind === "sequence") {
    return { targetSequence: target.sequence };
  }
  if (target.kind === "receipt") {
    return { targetReceiptId: target.receiptId };
  }
  return {};
}

function platformStorageKernelActiveViewReadReceiptViewId(
  target: PlatformStorageKernelActiveViewReadReceiptViewTarget
): PlatformStorageKernelActiveViewReadReceiptView["id"] {
  if (target.kind === "sequence") {
    return `platform_storage_kernel.active_view_read_receipt_view.sequence.${target.sequence}`;
  }
  if (target.kind === "receipt") {
    return `platform_storage_kernel.active_view_read_receipt_view.receipt.${target.receiptId}`;
  }
  return "platform_storage_kernel.active_view_read_receipt_view.head";
}

function platformStorageKernelActiveViewReadReceiptViewDigest(
  view: Omit<PlatformStorageKernelActiveViewReadReceiptView, "viewDigest">
): string {
  return [
    view.status,
    view.targetKind,
    view.targetSequence ?? "",
    view.targetReceiptId ?? "",
    view.entryCount,
    view.candidateEntryCount,
    view.hiddenEntryCount,
    view.receiptLedgerCheckpointDecision,
    view.receiptLedgerCheckpointBlockerCount,
    view.checkpoint.checkpointDigest,
    view.headEntryId ?? "",
    view.headChainDigest ?? "",
    view.visibleReceiptIds.join("|"),
    view.acceptedReceiptIds.join("|"),
    view.blockedReceiptIds.join("|"),
    view.issueCount,
    ...view.issues.map((issue) => `${issue.issueType}:${issue.issueCount ?? 0}`)
  ].join("||");
}

function platformStorageKernelActiveViewReadReceiptOrder(
  left: PlatformStorageKernelActiveViewReadReceipt,
  right: PlatformStorageKernelActiveViewReadReceipt
): number {
  return left.requestedAt.localeCompare(right.requestedAt) || left.id.localeCompare(right.id);
}
