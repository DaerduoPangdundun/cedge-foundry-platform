import type { PlatformKernelCatalogCoverageStatus } from "./platform_kernel_catalog.js";
import type {
  PlatformStorageKernelTransactionId,
  PlatformStorageKernelTransactionLedgerCheckpointReconciliationDecision,
  PlatformStorageKernelTransactionLedgerCheckpointReconciliationGate
} from "./platform_storage_kernel_transactions.js";
import type {
  PlatformStorageKernelTransactionRefId,
  PlatformStorageKernelTransactionRefRecord,
  PlatformStorageKernelTransactionRefUpdateLedgerCheckpointReconciliationDecision,
  PlatformStorageKernelTransactionRefUpdateLedgerCheckpointReconciliationGate
} from "./platform_storage_kernel_transaction_refs.js";
import type {
  PlatformStorageKernelTransactionView,
  PlatformStorageKernelTransactionViewId
} from "./platform_storage_kernel_transaction_views.js";

export type PlatformStorageKernelActiveViewTrustGateId =
  `platform_storage_kernel.active_view_trust_gate.${string}`;
export type PlatformStorageKernelActiveViewSnapshotId =
  `platform_storage_kernel.active_view_snapshot.${string}`;
export type PlatformStorageKernelActiveViewTrustDecision =
  | "accept"
  | "block";
export type PlatformStorageKernelActiveViewTrustBlockerType =
  | "ref_not_ready"
  | "view_not_ready"
  | "ref_view_mismatch"
  | "transaction_checkpoint_not_trusted"
  | "ref_update_checkpoint_not_trusted";
export type PlatformStorageKernelActiveViewSnapshotDriftIssueType =
  "changed_snapshot";
export type PlatformStorageKernelActiveViewSnapshotReconciliationBlockerType =
  | "trust_gate_blocked"
  | "snapshot_drift";

export type PlatformStorageKernelActiveViewSnapshotLedgerEntryId =
  `${PlatformStorageKernelActiveViewSnapshotId}.ledger.${number}`;
export type PlatformStorageKernelActiveViewSnapshotLedgerCheckpointId =
  "platform_storage_kernel.active_view_snapshot_ledger_checkpoint";
export type PlatformStorageKernelActiveViewSnapshotLedgerChainIssueType =
  | "non_contiguous_sequence"
  | "broken_previous_digest"
  | "broken_chain_digest";
export type PlatformStorageKernelActiveViewSnapshotLedgerCheckpointDriftIssueType =
  "changed_checkpoint";
export type PlatformStorageKernelActiveViewSnapshotLedgerCheckpointReconciliationDecision =
  | "accept"
  | "block";
export type PlatformStorageKernelActiveViewSnapshotLedgerCheckpointReconciliationBlockerType =
  | "ledger_chain_issue"
  | "checkpoint_drift";

export interface PlatformStorageKernelActiveViewTrustBlocker {
  blockerType: PlatformStorageKernelActiveViewTrustBlockerType;
  issueCount: number;
}

export interface PlatformStorageKernelActiveViewTrustGate {
  id: PlatformStorageKernelActiveViewTrustGateId;
  kind: "platform_storage_kernel_active_view_trust_gate";
  status: PlatformKernelCatalogCoverageStatus;
  decision: PlatformStorageKernelActiveViewTrustDecision;
  refId: PlatformStorageKernelTransactionRefId;
  refDigest: string;
  expectedViewId: PlatformStorageKernelTransactionViewId;
  actualViewId: PlatformStorageKernelTransactionViewId;
  expectedViewDigest: string;
  actualViewDigest: string;
  transactionCheckpointDigest: string;
  transactionCheckpointDecision: PlatformStorageKernelTransactionLedgerCheckpointReconciliationDecision;
  refUpdateCheckpointDecision: PlatformStorageKernelTransactionRefUpdateLedgerCheckpointReconciliationDecision;
  blockerCount: number;
  blockers: PlatformStorageKernelActiveViewTrustBlocker[];
  gateDigest: string;
}

