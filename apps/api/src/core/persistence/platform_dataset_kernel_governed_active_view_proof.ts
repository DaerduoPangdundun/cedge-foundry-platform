import type {
  PlatformDatasetKernelActiveView,
  PlatformDatasetKernelDatasetRef
} from "#shared/platform-dataset-kernel";
import {
  PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS
} from "#shared/platform-dataset-kernel";
import type {
  PlatformDatasetKernelGovernedActiveViewReadStatus
} from "./platform_dataset_kernel_governed_read_status.js";

export function platformDatasetKernelGovernedActiveViewProofStatus(input: {
  activeView: PlatformDatasetKernelActiveView;
  dataset: Pick<PlatformDatasetKernelDatasetRef, "datasetId">;
}): Extract<
  PlatformDatasetKernelGovernedActiveViewReadStatus,
  | "active_view_identity_mismatch"
  | "missing_dataset_transaction"
> | undefined {
  if (!input.activeView.transactionId) return "missing_dataset_transaction";
  if (!platformDatasetKernelActiveViewHasPrimitiveIdentity(input.activeView, input.dataset)) {
    return "active_view_identity_mismatch";
  }
  return undefined;
}

function platformDatasetKernelActiveViewHasPrimitiveIdentity(
  activeView: PlatformDatasetKernelActiveView,
  dataset: Pick<PlatformDatasetKernelDatasetRef, "datasetId">
): boolean {
  return activeView.tableId === PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.active_view &&
    Boolean(activeView.recordId?.trim()) &&
    Boolean(activeView.viewId?.trim()) &&
    activeView.dataset.datasetId === dataset.datasetId;
}
