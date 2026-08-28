import type { PlatformKernelCatalogCoverageStatus } from "./platform_kernel_catalog.js";
import type {
  PlatformStorageKernelTransactionView,
  PlatformStorageKernelTransactionViewId,
  PlatformStorageKernelTransactionViewTargetKind
} from "./platform_storage_kernel_transaction_views.js";
import type {
  PlatformStorageKernelTransactionId
} from "./platform_storage_kernel_transactions.js";

export type PlatformStorageKernelTransactionRefType =
  | "head"
  | "branch"
  | "rollback_preview";
export type PlatformStorageKernelTransactionRefId =
  `platform_storage_kernel.transaction_ref.${PlatformStorageKernelTransactionRefType}.${string}`;
export type PlatformStorageKernelTransactionRefDriftIssueType =
  "changed_ref";
export type PlatformStorageKernelTransactionRefUpdateManifestId =
  `platform_storage_kernel.transaction_ref_update.${string}`;
export type PlatformStorageKernelTransactionRefUpdateDecision =
  | "accept"
  | "block";
export type PlatformStorageKernelTransactionRefUpdateBlockerType =
  | "ref_drift"
  | "candidate_not_ready"
  | "ref_identity_mismatch";
export type PlatformStorageKernelTransactionRefUpdateLedgerEntryId =
  `${PlatformStorageKernelTransactionRefUpdateManifestId}.ledger.${number}`;
export type PlatformStorageKernelTransactionRefUpdateLedgerCheckpointId =
  "platform_storage_kernel.transaction_ref_update_ledger_checkpoint";
export type PlatformStorageKernelTransactionRefUpdateLedgerChainIssueType =
  | "non_contiguous_sequence"
  | "broken_previous_digest"
  | "broken_chain_digest";
export type PlatformStorageKernelTransactionRefUpdateLedgerCheckpointDriftIssueType =
  "changed_checkpoint";
export type PlatformStorageKernelTransactionRefUpdateLedgerCheckpointReconciliationDecision =
  | "accept"
  | "block";
export type PlatformStorageKernelTransactionRefUpdateLedgerCheckpointReconciliationBlockerType =
  | "ledger_chain_issue"
  | "checkpoint_drift";

export interface PlatformStorageKernelTransactionRefRecord {
  id: PlatformStorageKernelTransactionRefId;
  kind: "platform_storage_kernel_transaction_ref";
  refType: PlatformStorageKernelTransactionRefType;
  refName: string;
  status: PlatformKernelCatalogCoverageStatus;
  targetViewId: PlatformStorageKernelTransactionViewId;
  targetKind: PlatformStorageKernelTransactionViewTargetKind;
  targetSequence?: number;
  targetTransactionId?: PlatformStorageKernelTransactionId;
  headSequence?: number;
  headTransactionId?: PlatformStorageKernelTransactionId;
  checkpointDigest: string;
  viewDigest: PlatformStorageKernelTransactionView["viewDigest"];
  updatedAt: string;
  digest: string;
}

export interface PlatformStorageKernelTransactionRefDriftIssue {
  issueType: PlatformStorageKernelTransactionRefDriftIssueType;
  refId: PlatformStorageKernelTransactionRefId;
  expectedDigest: string;
  actualDigest: string;
  expectedHeadTransactionId?: PlatformStorageKernelTransactionId;
  actualHeadTransactionId?: PlatformStorageKernelTransactionId;
  expectedCheckpointDigest: string;
  actualCheckpointDigest: string;
}

export interface PlatformStorageKernelTransactionRefDriftAudit {
  status: PlatformKernelCatalogCoverageStatus;
  refId?: PlatformStorageKernelTransactionRefId;
  refDigest?: string;
  expectedRefDigest: string;
  actualRefDigest: string;
  issueCount: number;
  changedRefCount: number;
  issues: PlatformStorageKernelTransactionRefDriftIssue[];
}

export interface PlatformStorageKernelTransactionRefUpdateBlocker {
  blockerType: PlatformStorageKernelTransactionRefUpdateBlockerType;
  issueCount: number;
}

