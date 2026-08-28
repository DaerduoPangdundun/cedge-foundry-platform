import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformDatasetKernelProjectionPublishInventoryItem } from "./platform_dataset_kernel_projection_model.js";
import {
  platformDatasetKernelProjectionPublishInventoryFromItems
} from "./platform_dataset_kernel_publish_inventory_projection.js";
import { createPlatformDatasetKernelPublishInventoryAccumulator } from "./platform_dataset_kernel_publish_inventory_accumulator.js";

describe("platform dataset kernel publish inventory projection", () => {
  it("projects read-plan counts and repair intents from publish items", () => {
    const inventory = platformDatasetKernelProjectionPublishInventoryFromItems([
      publishItem({
        health: "ready",
        readPlanAction: "serve_current_view",
        governedStatus: "ready"
      }),
      publishItem({
        health: "attention",
        readPlanAction: "repair_governance",
        readPlanFailedProofStep: "schema_governance",
        governedStatus: "schema_evidence_mismatch",
        attentionReasons: ["governed_schema_evidence_mismatch"]
      }),
      publishItem({
        health: "attention",
        readPlanAction: "refresh_materialization",
        readPlanFailedProofStep: "active_view",
        governedStatus: "missing_active_view",
        attentionReasons: ["active_view_missing"]
      })
    ]);

    assert.equal(inventory.status, "attention");
    assert.equal(inventory.readyCount, 1);
    assert.equal(inventory.attentionCount, 2);
    assert.equal(inventory.missingActiveViewCount, 1);
    assert.deepEqual(inventory.readPlanActionCounts, {
      serve_current_view: 1,
      repair_governance: 1,
      refresh_materialization: 1
    });
    assert.deepEqual(inventory.readPlanFailedProofStepCounts, {
      schema_governance: 1,
      active_view: 1
    });
    assert.deepEqual(inventory.repairIntents.map((intent) => `${intent.target}:${intent.priority}:${intent.readPlanFailedProofStep}`), [
      "governance:high:schema_governance",
      "materialization:high:active_view"
    ]);
  });

  it("keeps exact global counts while retaining only the requested item sample", () => {
    const accumulator = createPlatformDatasetKernelPublishInventoryAccumulator(20);
    for (let index = 0; index < 1_000; index += 1) {
      accumulator.add(publishItem({
        transactionId: `transaction-${index}`,
        ledgerTransactionId: `ledger-${index}`,
        health: index % 10 === 0 ? "attention" : "ready",
        attentionReasons: index % 10 === 0 ? ["active_view_missing"] : []
      }));
    }
    const inventory = accumulator.result();
    assert.equal(inventory.itemCount, 1_000);
    assert.equal(inventory.readyCount, 900);
    assert.equal(inventory.attentionCount, 100);
    assert.equal(inventory.missingActiveViewCount, 100);
    assert.equal(inventory.items.length, 20);
  });
});

function publishItem(
  overrides: Partial<PlatformDatasetKernelProjectionPublishInventoryItem>
): PlatformDatasetKernelProjectionPublishInventoryItem {
  return {
    kind: "platform_dataset_kernel_projection_publish_receipt",
    status: "published",
    health: "ready",
    provider: "global_search",
    dataset: { datasetId: "global-search" },
    transactionId: "transaction-one",
    ledgerTransactionId: "dataset-kernel:global_search:transaction-one",
    rowEventCount: 1,
    attentionReasons: [],
    projectionStatus: "ready",
    createdAt: "2026-06-24T00:00:00.000Z",
    ...overrides
  };
}
