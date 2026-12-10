import type {
  WriteExecutionOutboxRecord,
  WriteProposalRecord
} from "./actions.js";
import type {
  PlatformDatasetKernelActiveView,
  PlatformDatasetKernelActiveViewReadModel,
  PlatformDatasetKernelDatasetRef,
  PlatformDatasetKernelLineageContract,
  PlatformDatasetKernelRowEvent,
  PlatformDatasetKernelSchemaGovernance,
  PlatformDatasetKernelSourceRef
} from "./platform_dataset_kernel_core.js";
import {
  platformDatasetKernelActiveView,
  platformDatasetKernelActiveViewReadModelFromProvider,
  platformDatasetKernelLineageFromDataset,
  platformDatasetKernelRowEventFromProvider,
  platformDatasetKernelSchemaGovernance,
  platformDatasetKernelTransactionFromProvider
} from "./platform_dataset_kernel_runtime.js";
import {
  platformDatasetKernelReadModelFromTransactionProjectionPlan,
  platformDatasetKernelTransactionProjectionPlan,
  type PlatformDatasetKernelTransactionProjectionReadModel
} from "./platform_dataset_kernel_transaction_plan.js";
import { platformDatasetKernelFixedCollectionDigest } from "./platform_dataset_kernel_fixed_digest.js";

type GovernedActionSchemaKind = "action-write-proposal" | "action-write-execution-outbox";
type GovernedActionDatasetKind = "action-write-proposals" | "action-write-execution-outbox";
type GovernedActionDatasetScope = Pick<PlatformDatasetKernelDatasetRef, "projectId" | "resourceId">;

const GOVERNED_ACTION_SCHEMA_FIELDS: Record<GovernedActionSchemaKind, string[]> = {
  "action-write-proposal": [
    "recordType",
    "proposalId",
    "status",
    "projectId",
    "resourceId",
    "resourceType",
    "operation",
    "actionTypeId",
    "riskLevel",
    "approvalRequired",
    "approvalRoles",
    "approvalGroups",
    "separationOfDuties",
    "requestedBy",
    "approvedBy",
    "approvedAt",
    "rejectedBy",
    "rejectedAt",
    "shadowExecutionId",
    "outcomeObservationCount",
    "decisionReviewCount",
    "actualOutcomeStatus",
    "createdAt"
  ],
  "action-write-execution-outbox": [
    "recordType",
    "outboxId",
    "proposalId",
    "status",
    "projectId",
    "resourceId",
    "resourceType",
    "operation",
    "actionTypeId",
    "attempt",
    "maxAttempts",
    "realWriteEnabled",
    "executorAttached",
    "updatedAt"
  ]
};

export function platformDatasetKernelReadModelFromActionWriteProposals(options: {
  generatedAt: string;
  proposals: WriteProposalRecord[];
  projectId?: string;
  resourceId?: string;
  activeView?: PlatformDatasetKernelActiveView;
}): PlatformDatasetKernelActiveViewReadModel {
  const activeView = options.activeView ?? activeViewFromGovernedActions({
    generatedAt: options.generatedAt,
    dataset: platformDatasetKernelDatasetRefFromActionWriteProposalHistory({
      projectId: options.projectId ?? firstDefined(options.proposals, (proposal) => proposal.projectId),
      resourceId: options.resourceId ?? firstDefined(options.proposals, (proposal) => proposal.resourceId)
    }),
    rowCount: options.proposals.length,
    contentDigest: actionWriteProposalsContentDigest(options.proposals),
    viewKind: "proposals"
  });
  return platformDatasetKernelActiveViewReadModelFromProvider("action_write_proposal", {
    generatedAt: options.generatedAt,
    dataset: activeView.dataset,
    activeView,
    lineage: lineageFromActionWriteProposals(options.proposals, activeView.dataset)
  });
}

export function platformDatasetKernelReadModelFromActionWriteExecutionOutbox(options: {
  generatedAt: string;
  outbox: WriteExecutionOutboxRecord[];
  projectId?: string;
  resourceId?: string;
  activeView?: PlatformDatasetKernelActiveView;
}): PlatformDatasetKernelActiveViewReadModel {
  const activeView = options.activeView ?? activeViewFromGovernedActions({
    generatedAt: options.generatedAt,
    dataset: platformDatasetKernelDatasetRefFromActionWriteExecutionOutboxHistory({
      projectId: options.projectId ?? firstDefined(options.outbox, (record) => record.projectId),
      resourceId: options.resourceId ?? firstDefined(options.outbox, (record) => record.resourceId)
    }),
    rowCount: options.outbox.length,
    contentDigest: actionWriteOutboxContentDigest(options.outbox),
    viewKind: "execution-outbox"
  });
  return platformDatasetKernelActiveViewReadModelFromProvider("action_write_proposal", {
    generatedAt: options.generatedAt,
    dataset: activeView.dataset,
    activeView,
    lineage: lineageFromActionWriteOutbox(options.outbox, activeView.dataset)
  });
}

