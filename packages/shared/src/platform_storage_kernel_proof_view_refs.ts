import type {
  PlatformKernelCatalogCoverageStatus
} from "./platform_kernel_catalog.js";
import type {
  PlatformStorageKernelActiveViewReadReceiptRefReadReceiptId,
  PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpointReconciliationDecision,
  PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpointReconciliationGate
} from "./platform_storage_kernel_proof_receipt_ref_read_receipts.js";
import type {
  PlatformStorageKernelActiveViewReadReceiptRefReadReceiptView,
  PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewId,
  PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewReconciliationDecision,
  PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewReconciliationGate
} from "./platform_storage_kernel_proof_views.js";

export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefId =
  `platform_storage_kernel.active_view_read_receipt_ref_read_receipt_view_ref.${string}`;
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefType =
  | "head"
  | "sequence"
  | "receipt";
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefDriftIssueType =
  "changed_ref";
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateManifestId =
  `platform_storage_kernel.active_view_read_receipt_ref_read_receipt_view_ref_update.${string}`;
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateDecision =
  | "accept"
  | "block";
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateBlockerType =
  | "ref_drift"
  | "candidate_not_ready"
  | "ref_identity_mismatch";

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefRecord {
  id: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefId;
  kind: "platform_storage_kernel_active_view_read_receipt_ref_read_receipt_view_ref";
  status: PlatformKernelCatalogCoverageStatus;
  refType: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefType;
  targetViewId: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewId;
  targetKind: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptView["targetKind"];
  targetSequence?: number;
  targetReceiptId?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptId;
  viewDigest: string;
  checkpointDigest: string;
  viewReconciliationDecision: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewReconciliationDecision;
  headReceiptId?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptId;
  visibleReceiptCount: number;
  acceptedReceiptCount: number;
  blockedReceiptCount: number;
  digest: string;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefDriftIssue {
  issueType: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefDriftIssueType;
  expectedDigest: string;
  actualDigest: string;
  expectedHeadReceiptId?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptId;
  actualHeadReceiptId?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptId;
  expectedVisibleReceiptCount: number;
  actualVisibleReceiptCount: number;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefDriftAudit {
  status: PlatformKernelCatalogCoverageStatus;
  refId?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefId;
  refDigest?: string;
  expectedRefDigest: string;
  actualRefDigest: string;
  issueCount: number;
  changedRefCount: number;
  issues: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefDriftIssue[];
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateBlocker {
  blockerType: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateBlockerType;
  issueCount: number;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateManifest {
  id: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateManifestId;
  kind: "platform_storage_kernel_active_view_read_receipt_ref_read_receipt_view_ref_update_manifest";
  status: PlatformKernelCatalogCoverageStatus;
  decision: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateDecision;
  refId: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefId;
  refType: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefType;
  expectedRefDigest: string;
  currentRefDigest: string;
  candidateRefDigest: string;
  currentHeadReceiptId?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptId;
  candidateHeadReceiptId?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptId;
  driftStatus: PlatformKernelCatalogCoverageStatus;
  driftIssueCount: number;
  blockerCount: number;
  blockers: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateBlocker[];
  requestedAt: string;
  updateDigest: string;
}

export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerEntryId =
  `${PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateManifestId}.ledger.${number}`;
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerCheckpointId =
  "platform_storage_kernel.active_view_read_receipt_ref_read_receipt_view_ref_update_ledger_checkpoint";
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerChainIssueType =
  | "non_contiguous_sequence"
  | "broken_previous_digest"
  | "broken_chain_digest";
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerCheckpointDriftIssueType =
  "changed_checkpoint";
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerCheckpointReconciliationDecision =
  | "accept"
  | "block";
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerCheckpointReconciliationBlockerType =
  | "ledger_chain_issue"
  | "checkpoint_drift";

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerEntry {
  id: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerEntryId;
  kind: "platform_storage_kernel_active_view_read_receipt_ref_read_receipt_view_ref_update_ledger_entry";
  sequence: number;
  manifestId: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateManifestId;
  refId: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefId;
  refType: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefType;
  status: PlatformKernelCatalogCoverageStatus;
  decision: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateDecision;
  currentHeadReceiptId?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptId;
  candidateHeadReceiptId?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptId;
  updateDigest: string;
  requestedAt: string;
  previousLedgerDigest?: string;
  ledgerDigest: string;
  chainDigest: string;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerChainIssue {
  issueType: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerChainIssueType;
  entryId: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerEntryId;
  expectedSequence?: number;
  actualSequence?: number;
  expectedPreviousLedgerDigest?: string;
  actualPreviousLedgerDigest?: string;
  expectedChainDigest?: string;
  actualChainDigest?: string;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerChainAudit {
  status: PlatformKernelCatalogCoverageStatus;
  entryCount: number;
  issueCount: number;
  nonContiguousSequenceCount: number;
  brokenPreviousDigestCount: number;
  brokenChainDigestCount: number;
  issues: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerChainIssue[];
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerCheckpoint {
  id: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerCheckpointId;
  kind: "platform_storage_kernel_active_view_read_receipt_ref_read_receipt_view_ref_update_ledger_checkpoint";
  status: PlatformKernelCatalogCoverageStatus;
  entryCount: number;
  issueCount: number;
  headEntryId?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerEntryId;
  headSequence?: number;
  headLedgerDigest?: string;
  headChainDigest?: string;
  checkpointDigest: string;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerCheckpointDriftIssue {
  issueType: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerCheckpointDriftIssueType;
  expectedDigest: string;
  actualDigest: string;
  expectedEntryCount: number;
  actualEntryCount: number;
  expectedIssueCount: number;
  actualIssueCount: number;
  expectedHeadChainDigest?: string;
  actualHeadChainDigest?: string;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerCheckpointDriftAudit {
  status: PlatformKernelCatalogCoverageStatus;
  checkpointId?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerCheckpointId;
  checkpointDigest?: string;
  expectedCheckpointDigest: string;
  actualCheckpointDigest: string;
  issueCount: number;
  changedCheckpointCount: number;
  issues: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerCheckpointDriftIssue[];
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerCheckpointReconciliationBlocker {
  blockerType: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerCheckpointReconciliationBlockerType;
  issueCount: number;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerCheckpointReconciliationGate {
  status: PlatformKernelCatalogCoverageStatus;
  decision: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerCheckpointReconciliationDecision;
  chainAuditStatus: PlatformKernelCatalogCoverageStatus;
  chainAuditIssueCount: number;
  checkpointDriftStatus: PlatformKernelCatalogCoverageStatus;
  checkpointDriftIssueCount: number;
  blockerCount: number;
  blockers: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerCheckpointReconciliationBlocker[];
}

export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefTrustGateId =
  `platform_storage_kernel.active_view_read_receipt_ref_read_receipt_view_ref_trust_gate.${string}`;
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefTrustDecision =
  | "accept"
  | "block";
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefTrustBlockerType =
  | "ref_not_ready"
  | "view_not_ready"
  | "ref_view_mismatch"
  | "receipt_checkpoint_not_trusted"
  | "ref_update_checkpoint_not_trusted";

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefTrustBlocker {
  blockerType: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefTrustBlockerType;
  issueCount: number;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefTrustGate {
  id: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefTrustGateId;
  kind: "platform_storage_kernel_active_view_read_receipt_ref_read_receipt_view_ref_trust_gate";
  status: PlatformKernelCatalogCoverageStatus;
  decision: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefTrustDecision;
  refId: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefId;
  refDigest: string;
  expectedViewId: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewId;
  actualViewId: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewId;
  expectedViewDigest: string;
  actualViewDigest: string;
  receiptCheckpointDigest: string;
  receiptCheckpointDecision: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpointReconciliationDecision;
  refUpdateCheckpointDecision: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerCheckpointReconciliationDecision;
  blockerCount: number;
  blockers: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefTrustBlocker[];
  gateDigest: string;
}

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefFromView(input: {
  view: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptView;
  viewGate: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewReconciliationGate;
  refType?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefType;
  refId?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefRecord["id"];
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefRecord {
  const refType = input.refType ?? input.view.targetKind;
  const trusted = input.view.status === "ready" && input.viewGate.decision === "accept";
  const ref: Omit<PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefRecord, "digest"> = {
    id: input.refId ?? platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefId(refType, input.view.id),
    kind: "platform_storage_kernel_active_view_read_receipt_ref_read_receipt_view_ref",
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
    digest: platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefDigest(ref)
  };
}

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefDriftAudit(input: {
  actualRef: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefRecord;
  expectedRef?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefRecord;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefDriftAudit {
  const expectedRef = input.expectedRef ?? input.actualRef;
  const issues = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefDriftIssues(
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

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateManifest(input: {
  expectedRef: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefRecord;
  currentRef: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefRecord;
  candidateRef: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefRecord;
  requestedAt: string;
  updateId?: string;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateManifest {
  const driftAudit = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefDriftAudit({
    expectedRef: input.expectedRef,
    actualRef: input.currentRef
  });
  const blockers = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateBlockers({
    currentRef: input.currentRef,
    candidateRef: input.candidateRef,
    driftAudit
  });
  const manifest = {
    id: platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateManifestId(input),
    kind: "platform_storage_kernel_active_view_read_receipt_ref_read_receipt_view_ref_update_manifest" as const,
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
    updateDigest: platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateDigest(manifest)
  };
}

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefDriftIssues(
  expectedRef: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefRecord,
  actualRef: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefRecord
): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefDriftIssue[] {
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

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefId(
  refType: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefType,
  viewId: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptView["id"]
): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefRecord["id"] {
  return `platform_storage_kernel.active_view_read_receipt_ref_read_receipt_view_ref.${refType}.${viewId}`;
}

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateBlockers(input: {
  currentRef: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefRecord;
  candidateRef: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefRecord;
  driftAudit: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefDriftAudit;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateBlocker[] {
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

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateManifestId(input: {
  candidateRef: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefRecord;
  requestedAt: string;
  updateId?: string;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateManifest["id"] {
  return `platform_storage_kernel.active_view_read_receipt_ref_read_receipt_view_ref_update.${input.candidateRef.id}.${input.updateId ?? input.requestedAt}`;
}

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefDigest(
  ref: Omit<PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefRecord, "digest">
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

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateDigest(
  manifest: Omit<PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateManifest, "updateDigest">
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

const PLATFORM_STORAGE_KERNEL_ACTIVE_VIEW_READ_RECEIPT_REF_READ_RECEIPT_VIEW_REF_UPDATE_LEDGER_CHECKPOINT_ID =
  "platform_storage_kernel.active_view_read_receipt_ref_read_receipt_view_ref_update_ledger_checkpoint";

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerEntryFromManifest(input: {
  manifest: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateManifest;
  sequence?: number;
  previousLedgerDigest?: string;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerEntry {
  const sequence = input.sequence ?? 0;
  const ledgerDigest = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerDigest({
    manifest: input.manifest,
    sequence
  });
  return {
    id: `${input.manifest.id}.ledger.${sequence}`,
    kind: "platform_storage_kernel_active_view_read_receipt_ref_read_receipt_view_ref_update_ledger_entry",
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
    chainDigest: platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerChainDigest({
      ledgerDigest,
      previousLedgerDigest: input.previousLedgerDigest
    })
  };
}

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerEntriesFromManifests(
  manifests: readonly PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateManifest[]
): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerEntry[] {
  const orderedManifests = [...manifests].sort(platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateManifestOrder);
  const entries: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerEntry[] = [];
  for (const [sequence, manifest] of orderedManifests.entries()) {
    entries.push(platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerEntryFromManifest({
      manifest,
      sequence,
      previousLedgerDigest: entries[sequence - 1]?.ledgerDigest
    }));
  }
  return entries;
}

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerChainAuditFromEntries(input: {
  entries: readonly PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerEntry[];
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerChainAudit {
  const entries = [...input.entries].sort((left, right) => left.sequence - right.sequence);
  const issues = entries.flatMap((entry, index) =>
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerChainIssues(entry, entries[index - 1], index)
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

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerCheckpointFromEntries(input: {
  entries: readonly PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerEntry[];
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerCheckpoint {
  const entries = [...input.entries].sort((left, right) => left.sequence - right.sequence);
  const headEntry = entries[entries.length - 1];
  const chainAudit = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerChainAuditFromEntries({ entries });
  return {
    id: PLATFORM_STORAGE_KERNEL_ACTIVE_VIEW_READ_RECEIPT_REF_READ_RECEIPT_VIEW_REF_UPDATE_LEDGER_CHECKPOINT_ID,
    kind: "platform_storage_kernel_active_view_read_receipt_ref_read_receipt_view_ref_update_ledger_checkpoint",
    status: chainAudit.status,
    entryCount: chainAudit.entryCount,
    issueCount: chainAudit.issueCount,
    ...(headEntry ? {
      headEntryId: headEntry.id,
      headSequence: headEntry.sequence,
      headLedgerDigest: headEntry.ledgerDigest,
      headChainDigest: headEntry.chainDigest
    } : {}),
    checkpointDigest: platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerCheckpointDigest({
      chainAudit,
      headEntry
    })
  };
}

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerCheckpointDriftAuditFromEntries(input: {
  entries: readonly PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerEntry[];
  expectedCheckpoint?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerCheckpoint;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerCheckpointDriftAudit {
  const actualCheckpoint = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerCheckpointFromEntries(input);
  const expectedCheckpoint = input.expectedCheckpoint ?? actualCheckpoint;
  const issues = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerCheckpointDriftIssues(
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

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerCheckpointReconciliationGateFromEntries(input: {
  entries: readonly PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerEntry[];
  expectedCheckpoint?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerCheckpoint;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerCheckpointReconciliationGate {
  const chainAudit = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerChainAuditFromEntries(input);
  const checkpointDrift = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerCheckpointDriftAuditFromEntries(input);
  const blockers = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerCheckpointReconciliationBlockers({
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

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerChainIssues(
  entry: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerEntry,
  previousEntry: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerEntry | undefined,
  expectedSequence: number
): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerChainIssue[] {
  const expectedPreviousLedgerDigest = previousEntry?.ledgerDigest;
  const expectedChainDigest = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerChainDigest({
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

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerCheckpointDriftIssues(
  expectedCheckpoint: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerCheckpoint,
  actualCheckpoint: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerCheckpoint
): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerCheckpointDriftIssue[] {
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

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerCheckpointReconciliationBlockers(input: {
  chainAudit: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerChainAudit;
  checkpointDrift: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerCheckpointDriftAudit;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerCheckpointReconciliationBlocker[] {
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

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerDigest(input: {
  manifest: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateManifest;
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

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerChainDigest(input: {
  ledgerDigest: string;
  previousLedgerDigest?: string;
}): string {
  return [
    input.previousLedgerDigest ?? "root",
    input.ledgerDigest
  ].join("||");
}

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerCheckpointDigest(input: {
  chainAudit: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerChainAudit;
  headEntry?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerEntry;
}): string {
  return [
    input.chainAudit.entryCount,
    input.chainAudit.status,
    input.chainAudit.issueCount,
    input.headEntry?.id ?? "none",
    input.headEntry?.chainDigest ?? "root"
  ].join("||");
}

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateManifestOrder(
  left: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateManifest,
  right: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateManifest
): number {
  return left.requestedAt.localeCompare(right.requestedAt) || left.id.localeCompare(right.id);
}

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefTrustGate(input: {
  ref: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefRecord;
  view: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptView;
  receiptCheckpointGate: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpointReconciliationGate;
  refUpdateCheckpointGate: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerCheckpointReconciliationGate;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefTrustGate {
  const blockers = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefTrustBlockers(input);
  const gate = {
    id: platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefTrustGateId(input.ref, input.view),
    kind: "platform_storage_kernel_active_view_read_receipt_ref_read_receipt_view_ref_trust_gate" as const,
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
    gateDigest: platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefTrustGateDigest(gate)
  };
}

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefTrustBlockers(input: {
  ref: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefRecord;
  view: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptView;
  receiptCheckpointGate: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpointReconciliationGate;
  refUpdateCheckpointGate: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefUpdateLedgerCheckpointReconciliationGate;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefTrustBlocker[] {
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

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefTrustGateId(
  ref: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefRecord,
  view: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptView
): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefTrustGate["id"] {
  return `platform_storage_kernel.active_view_read_receipt_ref_read_receipt_view_ref_trust_gate.${ref.id}.${view.id}`;
}

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefTrustGateDigest(
  gate: Omit<PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefTrustGate, "gateDigest">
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