export interface PlatformStorageKernelActiveViewSnapshot {
  id: PlatformStorageKernelActiveViewSnapshotId;
  kind: "platform_storage_kernel_active_view_snapshot";
  status: PlatformKernelCatalogCoverageStatus;
  decision: PlatformStorageKernelActiveViewTrustDecision;
  trusted: boolean;
  trustGateId: PlatformStorageKernelActiveViewTrustGateId;
  trustGateDigest: string;
  refId: PlatformStorageKernelTransactionRefId;
  refDigest: string;
  viewId: PlatformStorageKernelTransactionViewId;
  viewDigest: string;
  transactionCheckpointDigest: string;
  headSequence?: number;
  headTransactionId?: PlatformStorageKernelTransactionId;
  visibleTransactionIds: PlatformStorageKernelTransactionId[];
  rolledBackTransactionIds: PlatformStorageKernelTransactionId[];
  blockerCount: number;
  blockers: PlatformStorageKernelActiveViewTrustBlocker[];
  generatedAt: string;
  snapshotDigest: string;
}

export interface PlatformStorageKernelActiveViewSnapshotDriftIssue {
  issueType: PlatformStorageKernelActiveViewSnapshotDriftIssueType;
  expectedDigest: string;
  actualDigest: string;
  expectedTrusted: boolean;
  actualTrusted: boolean;
  expectedHeadTransactionId?: PlatformStorageKernelTransactionId;
  actualHeadTransactionId?: PlatformStorageKernelTransactionId;
  expectedVisibleTransactionCount: number;
  actualVisibleTransactionCount: number;
}

export interface PlatformStorageKernelActiveViewSnapshotDriftAudit {
  status: PlatformKernelCatalogCoverageStatus;
  snapshotId?: PlatformStorageKernelActiveViewSnapshotId;
  snapshotDigest?: string;
  expectedSnapshotDigest: string;
  actualSnapshotDigest: string;
  issueCount: number;
  changedSnapshotCount: number;
  issues: PlatformStorageKernelActiveViewSnapshotDriftIssue[];
}

export interface PlatformStorageKernelActiveViewSnapshotReconciliationBlocker {
  blockerType: PlatformStorageKernelActiveViewSnapshotReconciliationBlockerType;
  issueCount: number;
}

export interface PlatformStorageKernelActiveViewSnapshotReconciliationGate {
  status: PlatformKernelCatalogCoverageStatus;
  decision: PlatformStorageKernelActiveViewTrustDecision;
  trustGateDecision: PlatformStorageKernelActiveViewTrustDecision;
  trustGateBlockerCount: number;
  snapshotDriftStatus: PlatformKernelCatalogCoverageStatus;
  snapshotDriftIssueCount: number;
  blockerCount: number;
  blockers: PlatformStorageKernelActiveViewSnapshotReconciliationBlocker[];
}

export interface PlatformStorageKernelActiveViewSnapshotLedgerEntry {
  id: PlatformStorageKernelActiveViewSnapshotLedgerEntryId;
  kind: "platform_storage_kernel_active_view_snapshot_ledger_entry";
  sequence: number;
  snapshotId: PlatformStorageKernelActiveViewSnapshotId;
  refId: PlatformStorageKernelActiveViewSnapshot["refId"];
  viewId: PlatformStorageKernelActiveViewSnapshot["viewId"];
  decision: PlatformStorageKernelActiveViewTrustDecision;
  trusted: boolean;
  generatedAt: string;
  snapshotDigest: string;
  visibleTransactionCount: number;
  blockerCount: number;
  previousLedgerDigest?: string;
  ledgerDigest: string;
  chainDigest: string;
}

export interface PlatformStorageKernelActiveViewSnapshotLedgerChainIssue {
  issueType: PlatformStorageKernelActiveViewSnapshotLedgerChainIssueType;
  entryId: PlatformStorageKernelActiveViewSnapshotLedgerEntryId;
  expectedSequence?: number;
  actualSequence?: number;
  expectedPreviousLedgerDigest?: string;
  actualPreviousLedgerDigest?: string;
  expectedChainDigest?: string;
  actualChainDigest?: string;
}

export interface PlatformStorageKernelActiveViewSnapshotLedgerChainAudit {
  status: PlatformKernelCatalogCoverageStatus;
  entryCount: number;
  issueCount: number;
  nonContiguousSequenceCount: number;
  brokenPreviousDigestCount: number;
  brokenChainDigestCount: number;
  issues: PlatformStorageKernelActiveViewSnapshotLedgerChainIssue[];
}

