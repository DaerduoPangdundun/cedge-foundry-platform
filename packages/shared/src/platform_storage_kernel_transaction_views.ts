import type { PlatformKernelCatalogCoverageStatus } from "./platform_kernel_catalog.js";
import {
  platformStorageKernelTransactionLedgerChainAuditFromEntries,
  platformStorageKernelTransactionLedgerCheckpointFromEntries
} from "./platform_storage_kernel_transactions.js";
import type {
  PlatformStorageKernelTransactionId,
  PlatformStorageKernelTransactionLedgerEntry,
  PlatformStorageKernelTransactionLedgerCheckpoint
} from "./platform_storage_kernel_transactions.js";

export type PlatformStorageKernelTransactionViewId =
  `platform_storage_kernel.transaction_view.${string}`;
export type PlatformStorageKernelTransactionViewTargetKind =
  | "head"
  | "sequence"
  | "transaction";
export type PlatformStorageKernelTransactionViewIssueType =
  | "missing_target"
  | "ledger_chain_issue";
export type PlatformStorageKernelTransactionRollbackManifestId =
  `platform_storage_kernel.transaction_rollback.${string}`;
export type PlatformStorageKernelTransactionRollbackDecision =
  | "accept"
  | "block";
export type PlatformStorageKernelTransactionRollbackBlockerType =
  | "missing_target"
  | "ledger_chain_issue"
  | "no_rollback_delta";

export type PlatformStorageKernelTransactionViewTarget =
  | { kind: "head" }
  | { kind: "sequence"; sequence: number }
  | { kind: "transaction"; transactionId: PlatformStorageKernelTransactionId };

export interface PlatformStorageKernelTransactionViewIssue {
  issueType: PlatformStorageKernelTransactionViewIssueType;
  targetKind: PlatformStorageKernelTransactionViewTargetKind;
  targetSequence?: number;
  targetTransactionId?: PlatformStorageKernelTransactionId;
  issueCount?: number;
}

export interface PlatformStorageKernelTransactionView {
  id: PlatformStorageKernelTransactionViewId;
  kind: "platform_storage_kernel_transaction_view";
  status: PlatformKernelCatalogCoverageStatus;
  targetKind: PlatformStorageKernelTransactionViewTargetKind;
  targetSequence?: number;
  targetTransactionId?: PlatformStorageKernelTransactionId;
  entryCount: number;
  visibleEntryCount: number;
  rolledBackEntryCount: number;
  chainAuditStatus: PlatformKernelCatalogCoverageStatus;
  chainAuditIssueCount: number;
  checkpoint: PlatformStorageKernelTransactionLedgerCheckpoint;
  headEntryId?: PlatformStorageKernelTransactionLedgerEntry["id"];
  headSequence?: number;
  headTransactionId?: PlatformStorageKernelTransactionId;
  headLedgerDigest?: string;
  headChainDigest?: string;
  visibleTransactionIds: PlatformStorageKernelTransactionId[];
  rolledBackTransactionIds: PlatformStorageKernelTransactionId[];
  issueCount: number;
  issues: PlatformStorageKernelTransactionViewIssue[];
  viewDigest: string;
}

export interface PlatformStorageKernelTransactionRollbackBlocker {
  blockerType: PlatformStorageKernelTransactionRollbackBlockerType;
  issueCount: number;
}

export interface PlatformStorageKernelTransactionRollbackManifest {
  id: PlatformStorageKernelTransactionRollbackManifestId;
  kind: "platform_storage_kernel_transaction_rollback_manifest";
  status: PlatformKernelCatalogCoverageStatus;
  decision: PlatformStorageKernelTransactionRollbackDecision;
  targetViewId: PlatformStorageKernelTransactionViewId;
  targetKind: PlatformStorageKernelTransactionViewTargetKind;
  targetSequence?: number;
  targetTransactionId?: PlatformStorageKernelTransactionId;
  entryCount: number;
  visibleEntryCount: number;
  rolledBackEntryCount: number;
  chainAuditStatus: PlatformKernelCatalogCoverageStatus;
  chainAuditIssueCount: number;
  checkpointDigest: string;
  targetHeadTransactionId?: PlatformStorageKernelTransactionId;
  visibleTransactionIds: PlatformStorageKernelTransactionId[];
  rolledBackTransactionIds: PlatformStorageKernelTransactionId[];
  blockerCount: number;
  blockers: PlatformStorageKernelTransactionRollbackBlocker[];
  viewDigest: PlatformStorageKernelTransactionView["viewDigest"];
  rollbackDigest: string;
}

