import type {
  PlatformDatasetKernelProjectionPublishInventory,
  PlatformDatasetKernelProjectionPublishInventoryItem
} from "./platform_dataset_kernel_projection_model.js";
import {
  createPlatformDatasetKernelPublishInventoryAccumulator
} from "./platform_dataset_kernel_publish_inventory_accumulator.js";

export function platformDatasetKernelProjectionPublishInventoryFromItems(
  items: PlatformDatasetKernelProjectionPublishInventoryItem[],
  options: { itemLimit?: number } = {}
): PlatformDatasetKernelProjectionPublishInventory {
  const accumulator = createPlatformDatasetKernelPublishInventoryAccumulator(options.itemLimit ?? (items.length || 20));
  for (const item of items) accumulator.add(item);
  return accumulator.result();
}