export interface PlatformStorageKernelActiveViewSnapshotLedgerCheckpoint {
  id: PlatformStorageKernelActiveViewSnapshotLedgerCheckpointId;
  kind: "platform_storage_kernel_active_view_snapshot_ledger_checkpoint";
  status: PlatformKernelCatalogCoverageStatus;
  entryCount: number;
  issueCount: number;
  headEntryId?: PlatformStorageKernelActiveViewSnapshotLedgerEntryId;
  headSequence?: number;
  headLedgerDigest?: string;
  headChainDigest?: string;
  checkpointDigest: string;
}

export interface PlatformStorageKernelActiveViewSnapshotLedgerCheckpointDriftIssue {
  issueType: PlatformStorageKernelActiveViewSnapshotLedgerCheckpointDriftIssueType;
  expectedDigest: string;
  actualDigest: string;
  expectedEntryCount: number;
  actualEntryCount: number;
  expectedIssueCount: number;
  actualIssueCount: number;
  expectedHeadChainDigest?: string;
  actualHeadChainDigest?: string;
}

export interface PlatformStorageKernelActiveViewSnapshotLedgerCheckpointDriftAudit {
  status: PlatformKernelCatalogCoverageStatus;
  checkpointId?: PlatformStorageKernelActiveViewSnapshotLedgerCheckpointId;
  checkpointDigest?: string;
  expectedCheckpointDigest: string;
  actualCheckpointDigest: string;
  issueCount: number;
  changedCheckpointCount: number;
  issues: PlatformStorageKernelActiveViewSnapshotLedgerCheckpointDriftIssue[];
}

export interface PlatformStorageKernelActiveViewSnapshotLedgerCheckpointReconciliationBlocker {
  blockerType: PlatformStorageKernelActiveViewSnapshotLedgerCheckpointReconciliationBlockerType;
  issueCount: number;
}

export interface PlatformStorageKernelActiveViewSnapshotLedgerCheckpointReconciliationGate {
  status: PlatformKernelCatalogCoverageStatus;
  decision: PlatformStorageKernelActiveViewSnapshotLedgerCheckpointReconciliationDecision;
  chainAuditStatus: PlatformKernelCatalogCoverageStatus;
  chainAuditIssueCount: number;
  checkpointDriftStatus: PlatformKernelCatalogCoverageStatus;
  checkpointDriftIssueCount: number;
  blockerCount: number;
  blockers: PlatformStorageKernelActiveViewSnapshotLedgerCheckpointReconciliationBlocker[];
}

const PLATFORM_STORAGE_KERNEL_ACTIVE_VIEW_SNAPSHOT_LEDGER_CHECKPOINT_ID =
  "platform_storage_kernel.active_view_snapshot_ledger_checkpoint";

export function platformStorageKernelActiveViewTrustGate(input: {
  ref: PlatformStorageKernelTransactionRefRecord;
  view: PlatformStorageKernelTransactionView;
  transactionCheckpointGate: PlatformStorageKernelTransactionLedgerCheckpointReconciliationGate;
  refUpdateCheckpointGate: PlatformStorageKernelTransactionRefUpdateLedgerCheckpointReconciliationGate;
}): PlatformStorageKernelActiveViewTrustGate {
  const blockers = platformStorageKernelActiveViewTrustBlockers(input);
  const gate = {
    id: platformStorageKernelActiveViewTrustGateId(input.ref, input.view),
    kind: "platform_storage_kernel_active_view_trust_gate" as const,
    status: blockers.length ? "partial" as const : "ready" as const,
    decision: blockers.length ? "block" as const : "accept" as const,
    refId: input.ref.id,
    refDigest: input.ref.digest,
    expectedViewId: input.ref.targetViewId,
    actualViewId: input.view.id,
    expectedViewDigest: input.ref.viewDigest,
    actualViewDigest: input.view.viewDigest,
    transactionCheckpointDigest: input.view.checkpoint.checkpointDigest,
    transactionCheckpointDecision: input.transactionCheckpointGate.decision,
    refUpdateCheckpointDecision: input.refUpdateCheckpointGate.decision,
    blockerCount: blockers.length,
    blockers
  };
  return {
    ...gate,
    gateDigest: platformStorageKernelActiveViewTrustGateDigest(gate)
  };
}

