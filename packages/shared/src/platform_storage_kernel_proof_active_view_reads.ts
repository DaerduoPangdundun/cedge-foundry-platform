import type { PlatformKernelCatalogCoverageStatus } from "./platform_kernel_catalog.js";
import type {
  PlatformStorageKernelActiveViewSnapshot,
  PlatformStorageKernelActiveViewSnapshotId,
  PlatformStorageKernelActiveViewSnapshotLedgerCheckpointReconciliationGate,
  PlatformStorageKernelActiveViewSnapshotReconciliationGate,
  PlatformStorageKernelActiveViewTrustDecision
} from "./platform_storage_kernel_proof_active_views.js";
import type {
  PlatformStorageKernelTransactionId
} from "./platform_storage_kernel_transactions.js";

export type PlatformStorageKernelActiveViewReadManifestId =
  `platform_storage_kernel.active_view_read.${string}`;
export type PlatformStorageKernelActiveViewReadBlockerType =
  | "snapshot_not_trusted"
  | "snapshot_reconciliation_blocked"
  | "snapshot_ledger_checkpoint_not_trusted";
export type PlatformStorageKernelActiveViewReadReceiptId =
  `${PlatformStorageKernelActiveViewReadManifestId}.receipt`;
export type PlatformStorageKernelActiveViewReadReceiptBlockerType =
  | "read_manifest_blocked"
  | "read_ledger_checkpoint_not_trusted";

export type PlatformStorageKernelActiveViewReadLedgerEntryId =
  `${PlatformStorageKernelActiveViewReadManifestId}.ledger.${number}`;
export type PlatformStorageKernelActiveViewReadLedgerCheckpointId =
  "platform_storage_kernel.active_view_read_ledger_checkpoint";
export type PlatformStorageKernelActiveViewReadLedgerChainIssueType =
  | "non_contiguous_sequence"
  | "broken_previous_digest"
  | "broken_chain_digest";
export type PlatformStorageKernelActiveViewReadLedgerCheckpointDriftIssueType =
  "changed_checkpoint";
export type PlatformStorageKernelActiveViewReadLedgerCheckpointReconciliationDecision =
  | "accept"
  | "block";
export type PlatformStorageKernelActiveViewReadLedgerCheckpointReconciliationBlockerType =
  | "ledger_chain_issue"
  | "checkpoint_drift";

export interface PlatformStorageKernelActiveViewReadBlocker {
  blockerType: PlatformStorageKernelActiveViewReadBlockerType;
  issueCount: number;
}

export interface PlatformStorageKernelActiveViewReadReceiptBlocker {
  blockerType: PlatformStorageKernelActiveViewReadReceiptBlockerType;
  issueCount: number;
}

export interface PlatformStorageKernelActiveViewReadManifest {
  id: PlatformStorageKernelActiveViewReadManifestId;
  kind: "platform_storage_kernel_active_view_read_manifest";
  status: PlatformKernelCatalogCoverageStatus;
  decision: PlatformStorageKernelActiveViewTrustDecision;
  snapshotId: PlatformStorageKernelActiveViewSnapshotId;
  snapshotDigest: string;
  refId: PlatformStorageKernelActiveViewSnapshot["refId"];
  viewId: PlatformStorageKernelActiveViewSnapshot["viewId"];
  trusted: boolean;
  readerId: string;
  surfaceId: string;
  requestedAt: string;
  headTransactionId?: PlatformStorageKernelTransactionId;
  readableTransactionIds: PlatformStorageKernelTransactionId[];
  blockerCount: number;
  blockers: PlatformStorageKernelActiveViewReadBlocker[];
  readDigest: string;
}

