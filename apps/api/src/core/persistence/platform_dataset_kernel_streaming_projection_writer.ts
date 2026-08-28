import type {
  PlatformDatasetKernelStreamingTransactionProjectionReadModel
} from "#shared/platform-dataset-kernel";
import type { PlatformDatasetKernelProjectionLedgerOptions } from "./platform_dataset_kernel_projection_model.js";
import { platformDatasetKernelProjectionNonRowPrimitiveWriteOperations } from "./platform_dataset_kernel_projection_primitive_writer.js";
import { platformDatasetKernelProjectionLedgerTransaction } from "./platform_dataset_kernel_projection_transaction.js";
import type { PlatformPersistenceWriteOperation } from "./platform_persistence_service.js";

export function platformDatasetKernelStreamingProjectionPublishWriteOperations(
  projection: PlatformDatasetKernelStreamingTransactionProjectionReadModel,
  options: PlatformDatasetKernelProjectionLedgerOptions = {}
): PlatformPersistenceWriteOperation[] {
  assertStreamingProjectionPublishable(projection);
  const transaction = platformDatasetKernelProjectionLedgerTransaction(projection, options);
  return [
    { kind: "transaction.append", transaction },
    ...platformDatasetKernelProjectionNonRowPrimitiveWriteOperations(projection, transaction, options)
  ];
}

function assertStreamingProjectionPublishable(
  projection: PlatformDatasetKernelStreamingTransactionProjectionReadModel
): void {
  const transaction = projection.transactions[0];
  const contract = projection.projectionPlan.commitContract;
  const blockers = [
    ...(projection.projectionPlan.status === "ready" ? [] : projection.projectionPlan.blockers),
    ...(contract.decision === "commit" ? [] : [`commit_contract_decision_${contract.decision}`]),
    ...(transaction && contract.transactionId === transaction.transactionId
      ? []
      : ["commit_contract_transaction_mismatch"]),
    ...(contract.rowEventCount === projection.rowEventSummary.count
      ? []
      : ["commit_contract_row_event_count_mismatch"]),
    ...(contract.activeView.transactionId === projection.activeView.transactionId
      ? []
      : ["commit_contract_active_view_transaction_mismatch"]),
    ...(projection.rowEventSummary.count > 0
      && contract.rowEventRecordIdsDigest !== projection.rowEventSummary.recordIdsDigest
      ? ["commit_contract_row_event_digest_mismatch"]
      : [])
  ];
  if (!blockers.length) return;
  throw new Error(
    `DatasetKernel streaming projection publish blocked for ${projection.projectionPlan.provider}: ${blockers.join(", ")}`
  );
}
