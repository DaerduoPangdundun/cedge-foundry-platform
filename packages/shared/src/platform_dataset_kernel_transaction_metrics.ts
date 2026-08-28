import type {
  PlatformDatasetKernelRowEvent,
  PlatformDatasetKernelTransaction
} from "./platform_dataset_kernel_core.js";
import {
  platformDatasetKernelNonNegativeInteger as isNonNegativeInteger,
  platformDatasetKernelOptionalNonNegativeIntegerBlockers as optionalNonNegativeIntegerBlockers
} from "./platform_dataset_kernel_transaction_values.js";

export function platformDatasetKernelTransactionMetricsBlockers(
  input: {
    transaction: PlatformDatasetKernelTransaction;
    rowEvents: PlatformDatasetKernelRowEvent[];
  },
  options: { rowEventsRelationValid?: boolean; expectedRowEventCount?: number } = {}
): string[] {
  const rowCount = input.transaction.metrics?.rowCount;
  if (typeof rowCount !== "number") return ["transaction_row_count_missing"];
  if (!isNonNegativeInteger(rowCount)) return ["transaction_row_count_invalid"];
  return [
    ...(options.rowEventsRelationValid === false
      || rowCount === (options.expectedRowEventCount ?? input.rowEvents.length)
      ? []
      : ["transaction_row_count_mismatch"]),
    ...optionalNonNegativeIntegerBlockers(input.transaction.metrics?.fileCount, "transaction_file_count_invalid"),
    ...optionalNonNegativeIntegerBlockers(input.transaction.metrics?.byteCount, "transaction_byte_count_invalid")
  ];
}