export interface PlatformStorageKernelActiveViewReadReceipt {
  id: PlatformStorageKernelActiveViewReadReceiptId;
  kind: "platform_storage_kernel_active_view_read_receipt";
  status: PlatformKernelCatalogCoverageStatus;
  decision: PlatformStorageKernelActiveViewTrustDecision;
  readId: PlatformStorageKernelActiveViewReadManifestId;
  readDigest: string;
  snapshotId: PlatformStorageKernelActiveViewSnapshotId;
  snapshotDigest: string;
  refId: PlatformStorageKernelActiveViewSnapshot["refId"];
  viewId: PlatformStorageKernelActiveViewSnapshot["viewId"];
  readerId: string;
  surfaceId: string;
  requestedAt: string;
  readLedgerCheckpointDecision: PlatformStorageKernelActiveViewTrustDecision;
  headTransactionId?: PlatformStorageKernelTransactionId;
  readableTransactionIds: PlatformStorageKernelTransactionId[];
  blockerCount: number;
  blockers: PlatformStorageKernelActiveViewReadReceiptBlocker[];
  receiptDigest: string;
}

export interface PlatformStorageKernelActiveViewReadLedgerEntry {
  id: PlatformStorageKernelActiveViewReadLedgerEntryId;
  kind: "platform_storage_kernel_active_view_read_ledger_entry";
  sequence: number;
  readId: PlatformStorageKernelActiveViewReadManifestId;
  snapshotId: PlatformStorageKernelActiveViewReadManifest["snapshotId"];
  refId: PlatformStorageKernelActiveViewReadManifest["refId"];
  viewId: PlatformStorageKernelActiveViewReadManifest["viewId"];
  decision: PlatformStorageKernelActiveViewReadManifest["decision"];
  trusted: boolean;
  readerId: string;
  surfaceId: string;
  requestedAt: string;
  readDigest: string;
  readableTransactionCount: number;
  blockerCount: number;
  previousLedgerDigest?: string;
  ledgerDigest: string;
  chainDigest: string;
}

export interface PlatformStorageKernelActiveViewReadLedgerChainIssue {
  issueType: PlatformStorageKernelActiveViewReadLedgerChainIssueType;
  entryId: PlatformStorageKernelActiveViewReadLedgerEntryId;
  expectedSequence?: number;
  actualSequence?: number;
  expectedPreviousLedgerDigest?: string;
  actualPreviousLedgerDigest?: string;
  expectedChainDigest?: string;
  actualChainDigest?: string;
}

export interface PlatformStorageKernelActiveViewReadLedgerChainAudit {
  status: PlatformKernelCatalogCoverageStatus;
  entryCount: number;
  issueCount: number;
  nonContiguousSequenceCount: number;
  brokenPreviousDigestCount: number;
  brokenChainDigestCount: number;
  issues: PlatformStorageKernelActiveViewReadLedgerChainIssue[];
}

export interface PlatformStorageKernelActiveViewReadLedgerCheckpoint {
  id: PlatformStorageKernelActiveViewReadLedgerCheckpointId;
  kind: "platform_storage_kernel_active_view_read_ledger_checkpoint";
  status: PlatformKernelCatalogCoverageStatus;
  entryCount: number;
  issueCount: number;
  headEntryId?: PlatformStorageKernelActiveViewReadLedgerEntryId;
  headSequence?: number;
  headLedgerDigest?: string;
  headChainDigest?: string;
  checkpointDigest: string;
}

export interface PlatformStorageKernelActiveViewReadLedgerCheckpointDriftIssue {
  issueType: PlatformStorageKernelActiveViewReadLedgerCheckpointDriftIssueType;
  expectedDigest: string;
  actualDigest: string;
  expectedEntryCount: number;
  actualEntryCount: number;
  expectedIssueCount: number;
  actualIssueCount: number;
  expectedHeadChainDigest?: string;
  actualHeadChainDigest?: string;
}

