import type {
  PlatformDatasetKernelProvider,
  PlatformDatasetKernelTransaction
} from "#shared/platform-dataset-kernel";
import {
  listPlatformDatasetKernelProjectionLedgerEntries
} from "./platform_dataset_kernel_projection_ledger_reader.js";
import type {
  PlatformDatasetKernelPrimitiveRecordQuery,
  PlatformDatasetKernelProjectionLedgerPayload
} from "./platform_dataset_kernel_projection_model.js";
import type { PlatformPersistenceService } from "./platform_persistence_service.js";

export interface PlatformDatasetKernelGovernedLedgerRead {
  ledgerTransactionId: string;
  ledgerEntry?: { payload: PlatformDatasetKernelProjectionLedgerPayload };
}

export async function readDatasetKernelGovernedLedgerEntry(
  persistence: Partial<Pick<PlatformPersistenceService, "listTransactions">>,
  provider: PlatformDatasetKernelProvider,
  datasetTransaction: Pick<PlatformDatasetKernelTransaction, "transactionId">,
  query: Omit<PlatformDatasetKernelPrimitiveRecordQuery, "provider" | "datasetId">
): Promise<PlatformDatasetKernelGovernedLedgerRead> {
  const ledgerTransactionId = platformDatasetKernelGovernedLedgerTransactionId(provider, datasetTransaction);
  const ledgerEntry = (await listPlatformDatasetKernelProjectionLedgerEntries(persistence, {
    namespace: query.namespace,
    ...(query.organizationId ? { organizationId: query.organizationId } : {}),
    ...(query.spaceId ? { spaceId: query.spaceId } : {}),
    transactionId: ledgerTransactionId,
    limit: 1
  }))[0];
  return {
    ledgerTransactionId,
    ...(ledgerEntry ? { ledgerEntry } : {})
  };
}

function platformDatasetKernelGovernedLedgerTransactionId(
  provider: PlatformDatasetKernelProvider,
  datasetTransaction: Pick<PlatformDatasetKernelTransaction, "transactionId">
): string {
  return `dataset-kernel:${provider}:${datasetTransaction.transactionId}`;
}