export function platformDatasetKernelWriteProjectionFromActionWriteProposal(
  proposal: WriteProposalRecord,
  options: {
    generatedAt: string;
    transactionId?: string;
    actor?: string;
    operation?: "append" | "update";
    activeViewProposals?: WriteProposalRecord[];
  }
): PlatformDatasetKernelTransactionProjectionReadModel {
  const dataset = platformDatasetKernelDatasetRefFromActionWriteProposalHistory(proposal);
  const revision = actionWriteProposalRevisionIdentity(proposal);
  const transactionId = options.transactionId ?? `action-write-proposal:${proposal.proposalId}:${revision}`;
  const committedAt = actionWriteProposalRevisionCommittedAt(proposal);
  const schemaGovernance = platformDatasetKernelSchemaGovernanceFromActionWriteProposal(proposal);
  const rowEvent = actionWriteProposalRowEvent(proposal, dataset, transactionId, committedAt, schemaGovernance);
  const activeViewProposals = options.activeViewProposals ?? [proposal];
  const activeView = actionWriteActiveView({
    dataset,
    generatedAt: options.generatedAt,
    transactionId,
    transactionCommittedAt: committedAt,
    rowCount: activeViewProposals.length,
    contentDigest: actionWriteProposalsContentDigest(activeViewProposals),
    schemaDigest: schemaGovernance.schemaDigest
  });
  const transaction = platformDatasetKernelTransactionFromProvider("action_write_proposal", {
    transactionId,
    dataset,
    operation: options.operation ?? (proposal.status === "draft" ? "append" : "update"),
    status: "committed",
    committedAt,
    createdAt: proposal.createdAt,
    actor: options.actor ?? proposal.requestedBy ?? "system:action_write_proposal",
    source: actionWriteProposalSourceRef(proposal),
    metrics: { rowCount: 1 },
    schemaGovernance
  });
  return platformDatasetKernelReadModelFromTransactionProjectionPlan(platformDatasetKernelTransactionProjectionPlan({
    provider: "action_write_proposal",
    generatedAt: options.generatedAt,
    transaction,
    rowEvents: [rowEvent],
    activeView,
    schemaGovernance,
    lineage: lineageFromActionWriteProposals([proposal], dataset)
  }));
}

export function platformDatasetKernelWriteProjectionFromActionWriteExecutionOutbox(
  outbox: WriteExecutionOutboxRecord,
  options: {
    generatedAt: string;
    transactionId?: string;
    actor?: string;
    operation?: "append" | "update";
    activeViewOutbox?: WriteExecutionOutboxRecord[];
  }
): PlatformDatasetKernelTransactionProjectionReadModel {
  const dataset = platformDatasetKernelDatasetRefFromActionWriteExecutionOutboxHistory(outbox);
  const contentDigest = actionWriteOutboxContentDigest([outbox]);
  const revisionId = `action-write-outbox:${outbox.outboxId}:${outbox.status}:${outbox.attempt}:${contentDigest}`;
  const transactionId = options.transactionId ?? revisionId;
  const schemaGovernance = platformDatasetKernelSchemaGovernanceFromActionWriteExecutionOutbox(outbox);
  const rowEvent = actionWriteOutboxRowEvent(outbox, dataset, transactionId, revisionId, contentDigest, schemaGovernance);
  const activeViewOutbox = options.activeViewOutbox ?? [outbox];
  const activeView = actionWriteActiveView({
    dataset,
    generatedAt: options.generatedAt,
    transactionId,
    transactionCommittedAt: outbox.updatedAt,
    rowCount: activeViewOutbox.length,
    contentDigest: actionWriteOutboxContentDigest(activeViewOutbox),
    schemaDigest: schemaGovernance.schemaDigest
  });
  const transaction = platformDatasetKernelTransactionFromProvider("action_write_proposal", {
    transactionId,
    dataset,
    operation: options.operation ?? (outbox.attempt > 0 ? "update" : "append"),
    status: "committed",
    committedAt: outbox.updatedAt,
    createdAt: outbox.createdAt,
    actor: options.actor ?? "system:action_write_proposal",
    source: actionWriteOutboxSourceRef(outbox),
    metrics: { rowCount: 1 },
    schemaGovernance
  });
  return platformDatasetKernelReadModelFromTransactionProjectionPlan(platformDatasetKernelTransactionProjectionPlan({
    provider: "action_write_proposal",
    generatedAt: options.generatedAt,
    transaction,
    rowEvents: [rowEvent],
    activeView,
    schemaGovernance,
    lineage: lineageFromActionWriteOutbox([outbox], dataset)
  }));
}