export interface PlatformStorageKernelTransactionRefUpdateManifest {
  id: PlatformStorageKernelTransactionRefUpdateManifestId;
  kind: "platform_storage_kernel_transaction_ref_update_manifest";
  status: PlatformKernelCatalogCoverageStatus;
  decision: PlatformStorageKernelTransactionRefUpdateDecision;
  refId: PlatformStorageKernelTransactionRefId;
  refType: PlatformStorageKernelTransactionRefType;
  refName: string;
  expectedRefDigest: string;
  currentRefDigest: string;
  candidateRefDigest: string;
  currentHeadTransactionId?: PlatformStorageKernelTransactionId;
  candidateHeadTransactionId?: PlatformStorageKernelTransactionId;
  driftStatus: PlatformKernelCatalogCoverageStatus;
  driftIssueCount: number;
  blockerCount: number;
  blockers: PlatformStorageKernelTransactionRefUpdateBlocker[];
  requestedAt: string;
  updateDigest: string;
}

export interface PlatformStorageKernelTransactionRefUpdateLedgerEntry {
  id: PlatformStorageKernelTransactionRefUpdateLedgerEntryId;
  kind: "platform_storage_kernel_transaction_ref_update_ledger_entry";
  sequence: number;
  manifestId: PlatformStorageKernelTransactionRefUpdateManifestId;
  refId: PlatformStorageKernelTransactionRefId;
  refType: PlatformStorageKernelTransactionRefType;
  refName: string;
  status: PlatformKernelCatalogCoverageStatus;
  decision: PlatformStorageKernelTransactionRefUpdateDecision;
  currentHeadTransactionId?: PlatformStorageKernelTransactionId;
  candidateHeadTransactionId?: PlatformStorageKernelTransactionId;
  updateDigest: string;
  requestedAt: string;
  previousLedgerDigest?: string;
  ledgerDigest: string;
  chainDigest: string;
}

export interface PlatformStorageKernelTransactionRefUpdateLedgerChainIssue {
  issueType: PlatformStorageKernelTransactionRefUpdateLedgerChainIssueType;
  entryId: PlatformStorageKernelTransactionRefUpdateLedgerEntryId;
  expectedSequence?: number;
  actualSequence?: number;
  expectedPreviousLedgerDigest?: string;
  actualPreviousLedgerDigest?: string;
  expectedChainDigest?: string;
  actualChainDigest?: string;
}

export interface PlatformStorageKernelTransactionRefUpdateLedgerChainAudit {
  status: PlatformKernelCatalogCoverageStatus;
  entryCount: number;
  issueCount: number;
  nonContiguousSequenceCount: number;
  brokenPreviousDigestCount: number;
  brokenChainDigestCount: number;
  issues: PlatformStorageKernelTransactionRefUpdateLedgerChainIssue[];
}

export interface PlatformStorageKernelTransactionRefUpdateLedgerCheckpoint {
  id: PlatformStorageKernelTransactionRefUpdateLedgerCheckpointId;
  kind: "platform_storage_kernel_transaction_ref_update_ledger_checkpoint";
  status: PlatformKernelCatalogCoverageStatus;
  entryCount: number;
  issueCount: number;
  headEntryId?: PlatformStorageKernelTransactionRefUpdateLedgerEntryId;
  headSequence?: number;
  headLedgerDigest?: string;
  headChainDigest?: string;
  checkpointDigest: string;
}

export interface PlatformStorageKernelTransactionRefUpdateLedgerCheckpointDriftIssue {
  issueType: PlatformStorageKernelTransactionRefUpdateLedgerCheckpointDriftIssueType;
  expectedDigest: string;
  actualDigest: string;
  expectedEntryCount: number;
  actualEntryCount: number;
  expectedIssueCount: number;
  actualIssueCount: number;
  expectedHeadChainDigest?: string;
  actualHeadChainDigest?: string;
}

export interface PlatformStorageKernelTransactionRefUpdateLedgerCheckpointDriftAudit {
  status: PlatformKernelCatalogCoverageStatus;
  checkpointId?: PlatformStorageKernelTransactionRefUpdateLedgerCheckpointId;
  checkpointDigest?: string;
  expectedCheckpointDigest: string;
  actualCheckpointDigest: string;
  issueCount: number;
  changedCheckpointCount: number;
  issues: PlatformStorageKernelTransactionRefUpdateLedgerCheckpointDriftIssue[];
}

export interface PlatformStorageKernelTransactionRefUpdateLedgerCheckpointReconciliationBlocker {
  blockerType: PlatformStorageKernelTransactionRefUpdateLedgerCheckpointReconciliationBlockerType;
  issueCount: number;
}

