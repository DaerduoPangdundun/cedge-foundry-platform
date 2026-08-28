import type {
  PlatformDatasetKernelContractPrimitive
} from "#shared/platform-dataset-kernel";
import {
  listPlatformDatasetKernelActiveViewInventory
} from "./platform_dataset_kernel_active_view_reader.js";
import {
  readPlatformDatasetKernelPrimitiveCounts
} from "./platform_dataset_kernel_primitive_reader.js";
import {
  visitAllPlatformDatasetKernelProjectionLedgerPages
} from "./platform_dataset_kernel_projection_ledger_scan.js";
import {
  PLATFORM_DATASET_KERNEL_RUNTIME_PRIMITIVES,
  type PlatformDatasetKernelLedgerActiveViewProof,
  type PlatformDatasetKernelPrimitiveRuntimeInventory,
  type PlatformDatasetKernelPrimitiveRuntimeInventoryQuery,
  type PlatformDatasetKernelProjectionLedgerPayload,
  type PlatformDatasetKernelProjectionLedgerQuery,
  type PlatformDatasetKernelProjectionPublishInventory,
  type PlatformDatasetKernelProjectionPublishInventoryItem
} from "./platform_dataset_kernel_projection_model.js";
import type {
  PlatformPersistenceTransaction
} from "./platform_persistence_primitives.js";
import type { PlatformPersistenceService } from "./platform_persistence_service.js";
import {
  createPlatformDatasetKernelPublishInventoryAccumulator
} from "./platform_dataset_kernel_publish_inventory_accumulator.js";

export function emptyPlatformDatasetKernelPrimitiveRuntimeInventory(): PlatformDatasetKernelPrimitiveRuntimeInventory {
  return {
    primitiveCounts: Object.fromEntries(PLATFORM_DATASET_KERNEL_RUNTIME_PRIMITIVES.map((primitive) => [primitive, 0])) as
      Record<PlatformDatasetKernelContractPrimitive, number>,
    activeViewCount: 0,
    activeViews: [],
    publishInventory: emptyPlatformDatasetKernelProjectionPublishInventory()
  };
}

export function emptyPlatformDatasetKernelProjectionPublishInventory(): PlatformDatasetKernelProjectionPublishInventory {
  return {
    status: "empty",
    itemCount: 0,
    readyCount: 0,
    attentionCount: 0,
    blockedCount: 0,
    missingActiveViewCount: 0,
    repairIntentCount: 0,
    providerCounts: {},
    readPlanActionCounts: {},
    readPlanFailedProofStepCounts: {},
    repairIntents: [],
    items: []
  };
}

export async function readPlatformDatasetKernelPrimitiveRuntimeInventory(
  persistence: Pick<PlatformPersistenceService, "listRecords" | "listTransactions">,
  query: PlatformDatasetKernelPrimitiveRuntimeInventoryQuery = {}
): Promise<PlatformDatasetKernelPrimitiveRuntimeInventory> {
  const scope = {
    namespace: query.namespace,
    ...(query.organizationId ? { organizationId: query.organizationId } : {}),
    ...(query.spaceId ? { spaceId: query.spaceId } : {})
  };
  const [primitiveCounts, activeViews, publishInventory] = await Promise.all([
    readPlatformDatasetKernelPrimitiveCounts(persistence, PLATFORM_DATASET_KERNEL_RUNTIME_PRIMITIVES, {
      ...scope,
      limit: query.primitiveLimit ?? 100
    }),
    listPlatformDatasetKernelActiveViewInventory(persistence, {
      ...scope,
      limit: query.activeViewLimit ?? 20
    }),
    readPlatformDatasetKernelProjectionPublishInventory(persistence, {
      ...scope,
      limit: query.publishLimit ?? 20
    })
  ]);
  return {
    primitiveCounts,
    activeViewCount: activeViews.length,
    activeViews,
    publishInventory
  };
}

export async function readPlatformDatasetKernelProjectionPublishInventory(
  persistence: Pick<PlatformPersistenceService, "listTransactions">,
  query: PlatformDatasetKernelProjectionLedgerQuery = {}
): Promise<PlatformDatasetKernelProjectionPublishInventory> {
  const itemLimit = query.limit ?? 20;
  const accumulator = createPlatformDatasetKernelPublishInventoryAccumulator(itemLimit);
  await visitAllPlatformDatasetKernelProjectionLedgerPages(persistence, {
    ...query,
    limit: Math.min(itemLimit, 100)
  }, (page) => {
    for (const entry of page) accumulator.add(platformDatasetKernelProjectionPublishInventoryItem(entry));
  });
  return accumulator.result();
}

function platformDatasetKernelProjectionPublishInventoryItem(
  entry: PlatformPersistenceTransaction<PlatformDatasetKernelProjectionLedgerPayload>
): PlatformDatasetKernelProjectionPublishInventoryItem {
  const activeView = entry.payload.activeView;
  const attentionReasons = [
    ...(entry.payload.projectionStatus === "ready" ? [] : ["projection_not_ready"]),
    ...(activeView ? [] : ["active_view_missing"]),
    ...platformDatasetKernelActiveViewTransactionMismatch(activeView, entry.payload)
  ];
  return {
    kind: "platform_dataset_kernel_projection_publish_receipt",
    status: "published",
    health: attentionReasons.length ? "attention" : "ready",
    attentionReasons,
    provider: entry.payload.provider,
    dataset: entry.payload.dataset,
    transactionId: entry.payload.transaction.transactionId,
    ledgerTransactionId: entry.transactionId,
    rowEventCount: entry.payload.rowEventCount,
    projectionStatus: entry.payload.projectionStatus,
    createdAt: entry.createdAt,
    ...(entry.createdBy ? { createdBy: entry.createdBy } : {}),
    ...(activeView ? {
      activeView: {
        ...(activeView.recordId ? { recordId: activeView.recordId } : {}),
        viewId: activeView.viewId,
        ...(activeView.transactionId ? { transactionId: activeView.transactionId } : {}),
        generatedAt: activeView.generatedAt
      }
    } : {})
  };
}

function platformDatasetKernelActiveViewTransactionMismatch(
  activeView: PlatformDatasetKernelLedgerActiveViewProof | undefined,
  payload: PlatformDatasetKernelProjectionLedgerPayload
): string[] {
  return activeView?.transactionId && activeView.transactionId !== payload.transaction.transactionId
    ? ["active_view_transaction_mismatch"]
    : [];
}
