import type {
  PlatformKernelCatalogCoverageStatus
} from "./platform_kernel_catalog.js";
import type {
  PlatformStorageKernelActiveViewReadReceiptId
} from "./platform_storage_kernel_proof_active_view_reads.js";
import type {
  PlatformStorageKernelActiveViewReadReceiptView,
  PlatformStorageKernelActiveViewReadReceiptViewId
} from "./platform_storage_kernel_proof_read_receipts.js";
import type {
  PlatformStorageKernelActiveViewReadReceiptRefId,
  PlatformStorageKernelActiveViewReadReceiptRefTrustBlocker,
  PlatformStorageKernelActiveViewReadReceiptRefTrustDecision,
  PlatformStorageKernelActiveViewReadReceiptRefTrustGate,
  PlatformStorageKernelActiveViewReadReceiptRefTrustGateId
} from "./platform_storage_kernel_proof_receipt_refs.js";

export type PlatformStorageKernelActiveViewReadReceiptRefSnapshotId =
  `platform_storage_kernel.active_view_read_receipt_ref_snapshot.${string}`;
export type PlatformStorageKernelActiveViewReadReceiptRefSnapshotDriftIssueType =
  "changed_snapshot";
export type PlatformStorageKernelActiveViewReadReceiptRefSnapshotReconciliationBlockerType =
  | "trust_gate_blocked"
  | "snapshot_drift";

