import type { PlatformDatasetKernelProjectionPublishInventoryItem, PlatformDatasetKernelReadPlanAction, PlatformDatasetKernelReadPlanProofStep, PlatformDatasetKernelReadPlanRepairIntent, PlatformDatasetKernelReadPlanRepairTarget } from "./platform_dataset_kernel_projection_model.js";
import type { PlatformDatasetKernelGovernedActiveViewReadStatus } from "./platform_dataset_kernel_governed_read_status.js";

export function platformDatasetKernelReadPlanRecommendedAction(
  status: PlatformDatasetKernelGovernedActiveViewReadStatus
): PlatformDatasetKernelReadPlanAction {
  if (status === "ready") return "serve_current_view";
  if (status === "missing_active_view" || status === "missing_dataset_transaction" || status === "missing_row_events" || status === "row_event_count_mismatch") {
    return "refresh_materialization";
  }
  if (status === "missing_projection_ledger" || status === "projection_ledger_mismatch") {
    return "inspect_ledger";
  }
  if (platformDatasetKernelReadPlanGovernanceRepairStatus(status)) {
    return "repair_governance";
  }
  return "repair_projection";
}

export function platformDatasetKernelReadPlanAttentionReasons(
  status: PlatformDatasetKernelGovernedActiveViewReadStatus
): string[] {
  if (status === "ready") return [];
  if (status === "missing_active_view") return ["active_view_missing"];
  return [`governed_${status}`];
}

export function platformDatasetKernelReadPlanPublishAttentionReasons(status: PlatformDatasetKernelGovernedActiveViewReadStatus, projectionStatus: PlatformDatasetKernelProjectionPublishInventoryItem["projectionStatus"]): string[] {
  return [...platformDatasetKernelProjectionStatusAttentionReasons(projectionStatus), ...platformDatasetKernelReadPlanAttentionReasons(status)];
}

export function platformDatasetKernelReadPlanFailedProofStep(
  status: PlatformDatasetKernelGovernedActiveViewReadStatus
): PlatformDatasetKernelReadPlanProofStep | undefined {
  if (status === "ready") return undefined;
  if (status === "missing_active_view" || status === "active_view_identity_mismatch") return "active_view";
  if (status.startsWith("dataset_transaction_") || status === "missing_dataset_transaction") {
    return "dataset_transaction";
  }
  if (status === "missing_projection_ledger" || status === "projection_ledger_mismatch") return "projection_ledger";
  if (status.startsWith("schema_") || status === "missing_schema_governance" || status === "schema_governance_identity_mismatch") {
    return "schema_governance";
  }
  if (status === "missing_lineage_contract" || status.startsWith("lineage_contract_")) return "lineage_contract";
  if (status.startsWith("row_event_") || status === "missing_row_events") return "row_event";
  return "current_view";
}

export function platformDatasetKernelReadPlanRepairIntentFromItem(
  item: PlatformDatasetKernelProjectionPublishInventoryItem
): PlatformDatasetKernelReadPlanRepairIntent | undefined {
  if (!item.readPlanAction || item.readPlanAction === "serve_current_view") return undefined;
  return {
    kind: "platform_dataset_kernel_read_plan_repair_intent",
    action: item.readPlanAction,
    target: platformDatasetKernelReadPlanRepairTarget(item.readPlanAction),
    priority: platformDatasetKernelReadPlanRepairPriority(item.readPlanAction),
    provider: item.provider,
    dataset: item.dataset,
    transactionId: item.transactionId,
    ledgerTransactionId: item.ledgerTransactionId,
    ...(item.governedStatus ? { governedStatus: item.governedStatus } : {}),
    ...(item.readPlanFailedProofStep ? { readPlanFailedProofStep: item.readPlanFailedProofStep } : {}),
    attentionReasons: item.attentionReasons
  };
}

function platformDatasetKernelReadPlanGovernanceRepairStatus(
  status: PlatformDatasetKernelGovernedActiveViewReadStatus
): boolean {
  return (
    status === "missing_schema_governance" ||
    status === "schema_governance_identity_mismatch" ||
    status === "missing_lineage_contract" ||
    status === "lineage_contract_identity_mismatch" ||
    status.startsWith("schema_") ||
    status === "lineage_contract_mismatch"
  );
}

function platformDatasetKernelReadPlanRepairTarget(
  action: Exclude<PlatformDatasetKernelReadPlanAction, "serve_current_view">
): PlatformDatasetKernelReadPlanRepairTarget {
  if (action === "refresh_materialization") return "materialization";
  if (action === "repair_governance") return "governance";
  if (action === "inspect_ledger") return "ledger";
  return "projection";
}

function platformDatasetKernelReadPlanRepairPriority(
  action: Exclude<PlatformDatasetKernelReadPlanAction, "serve_current_view">
): PlatformDatasetKernelReadPlanRepairIntent["priority"] {
  return action === "refresh_materialization" || action === "repair_governance" ? "high" : "normal";
}

/** Projection-head health is distinct from governed proof status. */
export function platformDatasetKernelProjectionStatusAttentionReasons(
  projectionStatus: PlatformDatasetKernelProjectionPublishInventoryItem["projectionStatus"]
): string[] {
  return projectionStatus === "ready" ? [] : ["projection_not_ready"];
}
