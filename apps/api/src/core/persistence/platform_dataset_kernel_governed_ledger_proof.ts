import type {
  PlatformDatasetKernelActiveView,
  PlatformDatasetKernelDatasetRef,
  PlatformDatasetKernelProvider,
  PlatformDatasetKernelTransaction
} from "#shared/platform-dataset-kernel";
import type {
  PlatformDatasetKernelGovernedActiveViewReadStatus
} from "./platform_dataset_kernel_governed_read_status.js";
import type {
  PlatformDatasetKernelLedgerActiveViewProof,
  PlatformDatasetKernelLedgerTransactionProof,
  PlatformDatasetKernelProjectionLedgerPayload
} from "./platform_dataset_kernel_projection_model.js";

export function platformDatasetKernelGovernedLedgerProofStatus(input: {
  activeView: PlatformDatasetKernelActiveView;
  dataset: Pick<PlatformDatasetKernelDatasetRef, "datasetId">;
  datasetTransaction: PlatformDatasetKernelTransaction;
  ledgerEntry: { payload: PlatformDatasetKernelProjectionLedgerPayload } | undefined;
  provider: PlatformDatasetKernelProvider;
}): Extract<
  PlatformDatasetKernelGovernedActiveViewReadStatus,
  | "missing_projection_ledger"
  | "projection_ledger_mismatch"
> | undefined {
  if (!input.ledgerEntry) return "missing_projection_ledger";
  if (!platformDatasetKernelProjectionLedgerMatchesPrimitives(input.ledgerEntry.payload, {
    activeView: input.activeView,
    dataset: input.dataset,
    datasetTransaction: input.datasetTransaction,
    provider: input.provider
  })) {
    return "projection_ledger_mismatch";
  }
  return undefined;
}

function platformDatasetKernelProjectionLedgerMatchesPrimitives(
  payload: {
    provider: PlatformDatasetKernelProvider;
    dataset: Pick<PlatformDatasetKernelDatasetRef, "datasetId">;
    transaction: Pick<PlatformDatasetKernelLedgerTransactionProof, "transactionId">;
    activeView: Pick<PlatformDatasetKernelLedgerActiveViewProof, "dataset" | "transactionId">;
  },
  primitives: {
    activeView: PlatformDatasetKernelActiveView;
    dataset: Pick<PlatformDatasetKernelDatasetRef, "datasetId">;
    datasetTransaction: PlatformDatasetKernelTransaction;
    provider: PlatformDatasetKernelProvider;
  }
): boolean {
  return payload.provider === primitives.provider &&
    payload.dataset.datasetId === primitives.dataset.datasetId &&
    payload.transaction.transactionId === primitives.datasetTransaction.transactionId &&
    payload.activeView.dataset.datasetId === primitives.activeView.dataset.datasetId &&
    payload.activeView.transactionId === primitives.activeView.transactionId;
}
