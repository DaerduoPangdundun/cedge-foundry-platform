import type {
  PlatformDatasetKernelActiveView,
  PlatformDatasetKernelProjectionPublishReceipt,
  PlatformDatasetKernelTransactionProjectionReadModel
} from "#shared/platform-dataset-kernel";
import type { PlatformObjectStorageKernelMetadata } from "#shared/objects";
import type { PlatformObjectIndexSnapshot } from "./platform_object_index_persistence.js";

export interface PlatformObjectIndexWriteResult {
  snapshot: PlatformObjectIndexSnapshot;
  writeProjection: PlatformDatasetKernelTransactionProjectionReadModel;
  publishReceipt: PlatformDatasetKernelProjectionPublishReceipt;
  activeView: PlatformDatasetKernelActiveView;
}

export interface PlatformObjectIndexDatasetKernelRead {
  activeView?: PlatformDatasetKernelActiveView;
  kernelRead?: PlatformObjectStorageKernelMetadata["kernelRead"];
}
