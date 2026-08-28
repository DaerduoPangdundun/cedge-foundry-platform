import type { PlatformKernelCatalogCoverageStatus } from "./platform_kernel_catalog.js";
import type {
  PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptId,
  PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerCheckpointReconciliationDecision,
  PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptView,
  PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewId
} from "./platform_storage_kernel_proof_receipts.js";
import type {
  PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefId,
  PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustBlocker,
  PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustGate,
  PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustGateId,
  PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerCheckpointReconciliationDecision
} from "./platform_storage_kernel_proof_surface_refs.js";

export type PlatformStorageKernelReadSurfaceId =
  `platform_storage_kernel.read_surface.${string}`;
export type PlatformStorageKernelReadSurfaceContractVersion = "2026-06-23.read_surface.v2";
export type PlatformStorageKernelReadSurfaceDecision =
  | "accept"
  | "block";
export type PlatformStorageKernelReadSurfaceBlockerType =
  | "proof_gate_blocked"
  | "proof_view_not_ready"
  | "proof_gate_view_mismatch";
export type PlatformStorageKernelReadSurfaceInputField =
  | "proofGate"
  | "proofView"
  | "surfaceId"
  | "readerId"
  | "generatedAt";
export type PlatformStorageKernelReadSurfaceOutputField =
  | "headProofReceiptId"
  | "proofReceiptIds"
  | "acceptedProofReceiptIds"
  | "blockedProofReceiptIds"
  | "surfaceDigest"
  | "contractDigest";
export type PlatformStorageKernelReadSurfaceRefOutputField =
  | "readSurfaceRefId"
  | "readSurfaceRefDigest";

export interface PlatformStorageKernelReadSurfaceBlocker {
  blockerType: PlatformStorageKernelReadSurfaceBlockerType;
  issueCount: number;
}

export interface PlatformStorageKernelReadSurface {
  id: PlatformStorageKernelReadSurfaceId;
  kind: "platform_storage_kernel_read_surface";
  status: PlatformKernelCatalogCoverageStatus;
  decision: PlatformStorageKernelReadSurfaceDecision;
  trusted: boolean;
  surfaceId: string;
  readerId: string;
  requestId?: string;
  generatedAt: string;
  proofTrustGateId: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustGateId;
  proofTrustGateDigest: string;
  proofRefId: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefId;
  proofRefDigest: string;
  proofViewId: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewId;
  proofViewDigest: string;
  receiptViewCheckpointDigest: string;
  receiptViewCheckpointDecision: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptLedgerCheckpointReconciliationDecision;
  refUpdateCheckpointDecision: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefUpdateLedgerCheckpointReconciliationDecision;
  headProofReceiptId?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptId;
  proofReceiptIds: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptId[];
  acceptedProofReceiptIds: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptId[];
  blockedProofReceiptIds: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptId[];
  blockerCount: number;
  blockers: PlatformStorageKernelReadSurfaceBlocker[];
  proofGateBlockerCount: number;
  proofGateBlockers: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustBlocker[];
  surfaceDigest: string;
}

export interface PlatformStorageKernelReadSurfaceRuntimeSummary {
  kind: "platform_storage_kernel_read_surface_runtime_summary";
  status: PlatformKernelCatalogCoverageStatus;
  contractVersion: PlatformStorageKernelReadSurfaceContractVersion;
  contractKind: PlatformStorageKernelReadSurface["kind"];
  publicImport: "#shared/platform-storage-kernel";
  productSurfacePolicy: "read_surface_only";
  proofChainInternalsExposed: false;
  requiredInputFields: PlatformStorageKernelReadSurfaceInputField[];
  trustedOutputFields: PlatformStorageKernelReadSurfaceOutputField[];
  refOutputFields: PlatformStorageKernelReadSurfaceRefOutputField[];
  blockerTypes: PlatformStorageKernelReadSurfaceBlockerType[];
  acceptedDecision: PlatformStorageKernelReadSurface["decision"];
  blockedDecision: PlatformStorageKernelReadSurface["decision"];
  summaryDigest: string;
}