export function platformDatasetKernelDatasetRefFromActionWriteProposalHistory(
  options: GovernedActionDatasetScope
): PlatformDatasetKernelDatasetRef {
  return governedActionDatasetRef("action-write-proposals", options);
}

export function platformDatasetKernelDatasetRefFromActionWriteExecutionOutboxHistory(
  options: GovernedActionDatasetScope
): PlatformDatasetKernelDatasetRef {
  return governedActionDatasetRef("action-write-execution-outbox", options);
}

function governedActionDatasetRef(kind: GovernedActionDatasetKind, options: GovernedActionDatasetScope): PlatformDatasetKernelDatasetRef {
  const scope = [options.projectId, options.resourceId].filter((value): value is string => Boolean(value)).join(":") || "global";
  return {
    datasetId: `${kind}:${scope}`,
    ...(options.projectId ? { projectId: options.projectId } : {}),
    ...(options.resourceId ? { resourceId: options.resourceId } : {}),
    resourceType: kind
  };
}

export function platformDatasetKernelSchemaGovernanceFromActionWriteProposal(proposal: WriteProposalRecord): PlatformDatasetKernelSchemaGovernance {
  return schemaGovernanceFromGovernedActions({
    dataset: platformDatasetKernelDatasetRefFromActionWriteProposalHistory(proposal),
    schemaKind: "action-write-proposal",
    schemaVersion: "action-write-proposal.proposal.v2",
    fieldFingerprint: GOVERNED_ACTION_SCHEMA_FIELDS["action-write-proposal"].join(","),
    evidence: [
      `action-write-proposal-schema:${proposal.proposalId}`,
      `action-type:${proposal.actionTypeId ?? "unspecified"}`,
      `write-operation:${proposal.operation}`
    ]
  });
}

export function platformDatasetKernelSchemaGovernanceFromActionWriteExecutionOutbox(outbox: WriteExecutionOutboxRecord): PlatformDatasetKernelSchemaGovernance {
  return schemaGovernanceFromGovernedActions({
    dataset: platformDatasetKernelDatasetRefFromActionWriteExecutionOutboxHistory(outbox),
    schemaKind: "action-write-execution-outbox",
    schemaVersion: "action-write-proposal.execution-outbox.v1",
    fieldFingerprint: GOVERNED_ACTION_SCHEMA_FIELDS["action-write-execution-outbox"].join(","),
    evidence: [
      `action-write-outbox-schema:${outbox.outboxId}`,
      `action-write-proposal:${outbox.proposalId}`,
      `write-operation:${outbox.operation}`
    ]
  });
}

function schemaGovernanceFromGovernedActions(options: {
  dataset: PlatformDatasetKernelDatasetRef;
  schemaKind: GovernedActionSchemaKind;
  schemaVersion: string;
  fieldFingerprint: string;
  evidence: string[];
}): PlatformDatasetKernelSchemaGovernance {
  return platformDatasetKernelSchemaGovernance({
    schemaDigest: ["governed-actions", options.dataset.datasetId, options.schemaKind, options.fieldFingerprint].join(":"),
    schemaVersion: options.schemaVersion,
    fieldFingerprint: options.fieldFingerprint,
    reviewState: "governed_action_schema_tracked",
    changeStatus: "unchanged",
    evidence: [`governed-action-schema:${options.schemaKind}`, ...options.evidence]
  });
}

function activeViewFromGovernedActions(options: {
  generatedAt: string;
  dataset: PlatformDatasetKernelDatasetRef;
  rowCount: number;
  contentDigest: string;
  viewKind: string;
}): PlatformDatasetKernelActiveView {
  return platformDatasetKernelActiveView({
    dataset: options.dataset,
    viewId: `${options.dataset.resourceType}:${options.viewKind}:${options.dataset.datasetId}`,
    rowCount: options.rowCount,
    contentDigest: options.contentDigest,
    generatedAt: options.generatedAt
  });
}

