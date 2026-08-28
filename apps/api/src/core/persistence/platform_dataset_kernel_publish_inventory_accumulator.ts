import type {
  PlatformDatasetKernelProjectionPublishInventory,
  PlatformDatasetKernelProjectionPublishInventoryItem
} from "./platform_dataset_kernel_projection_model.js";
import { platformDatasetKernelReadPlanRepairIntentFromItem } from "./platform_dataset_kernel_read_plan_policy.js";

export interface PlatformDatasetKernelPublishInventoryAccumulator {
  add(item: PlatformDatasetKernelProjectionPublishInventoryItem): void;
  result(): PlatformDatasetKernelProjectionPublishInventory;
}

export function createPlatformDatasetKernelPublishInventoryAccumulator(
  itemLimit = 20
): PlatformDatasetKernelPublishInventoryAccumulator {
  const items: PlatformDatasetKernelProjectionPublishInventoryItem[] = [];
  const repairIntents: PlatformDatasetKernelProjectionPublishInventory["repairIntents"] = [];
  const providerCounts: PlatformDatasetKernelProjectionPublishInventory["providerCounts"] = {};
  const readPlanActionCounts: PlatformDatasetKernelProjectionPublishInventory["readPlanActionCounts"] = {};
  const readPlanFailedProofStepCounts: PlatformDatasetKernelProjectionPublishInventory["readPlanFailedProofStepCounts"] = {};
  const boundedItemLimit = Math.max(1, Math.min(500, Math.floor(Number.isFinite(itemLimit) ? itemLimit : 20)));
  let itemCount = 0;
  let readyCount = 0;
  let blockedCount = 0;
  let missingActiveViewCount = 0;

  return {
    add(item) {
      itemCount += 1;
      if (item.health === "ready") readyCount += 1;
      if (item.projectionStatus !== "ready") blockedCount += 1;
      if (item.attentionReasons.includes("active_view_missing")) missingActiveViewCount += 1;
      providerCounts[item.provider] = (providerCounts[item.provider] ?? 0) + 1;
      if (item.readPlanAction) readPlanActionCounts[item.readPlanAction] = (readPlanActionCounts[item.readPlanAction] ?? 0) + 1;
      if (item.readPlanFailedProofStep) {
        readPlanFailedProofStepCounts[item.readPlanFailedProofStep] = (readPlanFailedProofStepCounts[item.readPlanFailedProofStep] ?? 0) + 1;
      }
      const repairIntent = platformDatasetKernelReadPlanRepairIntentFromItem(item);
      if (repairIntent) repairIntents.push(repairIntent);
      if (items.length < boundedItemLimit) items.push(item);
    },
    result() {
      const attentionCount = itemCount - readyCount;
      return {
        status: itemCount ? (attentionCount ? "attention" : "ready") : "empty",
        itemCount,
        readyCount,
        attentionCount,
        blockedCount,
        missingActiveViewCount,
        repairIntentCount: repairIntents.length,
        providerCounts,
        readPlanActionCounts,
        readPlanFailedProofStepCounts,
        repairIntents,
        items
      };
    }
  };
}