export interface PlatformStorageKernelActiveViewReadLedgerCheckpointDriftAudit {
  status: PlatformKernelCatalogCoverageStatus;
  checkpointId?: PlatformStorageKernelActiveViewReadLedgerCheckpointId;
  checkpointDigest?: string;
  expectedCheckpointDigest: string;
  actualCheckpointDigest: string;
  issueCount: number;
  changedCheckpointCount: number;
  issues: PlatformStorageKernelActiveViewReadLedgerCheckpointDriftIssue[];
}

export interface PlatformStorageKernelActiveViewReadLedgerCheckpointReconciliationBlocker {
  blockerType: PlatformStorageKernelActiveViewReadLedgerCheckpointReconciliationBlockerType;
  issueCount: number;
}

export interface PlatformStorageKernelActiveViewReadLedgerCheckpointReconciliationGate {
  status: PlatformKernelCatalogCoverageStatus;
  decision: PlatformStorageKernelActiveViewReadLedgerCheckpointReconciliationDecision;
  chainAuditStatus: PlatformKernelCatalogCoverageStatus;
  chainAuditIssueCount: number;
  checkpointDriftStatus: PlatformKernelCatalogCoverageStatus;
  checkpointDriftIssueCount: number;
  blockerCount: number;
  blockers: PlatformStorageKernelActiveViewReadLedgerCheckpointReconciliationBlocker[];
}

const PLATFORM_STORAGE_KERNEL_ACTIVE_VIEW_READ_LEDGER_CHECKPOINT_ID =
  "platform_storage_kernel.active_view_read_ledger_checkpoint";

export function platformStorageKernelActiveViewReadManifest(input: {
  snapshot: PlatformStorageKernelActiveViewSnapshot;
  snapshotGate: PlatformStorageKernelActiveViewSnapshotReconciliationGate;
  snapshotLedgerGate: PlatformStorageKernelActiveViewSnapshotLedgerCheckpointReconciliationGate;
  readerId: string;
  surfaceId: string;
  requestedAt: string;
  requestId?: string;
}): PlatformStorageKernelActiveViewReadManifest {
  const blockers = platformStorageKernelActiveViewReadBlockers(input);
  const accepted = blockers.length === 0;
  const manifest = {
    id: platformStorageKernelActiveViewReadManifestId(input),
    kind: "platform_storage_kernel_active_view_read_manifest" as const,
    status: accepted ? "ready" as const : "partial" as const,
    decision: accepted ? "accept" as const : "block" as const,
    snapshotId: input.snapshot.id,
    snapshotDigest: input.snapshot.snapshotDigest,
    refId: input.snapshot.refId,
    viewId: input.snapshot.viewId,
    trusted: input.snapshot.trusted,
    readerId: input.readerId,
    surfaceId: input.surfaceId,
    requestedAt: input.requestedAt,
    ...(accepted && input.snapshot.headTransactionId ? {
      headTransactionId: input.snapshot.headTransactionId
    } : {}),
    readableTransactionIds: accepted ? input.snapshot.visibleTransactionIds : [],
    blockerCount: blockers.length,
    blockers
  };
  return {
    ...manifest,
    readDigest: platformStorageKernelActiveViewReadDigest(manifest)
  };
}

export function platformStorageKernelActiveViewReadLedgerEntryFromManifest(input: {
  manifest: PlatformStorageKernelActiveViewReadManifest;
  sequence?: number;
  previousLedgerDigest?: string;
}): PlatformStorageKernelActiveViewReadLedgerEntry {
  const sequence = input.sequence ?? 0;
  const ledgerDigest = platformStorageKernelActiveViewReadLedgerDigest({
    manifest: input.manifest,
    sequence
  });
  return {
    id: `${input.manifest.id}.ledger.${sequence}`,
    kind: "platform_storage_kernel_active_view_read_ledger_entry",
    sequence,
    readId: input.manifest.id,
    snapshotId: input.manifest.snapshotId,
    refId: input.manifest.refId,
    viewId: input.manifest.viewId,
    decision: input.manifest.decision,
    trusted: input.manifest.trusted,
    readerId: input.manifest.readerId,
    surfaceId: input.manifest.surfaceId,
    requestedAt: input.manifest.requestedAt,
    readDigest: input.manifest.readDigest,
    readableTransactionCount: input.manifest.readableTransactionIds.length,
    blockerCount: input.manifest.blockerCount,
    ...(input.previousLedgerDigest ? { previousLedgerDigest: input.previousLedgerDigest } : {}),
    ledgerDigest,
    chainDigest: platformStorageKernelActiveViewReadLedgerChainDigest({
      ledgerDigest,
      previousLedgerDigest: input.previousLedgerDigest
    })
  };
}