export interface PlatformStorageKernelTransactionRefUpdateLedgerCheckpointReconciliationGate {
  status: PlatformKernelCatalogCoverageStatus;
  decision: PlatformStorageKernelTransactionRefUpdateLedgerCheckpointReconciliationDecision;
  chainAuditStatus: PlatformKernelCatalogCoverageStatus;
  chainAuditIssueCount: number;
  checkpointDriftStatus: PlatformKernelCatalogCoverageStatus;
  checkpointDriftIssueCount: number;
  blockerCount: number;
  blockers: PlatformStorageKernelTransactionRefUpdateLedgerCheckpointReconciliationBlocker[];
}

const PLATFORM_STORAGE_KERNEL_TRANSACTION_REF_UPDATE_LEDGER_CHECKPOINT_ID =
  "platform_storage_kernel.transaction_ref_update_ledger_checkpoint";

export function platformStorageKernelTransactionRefFromView(input: {
  view: PlatformStorageKernelTransactionView;
  refName: string;
  refType?: PlatformStorageKernelTransactionRefType;
  updatedAt: string;
}): PlatformStorageKernelTransactionRefRecord {
  const refType = input.refType ?? "head";
  const ref: Omit<PlatformStorageKernelTransactionRefRecord, "digest"> = {
    id: platformStorageKernelTransactionRefId(refType, input.refName),
    kind: "platform_storage_kernel_transaction_ref",
    refType,
    refName: input.refName,
    status: input.view.status,
    targetViewId: input.view.id,
    targetKind: input.view.targetKind,
    ...(input.view.targetSequence !== undefined ? { targetSequence: input.view.targetSequence } : {}),
    ...(input.view.targetTransactionId ? { targetTransactionId: input.view.targetTransactionId } : {}),
    ...(input.view.headSequence !== undefined ? { headSequence: input.view.headSequence } : {}),
    ...(input.view.headTransactionId ? { headTransactionId: input.view.headTransactionId } : {}),
    checkpointDigest: input.view.checkpoint.checkpointDigest,
    viewDigest: input.view.viewDigest,
    updatedAt: input.updatedAt
  };
  return {
    ...ref,
    digest: platformStorageKernelTransactionRefDigest(ref)
  };
}

export function platformStorageKernelTransactionRefDriftAudit(input: {
  expectedRef: PlatformStorageKernelTransactionRefRecord;
  actualRef: PlatformStorageKernelTransactionRefRecord;
}): PlatformStorageKernelTransactionRefDriftAudit {
  const issues = platformStorageKernelTransactionRefDriftIssues(input.expectedRef, input.actualRef);
  return {
    status: issues.length ? "partial" : "ready",
    refId: input.expectedRef.id,
    refDigest: input.expectedRef.digest,
    expectedRefDigest: input.expectedRef.digest,
    actualRefDigest: input.actualRef.digest,
    issueCount: issues.length,
    changedRefCount: issues.length,
    issues
  };
}

export function platformStorageKernelTransactionRefUpdateManifest(input: {
  expectedRef: PlatformStorageKernelTransactionRefRecord;
  currentRef: PlatformStorageKernelTransactionRefRecord;
  candidateRef: PlatformStorageKernelTransactionRefRecord;
  requestedAt: string;
  updateId?: string;
}): PlatformStorageKernelTransactionRefUpdateManifest {
  const driftAudit = platformStorageKernelTransactionRefDriftAudit({
    expectedRef: input.expectedRef,
    actualRef: input.currentRef
  });
  const blockers = platformStorageKernelTransactionRefUpdateBlockers({
    currentRef: input.currentRef,
    candidateRef: input.candidateRef,
    driftAudit
  });
  const manifest = {
    id: platformStorageKernelTransactionRefUpdateManifestId(input),
    kind: "platform_storage_kernel_transaction_ref_update_manifest" as const,
    status: blockers.length ? "partial" as const : "ready" as const,
    decision: blockers.length ? "block" as const : "accept" as const,
    refId: input.candidateRef.id,
    refType: input.candidateRef.refType,
    refName: input.candidateRef.refName,
    expectedRefDigest: input.expectedRef.digest,
    currentRefDigest: input.currentRef.digest,
    candidateRefDigest: input.candidateRef.digest,
    ...(input.currentRef.headTransactionId ? { currentHeadTransactionId: input.currentRef.headTransactionId } : {}),
    ...(input.candidateRef.headTransactionId ? { candidateHeadTransactionId: input.candidateRef.headTransactionId } : {}),
    driftStatus: driftAudit.status,
    driftIssueCount: driftAudit.issueCount,
    blockerCount: blockers.length,
    blockers,
    requestedAt: input.requestedAt
  };
  return {
    ...manifest,
    updateDigest: platformStorageKernelTransactionRefUpdateDigest(manifest)
  };
}

