import type {
  PlatformDatasetKernelContractPrimitive
} from "#shared/platform-dataset-kernel";
import {
  listPlatformDatasetKernelActiveViewInventory
} from "./platform_dataset_kernel_active_view_reader.js";
import {
  visitAllPlatformDatasetKernelProjectionLedgerPages
} from "./platform_dataset_kernel_projection_ledger_scan.js";
import {
  PLATFORM_DATASET_KERNEL_RUNTIME_PRIMITIVES,
  type PlatformDatasetKernelPrimitiveRuntimeInventory,
  type PlatformDatasetKernelPrimitiveRuntimeInventoryQuery,
  type PlatformDatasetKernelProjectionLedgerPayload,
  type PlatformDatasetKernelProjectionPublishInventory,
  type PlatformDatasetKernelProjectionPublishInventoryItem
} from "./platform_dataset_kernel_projection_model.js";
import type { PlatformPersistenceTransaction } from "./platform_persistence_primitives.js";
import type { PlatformDatasetKernelProjectionHead } from "./platform_dataset_kernel_projection_head_persistence.js";
import { visitAllPlatformDatasetKernelProjectionHeadPages } from "./platform_dataset_kernel_projection_head_reader.js";
import { persistenceNamespace } from "./platform_persistence_helpers.js";
import {
  createPlatformDatasetKernelPublishInventoryAccumulator
} from "./platform_dataset_kernel_publish_inventory_accumulator.js";
import {
  readPlatformDatasetKernelPrimitiveCounts
} from "./platform_dataset_kernel_primitive_reader.js";
import {
  executePlatformDatasetKernelReadPlan,
  planPlatformDatasetKernelGovernedActiveViewRead,
} from "./platform_dataset_kernel_read_planner.js";
import {
  platformDatasetKernelProjectionStatusAttentionReasons,
  platformDatasetKernelReadPlanPublishAttentionReasons
} from "./platform_dataset_kernel_read_plan_policy.js";
import type { PlatformPersistenceService } from "./platform_persistence_service.js";

export type {
  PlatformDatasetKernelPrimitiveRuntimeInventory,
  PlatformDatasetKernelPrimitiveRuntimeInventoryQuery
};

export function emptyPlatformDatasetKernelGovernedPrimitiveRuntimeInventory(): PlatformDatasetKernelPrimitiveRuntimeInventory {
  return {
    primitiveCounts: Object.fromEntries(PLATFORM_DATASET_KERNEL_RUNTIME_PRIMITIVES.map((primitive) => [primitive, 0])) as
      Record<PlatformDatasetKernelContractPrimitive, number>,
    activeViewCount: 0,
    activeViews: [],
    publishInventory: createPlatformDatasetKernelPublishInventoryAccumulator().result()
  };
}

export async function readPlatformDatasetKernelGovernedPrimitiveRuntimeInventory(
  persistence: Pick<PlatformPersistenceService, "listRecords" | "listTransactions" | "datasetKernelProjectionHeads">,
  query: PlatformDatasetKernelPrimitiveRuntimeInventoryQuery = {}
): Promise<PlatformDatasetKernelPrimitiveRuntimeInventory> {
  const scope = platformDatasetKernelGovernedInventoryScope(query);
  const projectionHeads = persistence.datasetKernelProjectionHeads;
  if (
    query.publishProofMode === "projection-head" &&
    projectionHeads?.readPrimitiveCounts &&
    projectionHeads.listActiveViewInventory
  ) {
    const headQuery = {
      ...scope,
      namespace: persistenceNamespace(scope.namespace),
      limit: query.activeViewLimit ?? 20
    };
    const [primitiveCounts, activeViews, publishInventory] = await Promise.all([
      projectionHeads.readPrimitiveCounts(headQuery),
      projectionHeads.listActiveViewInventory(headQuery),
      readPlatformDatasetKernelGovernedProjectionPublishInventory(persistence, query)
    ]);
    return {
      primitiveCounts,
      activeViewCount: activeViews.length,
      activeViews,
      publishInventory
    };
  }
  const [primitiveCounts, activeViews, publishInventory] = await Promise.all([
    readPlatformDatasetKernelPrimitiveCounts(
      persistence,
      PLATFORM_DATASET_KERNEL_RUNTIME_PRIMITIVES,
      {
        ...scope,
        limit: query.primitiveLimit ?? 100
      }
    ),
    listPlatformDatasetKernelActiveViewInventory(persistence, {
      ...scope,
      limit: query.activeViewLimit ?? 20
    }),
    readPlatformDatasetKernelGovernedProjectionPublishInventory(persistence, query)
  ]);
  return {
    primitiveCounts,
    activeViewCount: activeViews.length,
    activeViews,
    publishInventory
  };
}

