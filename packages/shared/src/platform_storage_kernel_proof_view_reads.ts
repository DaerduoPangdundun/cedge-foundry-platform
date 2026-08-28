import type {
  PlatformKernelCatalogCoverageStatus
} from "./platform_kernel_catalog.js";
import type {
  PlatformStorageKernelActiveViewReadReceiptRefReadReceiptId
} from "./platform_storage_kernel_proof_receipt_ref_read_receipts.js";
import type {
  PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefTrustDecision
} from "./platform_storage_kernel_proof_view_refs.js";
import type {
  PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshot,
  PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotId,
  PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerCheckpointReconciliationGate,
  PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotReconciliationGate
} from "./platform_storage_kernel_proof_view_ref_snapshots.js";

export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadManifestId =
  `platform_storage_kernel.active_view_read_receipt_ref_read_receipt_view_ref_read.${string}`;
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadBlockerType =
  | "snapshot_not_trusted"
  | "snapshot_reconciliation_blocked"
  | "snapshot_ledger_checkpoint_not_trusted";

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadBlocker {
  blockerType: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadBlockerType;
  issueCount: number;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadManifest {
  id: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadManifestId;
  kind: "platform_storage_kernel_active_view_read_receipt_ref_read_receipt_view_ref_read_manifest";
  status: PlatformKernelCatalogCoverageStatus;
  decision: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefTrustDecision;
  snapshotId: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotId;
  snapshotDigest: string;
  refId: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshot["refId"];
  viewId: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshot["viewId"];
  trusted: boolean;
  readerId: string;
  surfaceId: string;
  requestedAt: string;
  headReceiptId?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptId;
  readableReceiptIds: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptId[];
  acceptedReceiptIds: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptId[];
  blockedReceiptIds: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptId[];
  blockerCount: number;
  blockers: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadBlocker[];
  readDigest: string;
}

export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerEntryId =
  `${PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadManifestId}.ledger.${number}`;
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerCheckpointId =
  "platform_storage_kernel.active_view_read_receipt_ref_read_receipt_view_ref_read_ledger_checkpoint";
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerChainIssueType =
  | "non_contiguous_sequence"
  | "broken_previous_digest"
  | "broken_chain_digest";
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerCheckpointDriftIssueType =
  "changed_checkpoint";
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerCheckpointReconciliationDecision =
  | "accept"
  | "block";
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerCheckpointReconciliationBlockerType =
  | "ledger_chain_issue"
  | "checkpoint_drift";

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerEntry {
  id: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerEntryId;
  kind: "platform_storage_kernel_active_view_read_receipt_ref_read_receipt_view_ref_read_ledger_entry";
  sequence: number;
  readId: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadManifestId;
  snapshotId: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadManifest["snapshotId"];
  refId: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadManifest["refId"];
  viewId: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadManifest["viewId"];
  decision: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefTrustDecision;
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

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerChainIssue {
  issueType: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerChainIssueType;
  entryId: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerEntryId;
  expectedSequence?: number;
  actualSequence?: number;
  expectedPreviousLedgerDigest?: string;
  actualPreviousLedgerDigest?: string;
  expectedChainDigest?: string;
  actualChainDigest?: string;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerChainAudit {
  status: PlatformKernelCatalogCoverageStatus;
  entryCount: number;
  issueCount: number;
  nonContiguousSequenceCount: number;
  brokenPreviousDigestCount: number;
  brokenChainDigestCount: number;
  issues: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerChainIssue[];
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerCheckpoint {
  id: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerCheckpointId;
  kind: "platform_storage_kernel_active_view_read_receipt_ref_read_receipt_view_ref_read_ledger_checkpoint";
  status: PlatformKernelCatalogCoverageStatus;
  entryCount: number;
  issueCount: number;
  headEntryId?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerEntryId;
  headSequence?: number;
  headLedgerDigest?: string;
  headChainDigest?: string;
  checkpointDigest: string;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerCheckpointDriftIssue {
  issueType: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerCheckpointDriftIssueType;
  expectedDigest: string;
  actualDigest: string;
  expectedEntryCount: number;
  actualEntryCount: number;
  expectedIssueCount: number;
  actualIssueCount: number;
  expectedHeadChainDigest?: string;
  actualHeadChainDigest?: string;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerCheckpointDriftAudit {
  status: PlatformKernelCatalogCoverageStatus;
  checkpointId?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerCheckpointId;
  checkpointDigest?: string;
  expectedCheckpointDigest: string;
  actualCheckpointDigest: string;
  issueCount: number;
  changedCheckpointCount: number;
  issues: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerCheckpointDriftIssue[];
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerCheckpointReconciliationBlocker {
  blockerType: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerCheckpointReconciliationBlockerType;
  issueCount: number;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerCheckpointReconciliationGate {
  status: PlatformKernelCatalogCoverageStatus;
  decision: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerCheckpointReconciliationDecision;
  chainAuditStatus: PlatformKernelCatalogCoverageStatus;
  chainAuditIssueCount: number;
  checkpointDriftStatus: PlatformKernelCatalogCoverageStatus;
  checkpointDriftIssueCount: number;
  blockerCount: number;
  blockers: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerCheckpointReconciliationBlocker[];
}

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadManifest(input: {
  snapshot: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshot;
  snapshotGate: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotReconciliationGate;
  snapshotLedgerGate: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerCheckpointReconciliationGate;
  readerId: string;
  surfaceId: string;
  requestedAt: string;
  requestId?: string;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadManifest {
  const blockers = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadBlockers(input);
  const accepted = blockers.length === 0;
  const manifest = {
    id: platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadManifestId(input),
    kind: "platform_storage_kernel_active_view_read_receipt_ref_read_receipt_view_ref_read_manifest" as const,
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
    readDigest: platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadDigest(manifest)
  };
}

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadBlockers(input: {
  snapshot: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshot;
  snapshotGate: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotReconciliationGate;
  snapshotLedgerGate: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshotLedgerCheckpointReconciliationGate;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadBlocker[] {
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

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadManifestId(input: {
  snapshot: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefSnapshot;
  readerId: string;
  surfaceId: string;
  requestedAt: string;
  requestId?: string;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadManifest["id"] {
  return [
    "platform_storage_kernel.active_view_read_receipt_ref_read_receipt_view_ref_read",
    input.snapshot.id,
    input.surfaceId,
    input.readerId,
    input.requestId ?? input.requestedAt
  ].join(".") as PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadManifest["id"];
}

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadDigest(
  manifest: Omit<PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadManifest, "readDigest">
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

const PLATFORM_STORAGE_KERNEL_ACTIVE_VIEW_READ_RECEIPT_REF_READ_RECEIPT_VIEW_REF_READ_LEDGER_CHECKPOINT_ID =
  "platform_storage_kernel.active_view_read_receipt_ref_read_receipt_view_ref_read_ledger_checkpoint";

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerEntryFromManifest(input: {
  manifest: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadManifest;
  sequence?: number;
  previousLedgerDigest?: string;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerEntry {
  const sequence = input.sequence ?? 0;
  const ledgerDigest = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerDigest({
    manifest: input.manifest,
    sequence
  });
  return {
    id: `${input.manifest.id}.ledger.${sequence}`,
    kind: "platform_storage_kernel_active_view_read_receipt_ref_read_receipt_view_ref_read_ledger_entry",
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
    chainDigest: platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerChainDigest({
      ledgerDigest,
      previousLedgerDigest: input.previousLedgerDigest
    })
  };
}

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerEntriesFromManifests(
  manifests: readonly PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadManifest[]
): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerEntry[] {
  const orderedManifests = [...manifests].sort(
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadManifestOrder
  );
  const entries: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerEntry[] = [];
  for (const [sequence, manifest] of orderedManifests.entries()) {
    entries.push(platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerEntryFromManifest({
      manifest,
      sequence,
      previousLedgerDigest: entries[sequence - 1]?.ledgerDigest
    }));
  }
  return entries;
}

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerChainAuditFromEntries(input: {
  entries: readonly PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerEntry[];
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerChainAudit {
  const entries = [...input.entries].sort((left, right) => left.sequence - right.sequence);
  const issues = entries.flatMap((entry, index) =>
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerChainIssues(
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

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerCheckpointFromEntries(input: {
  entries: readonly PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerEntry[];
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerCheckpoint {
  const entries = [...input.entries].sort((left, right) => left.sequence - right.sequence);
  const headEntry = entries[entries.length - 1];
  const chainAudit = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerChainAuditFromEntries({
    entries
  });
  return {
    id: PLATFORM_STORAGE_KERNEL_ACTIVE_VIEW_READ_RECEIPT_REF_READ_RECEIPT_VIEW_REF_READ_LEDGER_CHECKPOINT_ID,
    kind: "platform_storage_kernel_active_view_read_receipt_ref_read_receipt_view_ref_read_ledger_checkpoint",
    status: chainAudit.status,
    entryCount: chainAudit.entryCount,
    issueCount: chainAudit.issueCount,
    ...(headEntry ? {
      headEntryId: headEntry.id,
      headSequence: headEntry.sequence,
      headLedgerDigest: headEntry.ledgerDigest,
      headChainDigest: headEntry.chainDigest
    } : {}),
    checkpointDigest: platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerCheckpointDigest({
      chainAudit,
      headEntry
    })
  };
}

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerCheckpointDriftAuditFromEntries(input: {
  entries: readonly PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerEntry[];
  expectedCheckpoint?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerCheckpoint;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerCheckpointDriftAudit {
  const actualCheckpoint =
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerCheckpointFromEntries(input);
  const expectedCheckpoint = input.expectedCheckpoint ?? actualCheckpoint;
  const issues = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerCheckpointDriftIssues(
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

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerCheckpointReconciliationGateFromEntries(input: {
  entries: readonly PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerEntry[];
  expectedCheckpoint?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerCheckpoint;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerCheckpointReconciliationGate {
  const chainAudit =
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerChainAuditFromEntries(input);
  const checkpointDrift =
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerCheckpointDriftAuditFromEntries(input);
  const blockers =
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerCheckpointReconciliationBlockers({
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

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerChainIssues(
  entry: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerEntry,
  previousEntry: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerEntry | undefined,
  expectedSequence: number
): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerChainIssue[] {
  const expectedPreviousLedgerDigest = previousEntry?.ledgerDigest;
  const expectedChainDigest = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerChainDigest({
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

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerCheckpointDriftIssues(
  expectedCheckpoint: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerCheckpoint,
  actualCheckpoint: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerCheckpoint
): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerCheckpointDriftIssue[] {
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

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerCheckpointReconciliationBlockers(input: {
  chainAudit: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerChainAudit;
  checkpointDrift: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerCheckpointDriftAudit;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerCheckpointReconciliationBlocker[] {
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

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerDigest(input: {
  manifest: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadManifest;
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

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerChainDigest(input: {
  ledgerDigest: string;
  previousLedgerDigest?: string;
}): string {
  return [
    input.previousLedgerDigest ?? "root",
    input.ledgerDigest
  ].join("||");
}

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerCheckpointDigest(input: {
  chainAudit: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerChainAudit;
  headEntry?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadLedgerEntry;
}): string {
  return [
    input.chainAudit.entryCount,
    input.chainAudit.status,
    input.chainAudit.issueCount,
    input.headEntry?.id ?? "none",
    input.headEntry?.chainDigest ?? "root"
  ].join("||");
}

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadManifestOrder(
  left: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadManifest,
  right: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadManifest
): number {
  return left.requestedAt.localeCompare(right.requestedAt) || left.id.localeCompare(right.id);
}