export function platformStorageKernelTransactionRefUpdateLedgerEntryFromManifest(input: {
  manifest: PlatformStorageKernelTransactionRefUpdateManifest;
  sequence?: number;
  previousLedgerDigest?: string;
}): PlatformStorageKernelTransactionRefUpdateLedgerEntry {
  const sequence = input.sequence ?? 0;
  const ledgerDigest = platformStorageKernelTransactionRefUpdateLedgerDigest({
    manifest: input.manifest,
    sequence
  });
  return {
    id: `${input.manifest.id}.ledger.${sequence}`,
    kind: "platform_storage_kernel_transaction_ref_update_ledger_entry",
    sequence,
    manifestId: input.manifest.id,
    refId: input.manifest.refId,
    refType: input.manifest.refType,
    refName: input.manifest.refName,
    status: input.manifest.status,
    decision: input.manifest.decision,
    ...(input.manifest.currentHeadTransactionId ? {
      currentHeadTransactionId: input.manifest.currentHeadTransactionId
    } : {}),
    ...(input.manifest.candidateHeadTransactionId ? {
      candidateHeadTransactionId: input.manifest.candidateHeadTransactionId
    } : {}),
    updateDigest: input.manifest.updateDigest,
    requestedAt: input.manifest.requestedAt,
    ...(input.previousLedgerDigest ? { previousLedgerDigest: input.previousLedgerDigest } : {}),
    ledgerDigest,
    chainDigest: platformStorageKernelTransactionRefUpdateLedgerChainDigest({
      ledgerDigest,
      previousLedgerDigest: input.previousLedgerDigest
    })
  };
}

export function platformStorageKernelTransactionRefUpdateLedgerEntriesFromManifests(
  manifests: readonly PlatformStorageKernelTransactionRefUpdateManifest[]
): PlatformStorageKernelTransactionRefUpdateLedgerEntry[] {
  const orderedManifests = [...manifests].sort(platformStorageKernelTransactionRefUpdateManifestOrder);
  const entries: PlatformStorageKernelTransactionRefUpdateLedgerEntry[] = [];
  for (const [sequence, manifest] of orderedManifests.entries()) {
    entries.push(platformStorageKernelTransactionRefUpdateLedgerEntryFromManifest({
      manifest,
      sequence,
      previousLedgerDigest: entries[sequence - 1]?.ledgerDigest
    }));
  }
  return entries;
}