export function platformStorageKernelActiveViewReadLedgerEntriesFromManifests(
  manifests: readonly PlatformStorageKernelActiveViewReadManifest[]
): PlatformStorageKernelActiveViewReadLedgerEntry[] {
  const orderedManifests = [...manifests].sort(platformStorageKernelActiveViewReadManifestOrder);
  const entries: PlatformStorageKernelActiveViewReadLedgerEntry[] = [];
  for (const [sequence, manifest] of orderedManifests.entries()) {
    entries.push(platformStorageKernelActiveViewReadLedgerEntryFromManifest({
      manifest,
      sequence,
      previousLedgerDigest: entries[sequence - 1]?.ledgerDigest
    }));
  }
  return entries;
}

export function platformStorageKernelActiveViewReadLedgerChainAuditFromEntries(input: {
  entries: readonly PlatformStorageKernelActiveViewReadLedgerEntry[];
}): PlatformStorageKernelActiveViewReadLedgerChainAudit {
  const entries = [...input.entries].sort((left, right) => left.sequence - right.sequence);
  const issues = entries.flatMap((entry, index) =>
    platformStorageKernelActiveViewReadLedgerChainIssues(entry, entries[index - 1], index)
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

export function platformStorageKernelActiveViewReadLedgerCheckpointFromEntries(input: {
  entries: readonly PlatformStorageKernelActiveViewReadLedgerEntry[];
}): PlatformStorageKernelActiveViewReadLedgerCheckpoint {
  const entries = [...input.entries].sort((left, right) => left.sequence - right.sequence);
  const headEntry = entries[entries.length - 1];
  const chainAudit = platformStorageKernelActiveViewReadLedgerChainAuditFromEntries({ entries });
  return {
    id: PLATFORM_STORAGE_KERNEL_ACTIVE_VIEW_READ_LEDGER_CHECKPOINT_ID,
    kind: "platform_storage_kernel_active_view_read_ledger_checkpoint",
    status: chainAudit.status,
    entryCount: chainAudit.entryCount,
    issueCount: chainAudit.issueCount,
    ...(headEntry ? {
      headEntryId: headEntry.id,
      headSequence: headEntry.sequence,
      headLedgerDigest: headEntry.ledgerDigest,
      headChainDigest: headEntry.chainDigest
    } : {}),
    checkpointDigest: platformStorageKernelActiveViewReadLedgerCheckpointDigest({
      chainAudit,
      headEntry
    })
  };
}

export function platformStorageKernelActiveViewReadLedgerCheckpointDriftAuditFromEntries(input: {
  entries: readonly PlatformStorageKernelActiveViewReadLedgerEntry[];
  expectedCheckpoint?: PlatformStorageKernelActiveViewReadLedgerCheckpoint;
}): PlatformStorageKernelActiveViewReadLedgerCheckpointDriftAudit {
  const actualCheckpoint = platformStorageKernelActiveViewReadLedgerCheckpointFromEntries(input);
  const expectedCheckpoint = input.expectedCheckpoint ?? actualCheckpoint;
  const issues = platformStorageKernelActiveViewReadLedgerCheckpointDriftIssues(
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

export function platformStorageKernelActiveViewReadLedgerCheckpointReconciliationGateFromEntries(input: {
  entries: readonly PlatformStorageKernelActiveViewReadLedgerEntry[];
  expectedCheckpoint?: PlatformStorageKernelActiveViewReadLedgerCheckpoint;
}): PlatformStorageKernelActiveViewReadLedgerCheckpointReconciliationGate {
  const chainAudit = platformStorageKernelActiveViewReadLedgerChainAuditFromEntries(input);
  const checkpointDrift = platformStorageKernelActiveViewReadLedgerCheckpointDriftAuditFromEntries(input);
  const blockers = platformStorageKernelActiveViewReadLedgerCheckpointReconciliationBlockers({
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

export function platformStorageKernelActiveViewReadReceipt(input: {
  manifest: PlatformStorageKernelActiveViewReadManifest;
  readLedgerGate: PlatformStorageKernelActiveViewReadLedgerCheckpointReconciliationGate;
}): PlatformStorageKernelActiveViewReadReceipt {
  const blockers = platformStorageKernelActiveViewReadReceiptBlockers(input);
  const accepted = blockers.length === 0;
  const receipt = {
    id: `${input.manifest.id}.receipt` as PlatformStorageKernelActiveViewReadReceipt["id"],
    kind: "platform_storage_kernel_active_view_read_receipt" as const,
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
    ...(accepted && input.manifest.headTransactionId ? {
      headTransactionId: input.manifest.headTransactionId
    } : {}),
    readableTransactionIds: accepted ? input.manifest.readableTransactionIds : [],
    blockerCount: blockers.length,
    blockers
  };
  return {
    ...receipt,
    receiptDigest: platformStorageKernelActiveViewReadReceiptDigest(receipt)
  };
}

function platformStorageKernelActiveViewReadBlockers(input: {
  snapshot: PlatformStorageKernelActiveViewSnapshot;
  snapshotGate: PlatformStorageKernelActiveViewSnapshotReconciliationGate;
  snapshotLedgerGate: PlatformStorageKernelActiveViewSnapshotLedgerCheckpointReconciliationGate;
}): PlatformStorageKernelActiveViewReadBlocker[] {
  return [
    ...(!input.snapshot.trusted ? [{
      blockerType: "snapshot_not_trusted" as const,
      issueCount: Math.max(input.snapshot.blockerCount, 1)
    }] : []),
    ...(input.snapshotGate.decision !== "accept" ? [{
      blockerType: "snapshot_reconciliation_blocked" as const,
      issueCount: Math.max(input.snapshotGate.blockerCount, 1)
    }] : []),
    ...(input.snapshotLedgerGate.decision !== "accept" ? [{
      blockerType: "snapshot_ledger_checkpoint_not_trusted" as const,
      issueCount: Math.max(input.snapshotLedgerGate.blockerCount, 1)
    }] : [])
  ];
}

function platformStorageKernelActiveViewReadLedgerChainIssues(
  entry: PlatformStorageKernelActiveViewReadLedgerEntry,
  previousEntry: PlatformStorageKernelActiveViewReadLedgerEntry | undefined,
  expectedSequence: number
): PlatformStorageKernelActiveViewReadLedgerChainIssue[] {
  const expectedPreviousLedgerDigest = previousEntry?.ledgerDigest;
  const expectedChainDigest = platformStorageKernelActiveViewReadLedgerChainDigest({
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

function platformStorageKernelActiveViewReadLedgerCheckpointDriftIssues(
  expectedCheckpoint: PlatformStorageKernelActiveViewReadLedgerCheckpoint,
  actualCheckpoint: PlatformStorageKernelActiveViewReadLedgerCheckpoint
): PlatformStorageKernelActiveViewReadLedgerCheckpointDriftIssue[] {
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

function platformStorageKernelActiveViewReadLedgerCheckpointReconciliationBlockers(input: {
  chainAudit: PlatformStorageKernelActiveViewReadLedgerChainAudit;
  checkpointDrift: PlatformStorageKernelActiveViewReadLedgerCheckpointDriftAudit;
}): PlatformStorageKernelActiveViewReadLedgerCheckpointReconciliationBlocker[] {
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

function platformStorageKernelActiveViewReadReceiptBlockers(input: {
  manifest: PlatformStorageKernelActiveViewReadManifest;
  readLedgerGate: PlatformStorageKernelActiveViewReadLedgerCheckpointReconciliationGate;
}): PlatformStorageKernelActiveViewReadReceiptBlocker[] {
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

function platformStorageKernelActiveViewReadManifestId(input: {
  snapshot: PlatformStorageKernelActiveViewSnapshot;
  readerId: string;
  surfaceId: string;
  requestedAt: string;
  requestId?: string;
}): PlatformStorageKernelActiveViewReadManifest["id"] {
  return [
    "platform_storage_kernel.active_view_read",
    input.snapshot.id,
    input.surfaceId,
    input.readerId,
    input.requestId ?? input.requestedAt
  ].join(".") as PlatformStorageKernelActiveViewReadManifest["id"];
}

function platformStorageKernelActiveViewReadDigest(
  manifest: Omit<PlatformStorageKernelActiveViewReadManifest, "readDigest">
): string {
  return [
    manifest.status,
    manifest.decision,
    manifest.snapshotId,
    manifest.snapshotDigest,
    manifest.refId,
    manifest.viewId,
    manifest.trusted ? "trusted" : "blocked",
    manifest.readerId,
    manifest.surfaceId,
    manifest.requestedAt,
    manifest.headTransactionId ?? "",
    manifest.readableTransactionIds.join("|"),
    manifest.blockerCount,
    ...manifest.blockers.map((blocker) => `${blocker.blockerType}:${blocker.issueCount}`)
  ].join("||");
}

function platformStorageKernelActiveViewReadLedgerDigest(input: {
  manifest: PlatformStorageKernelActiveViewReadManifest;
  sequence: number;
}): string {
  return [
    input.sequence,
    input.manifest.id,
    input.manifest.snapshotId,
    input.manifest.refId,
    input.manifest.viewId,
    input.manifest.decision,
    input.manifest.trusted ? "trusted" : "blocked",
    input.manifest.readerId,
    input.manifest.surfaceId,
    input.manifest.requestedAt,
    input.manifest.readableTransactionIds.length,
    input.manifest.blockerCount,
    input.manifest.readDigest
  ].join("||");
}

function platformStorageKernelActiveViewReadLedgerChainDigest(input: {
  ledgerDigest: string;
  previousLedgerDigest?: string;
}): string {
  return [
    input.previousLedgerDigest ?? "root",
    input.ledgerDigest
  ].join("||");
}

function platformStorageKernelActiveViewReadLedgerCheckpointDigest(input: {
  chainAudit: PlatformStorageKernelActiveViewReadLedgerChainAudit;
  headEntry?: PlatformStorageKernelActiveViewReadLedgerEntry;
}): string {
  return [
    input.chainAudit.entryCount,
    input.chainAudit.status,
    input.chainAudit.issueCount,
    input.headEntry?.id ?? "none",
    input.headEntry?.chainDigest ?? "root"
  ].join("||");
}

function platformStorageKernelActiveViewReadReceiptDigest(
  receipt: Omit<PlatformStorageKernelActiveViewReadReceipt, "receiptDigest">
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
    receipt.headTransactionId ?? "",
    receipt.readableTransactionIds.join("|"),
    receipt.blockerCount,
    ...receipt.blockers.map((blocker) => `${blocker.blockerType}:${blocker.issueCount}`)
  ].join("||");
}

function platformStorageKernelActiveViewReadManifestOrder(
  left: PlatformStorageKernelActiveViewReadManifest,
  right: PlatformStorageKernelActiveViewReadManifest
): number {
  return left.requestedAt.localeCompare(right.requestedAt) || left.id.localeCompare(right.id);
}
