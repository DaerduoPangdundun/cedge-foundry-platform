import { platformDatasetKernelLedgerTransactionProof, platformDatasetKernelLedgerActiveViewProof, platformDatasetKernelLedgerSchemaGovernanceReference, platformDatasetKernelLedgerLineageReference } from "./platform_dataset_kernel_projection_transaction_proof.js";
import type { PlatformDatasetKernelTransactionOperation, PlatformDatasetKernelTransactionProjectionReadModel, PlatformDatasetKernelStreamingTransactionProjectionReadModel } from "#shared/platform-dataset-kernel";
import type { PlatformDatasetKernelProjectionLedgerOptions, PlatformDatasetKernelProjectionLedgerPayload } from "./platform_dataset_kernel_projection_model.js";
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
