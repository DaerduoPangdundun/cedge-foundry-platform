import type {
  PlatformKernelCatalogCoverageStatus
} from "./platform_kernel_catalog.js";
import type {
  PlatformStorageKernelActiveViewReadReceiptId
} from "./platform_storage_kernel_proof_active_view_reads.js";
import type {
  PlatformStorageKernelActiveViewReadReceiptLedgerCheckpointReconciliationDecision,
  PlatformStorageKernelActiveViewReadReceiptLedgerCheckpointReconciliationGate,
  PlatformStorageKernelActiveViewReadReceiptView,
  PlatformStorageKernelActiveViewReadReceiptViewId,
  PlatformStorageKernelActiveViewReadReceiptViewReconciliationDecision,
  PlatformStorageKernelActiveViewReadReceiptViewReconciliationGate
} from "./platform_storage_kernel_proof_read_receipts.js";

export type PlatformStorageKernelActiveViewReadReceiptRefId =
  `platform_storage_kernel.active_view_read_receipt_ref.${string}`;
export type PlatformStorageKernelActiveViewReadReceiptRefType =
  | "head"
  | "sequence"
  | "receipt";
export type PlatformStorageKernelActiveViewReadReceiptRefDriftIssueType =
  "changed_ref";
export type PlatformStorageKernelActiveViewReadReceiptRefUpdateManifestId =
  `platform_storage_kernel.active_view_read_receipt_ref_update.${string}`;
export type PlatformStorageKernelActiveViewReadReceiptRefUpdateDecision =
  | "accept"
  | "block";
export type PlatformStorageKernelActiveViewReadReceiptRefUpdateBlockerType =
  | "ref_drift"
  | "candidate_not_ready"
  | "ref_identity_mismatch";