export function platformStorageKernelTransactionHeadViewFromEntries(input: {
  entries: readonly PlatformStorageKernelTransactionLedgerEntry[];
}): PlatformStorageKernelTransactionView {
  return platformStorageKernelTransactionViewFromEntries({
    entries: input.entries,
    target: { kind: "head" }
  });
}

export function platformStorageKernelTransactionViewFromEntries(input: {
  entries: readonly PlatformStorageKernelTransactionLedgerEntry[];
  target?: PlatformStorageKernelTransactionViewTarget;
}): PlatformStorageKernelTransactionView {
  const target = input.target ?? { kind: "head" };
  const entries = [...input.entries].sort((left, right) => left.sequence - right.sequence);
  const chainAudit = platformStorageKernelTransactionLedgerChainAuditFromEntries({ entries });
  const targetEntry = platformStorageKernelTransactionViewTargetEntry(entries, target);
  const visibleEntries = targetEntry ? entries.filter((entry) => entry.sequence <= targetEntry.sequence) : [];
  const rolledBackEntries = targetEntry ? entries.filter((entry) => entry.sequence > targetEntry.sequence) : entries;
  const checkpoint = platformStorageKernelTransactionLedgerCheckpointFromEntries({ entries: visibleEntries });
  const targetIssues = platformStorageKernelTransactionViewIssues({
    target,
    targetEntry,
    chainAuditIssueCount: chainAudit.issueCount
  });
  const status: PlatformKernelCatalogCoverageStatus =
    chainAudit.status === "ready" && targetIssues.length === 0 ? "ready" : "partial";
  const view = {
    id: platformStorageKernelTransactionViewId(target),
    kind: "platform_storage_kernel_transaction_view" as const,
    status,
    targetKind: target.kind,
    ...platformStorageKernelTransactionViewTargetFields(target),
    entryCount: entries.length,
    visibleEntryCount: visibleEntries.length,
    rolledBackEntryCount: rolledBackEntries.length,
    chainAuditStatus: chainAudit.status,
    chainAuditIssueCount: chainAudit.issueCount,
    checkpoint,
    ...(targetEntry ? {
      headEntryId: targetEntry.id,
      headSequence: targetEntry.sequence,
      headTransactionId: targetEntry.transactionId,
      headLedgerDigest: targetEntry.ledgerDigest,
      headChainDigest: targetEntry.chainDigest
    } : {}),
    visibleTransactionIds: visibleEntries.map((entry) => entry.transactionId),
    rolledBackTransactionIds: rolledBackEntries.map((entry) => entry.transactionId),
    issueCount: targetIssues.length,
    issues: targetIssues
  };
  return {
    ...view,
    viewDigest: platformStorageKernelTransactionViewDigest(view)
  };
}

export function platformStorageKernelTransactionRollbackManifestFromView(
  view: PlatformStorageKernelTransactionView
): PlatformStorageKernelTransactionRollbackManifest {
  const blockers = platformStorageKernelTransactionRollbackBlockers(view);
  const manifest = {
    id: platformStorageKernelTransactionRollbackManifestId(view),
    kind: "platform_storage_kernel_transaction_rollback_manifest" as const,
    status: blockers.length ? "partial" as const : "ready" as const,
    decision: blockers.length ? "block" as const : "accept" as const,
    targetViewId: view.id,
    targetKind: view.targetKind,
    ...(view.targetSequence !== undefined ? { targetSequence: view.targetSequence } : {}),
    ...(view.targetTransactionId ? { targetTransactionId: view.targetTransactionId } : {}),
    entryCount: view.entryCount,
    visibleEntryCount: view.visibleEntryCount,
    rolledBackEntryCount: view.rolledBackEntryCount,
    chainAuditStatus: view.chainAuditStatus,
    chainAuditIssueCount: view.chainAuditIssueCount,
    checkpointDigest: view.checkpoint.checkpointDigest,
    ...(view.headTransactionId ? { targetHeadTransactionId: view.headTransactionId } : {}),
    visibleTransactionIds: view.visibleTransactionIds,
    rolledBackTransactionIds: view.rolledBackTransactionIds,
    blockerCount: blockers.length,
    blockers,
    viewDigest: view.viewDigest
  };
  return {
    ...manifest,
    rollbackDigest: platformStorageKernelTransactionRollbackDigest(manifest)
  };
}

function platformStorageKernelTransactionViewTargetEntry(
  entries: readonly PlatformStorageKernelTransactionLedgerEntry[],
  target: PlatformStorageKernelTransactionViewTarget
): PlatformStorageKernelTransactionLedgerEntry | undefined {
  if (target.kind === "head") {
    return entries[entries.length - 1];
  }
  if (target.kind === "sequence") {
    return entries.find((entry) => entry.sequence === target.sequence);
  }
  return entries.find((entry) => entry.transactionId === target.transactionId);
}

