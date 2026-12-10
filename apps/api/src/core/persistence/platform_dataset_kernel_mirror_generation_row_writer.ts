import type { DataConnectionMirroredDatasetRowEventRecord } from "#shared/data-connection";
import { platformDatasetKernelRowEventFromDataConnectionMirror } from "#shared/platform-dataset-kernel";
import { platformDatasetKernelStreamingProjectionRowEventWriteOperation } from "./platform_dataset_kernel_projection_primitive_writer.js";

/** Keep source-event conversion and physical primitive encoding at the persistence boundary. */
export function platformDatasetKernelMirrorGenerationRowEventWriteOperation(
  event: DataConnectionMirroredDatasetRowEventRecord,
  context: Parameters<typeof platformDatasetKernelStreamingProjectionRowEventWriteOperation>[1],
  options: Parameters<typeof platformDatasetKernelStreamingProjectionRowEventWriteOperation>[2]
) {
  return platformDatasetKernelStreamingProjectionRowEventWriteOperation(
    platformDatasetKernelRowEventFromDataConnectionMirror(event, undefined, context.transactionId), context, options
  );
}