export async function readPlatformDatasetKernelGovernedProjectionPublishInventory(
  persistence: Pick<PlatformPersistenceService, "listRecords" | "listTransactions" | "datasetKernelProjectionHeads">,
  query: PlatformDatasetKernelPrimitiveRuntimeInventoryQuery = {}
): Promise<PlatformDatasetKernelProjectionPublishInventory> {
  const scope = platformDatasetKernelGovernedInventoryScope(query);
  const itemLimit = query.publishLimit ?? 20;
  const accumulator = createPlatformDatasetKernelPublishInventoryAccumulator(itemLimit);
  if (query.publishProofMode === "projection-head" && persistence.datasetKernelProjectionHeads) {
    const scanLimit = boundedPublishScanLimit(query.publishScanLimit ?? 100);
    const page = await persistence.datasetKernelProjectionHeads.listLatestPage({
      ...scope,
      namespace: persistenceNamespace(scope.namespace),
      limit: Math.min(scanLimit + 1, 500)
    });
    const heads = page.items.slice(0, scanLimit);
    for (const head of heads) accumulator.add(projectionHeadPublishInventoryItem(head));
    return {
      ...accumulator.result(),
      coverage: {
        proofMode: "projection-head",
        scannedItems: heads.length,
        complete: page.items.length <= scanLimit && !page.nextCursor,
        scanLimit
      }
    };
  }
  if (persistence.datasetKernelProjectionHeads) {
    await visitAllPlatformDatasetKernelProjectionHeadPages(persistence.datasetKernelProjectionHeads, {
      ...scope,
      namespace: persistenceNamespace(scope.namespace),
      limit: Math.min(itemLimit, 100)
    }, async (heads) => {
      for (let offset = 0; offset < heads.length; offset += 8) {
        const items = await Promise.all(
          heads.slice(offset, offset + 8).map((head) => governedPublishInventoryItem(persistence, scope, head))
        );
        for (const item of items) accumulator.add(item);
      }
    });
  } else {
    await visitAllPlatformDatasetKernelProjectionLedgerPages(persistence, {
      ...scope,
      limit: Math.min(itemLimit, 50)
    }, async (page) => {
      for (const entry of page) {
        accumulator.add(await governedPublishInventoryItem(
          persistence,
          scope,
          projectionHeadFromLedgerEntry(entry)
        ));
      }
    });
  }
  const result = accumulator.result();
  return {
    ...result,
    coverage: {
      proofMode: "governed-active-view",
      scannedItems: result.itemCount,
      complete: true
    }
  };
}

function projectionHeadPublishInventoryItem(
  head: PlatformDatasetKernelProjectionHead
): PlatformDatasetKernelProjectionPublishInventoryItem {
  const attentionReasons = platformDatasetKernelProjectionStatusAttentionReasons(head.projectionStatus);
  return {
    kind: "platform_dataset_kernel_projection_publish_receipt",
    status: "published",
    health: attentionReasons.length ? "attention" : "ready",
    attentionReasons,
    provider: head.provider,
    dataset: head.dataset,
    transactionId: head.datasetTransactionId,
    ledgerTransactionId: head.ledgerTransactionId,
    rowEventCount: head.rowEventCount,
    projectionStatus: head.projectionStatus,
    createdAt: head.createdAt,
    ...(head.createdBy ? { createdBy: head.createdBy } : {})
  };
}

function boundedPublishScanLimit(value: number): number {
  return Math.max(1, Math.min(Number.isFinite(value) ? Math.floor(value) : 100, 499));
}

async function governedPublishInventoryItem(
  persistence: Pick<PlatformPersistenceService, "listRecords" | "listTransactions">,
  scope: ReturnType<typeof platformDatasetKernelGovernedInventoryScope>,
  head: PlatformDatasetKernelProjectionHead
): Promise<PlatformDatasetKernelProjectionPublishInventoryItem> {
  const readPlan = planPlatformDatasetKernelGovernedActiveViewRead(head.dataset, {
    ...scope,
    transactionId: head.datasetTransactionId
  });
  const readResult = await executePlatformDatasetKernelReadPlan(persistence, readPlan);
  const governedRead = readResult.read;
  const attentionReasons = platformDatasetKernelReadPlanPublishAttentionReasons(
    governedRead.status,
    head.projectionStatus
  );
  return {
      kind: "platform_dataset_kernel_projection_publish_receipt",
      status: "published",
      health: attentionReasons.length ? "attention" : "ready",
      governedStatus: governedRead.status,
      readPlanAction: readResult.recommendedAction,
      ...(readResult.failedProofStep ? { readPlanFailedProofStep: readResult.failedProofStep } : {}),
      attentionReasons,
      provider: head.provider,
      dataset: head.dataset,
      transactionId: head.datasetTransactionId,
      ledgerTransactionId: head.ledgerTransactionId,
      rowEventCount: head.rowEventCount,
      projectionStatus: head.projectionStatus,
      createdAt: head.createdAt,
      ...(head.createdBy ? { createdBy: head.createdBy } : {}),
      ...(governedRead.activeView ? {
        activeView: {
          ...(governedRead.activeView.recordId ? { recordId: governedRead.activeView.recordId } : {}),
          viewId: governedRead.activeView.viewId,
          ...(governedRead.activeView.transactionId ? { transactionId: governedRead.activeView.transactionId } : {}),
          generatedAt: governedRead.activeView.generatedAt
        }
      } : {})
  };
}

function projectionHeadFromLedgerEntry(
  entry: PlatformPersistenceTransaction<PlatformDatasetKernelProjectionLedgerPayload>
): PlatformDatasetKernelProjectionHead {
  return {
    dataset: entry.payload.dataset,
    datasetTransactionId: entry.payload.transaction.transactionId,
    ledgerTransactionId: entry.transactionId,
    transactionSeq: entry.transactionSeq ?? 0,
    provider: entry.payload.provider,
    rowEventCount: entry.payload.rowEventCount,
    projectionStatus: entry.payload.projectionStatus,
    createdAt: entry.createdAt,
    ...(entry.createdBy ? { createdBy: entry.createdBy } : {})
  };
}

function platformDatasetKernelGovernedInventoryScope(
  query: PlatformDatasetKernelPrimitiveRuntimeInventoryQuery
): Pick<PlatformDatasetKernelPrimitiveRuntimeInventoryQuery, "namespace" | "organizationId" | "spaceId"> {
  return {
    ...(query.namespace ? { namespace: query.namespace } : {}),
    ...(query.organizationId ? { organizationId: query.organizationId } : {}),
    ...(query.spaceId ? { spaceId: query.spaceId } : {})
  };
}