function actionWriteActiveView(options: {
  dataset: PlatformDatasetKernelDatasetRef;
  generatedAt: string;
  transactionId: string;
  transactionCommittedAt: string;
  rowCount: number;
  contentDigest: string;
  schemaDigest?: string;
}): PlatformDatasetKernelActiveView {
  return platformDatasetKernelActiveView({
    dataset: options.dataset,
    viewId: `${options.dataset.resourceType}:active-view:${options.dataset.datasetId}`,
    transactionId: options.transactionId,
    transactionCommittedAt: options.transactionCommittedAt,
    rowCount: options.rowCount,
    contentDigest: options.contentDigest,
    ...(options.schemaDigest ? { schemaDigest: options.schemaDigest } : {}),
    generatedAt: options.generatedAt
  });
}

function lineageFromActionWriteProposals(proposals: WriteProposalRecord[], dataset: PlatformDatasetKernelDatasetRef): PlatformDatasetKernelLineageContract {
  return platformDatasetKernelLineageFromDataset({
    dataset,
    upstream: proposals.length ? [proposals.length === 1 ? actionWriteProposalSourceRef(proposals[0]!) : {
      provider: "action_write_proposal" as const,
      sourceId: dataset.datasetId,
      sourceSystem: "governed.write.proposal"
    }] : [],
    evidence: proposals.length ? [actionWriteProposalsContentDigest(proposals)] : []
  });
}

function lineageFromActionWriteOutbox(outbox: WriteExecutionOutboxRecord[], dataset: PlatformDatasetKernelDatasetRef): PlatformDatasetKernelLineageContract {
  return platformDatasetKernelLineageFromDataset({
    dataset,
    upstream: outbox.length ? [outbox.length === 1 ? actionWriteOutboxSourceRef(outbox[0]!) : {
      provider: "action_write_proposal" as const,
      sourceId: dataset.datasetId,
      sourceSystem: "governed.write.execution_outbox"
    }] : [],
    evidence: outbox.length ? [actionWriteOutboxContentDigest(outbox)] : []
  });
}

function actionWriteProposalRowEvent(
  proposal: WriteProposalRecord,
  dataset: PlatformDatasetKernelDatasetRef,
  transactionId: string,
  committedAt: string,
  schemaGovernance?: PlatformDatasetKernelSchemaGovernance
): PlatformDatasetKernelRowEvent {
  return platformDatasetKernelRowEventFromProvider("action_write_proposal", {
    eventId: `action-write-proposal:${proposal.proposalId}:${actionWriteProposalRevisionIdentity(proposal)}`,
    rowId: `proposal:${proposal.proposalId}`,
    dataset,
    operation: "upsert",
    transactionId,
    sourcePrimaryKey: proposal.proposalId,
    contentDigest: actionWriteProposalsContentDigest([proposal]),
    payload: {
      recordType: "action-write-proposal",
      proposalId: proposal.proposalId,
      status: proposal.status,
      projectId: proposal.projectId,
      resourceId: proposal.resourceId,
      resourceType: proposal.resourceType,
      operation: proposal.operation,
      actionTypeId: proposal.actionTypeId,
      riskLevel: proposal.riskLevel,
      approvalRequired: proposal.approvalRequired,
      approvalRoles: proposal.approvalRoles,
      approvalGroups: proposal.approvalGroups,
      separationOfDuties: proposal.separationOfDuties,
      requestedBy: proposal.requestedBy,
      approvedBy: proposal.approvedBy,
      approvedAt: proposal.approvedAt,
      rejectedBy: proposal.rejectedBy,
      rejectedAt: proposal.rejectedAt,
      shadowExecutionId: proposal.shadowExecution?.shadowExecutionId,
      outcomeObservationCount: proposal.outcomeObservations?.length ?? 0,
      decisionReviewCount: proposal.decisionReviews?.length ?? 0,
      actualOutcomeStatus: actionWriteProposalActualOutcomeStatus(proposal),
      createdAt: proposal.createdAt
    },
    committedAt,
    diagnostics: [],
    source: actionWriteProposalSourceRef(proposal),
    ...(schemaGovernance ? { schemaGovernance } : {}),
    lineage: lineageFromActionWriteProposals([proposal], dataset)
  });
}