export function platformStorageKernelActiveViewSnapshotFromTrustGate(input: {
  gate: PlatformStorageKernelActiveViewTrustGate;
  view: PlatformStorageKernelTransactionView;
  generatedAt: string;
}): PlatformStorageKernelActiveViewSnapshot {
  const trusted = input.gate.decision === "accept";
  const snapshot = {
    id: platformStorageKernelActiveViewSnapshotId(input.gate),
    kind: "platform_storage_kernel_active_view_snapshot" as const,
    status: input.gate.status,
    decision: input.gate.decision,
    trusted,
    trustGateId: input.gate.id,
    trustGateDigest: input.gate.gateDigest,
    refId: input.gate.refId,
    refDigest: input.gate.refDigest,
    viewId: input.view.id,
    viewDigest: input.view.viewDigest,
    transactionCheckpointDigest: input.view.checkpoint.checkpointDigest,
    ...(trusted && input.view.headSequence !== undefined ? { headSequence: input.view.headSequence } : {}),
    ...(trusted && input.view.headTransactionId ? { headTransactionId: input.view.headTransactionId } : {}),
    visibleTransactionIds: trusted ? input.view.visibleTransactionIds : [],
    rolledBackTransactionIds: trusted ? input.view.rolledBackTransactionIds : [],
    blockerCount: input.gate.blockerCount,
    blockers: input.gate.blockers,
    generatedAt: input.generatedAt
  };
  return {
    ...snapshot,
    snapshotDigest: platformStorageKernelActiveViewSnapshotDigest(snapshot)
  };
}

