import type {
  PlatformKernelCatalogCoverageStatus
} from "./platform_kernel_catalog.js";
import type {
  PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptId,
  PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerCheckpointReconciliationDecision,
  PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerCheckpointReconciliationGate,
  PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptView,
  PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewId,
  PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewReconciliationDecision,
  PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewReconciliationGate
} from "./platform_storage_kernel_proof_receipts.js";

export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefId =
  `platform_storage_kernel.active_view_read_receipt_ref_read_receipt_view_ref_read_receipt_view_ref.${string}`;
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefType =
  | "head"
  | "sequence"
  | "receipt";
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefDriftIssueType =
  "changed_ref";
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateManifestId =
  `platform_storage_kernel.active_view_read_receipt_ref_read_receipt_view_ref_read_receipt_view_ref_update.${string}`;
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateDecision =
  | "accept"
  | "block";
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateBlockerType =
  | "ref_drift"
  | "candidate_not_ready"
  | "ref_identity_mismatch";

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefRecord {
  id: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefId;
  kind: "platform_storage_kernel_active_view_read_receipt_ref_read_receipt_view_ref_read_receipt_view_ref";
  status: PlatformKernelCatalogCoverageStatus;
  refType: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefType;
  targetViewId: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewId;
  targetKind: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptView["targetKind"];
  targetSequence?: number;
  targetReceiptId?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptId;
  viewDigest: string;
  checkpointDigest: string;
  viewReconciliationDecision: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewReconciliationDecision;
  headReceiptId?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptId;
  visibleReceiptCount: number;
  acceptedReceiptCount: number;
  blockedReceiptCount: number;
  digest: string;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefDriftIssue {
  issueType: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefDriftIssueType;
  expectedDigest: string;
  actualDigest: string;
  expectedHeadReceiptId?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptId;
  actualHeadReceiptId?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptId;
  expectedVisibleReceiptCount: number;
  actualVisibleReceiptCount: number;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefDriftAudit {
  status: PlatformKernelCatalogCoverageStatus;
  refId?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefId;
  refDigest?: string;
  expectedRefDigest: string;
  actualRefDigest: string;
  issueCount: number;
  changedRefCount: number;
  issues: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefDriftIssue[];
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateBlocker {
  blockerType: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateBlockerType;
  issueCount: number;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateManifest {
  id: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateManifestId;
  kind: "platform_storage_kernel_active_view_read_receipt_ref_read_receipt_view_ref_read_receipt_view_ref_update_manifest";
  status: PlatformKernelCatalogCoverageStatus;
  decision: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateDecision;
  refId: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefId;
  refType: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefType;
  expectedRefDigest: string;
  currentRefDigest: string;
  candidateRefDigest: string;
  currentHeadReceiptId?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptId;
  candidateHeadReceiptId?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptId;
  driftStatus: PlatformKernelCatalogCoverageStatus;
  driftIssueCount: number;
  blockerCount: number;
  blockers: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateBlocker[];
  requestedAt: string;
  updateDigest: string;
}

export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerEntryId =
  `${PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateManifestId}.ledger.${number}`;
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerCheckpointId =
  "platform_storage_kernel.active_view_read_receipt_ref_read_receipt_view_ref_read_receipt_view_ref_update_ledger_checkpoint";
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerChainIssueType =
  | "non_contiguous_sequence"
  | "broken_previous_digest"
  | "broken_chain_digest";
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerCheckpointDriftIssueType =
  "changed_checkpoint";
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerCheckpointReconciliationDecision =
  | "accept"
  | "block";
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerCheckpointReconciliationBlockerType =
  | "ledger_chain_issue"
  | "checkpoint_drift";

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerEntry {
  id: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerEntryId;
  kind: "platform_storage_kernel_active_view_read_receipt_ref_read_receipt_view_ref_read_receipt_view_ref_update_ledger_entry";
  sequence: number;
  manifestId: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateManifestId;
  refId: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefId;
  refType: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefType;
  status: PlatformKernelCatalogCoverageStatus;
  decision: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateDecision;
  currentHeadReceiptId?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptId;
  candidateHeadReceiptId?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptId;
  updateDigest: string;
  requestedAt: string;
  previousLedgerDigest?: string;
  ledgerDigest: string;
  chainDigest: string;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerChainIssue {
  issueType: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerChainIssueType;
  entryId: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerEntryId;
  expectedSequence?: number;
  actualSequence?: number;
  expectedPreviousLedgerDigest?: string;
  actualPreviousLedgerDigest?: string;
  expectedChainDigest?: string;
  actualChainDigest?: string;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerChainAudit {
  status: PlatformKernelCatalogCoverageStatus;
  entryCount: number;
  issueCount: number;
  nonContiguousSequenceCount: number;
  brokenPreviousDigestCount: number;
  brokenChainDigestCount: number;
  issues: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerChainIssue[];
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerCheckpoint {
  id: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerCheckpointId;
  kind: "platform_storage_kernel_active_view_read_receipt_ref_read_receipt_view_ref_read_receipt_view_ref_update_ledger_checkpoint";
  status: PlatformKernelCatalogCoverageStatus;
  entryCount: number;
  issueCount: number;
  headEntryId?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerEntryId;
  headSequence?: number;
  headLedgerDigest?: string;
  headChainDigest?: string;
  checkpointDigest: string;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerCheckpointDriftIssue {
  issueType: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerCheckpointDriftIssueType;
  expectedDigest: string;
  actualDigest: string;
  expectedEntryCount: number;
  actualEntryCount: number;
  expectedIssueCount: number;
  actualIssueCount: number;
  expectedHeadChainDigest?: string;
  actualHeadChainDigest?: string;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerCheckpointDriftAudit {
  status: PlatformKernelCatalogCoverageStatus;
  checkpointId?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerCheckpointId;
  checkpointDigest?: string;
  expectedCheckpointDigest: string;
  actualCheckpointDigest: string;
  issueCount: number;
  changedCheckpointCount: number;
  issues: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerCheckpointDriftIssue[];
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerCheckpointReconciliationBlocker {
  blockerType: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerCheckpointReconciliationBlockerType;
  issueCount: number;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerCheckpointReconciliationGate {
  status: PlatformKernelCatalogCoverageStatus;
  decision: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerCheckpointReconciliationDecision;
  chainAuditStatus: PlatformKernelCatalogCoverageStatus;
  chainAuditIssueCount: number;
  checkpointDriftStatus: PlatformKernelCatalogCoverageStatus;
  checkpointDriftIssueCount: number;
  blockerCount: number;
  blockers: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerCheckpointReconciliationBlocker[];
}

export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustGateId =
  `platform_storage_kernel.active_view_read_receipt_ref_read_receipt_view_ref_read_receipt_view_ref_trust_gate.${string}`;
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustDecision =
  | "accept"
  | "block";
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustBlockerType =
  | "ref_not_ready"
  | "view_not_ready"
  | "ref_view_mismatch"
  | "receipt_view_checkpoint_not_trusted"
  | "ref_update_checkpoint_not_trusted";

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustBlocker {
  blockerType: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustBlockerType;
  issueCount: number;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustGate {
  id: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustGateId;
  kind: "platform_storage_kernel_active_view_read_receipt_ref_read_receipt_view_ref_read_receipt_view_ref_trust_gate";
  status: PlatformKernelCatalogCoverageStatus;
  decision: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustDecision;
  refId: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefId;
  refDigest: string;
  expectedViewId: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewId;
  actualViewId: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewId;
  expectedViewDigest: string;
  actualViewDigest: string;
  receiptViewCheckpointDigest: string;
  receiptViewCheckpointDecision: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerCheckpointReconciliationDecision;
  refUpdateCheckpointDecision: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerCheckpointReconciliationDecision;
  blockerCount: number;
  blockers: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustBlocker[];
  gateDigest: string;
}

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefFromView(input: {
  view: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptView;
  viewGate: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewReconciliationGate;
  refType?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefType;
  refId?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefRecord["id"];
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefRecord {
  const refType = input.refType ?? input.view.targetKind;
  const trusted = input.view.status === "ready" && input.viewGate.decision === "accept";
  const ref: Omit<PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefRecord, "digest"> = {
    id: input.refId ?? platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefId(refType, input.view.id),
    kind: "platform_storage_kernel_active_view_read_receipt_ref_read_receipt_view_ref_read_receipt_view_ref",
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
    digest: platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefDigest(ref)
  };
}

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefDriftAudit(input: {
  actualRef: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefRecord;
  expectedRef?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefRecord;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefDriftAudit {
  const expectedRef = input.expectedRef ?? input.actualRef;
  const issues = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefDriftIssues(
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

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateManifest(input: {
  expectedRef: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefRecord;
  currentRef: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefRecord;
  candidateRef: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefRecord;
  requestedAt: string;
  updateId?: string;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateManifest {
  const driftAudit = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefDriftAudit({
    expectedRef: input.expectedRef,
    actualRef: input.currentRef
  });
  const blockers = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateBlockers({
    currentRef: input.currentRef,
    candidateRef: input.candidateRef,
    driftAudit
  });
  const manifest = {
    id: platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateManifestId(input),
    kind: "platform_storage_kernel_active_view_read_receipt_ref_read_receipt_view_ref_read_receipt_view_ref_update_manifest" as const,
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
    updateDigest: platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateDigest(manifest)
  };
}

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefDriftIssues(
  expectedRef: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefRecord,
  actualRef: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefRecord
): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefDriftIssue[] {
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

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefId(
  refType: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefType,
  viewId: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptView["id"]
): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefRecord["id"] {
  return [
    "platform_storage_kernel.active_view_read_receipt_ref_read_receipt_view_ref_read_receipt_view_ref",
    refType,
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefDigestValue(viewId)
  ].join(".") as PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefRecord["id"];
}

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateBlockers(input: {
  currentRef: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefRecord;
  candidateRef: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefRecord;
  driftAudit: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefDriftAudit;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateBlocker[] {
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

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateManifestId(input: {
  candidateRef: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefRecord;
  requestedAt: string;
  updateId?: string;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateManifest["id"] {
  return `platform_storage_kernel.active_view_read_receipt_ref_read_receipt_view_ref_read_receipt_view_ref_update.${input.candidateRef.id}.${input.updateId ?? input.requestedAt}`;
}

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefDigest(
  ref: Omit<PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefRecord, "digest">
): string {
  return [
    ref.status,
    ref.refType,
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefDigestValue(ref.targetViewId),
    ref.targetKind,
    ref.targetSequence ?? "",
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefDigestValue(ref.targetReceiptId),
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefDigestValue(ref.viewDigest),
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefDigestValue(ref.checkpointDigest),
    ref.viewReconciliationDecision,
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefDigestValue(ref.headReceiptId),
    ref.visibleReceiptCount,
    ref.acceptedReceiptCount,
    ref.blockedReceiptCount
  ].join("||");
}

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateDigest(
  manifest: Omit<PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateManifest, "updateDigest">
): string {
  return [
    manifest.status,
    manifest.decision,
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefDigestValue(manifest.refId),
    manifest.refType,
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefDigestValue(manifest.expectedRefDigest),
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefDigestValue(manifest.currentRefDigest),
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefDigestValue(manifest.candidateRefDigest),
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefDigestValue(manifest.currentHeadReceiptId),
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefDigestValue(manifest.candidateHeadReceiptId),
    manifest.driftStatus,
    manifest.driftIssueCount,
    manifest.blockerCount,
    ...manifest.blockers.map((blocker) => `${blocker.blockerType}:${blocker.issueCount}`),
    manifest.requestedAt
  ].join("||");
}

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefDigestValue(
  value: string | undefined
): string {
  if (!value) {
    return "";
  }
  return [
    value.length,
    value.slice(0, 64),
    value.slice(-64)
  ].join(":");
}

const PLATFORM_STORAGE_KERNEL_ACTIVE_VIEW_READ_RECEIPT_REF_READ_RECEIPT_VIEW_REF_READ_RECEIPT_VIEW_REF_UPDATE_LEDGER_CHECKPOINT_ID =
  "platform_storage_kernel.active_view_read_receipt_ref_read_receipt_view_ref_read_receipt_view_ref_update_ledger_checkpoint";

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerEntryFromManifest(input: {
  manifest: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateManifest;
  sequence?: number;
  previousLedgerDigest?: string;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerEntry {
  const sequence = input.sequence ?? 0;
  const ledgerDigest = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerDigest({
    manifest: input.manifest,
    sequence
  });
  return {
    id: `${input.manifest.id}.ledger.${sequence}`,
    kind: "platform_storage_kernel_active_view_read_receipt_ref_read_receipt_view_ref_read_receipt_view_ref_update_ledger_entry",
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
    chainDigest: platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerChainDigest({
      ledgerDigest,
      previousLedgerDigest: input.previousLedgerDigest
    })
  };
}

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerEntriesFromManifests(
  manifests: readonly PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateManifest[]
): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerEntry[] {
  const orderedManifests = [...manifests].sort(
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateManifestOrder
  );
  const entries: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerEntry[] = [];
  for (const [sequence, manifest] of orderedManifests.entries()) {
    entries.push(platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerEntryFromManifest({
      manifest,
      sequence,
      previousLedgerDigest: entries[sequence - 1]?.ledgerDigest
    }));
  }
  return entries;
}

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerChainAuditFromEntries(input: {
  entries: readonly PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerEntry[];
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerChainAudit {
  const entries = [...input.entries].sort((left, right) => left.sequence - right.sequence);
  const issues = entries.flatMap((entry, index) =>
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerChainIssues(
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

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerCheckpointFromEntries(input: {
  entries: readonly PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerEntry[];
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerCheckpoint {
  const entries = [...input.entries].sort((left, right) => left.sequence - right.sequence);
  const headEntry = entries[entries.length - 1];
  const chainAudit = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerChainAuditFromEntries({
    entries
  });
  return {
    id: PLATFORM_STORAGE_KERNEL_ACTIVE_VIEW_READ_RECEIPT_REF_READ_RECEIPT_VIEW_REF_READ_RECEIPT_VIEW_REF_UPDATE_LEDGER_CHECKPOINT_ID,
    kind: "platform_storage_kernel_active_view_read_receipt_ref_read_receipt_view_ref_read_receipt_view_ref_update_ledger_checkpoint",
    status: chainAudit.status,
    entryCount: chainAudit.entryCount,
    issueCount: chainAudit.issueCount,
    ...(headEntry ? {
      headEntryId: headEntry.id,
      headSequence: headEntry.sequence,
      headLedgerDigest: headEntry.ledgerDigest,
      headChainDigest: headEntry.chainDigest
    } : {}),
    checkpointDigest: platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerCheckpointDigest({
      chainAudit,
      headEntry
    })
  };
}

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerCheckpointDriftAuditFromEntries(input: {
  entries: readonly PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerEntry[];
  expectedCheckpoint?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerCheckpoint;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerCheckpointDriftAudit {
  const actualCheckpoint = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerCheckpointFromEntries(input);
  const expectedCheckpoint = input.expectedCheckpoint ?? actualCheckpoint;
  const issues = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerCheckpointDriftIssues(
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

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerCheckpointReconciliationGateFromEntries(input: {
  entries: readonly PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerEntry[];
  expectedCheckpoint?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerCheckpoint;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerCheckpointReconciliationGate {
  const chainAudit = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerChainAuditFromEntries(input);
  const checkpointDrift =
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerCheckpointDriftAuditFromEntries(input);
  const blockers = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerCheckpointReconciliationBlockers({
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

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerChainIssues(
  entry: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerEntry,
  previousEntry: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerEntry | undefined,
  expectedSequence: number
): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerChainIssue[] {
  const expectedPreviousLedgerDigest = previousEntry?.ledgerDigest;
  const expectedChainDigest = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerChainDigest({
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

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerCheckpointDriftIssues(
  expectedCheckpoint: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerCheckpoint,
  actualCheckpoint: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerCheckpoint
): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerCheckpointDriftIssue[] {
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

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerCheckpointReconciliationBlockers(input: {
  chainAudit: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerChainAudit;
  checkpointDrift: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerCheckpointDriftAudit;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerCheckpointReconciliationBlocker[] {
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

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerDigest(input: {
  manifest: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateManifest;
  sequence: number;
}): string {
  return [
    input.sequence,
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerDigestValue(input.manifest.id),
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerDigestValue(input.manifest.refId),
    input.manifest.refType,
    input.manifest.status,
    input.manifest.decision,
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerDigestValue(input.manifest.currentHeadReceiptId),
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerDigestValue(input.manifest.candidateHeadReceiptId),
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerDigestValue(input.manifest.updateDigest),
    input.manifest.requestedAt
  ].join("||");
}

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerChainDigest(input: {
  ledgerDigest: string;
  previousLedgerDigest?: string;
}): string {
  return [
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerDigestValue(input.previousLedgerDigest) || "root",
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerDigestValue(input.ledgerDigest)
  ].join("||");
}

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerCheckpointDigest(input: {
  chainAudit: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerChainAudit;
  headEntry?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerEntry;
}): string {
  return [
    input.chainAudit.entryCount,
    input.chainAudit.status,
    input.chainAudit.issueCount,
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerDigestValue(input.headEntry?.id) || "none",
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerDigestValue(input.headEntry?.chainDigest) || "root"
  ].join("||");
}

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateManifestOrder(
  left: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateManifest,
  right: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateManifest
): number {
  return left.requestedAt.localeCompare(right.requestedAt) || left.id.localeCompare(right.id);
}

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerDigestValue(
  value: string | undefined
): string {
  if (!value) {
    return "";
  }
  return [
    value.length,
    value.slice(0, 32),
    value.slice(-32)
  ].join(":");
}

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustGate(input: {
  ref: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefRecord;
  view: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptView;
  receiptViewCheckpointGate: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerCheckpointReconciliationGate;
  refUpdateCheckpointGate: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerCheckpointReconciliationGate;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustGate {
  const blockers = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustBlockers(input);
  const gate = {
    id: platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustGateId(input.ref, input.view),
    kind: "platform_storage_kernel_active_view_read_receipt_ref_read_receipt_view_ref_read_receipt_view_ref_trust_gate" as const,
    status: blockers.length ? "partial" as const : "ready" as const,
    decision: blockers.length ? "block" as const : "accept" as const,
    refId: input.ref.id,
    refDigest: input.ref.digest,
    expectedViewId: input.ref.targetViewId,
    actualViewId: input.view.id,
    expectedViewDigest: input.ref.viewDigest,
    actualViewDigest: input.view.viewDigest,
    receiptViewCheckpointDigest: input.view.checkpoint.checkpointDigest,
    receiptViewCheckpointDecision: input.receiptViewCheckpointGate.decision,
    refUpdateCheckpointDecision: input.refUpdateCheckpointGate.decision,
    blockerCount: blockers.length,
    blockers
  };
  return {
    ...gate,
    gateDigest: platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustGateDigest(gate)
  };
}

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustBlockers(input: {
  ref: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefRecord;
  view: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptView;
  receiptViewCheckpointGate: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerCheckpointReconciliationGate;
  refUpdateCheckpointGate: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerCheckpointReconciliationGate;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustBlocker[] {
  const refViewMismatchCount = [
    input.ref.targetViewId !== input.view.id,
    input.ref.viewDigest !== input.view.viewDigest,
    input.ref.checkpointDigest !== input.view.checkpoint.checkpointDigest,
    input.ref.headReceiptId !== input.view.headReceiptId,
    input.ref.visibleReceiptCount !== input.view.visibleReceiptIds.length,
    input.ref.acceptedReceiptCount !== input.view.acceptedReceiptIds.length,
    input.ref.blockedReceiptCount !== input.view.blockedReceiptIds.length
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
    ...(input.receiptViewCheckpointGate.decision !== "accept" ? [{
      blockerType: "receipt_view_checkpoint_not_trusted" as const,
      issueCount: Math.max(input.receiptViewCheckpointGate.blockerCount, 1)
    }] : []),
    ...(input.refUpdateCheckpointGate.decision !== "accept" ? [{
      blockerType: "ref_update_checkpoint_not_trusted" as const,
      issueCount: Math.max(input.refUpdateCheckpointGate.blockerCount, 1)
    }] : [])
  ];
}

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustGateId(
  ref: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefRecord,
  view: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptView
): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustGate["id"] {
  return [
    "platform_storage_kernel.active_view_read_receipt_ref_read_receipt_view_ref_read_receipt_view_ref_trust_gate",
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustDigestValue(ref.id),
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustDigestValue(view.id)
  ].join(".") as PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustGate["id"];
}

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustGateDigest(
  gate: Omit<PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustGate, "gateDigest">
): string {
  return [
    gate.status,
    gate.decision,
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustDigestValue(gate.refId),
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustDigestValue(gate.refDigest),
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustDigestValue(gate.expectedViewId),
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustDigestValue(gate.actualViewId),
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustDigestValue(gate.expectedViewDigest),
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustDigestValue(gate.actualViewDigest),
    platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustDigestValue(gate.receiptViewCheckpointDigest),
    gate.receiptViewCheckpointDecision,
    gate.refUpdateCheckpointDecision,
    gate.blockerCount,
    ...gate.blockers.map((blocker) => `${blocker.blockerType}:${blocker.issueCount}`)
  ].join("||");
}

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustDigestValue(
  value: string | undefined
): string {
  if (!value) {
    return "";
  }
  return [
    value.length,
    value.slice(0, 32),
    value.slice(-32)
  ].join(":");
}