export interface PlatformStorageKernelActiveViewReadReceiptRefRecord {
  id: PlatformStorageKernelActiveViewReadReceiptRefId;
  kind: "platform_storage_kernel_active_view_read_receipt_ref";
  status: PlatformKernelCatalogCoverageStatus;
  refType: PlatformStorageKernelActiveViewReadReceiptRefType;
  targetViewId: PlatformStorageKernelActiveViewReadReceiptViewId;
  targetKind: PlatformStorageKernelActiveViewReadReceiptView["targetKind"];
  targetSequence?: number;
  targetReceiptId?: PlatformStorageKernelActiveViewReadReceiptId;
  viewDigest: string;
  checkpointDigest: string;
  viewReconciliationDecision: PlatformStorageKernelActiveViewReadReceiptViewReconciliationDecision;
  headReceiptId?: PlatformStorageKernelActiveViewReadReceiptId;
  visibleReceiptCount: number;
  acceptedReceiptCount: number;
  blockedReceiptCount: number;
  digest: string;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefDriftIssue {
  issueType: PlatformStorageKernelActiveViewReadReceiptRefDriftIssueType;
  expectedDigest: string;
  actualDigest: string;
  expectedHeadReceiptId?: PlatformStorageKernelActiveViewReadReceiptId;
  actualHeadReceiptId?: PlatformStorageKernelActiveViewReadReceiptId;
  expectedVisibleReceiptCount: number;
  actualVisibleReceiptCount: number;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefDriftAudit {
  status: PlatformKernelCatalogCoverageStatus;
  refId?: PlatformStorageKernelActiveViewReadReceiptRefId;
  refDigest?: string;
  expectedRefDigest: string;
  actualRefDigest: string;
  issueCount: number;
  changedRefCount: number;
  issues: PlatformStorageKernelActiveViewReadReceiptRefDriftIssue[];
}

export interface PlatformStorageKernelActiveViewReadReceiptRefUpdateBlocker {
  blockerType: PlatformStorageKernelActiveViewReadReceiptRefUpdateBlockerType;
  issueCount: number;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefUpdateManifest {
  id: PlatformStorageKernelActiveViewReadReceiptRefUpdateManifestId;
  kind: "platform_storage_kernel_active_view_read_receipt_ref_update_manifest";
  status: PlatformKernelCatalogCoverageStatus;
  decision: PlatformStorageKernelActiveViewReadReceiptRefUpdateDecision;
  refId: PlatformStorageKernelActiveViewReadReceiptRefId;
  refType: PlatformStorageKernelActiveViewReadReceiptRefType;
  expectedRefDigest: string;
  currentRefDigest: string;
  candidateRefDigest: string;
  currentHeadReceiptId?: PlatformStorageKernelActiveViewReadReceiptId;
  candidateHeadReceiptId?: PlatformStorageKernelActiveViewReadReceiptId;
  driftStatus: PlatformKernelCatalogCoverageStatus;
  driftIssueCount: number;
  blockerCount: number;
  blockers: PlatformStorageKernelActiveViewReadReceiptRefUpdateBlocker[];
  requestedAt: string;
  updateDigest: string;
}

export type PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerEntryId =
  `${PlatformStorageKernelActiveViewReadReceiptRefUpdateManifestId}.ledger.${number}`;
export type PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerCheckpointId =
  "platform_storage_kernel.active_view_read_receipt_ref_update_ledger_checkpoint";
export type PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerChainIssueType =
  | "non_contiguous_sequence"
  | "broken_previous_digest"
  | "broken_chain_digest";
export type PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerCheckpointDriftIssueType =
  "changed_checkpoint";
export type PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerCheckpointReconciliationDecision =
  | "accept"
  | "block";
export type PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerCheckpointReconciliationBlockerType =
  | "ledger_chain_issue"
  | "checkpoint_drift";

export interface PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerEntry {
  id: PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerEntryId;
  kind: "platform_storage_kernel_active_view_read_receipt_ref_update_ledger_entry";
  sequence: number;
  manifestId: PlatformStorageKernelActiveViewReadReceiptRefUpdateManifestId;
  refId: PlatformStorageKernelActiveViewReadReceiptRefId;
  refType: PlatformStorageKernelActiveViewReadReceiptRefType;
  status: PlatformKernelCatalogCoverageStatus;
  decision: PlatformStorageKernelActiveViewReadReceiptRefUpdateDecision;
  currentHeadReceiptId?: PlatformStorageKernelActiveViewReadReceiptId;
  candidateHeadReceiptId?: PlatformStorageKernelActiveViewReadReceiptId;
  updateDigest: string;
  requestedAt: string;
  previousLedgerDigest?: string;
  ledgerDigest: string;
  chainDigest: string;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerChainIssue {
  issueType: PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerChainIssueType;
  entryId: PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerEntryId;
  expectedSequence?: number;
  actualSequence?: number;
  expectedPreviousLedgerDigest?: string;
  actualPreviousLedgerDigest?: string;
  expectedChainDigest?: string;
  actualChainDigest?: string;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerChainAudit {
  status: PlatformKernelCatalogCoverageStatus;
  entryCount: number;
  issueCount: number;
  nonContiguousSequenceCount: number;
  brokenPreviousDigestCount: number;
  brokenChainDigestCount: number;
  issues: PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerChainIssue[];
}

export interface PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerCheckpoint {
  id: PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerCheckpointId;
  kind: "platform_storage_kernel_active_view_read_receipt_ref_update_ledger_checkpoint";
  status: PlatformKernelCatalogCoverageStatus;
  entryCount: number;
  issueCount: number;
  headEntryId?: PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerEntryId;
  headSequence?: number;
  headLedgerDigest?: string;
  headChainDigest?: string;
  checkpointDigest: string;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerCheckpointDriftIssue {
  issueType: PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerCheckpointDriftIssueType;
  expectedDigest: string;
  actualDigest: string;
  expectedEntryCount: number;
  actualEntryCount: number;
  expectedIssueCount: number;
  actualIssueCount: number;
  expectedHeadChainDigest?: string;
  actualHeadChainDigest?: string;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerCheckpointDriftAudit {
  status: PlatformKernelCatalogCoverageStatus;
  checkpointId?: PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerCheckpointId;
  checkpointDigest?: string;
  expectedCheckpointDigest: string;
  actualCheckpointDigest: string;
  issueCount: number;
  changedCheckpointCount: number;
  issues: PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerCheckpointDriftIssue[];
}

export interface PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerCheckpointReconciliationBlocker {
  blockerType: PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerCheckpointReconciliationBlockerType;
  issueCount: number;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerCheckpointReconciliationGate {
  status: PlatformKernelCatalogCoverageStatus;
  decision: PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerCheckpointReconciliationDecision;
  chainAuditStatus: PlatformKernelCatalogCoverageStatus;
  chainAuditIssueCount: number;
  checkpointDriftStatus: PlatformKernelCatalogCoverageStatus;
  checkpointDriftIssueCount: number;
  blockerCount: number;
  blockers: PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerCheckpointReconciliationBlocker[];
}

export type PlatformStorageKernelActiveViewReadReceiptRefTrustGateId =
  `platform_storage_kernel.active_view_read_receipt_ref_trust_gate.${string}`;
export type PlatformStorageKernelActiveViewReadReceiptRefTrustDecision =
  | "accept"
  | "block";
export type PlatformStorageKernelActiveViewReadReceiptRefTrustBlockerType =
  | "ref_not_ready"
  | "view_not_ready"
  | "ref_view_mismatch"
  | "receipt_checkpoint_not_trusted"
  | "ref_update_checkpoint_not_trusted";

export interface PlatformStorageKernelActiveViewReadReceiptRefTrustBlocker {
  blockerType: PlatformStorageKernelActiveViewReadReceiptRefTrustBlockerType;
  issueCount: number;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefTrustGate {
  id: PlatformStorageKernelActiveViewReadReceiptRefTrustGateId;
  kind: "platform_storage_kernel_active_view_read_receipt_ref_trust_gate";
  status: PlatformKernelCatalogCoverageStatus;
  decision: PlatformStorageKernelActiveViewReadReceiptRefTrustDecision;
  refId: PlatformStorageKernelActiveViewReadReceiptRefId;
  refDigest: string;
  expectedViewId: PlatformStorageKernelActiveViewReadReceiptViewId;
  actualViewId: PlatformStorageKernelActiveViewReadReceiptViewId;
  expectedViewDigest: string;
  actualViewDigest: string;
  receiptCheckpointDigest: string;
  receiptCheckpointDecision: PlatformStorageKernelActiveViewReadReceiptLedgerCheckpointReconciliationDecision;
  refUpdateCheckpointDecision: PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerCheckpointReconciliationDecision;
  blockerCount: number;
  blockers: PlatformStorageKernelActiveViewReadReceiptRefTrustBlocker[];
  gateDigest: string;
}

export function platformStorageKernelActiveViewReadReceiptRefFromView(input: {
  view: PlatformStorageKernelActiveViewReadReceiptView;
  viewGate: PlatformStorageKernelActiveViewReadReceiptViewReconciliationGate;
  refType?: PlatformStorageKernelActiveViewReadReceiptRefType;
  refId?: PlatformStorageKernelActiveViewReadReceiptRefRecord["id"];
}): PlatformStorageKernelActiveViewReadReceiptRefRecord {
  const refType = input.refType ?? input.view.targetKind;
  const trusted = input.view.status === "ready" && input.viewGate.decision === "accept";
  const ref: Omit<PlatformStorageKernelActiveViewReadReceiptRefRecord, "digest"> = {
    id: input.refId ?? platformStorageKernelActiveViewReadReceiptRefId(refType, input.view.id),
    kind: "platform_storage_kernel_active_view_read_receipt_ref",
    status: trusted ? "ready" : "partial",
    refType,
    targetViewId: input.view.id,
    targetKind: input.view.targetKind,
    ...(input.view.targetSequence !== undefined ? { targetSequence: input.view.targetSequence } : {}),
    ...(input.view.targetReceiptId ? { targetReceiptId: input.view.targetReceiptId } : {}),
    viewDigest: input.view.viewDigest,
    checkpointDigest: input.view.checkpoint.checkpointDigest,
    viewReconciliationDecision: input.viewGate.decision,
    ...(trusted && input.view.headReceiptId ? { headReceiptId: input.view.headReceiptId } : {}),
    visibleReceiptCount: trusted ? input.view.visibleReceiptIds.length : 0,
    acceptedReceiptCount: trusted ? input.view.acceptedReceiptIds.length : 0,
    blockedReceiptCount: trusted ? input.view.blockedReceiptIds.length : 0
  };
  return {
    ...ref,
    digest: platformStorageKernelActiveViewReadReceiptRefDigest(ref)
  };
}

export function platformStorageKernelActiveViewReadReceiptRefDriftAudit(input: {
  actualRef: PlatformStorageKernelActiveViewReadReceiptRefRecord;
  expectedRef?: PlatformStorageKernelActiveViewReadReceiptRefRecord;
}): PlatformStorageKernelActiveViewReadReceiptRefDriftAudit {
  const expectedRef = input.expectedRef ?? input.actualRef;
  const issues = platformStorageKernelActiveViewReadReceiptRefDriftIssues(
    expectedRef,
    input.actualRef
  );
  return {
    status: issues.length ? "partial" : "ready",
    ...(input.expectedRef ? {
      refId: input.expectedRef.id,
      refDigest: input.expectedRef.digest
    } : {}),
    expectedRefDigest: expectedRef.digest,
    actualRefDigest: input.actualRef.digest,
    issueCount: issues.length,
    changedRefCount: issues.length,
    issues
  };
}

export function platformStorageKernelActiveViewReadReceiptRefUpdateManifest(input: {
  expectedRef: PlatformStorageKernelActiveViewReadReceiptRefRecord;
  currentRef: PlatformStorageKernelActiveViewReadReceiptRefRecord;
  candidateRef: PlatformStorageKernelActiveViewReadReceiptRefRecord;
  requestedAt: string;
  updateId?: string;
}): PlatformStorageKernelActiveViewReadReceiptRefUpdateManifest {
  const driftAudit = platformStorageKernelActiveViewReadReceiptRefDriftAudit({
    expectedRef: input.expectedRef,
    actualRef: input.currentRef
  });
  const blockers = platformStorageKernelActiveViewReadReceiptRefUpdateBlockers({
    currentRef: input.currentRef,
    candidateRef: input.candidateRef,
    driftAudit
  });
  const manifest = {
    id: platformStorageKernelActiveViewReadReceiptRefUpdateManifestId(input),
    kind: "platform_storage_kernel_active_view_read_receipt_ref_update_manifest" as const,
    status: blockers.length ? "partial" as const : "ready" as const,
    decision: blockers.length ? "block" as const : "accept" as const,
    refId: input.candidateRef.id,
    refType: input.candidateRef.refType,
    expectedRefDigest: input.expectedRef.digest,
    currentRefDigest: input.currentRef.digest,
    candidateRefDigest: input.candidateRef.digest,
    ...(input.currentRef.headReceiptId ? { currentHeadReceiptId: input.currentRef.headReceiptId } : {}),
    ...(input.candidateRef.headReceiptId ? { candidateHeadReceiptId: input.candidateRef.headReceiptId } : {}),
    driftStatus: driftAudit.status,
    driftIssueCount: driftAudit.issueCount,
    blockerCount: blockers.length,
    blockers,
    requestedAt: input.requestedAt
  };
  return {
    ...manifest,
    updateDigest: platformStorageKernelActiveViewReadReceiptRefUpdateDigest(manifest)
  };
}

function platformStorageKernelActiveViewReadReceiptRefDriftIssues(
  expectedRef: PlatformStorageKernelActiveViewReadReceiptRefRecord,
  actualRef: PlatformStorageKernelActiveViewReadReceiptRefRecord
): PlatformStorageKernelActiveViewReadReceiptRefDriftIssue[] {
  if (expectedRef.digest === actualRef.digest) {
    return [];
  }
  return [{
    issueType: "changed_ref",
    expectedDigest: expectedRef.digest,
    actualDigest: actualRef.digest,
    expectedHeadReceiptId: expectedRef.headReceiptId,
    actualHeadReceiptId: actualRef.headReceiptId,
    expectedVisibleReceiptCount: expectedRef.visibleReceiptCount,
    actualVisibleReceiptCount: actualRef.visibleReceiptCount
  }];
}

function platformStorageKernelActiveViewReadReceiptRefId(
  refType: PlatformStorageKernelActiveViewReadReceiptRefType,
  viewId: PlatformStorageKernelActiveViewReadReceiptView["id"]
): PlatformStorageKernelActiveViewReadReceiptRefRecord["id"] {
  return `platform_storage_kernel.active_view_read_receipt_ref.${refType}.${viewId}`;
}

function platformStorageKernelActiveViewReadReceiptRefUpdateBlockers(input: {
  currentRef: PlatformStorageKernelActiveViewReadReceiptRefRecord;
  candidateRef: PlatformStorageKernelActiveViewReadReceiptRefRecord;
  driftAudit: PlatformStorageKernelActiveViewReadReceiptRefDriftAudit;
}): PlatformStorageKernelActiveViewReadReceiptRefUpdateBlocker[] {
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

function platformStorageKernelActiveViewReadReceiptRefUpdateManifestId(input: {
  candidateRef: PlatformStorageKernelActiveViewReadReceiptRefRecord;
  requestedAt: string;
  updateId?: string;
}): PlatformStorageKernelActiveViewReadReceiptRefUpdateManifest["id"] {
  return `platform_storage_kernel.active_view_read_receipt_ref_update.${input.candidateRef.id}.${input.updateId ?? input.requestedAt}`;
}

function platformStorageKernelActiveViewReadReceiptRefDigest(
  ref: Omit<PlatformStorageKernelActiveViewReadReceiptRefRecord, "digest">
): string {
  return [
    ref.status,
    ref.refType,
    ref.targetViewId,
    ref.targetKind,
    ref.targetSequence ?? "",
    ref.targetReceiptId ?? "",
    ref.viewDigest,
    ref.checkpointDigest,
    ref.viewReconciliationDecision,
    ref.headReceiptId ?? "",
    ref.visibleReceiptCount,
    ref.acceptedReceiptCount,
    ref.blockedReceiptCount
  ].join("||");
}

function platformStorageKernelActiveViewReadReceiptRefUpdateDigest(
  manifest: Omit<PlatformStorageKernelActiveViewReadReceiptRefUpdateManifest, "updateDigest">
): string {
  return [
    manifest.status,
    manifest.decision,
    manifest.refId,
    manifest.refType,
    manifest.expectedRefDigest,
    manifest.currentRefDigest,
    manifest.candidateRefDigest,
    manifest.currentHeadReceiptId ?? "",
    manifest.candidateHeadReceiptId ?? "",
    manifest.driftStatus,
    manifest.driftIssueCount,
    manifest.blockerCount,
    ...manifest.blockers.map((blocker) => `${blocker.blockerType}:${blocker.issueCount}`),
    manifest.requestedAt
  ].join("||");
}

const PLATFORM_STORAGE_KERNEL_ACTIVE_VIEW_READ_RECEIPT_REF_UPDATE_LEDGER_CHECKPOINT_ID =
  "platform_storage_kernel.active_view_read_receipt_ref_update_ledger_checkpoint";

export function platformStorageKernelActiveViewReadReceiptRefUpdateLedgerEntryFromManifest(input: {
  manifest: PlatformStorageKernelActiveViewReadReceiptRefUpdateManifest;
  sequence?: number;
  previousLedgerDigest?: string;
}): PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerEntry {
  const sequence = input.sequence ?? 0;
  const ledgerDigest = platformStorageKernelActiveViewReadReceiptRefUpdateLedgerDigest({
    manifest: input.manifest,
    sequence
  });
  return {
    id: `${input.manifest.id}.ledger.${sequence}`,
    kind: "platform_storage_kernel_active_view_read_receipt_ref_update_ledger_entry",
    sequence,
    manifestId: input.manifest.id,
    refId: input.manifest.refId,
    refType: input.manifest.refType,
    status: input.manifest.status,
    decision: input.manifest.decision,
    ...(input.manifest.currentHeadReceiptId ? {
      currentHeadReceiptId: input.manifest.currentHeadReceiptId
    } : {}),
    ...(input.manifest.candidateHeadReceiptId ? {
      candidateHeadReceiptId: input.manifest.candidateHeadReceiptId
    } : {}),
    updateDigest: input.manifest.updateDigest,
    requestedAt: input.manifest.requestedAt,
    ...(input.previousLedgerDigest ? { previousLedgerDigest: input.previousLedgerDigest } : {}),
    ledgerDigest,
    chainDigest: platformStorageKernelActiveViewReadReceiptRefUpdateLedgerChainDigest({
      ledgerDigest,
      previousLedgerDigest: input.previousLedgerDigest
    })
  };
}

export function platformStorageKernelActiveViewReadReceiptRefUpdateLedgerEntriesFromManifests(
  manifests: readonly PlatformStorageKernelActiveViewReadReceiptRefUpdateManifest[]
): PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerEntry[] {
  const orderedManifests = [...manifests].sort(platformStorageKernelActiveViewReadReceiptRefUpdateManifestOrder);
  const entries: PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerEntry[] = [];
  for (const [sequence, manifest] of orderedManifests.entries()) {
    entries.push(platformStorageKernelActiveViewReadReceiptRefUpdateLedgerEntryFromManifest({
      manifest,
      sequence,
      previousLedgerDigest: entries[sequence - 1]?.ledgerDigest
    }));
  }
  return entries;
}

export function platformStorageKernelActiveViewReadReceiptRefUpdateLedgerChainAuditFromEntries(input: {
  entries: readonly PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerEntry[];
}): PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerChainAudit {
  const entries = [...input.entries].sort((left, right) => left.sequence - right.sequence);
  const issues = entries.flatMap((entry, index) =>
    platformStorageKernelActiveViewReadReceiptRefUpdateLedgerChainIssues(entry, entries[index - 1], index)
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

export function platformStorageKernelActiveViewReadReceiptRefUpdateLedgerCheckpointFromEntries(input: {
  entries: readonly PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerEntry[];
}): PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerCheckpoint {
  const entries = [...input.entries].sort((left, right) => left.sequence - right.sequence);
  const headEntry = entries[entries.length - 1];
  const chainAudit = platformStorageKernelActiveViewReadReceiptRefUpdateLedgerChainAuditFromEntries({ entries });
  return {
    id: PLATFORM_STORAGE_KERNEL_ACTIVE_VIEW_READ_RECEIPT_REF_UPDATE_LEDGER_CHECKPOINT_ID,
    kind: "platform_storage_kernel_active_view_read_receipt_ref_update_ledger_checkpoint",
    status: chainAudit.status,
    entryCount: chainAudit.entryCount,
    issueCount: chainAudit.issueCount,
    ...(headEntry ? {
      headEntryId: headEntry.id,
      headSequence: headEntry.sequence,
      headLedgerDigest: headEntry.ledgerDigest,
      headChainDigest: headEntry.chainDigest
    } : {}),
    checkpointDigest: platformStorageKernelActiveViewReadReceiptRefUpdateLedgerCheckpointDigest({
      chainAudit,
      headEntry
    })
  };
}

export function platformStorageKernelActiveViewReadReceiptRefUpdateLedgerCheckpointDriftAuditFromEntries(input: {
  entries: readonly PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerEntry[];
  expectedCheckpoint?: PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerCheckpoint;
}): PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerCheckpointDriftAudit {
  const actualCheckpoint = platformStorageKernelActiveViewReadReceiptRefUpdateLedgerCheckpointFromEntries(input);
  const expectedCheckpoint = input.expectedCheckpoint ?? actualCheckpoint;
  const issues = platformStorageKernelActiveViewReadReceiptRefUpdateLedgerCheckpointDriftIssues(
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

export function platformStorageKernelActiveViewReadReceiptRefUpdateLedgerCheckpointReconciliationGateFromEntries(input: {
  entries: readonly PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerEntry[];
  expectedCheckpoint?: PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerCheckpoint;
}): PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerCheckpointReconciliationGate {
  const chainAudit = platformStorageKernelActiveViewReadReceiptRefUpdateLedgerChainAuditFromEntries(input);
  const checkpointDrift = platformStorageKernelActiveViewReadReceiptRefUpdateLedgerCheckpointDriftAuditFromEntries(input);
  const blockers = platformStorageKernelActiveViewReadReceiptRefUpdateLedgerCheckpointReconciliationBlockers({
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

function platformStorageKernelActiveViewReadReceiptRefUpdateLedgerChainIssues(
  entry: PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerEntry,
  previousEntry: PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerEntry | undefined,
  expectedSequence: number
): PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerChainIssue[] {
  const expectedPreviousLedgerDigest = previousEntry?.ledgerDigest;
  const expectedChainDigest = platformStorageKernelActiveViewReadReceiptRefUpdateLedgerChainDigest({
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

function platformStorageKernelActiveViewReadReceiptRefUpdateLedgerCheckpointDriftIssues(
  expectedCheckpoint: PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerCheckpoint,
  actualCheckpoint: PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerCheckpoint
): PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerCheckpointDriftIssue[] {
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

function platformStorageKernelActiveViewReadReceiptRefUpdateLedgerCheckpointReconciliationBlockers(input: {
  chainAudit: PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerChainAudit;
  checkpointDrift: PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerCheckpointDriftAudit;
}): PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerCheckpointReconciliationBlocker[] {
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

function platformStorageKernelActiveViewReadReceiptRefUpdateLedgerDigest(input: {
  manifest: PlatformStorageKernelActiveViewReadReceiptRefUpdateManifest;
  sequence: number;
}): string {
  return [
    input.sequence,
    input.manifest.id,
    input.manifest.refId,
    input.manifest.refType,
    input.manifest.status,
    input.manifest.decision,
    input.manifest.currentHeadReceiptId ?? "",
    input.manifest.candidateHeadReceiptId ?? "",
    input.manifest.updateDigest,
    input.manifest.requestedAt
  ].join("||");
}

function platformStorageKernelActiveViewReadReceiptRefUpdateLedgerChainDigest(input: {
  ledgerDigest: string;
  previousLedgerDigest?: string;
}): string {
  return [
    input.previousLedgerDigest ?? "root",
    input.ledgerDigest
  ].join("||");
}

function platformStorageKernelActiveViewReadReceiptRefUpdateLedgerCheckpointDigest(input: {
  chainAudit: PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerChainAudit;
  headEntry?: PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerEntry;
}): string {
  return [
    input.chainAudit.entryCount,
    input.chainAudit.status,
    input.chainAudit.issueCount,
    input.headEntry?.id ?? "none",
    input.headEntry?.chainDigest ?? "root"
  ].join("||");
}

function platformStorageKernelActiveViewReadReceiptRefUpdateManifestOrder(
  left: PlatformStorageKernelActiveViewReadReceiptRefUpdateManifest,
  right: PlatformStorageKernelActiveViewReadReceiptRefUpdateManifest
): number {
  return left.requestedAt.localeCompare(right.requestedAt) || left.id.localeCompare(right.id);
}

export function platformStorageKernelActiveViewReadReceiptRefTrustGate(input: {
  ref: PlatformStorageKernelActiveViewReadReceiptRefRecord;
  view: PlatformStorageKernelActiveViewReadReceiptView;
  receiptCheckpointGate: PlatformStorageKernelActiveViewReadReceiptLedgerCheckpointReconciliationGate;
  refUpdateCheckpointGate: PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerCheckpointReconciliationGate;
}): PlatformStorageKernelActiveViewReadReceiptRefTrustGate {
  const blockers = platformStorageKernelActiveViewReadReceiptRefTrustBlockers(input);
  const gate = {
    id: platformStorageKernelActiveViewReadReceiptRefTrustGateId(input.ref, input.view),
    kind: "platform_storage_kernel_active_view_read_receipt_ref_trust_gate" as const,
    status: blockers.length ? "partial" as const : "ready" as const,
    decision: blockers.length ? "block" as const : "accept" as const,
    refId: input.ref.id,
    refDigest: input.ref.digest,
    expectedViewId: input.ref.targetViewId,
    actualViewId: input.view.id,
    expectedViewDigest: input.ref.viewDigest,
    actualViewDigest: input.view.viewDigest,
    receiptCheckpointDigest: input.view.checkpoint.checkpointDigest,
    receiptCheckpointDecision: input.receiptCheckpointGate.decision,
    refUpdateCheckpointDecision: input.refUpdateCheckpointGate.decision,
    blockerCount: blockers.length,
    blockers
  };
  return {
    ...gate,
    gateDigest: platformStorageKernelActiveViewReadReceiptRefTrustGateDigest(gate)
  };
}

function platformStorageKernelActiveViewReadReceiptRefTrustBlockers(input: {
  ref: PlatformStorageKernelActiveViewReadReceiptRefRecord;
  view: PlatformStorageKernelActiveViewReadReceiptView;
  receiptCheckpointGate: PlatformStorageKernelActiveViewReadReceiptLedgerCheckpointReconciliationGate;
  refUpdateCheckpointGate: PlatformStorageKernelActiveViewReadReceiptRefUpdateLedgerCheckpointReconciliationGate;
}): PlatformStorageKernelActiveViewReadReceiptRefTrustBlocker[] {
  const refViewMismatchCount = [
    input.ref.targetViewId !== input.view.id,
    input.ref.viewDigest !== input.view.viewDigest,
    input.ref.checkpointDigest !== input.view.checkpoint.checkpointDigest,
    input.ref.headReceiptId !== input.view.headReceiptId,
    input.ref.visibleReceiptCount !== input.view.visibleReceiptIds.length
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
    ...(input.receiptCheckpointGate.decision !== "accept" ? [{
      blockerType: "receipt_checkpoint_not_trusted" as const,
      issueCount: Math.max(input.receiptCheckpointGate.blockerCount, 1)
    }] : []),
    ...(input.refUpdateCheckpointGate.decision !== "accept" ? [{
      blockerType: "ref_update_checkpoint_not_trusted" as const,
      issueCount: Math.max(input.refUpdateCheckpointGate.blockerCount, 1)
    }] : [])
  ];
}

function platformStorageKernelActiveViewReadReceiptRefTrustGateId(
  ref: PlatformStorageKernelActiveViewReadReceiptRefRecord,
  view: PlatformStorageKernelActiveViewReadReceiptView
): PlatformStorageKernelActiveViewReadReceiptRefTrustGate["id"] {
  return `platform_storage_kernel.active_view_read_receipt_ref_trust_gate.${ref.id}.${view.id}`;
}

function platformStorageKernelActiveViewReadReceiptRefTrustGateDigest(
  gate: Omit<PlatformStorageKernelActiveViewReadReceiptRefTrustGate, "gateDigest">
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
    gate.receiptCheckpointDigest,
    gate.receiptCheckpointDecision,
    gate.refUpdateCheckpointDecision,
    gate.blockerCount,
    ...gate.blockers.map((blocker) => `${blocker.blockerType}:${blocker.issueCount}`)
  ].join("||");
}