export interface PlatformStorageKernelActiveViewReadReceiptRefSnapshot {
  id: PlatformStorageKernelActiveViewReadReceiptRefSnapshotId;
  kind: "platform_storage_kernel_active_view_read_receipt_ref_snapshot";
  status: PlatformKernelCatalogCoverageStatus;
  decision: PlatformStorageKernelActiveViewReadReceiptRefTrustDecision;
  trusted: boolean;
  trustGateId: PlatformStorageKernelActiveViewReadReceiptRefTrustGateId;
  trustGateDigest: string;
  refId: PlatformStorageKernelActiveViewReadReceiptRefId;
  refDigest: string;
  viewId: PlatformStorageKernelActiveViewReadReceiptViewId;
  viewDigest: string;
  receiptCheckpointDigest: string;
  headSequence?: number;
  headReceiptId?: PlatformStorageKernelActiveViewReadReceiptId;
  visibleReceiptIds: PlatformStorageKernelActiveViewReadReceiptId[];
  acceptedReceiptIds: PlatformStorageKernelActiveViewReadReceiptId[];
  blockedReceiptIds: PlatformStorageKernelActiveViewReadReceiptId[];
  blockerCount: number;
  blockers: PlatformStorageKernelActiveViewReadReceiptRefTrustBlocker[];
  generatedAt: string;
  snapshotDigest: string;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefSnapshotDriftIssue {
  issueType: PlatformStorageKernelActiveViewReadReceiptRefSnapshotDriftIssueType;
  expectedDigest: string;
  actualDigest: string;
  expectedTrusted: boolean;
  actualTrusted: boolean;
  expectedHeadReceiptId?: PlatformStorageKernelActiveViewReadReceiptId;
  actualHeadReceiptId?: PlatformStorageKernelActiveViewReadReceiptId;
  expectedVisibleReceiptCount: number;
  actualVisibleReceiptCount: number;
  expectedAcceptedReceiptCount: number;
  actualAcceptedReceiptCount: number;
  expectedBlockedReceiptCount: number;
  actualBlockedReceiptCount: number;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefSnapshotDriftAudit {
  status: PlatformKernelCatalogCoverageStatus;
  snapshotId?: PlatformStorageKernelActiveViewReadReceiptRefSnapshotId;
  snapshotDigest?: string;
  expectedSnapshotDigest: string;
  actualSnapshotDigest: string;
  issueCount: number;
  changedSnapshotCount: number;
  issues: PlatformStorageKernelActiveViewReadReceiptRefSnapshotDriftIssue[];
}

export interface PlatformStorageKernelActiveViewReadReceiptRefSnapshotReconciliationBlocker {
  blockerType: PlatformStorageKernelActiveViewReadReceiptRefSnapshotReconciliationBlockerType;
  issueCount: number;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefSnapshotReconciliationGate {
  status: PlatformKernelCatalogCoverageStatus;
  decision: PlatformStorageKernelActiveViewReadReceiptRefTrustDecision;
  trustGateDecision: PlatformStorageKernelActiveViewReadReceiptRefTrustDecision;
  trustGateBlockerCount: number;
  snapshotDriftStatus: PlatformKernelCatalogCoverageStatus;
  snapshotDriftIssueCount: number;
  blockerCount: number;
  blockers: PlatformStorageKernelActiveViewReadReceiptRefSnapshotReconciliationBlocker[];
}

export type PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerEntryId =
  `${PlatformStorageKernelActiveViewReadReceiptRefSnapshotId}.ledger.${number}`;
export type PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerCheckpointId =
  "platform_storage_kernel.active_view_read_receipt_ref_snapshot_ledger_checkpoint";
export type PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerChainIssueType =
  | "non_contiguous_sequence"
  | "broken_previous_digest"
  | "broken_chain_digest";
export type PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerCheckpointDriftIssueType =
  "changed_checkpoint";
export type PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerCheckpointReconciliationDecision =
  | "accept"
  | "block";
export type PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerCheckpointReconciliationBlockerType =
  | "ledger_chain_issue"
  | "checkpoint_drift";

export interface PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerEntry {
  id: PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerEntryId;
  kind: "platform_storage_kernel_active_view_read_receipt_ref_snapshot_ledger_entry";
  sequence: number;
  snapshotId: PlatformStorageKernelActiveViewReadReceiptRefSnapshotId;
  refId: PlatformStorageKernelActiveViewReadReceiptRefSnapshot["refId"];
  viewId: PlatformStorageKernelActiveViewReadReceiptRefSnapshot["viewId"];
  decision: PlatformStorageKernelActiveViewReadReceiptRefTrustDecision;
  trusted: boolean;
  generatedAt: string;
  snapshotDigest: string;
  visibleReceiptCount: number;
  acceptedReceiptCount: number;
  blockedReceiptCount: number;
  blockerCount: number;
  previousLedgerDigest?: string;
  ledgerDigest: string;
  chainDigest: string;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerChainIssue {
  issueType: PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerChainIssueType;
  entryId: PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerEntryId;
  expectedSequence?: number;
  actualSequence?: number;
  expectedPreviousLedgerDigest?: string;
  actualPreviousLedgerDigest?: string;
  expectedChainDigest?: string;
  actualChainDigest?: string;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerChainAudit {
  status: PlatformKernelCatalogCoverageStatus;
  entryCount: number;
  issueCount: number;
  nonContiguousSequenceCount: number;
  brokenPreviousDigestCount: number;
  brokenChainDigestCount: number;
  issues: PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerChainIssue[];
}

export interface PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerCheckpoint {
  id: PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerCheckpointId;
  kind: "platform_storage_kernel_active_view_read_receipt_ref_snapshot_ledger_checkpoint";
  status: PlatformKernelCatalogCoverageStatus;
  entryCount: number;
  issueCount: number;
  headEntryId?: PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerEntryId;
  headSequence?: number;
  headLedgerDigest?: string;
  headChainDigest?: string;
  checkpointDigest: string;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerCheckpointDriftIssue {
  issueType: PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerCheckpointDriftIssueType;
  expectedDigest: string;
  actualDigest: string;
  expectedEntryCount: number;
  actualEntryCount: number;
  expectedIssueCount: number;
  actualIssueCount: number;
  expectedHeadChainDigest?: string;
  actualHeadChainDigest?: string;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerCheckpointDriftAudit {
  status: PlatformKernelCatalogCoverageStatus;
  checkpointId?: PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerCheckpointId;
  checkpointDigest?: string;
  expectedCheckpointDigest: string;
  actualCheckpointDigest: string;
  issueCount: number;
  changedCheckpointCount: number;
  issues: PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerCheckpointDriftIssue[];
}

export interface PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerCheckpointReconciliationBlocker {
  blockerType: PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerCheckpointReconciliationBlockerType;
  issueCount: number;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerCheckpointReconciliationGate {
  status: PlatformKernelCatalogCoverageStatus;
  decision: PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerCheckpointReconciliationDecision;
  chainAuditStatus: PlatformKernelCatalogCoverageStatus;
  chainAuditIssueCount: number;
  checkpointDriftStatus: PlatformKernelCatalogCoverageStatus;
  checkpointDriftIssueCount: number;
  blockerCount: number;
  blockers: PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerCheckpointReconciliationBlocker[];
}

export function platformStorageKernelActiveViewReadReceiptRefSnapshotFromTrustGate(input: {
  gate: PlatformStorageKernelActiveViewReadReceiptRefTrustGate;
  view: PlatformStorageKernelActiveViewReadReceiptView;
  generatedAt: string;
}): PlatformStorageKernelActiveViewReadReceiptRefSnapshot {
  const trusted = input.gate.decision === "accept";
  const snapshot = {
    id: platformStorageKernelActiveViewReadReceiptRefSnapshotId(input.gate),
    kind: "platform_storage_kernel_active_view_read_receipt_ref_snapshot" as const,
    status: input.gate.status,
    decision: input.gate.decision,
    trusted,
    trustGateId: input.gate.id,
    trustGateDigest: input.gate.gateDigest,
    refId: input.gate.refId,
    refDigest: input.gate.refDigest,
    viewId: input.view.id,
    viewDigest: input.view.viewDigest,
    receiptCheckpointDigest: input.view.checkpoint.checkpointDigest,
    ...(trusted && input.view.headSequence !== undefined ? { headSequence: input.view.headSequence } : {}),
    ...(trusted && input.view.headReceiptId ? { headReceiptId: input.view.headReceiptId } : {}),
    visibleReceiptIds: trusted ? input.view.visibleReceiptIds : [],
    acceptedReceiptIds: trusted ? input.view.acceptedReceiptIds : [],
    blockedReceiptIds: trusted ? input.view.blockedReceiptIds : [],
    blockerCount: input.gate.blockerCount,
    blockers: input.gate.blockers,
    generatedAt: input.generatedAt
  };
  return {
    ...snapshot,
    snapshotDigest: platformStorageKernelActiveViewReadReceiptRefSnapshotDigest(snapshot)
  };
}

export function platformStorageKernelActiveViewReadReceiptRefSnapshotDriftAudit(input: {
  expectedSnapshot?: PlatformStorageKernelActiveViewReadReceiptRefSnapshot;
  actualSnapshot: PlatformStorageKernelActiveViewReadReceiptRefSnapshot;
}): PlatformStorageKernelActiveViewReadReceiptRefSnapshotDriftAudit {
  const expectedSnapshot = input.expectedSnapshot ?? input.actualSnapshot;
  const issues = platformStorageKernelActiveViewReadReceiptRefSnapshotDriftIssues(
    expectedSnapshot,
    input.actualSnapshot
  );
  return {
    status: issues.length ? "partial" : "ready",
    ...(input.expectedSnapshot ? {
      snapshotId: input.expectedSnapshot.id,
      snapshotDigest: input.expectedSnapshot.snapshotDigest
    } : {}),
    expectedSnapshotDigest: expectedSnapshot.snapshotDigest,
    actualSnapshotDigest: input.actualSnapshot.snapshotDigest,
    issueCount: issues.length,
    changedSnapshotCount: issues.length,
    issues
  };
}

export function platformStorageKernelActiveViewReadReceiptRefSnapshotReconciliationGate(input: {
  gate: PlatformStorageKernelActiveViewReadReceiptRefTrustGate;
  actualSnapshot: PlatformStorageKernelActiveViewReadReceiptRefSnapshot;
  expectedSnapshot?: PlatformStorageKernelActiveViewReadReceiptRefSnapshot;
}): PlatformStorageKernelActiveViewReadReceiptRefSnapshotReconciliationGate {
  const snapshotDrift = platformStorageKernelActiveViewReadReceiptRefSnapshotDriftAudit({
    expectedSnapshot: input.expectedSnapshot,
    actualSnapshot: input.actualSnapshot
  });
  const blockers = platformStorageKernelActiveViewReadReceiptRefSnapshotReconciliationBlockers({
    gate: input.gate,
    snapshotDrift
  });
  return {
    status: blockers.length ? "partial" : "ready",
    decision: blockers.length ? "block" : "accept",
    trustGateDecision: input.gate.decision,
    trustGateBlockerCount: input.gate.blockerCount,
    snapshotDriftStatus: snapshotDrift.status,
    snapshotDriftIssueCount: snapshotDrift.issueCount,
    blockerCount: blockers.length,
    blockers
  };
}

function platformStorageKernelActiveViewReadReceiptRefSnapshotId(
  gate: PlatformStorageKernelActiveViewReadReceiptRefTrustGate
): PlatformStorageKernelActiveViewReadReceiptRefSnapshot["id"] {
  return `platform_storage_kernel.active_view_read_receipt_ref_snapshot.${gate.id}`;
}

function platformStorageKernelActiveViewReadReceiptRefSnapshotDriftIssues(
  expectedSnapshot: PlatformStorageKernelActiveViewReadReceiptRefSnapshot,
  actualSnapshot: PlatformStorageKernelActiveViewReadReceiptRefSnapshot
): PlatformStorageKernelActiveViewReadReceiptRefSnapshotDriftIssue[] {
  if (expectedSnapshot.snapshotDigest === actualSnapshot.snapshotDigest) {
    return [];
  }
  return [{
    issueType: "changed_snapshot",
    expectedDigest: expectedSnapshot.snapshotDigest,
    actualDigest: actualSnapshot.snapshotDigest,
    expectedTrusted: expectedSnapshot.trusted,
    actualTrusted: actualSnapshot.trusted,
    expectedHeadReceiptId: expectedSnapshot.headReceiptId,
    actualHeadReceiptId: actualSnapshot.headReceiptId,
    expectedVisibleReceiptCount: expectedSnapshot.visibleReceiptIds.length,
    actualVisibleReceiptCount: actualSnapshot.visibleReceiptIds.length,
    expectedAcceptedReceiptCount: expectedSnapshot.acceptedReceiptIds.length,
    actualAcceptedReceiptCount: actualSnapshot.acceptedReceiptIds.length,
    expectedBlockedReceiptCount: expectedSnapshot.blockedReceiptIds.length,
    actualBlockedReceiptCount: actualSnapshot.blockedReceiptIds.length
  }];
}

function platformStorageKernelActiveViewReadReceiptRefSnapshotReconciliationBlockers(input: {
  gate: PlatformStorageKernelActiveViewReadReceiptRefTrustGate;
  snapshotDrift: PlatformStorageKernelActiveViewReadReceiptRefSnapshotDriftAudit;
}): PlatformStorageKernelActiveViewReadReceiptRefSnapshotReconciliationBlocker[] {
  return [
    ...(input.gate.decision !== "accept" ? [{
      blockerType: "trust_gate_blocked" as const,
      issueCount: Math.max(input.gate.blockerCount, 1)
    }] : []),
    ...(input.snapshotDrift.issueCount > 0 ? [{
      blockerType: "snapshot_drift" as const,
      issueCount: input.snapshotDrift.issueCount
    }] : [])
  ];
}

function platformStorageKernelActiveViewReadReceiptRefSnapshotDigest(
  snapshot: Omit<PlatformStorageKernelActiveViewReadReceiptRefSnapshot, "snapshotDigest">
): string {
  return [
    snapshot.status,
    snapshot.decision,
    snapshot.trusted,
    snapshot.trustGateDigest,
    snapshot.refId,
    snapshot.refDigest,
    snapshot.viewId,
    snapshot.viewDigest,
    snapshot.receiptCheckpointDigest,
    snapshot.headSequence ?? "",
    snapshot.headReceiptId ?? "",
    snapshot.visibleReceiptIds.join("|"),
    snapshot.acceptedReceiptIds.join("|"),
    snapshot.blockedReceiptIds.join("|"),
    snapshot.blockerCount,
    ...snapshot.blockers.map((blocker) => `${blocker.blockerType}:${blocker.issueCount}`),
    snapshot.generatedAt
  ].join("||");
}

const PLATFORM_STORAGE_KERNEL_ACTIVE_VIEW_READ_RECEIPT_REF_SNAPSHOT_LEDGER_CHECKPOINT_ID =
  "platform_storage_kernel.active_view_read_receipt_ref_snapshot_ledger_checkpoint";

export function platformStorageKernelActiveViewReadReceiptRefSnapshotLedgerEntryFromSnapshot(input: {
  snapshot: PlatformStorageKernelActiveViewReadReceiptRefSnapshot;
  sequence?: number;
  previousLedgerDigest?: string;
}): PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerEntry {
  const sequence = input.sequence ?? 0;
  const ledgerDigest = platformStorageKernelActiveViewReadReceiptRefSnapshotLedgerDigest({
    snapshot: input.snapshot,
    sequence
  });
  return {
    id: `${input.snapshot.id}.ledger.${sequence}`,
    kind: "platform_storage_kernel_active_view_read_receipt_ref_snapshot_ledger_entry",
    sequence,
    snapshotId: input.snapshot.id,
    refId: input.snapshot.refId,
    viewId: input.snapshot.viewId,
    decision: input.snapshot.decision,
    trusted: input.snapshot.trusted,
    generatedAt: input.snapshot.generatedAt,
    snapshotDigest: input.snapshot.snapshotDigest,
    visibleReceiptCount: input.snapshot.visibleReceiptIds.length,
    acceptedReceiptCount: input.snapshot.acceptedReceiptIds.length,
    blockedReceiptCount: input.snapshot.blockedReceiptIds.length,
    blockerCount: input.snapshot.blockerCount,
    ...(input.previousLedgerDigest ? { previousLedgerDigest: input.previousLedgerDigest } : {}),
    ledgerDigest,
    chainDigest: platformStorageKernelActiveViewReadReceiptRefSnapshotLedgerChainDigest({
      ledgerDigest,
      previousLedgerDigest: input.previousLedgerDigest
    })
  };
}

export function platformStorageKernelActiveViewReadReceiptRefSnapshotLedgerEntriesFromSnapshots(
  snapshots: readonly PlatformStorageKernelActiveViewReadReceiptRefSnapshot[]
): PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerEntry[] {
  const orderedSnapshots = [...snapshots].sort(platformStorageKernelActiveViewReadReceiptRefSnapshotOrder);
  const entries: PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerEntry[] = [];
  for (const [sequence, snapshot] of orderedSnapshots.entries()) {
    entries.push(platformStorageKernelActiveViewReadReceiptRefSnapshotLedgerEntryFromSnapshot({
      snapshot,
      sequence,
      previousLedgerDigest: entries[sequence - 1]?.ledgerDigest
    }));
  }
  return entries;
}

export function platformStorageKernelActiveViewReadReceiptRefSnapshotLedgerChainAuditFromEntries(input: {
  entries: readonly PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerEntry[];
}): PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerChainAudit {
  const entries = [...input.entries].sort((left, right) => left.sequence - right.sequence);
  const issues = entries.flatMap((entry, index) =>
    platformStorageKernelActiveViewReadReceiptRefSnapshotLedgerChainIssues(entry, entries[index - 1], index)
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

export function platformStorageKernelActiveViewReadReceiptRefSnapshotLedgerCheckpointFromEntries(input: {
  entries: readonly PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerEntry[];
}): PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerCheckpoint {
  const entries = [...input.entries].sort((left, right) => left.sequence - right.sequence);
  const headEntry = entries[entries.length - 1];
  const chainAudit = platformStorageKernelActiveViewReadReceiptRefSnapshotLedgerChainAuditFromEntries({ entries });
  return {
    id: PLATFORM_STORAGE_KERNEL_ACTIVE_VIEW_READ_RECEIPT_REF_SNAPSHOT_LEDGER_CHECKPOINT_ID,
    kind: "platform_storage_kernel_active_view_read_receipt_ref_snapshot_ledger_checkpoint",
    status: chainAudit.status,
    entryCount: chainAudit.entryCount,
    issueCount: chainAudit.issueCount,
    ...(headEntry ? {
      headEntryId: headEntry.id,
      headSequence: headEntry.sequence,
      headLedgerDigest: headEntry.ledgerDigest,
      headChainDigest: headEntry.chainDigest
    } : {}),
    checkpointDigest: platformStorageKernelActiveViewReadReceiptRefSnapshotLedgerCheckpointDigest({
      chainAudit,
      headEntry
    })
  };
}

export function platformStorageKernelActiveViewReadReceiptRefSnapshotLedgerCheckpointDriftAuditFromEntries(input: {
  entries: readonly PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerEntry[];
  expectedCheckpoint?: PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerCheckpoint;
}): PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerCheckpointDriftAudit {
  const actualCheckpoint = platformStorageKernelActiveViewReadReceiptRefSnapshotLedgerCheckpointFromEntries(input);
  const expectedCheckpoint = input.expectedCheckpoint ?? actualCheckpoint;
  const issues = platformStorageKernelActiveViewReadReceiptRefSnapshotLedgerCheckpointDriftIssues(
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

export function platformStorageKernelActiveViewReadReceiptRefSnapshotLedgerCheckpointReconciliationGateFromEntries(input: {
  entries: readonly PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerEntry[];
  expectedCheckpoint?: PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerCheckpoint;
}): PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerCheckpointReconciliationGate {
  const chainAudit = platformStorageKernelActiveViewReadReceiptRefSnapshotLedgerChainAuditFromEntries(input);
  const checkpointDrift = platformStorageKernelActiveViewReadReceiptRefSnapshotLedgerCheckpointDriftAuditFromEntries(input);
  const blockers = platformStorageKernelActiveViewReadReceiptRefSnapshotLedgerCheckpointReconciliationBlockers({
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

function platformStorageKernelActiveViewReadReceiptRefSnapshotLedgerChainIssues(
  entry: PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerEntry,
  previousEntry: PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerEntry | undefined,
  expectedSequence: number
): PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerChainIssue[] {
  const expectedPreviousLedgerDigest = previousEntry?.ledgerDigest;
  const expectedChainDigest = platformStorageKernelActiveViewReadReceiptRefSnapshotLedgerChainDigest({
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

function platformStorageKernelActiveViewReadReceiptRefSnapshotLedgerCheckpointDriftIssues(
  expectedCheckpoint: PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerCheckpoint,
  actualCheckpoint: PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerCheckpoint
): PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerCheckpointDriftIssue[] {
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

function platformStorageKernelActiveViewReadReceiptRefSnapshotLedgerCheckpointReconciliationBlockers(input: {
  chainAudit: PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerChainAudit;
  checkpointDrift: PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerCheckpointDriftAudit;
}): PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerCheckpointReconciliationBlocker[] {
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

function platformStorageKernelActiveViewReadReceiptRefSnapshotLedgerDigest(input: {
  snapshot: PlatformStorageKernelActiveViewReadReceiptRefSnapshot;
  sequence: number;
}): string {
  return [
    input.sequence,
    input.snapshot.id,
    input.snapshot.refId,
    input.snapshot.viewId,
    input.snapshot.decision,
    input.snapshot.trusted ? "trusted" : "blocked",
    input.snapshot.visibleReceiptIds.length,
    input.snapshot.acceptedReceiptIds.length,
    input.snapshot.blockedReceiptIds.length,
    input.snapshot.blockerCount,
    input.snapshot.snapshotDigest,
    input.snapshot.generatedAt
  ].join("||");
}

function platformStorageKernelActiveViewReadReceiptRefSnapshotLedgerChainDigest(input: {
  ledgerDigest: string;
  previousLedgerDigest?: string;
}): string {
  return [
    input.previousLedgerDigest ?? "root",
    input.ledgerDigest
  ].join("||");
}

function platformStorageKernelActiveViewReadReceiptRefSnapshotLedgerCheckpointDigest(input: {
  chainAudit: PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerChainAudit;
  headEntry?: PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerEntry;
}): string {
  return [
    input.chainAudit.entryCount,
    input.chainAudit.status,
    input.chainAudit.issueCount,
    input.headEntry?.id ?? "none",
    input.headEntry?.chainDigest ?? "root"
  ].join("||");
}

function platformStorageKernelActiveViewReadReceiptRefSnapshotOrder(
  left: PlatformStorageKernelActiveViewReadReceiptRefSnapshot,
  right: PlatformStorageKernelActiveViewReadReceiptRefSnapshot
): number {
  return left.generatedAt.localeCompare(right.generatedAt) || left.id.localeCompare(right.id);
}
