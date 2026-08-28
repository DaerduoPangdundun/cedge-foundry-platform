import type {
  PlatformDatasetKernelTransactionProjectionReadModel
} from "#shared/platform-dataset-kernel";
import {
  commitPlatformDatasetKernelProjectionWriteBatch,
  type PlatformDatasetKernelProjectionCommitOptions
} from "./platform_dataset_kernel_commit_gateway.js";
import {
  listPlatformDatasetKernelActiveViewRecords
} from "./platform_dataset_kernel_active_view_reader.js";
import {
  listPlatformDatasetKernelPrimitiveRecords
} from "./platform_dataset_kernel_primitive_reader.js";
import {
  listPlatformDatasetKernelProjectionLedgerEntries
} from "./platform_dataset_kernel_projection_ledger_reader.js";

export function appendPlatformDatasetKernelProjectionTestEntry(
  persistence: Parameters<typeof commitPlatformDatasetKernelProjectionWriteBatch>[0],
  writeProjection: PlatformDatasetKernelTransactionProjectionReadModel,
  options: PlatformDatasetKernelProjectionCommitOptions = {}
): ReturnType<typeof commitPlatformDatasetKernelProjectionWriteBatch> {
  return commitPlatformDatasetKernelProjectionWriteBatch(persistence, [], writeProjection, options);
}

export function listPlatformDatasetKernelActiveViewTestRecords(
  ...args: Parameters<typeof listPlatformDatasetKernelActiveViewRecords>
): ReturnType<typeof listPlatformDatasetKernelActiveViewRecords> {
  return listPlatformDatasetKernelActiveViewRecords(...args);
}

export function listPlatformDatasetKernelPrimitiveTestRecords(
  ...args: Parameters<typeof listPlatformDatasetKernelPrimitiveRecords>
): ReturnType<typeof listPlatformDatasetKernelPrimitiveRecords> {
  return listPlatformDatasetKernelPrimitiveRecords(...args);
}

export function listPlatformDatasetKernelProjectionTestEntries(
  ...args: Parameters<typeof listPlatformDatasetKernelProjectionLedgerEntries>
): ReturnType<typeof listPlatformDatasetKernelProjectionLedgerEntries> {
  return listPlatformDatasetKernelProjectionLedgerEntries(...args);
}
