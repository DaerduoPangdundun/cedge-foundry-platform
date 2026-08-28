import type {
  PlatformDatasetKernelProvider,
  PlatformDatasetKernelTransaction
} from "./platform_dataset_kernel_core.js";
import {
  platformDatasetKernelKnownProviderDomain as knownProvider
} from "./platform_dataset_kernel_transaction_domains.js";
import { platformDatasetKernelSourceOptionalKeyBlockers as sourceOptionalKeyBlockers } from "./platform_dataset_kernel_transaction_relations.js";
import { platformDatasetKernelNonBlankString as nonBlankString } from "./platform_dataset_kernel_transaction_values.js";

export function platformDatasetKernelTransactionSourceBlockers(
  input: { provider: PlatformDatasetKernelProvider; transaction: PlatformDatasetKernelTransaction }
): string[] {
  return [
    ...(nonBlankString(input.transaction.actor) ? [] : ["transaction_actor_missing"]),
    ...(nonBlankString(input.transaction.source.provider) ? [] : ["transaction_source_provider_missing"]),
    ...(knownProvider(input.provider)
      && nonBlankString(input.transaction.source.provider)
      && input.transaction.source.provider !== input.provider
      ? ["transaction_provider_mismatch"]
      : []),
    ...(nonBlankString(input.transaction.source.sourceSystem) ? [] : ["transaction_source_system_missing"]),
    ...(nonBlankString(input.transaction.source.sourceId) ? [] : ["transaction_source_id_missing"]),
    ...(nonBlankString(input.transaction.source.runId) ? [] : ["transaction_source_run_id_missing"]),
    ...sourceOptionalKeyBlockers(
      input.transaction.source,
      "transaction_source_instance_id_invalid",
      "transaction_source_mirror_id_invalid"
    )
  ];
}