export interface PlatformStorageKernelReadSurfaceContract {
  kind: "platform_storage_kernel_read_surface_contract";
  status: PlatformKernelCatalogCoverageStatus;
  surfaceId: string;
  readerId: string;
  generatedAt: string;
  contractVersion: PlatformStorageKernelReadSurfaceContractVersion;
  publicImport: "#shared/platform-storage-kernel";
  productSurfacePolicy: "read_surface_only";
  proofChainInternalsExposed: false;
  requiredInputFields: PlatformStorageKernelReadSurfaceInputField[];
  trustedOutputFields: PlatformStorageKernelReadSurfaceOutputField[];
  refOutputFields: PlatformStorageKernelReadSurfaceRefOutputField[];
  contractDigest: string;
}

export type PlatformStorageKernelReadSurfaceRefId =
  `platform_storage_kernel.read_surface_ref.${string}`;
export type PlatformStorageKernelReadSurfaceRefType = "surface";
export type PlatformStorageKernelReadSurfaceRefDriftIssueType = "changed_ref";
export type PlatformStorageKernelReadSurfaceRefUpdateManifestId =
  `platform_storage_kernel.read_surface_ref_update.${string}`;
export type PlatformStorageKernelReadSurfaceRefUpdateDecision =
  | "accept"
  | "block";
export type PlatformStorageKernelReadSurfaceRefUpdateBlockerType =
  | "ref_drift"
  | "candidate_not_ready"
  | "ref_identity_mismatch";

export interface PlatformStorageKernelReadSurfaceRefRecord {
  id: PlatformStorageKernelReadSurfaceRefId;
  kind: "platform_storage_kernel_read_surface_ref";
  refType: PlatformStorageKernelReadSurfaceRefType;
  refName: string;
  status: PlatformKernelCatalogCoverageStatus;
  decision: PlatformStorageKernelReadSurfaceDecision;
  trusted: boolean;
  surfaceId: string;
  readerId: string;
  targetReadSurfaceId: PlatformStorageKernelReadSurfaceId;
  targetGeneratedAt: string;
  headProofReceiptId?: PlatformStorageKernelReadSurface["headProofReceiptId"];
  proofReceiptCount: number;
  acceptedProofReceiptCount: number;
  blockedProofReceiptCount: number;
  blockerCount: number;
  surfaceDigest: string;
  contractDigest: PlatformStorageKernelReadSurfaceContract["contractDigest"];
  digest: string;
}

export interface PlatformStorageKernelReadSurfaceRefDriftIssue {
  issueType: PlatformStorageKernelReadSurfaceRefDriftIssueType;
  expectedDigest: string;
  actualDigest: string;
  expectedSurfaceDigest: string;
  actualSurfaceDigest: string;
  expectedContractDigest: string;
  actualContractDigest: string;
  expectedHeadProofReceiptId?: PlatformStorageKernelReadSurface["headProofReceiptId"];
  actualHeadProofReceiptId?: PlatformStorageKernelReadSurface["headProofReceiptId"];
}

export interface PlatformStorageKernelReadSurfaceRefDriftAudit {
  status: PlatformKernelCatalogCoverageStatus;
  refId?: PlatformStorageKernelReadSurfaceRefId;
  refDigest?: string;
  expectedRefDigest: string;
  actualRefDigest: string;
  issueCount: number;
  changedRefCount: number;
  issues: PlatformStorageKernelReadSurfaceRefDriftIssue[];
}

export interface PlatformStorageKernelReadSurfaceRefUpdateBlocker {
  blockerType: PlatformStorageKernelReadSurfaceRefUpdateBlockerType;
  issueCount: number;
}

