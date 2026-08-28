import type {
  PlatformDatasetKernelActiveView,
  PlatformDatasetKernelLineageContract,
  PlatformDatasetKernelSchemaGovernance,
  PlatformDatasetKernelTransaction,
  PlatformDatasetKernelTransactionOperation,
  PlatformDatasetKernelTransactionProjectionReadModel,
  PlatformDatasetKernelStreamingTransactionProjectionReadModel
} from "#shared/platform-dataset-kernel";
import type {
  PlatformDatasetKernelLedgerActiveViewProof,
  PlatformDatasetKernelLedgerLineageReference,
  PlatformDatasetKernelLedgerSchemaGovernanceReference,
  PlatformDatasetKernelLedgerTransactionProof,
  PlatformDatasetKernelProjectionLedgerOptions,
  PlatformDatasetKernelProjectionLedgerPayload
} from "./platform_dataset_kernel_projection_model.js";
import {
  PLATFORM_DATASET_KERNEL_PROJECTION_AREA,
  PLATFORM_DATASET_KERNEL_PROJECTION_STREAM
} from "./platform_dataset_kernel_projection_model.js";
import {
  persistenceNamespace
} from "./platform_persistence_helpers.js";
import type {
  PlatformPersistenceTransaction,
  PlatformPersistenceTransactionType
} from "./platform_persistence_primitives.js";

export function platformDatasetKernelProjectionLedgerTransaction(
  writeProjection: PlatformDatasetKernelTransactionProjectionReadModel | PlatformDatasetKernelStreamingTransactionProjectionReadModel,
  options: PlatformDatasetKernelProjectionLedgerOptions = {}
): PlatformPersistenceTransaction<PlatformDatasetKernelProjectionLedgerPayload> {
  assertPlatformDatasetKernelProjectionReady(writeProjection);
  const transaction = writeProjection.transactions[0];
  if (!transaction) {
    throw new Error(`DatasetKernel projection blocked for ${writeProjection.projectionPlan.provider}: transaction_missing`);
  }
  const provider = writeProjection.projectionPlan.provider;
  const createdAt = platformDatasetKernelProjectionLedgerCreatedAt(writeProjection, options);
  return {
    namespace: persistenceNamespace(options.namespace),
    area: PLATFORM_DATASET_KERNEL_PROJECTION_AREA,
    stream: PLATFORM_DATASET_KERNEL_PROJECTION_STREAM,
    ...(options.organizationId ? { organizationId: options.organizationId } : {}),
    ...(options.spaceId ? { spaceId: options.spaceId } : {}),
    transactionId: `dataset-kernel:${provider}:${transaction.transactionId}`,
    transactionType: persistenceTransactionTypeFromDatasetKernelOperation(transaction.operation),
    subjectId: `${provider}:${transaction.dataset.datasetId}`,
    createdAt,
    createdBy: options.actor ?? transaction.actor ?? transaction.source.sourceSystem,
    payload: {
      kind: "platform_dataset_kernel_write_projection_ledger_entry",
      provider,
      projectionStatus: writeProjection.projectionPlan.status,
      blockers: writeProjection.projectionPlan.blockers,
      dataset: transaction.dataset,
      transaction: platformDatasetKernelLedgerTransactionProof(transaction),
      activeView: platformDatasetKernelLedgerActiveViewProof(writeProjection.activeView),
      lineage: platformDatasetKernelLedgerLineageReference(writeProjection.lineage),
      ...(writeProjection.schemaGovernance ? {
        schemaGovernance: platformDatasetKernelLedgerSchemaGovernanceReference(writeProjection.schemaGovernance)
      } : {}),
      rowEventCount: "rowEvents" in writeProjection
        ? writeProjection.rowEvents.length
        : writeProjection.rowEventSummary.count,
      commitContract: writeProjection.projectionPlan.commitContract
    }
  };
}

function platformDatasetKernelLedgerTransactionProof(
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

function platformDatasetKernelLedgerActiveViewProof(
  activeView: PlatformDatasetKernelActiveView
): PlatformDatasetKernelLedgerActiveViewProof {
  return {
    ...(activeView.tableId ? { tableId: activeView.tableId } : {}),
    ...(activeView.recordId ? { recordId: activeView.recordId } : {}),
    dataset: activeView.dataset,
    viewId: activeView.viewId,
    ...(activeView.transactionId ? { transactionId: activeView.transactionId } : {}),
    ...(activeView.transactionCommittedAt ? { transactionCommittedAt: activeView.transactionCommittedAt } : {}),
    ...(activeView.rowCount !== undefined ? { rowCount: activeView.rowCount } : {}),
    ...(activeView.contentDigest ? { contentDigest: activeView.contentDigest } : {}),
    ...(activeView.schemaDigest ? { schemaDigest: activeView.schemaDigest } : {}),
    generatedAt: activeView.generatedAt
  };
}

function platformDatasetKernelLedgerSchemaGovernanceReference(
  schemaGovernance: PlatformDatasetKernelSchemaGovernance
): PlatformDatasetKernelLedgerSchemaGovernanceReference {
  return {
    ...(schemaGovernance.tableId ? { tableId: schemaGovernance.tableId } : {}),
    ...(schemaGovernance.recordId ? { recordId: schemaGovernance.recordId } : {}),
    ...(schemaGovernance.schemaDigest ? { schemaDigest: schemaGovernance.schemaDigest } : {})
  };
}

function platformDatasetKernelLedgerLineageReference(
  lineage: PlatformDatasetKernelLineageContract
): PlatformDatasetKernelLedgerLineageReference {
  return {
    ...(lineage.tableId ? { tableId: lineage.tableId } : {}),
    ...(lineage.recordId ? { recordId: lineage.recordId } : {})
  };
}

function platformDatasetKernelProjectionLedgerCreatedAt(
  writeProjection: PlatformDatasetKernelTransactionProjectionReadModel | PlatformDatasetKernelStreamingTransactionProjectionReadModel,
  options: PlatformDatasetKernelProjectionLedgerOptions
): string {
  return options.createdAt ?? writeProjection.transactions[0]?.committedAt ?? writeProjection.generatedAt;
}

function assertPlatformDatasetKernelProjectionReady(
  writeProjection: PlatformDatasetKernelTransactionProjectionReadModel | PlatformDatasetKernelStreamingTransactionProjectionReadModel
): void {
  if (writeProjection.projectionPlan.status === "ready") return;
  const blockers = writeProjection.projectionPlan.blockers.length
    ? writeProjection.projectionPlan.blockers.join(", ")
    : "unknown";
  throw new Error(`DatasetKernel projection blocked for ${writeProjection.projectionPlan.provider}: ${blockers}`);
}

function persistenceTransactionTypeFromDatasetKernelOperation(
  operation: PlatformDatasetKernelTransactionOperation
): PlatformPersistenceTransactionType {
  switch (operation) {
    case "snapshot":
      return "SNAPSHOT";
    case "append":
      return "APPEND";
    case "update":
      return "UPDATE";
    case "delete":
      return "DELETE";
    case "compact":
      return "SNAPSHOT";
  }
}