export function platformStorageKernelTransactionRefUpdateLedgerChainAuditFromEntries(input: {
  entries: readonly PlatformStorageKernelTransactionRefUpdateLedgerEntry[];
}): PlatformStorageKernelTransactionRefUpdateLedgerChainAudit {
  const entries = [...input.entries].sort((left, right) => left.sequence - right.sequence);
  const issues = entries.flatMap((entry, index) =>
    platformStorageKernelTransactionRefUpdateLedgerChainIssues(entry, entries[index - 1], index)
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

export function platformStorageKernelTransactionRefUpdateLedgerCheckpointFromEntries(input: {
  entries: readonly PlatformStorageKernelTransactionRefUpdateLedgerEntry[];
}): PlatformStorageKernelTransactionRefUpdateLedgerCheckpoint {
  const entries = [...input.entries].sort((left, right) => left.sequence - right.sequence);
  const headEntry = entries[entries.length - 1];
  const chainAudit = platformStorageKernelTransactionRefUpdateLedgerChainAuditFromEntries({ entries });
  return {
    id: PLATFORM_STORAGE_KERNEL_TRANSACTION_REF_UPDATE_LEDGER_CHECKPOINT_ID,
    kind: "platform_storage_kernel_transaction_ref_update_ledger_checkpoint",
    status: chainAudit.status,
    entryCount: chainAudit.entryCount,
    issueCount: chainAudit.issueCount,
    ...(headEntry ? {
      headEntryId: headEntry.id,
      headSequence: headEntry.sequence,
      headLedgerDigest: headEntry.ledgerDigest,
      headChainDigest: headEntry.chainDigest
    } : {}),
    checkpointDigest: platformStorageKernelTransactionRefUpdateLedgerCheckpointDigest({
      chainAudit,
      headEntry
    })
  };
}

export function platformStorageKernelTransactionRefUpdateLedgerCheckpointDriftAuditFromEntries(input: {
  entries: readonly PlatformStorageKernelTransactionRefUpdateLedgerEntry[];
  expectedCheckpoint?: PlatformStorageKernelTransactionRefUpdateLedgerCheckpoint;
}): PlatformStorageKernelTransactionRefUpdateLedgerCheckpointDriftAudit {
  const actualCheckpoint = platformStorageKernelTransactionRefUpdateLedgerCheckpointFromEntries(input);
  const expectedCheckpoint = input.expectedCheckpoint ?? actualCheckpoint;
  const issues = platformStorageKernelTransactionRefUpdateLedgerCheckpointDriftIssues(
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

export function platformStorageKernelTransactionRefUpdateLedgerCheckpointReconciliationGateFromEntries(input: {
  entries: readonly PlatformStorageKernelTransactionRefUpdateLedgerEntry[];
  expectedCheckpoint?: PlatformStorageKernelTransactionRefUpdateLedgerCheckpoint;
}): PlatformStorageKernelTransactionRefUpdateLedgerCheckpointReconciliationGate {
  const chainAudit = platformStorageKernelTransactionRefUpdateLedgerChainAuditFromEntries(input);
  const checkpointDrift = platformStorageKernelTransactionRefUpdateLedgerCheckpointDriftAuditFromEntries(input);
  const blockers = platformStorageKernelTransactionRefUpdateLedgerCheckpointReconciliationBlockers({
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

function platformStorageKernelTransactionRefDriftIssues(
  expectedRef: PlatformStorageKernelTransactionRefRecord,
  actualRef: PlatformStorageKernelTransactionRefRecord
): PlatformStorageKernelTransactionRefDriftIssue[] {
  if (expectedRef.digest === actualRef.digest) {
    return [];
  }
  return [{
    issueType: "changed_ref",
    refId: expectedRef.id,
    expectedDigest: expectedRef.digest,
    actualDigest: actualRef.digest,
    expectedHeadTransactionId: expectedRef.headTransactionId,
    actualHeadTransactionId: actualRef.headTransactionId,
    expectedCheckpointDigest: expectedRef.checkpointDigest,
    actualCheckpointDigest: actualRef.checkpointDigest
  }];
}

function platformStorageKernelTransactionRefUpdateBlockers(input: {
  currentRef: PlatformStorageKernelTransactionRefRecord;
  candidateRef: PlatformStorageKernelTransactionRefRecord;
  driftAudit: PlatformStorageKernelTransactionRefDriftAudit;
}): PlatformStorageKernelTransactionRefUpdateBlocker[] {
  const identityMismatchCount = input.currentRef.id === input.candidateRef.id ? 0 : 1;
  return [
    ...(input.driftAudit.issueCount > 0 ? [{
      blockerType: "ref_drift" as const,
      issueCount: input.driftAudit.issueCount
    }] : []),
    ...(input.candidateRef.status !== "ready" ? [{
      blockerType: "candidate_not_ready" as const,
      issueCount: 1
    }] : []),
    ...(identityMismatchCount ? [{
      blockerType: "ref_identity_mismatch" as const,
      issueCount: identityMismatchCount
    }] : [])
  ];
}

function platformStorageKernelTransactionRefId(
  refType: PlatformStorageKernelTransactionRefType,
  refName: string
): PlatformStorageKernelTransactionRefRecord["id"] {
  return `platform_storage_kernel.transaction_ref.${refType}.${refName}`;
}

function platformStorageKernelTransactionRefUpdateManifestId(input: {
  candidateRef: PlatformStorageKernelTransactionRefRecord;
  requestedAt: string;
  updateId?: string;
}): PlatformStorageKernelTransactionRefUpdateManifest["id"] {
  return `platform_storage_kernel.transaction_ref_update.${input.candidateRef.id}.${input.updateId ?? input.requestedAt}`;
}

function platformStorageKernelTransactionRefDigest(
  ref: Omit<PlatformStorageKernelTransactionRefRecord, "digest">
): string {
  return [
    ref.refType,
    ref.refName,
    ref.status,
    ref.targetViewId,
    ref.targetKind,
    ref.targetSequence ?? "",
    ref.targetTransactionId ?? "",
    ref.headSequence ?? "",
    ref.headTransactionId ?? "",
    ref.checkpointDigest,
    ref.viewDigest,
    ref.updatedAt
  ].join("||");
}

function platformStorageKernelTransactionRefUpdateDigest(
  manifest: Omit<PlatformStorageKernelTransactionRefUpdateManifest, "updateDigest">
): string {
  return [
    manifest.status,
    manifest.decision,
    manifest.refId,
    manifest.refType,
    manifest.refName,
    manifest.expectedRefDigest,
    manifest.currentRefDigest,
    manifest.candidateRefDigest,
    manifest.currentHeadTransactionId ?? "",
    manifest.candidateHeadTransactionId ?? "",
    manifest.driftStatus,
    manifest.driftIssueCount,
    manifest.blockerCount,
    ...manifest.blockers.map((blocker) => `${blocker.blockerType}:${blocker.issueCount}`),
    manifest.requestedAt
  ].join("||");
}

function platformStorageKernelTransactionRefUpdateLedgerChainIssues(
  entry: PlatformStorageKernelTransactionRefUpdateLedgerEntry,
  previousEntry: PlatformStorageKernelTransactionRefUpdateLedgerEntry | undefined,
  expectedSequence: number
): PlatformStorageKernelTransactionRefUpdateLedgerChainIssue[] {
  const expectedPreviousLedgerDigest = previousEntry?.ledgerDigest;
  const expectedChainDigest = platformStorageKernelTransactionRefUpdateLedgerChainDigest({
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

function platformStorageKernelTransactionRefUpdateLedgerCheckpointDriftIssues(
  expectedCheckpoint: PlatformStorageKernelTransactionRefUpdateLedgerCheckpoint,
  actualCheckpoint: PlatformStorageKernelTransactionRefUpdateLedgerCheckpoint
): PlatformStorageKernelTransactionRefUpdateLedgerCheckpointDriftIssue[] {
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

function platformStorageKernelTransactionRefUpdateLedgerCheckpointReconciliationBlockers(input: {
  chainAudit: PlatformStorageKernelTransactionRefUpdateLedgerChainAudit;
  checkpointDrift: PlatformStorageKernelTransactionRefUpdateLedgerCheckpointDriftAudit;
}): PlatformStorageKernelTransactionRefUpdateLedgerCheckpointReconciliationBlocker[] {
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

function platformStorageKernelTransactionRefUpdateLedgerDigest(input: {
  manifest: PlatformStorageKernelTransactionRefUpdateManifest;
  sequence: number;
}): string {
  return [
    input.sequence,
    input.manifest.id,
    input.manifest.refId,
    input.manifest.refType,
    input.manifest.refName,
    input.manifest.status,
    input.manifest.decision,
    input.manifest.currentHeadTransactionId ?? "",
    input.manifest.candidateHeadTransactionId ?? "",
    input.manifest.updateDigest,
    input.manifest.requestedAt
  ].join("||");
}

function platformStorageKernelTransactionRefUpdateLedgerChainDigest(input: {
  ledgerDigest: string;
  previousLedgerDigest?: string;
}): string {
  return [
    input.previousLedgerDigest ?? "root",
    input.ledgerDigest
  ].join("||");
}

function platformStorageKernelTransactionRefUpdateLedgerCheckpointDigest(input: {
  chainAudit: PlatformStorageKernelTransactionRefUpdateLedgerChainAudit;
  headEntry?: PlatformStorageKernelTransactionRefUpdateLedgerEntry;
}): string {
  return [
    input.chainAudit.entryCount,
    input.chainAudit.status,
    input.chainAudit.issueCount,
    input.headEntry?.id ?? "none",
    input.headEntry?.chainDigest ?? "root"
  ].join("||");
}

function platformStorageKernelTransactionRefUpdateManifestOrder(
  left: PlatformStorageKernelTransactionRefUpdateManifest,
  right: PlatformStorageKernelTransactionRefUpdateManifest
): number {
  return left.requestedAt.localeCompare(right.requestedAt) || left.id.localeCompare(right.id);
}
