import {
  platformDatasetKernelTransactionProjectionPlan,
  type PlatformDatasetKernelProjectionPublishReceipt,
  type PlatformDatasetKernelTransactionProjectionReadModel
} from "#shared/platform-dataset-kernel";
import {
  appendPlatformDatasetKernelProjectionLedgerEntryAndReadActiveView,
  appendPlatformDatasetKernelProjectionLedgerEntryOnceAndReadActiveView
} from "./platform_dataset_kernel_projection_ledger.js";
import {
  platformDatasetKernelProjectionLedgerAtomicWriteOperations
} from "./platform_dataset_kernel_projection_write_operations.js";
import {
  platformDatasetKernelProjectionNonRowPrimitiveWriteOperations,
  platformDatasetKernelProjectionRowEventWriteOperation
} from "./platform_dataset_kernel_projection_primitive_writer.js";
import {
  platformDatasetKernelProjectionLedgerTransaction
} from "./platform_dataset_kernel_projection_transaction.js";
import {
  platformDatasetKernelProjectionPublishReceiptFromActiveView
} from "./platform_dataset_kernel_projection_receipt.js";
import type {
  PlatformDatasetKernelProjectionLedgerAppendResult,
  PlatformDatasetKernelProjectionLedgerOptions
} from "./platform_dataset_kernel_projection_model.js";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "./platform_persistence_service.js";

type ProjectionCommitContract = { decision?: string; blockers?: string[]; transactionId?: string; rowEventCount?: number; activeView?: { transactionId?: string }; };

export type PlatformDatasetKernelProjectionPublishOptions =
  PlatformDatasetKernelProjectionLedgerOptions;

export type PlatformDatasetKernelProjectionPublishResult =
  PlatformDatasetKernelProjectionLedgerAppendResult;

export interface PlatformDatasetKernelProjectionStageOptions
  extends PlatformDatasetKernelProjectionPublishOptions {
  batchSize?: number;
  transformOperations?: (
    operations: PlatformPersistenceWriteOperation[]
  ) => PlatformPersistenceWriteOperation[];
}

export interface PlatformDatasetKernelProjectionStageResult {
  stagedRowEventCount: number;
  batchCount: number;
  finalOperations: PlatformPersistenceWriteOperation[];
}

export function platformDatasetKernelProjectionResultWithActiveView<T extends object>(
  result: T,
  activeView: PlatformDatasetKernelProjectionPublishResult["activeView"]
): T {
  return activeView ? { ...result, activeView } : result;
}

export function platformDatasetKernelProjectionPublishWriteOperations(
  writeProjection: PlatformDatasetKernelTransactionProjectionReadModel,
  options: PlatformDatasetKernelProjectionPublishOptions = {}
): PlatformPersistenceWriteOperation[] {
  assertPlatformDatasetKernelProjectionPublishable(writeProjection);
  return platformDatasetKernelProjectionLedgerAtomicWriteOperations(writeProjection, options);
}

/**
 * Persist row-event primitives in bounded, inactive fragments. The projection
 * ledger transaction and active-view primitive are deliberately returned to
 * the caller and must be committed atomically with its authoritative source
 * rows. Until that final commit updates the projection head, governed readers
 * continue to serve the previous transaction.
 */
export async function stagePlatformDatasetKernelProjectionRowEvents(
  persistence: Pick<PlatformPersistenceService, "writeBatch">,
  writeProjection: PlatformDatasetKernelTransactionProjectionReadModel,
  options: PlatformDatasetKernelProjectionStageOptions = {}
): Promise<PlatformDatasetKernelProjectionStageResult> {
  assertPlatformDatasetKernelProjectionPublishable(writeProjection);
  const batchSize = Math.max(1, Math.min(Math.floor(options.batchSize ?? 1_000), 5_000));
  const ledgerTransaction = platformDatasetKernelProjectionLedgerTransaction(writeProjection, options);
  let batch: PlatformPersistenceWriteOperation[] = [];
  let batchCount = 0;
  let stagedRowEventCount = 0;
  const flush = async () => {
    if (!batch.length) return;
    const operations = options.transformOperations ? options.transformOperations(batch) : batch;
    await persistence.writeBatch(operations);
    stagedRowEventCount += batch.length;
    batchCount += 1;
    batch = [];
  };
  for (const rowEvent of writeProjection.rowEvents) {
    batch.push(platformDatasetKernelProjectionRowEventWriteOperation(rowEvent, ledgerTransaction, options));
    if (batch.length >= batchSize) await flush();
  }
  await flush();
  return {
    stagedRowEventCount,
    batchCount,
    finalOperations: [
      { kind: "transaction.append", transaction: ledgerTransaction },
      ...platformDatasetKernelProjectionNonRowPrimitiveWriteOperations(
        writeProjection,
        ledgerTransaction,
        options
      )
    ]
  };
}

