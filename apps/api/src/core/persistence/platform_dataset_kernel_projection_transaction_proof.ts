import type { PlatformDatasetKernelActiveView, PlatformDatasetKernelLineageContract, PlatformDatasetKernelSchemaGovernance, PlatformDatasetKernelTransaction } from "#shared/platform-dataset-kernel";
import type { PlatformDatasetKernelLedgerActiveViewProof, PlatformDatasetKernelLedgerLineageReference, PlatformDatasetKernelLedgerSchemaGovernanceReference, PlatformDatasetKernelLedgerTransactionProof } from "./platform_dataset_kernel_projection_model.js";
export function platformDatasetKernelLedgerTransactionProof(
  transaction: PlatformDatasetKernelTransaction
): PlatformDatasetKernelLedgerTransactionProof {
  return {
    ...(transaction.tableId ? { tableId: transaction.tableId } : {}),
    ...(transaction.recordId ? { recordId: transaction.recordId } : {}),
    transactionId: transaction.transactionId,
    dataset: transaction.dataset,
    operation: transaction.operation,
    status: transaction.status,
    committedAt: transaction.committedAt,
    source: transaction.source
  };
}

export function platformDatasetKernelLedgerActiveViewProof(
  activeView: PlatformDatasetKernelActiveView
): PlatformDatasetKernelLedgerActiveViewProof {
  return {
    ...(activeView.tableId ? { tableId: activeView.tableId } : {}),
    ...(activeView.recordId ? { recordId: activeView.recordId } : {}),
    dataset: activeView.dataset,
    viewId: activeView.viewId,
    ...(activeView.transactionId ? { transactionId: activeView.transactionId } : {}),
    ...(activeView.transactionCommittedAt ? { transactionCommittedAt: activeView.transactionCommittedAt } : {}),
    ...(activeView.coverage ? { coverage: activeView.coverage } : {}),
    ...(activeView.rowCount !== undefined ? { rowCount: activeView.rowCount } : {}),
    ...(activeView.contentDigest ? { contentDigest: activeView.contentDigest } : {}),
    ...(activeView.schemaDigest ? { schemaDigest: activeView.schemaDigest } : {}),
    generatedAt: activeView.generatedAt
  };
}

export function platformDatasetKernelLedgerSchemaGovernanceReference(
  schemaGovernance: PlatformDatasetKernelSchemaGovernance
): PlatformDatasetKernelLedgerSchemaGovernanceReference {
  return {
    ...(schemaGovernance.tableId ? { tableId: schemaGovernance.tableId } : {}),
    ...(schemaGovernance.recordId ? { recordId: schemaGovernance.recordId } : {}),
    ...(schemaGovernance.schemaDigest ? { schemaDigest: schemaGovernance.schemaDigest } : {})
  };
}

export function platformDatasetKernelLedgerLineageReference(
  lineage: PlatformDatasetKernelLineageContract
): PlatformDatasetKernelLedgerLineageReference {
  return {
    ...(lineage.tableId ? { tableId: lineage.tableId } : {}),
    ...(lineage.recordId ? { recordId: lineage.recordId } : {})
  };
}