export interface PlatformStorageKernelReadSurfaceRefUpdateManifest {
  id: PlatformStorageKernelReadSurfaceRefUpdateManifestId;
  kind: "platform_storage_kernel_read_surface_ref_update_manifest";
  status: PlatformKernelCatalogCoverageStatus;
  decision: PlatformStorageKernelReadSurfaceRefUpdateDecision;
  refId: PlatformStorageKernelReadSurfaceRefId;
  refType: PlatformStorageKernelReadSurfaceRefType;
  refName: string;
  expectedRefDigest: string;
  currentRefDigest: string;
  candidateRefDigest: string;
  currentTargetReadSurfaceId: PlatformStorageKernelReadSurfaceId;
  candidateTargetReadSurfaceId: PlatformStorageKernelReadSurfaceId;
  currentContractDigest: PlatformStorageKernelReadSurfaceContract["contractDigest"];
  candidateContractDigest: PlatformStorageKernelReadSurfaceContract["contractDigest"];
  currentHeadProofReceiptId?: PlatformStorageKernelReadSurface["headProofReceiptId"];
  candidateHeadProofReceiptId?: PlatformStorageKernelReadSurface["headProofReceiptId"];
  driftStatus: PlatformKernelCatalogCoverageStatus;
  driftIssueCount: number;
  blockerCount: number;
  blockers: PlatformStorageKernelReadSurfaceRefUpdateBlocker[];
  requestedAt: string;
  updateDigest: string;
}

export const PLATFORM_STORAGE_KERNEL_READ_SURFACE_CONTRACT_VERSION = "2026-06-23.read_surface.v2" as const;

export function platformStorageKernelReadSurfaceRuntimeSummary(): PlatformStorageKernelReadSurfaceRuntimeSummary {
  const summary: Omit<PlatformStorageKernelReadSurfaceRuntimeSummary, "summaryDigest"> = {
    kind: "platform_storage_kernel_read_surface_runtime_summary",
    status: "ready",
    contractVersion: PLATFORM_STORAGE_KERNEL_READ_SURFACE_CONTRACT_VERSION,
    contractKind: "platform_storage_kernel_read_surface",
    publicImport: "#shared/platform-storage-kernel",
    productSurfacePolicy: "read_surface_only",
    proofChainInternalsExposed: false,
    requiredInputFields: ["proofGate", "proofView", "surfaceId", "readerId", "generatedAt"],
    trustedOutputFields: [
      "headProofReceiptId",
      "proofReceiptIds",
      "acceptedProofReceiptIds",
      "blockedProofReceiptIds",
      "surfaceDigest",
      "contractDigest"
    ],
    refOutputFields: ["readSurfaceRefId", "readSurfaceRefDigest"],
    blockerTypes: ["proof_gate_blocked", "proof_view_not_ready", "proof_gate_view_mismatch"],
    acceptedDecision: "accept",
    blockedDecision: "block"
  };
  return {
    ...summary,
    summaryDigest: platformStorageKernelReadSurfaceRuntimeSummaryDigest(summary)
  };
}

export function platformStorageKernelReadSurfaceContract(input: {
  surfaceId: string;
  readerId: string;
  generatedAt: string;
}): PlatformStorageKernelReadSurfaceContract {
  const summary = platformStorageKernelReadSurfaceRuntimeSummary();
  const contract: Omit<PlatformStorageKernelReadSurfaceContract, "contractDigest"> = {
    kind: "platform_storage_kernel_read_surface_contract",
    status: summary.status,
    surfaceId: input.surfaceId,
    readerId: input.readerId,
    generatedAt: input.generatedAt,
    contractVersion: summary.contractVersion,
    publicImport: summary.publicImport,
    productSurfacePolicy: summary.productSurfacePolicy,
    proofChainInternalsExposed: summary.proofChainInternalsExposed,
    requiredInputFields: summary.requiredInputFields,
    trustedOutputFields: summary.trustedOutputFields,
    refOutputFields: summary.refOutputFields
  };
  return {
    ...contract,
    contractDigest: platformStorageKernelReadSurfaceContractDigest(contract)
  };
}

