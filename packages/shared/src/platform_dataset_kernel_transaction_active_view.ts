import type {
  PlatformDatasetKernelActiveView,
  PlatformDatasetKernelTransaction
} from "./platform_dataset_kernel_core.js";
import { PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS } from "./platform_dataset_kernel_core.js";
import { platformDatasetKernelPrimitiveTableBlockers as primitiveTableBlockers } from "./platform_dataset_kernel_transaction_identity.js";
import { platformDatasetKernelSameDataset as sameDataset } from "./platform_dataset_kernel_transaction_lineage_refs.js";
import { platformDatasetKernelDatasetOptionalKeyBlockers as datasetOptionalKeyBlockers } from "./platform_dataset_kernel_transaction_relations.js";
import {
  platformDatasetKernelNonBlankString as nonBlankString,
  platformDatasetKernelNonNegativeInteger as isNonNegativeInteger,
  platformDatasetKernelOptionalNonBlankStringBlockers as optionalNonBlankStringBlockers,
  platformDatasetKernelOptionalNonNegativeIntegerBlockers as optionalNonNegativeIntegerBlockers,
  platformDatasetKernelTemporalCursorBlockers as temporalCursorBlockers,
  platformDatasetKernelValidTemporalCursor as validTemporalCursor
} from "./platform_dataset_kernel_transaction_values.js";

export function platformDatasetKernelActiveViewBlockers(
  input: {
    activeView: PlatformDatasetKernelActiveView;
    transaction: PlatformDatasetKernelTransaction;
  },
  options: { activeViewRelationValid?: boolean } = {}
): string[] {
  if (options.activeViewRelationValid === false) return ["active_view_invalid"];
  return [
    ...(sameDataset(input.transaction.dataset, input.activeView.dataset) ? [] : ["active_view_dataset_mismatch"]),
    ...platformDatasetKernelActiveViewTransactionIdBlockers(input),
    ...platformDatasetKernelActiveViewCommitBlockers(input)
  ];
}

export function platformDatasetKernelActiveViewTransactionIdBlockers(input: {
  activeView: PlatformDatasetKernelActiveView;
  transaction: PlatformDatasetKernelTransaction;
}): string[] {
  return [
    ...(nonBlankString(input.activeView.transactionId) ? [] : ["active_view_transaction_id_missing"]),
    ...(nonBlankString(input.activeView.transactionId)
      && nonBlankString(input.transaction.transactionId)
      && input.activeView.transactionId !== input.transaction.transactionId
      ? ["active_view_transaction_mismatch"]
      : [])
  ];
}

export function platformDatasetKernelActiveViewCommitBlockers(input: {
  activeView: PlatformDatasetKernelActiveView;
  transaction: PlatformDatasetKernelTransaction;
}): string[] {
  return [
    ...primitiveTableBlockers(
      input.activeView.tableId,
      PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.active_view,
      "active_view_table_id_invalid"
    ),
    ...(nonBlankString(input.activeView.recordId) ? [] : ["active_view_record_id_missing"]),
    ...(nonBlankString(input.activeView.viewId) ? [] : ["active_view_id_missing"]),
    ...(nonBlankString(input.activeView.dataset.datasetId) ? [] : ["active_view_dataset_id_missing"]),
    ...datasetOptionalKeyBlockers(input.activeView.dataset, {
      projectId: "active_view_dataset_project_id_invalid",
      resourceId: "active_view_dataset_resource_id_invalid",
      resourceType: "active_view_dataset_resource_type_invalid",
      objectTypeId: "active_view_dataset_object_type_id_invalid"
    }),
    ...temporalCursorBlockers(
      input.activeView.generatedAt,
      "active_view_generated_at_missing",
      "active_view_generated_at_invalid"
    ),
    ...activeViewTransactionCommitCursorBlockers(input),
    ...activeViewRowCountBlockers(input.activeView),
    ...(nonBlankString(input.activeView.contentDigest) ? [] : ["active_view_content_digest_missing"]),
    ...optionalNonBlankStringBlockers(input.activeView.branchName, "active_view_branch_name_invalid"),
    ...optionalNonBlankStringBlockers(input.activeView.schemaDigest, "active_view_schema_digest_invalid"),
    ...(validTemporalCursor(input.activeView.generatedAt)
      && validTemporalCursor(input.transaction.committedAt)
      && input.activeView.generatedAt < input.transaction.committedAt
      ? ["active_view_generated_before_transaction"]
      : [])
  ];
}

function activeViewRowCountBlockers(activeView: PlatformDatasetKernelActiveView): string[] {
  if (typeof activeView.rowCount !== "number") return ["active_view_row_count_missing"];
  return [
    ...(isNonNegativeInteger(activeView.rowCount) ? [] : ["active_view_row_count_invalid"]),
    ...optionalNonNegativeIntegerBlockers(activeView.fileCount, "active_view_file_count_invalid")
  ];
}

function activeViewTransactionCommitCursorBlockers(input: {
  activeView: PlatformDatasetKernelActiveView;
  transaction: PlatformDatasetKernelTransaction;
}): string[] {
  const cursorBlockers = temporalCursorBlockers(
    input.activeView.transactionCommittedAt,
    "active_view_transaction_committed_at_missing",
    "active_view_transaction_committed_at_invalid"
  );
  if (cursorBlockers.length) return cursorBlockers;
  return validTemporalCursor(input.transaction.committedAt)
    && input.activeView.transactionCommittedAt !== input.transaction.committedAt
    ? ["active_view_transaction_committed_at_mismatch"]
    : [];
}
