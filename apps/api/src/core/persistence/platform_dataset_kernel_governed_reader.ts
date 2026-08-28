import type {
  PlatformDatasetKernelDatasetRef,
  PlatformDatasetKernelLineageContract,
  PlatformDatasetKernelSchemaGovernance
} from "#shared/platform-dataset-kernel";
import {
  readDatasetKernelGovernedActiveView
} from "./platform_dataset_kernel_governed_active_view_reads.js";
import {
  readDatasetKernelGovernedLedgerEntry
} from "./platform_dataset_kernel_governed_ledger_reads.js";
import {
  platformDatasetKernelGovernedActiveViewProofStatus,
  platformDatasetKernelGovernedCurrentViewProofStatus,
  platformDatasetKernelGovernedGovernanceProofStatus,
  platformDatasetKernelGovernedLedgerProofStatus,
  platformDatasetKernelGovernedRowEventProofStatus,
  platformDatasetKernelGovernedTransactionProofStatus
} from "./platform_dataset_kernel_governed_proof_checks.js";
import type {
  PlatformDatasetKernelPrimitiveRecordQuery
} from "./platform_dataset_kernel_projection_model.js";
import {
  readDatasetKernelDatasetTransaction,
  readDatasetKernelLineageContract,
  readDatasetKernelRowEvents,
  readDatasetKernelSchemaGovernance
} from "./platform_dataset_kernel_governed_primitive_reads.js";
import {
  platformDatasetKernelGovernedActiveViewReadResult as governedActiveViewRead
} from "./platform_dataset_kernel_governed_read_result.js";
import type {
  PlatformDatasetKernelGovernedActiveViewRead
} from "./platform_dataset_kernel_governed_read_result.js";
import type { PlatformPersistenceService } from "./platform_persistence_service.js";

export type {
  PlatformDatasetKernelGovernedActiveViewReadStatus
} from "./platform_dataset_kernel_governed_read_status.js";
export type {
  PlatformDatasetKernelGovernedActiveViewRead
} from "./platform_dataset_kernel_governed_read_result.js";

export async function readPlatformDatasetKernelGovernedDatasetActiveView(
  persistence: Partial<Pick<PlatformPersistenceService, "listRecords" | "listTransactions" | "dataConnectionMirrorDataset">>,
  dataset: Pick<PlatformDatasetKernelDatasetRef, "datasetId">,
  query: Omit<PlatformDatasetKernelPrimitiveRecordQuery, "datasetId"> = {}
): Promise<PlatformDatasetKernelGovernedActiveViewRead> {
  const generatedAt = new Date().toISOString();
  const activeView = await readDatasetKernelGovernedActiveView(persistence, dataset, query);
  if (!activeView) return governedActiveViewRead("missing_active_view", dataset, generatedAt);
  const activeViewProofStatus = platformDatasetKernelGovernedActiveViewProofStatus({ activeView, dataset });
  if (activeViewProofStatus) {
    return governedActiveViewRead(activeViewProofStatus, dataset, generatedAt, { activeView });
  }

  const datasetTransaction = await readDatasetKernelDatasetTransaction(persistence, dataset, {
    ...query,
    transactionId: activeView.transactionId
  });
  if (!datasetTransaction) {
    return governedActiveViewRead("missing_dataset_transaction", dataset, generatedAt, { activeView });
  }

  const provider = datasetTransaction.source.provider;
  const ledgerRead = await readDatasetKernelGovernedLedgerEntry(persistence, provider, datasetTransaction, query);
  const ledgerTransactionId = ledgerRead.ledgerTransactionId;
  const transactionProofStatus = platformDatasetKernelGovernedTransactionProofStatus({
    dataset,
    datasetTransaction
  });
  if (transactionProofStatus) {
    return governedActiveViewRead(transactionProofStatus, dataset, generatedAt, {
      activeView,
      datasetTransaction,
      provider,
      ledgerTransactionId
    });
  }
  const ledgerProofStatus = platformDatasetKernelGovernedLedgerProofStatus({
    activeView,
    dataset,
    datasetTransaction,
    ledgerEntry: ledgerRead.ledgerEntry,
    provider
  });
  if (ledgerProofStatus) {
    return governedActiveViewRead(ledgerProofStatus, dataset, generatedAt, {
      activeView,
      datasetTransaction,
      provider,
      ledgerTransactionId
    });
  }
  const governedLedgerEntry = ledgerRead.ledgerEntry!;

  const schemaGovernance = await readDatasetKernelSchemaGovernance(
    persistence,
    governedLedgerEntry.payload.schemaGovernance
      ?? governedLedgerEntry.payload.writeProjection?.schemaGovernance,
    query
  );
  const lineage = await readDatasetKernelLineageContract(persistence, governedLedgerEntry.payload.lineage, query);
  const governanceProofStatus = platformDatasetKernelGovernedGovernanceProofStatus({
    lineage,
    schemaGovernance
  });
  if (governanceProofStatus) {
    return governedActiveViewRead(governanceProofStatus, dataset, generatedAt, {
      activeView,
      datasetTransaction,
      provider,
      ledgerTransactionId,
      ...(governanceProofStatus !== "missing_schema_governance" && schemaGovernance ? { schemaGovernance } : {}),
      ...(governanceProofStatus === "lineage_contract_identity_mismatch" && lineage ? { lineage } : {})
    });
  }
  const governedSchemaGovernance = schemaGovernance as PlatformDatasetKernelSchemaGovernance;
  const governedLineage = lineage as PlatformDatasetKernelLineageContract;
  const rowEvents = await readDatasetKernelRowEvents(
    persistence,
    dataset,
    provider,
    governedLedgerEntry.payload.rowEventCount,
    {
      ...query,
      transactionId: datasetTransaction.transactionId
    }
  );
  const rowEventProofStatus = platformDatasetKernelGovernedRowEventProofStatus({
    datasetTransaction,
    expectedCount: governedLedgerEntry.payload.rowEventCount,
    rowEvents,
    schemaGovernance: governedSchemaGovernance
  });
  if (rowEventProofStatus) {
    return governedActiveViewRead(rowEventProofStatus, dataset, generatedAt, {
      activeView,
      datasetTransaction,
      provider,
      ledgerTransactionId,
      schemaGovernance: governedSchemaGovernance,
      lineage: governedLineage,
      ...(rowEventProofStatus === "missing_row_events" ? {} : { rowEvents })
    });
  }
  const currentViewProofStatus = platformDatasetKernelGovernedCurrentViewProofStatus({
    activeView,
    datasetTransaction,
    ledgerActiveView: governedLedgerEntry.payload.activeView,
    lineage: governedLineage,
    rowEvents,
    schemaGovernance: governedSchemaGovernance
  });
  if (currentViewProofStatus) {
    return governedActiveViewRead(currentViewProofStatus, dataset, generatedAt, {
      activeView,
      datasetTransaction,
      provider,
      ledgerTransactionId,
      schemaGovernance: governedSchemaGovernance,
      lineage: governedLineage,
      rowEvents
    });
  }

  return governedActiveViewRead("ready", dataset, generatedAt, {
    activeView,
    datasetTransaction,
    provider,
    ledgerTransactionId,
    schemaGovernance: governedSchemaGovernance,
    lineage: governedLineage,
    rowEvents
  });
}