export function platformStorageKernelReadSurface(input: {
  proofGate: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustGate;
  proofView: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptView;
  surfaceId: string;
  readerId: string;
  generatedAt: string;
  requestId?: string;
}): PlatformStorageKernelReadSurface {
  const blockers = platformStorageKernelReadSurfaceBlockers(input.proofGate, input.proofView);
  const trusted = blockers.length === 0;
  const surface = {
    id: platformStorageKernelReadSurfaceId(input),
    kind: "platform_storage_kernel_read_surface" as const,
    status: trusted ? "ready" as const : "partial" as const,
    decision: trusted ? "accept" as const : "block" as const,
    trusted,
    surfaceId: input.surfaceId,
    readerId: input.readerId,
    ...(input.requestId ? { requestId: input.requestId } : {}),
    generatedAt: input.generatedAt,
    proofTrustGateId: input.proofGate.id,
    proofTrustGateDigest: input.proofGate.gateDigest,
    proofRefId: input.proofGate.refId,
    proofRefDigest: input.proofGate.refDigest,
    proofViewId: input.proofView.id,
    proofViewDigest: input.proofView.viewDigest,
    receiptViewCheckpointDigest: input.proofView.checkpoint.checkpointDigest,
    receiptViewCheckpointDecision: input.proofGate.receiptViewCheckpointDecision,
    refUpdateCheckpointDecision: input.proofGate.refUpdateCheckpointDecision,
    ...(trusted && input.proofView.headReceiptId ? {
      headProofReceiptId: input.proofView.headReceiptId
    } : {}),
    proofReceiptIds: trusted ? input.proofView.visibleReceiptIds : [],
    acceptedProofReceiptIds: trusted ? input.proofView.acceptedReceiptIds : [],
    blockedProofReceiptIds: trusted ? input.proofView.blockedReceiptIds : [],
    blockerCount: blockers.length,
    blockers,
    proofGateBlockerCount: input.proofGate.blockerCount,
    proofGateBlockers: input.proofGate.blockers
  };
  return {
    ...surface,
    surfaceDigest: platformStorageKernelReadSurfaceDigest(surface)
  };
}

export function platformStorageKernelReadSurfaceRefFromSurface(input: {
  surface: PlatformStorageKernelReadSurface;
  contractDigest: PlatformStorageKernelReadSurfaceContract["contractDigest"];
  refName?: string;
  refType?: PlatformStorageKernelReadSurfaceRefType;
  refId?: PlatformStorageKernelReadSurfaceRefRecord["id"];
}): PlatformStorageKernelReadSurfaceRefRecord {
  const refType = input.refType ?? "surface";
  const refName = input.refName ?? input.surface.surfaceId;
  const ref: Omit<PlatformStorageKernelReadSurfaceRefRecord, "digest"> = {
    id: input.refId ?? platformStorageKernelReadSurfaceRefId(refType, refName, input.surface),
    kind: "platform_storage_kernel_read_surface_ref",
    refType,
    refName,
    status: input.surface.status,
    decision: input.surface.decision,
    trusted: input.surface.trusted,
    surfaceId: input.surface.surfaceId,
    readerId: input.surface.readerId,
    targetReadSurfaceId: input.surface.id,
    targetGeneratedAt: input.surface.generatedAt,
    ...(input.surface.headProofReceiptId ? { headProofReceiptId: input.surface.headProofReceiptId } : {}),
    proofReceiptCount: input.surface.proofReceiptIds.length,
    acceptedProofReceiptCount: input.surface.acceptedProofReceiptIds.length,
    blockedProofReceiptCount: input.surface.blockedProofReceiptIds.length,
    blockerCount: input.surface.blockerCount,
    surfaceDigest: input.surface.surfaceDigest,
    contractDigest: input.contractDigest
  };
  return {
    ...ref,
    digest: platformStorageKernelReadSurfaceRefDigest(ref)
  };
}

