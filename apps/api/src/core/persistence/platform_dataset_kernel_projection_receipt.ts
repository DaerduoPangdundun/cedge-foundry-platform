import type {
  PlatformDatasetKernelActiveView,
  PlatformDatasetKernelProjectionPublishReceipt,
  PlatformDatasetKernelTransactionProjectionReadModel
} from "#shared/platform-dataset-kernel";
import type {
  PlatformDatasetKernelProjectionLedgerPayload
} from "./platform_dataset_kernel_projection_model.js";
import type {
  PlatformPersistenceTransaction
} from "./platform_persistence_primitives.js";

export function platformDatasetKernelProjectionPublishReceiptFromLedgerTransaction(
  writeProjection: PlatformDatasetKernelTransactionProjectionReadModel,
  transaction: PlatformPersistenceTransaction<PlatformDatasetKernelProjectionLedgerPayload>,
  activeView: PlatformDatasetKernelActiveView | undefined,
  status: PlatformDatasetKernelProjectionPublishReceipt["status"]
): PlatformDatasetKernelProjectionPublishReceipt {
  return platformDatasetKernelProjectionPublishReceipt({
    status,
    provider: transaction.payload.provider,
    dataset: transaction.payload.dataset,
    transactionId: writeProjection.transactions[0]?.transactionId ?? transaction.transactionId,
    ledgerTransactionId: transaction.transactionId,
    rowEventCount: transaction.payload.rowEventCount,
    activeView
  });
}

export function platformDatasetKernelProjectionPublishReceiptFromActiveView(
  writeProjection: PlatformDatasetKernelTransactionProjectionReadModel,
  activeView: PlatformDatasetKernelActiveView | undefined,
  status: PlatformDatasetKernelProjectionPublishReceipt["status"]
): PlatformDatasetKernelProjectionPublishReceipt | undefined {
  const transaction = writeProjection.transactions[0];
  if (!transaction) return undefined;
  const provider = writeProjection.projectionPlan.provider;
  return platformDatasetKernelProjectionPublishReceipt({
    status,
    provider,
    dataset: transaction.dataset,
    transactionId: transaction.transactionId,
    ledgerTransactionId: `dataset-kernel:${provider}:${transaction.transactionId}`,
    rowEventCount: writeProjection.rowEvents.length,
    activeView
  });
}

function platformDatasetKernelProjectionPublishReceipt(
  input: Omit<PlatformDatasetKernelProjectionPublishReceipt, "kind" | "activeView"> & {
    activeView?: PlatformDatasetKernelActiveView;
  }
): PlatformDatasetKernelProjectionPublishReceipt {
  return {
    kind: "platform_dataset_kernel_projection_publish_receipt",
    status: input.status,
    provider: input.provider,
    dataset: input.dataset,
    transactionId: input.transactionId,
    ledgerTransactionId: input.ledgerTransactionId,
    rowEventCount: input.rowEventCount,
    ...(input.activeView ? {
      activeView: {
        ...(input.activeView.recordId ? { recordId: input.activeView.recordId } : {}),
        viewId: input.activeView.viewId,
        ...(input.activeView.transactionId ? { transactionId: input.activeView.transactionId } : {}),
        generatedAt: input.activeView.generatedAt
      }
    } : {})
  };
}
