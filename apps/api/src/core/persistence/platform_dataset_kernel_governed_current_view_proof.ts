import type {
  PlatformDatasetKernelActiveView,
  PlatformDatasetKernelLineageContract,
  PlatformDatasetKernelRowEvent,
  PlatformDatasetKernelSchemaGovernance,
  PlatformDatasetKernelTransaction
} from "#shared/platform-dataset-kernel";
import type {
  PlatformDatasetKernelGovernedActiveViewReadStatus
} from "./platform_dataset_kernel_governed_read_status.js";
import {
  platformDatasetKernelGovernedSchemaClosureStatus
} from "./platform_dataset_kernel_governed_schema_proof.js";
import type {
  PlatformDatasetKernelLedgerActiveViewProof
} from "./platform_dataset_kernel_projection_model.js";

export function platformDatasetKernelGovernedCurrentViewProofStatus(input: {
  activeView: PlatformDatasetKernelActiveView;
  datasetTransaction: PlatformDatasetKernelTransaction;
  ledgerActiveView: PlatformDatasetKernelLedgerActiveViewProof;
  lineage: PlatformDatasetKernelLineageContract;
  rowEvents: PlatformDatasetKernelRowEvent[];
  schemaGovernance: PlatformDatasetKernelSchemaGovernance;
}): Extract<
  PlatformDatasetKernelGovernedActiveViewReadStatus,
  | "schema_digest_mismatch"
  | "schema_version_mismatch"
  | "schema_fingerprint_mismatch"
  | "schema_review_state_mismatch"
  | "schema_change_status_mismatch"
  | "schema_evidence_mismatch"
  | "active_view_row_count_mismatch"
  | "lineage_contract_mismatch"
  | "row_event_relation_mismatch"
  | "active_view_commit_mismatch"
  | "active_view_content_digest_mismatch"
  | "projection_ledger_mismatch"
> | undefined {
  const relationMismatch = platformDatasetKernelGovernedRelationMismatchStatus(input);
  if (relationMismatch) return relationMismatch;
  if (input.ledgerActiveView.rowCount !== input.activeView.rowCount) {
    return "active_view_row_count_mismatch";
  }
  if (!platformDatasetKernelProjectionLedgerActiveViewMatchesPrimitive(input.ledgerActiveView, input.activeView)) {
    return "projection_ledger_mismatch";
  }
  return undefined;
}

function platformDatasetKernelProjectionLedgerActiveViewMatchesPrimitive(
  payloadActiveView: PlatformDatasetKernelLedgerActiveViewProof,
  activeView: PlatformDatasetKernelActiveView
): boolean {
  return payloadActiveView.dataset.datasetId === activeView.dataset.datasetId &&
    payloadActiveView.viewId === activeView.viewId &&
    payloadActiveView.transactionId === activeView.transactionId &&
    payloadActiveView.transactionCommittedAt === activeView.transactionCommittedAt &&
    payloadActiveView.coverage === activeView.coverage &&
    payloadActiveView.rowCount === activeView.rowCount &&
    payloadActiveView.contentDigest === activeView.contentDigest &&
    payloadActiveView.schemaDigest === activeView.schemaDigest &&
    payloadActiveView.generatedAt === activeView.generatedAt;
}

function platformDatasetKernelGovernedRelationMismatchStatus(input: {
  activeView: PlatformDatasetKernelActiveView;
  datasetTransaction: PlatformDatasetKernelTransaction;
  lineage: PlatformDatasetKernelLineageContract;
  rowEvents: PlatformDatasetKernelRowEvent[];
  schemaGovernance: PlatformDatasetKernelSchemaGovernance;
}): Extract<
  PlatformDatasetKernelGovernedActiveViewReadStatus,
  | "schema_digest_mismatch"
  | "schema_version_mismatch"
  | "schema_fingerprint_mismatch"
  | "schema_review_state_mismatch"
  | "schema_change_status_mismatch"
  | "schema_evidence_mismatch"
  | "active_view_row_count_mismatch"
  | "lineage_contract_mismatch"
  | "row_event_relation_mismatch"
  | "active_view_commit_mismatch"
  | "active_view_content_digest_mismatch"
> | undefined {
  if (!platformDatasetKernelActiveViewClosesTransaction(input.activeView, input.datasetTransaction)) {
    return "active_view_commit_mismatch";
  }
  if (!platformDatasetKernelActiveViewHasContentDigest(input.activeView)) {
    return "active_view_content_digest_mismatch";
  }
  if (!platformDatasetKernelRowEventsCloseTransaction(input.rowEvents, input.datasetTransaction)) {
    return "row_event_relation_mismatch";
  }
  if (!platformDatasetKernelLineageClosesTransaction(input.lineage, input.activeView, input.datasetTransaction)) {
    return "lineage_contract_mismatch";
  }
  const schemaClosureStatus = platformDatasetKernelGovernedSchemaClosureStatus(input);
  if (schemaClosureStatus) return schemaClosureStatus;
  return undefined;
}

function platformDatasetKernelActiveViewClosesTransaction(
  activeView: PlatformDatasetKernelActiveView,
  datasetTransaction: PlatformDatasetKernelTransaction
): boolean {
  if (activeView.transactionCommittedAt !== datasetTransaction.committedAt) return false;
  return activeView.generatedAt >= datasetTransaction.committedAt;
}

function platformDatasetKernelActiveViewHasContentDigest(activeView: PlatformDatasetKernelActiveView): boolean {
  return Boolean(activeView.contentDigest?.trim());
}

function platformDatasetKernelRowEventsCloseTransaction(
  rowEvents: PlatformDatasetKernelRowEvent[],
  datasetTransaction: PlatformDatasetKernelTransaction
): boolean {
  const source = datasetTransaction.source;
  return rowEvents.every((event) =>
    event.transactionId === datasetTransaction.transactionId &&
    event.dataset.datasetId === datasetTransaction.dataset.datasetId &&
    event.source.provider === source.provider &&
    event.source.sourceSystem === source.sourceSystem &&
    event.source.runId === source.runId
  );
}

function platformDatasetKernelLineageClosesTransaction(
  lineage: PlatformDatasetKernelLineageContract,
  activeView: PlatformDatasetKernelActiveView,
  datasetTransaction: PlatformDatasetKernelTransaction
): boolean {
  const closesDownstream = lineage.downstream.some((downstream) =>
    downstream.datasetId === activeView.dataset.datasetId
  );
  const source = datasetTransaction.source;
  const closesUpstream = lineage.upstream.some((upstream) =>
    upstream.provider === source.provider &&
    upstream.sourceId === source.sourceId &&
    upstream.runId === source.runId
  );
  return closesDownstream && closesUpstream;
}