export function platformStorageKernelReadSurfaceRefDriftAudit(input: {
  actualRef: PlatformStorageKernelReadSurfaceRefRecord;
  expectedRef?: PlatformStorageKernelReadSurfaceRefRecord;
}): PlatformStorageKernelReadSurfaceRefDriftAudit {
  const expectedRef = input.expectedRef ?? input.actualRef;
  const issues = platformStorageKernelReadSurfaceRefDriftIssues(expectedRef, input.actualRef);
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

export function platformStorageKernelReadSurfaceRefUpdateManifest(input: {
  expectedRef: PlatformStorageKernelReadSurfaceRefRecord;
  currentRef: PlatformStorageKernelReadSurfaceRefRecord;
  candidateRef: PlatformStorageKernelReadSurfaceRefRecord;
  requestedAt: string;
  updateId?: string;
}): PlatformStorageKernelReadSurfaceRefUpdateManifest {
  const driftAudit = platformStorageKernelReadSurfaceRefDriftAudit({
    expectedRef: input.expectedRef,
    actualRef: input.currentRef
  });
  const blockers = platformStorageKernelReadSurfaceRefUpdateBlockers({
    currentRef: input.currentRef,
    candidateRef: input.candidateRef,
    driftAudit
  });
  const manifest = {
    id: platformStorageKernelReadSurfaceRefUpdateManifestId(input),
    kind: "platform_storage_kernel_read_surface_ref_update_manifest" as const,
    status: blockers.length ? "partial" as const : "ready" as const,
    decision: blockers.length ? "block" as const : "accept" as const,
    refId: input.candidateRef.id,
    refType: input.candidateRef.refType,
    refName: input.candidateRef.refName,
    expectedRefDigest: input.expectedRef.digest,
    currentRefDigest: input.currentRef.digest,
    candidateRefDigest: input.candidateRef.digest,
    currentTargetReadSurfaceId: input.currentRef.targetReadSurfaceId,
    candidateTargetReadSurfaceId: input.candidateRef.targetReadSurfaceId,
    currentContractDigest: input.currentRef.contractDigest,
    candidateContractDigest: input.candidateRef.contractDigest,
    ...(input.currentRef.headProofReceiptId ? { currentHeadProofReceiptId: input.currentRef.headProofReceiptId } : {}),
    ...(input.candidateRef.headProofReceiptId ? {
      candidateHeadProofReceiptId: input.candidateRef.headProofReceiptId
    } : {}),
    driftStatus: driftAudit.status,
    driftIssueCount: driftAudit.issueCount,
    blockerCount: blockers.length,
    blockers,
    requestedAt: input.requestedAt
  };
  return {
    ...manifest,
    updateDigest: platformStorageKernelReadSurfaceRefUpdateDigest(manifest)
  };
}

function platformStorageKernelReadSurfaceBlockers(
  proofGate: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustGate,
  proofView: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptView
): PlatformStorageKernelReadSurfaceBlocker[] {
  const gateViewMismatchCount = [
    proofGate.actualViewId !== proofView.id,
    proofGate.actualViewDigest !== proofView.viewDigest,
    proofGate.receiptViewCheckpointDigest !== proofView.checkpoint.checkpointDigest
  ].filter(Boolean).length;
  return [
    ...(proofGate.decision !== "accept" ? [{
      blockerType: "proof_gate_blocked" as const,
      issueCount: Math.max(proofGate.blockerCount, 1)
    }] : []),
    ...(proofView.status !== "ready" ? [{
      blockerType: "proof_view_not_ready" as const,
      issueCount: Math.max(proofView.issueCount, 1)
    }] : []),
    ...(gateViewMismatchCount ? [{
      blockerType: "proof_gate_view_mismatch" as const,
      issueCount: gateViewMismatchCount
    }] : [])
  ];
}

function platformStorageKernelReadSurfaceId(input: {
  proofGate: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewRefReadReceiptViewRefTrustGate;
  surfaceId: string;
  readerId: string;
  generatedAt: string;
  requestId?: string;
}): PlatformStorageKernelReadSurface["id"] {
  return [
    "platform_storage_kernel.read_surface",
    platformStorageKernelReadSurfaceDigestValue(input.surfaceId),
    platformStorageKernelReadSurfaceDigestValue(input.readerId),
    platformStorageKernelReadSurfaceDigestValue(input.proofGate.id),
    platformStorageKernelReadSurfaceDigestValue(input.requestId ?? input.generatedAt)
  ].join(".") as PlatformStorageKernelReadSurface["id"];
}

function platformStorageKernelReadSurfaceDigest(
  surface: Omit<PlatformStorageKernelReadSurface, "surfaceDigest">
): string {
  return [
    surface.status,
    surface.decision,
    surface.trusted ? "trusted" : "blocked",
    surface.surfaceId,
    surface.readerId,
    surface.requestId ?? "",
    surface.generatedAt,
    platformStorageKernelReadSurfaceDigestValue(surface.proofTrustGateId),
    platformStorageKernelReadSurfaceDigestValue(surface.proofTrustGateDigest),
    platformStorageKernelReadSurfaceDigestValue(surface.proofRefId),
    platformStorageKernelReadSurfaceDigestValue(surface.proofRefDigest),
    platformStorageKernelReadSurfaceDigestValue(surface.proofViewId),
    platformStorageKernelReadSurfaceDigestValue(surface.proofViewDigest),
    platformStorageKernelReadSurfaceDigestValue(surface.receiptViewCheckpointDigest),
    surface.receiptViewCheckpointDecision,
    surface.refUpdateCheckpointDecision,
    platformStorageKernelReadSurfaceDigestValue(surface.headProofReceiptId),
    platformStorageKernelReadSurfaceDigestList(surface.proofReceiptIds),
    platformStorageKernelReadSurfaceDigestList(surface.acceptedProofReceiptIds),
    platformStorageKernelReadSurfaceDigestList(surface.blockedProofReceiptIds),
    surface.blockerCount,
    ...surface.blockers.map((blocker) => `${blocker.blockerType}:${blocker.issueCount}`),
    surface.proofGateBlockerCount,
    ...surface.proofGateBlockers.map((blocker) => `${blocker.blockerType}:${blocker.issueCount}`)
  ].join("||");
}

function platformStorageKernelReadSurfaceDigestValue(value: string | undefined): string {
  if (!value) {
    return "";
  }
  return [
    value.length,
    value.slice(0, 16),
    value.slice(-16)
  ].join(":");
}

function platformStorageKernelReadSurfaceDigestList(values: string[]): string {
  if (values.length === 0) {
    return "0";
  }
  return [
    values.length,
    platformStorageKernelReadSurfaceDigestValue(values[0]),
    platformStorageKernelReadSurfaceDigestValue(values[values.length - 1])
  ].join(":");
}

function platformStorageKernelReadSurfaceRuntimeSummaryDigest(
  summary: Omit<PlatformStorageKernelReadSurfaceRuntimeSummary, "summaryDigest">
): string {
  return [
    summary.status,
    summary.contractVersion,
    summary.contractKind,
    summary.publicImport,
    summary.productSurfacePolicy,
    summary.proofChainInternalsExposed ? "exposed" : "hidden",
    summary.requiredInputFields.join("|"),
    summary.trustedOutputFields.join("|"),
    summary.refOutputFields.join("|"),
    summary.blockerTypes.join("|"),
    summary.acceptedDecision,
    summary.blockedDecision
  ].join("||");
}

function platformStorageKernelReadSurfaceContractDigest(
  contract: Omit<PlatformStorageKernelReadSurfaceContract, "contractDigest">
): string {
  return [
    contract.status,
    contract.surfaceId,
    contract.readerId,
    contract.generatedAt,
    contract.contractVersion,
    contract.publicImport,
    contract.productSurfacePolicy,
    contract.proofChainInternalsExposed ? "exposed" : "hidden",
    contract.requiredInputFields.join("|"),
    contract.trustedOutputFields.join("|"),
    contract.refOutputFields.join("|")
  ].join("||");
}

function platformStorageKernelReadSurfaceRefDriftIssues(
  expectedRef: PlatformStorageKernelReadSurfaceRefRecord,
  actualRef: PlatformStorageKernelReadSurfaceRefRecord
): PlatformStorageKernelReadSurfaceRefDriftIssue[] {
  if (expectedRef.digest === actualRef.digest) {
    return [];
  }
  return [{
    issueType: "changed_ref",
    expectedDigest: expectedRef.digest,
    actualDigest: actualRef.digest,
    expectedSurfaceDigest: expectedRef.surfaceDigest,
    actualSurfaceDigest: actualRef.surfaceDigest,
    expectedContractDigest: expectedRef.contractDigest,
    actualContractDigest: actualRef.contractDigest,
    expectedHeadProofReceiptId: expectedRef.headProofReceiptId,
    actualHeadProofReceiptId: actualRef.headProofReceiptId
  }];
}

function platformStorageKernelReadSurfaceRefUpdateBlockers(input: {
  currentRef: PlatformStorageKernelReadSurfaceRefRecord;
  candidateRef: PlatformStorageKernelReadSurfaceRefRecord;
  driftAudit: PlatformStorageKernelReadSurfaceRefDriftAudit;
}): PlatformStorageKernelReadSurfaceRefUpdateBlocker[] {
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

function platformStorageKernelReadSurfaceRefUpdateManifestId(input: {
  candidateRef: PlatformStorageKernelReadSurfaceRefRecord;
  requestedAt: string;
  updateId?: string;
}): PlatformStorageKernelReadSurfaceRefUpdateManifest["id"] {
  return [
    "platform_storage_kernel.read_surface_ref_update",
    platformStorageKernelReadSurfaceRefDigestValue(input.candidateRef.id),
    platformStorageKernelReadSurfaceRefDigestValue(input.updateId ?? input.requestedAt)
  ].join(".") as PlatformStorageKernelReadSurfaceRefUpdateManifest["id"];
}

function platformStorageKernelReadSurfaceRefId(
  refType: PlatformStorageKernelReadSurfaceRefType,
  refName: string,
  surface: PlatformStorageKernelReadSurface
): PlatformStorageKernelReadSurfaceRefRecord["id"] {
  return [
    "platform_storage_kernel.read_surface_ref",
    refType,
    platformStorageKernelReadSurfaceRefDigestValue(refName),
    platformStorageKernelReadSurfaceRefDigestValue(surface.id)
  ].join(".") as PlatformStorageKernelReadSurfaceRefRecord["id"];
}

function platformStorageKernelReadSurfaceRefDigest(
  ref: Omit<PlatformStorageKernelReadSurfaceRefRecord, "digest">
): string {
  return [
    ref.refType,
    ref.refName,
    ref.status,
    ref.decision,
    ref.trusted ? "trusted" : "blocked",
    ref.surfaceId,
    ref.readerId,
    platformStorageKernelReadSurfaceRefDigestValue(ref.targetReadSurfaceId),
    ref.targetGeneratedAt,
    platformStorageKernelReadSurfaceRefDigestValue(ref.headProofReceiptId),
    ref.proofReceiptCount,
    ref.acceptedProofReceiptCount,
    ref.blockedProofReceiptCount,
    ref.blockerCount,
    platformStorageKernelReadSurfaceRefDigestValue(ref.surfaceDigest),
    platformStorageKernelReadSurfaceRefDigestValue(ref.contractDigest)
  ].join("||");
}

function platformStorageKernelReadSurfaceRefUpdateDigest(
  manifest: Omit<PlatformStorageKernelReadSurfaceRefUpdateManifest, "updateDigest">
): string {
  return [
    manifest.status,
    manifest.decision,
    platformStorageKernelReadSurfaceRefDigestValue(manifest.refId),
    manifest.refType,
    manifest.refName,
    platformStorageKernelReadSurfaceRefDigestValue(manifest.expectedRefDigest),
    platformStorageKernelReadSurfaceRefDigestValue(manifest.currentRefDigest),
    platformStorageKernelReadSurfaceRefDigestValue(manifest.candidateRefDigest),
    platformStorageKernelReadSurfaceRefDigestValue(manifest.currentTargetReadSurfaceId),
    platformStorageKernelReadSurfaceRefDigestValue(manifest.candidateTargetReadSurfaceId),
    platformStorageKernelReadSurfaceRefDigestValue(manifest.currentContractDigest),
    platformStorageKernelReadSurfaceRefDigestValue(manifest.candidateContractDigest),
    platformStorageKernelReadSurfaceRefDigestValue(manifest.currentHeadProofReceiptId),
    platformStorageKernelReadSurfaceRefDigestValue(manifest.candidateHeadProofReceiptId),
    manifest.driftStatus,
    manifest.driftIssueCount,
    manifest.blockerCount,
    ...manifest.blockers.map((blocker) => `${blocker.blockerType}:${blocker.issueCount}`),
    manifest.requestedAt
  ].join("||");
}

function platformStorageKernelReadSurfaceRefDigestValue(value: string | undefined): string {
  if (!value) {
    return "";
  }
  return [
    value.length,
    value.slice(0, 24),
    value.slice(-24)
  ].join(":");
}