export function platformStorageKernelActiveViewSnapshotDriftAudit(input: {
  expectedSnapshot?: PlatformStorageKernelActiveViewSnapshot;
  actualSnapshot: PlatformStorageKernelActiveViewSnapshot;
}): PlatformStorageKernelActiveViewSnapshotDriftAudit {
  const expectedSnapshot = input.expectedSnapshot ?? input.actualSnapshot;
  const issues = platformStorageKernelActiveViewSnapshotDriftIssues(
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

export function platformStorageKernelActiveViewSnapshotReconciliationGate(input: {
  gate: PlatformStorageKernelActiveViewTrustGate;
  actualSnapshot: PlatformStorageKernelActiveViewSnapshot;
  expectedSnapshot?: PlatformStorageKernelActiveViewSnapshot;
}): PlatformStorageKernelActiveViewSnapshotReconciliationGate {
  const snapshotDrift = platformStorageKernelActiveViewSnapshotDriftAudit({
    expectedSnapshot: input.expectedSnapshot,
    actualSnapshot: input.actualSnapshot
  });
  const blockers = platformStorageKernelActiveViewSnapshotReconciliationBlockers({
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

export function platformStorageKernelActiveViewSnapshotLedgerEntryFromSnapshot(input: {
  snapshot: PlatformStorageKernelActiveViewSnapshot;
  sequence?: number;
  previousLedgerDigest?: string;
}): PlatformStorageKernelActiveViewSnapshotLedgerEntry {
  const sequence = input.sequence ?? 0;
  const ledgerDigest = platformStorageKernelActiveViewSnapshotLedgerDigest({
    snapshot: input.snapshot,
    sequence
  });
  return {
    id: `${input.snapshot.id}.ledger.${sequence}`,
    kind: "platform_storage_kernel_active_view_snapshot_ledger_entry",
    sequence,
    snapshotId: input.snapshot.id,
    refId: input.snapshot.refId,
    viewId: input.snapshot.viewId,
    decision: input.snapshot.decision,
    trusted: input.snapshot.trusted,
    generatedAt: input.snapshot.generatedAt,
    snapshotDigest: input.snapshot.snapshotDigest,
    visibleTransactionCount: input.snapshot.visibleTransactionIds.length,
    blockerCount: input.snapshot.blockerCount,
    ...(input.previousLedgerDigest ? { previousLedgerDigest: input.previousLedgerDigest } : {}),
    ledgerDigest,
    chainDigest: platformStorageKernelActiveViewSnapshotLedgerChainDigest({
      ledgerDigest,
      previousLedgerDigest: input.previousLedgerDigest
    })
  };
}

export function platformStorageKernelActiveViewSnapshotLedgerEntriesFromSnapshots(
  snapshots: readonly PlatformStorageKernelActiveViewSnapshot[]
): PlatformStorageKernelActiveViewSnapshotLedgerEntry[] {
  const orderedSnapshots = [...snapshots].sort(platformStorageKernelActiveViewSnapshotOrder);
  const entries: PlatformStorageKernelActiveViewSnapshotLedgerEntry[] = [];
  for (const [sequence, snapshot] of orderedSnapshots.entries()) {
    entries.push(platformStorageKernelActiveViewSnapshotLedgerEntryFromSnapshot({
      snapshot,
      sequence,
      previousLedgerDigest: entries[sequence - 1]?.ledgerDigest
    }));
  }
  return entries;
}

export function platformStorageKernelActiveViewSnapshotLedgerChainAuditFromEntries(input: {
  entries: readonly PlatformStorageKernelActiveViewSnapshotLedgerEntry[];
}): PlatformStorageKernelActiveViewSnapshotLedgerChainAudit {
  const entries = [...input.entries].sort((left, right) => left.sequence - right.sequence);
  const issues = entries.flatMap((entry, index) =>
    platformStorageKernelActiveViewSnapshotLedgerChainIssues(entry, entries[index - 1], index)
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

export function platformStorageKernelActiveViewSnapshotLedgerCheckpointFromEntries(input: {
  entries: readonly PlatformStorageKernelActiveViewSnapshotLedgerEntry[];
}): PlatformStorageKernelActiveViewSnapshotLedgerCheckpoint {
  const entries = [...input.entries].sort((left, right) => left.sequence - right.sequence);
  const headEntry = entries[entries.length - 1];
  const chainAudit = platformStorageKernelActiveViewSnapshotLedgerChainAuditFromEntries({ entries });
  return {
    id: PLATFORM_STORAGE_KERNEL_ACTIVE_VIEW_SNAPSHOT_LEDGER_CHECKPOINT_ID,
    kind: "platform_storage_kernel_active_view_snapshot_ledger_checkpoint",
    status: chainAudit.status,
    entryCount: chainAudit.entryCount,
    issueCount: chainAudit.issueCount,
    ...(headEntry ? {
      headEntryId: headEntry.id,
      headSequence: headEntry.sequence,
      headLedgerDigest: headEntry.ledgerDigest,
      headChainDigest: headEntry.chainDigest
    } : {}),
    checkpointDigest: platformStorageKernelActiveViewSnapshotLedgerCheckpointDigest({
      chainAudit,
      headEntry
    })
  };
}

export function platformStorageKernelActiveViewSnapshotLedgerCheckpointDriftAuditFromEntries(input: {
  entries: readonly PlatformStorageKernelActiveViewSnapshotLedgerEntry[];
  expectedCheckpoint?: PlatformStorageKernelActiveViewSnapshotLedgerCheckpoint;
}): PlatformStorageKernelActiveViewSnapshotLedgerCheckpointDriftAudit {
  const actualCheckpoint = platformStorageKernelActiveViewSnapshotLedgerCheckpointFromEntries(input);
  const expectedCheckpoint = input.expectedCheckpoint ?? actualCheckpoint;
  const issues = platformStorageKernelActiveViewSnapshotLedgerCheckpointDriftIssues(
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

export function platformStorageKernelActiveViewSnapshotLedgerCheckpointReconciliationGateFromEntries(input: {
  entries: readonly PlatformStorageKernelActiveViewSnapshotLedgerEntry[];
  expectedCheckpoint?: PlatformStorageKernelActiveViewSnapshotLedgerCheckpoint;
}): PlatformStorageKernelActiveViewSnapshotLedgerCheckpointReconciliationGate {
  const chainAudit = platformStorageKernelActiveViewSnapshotLedgerChainAuditFromEntries(input);
  const checkpointDrift = platformStorageKernelActiveViewSnapshotLedgerCheckpointDriftAuditFromEntries(input);
  const blockers = platformStorageKernelActiveViewSnapshotLedgerCheckpointReconciliationBlockers({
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

function platformStorageKernelActiveViewTrustBlockers(input: {
  ref: PlatformStorageKernelTransactionRefRecord;
  view: PlatformStorageKernelTransactionView;
  transactionCheckpointGate: PlatformStorageKernelTransactionLedgerCheckpointReconciliationGate;
  refUpdateCheckpointGate: PlatformStorageKernelTransactionRefUpdateLedgerCheckpointReconciliationGate;
}): PlatformStorageKernelActiveViewTrustBlocker[] {
  const refViewMismatchCount = [
    input.ref.targetViewId !== input.view.id,
    input.ref.viewDigest !== input.view.viewDigest,
    input.ref.checkpointDigest !== input.view.checkpoint.checkpointDigest,
    input.ref.headTransactionId !== input.view.headTransactionId
  ].filter(Boolean).length;
  return [
    ...(input.ref.status !== "ready" ? [{
      blockerType: "ref_not_ready" as const,
      issueCount: 1
    }] : []),
    ...(input.view.status !== "ready" ? [{
      blockerType: "view_not_ready" as const,
      issueCount: 1
    }] : []),
    ...(refViewMismatchCount ? [{
      blockerType: "ref_view_mismatch" as const,
      issueCount: refViewMismatchCount
    }] : []),
    ...(input.transactionCheckpointGate.decision !== "accept" ? [{
      blockerType: "transaction_checkpoint_not_trusted" as const,
      issueCount: Math.max(input.transactionCheckpointGate.blockerCount, 1)
    }] : []),
    ...(input.refUpdateCheckpointGate.decision !== "accept" ? [{
      blockerType: "ref_update_checkpoint_not_trusted" as const,
      issueCount: Math.max(input.refUpdateCheckpointGate.blockerCount, 1)
    }] : [])
  ];
}

function platformStorageKernelActiveViewSnapshotDriftIssues(
  expectedSnapshot: PlatformStorageKernelActiveViewSnapshot,
  actualSnapshot: PlatformStorageKernelActiveViewSnapshot
): PlatformStorageKernelActiveViewSnapshotDriftIssue[] {
  if (expectedSnapshot.snapshotDigest === actualSnapshot.snapshotDigest) {
    return [];
  }
  return [{
    issueType: "changed_snapshot",
    expectedDigest: expectedSnapshot.snapshotDigest,
    actualDigest: actualSnapshot.snapshotDigest,
    expectedTrusted: expectedSnapshot.trusted,
    actualTrusted: actualSnapshot.trusted,
    expectedHeadTransactionId: expectedSnapshot.headTransactionId,
    actualHeadTransactionId: actualSnapshot.headTransactionId,
    expectedVisibleTransactionCount: expectedSnapshot.visibleTransactionIds.length,
    actualVisibleTransactionCount: actualSnapshot.visibleTransactionIds.length
  }];
}

function platformStorageKernelActiveViewSnapshotReconciliationBlockers(input: {
  gate: PlatformStorageKernelActiveViewTrustGate;
  snapshotDrift: PlatformStorageKernelActiveViewSnapshotDriftAudit;
}): PlatformStorageKernelActiveViewSnapshotReconciliationBlocker[] {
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

function platformStorageKernelActiveViewSnapshotLedgerChainIssues(
  entry: PlatformStorageKernelActiveViewSnapshotLedgerEntry,
  previousEntry: PlatformStorageKernelActiveViewSnapshotLedgerEntry | undefined,
  expectedSequence: number
): PlatformStorageKernelActiveViewSnapshotLedgerChainIssue[] {
  const expectedPreviousLedgerDigest = previousEntry?.ledgerDigest;
  const expectedChainDigest = platformStorageKernelActiveViewSnapshotLedgerChainDigest({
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

function platformStorageKernelActiveViewSnapshotLedgerCheckpointDriftIssues(
  expectedCheckpoint: PlatformStorageKernelActiveViewSnapshotLedgerCheckpoint,
  actualCheckpoint: PlatformStorageKernelActiveViewSnapshotLedgerCheckpoint
): PlatformStorageKernelActiveViewSnapshotLedgerCheckpointDriftIssue[] {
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

function platformStorageKernelActiveViewSnapshotLedgerCheckpointReconciliationBlockers(input: {
  chainAudit: PlatformStorageKernelActiveViewSnapshotLedgerChainAudit;
  checkpointDrift: PlatformStorageKernelActiveViewSnapshotLedgerCheckpointDriftAudit;
}): PlatformStorageKernelActiveViewSnapshotLedgerCheckpointReconciliationBlocker[] {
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

function platformStorageKernelActiveViewTrustGateId(
  ref: PlatformStorageKernelTransactionRefRecord,
  view: PlatformStorageKernelTransactionView
): PlatformStorageKernelActiveViewTrustGate["id"] {
  return `platform_storage_kernel.active_view_trust_gate.${ref.id}.${view.id}`;
}

function platformStorageKernelActiveViewSnapshotId(
  gate: PlatformStorageKernelActiveViewTrustGate
): PlatformStorageKernelActiveViewSnapshot["id"] {
  return `platform_storage_kernel.active_view_snapshot.${gate.id}`;
}

function platformStorageKernelActiveViewTrustGateDigest(
  gate: Omit<PlatformStorageKernelActiveViewTrustGate, "gateDigest">
): string {
  return [
    gate.status,
    gate.decision,
    gate.refId,
    gate.refDigest,
    gate.expectedViewId,
    gate.actualViewId,
    gate.expectedViewDigest,
    gate.actualViewDigest,
    gate.transactionCheckpointDigest,
    gate.transactionCheckpointDecision,
    gate.refUpdateCheckpointDecision,
    gate.blockerCount,
    ...gate.blockers.map((blocker) => `${blocker.blockerType}:${blocker.issueCount}`)
  ].join("||");
}

function platformStorageKernelActiveViewSnapshotDigest(
  snapshot: Omit<PlatformStorageKernelActiveViewSnapshot, "snapshotDigest">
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
    snapshot.transactionCheckpointDigest,
    snapshot.headSequence ?? "",
    snapshot.headTransactionId ?? "",
    snapshot.visibleTransactionIds.join("|"),
    snapshot.rolledBackTransactionIds.join("|"),
    snapshot.blockerCount,
    ...snapshot.blockers.map((blocker) => `${blocker.blockerType}:${blocker.issueCount}`),
    snapshot.generatedAt
  ].join("||");
}

function platformStorageKernelActiveViewSnapshotLedgerDigest(input: {
  snapshot: PlatformStorageKernelActiveViewSnapshot;
  sequence: number;
}): string {
  return [
    input.sequence,
    input.snapshot.id,
    input.snapshot.refId,
    input.snapshot.viewId,
    input.snapshot.decision,
    input.snapshot.trusted ? "trusted" : "blocked",
    input.snapshot.visibleTransactionIds.length,
    input.snapshot.blockerCount,
    input.snapshot.snapshotDigest,
    input.snapshot.generatedAt
  ].join("||");
}

function platformStorageKernelActiveViewSnapshotLedgerChainDigest(input: {
  ledgerDigest: string;
  previousLedgerDigest?: string;
}): string {
  return [
    input.previousLedgerDigest ?? "root",
    input.ledgerDigest
  ].join("||");
}

function platformStorageKernelActiveViewSnapshotLedgerCheckpointDigest(input: {
  chainAudit: PlatformStorageKernelActiveViewSnapshotLedgerChainAudit;
  headEntry?: PlatformStorageKernelActiveViewSnapshotLedgerEntry;
}): string {
  return [
    input.chainAudit.entryCount,
    input.chainAudit.status,
    input.chainAudit.issueCount,
    input.headEntry?.id ?? "none",
    input.headEntry?.chainDigest ?? "root"
  ].join("||");
}

function platformStorageKernelActiveViewSnapshotOrder(
  left: PlatformStorageKernelActiveViewSnapshot,
  right: PlatformStorageKernelActiveViewSnapshot
): number {
  return left.generatedAt.localeCompare(right.generatedAt) || left.id.localeCompare(right.id);
}
