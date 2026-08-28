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
  PlatformStorageKernelActiveViewReadReceiptRefSnapshot,
  PlatformStorageKernelActiveViewReadReceiptRefSnapshotId,
  PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerCheckpointReconciliationGate,
  PlatformStorageKernelActiveViewReadReceiptRefSnapshotReconciliationGate
} from "./platform_storage_kernel_proof_receipt_ref_snapshots.js";

export type PlatformStorageKernelActiveViewReadReceiptRefReadManifestId =
  `platform_storage_kernel.active_view_read_receipt_ref_read.${string}`;
export type PlatformStorageKernelActiveViewReadReceiptRefReadBlockerType =
  | "snapshot_not_trusted"
  | "snapshot_reconciliation_blocked"
  | "snapshot_ledger_checkpoint_not_trusted";

export interface PlatformStorageKernelActiveViewReadReceiptRefReadBlocker {
  blockerType: PlatformStorageKernelActiveViewReadReceiptRefReadBlockerType;
  issueCount: number;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadManifest {
  id: PlatformStorageKernelActiveViewReadReceiptRefReadManifestId;
  kind: "platform_storage_kernel_active_view_read_receipt_ref_read_manifest";
  status: PlatformKernelCatalogCoverageStatus;
  decision: PlatformStorageKernelActiveViewReadReceiptRefTrustDecision;
  snapshotId: PlatformStorageKernelActiveViewReadReceiptRefSnapshotId;
  snapshotDigest: string;
  refId: PlatformStorageKernelActiveViewReadReceiptRefSnapshot["refId"];
  viewId: PlatformStorageKernelActiveViewReadReceiptRefSnapshot["viewId"];
  trusted: boolean;
  readerId: string;
  surfaceId: string;
  requestedAt: string;
  headReceiptId?: PlatformStorageKernelActiveViewReadReceiptId;
  readableReceiptIds: PlatformStorageKernelActiveViewReadReceiptId[];
  acceptedReceiptIds: PlatformStorageKernelActiveViewReadReceiptId[];
  blockedReceiptIds: PlatformStorageKernelActiveViewReadReceiptId[];
  blockerCount: number;
  blockers: PlatformStorageKernelActiveViewReadReceiptRefReadBlocker[];
  readDigest: string;
}

export type PlatformStorageKernelActiveViewReadReceiptRefReadLedgerEntryId =
  `${PlatformStorageKernelActiveViewReadReceiptRefReadManifestId}.ledger.${number}`;
export type PlatformStorageKernelActiveViewReadReceiptRefReadLedgerCheckpointId =
  "platform_storage_kernel.active_view_read_receipt_ref_read_ledger_checkpoint";
export type PlatformStorageKernelActiveViewReadReceiptRefReadLedgerChainIssueType =
  | "non_contiguous_sequence"
  | "broken_previous_digest"
  | "broken_chain_digest";
export type PlatformStorageKernelActiveViewReadReceiptRefReadLedgerCheckpointDriftIssueType =
  "changed_checkpoint";
export type PlatformStorageKernelActiveViewReadReceiptRefReadLedgerCheckpointReconciliationDecision =
  | "accept"
  | "block";
export type PlatformStorageKernelActiveViewReadReceiptRefReadLedgerCheckpointReconciliationBlockerType =
  | "ledger_chain_issue"
  | "checkpoint_drift";

export interface PlatformStorageKernelActiveViewReadReceiptRefReadLedgerEntry {
  id: PlatformStorageKernelActiveViewReadReceiptRefReadLedgerEntryId;
  kind: "platform_storage_kernel_active_view_read_receipt_ref_read_ledger_entry";
  sequence: number;
  readId: PlatformStorageKernelActiveViewReadReceiptRefReadManifestId;
  snapshotId: PlatformStorageKernelActiveViewReadReceiptRefReadManifest["snapshotId"];
  refId: PlatformStorageKernelActiveViewReadReceiptRefReadManifest["refId"];
  viewId: PlatformStorageKernelActiveViewReadReceiptRefReadManifest["viewId"];
  decision: PlatformStorageKernelActiveViewReadReceiptRefTrustDecision;
  trusted: boolean;
  readerId: string;
  surfaceId: string;
  requestedAt: string;
  readDigest: string;
  readableReceiptCount: number;
  acceptedReceiptCount: number;
  blockedReceiptCount: number;
  blockerCount: number;
  previousLedgerDigest?: string;
  ledgerDigest: string;
  chainDigest: string;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadLedgerChainIssue {
  issueType: PlatformStorageKernelActiveViewReadReceiptRefReadLedgerChainIssueType;
  entryId: PlatformStorageKernelActiveViewReadReceiptRefReadLedgerEntryId;
  expectedSequence?: number;
  actualSequence?: number;
  expectedPreviousLedgerDigest?: string;
  actualPreviousLedgerDigest?: string;
  expectedChainDigest?: string;
  actualChainDigest?: string;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadLedgerChainAudit {
  status: PlatformKernelCatalogCoverageStatus;
  entryCount: number;
  issueCount: number;
  nonContiguousSequenceCount: number;
  brokenPreviousDigestCount: number;
  brokenChainDigestCount: number;
  issues: PlatformStorageKernelActiveViewReadReceiptRefReadLedgerChainIssue[];
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadLedgerCheckpoint {
  id: PlatformStorageKernelActiveViewReadReceiptRefReadLedgerCheckpointId;
  kind: "platform_storage_kernel_active_view_read_receipt_ref_read_ledger_checkpoint";
  status: PlatformKernelCatalogCoverageStatus;
  entryCount: number;
  issueCount: number;
  headEntryId?: PlatformStorageKernelActiveViewReadReceiptRefReadLedgerEntryId;
  headSequence?: number;
  headLedgerDigest?: string;
  headChainDigest?: string;
  checkpointDigest: string;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadLedgerCheckpointDriftIssue {
  issueType: PlatformStorageKernelActiveViewReadReceiptRefReadLedgerCheckpointDriftIssueType;
  expectedDigest: string;
  actualDigest: string;
  expectedEntryCount: number;
  actualEntryCount: number;
  expectedIssueCount: number;
  actualIssueCount: number;
  expectedHeadChainDigest?: string;
  actualHeadChainDigest?: string;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadLedgerCheckpointDriftAudit {
  status: PlatformKernelCatalogCoverageStatus;
  checkpointId?: PlatformStorageKernelActiveViewReadReceiptRefReadLedgerCheckpointId;
  checkpointDigest?: string;
  expectedCheckpointDigest: string;
  actualCheckpointDigest: string;
  issueCount: number;
  changedCheckpointCount: number;
  issues: PlatformStorageKernelActiveViewReadReceiptRefReadLedgerCheckpointDriftIssue[];
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadLedgerCheckpointReconciliationBlocker {
  blockerType: PlatformStorageKernelActiveViewReadReceiptRefReadLedgerCheckpointReconciliationBlockerType;
  issueCount: number;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadLedgerCheckpointReconciliationGate {
  status: PlatformKernelCatalogCoverageStatus;
  decision: PlatformStorageKernelActiveViewReadReceiptRefReadLedgerCheckpointReconciliationDecision;
  chainAuditStatus: PlatformKernelCatalogCoverageStatus;
  chainAuditIssueCount: number;
  checkpointDriftStatus: PlatformKernelCatalogCoverageStatus;
  checkpointDriftIssueCount: number;
  blockerCount: number;
  blockers: PlatformStorageKernelActiveViewReadReceiptRefReadLedgerCheckpointReconciliationBlocker[];
}

export function platformStorageKernelActiveViewReadReceiptRefReadManifest(input: {
  snapshot: PlatformStorageKernelActiveViewReadReceiptRefSnapshot;
  snapshotGate: PlatformStorageKernelActiveViewReadReceiptRefSnapshotReconciliationGate;
  snapshotLedgerGate: PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerCheckpointReconciliationGate;
  readerId: string;
  surfaceId: string;
  requestedAt: string;
  requestId?: string;
}): PlatformStorageKernelActiveViewReadReceiptRefReadManifest {
  const blockers = platformStorageKernelActiveViewReadReceiptRefReadBlockers(input);
  const accepted = blockers.length === 0;
  const manifest = {
    id: platformStorageKernelActiveViewReadReceiptRefReadManifestId(input),
    kind: "platform_storage_kernel_active_view_read_receipt_ref_read_manifest" as const,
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
    ...(accepted && input.snapshot.headReceiptId ? {
      headReceiptId: input.snapshot.headReceiptId
    } : {}),
    readableReceiptIds: accepted ? input.snapshot.visibleReceiptIds : [],
    acceptedReceiptIds: accepted ? input.snapshot.acceptedReceiptIds : [],
    blockedReceiptIds: accepted ? input.snapshot.blockedReceiptIds : [],
    blockerCount: blockers.length,
    blockers
  };
  return {
    ...manifest,
    readDigest: platformStorageKernelActiveViewReadReceiptRefReadDigest(manifest)
  };
}

function platformStorageKernelActiveViewReadReceiptRefReadBlockers(input: {
  snapshot: PlatformStorageKernelActiveViewReadReceiptRefSnapshot;
  snapshotGate: PlatformStorageKernelActiveViewReadReceiptRefSnapshotReconciliationGate;
  snapshotLedgerGate: PlatformStorageKernelActiveViewReadReceiptRefSnapshotLedgerCheckpointReconciliationGate;
}): PlatformStorageKernelActiveViewReadReceiptRefReadBlocker[] {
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

function platformStorageKernelActiveViewReadReceiptRefReadManifestId(input: {
  snapshot: PlatformStorageKernelActiveViewReadReceiptRefSnapshot;
  readerId: string;
  surfaceId: string;
  requestedAt: string;
  requestId?: string;
}): PlatformStorageKernelActiveViewReadReceiptRefReadManifest["id"] {
  return [
    "platform_storage_kernel.active_view_read_receipt_ref_read",
    input.snapshot.id,
    input.surfaceId,
    input.readerId,
    input.requestId ?? input.requestedAt
  ].join(".") as PlatformStorageKernelActiveViewReadReceiptRefReadManifest["id"];
}

function platformStorageKernelActiveViewReadReceiptRefReadDigest(
  manifest: Omit<PlatformStorageKernelActiveViewReadReceiptRefReadManifest, "readDigest">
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
    manifest.headReceiptId ?? "",
    manifest.readableReceiptIds.join("|"),
    manifest.acceptedReceiptIds.join("|"),
    manifest.blockedReceiptIds.join("|"),
    manifest.blockerCount,
    ...manifest.blockers.map((blocker) => `${blocker.blockerType}:${blocker.issueCount}`)
  ].join("||");
}

const PLATFORM_STORAGE_KERNEL_ACTIVE_VIEW_READ_RECEIPT_REF_READ_LEDGER_CHECKPOINT_ID =
  "platform_storage_kernel.active_view_read_receipt_ref_read_ledger_checkpoint";

export function platformStorageKernelActiveViewReadReceiptRefReadLedgerEntryFromManifest(input: {
  manifest: PlatformStorageKernelActiveViewReadReceiptRefReadManifest;
  sequence?: number;
  previousLedgerDigest?: string;
}): PlatformStorageKernelActiveViewReadReceiptRefReadLedgerEntry {
  const sequence = input.sequence ?? 0;
  const ledgerDigest = platformStorageKernelActiveViewReadReceiptRefReadLedgerDigest({
    manifest: input.manifest,
    sequence
  });
  return {
    id: `${input.manifest.id}.ledger.${sequence}`,
    kind: "platform_storage_kernel_active_view_read_receipt_ref_read_ledger_entry",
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
    readableReceiptCount: input.manifest.readableReceiptIds.length,
    acceptedReceiptCount: input.manifest.acceptedReceiptIds.length,
    blockedReceiptCount: input.manifest.blockedReceiptIds.length,
    blockerCount: input.manifest.blockerCount,
    ...(input.previousLedgerDigest ? { previousLedgerDigest: input.previousLedgerDigest } : {}),
    ledgerDigest,
    chainDigest: platformStorageKernelActiveViewReadReceiptRefReadLedgerChainDigest({
      ledgerDigest,
      previousLedgerDigest: input.previousLedgerDigest
    })
  };
}

export function platformStorageKernelActiveViewReadReceiptRefReadLedgerEntriesFromManifests(
  manifests: readonly PlatformStorageKernelActiveViewReadReceiptRefReadManifest[]
): PlatformStorageKernelActiveViewReadReceiptRefReadLedgerEntry[] {
  const orderedManifests = [...manifests].sort(platformStorageKernelActiveViewReadReceiptRefReadManifestOrder);
  const entries: PlatformStorageKernelActiveViewReadReceiptRefReadLedgerEntry[] = [];
  for (const [sequence, manifest] of orderedManifests.entries()) {
    entries.push(platformStorageKernelActiveViewReadReceiptRefReadLedgerEntryFromManifest({
      manifest,
      sequence,
      previousLedgerDigest: entries[sequence - 1]?.ledgerDigest
    }));
  }
  return entries;
}

export function platformStorageKernelActiveViewReadReceiptRefReadLedgerChainAuditFromEntries(input: {
  entries: readonly PlatformStorageKernelActiveViewReadReceiptRefReadLedgerEntry[];
}): PlatformStorageKernelActiveViewReadReceiptRefReadLedgerChainAudit {
  const entries = [...input.entries].sort((left, right) => left.sequence - right.sequence);
  const issues = entries.flatMap((entry, index) =>
    platformStorageKernelActiveViewReadReceiptRefReadLedgerChainIssues(entry, entries[index - 1], index)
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

export function platformStorageKernelActiveViewReadReceiptRefReadLedgerCheckpointFromEntries(input: {
  entries: readonly PlatformStorageKernelActiveViewReadReceiptRefReadLedgerEntry[];
}): PlatformStorageKernelActiveViewReadReceiptRefReadLedgerCheckpoint {
  const entries = [...input.entries].sort((left, right) => left.sequence - right.sequence);
  const headEntry = entries[entries.length - 1];
  const chainAudit = platformStorageKernelActiveViewReadReceiptRefReadLedgerChainAuditFromEntries({ entries });
  return {
    id: PLATFORM_STORAGE_KERNEL_ACTIVE_VIEW_READ_RECEIPT_REF_READ_LEDGER_CHECKPOINT_ID,
    kind: "platform_storage_kernel_active_view_read_receipt_ref_read_ledger_checkpoint",
    status: chainAudit.status,
    entryCount: chainAudit.entryCount,
    issueCount: chainAudit.issueCount,
    ...(headEntry ? {
      headEntryId: headEntry.id,
      headSequence: headEntry.sequence,
      headLedgerDigest: headEntry.ledgerDigest,
      headChainDigest: headEntry.chainDigest
    } : {}),
    checkpointDigest: platformStorageKernelActiveViewReadReceiptRefReadLedgerCheckpointDigest({
      chainAudit,
      headEntry
    })
  };
}

export function platformStorageKernelActiveViewReadReceiptRefReadLedgerCheckpointDriftAuditFromEntries(input: {
  entries: readonly PlatformStorageKernelActiveViewReadReceiptRefReadLedgerEntry[];
  expectedCheckpoint?: PlatformStorageKernelActiveViewReadReceiptRefReadLedgerCheckpoint;
}): PlatformStorageKernelActiveViewReadReceiptRefReadLedgerCheckpointDriftAudit {
  const actualCheckpoint = platformStorageKernelActiveViewReadReceiptRefReadLedgerCheckpointFromEntries(input);
  const expectedCheckpoint = input.expectedCheckpoint ?? actualCheckpoint;
  const issues = platformStorageKernelActiveViewReadReceiptRefReadLedgerCheckpointDriftIssues(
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

export function platformStorageKernelActiveViewReadReceiptRefReadLedgerCheckpointReconciliationGateFromEntries(input: {
  entries: readonly PlatformStorageKernelActiveViewReadReceiptRefReadLedgerEntry[];
  expectedCheckpoint?: PlatformStorageKernelActiveViewReadReceiptRefReadLedgerCheckpoint;
}): PlatformStorageKernelActiveViewReadReceiptRefReadLedgerCheckpointReconciliationGate {
  const chainAudit = platformStorageKernelActiveViewReadReceiptRefReadLedgerChainAuditFromEntries(input);
  const checkpointDrift = platformStorageKernelActiveViewReadReceiptRefReadLedgerCheckpointDriftAuditFromEntries(input);
  const blockers = platformStorageKernelActiveViewReadReceiptRefReadLedgerCheckpointReconciliationBlockers({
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

function platformStorageKernelActiveViewReadReceiptRefReadLedgerChainIssues(
  entry: PlatformStorageKernelActiveViewReadReceiptRefReadLedgerEntry,
  previousEntry: PlatformStorageKernelActiveViewReadReceiptRefReadLedgerEntry | undefined,
  expectedSequence: number
): PlatformStorageKernelActiveViewReadReceiptRefReadLedgerChainIssue[] {
  const expectedPreviousLedgerDigest = previousEntry?.ledgerDigest;
  const expectedChainDigest = platformStorageKernelActiveViewReadReceiptRefReadLedgerChainDigest({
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

function platformStorageKernelActiveViewReadReceiptRefReadLedgerCheckpointDriftIssues(
  expectedCheckpoint: PlatformStorageKernelActiveViewReadReceiptRefReadLedgerCheckpoint,
  actualCheckpoint: PlatformStorageKernelActiveViewReadReceiptRefReadLedgerCheckpoint
): PlatformStorageKernelActiveViewReadReceiptRefReadLedgerCheckpointDriftIssue[] {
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

function platformStorageKernelActiveViewReadReceiptRefReadLedgerCheckpointReconciliationBlockers(input: {
  chainAudit: PlatformStorageKernelActiveViewReadReceiptRefReadLedgerChainAudit;
  checkpointDrift: PlatformStorageKernelActiveViewReadReceiptRefReadLedgerCheckpointDriftAudit;
}): PlatformStorageKernelActiveViewReadReceiptRefReadLedgerCheckpointReconciliationBlocker[] {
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

function platformStorageKernelActiveViewReadReceiptRefReadLedgerDigest(input: {
  manifest: PlatformStorageKernelActiveViewReadReceiptRefReadManifest;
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
    input.manifest.readableReceiptIds.length,
    input.manifest.acceptedReceiptIds.length,
    input.manifest.blockedReceiptIds.length,
    input.manifest.blockerCount,
    input.manifest.readDigest
  ].join("||");
}

function platformStorageKernelActiveViewReadReceiptRefReadLedgerChainDigest(input: {
  ledgerDigest: string;
  previousLedgerDigest?: string;
}): string {
  return [
    input.previousLedgerDigest ?? "root",
    input.ledgerDigest
  ].join("||");
}

function platformStorageKernelActiveViewReadReceiptRefReadLedgerCheckpointDigest(input: {
  chainAudit: PlatformStorageKernelActiveViewReadReceiptRefReadLedgerChainAudit;
  headEntry?: PlatformStorageKernelActiveViewReadReceiptRefReadLedgerEntry;
}): string {
  return [
    input.chainAudit.entryCount,
    input.chainAudit.status,
    input.chainAudit.issueCount,
    input.headEntry?.id ?? "none",
    input.headEntry?.chainDigest ?? "root"
  ].join("||");
}

function platformStorageKernelActiveViewReadReceiptRefReadManifestOrder(
  left: PlatformStorageKernelActiveViewReadReceiptRefReadManifest,
  right: PlatformStorageKernelActiveViewReadReceiptRefReadManifest
): number {
  return left.requestedAt.localeCompare(right.requestedAt) || left.id.localeCompare(right.id);
}