export function platformDatasetKernelProjectionPublishResultFromActiveView(
  writeProjection: PlatformDatasetKernelTransactionProjectionReadModel,
  activeView: PlatformDatasetKernelProjectionPublishResult["activeView"],
  status: PlatformDatasetKernelProjectionPublishReceipt["status"] = "published"
): PlatformDatasetKernelProjectionPublishResult {
  assertPlatformDatasetKernelProjectionPublishable(writeProjection);
  const receipt = platformDatasetKernelProjectionPublishReceiptFromActiveView(writeProjection, activeView, status);
  return {
    ...(activeView ? { activeView } : {}),
    ...(receipt ? { receipt } : {})
  };
}

export async function publishPlatformDatasetKernelProjection(
  persistence: PlatformPersistenceService,
  writeProjection: PlatformDatasetKernelTransactionProjectionReadModel,
  options: PlatformDatasetKernelProjectionPublishOptions = {}
): Promise<PlatformDatasetKernelProjectionPublishResult> {
  assertPlatformDatasetKernelProjectionPublishable(writeProjection);
  return appendPlatformDatasetKernelProjectionLedgerEntryAndReadActiveView(persistence, writeProjection, options);
}

export async function publishPlatformDatasetKernelProjectionOnce(
  persistence: PlatformPersistenceService,
  writeProjection: PlatformDatasetKernelTransactionProjectionReadModel,
  options: PlatformDatasetKernelProjectionPublishOptions = {}
): Promise<PlatformDatasetKernelProjectionPublishResult> {
  assertPlatformDatasetKernelProjectionPublishable(writeProjection);
  return appendPlatformDatasetKernelProjectionLedgerEntryOnceAndReadActiveView(persistence, writeProjection, options);
}

function assertPlatformDatasetKernelProjectionPublishable(
  writeProjection: unknown
): asserts writeProjection is PlatformDatasetKernelTransactionProjectionReadModel {
  if (!writeProjection) {
    throw new Error("DatasetKernel projection publish blocked for projection_writer: projection_missing");
  }
  const projection = writeProjection as PlatformDatasetKernelTransactionProjectionReadModel;
  const transaction = projection.transactions[0];
  if (!transaction) {
    throw new Error(`DatasetKernel projection publish blocked for ${projection.projectionPlan.provider}: transaction_missing`);
  }
  const contract = (projection.projectionPlan as { commitContract?: ProjectionCommitContract }).commitContract;
  const contractBlockers = [
    ...(!contract ? ["commit_contract_missing"] : []),
    ...(contract?.decision !== "commit" ? [`commit_contract_decision_${contract?.decision ?? "missing"}`] : []),
    ...(contract?.blockers?.length ? ["commit_contract_blockers_present"] : []),
    ...(contract && contract.transactionId !== transaction.transactionId ? ["commit_contract_transaction_mismatch"] : []),
    ...(contract && contract.rowEventCount !== projection.rowEvents.length ? ["commit_contract_row_event_count_mismatch"] : []),
    ...(contract && contract.activeView?.transactionId !== projection.activeView.transactionId ? ["commit_contract_active_view_transaction_mismatch"] : [])
  ];
  if (contractBlockers.length) {
    const contractBlockerDetails = contract?.blockers?.length
      ? ` (${contract.blockers.join(", ")}; transaction=${transaction.transactionId}; activeView=${projection.activeView.transactionId ?? "missing"})`
      : "";
    throw new Error(
      `DatasetKernel projection publish blocked for ${projection.projectionPlan.provider}: ${contractBlockers.join(", ")}${contractBlockerDetails}`
    );
  }
  const plan = platformDatasetKernelTransactionProjectionPlan({
    provider: projection.projectionPlan.provider,
    generatedAt: projection.generatedAt,
    transaction,
    rowEvents: projection.rowEvents,
    activeView: projection.activeView,
    ...(projection.schemaGovernance ? { schemaGovernance: projection.schemaGovernance } : {}),
    lineage: projection.lineage
  });
  if (plan.status === "ready") return;
  const blockers = plan.blockers.length ? plan.blockers.join(", ") : "unknown";
  throw new Error(`DatasetKernel projection publish blocked for ${projection.projectionPlan.provider}: ${blockers}`);
}
