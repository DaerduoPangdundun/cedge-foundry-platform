import type {
  PlatformKernelCatalogCoverageStatus
} from "./platform_kernel_catalog.js";
import type {
  PlatformStorageKernelActiveViewReadReceiptRefReadReceiptId,
  PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpoint,
  PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpointReconciliationDecision,
  PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpointReconciliationGate,
  PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerEntry
} from "./platform_storage_kernel_proof_receipt_ref_read_receipts.js";
import {
  platformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpointFromEntries
} from "./platform_storage_kernel_proof_receipt_ref_read_receipts.js";

export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewId =
  `platform_storage_kernel.active_view_read_receipt_ref_read_receipt_view.${string}`;
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewTargetKind =
  | "head"
  | "sequence"
  | "receipt";
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewIssueType =
  | "missing_target"
  | "receipt_ledger_checkpoint_not_trusted";
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewDriftIssueType =
  "changed_view";
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewReconciliationDecision =
  | "accept"
  | "block";
export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewReconciliationBlockerType =
  | "receipt_view_blocked"
  | "view_drift";

export type PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewTarget =
  | { kind: "head" }
  | { kind: "sequence"; sequence: number }
  | { kind: "receipt"; receiptId: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptId };

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewIssue {
  issueType: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewIssueType;
  targetKind: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewTargetKind;
  targetSequence?: number;
  targetReceiptId?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptId;
  issueCount?: number;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptView {
  id: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewId;
  kind: "platform_storage_kernel_active_view_read_receipt_ref_read_receipt_view";
  status: PlatformKernelCatalogCoverageStatus;
  targetKind: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewTargetKind;
  targetSequence?: number;
  targetReceiptId?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptId;
  entryCount: number;
  candidateEntryCount: number;
  hiddenEntryCount: number;
  receiptLedgerCheckpointDecision: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpointReconciliationDecision;
  receiptLedgerCheckpointBlockerCount: number;
  checkpoint: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpoint;
  headEntryId?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerEntry["id"];
  headSequence?: number;
  headReceiptId?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptId;
  headLedgerDigest?: string;
  headChainDigest?: string;
  visibleReceiptIds: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptId[];
  acceptedReceiptIds: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptId[];
  blockedReceiptIds: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptId[];
  issueCount: number;
  issues: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewIssue[];
  viewDigest: string;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewDriftIssue {
  issueType: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewDriftIssueType;
  expectedDigest: string;
  actualDigest: string;
  expectedHeadReceiptId?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptId;
  actualHeadReceiptId?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptId;
  expectedVisibleReceiptCount: number;
  actualVisibleReceiptCount: number;
  expectedAcceptedReceiptCount: number;
  actualAcceptedReceiptCount: number;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewDriftAudit {
  status: PlatformKernelCatalogCoverageStatus;
  viewId?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewId;
  viewDigest?: string;
  expectedViewDigest: string;
  actualViewDigest: string;
  issueCount: number;
  changedViewCount: number;
  issues: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewDriftIssue[];
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewReconciliationBlocker {
  blockerType: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewReconciliationBlockerType;
  issueCount: number;
}

export interface PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewReconciliationGate {
  status: PlatformKernelCatalogCoverageStatus;
  decision: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewReconciliationDecision;
  viewStatus: PlatformKernelCatalogCoverageStatus;
  viewIssueCount: number;
  viewDriftStatus: PlatformKernelCatalogCoverageStatus;
  viewDriftIssueCount: number;
  blockerCount: number;
  blockers: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewReconciliationBlocker[];
}

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptHeadViewFromEntries(input: {
  entries: readonly PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerEntry[];
  receiptLedgerGate: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpointReconciliationGate;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptView {
  return platformStorageKernelActiveViewReadReceiptRefReadReceiptViewFromEntries({
    entries: input.entries,
    receiptLedgerGate: input.receiptLedgerGate,
    target: { kind: "head" }
  });
}

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewFromEntries(input: {
  entries: readonly PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerEntry[];
  receiptLedgerGate: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpointReconciliationGate;
  target?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewTarget;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptView {
  const target = input.target ?? { kind: "head" };
  const entries = [...input.entries].sort((left, right) => left.sequence - right.sequence);
  const targetEntry = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewTargetEntry(entries, target);
  const candidateEntries = targetEntry ? entries.filter((entry) => entry.sequence <= targetEntry.sequence) : [];
  const checkpoint = platformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpointFromEntries({
    entries: candidateEntries
  });
  const issues = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewIssues({
    target,
    targetEntry,
    receiptLedgerGate: input.receiptLedgerGate
  });
  const trusted = issues.length === 0;
  const headEntry = candidateEntries[candidateEntries.length - 1];
  const view = {
    id: platformStorageKernelActiveViewReadReceiptRefReadReceiptViewId(target),
    kind: "platform_storage_kernel_active_view_read_receipt_ref_read_receipt_view" as const,
    status: trusted ? "ready" as const : "partial" as const,
    targetKind: target.kind,
    ...platformStorageKernelActiveViewReadReceiptRefReadReceiptViewTargetFields(target),
    entryCount: entries.length,
    candidateEntryCount: candidateEntries.length,
    hiddenEntryCount: entries.length - candidateEntries.length,
    receiptLedgerCheckpointDecision: input.receiptLedgerGate.decision,
    receiptLedgerCheckpointBlockerCount: input.receiptLedgerGate.blockerCount,
    checkpoint,
    ...(headEntry ? {
      headEntryId: headEntry.id,
      headSequence: headEntry.sequence,
      headReceiptId: headEntry.receiptId,
      headLedgerDigest: headEntry.ledgerDigest,
      headChainDigest: headEntry.chainDigest
    } : {}),
    visibleReceiptIds: trusted ? candidateEntries.map((entry) => entry.receiptId) : [],
    acceptedReceiptIds: trusted
      ? candidateEntries.filter((entry) => entry.decision === "accept").map((entry) => entry.receiptId)
      : [],
    blockedReceiptIds: trusted
      ? candidateEntries.filter((entry) => entry.decision === "block").map((entry) => entry.receiptId)
      : [],
    issueCount: issues.length,
    issues
  };
  return {
    ...view,
    viewDigest: platformStorageKernelActiveViewReadReceiptRefReadReceiptViewDigest(view)
  };
}

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewDriftAudit(input: {
  actualView: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptView;
  expectedView?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptView;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewDriftAudit {
  const expectedView = input.expectedView ?? input.actualView;
  const issues = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewDriftIssues(
    expectedView,
    input.actualView
  );
  return {
    status: issues.length ? "partial" : "ready",
    ...(input.expectedView ? {
      viewId: input.expectedView.id,
      viewDigest: input.expectedView.viewDigest
    } : {}),
    expectedViewDigest: expectedView.viewDigest,
    actualViewDigest: input.actualView.viewDigest,
    issueCount: issues.length,
    changedViewCount: issues.length,
    issues
  };
}

export function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewReconciliationGate(input: {
  actualView: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptView;
  expectedView?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptView;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewReconciliationGate {
  const viewDrift = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewDriftAudit(input);
  const blockers = platformStorageKernelActiveViewReadReceiptRefReadReceiptViewReconciliationBlockers({
    actualView: input.actualView,
    viewDrift
  });
  return {
    status: blockers.length ? "partial" : "ready",
    decision: blockers.length ? "block" : "accept",
    viewStatus: input.actualView.status,
    viewIssueCount: input.actualView.issueCount,
    viewDriftStatus: viewDrift.status,
    viewDriftIssueCount: viewDrift.issueCount,
    blockerCount: blockers.length,
    blockers
  };
}

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewTargetEntry(
  entries: readonly PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerEntry[],
  target: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewTarget
): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerEntry | undefined {
  if (target.kind === "head") {
    return entries[entries.length - 1];
  }
  if (target.kind === "sequence") {
    return entries.find((entry) => entry.sequence === target.sequence);
  }
  return entries.find((entry) => entry.receiptId === target.receiptId);
}

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewIssues(input: {
  target: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewTarget;
  targetEntry?: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerEntry;
  receiptLedgerGate: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptLedgerCheckpointReconciliationGate;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewIssue[] {
  return [
    ...(!input.targetEntry ? [{
      issueType: "missing_target" as const,
      targetKind: input.target.kind,
      ...platformStorageKernelActiveViewReadReceiptRefReadReceiptViewTargetFields(input.target)
    }] : []),
    ...(input.receiptLedgerGate.decision !== "accept" ? [{
      issueType: "receipt_ledger_checkpoint_not_trusted" as const,
      targetKind: input.target.kind,
      ...platformStorageKernelActiveViewReadReceiptRefReadReceiptViewTargetFields(input.target),
      issueCount: Math.max(input.receiptLedgerGate.blockerCount, 1)
    }] : [])
  ];
}

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewDriftIssues(
  expectedView: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptView,
  actualView: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptView
): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewDriftIssue[] {
  if (expectedView.viewDigest === actualView.viewDigest) {
    return [];
  }
  return [{
    issueType: "changed_view",
    expectedDigest: expectedView.viewDigest,
    actualDigest: actualView.viewDigest,
    expectedHeadReceiptId: expectedView.headReceiptId,
    actualHeadReceiptId: actualView.headReceiptId,
    expectedVisibleReceiptCount: expectedView.visibleReceiptIds.length,
    actualVisibleReceiptCount: actualView.visibleReceiptIds.length,
    expectedAcceptedReceiptCount: expectedView.acceptedReceiptIds.length,
    actualAcceptedReceiptCount: actualView.acceptedReceiptIds.length
  }];
}

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewReconciliationBlockers(input: {
  actualView: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptView;
  viewDrift: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewDriftAudit;
}): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewReconciliationBlocker[] {
  return [
    ...(input.actualView.status !== "ready" ? [{
      blockerType: "receipt_view_blocked" as const,
      issueCount: Math.max(input.actualView.issueCount, 1)
    }] : []),
    ...(input.viewDrift.issueCount > 0 ? [{
      blockerType: "view_drift" as const,
      issueCount: input.viewDrift.issueCount
    }] : [])
  ];
}

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewTargetFields(
  target: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewTarget
): Pick<PlatformStorageKernelActiveViewReadReceiptRefReadReceiptView, "targetSequence" | "targetReceiptId"> {
  if (target.kind === "sequence") {
    return { targetSequence: target.sequence };
  }
  if (target.kind === "receipt") {
    return { targetReceiptId: target.receiptId };
  }
  return {};
}

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewId(
  target: PlatformStorageKernelActiveViewReadReceiptRefReadReceiptViewTarget
): PlatformStorageKernelActiveViewReadReceiptRefReadReceiptView["id"] {
  if (target.kind === "sequence") {
    return `platform_storage_kernel.active_view_read_receipt_ref_read_receipt_view.sequence.${target.sequence}`;
  }
  if (target.kind === "receipt") {
    return `platform_storage_kernel.active_view_read_receipt_ref_read_receipt_view.receipt.${target.receiptId}`;
  }
  return "platform_storage_kernel.active_view_read_receipt_ref_read_receipt_view.head";
}

function platformStorageKernelActiveViewReadReceiptRefReadReceiptViewDigest(
  view: Omit<PlatformStorageKernelActiveViewReadReceiptRefReadReceiptView, "viewDigest">
): string {
  return [
    view.status,
    view.targetKind,
    view.targetSequence ?? "",
    view.targetReceiptId ?? "",
    view.entryCount,
    view.candidateEntryCount,
    view.hiddenEntryCount,
    view.receiptLedgerCheckpointDecision,
    view.receiptLedgerCheckpointBlockerCount,
    view.checkpoint.checkpointDigest,
    view.headEntryId ?? "",
    view.headChainDigest ?? "",
    view.visibleReceiptIds.join("|"),
    view.acceptedReceiptIds.join("|"),
    view.blockedReceiptIds.join("|"),
    view.issueCount,
    ...view.issues.map((issue) => `${issue.issueType}:${issue.issueCount ?? 0}`)
  ].join("||");
}
