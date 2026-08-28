import type {
  PlatformKernelCatalogCoverageStatus
} from "./platform_kernel_catalog.js";
import type {
  PlatformStorageKernelActiveViewReadReceiptRefReadReceiptId
} from "./platform_storage_kernel_proof_receipt_ref_read_receipts.js";
import type {
  PlatformStorageKernelActiveViewReadReceiptRefReadReceiptView,
  PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewId
} from "./platform_storage_kernel_proof_views.js";
import type {
  PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefId,
  PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefTrustBlocker,
  PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefTrustDecision,
  PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefTrustGate,
  PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefTrustGateId
} from "./platform_storage_kernel_proof_view_refs.js";

export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotId =
  `platform_storage_kernel.active_view_read_receipt_ref_read_receipt_view_ref_snapshot.${string}`;
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotDriftIssueType =
  "changed_snapshot";
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotReconciliationBlockerType =
  | "trust_gate_blocked"
  | "snapshot_drift";

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshot {
  id: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotId;
  kind: "platform_storage_kernel_active_view_read_receipt_ref_read_receipt_view_ref_snapshot";
  status: PlatformKernelCatalogCoverageStatus;
  decision: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefTrustDecision;
  trusted: boolean;
  trustGateId: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefTrustGateId;
  trustGateDigest: string;
  refId: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefId;
  refDigest: string;
  viewId: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewId;
  viewDigest: string;
  receiptCheckpointDigest: string;
  headSequence?: number;
  headReceiptId?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptId;
  visibleReceiptIds: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptId[];
  acceptedReceiptIds: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptId[];
  blockedReceiptIds: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptId[];
  blockerCount: number;
  blockers: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefTrustBlocker[];
  generatedAt: string;
  snapshotDigest: string;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotDriftIssue {
  issueType: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotDriftIssueType;
  expectedDigest: string;
  actualDigest: string;
  expectedTrusted: boolean;
  actualTrusted: boolean;
  expectedHeadReceiptId?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptId;
  actualHeadReceiptId?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptId;
  expectedVisibleReceiptCount: number;
  actualVisibleReceiptCount: number;
  expectedAcceptedReceiptCount: number;
  actualAcceptedReceiptCount: number;
  expectedBlockedReceiptCount: number;
  actualBlockedReceiptCount: number;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotDriftAudit {
  status: PlatformKernelCatalogCoverageStatus;
  snapshotId?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotId;
  snapshotDigest?: string;
  expectedSnapshotDigest: string;
  actualSnapshotDigest: string;
  issueCount: number;
  changedSnapshotCount: number;
  issues: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotDriftIssue[];
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotReconciliationBlocker {
  blockerType: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotReconciliationBlockerType;
  issueCount: number;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotReconciliationGate {
  status: PlatformKernelCatalogCoverageStatus;
  decision: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefTrustDecision;
  trustGateDecision: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefTrustDecision;
  trustGateBlockerCount: number;
  snapshotDriftStatus: PlatformKernelCatalogCoverageStatus;
  snapshotDriftIssueCount: number;
  blockerCount: number;
  blockers: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotReconciliationBlocker[];
}

export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerEntryId =
  `${PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotId}.ledger.${number}`;
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerCheckpointId =
  "platform_storage_kernel.active_view_read_receipt_ref_read_receipt_view_ref_snapshot_ledger_checkpoint";
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerChainIssueType =
  | "non_contiguous_sequence"
  | "broken_previous_digest"
  | "broken_chain_digest";
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerCheckpointDriftIssueType =
  "changed_checkpoint";
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerCheckpointReconciliationDecision =
  | "accept"
  | "block";
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerCheckpointReconciliationBlockerType =
  | "ledger_chain_issue"
  | "checkpoint_drift";

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerEntry {
  id: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerEntryId;
  kind: "platform_storage_kernel_active_view_read_receipt_ref_read_receipt_view_ref_snapshot_ledger_entry";
  sequence: number;
  snapshotId: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotId;
  refId: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshot["refId"];
  viewId: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshot["viewId"];
  decision: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefTrustDecision;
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

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerChainIssue {
  issueType: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerChainIssueType;
  entryId: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerEntryId;
  expectedSequence?: number;
  actualSequence?: number;
  expectedPreviousLedgerDigest?: string;
  actualPreviousLedgerDigest?: string;
  expectedChainDigest?: string;
  actualChainDigest?: string;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerChainAudit {
  status: PlatformKernelCatalogCoverageStatus;
  entryCount: number;
  issueCount: number;
  nonContiguousSequenceCount: number;
  brokenPreviousDigestCount: number;
  brokenChainDigestCount: number;
  issues: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerChainIssue[];
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerCheckpoint {
  id: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerCheckpointId;
  kind: "platform_storage_kernel_active_view_read_receipt_ref_read_receipt_view_ref_snapshot_ledger_checkpoint";
  status: PlatformKernelCatalogCoverageStatus;
  entryCount: number;
  issueCount: number;
  headEntryId?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerEntryId;
  headSequence?: number;
  headLedgerDigest?: string;
  headChainDigest?: string;
  checkpointDigest: string;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerCheckpointDriftIssue {
  issueType: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerCheckpointDriftIssueType;
  expectedDigest: string;
  actualDigest: string;
  expectedEntryCount: number;
  actualEntryCount: number;
  expectedIssueCount: number;
  actualIssueCount: number;
  expectedHeadChainDigest?: string;
  actualHeadChainDigest?: string;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerCheckpointDriftAudit {
  status: PlatformKernelCatalogCoverageStatus;
  checkpointId?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerCheckpointId;
  checkpointDigest?: string;
  expectedCheckpointDigest: string;
  actualCheckpointDigest: string;
  issueCount: number;
  changedCheckpointCount: number;
  issues: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerCheckpointDriftIssue[];
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerCheckpointReconciliationBlocker {
  blockerType: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerCheckpointReconciliationBlockerType;
  issueCount: number;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerCheckpointReconciliationGate {
  status: PlatformKernelCatalogCoverageStatus;
  decision: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerCheckpointReconciliationDecision;
  chainAuditStatus: PlatformKernelCatalogCoverageStatus;
  chainAuditIssueCount: number;
  checkpointDriftStatus: PlatformKernelCatalogCoverageStatus;
  checkpointDriftIssueCount: number;
  blockerCount: number;
  blockers: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerCheckpointReconciliationBlocker[];
}

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotFromTrustGate(input: {
  gate: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefTrustGate;
  view: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptView;
  generatedAt: string;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshot {
  const trusted = input.gate.decision === "accept";
  const snapshot = {
    id: platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotId(input.gate),
    kind: "platform_storage_kernel_active_view_read_receipt_ref_read_receipt_view_ref_snapshot" as const,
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
    snapshotDigest: platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotDigest(snapshot)
  };
}

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotDriftAudit(input: {
  expectedSnapshot?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshot;
  actualSnapshot: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshot;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotDriftAudit {
  const expectedSnapshot = input.expectedSnapshot ?? input.actualSnapshot;
  const issues = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotDriftIssues(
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

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotReconciliationGate(input: {
  gate: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefTrustGate;
  actualSnapshot: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshot;
  expectedSnapshot?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshot;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotReconciliationGate {
  const snapshotDrift = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotDriftAudit({
    expectedSnapshot: input.expectedSnapshot,
    actualSnapshot: input.actualSnapshot
  });
  const blockers = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotReconciliationBlockers({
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

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotId(
  gate: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefTrustGate
): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshot["id"] {
  return `platform_storage_kernel.active_view_read_receipt_ref_read_receipt_view_ref_snapshot.${gate.id}`;
}

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotDriftIssues(
  expectedSnapshot: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshot,
  actualSnapshot: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshot
): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotDriftIssue[] {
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

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotReconciliationBlockers(input: {
  gate: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefTrustGate;
  snapshotDrift: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotDriftAudit;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotReconciliationBlocker[] {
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

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotDigest(
  snapshot: Omit<PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshot, "snapshotDigest">
): string {
  return [
    snapshot.status,
    snapshot.decision,
    snapshot.trusted ? "trusted" : "blocked",
    snapshot.trustGateId,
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

const PLATFORM_STORAGE_KERNEL_ACTIVE_VIEW_READ_RECEIPT_REF_READ_RECEIPT_VIEW_REF_SNAPSHOT_LEDGER_CHECKPOINT_ID =
  "platform_storage_kernel.active_view_read_receipt_ref_read_receipt_view_ref_snapshot_ledger_checkpoint";

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerEntryFromSnapshot(input: {
  snapshot: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshot;
  sequence?: number;
  previousLedgerDigest?: string;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerEntry {
  const sequence = input.sequence ?? 0;
  const ledgerDigest = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerDigest({
    snapshot: input.snapshot,
    sequence
  });
  return {
    id: `${input.snapshot.id}.ledger.${sequence}`,
    kind: "platform_storage_kernel_active_view_read_receipt_ref_read_receipt_view_ref_snapshot_ledger_entry",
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
    chainDigest: platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerChainDigest({
      ledgerDigest,
      previousLedgerDigest: input.previousLedgerDigest
    })
  };
}

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerEntriesFromSnapshots(
  snapshots: readonly PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshot[]
): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerEntry[] {
  const orderedSnapshots = [...snapshots].sort(
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotOrder
  );
  const entries: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerEntry[] = [];
  for (const [sequence, snapshot] of orderedSnapshots.entries()) {
    entries.push(platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerEntryFromSnapshot({
      snapshot,
      sequence,
      previousLedgerDigest: entries[sequence - 1]?.ledgerDigest
    }));
  }
  return entries;
}

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerChainAuditFromEntries(input: {
  entries: readonly PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerEntry[];
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerChainAudit {
  const entries = [...input.entries].sort((left, right) => left.sequence - right.sequence);
  const issues = entries.flatMap((entry, index) =>
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerChainIssues(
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

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerCheckpointFromEntries(input: {
  entries: readonly PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerEntry[];
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerCheckpoint {
  const entries = [...input.entries].sort((left, right) => left.sequence - right.sequence);
  const headEntry = entries[entries.length - 1];
  const chainAudit = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerChainAuditFromEntries({
    entries
  });
  return {
    id: PLATFORM_STORAGE_KERNEL_ACTIVE_VIEW_READ_RECEIPT_REF_READ_RECEIPT_VIEW_REF_SNAPSHOT_LEDGER_CHECKPOINT_ID,
    kind: "platform_storage_kernel_active_view_read_receipt_ref_read_receipt_view_ref_snapshot_ledger_checkpoint",
    status: chainAudit.status,
    entryCount: chainAudit.entryCount,
    issueCount: chainAudit.issueCount,
    ...(headEntry ? {
      headEntryId: headEntry.id,
      headSequence: headEntry.sequence,
      headLedgerDigest: headEntry.ledgerDigest,
      headChainDigest: headEntry.chainDigest
    } : {}),
    checkpointDigest: platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerCheckpointDigest({
      chainAudit,
      headEntry
    })
  };
}

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerCheckpointDriftAuditFromEntries(input: {
  entries: readonly PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerEntry[];
  expectedCheckpoint?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerCheckpoint;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerCheckpointDriftAudit {
  const actualCheckpoint =
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerCheckpointFromEntries(input);
  const expectedCheckpoint = input.expectedCheckpoint ?? actualCheckpoint;
  const issues = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerCheckpointDriftIssues(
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

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerCheckpointReconciliationGateFromEntries(input: {
  entries: readonly PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerEntry[];
  expectedCheckpoint?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerCheckpoint;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerCheckpointReconciliationGate {
  const chainAudit = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerChainAuditFromEntries(input);
  const checkpointDrift =
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerCheckpointDriftAuditFromEntries(input);
  const blockers = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerCheckpointReconciliationBlockers({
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

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerChainIssues(
  entry: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerEntry,
  previousEntry: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerEntry | undefined,
  expectedSequence: number
): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerChainIssue[] {
  const expectedPreviousLedgerDigest = previousEntry?.ledgerDigest;
  const expectedChainDigest = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerChainDigest({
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

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerCheckpointDriftIssues(
  expectedCheckpoint: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerCheckpoint,
  actualCheckpoint: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerCheckpoint
): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerCheckpointDriftIssue[] {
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

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerCheckpointReconciliationBlockers(input: {
  chainAudit: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerChainAudit;
  checkpointDrift: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerCheckpointDriftAudit;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerCheckpointReconciliationBlocker[] {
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

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerDigest(input: {
  snapshot: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshot;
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

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerChainDigest(input: {
  ledgerDigest: string;
  previousLedgerDigest?: string;
}): string {
  return [
    input.previousLedgerDigest ?? "root",
    input.ledgerDigest
  ].join("||");
}

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerCheckpointDigest(input: {
  chainAudit: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerChainAudit;
  headEntry?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerEntry;
}): string {
  return [
    input.chainAudit.entryCount,
    input.chainAudit.status,
    input.chainAudit.issueCount,
    input.headEntry?.id ?? "none",
    input.headEntry?.chainDigest ?? "root"
  ].join("||");
}

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotOrder(
  left: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshot,
  right: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshot
): number {
  return left.generatedAt.localeCompare(right.generatedAt) || left.id.localeCompare(right.id);
}
