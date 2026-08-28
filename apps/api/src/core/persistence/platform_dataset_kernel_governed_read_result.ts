import type {
  PlatformDatasetKernelActiveView,
  PlatformDatasetKernelDatasetRef,
  PlatformDatasetKernelLineageContract,
  PlatformDatasetKernelProvider,
  PlatformDatasetKernelRowEvent,
  PlatformDatasetKernelSchemaGovernance,
  PlatformDatasetKernelTransaction
} from "#shared/platform-dataset-kernel";
import type {
  PlatformDatasetKernelGovernedActiveViewReadStatus
} from "./platform_dataset_kernel_governed_read_status.js";

export interface PlatformDatasetKernelGovernedActiveViewRead {
  kind: "platform_dataset_kernel_governed_active_view_read";
  status: PlatformDatasetKernelGovernedActiveViewReadStatus;
  dataset: Pick<PlatformDatasetKernelDatasetRef, "datasetId">;
  generatedAt: string;
  activeView?: PlatformDatasetKernelActiveView;
  datasetTransaction?: PlatformDatasetKernelTransaction;
  ledgerTransactionId?: string;
  provider?: PlatformDatasetKernelProvider;
  schemaGovernance?: PlatformDatasetKernelSchemaGovernance;
  lineage?: PlatformDatasetKernelLineageContract;
  rowEvents?: PlatformDatasetKernelRowEvent[];
}

export function platformDatasetKernelGovernedActiveViewReadResult(
  status: PlatformDatasetKernelGovernedActiveViewReadStatus,
  dataset: Pick<PlatformDatasetKernelDatasetRef, "datasetId">,
  generatedAt: string,
  read: Omit<PlatformDatasetKernelGovernedActiveViewRead, "kind" | "status" | "dataset" | "generatedAt"> = {}
): PlatformDatasetKernelGovernedActiveViewRead {
  return {
    kind: "platform_dataset_kernel_governed_active_view_read",
    status,
    dataset,
    generatedAt,
    ...read
  };
}
