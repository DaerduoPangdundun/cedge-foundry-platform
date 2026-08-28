import type { PlatformDatasetKernelProvider } from "./platform_dataset_kernel_core.js";
import { PLATFORM_DATASET_KERNEL_CONTRACT } from "./platform_dataset_kernel_core.js";

const PLATFORM_DATASET_KERNEL_TRANSACTION_OPERATIONS = new Set(["snapshot", "append", "update", "delete", "compact"]);
const PLATFORM_DATASET_KERNEL_TRANSACTION_STATUSES = new Set(["open", "committed", "aborted"]);
const PLATFORM_DATASET_KERNEL_ROW_OPERATIONS = new Set(["upsert", "delete"]);
const PLATFORM_DATASET_KERNEL_PROVIDER_DOMAIN = new Set<string>(PLATFORM_DATASET_KERNEL_CONTRACT.providers);

export function platformDatasetKernelProjectionProviderBlockers(provider: unknown): string[] {
  if (!nonBlankString(provider)) return ["projection_provider_missing"];
  return platformDatasetKernelKnownProviderDomain(provider) ? [] : [`projection_provider_invalid:${provider}`];
}

export function platformDatasetKernelKnownProviderDomain(
  provider: unknown
): provider is PlatformDatasetKernelProvider {
  return nonBlankString(provider) && PLATFORM_DATASET_KERNEL_PROVIDER_DOMAIN.has(provider);
}

export function platformDatasetKernelTransactionOperationBlockers(operation: unknown): string[] {
  if (!operation) return ["transaction_operation_missing"];
  return PLATFORM_DATASET_KERNEL_TRANSACTION_OPERATIONS.has(operation as string)
    ? []
    : [`transaction_operation_invalid:${operation}`];
}

export function platformDatasetKernelTransactionStatusBlockers(status: unknown): string[] {
  if (!status) return ["transaction_status_missing"];
  if (!PLATFORM_DATASET_KERNEL_TRANSACTION_STATUSES.has(status as string)) {
    return [`transaction_status_invalid:${status}`];
  }
  return status === "committed" ? [] : ["transaction_not_committed"];
}

export function platformDatasetKernelRowEventOperationBlockers(
  operation: unknown,
  eventBlockerId: string
): string[] {
  if (!operation) return [`row_event_operation_missing:${eventBlockerId}`];
  return PLATFORM_DATASET_KERNEL_ROW_OPERATIONS.has(operation as string)
    ? []
    : [`row_event_operation_invalid:${eventBlockerId}:${operation}`];
}

function nonBlankString(value: unknown): value is string {
  return typeof value === "string" && Boolean(value.trim());
}