function actionWriteOutboxRowEvent(
  outbox: WriteExecutionOutboxRecord,
  dataset: PlatformDatasetKernelDatasetRef,
  transactionId: string,
  revisionId: string,
  contentDigest: string,
  schemaGovernance?: PlatformDatasetKernelSchemaGovernance
): PlatformDatasetKernelRowEvent {
  return platformDatasetKernelRowEventFromProvider("action_write_proposal", {
    eventId: revisionId,
    rowId: `execution-outbox:${outbox.outboxId}`,
    dataset,
    operation: "upsert",
    transactionId,
    sourcePrimaryKey: outbox.outboxId,
    contentDigest,
    payload: {
      recordType: "action-write-execution-outbox",
      outboxId: outbox.outboxId,
      proposalId: outbox.proposalId,
      status: outbox.status,
      projectId: outbox.projectId,
      resourceId: outbox.resourceId,
      resourceType: outbox.resourceType,
      operation: outbox.operation,
      actionTypeId: outbox.actionTypeId,
      attempt: outbox.attempt,
      maxAttempts: outbox.maxAttempts,
      realWriteEnabled: outbox.realWriteEnabled,
      executorAttached: outbox.executorAttached,
      updatedAt: outbox.updatedAt
    },
    committedAt: outbox.updatedAt,
    diagnostics: outbox.blockedReason ? [outbox.blockedReason] : [],
    source: actionWriteOutboxSourceRef(outbox),
    ...(schemaGovernance ? { schemaGovernance } : {}),
    lineage: lineageFromActionWriteOutbox([outbox], dataset)
  });
}

function actionWriteProposalSourceRef(proposal: WriteProposalRecord): PlatformDatasetKernelSourceRef {
  return {
    provider: "action_write_proposal",
    sourceId: proposal.actionTypeId ?? proposal.operation,
    sourceSystem: "governed.write.proposal",
    runId: proposal.proposalId
  };
}

function actionWriteOutboxSourceRef(outbox: WriteExecutionOutboxRecord): PlatformDatasetKernelSourceRef {
  return {
    provider: "action_write_proposal",
    sourceId: outbox.proposalId,
    sourceSystem: "governed.write.execution_outbox",
    runId: outbox.outboxId
  };
}

function actionWriteProposalsContentDigest(proposals: WriteProposalRecord[]): string {
  if (!proposals.length) return "action-write-proposals:empty";
  return platformDatasetKernelFixedCollectionDigest("action-write-proposals", proposals);
}

function actionWriteProposalRevisionIdentity(proposal: WriteProposalRecord): string {
  // A later decision retains earlier dry-run/review timestamps. Their presence
  // cannot identify the current revision: that reuses a committed transaction
  // ID for a different payload. Equal proposal snapshots remain idempotent.
  return `${proposal.status}:${platformDatasetKernelFixedCollectionDigest("action-write-proposal-revision", [proposal])}`;
}

function actionWriteProposalActualOutcomeStatus(proposal: WriteProposalRecord): "not_observed" | "observed" | "reviewed" | undefined {
  if (proposal.decisionReviews?.length) return "reviewed";
  if (proposal.outcomeObservations?.length) return "observed";
  return proposal.shadowExecution?.actualOutcomeStatus;
}

function actionWriteProposalRevisionCommittedAt(proposal: WriteProposalRecord): string {
  const latestReview = proposal.decisionReviews?.[proposal.decisionReviews.length - 1];
  const latestObservation = proposal.outcomeObservations?.[proposal.outcomeObservations.length - 1];
  return [latestReview?.reviewedAt, latestObservation?.recordedAt,
    proposal.shadowExecution?.recordedAt, proposal.dryRunAt, proposal.rejectedAt,
    proposal.withdrawnAt, proposal.approvedAt, proposal.createdAt]
    .filter((value): value is string => typeof value === "string" && Number.isFinite(Date.parse(value)))
    .sort((left, right) => Date.parse(right) - Date.parse(left))[0] ?? proposal.createdAt;
}

function actionWriteOutboxContentDigest(outbox: WriteExecutionOutboxRecord[]): string {
  if (!outbox.length) return "action-write-outbox:empty";
  return platformDatasetKernelFixedCollectionDigest("action-write-outbox", outbox);
}

function firstDefined<T>(values: Iterable<T>, select: (value: T) => string | undefined): string | undefined {
  for (const value of values) {
    const selected = select(value);
    if (selected) return selected;
  }
  return undefined;
}
