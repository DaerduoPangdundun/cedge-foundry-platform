import type {
  PlatformDatasetKernelActiveView,
  PlatformDatasetKernelTransaction
} from "./platform_dataset_kernel_core.js";
import {
  platformDatasetKernelTemporalCursorBlockers as temporalCursorBlockers,
  platformDatasetKernelValidTemporalCursor as validTemporalCursor
} from "./platform_dataset_kernel_transaction_values.js";

export function platformDatasetKernelTransactionTimeBlockers(input: {
  transaction: PlatformDatasetKernelTransaction;
}): string[] {
  return [
    ...temporalCursorBlockers(
      input.transaction.committedAt,
      "transaction_committed_at_missing",
      "transaction_committed_at_invalid"
    ),
    ...temporalCursorBlockers(
      input.transaction.createdAt,
      "transaction_created_at_missing",
      "transaction_created_at_invalid"
    ),
    ...(validTemporalCursor(input.transaction.createdAt)
      && validTemporalCursor(input.transaction.committedAt)
      && input.transaction.createdAt > input.transaction.committedAt
      ? ["transaction_created_after_commit"]
      : [])
  ];
}

export function platformDatasetKernelProjectionPlanTimeBlockers(
  input: {
    activeView: PlatformDatasetKernelActiveView;
    generatedAt: string;
  },
  options: { activeViewRelationValid?: boolean } = {}
): string[] {
  return [
    ...temporalCursorBlockers(
      input.generatedAt,
      "projection_plan_generated_at_missing",
      "projection_plan_generated_at_invalid"
    ),
    ...(options.activeViewRelationValid === false
      ? []
      : validTemporalCursor(input.generatedAt)
      && validTemporalCursor(input.activeView.generatedAt)
      && input.generatedAt < input.activeView.generatedAt
      ? ["projection_plan_generated_before_active_view"]
      : [])
  ];
}

export function platformDatasetKernelProjectionPlanGeneratedAtBlockers(generatedAt: string): string[] {
  return temporalCursorBlockers(
    generatedAt,
    "projection_plan_generated_at_missing",
    "projection_plan_generated_at_invalid"
  );
}