function platformStorageKernelTransactionViewIssues(input: {
  target: PlatformStorageKernelTransactionViewTarget;
  targetEntry?: PlatformStorageKernelTransactionLedgerEntry;
  chainAuditIssueCount: number;
}): PlatformStorageKernelTransactionViewIssue[] {
  return [
    ...(!input.targetEntry ? [{
      issueType: "missing_target" as const,
      targetKind: input.target.kind,
      ...platformStorageKernelTransactionViewTargetFields(input.target)
    }] : []),
    ...(input.chainAuditIssueCount > 0 ? [{
      issueType: "ledger_chain_issue" as const,
      targetKind: input.target.kind,
      ...platformStorageKernelTransactionViewTargetFields(input.target),
      issueCount: input.chainAuditIssueCount
    }] : [])
  ];
}

function platformStorageKernelTransactionRollbackBlockers(
  view: PlatformStorageKernelTransactionView
): PlatformStorageKernelTransactionRollbackBlocker[] {
  const missingTargetCount = view.issues.filter((issue) => issue.issueType === "missing_target").length;
  const ledgerChainIssueCount = view.chainAuditIssueCount;
  return [
    ...(missingTargetCount > 0 ? [{
      blockerType: "missing_target" as const,
      issueCount: missingTargetCount
    }] : []),
    ...(ledgerChainIssueCount > 0 ? [{
      blockerType: "ledger_chain_issue" as const,
      issueCount: ledgerChainIssueCount
    }] : []),
    ...(view.status === "ready" && view.rolledBackEntryCount === 0 ? [{
      blockerType: "no_rollback_delta" as const,
      issueCount: 1
    }] : [])
  ];
}

function platformStorageKernelTransactionViewTargetFields(
  target: PlatformStorageKernelTransactionViewTarget
): Pick<PlatformStorageKernelTransactionView, "targetSequence" | "targetTransactionId"> {
  if (target.kind === "sequence") {
    return { targetSequence: target.sequence };
  }
  if (target.kind === "transaction") {
    return { targetTransactionId: target.transactionId };
  }
  return {};
}

function platformStorageKernelTransactionViewId(
  target: PlatformStorageKernelTransactionViewTarget
): PlatformStorageKernelTransactionView["id"] {
  if (target.kind === "sequence") {
    return `platform_storage_kernel.transaction_view.sequence.${target.sequence}`;
  }
  if (target.kind === "transaction") {
    return `platform_storage_kernel.transaction_view.transaction.${target.transactionId}`;
  }
  return "platform_storage_kernel.transaction_view.head";
}

function platformStorageKernelTransactionRollbackManifestId(
  view: PlatformStorageKernelTransactionView
): PlatformStorageKernelTransactionRollbackManifest["id"] {
  return `platform_storage_kernel.transaction_rollback.${view.id}`;
}

function platformStorageKernelTransactionViewDigest(
  view: Omit<PlatformStorageKernelTransactionView, "viewDigest">
): string {
  return [
    view.status,
    view.targetKind,
    view.targetSequence ?? "",
    view.targetTransactionId ?? "",
    view.entryCount,
    view.visibleEntryCount,
    view.rolledBackEntryCount,
    view.chainAuditStatus,
    view.chainAuditIssueCount,
    view.checkpoint.checkpointDigest,
    view.headEntryId ?? "",
    view.headChainDigest ?? "",
    view.visibleTransactionIds.join("|"),
    view.rolledBackTransactionIds.join("|"),
    view.issueCount,
    ...view.issues.map((issue) => `${issue.issueType}:${issue.issueCount ?? 0}`)
  ].join("||");
}

function platformStorageKernelTransactionRollbackDigest(
  manifest: Omit<PlatformStorageKernelTransactionRollbackManifest, "rollbackDigest">
): string {
  return [
    manifest.status,
    manifest.decision,
    manifest.targetViewId,
    manifest.targetKind,
    manifest.targetSequence ?? "",
    manifest.targetTransactionId ?? "",
    manifest.entryCount,
    manifest.visibleEntryCount,
    manifest.rolledBackEntryCount,
    manifest.chainAuditStatus,
    manifest.chainAuditIssueCount,
    manifest.checkpointDigest,
    manifest.targetHeadTransactionId ?? "",
    manifest.visibleTransactionIds.join("|"),
    manifest.rolledBackTransactionIds.join("|"),
    manifest.blockerCount,
    ...manifest.blockers.map((blocker) => `${blocker.blockerType}:${blocker.issueCount}`),
    manifest.viewDigest
  ].join("||");
}
