import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  PLATFORM_DATASET_KERNEL_REPAIR_REVIEW_LIFECYCLE_RECORD_TYPE
} from "../core/persistence/platform_dataset_kernel_repair_review_lifecycle.js";
import {
  PLATFORM_DATASET_KERNEL_REPAIR_REVIEW_EXTERNAL_REFERENCE_RECORD_TYPE
} from "../core/persistence/platform_dataset_kernel_repair_review_external_reference.js";
import {
  PLATFORM_DATASET_KERNEL_REPAIR_DISPATCH_RECEIPT_RECORD_TYPE
} from "../core/persistence/platform_dataset_kernel_repair_receipt.js";
import { createMemoryPlatformPersistence } from "../core/persistence/platform_persistence_memory.test_support.js";
import {
  DATASET_KERNEL_REPAIR_REVIEW_ID,
  type JsonObject,
  decidedExternalReviewReferenceRecord,
  manualReviewReceiptRecord,
  withDatasetKernelRepairReviewApi
} from "./persistence_dataset_kernel_repair_review_test_support.js";

describe("DatasetKernel repair review lifecycle routes", () => {
  it("records tenant-scoped review lifecycle actions for known manual-review work", async () => {
    const persistence = createMemoryPlatformPersistence();
    await persistence.upsertRecord(manualReviewReceiptRecord());

    await withDatasetKernelRepairReviewApi(persistence, async ({ request }) => {
      const routingResponse = await request(
        "/api/runtime/persistence/dataset-kernel?namespace=foundry-platform&repairReceiptLimit=5"
      );
      const initialBacklog = (routingResponse.body.repairReceiptInventory as JsonObject).reviewBacklog as JsonObject;
      const initialRoutingDecision = initialBacklog.routingDecision as JsonObject;
      const initialStorageStatus =
        (routingResponse.body.repairReceiptInventory as JsonObject).storageKernelStatus as JsonObject;

      assert.equal(routingResponse.status, 200);
      assert.equal(initialRoutingDecision.status, "route_high_priority_storage_review");
      assert.equal(initialRoutingDecision.controlAction, "claim_storage_review");
      assert.deepEqual(initialRoutingDecision.nextReviewIds, [DATASET_KERNEL_REPAIR_REVIEW_ID]);
      assert.deepEqual(initialStorageStatus, {
        kind: "platform_dataset_kernel_repair_storage_kernel_status",
        namespace: "foundry-platform",
        area: "dataset-kernel",
        receiptRecordType: PLATFORM_DATASET_KERNEL_REPAIR_DISPATCH_RECEIPT_RECORD_TYPE,
        lifecycleRecordType: PLATFORM_DATASET_KERNEL_REPAIR_REVIEW_LIFECYCLE_RECORD_TYPE,
        externalReferenceRecordType: PLATFORM_DATASET_KERNEL_REPAIR_REVIEW_EXTERNAL_REFERENCE_RECORD_TYPE,
        routingStatus: "route_high_priority_storage_review",
        routingOwner: "storage",
        controlAction: "claim_storage_review",
        nextReviewCount: 1,
        manualReviewCount: 1,
        manualReviewProofStepCounts: { schema_governance: 1 },
        lifecycleRecordCount: 0,
        lifecycleStatusCounts: {},
        lifecycleRoutingStatusCounts: {},
        lifecycleRoutingOwnerCounts: {},
        lifecycleControlActionCounts: {},
        externalReferenceCount: 0,
        externalReferenceSystemCounts: {},
        externalReferenceStatusCounts: {}
      });

      const missingReviewResponse = await request("/api/runtime/persistence/dataset-kernel/repairs/reviews/lifecycle", {
        method: "POST",
        body: {
          namespace: "foundry-platform",
          reviewId: "dataset-kernel-review:missing",
          action: "claim"
        }
      });

      assert.equal(missingReviewResponse.status, 404);
      assert.equal(missingReviewResponse.body.error, "DatasetKernel repair review id is not present in the manual-review docket");

      const response = await request("/api/runtime/persistence/dataset-kernel/repairs/reviews/lifecycle", {
        method: "POST",
        body: {
          namespace: "foundry-platform",
          reviewId: DATASET_KERNEL_REPAIR_REVIEW_ID,
          action: "claim",
          reason: "reviewing schema governance"
        }
      });
      const lifecycleRecord = response.body.lifecycleRecord as JsonObject;
      const transitionPolicy = response.body.transitionPolicy as JsonObject;
      const repairReceiptInventory = response.body.repairReceiptInventory as JsonObject;
      const lifecycleInventory = repairReceiptInventory.reviewLifecycleInventory as JsonObject;
      const lifecycleStates = lifecycleInventory.states as JsonObject[];
      const storageStatus = repairReceiptInventory.storageKernelStatus as JsonObject;
      const lifecycleRecords = await persistence.listRecords({
        namespace: "foundry-platform",
        area: "dataset-kernel",
        recordType: PLATFORM_DATASET_KERNEL_REPAIR_REVIEW_LIFECYCLE_RECORD_TYPE,
        organizationId: "org-admin",
        spaceId: "space-admin",
        limit: 10
      });

      assert.equal(response.status, 202);
      assert.equal(response.body.kind, "platform_dataset_kernel_repair_review_lifecycle_result");
      assert.deepEqual(response.body.tenant, { organizationId: "org-admin", spaceId: "space-admin" });
      assert.deepEqual(transitionPolicy, {
        kind: "platform_dataset_kernel_repair_review_lifecycle_transition_policy",
        reviewId: DATASET_KERNEL_REPAIR_REVIEW_ID,
        action: "claim",
        allowed: true,
        routingStatus: "route_high_priority_storage_review",
        routingOwner: "storage",
        controlAction: "claim_storage_review"
      });
      assert.equal(lifecycleRecord.action, "claim");
      assert.equal(lifecycleRecord.actor, "admin");
      assert.equal(lifecycleRecord.reason, "reviewing schema governance");
      assert.deepEqual([lifecycleRecord.routingStatus, lifecycleRecord.routingOwner, lifecycleRecord.controlAction], ["route_high_priority_storage_review", "storage", "claim_storage_review"]);
      assert.equal(lifecycleInventory.recordCount, 1);
      assert.deepEqual(lifecycleInventory.claimedReviewIds, [DATASET_KERNEL_REPAIR_REVIEW_ID]);
      assert.deepEqual(lifecycleInventory.openReviewIds, [DATASET_KERNEL_REPAIR_REVIEW_ID]);
      assert.deepEqual(lifecycleInventory.statusCounts, { claimed: 1 });
      assert.deepEqual([lifecycleStates[0]?.routingStatus, lifecycleStates[0]?.routingOwner, lifecycleStates[0]?.controlAction], ["route_high_priority_storage_review", "storage", "claim_storage_review"]);
      assert.deepEqual(lifecycleInventory.controlActionCounts, { claim_storage_review: 1 });
      assert.equal(storageStatus.controlAction, "monitor_claimed_review");
      assert.equal(storageStatus.lifecycleRecordCount, 1);
      assert.deepEqual(storageStatus.manualReviewProofStepCounts, { schema_governance: 1 });
      assert.deepEqual([storageStatus.lifecycleStatusCounts, storageStatus.lifecycleControlActionCounts], [{ claimed: 1 }, { claim_storage_review: 1 }]);
      assert.equal(lifecycleRecords.length, 1);
      assert.equal((lifecycleRecords[0]?.payload as JsonObject).action, "claim");
      assert.equal((lifecycleRecords[0]?.payload as JsonObject).routingStatus, "route_high_priority_storage_review");

      const inventoryResponse = await request(
        "/api/runtime/persistence/dataset-kernel?namespace=foundry-platform&repairReceiptLimit=5"
      );
      const inventory = inventoryResponse.body.repairReceiptInventory as JsonObject;
      const persistedLifecycleInventory = inventory.reviewLifecycleInventory as JsonObject;
      const monitorDecision = (inventory.reviewBacklog as JsonObject).routingDecision as JsonObject;

      assert.equal(inventoryResponse.status, 200);
      assert.deepEqual(persistedLifecycleInventory.claimedReviewIds, [DATASET_KERNEL_REPAIR_REVIEW_ID]);
      assert.equal(monitorDecision.controlAction, "monitor_claimed_review");

      await persistence.upsertRecord(decidedExternalReviewReferenceRecord());
      const reconcileResponse = await request(
        "/api/runtime/persistence/dataset-kernel?namespace=foundry-platform&repairReceiptLimit=5"
      );
      const reconcileInventory = reconcileResponse.body.repairReceiptInventory as JsonObject;
      const reconcileBacklog = reconcileInventory.reviewBacklog as JsonObject;
      const reconcileDecision = reconcileBacklog.routingDecision as JsonObject;
      const reconcileStorageStatus = reconcileInventory.storageKernelStatus as JsonObject;

      assert.equal(reconcileDecision.controlAction, "reconcile_external_owner");
      assert.deepEqual(reconcileDecision.nextReviewIds, [DATASET_KERNEL_REPAIR_REVIEW_ID]);
      assert.deepEqual([reconcileStorageStatus.externalReferenceSystemCounts, reconcileStorageStatus.externalReferenceStatusCounts], [{ data_connection: 1 }, { approved: 1 }]);
    });
  });

  it("records external review ownership through the repair review route", async () => {
    const persistence = createMemoryPlatformPersistence();
    await persistence.upsertRecord(manualReviewReceiptRecord());

    await withDatasetKernelRepairReviewApi(persistence, async ({ request }) => {
      const missingReviewResponse = await request("/api/runtime/persistence/dataset-kernel/repairs/reviews/external-reference", {
        method: "POST",
        body: {
          namespace: "foundry-platform",
          reviewId: "dataset-kernel-review:missing",
          externalSystem: "data_connection",
          externalReferenceKind: "mirror_schema_review",
          externalReferenceId: "mirror-schema-review-route",
          externalStatus: "pending",
          evidence: ["route contract pending external owner"]
        }
      });

      assert.equal(missingReviewResponse.status, 404);
      assert.equal(missingReviewResponse.body.error, "DatasetKernel repair review id is not present in the manual-review docket");

      const unsupportedStatusResponse = await request("/api/runtime/persistence/dataset-kernel/repairs/reviews/external-reference", {
        method: "POST",
        body: {
          namespace: "foundry-platform",
          reviewId: DATASET_KERNEL_REPAIR_REVIEW_ID,
          externalSystem: "data_connection",
          externalReferenceKind: "mirror_schema_review",
          externalReferenceId: "mirror-schema-review-route",
          externalStatus: "pendng",
          evidence: ["route contract pending external owner"]
        }
      });

      assert.equal(unsupportedStatusResponse.status, 400);
      assert.equal(unsupportedStatusResponse.body.error, "invalid request body");

      const emptyEvidenceResponse = await request("/api/runtime/persistence/dataset-kernel/repairs/reviews/external-reference", {
        method: "POST",
        body: {
          namespace: "foundry-platform",
          reviewId: DATASET_KERNEL_REPAIR_REVIEW_ID,
          externalSystem: "data_connection",
          externalReferenceKind: "mirror_schema_review",
          externalReferenceId: "mirror-schema-review-route",
          externalStatus: "pending",
          evidence: []
        }
      });

      assert.equal(emptyEvidenceResponse.status, 400);
      assert.equal(emptyEvidenceResponse.body.error, "evidence must be a non-empty array of strings");

      const response = await request("/api/runtime/persistence/dataset-kernel/repairs/reviews/external-reference", {
        method: "POST",
        body: {
          namespace: "foundry-platform",
          reviewId: DATASET_KERNEL_REPAIR_REVIEW_ID,
          externalSystem: "data_connection",
          externalReferenceKind: "mirror_schema_review",
          externalReferenceId: "mirror-schema-review-route",
          externalStatus: "pending",
          evidence: ["route contract pending external owner"]
        }
      });
      const externalReferenceRecord = response.body.externalReferenceRecord as JsonObject;
      const repairReceiptInventory = response.body.repairReceiptInventory as JsonObject;
      const externalReferenceInventory = repairReceiptInventory.reviewExternalReferenceInventory as JsonObject;
      const backlog = repairReceiptInventory.reviewBacklog as JsonObject;
      const routingDecision = backlog.routingDecision as JsonObject;
      const storageStatus = repairReceiptInventory.storageKernelStatus as JsonObject;
      const records = await persistence.listRecords({
        namespace: "foundry-platform",
        area: "dataset-kernel",
        recordType: PLATFORM_DATASET_KERNEL_REPAIR_REVIEW_EXTERNAL_REFERENCE_RECORD_TYPE,
        organizationId: "org-admin",
        spaceId: "space-admin",
        limit: 10
      });

      assert.equal(response.status, 202);
      assert.equal(response.body.kind, "platform_dataset_kernel_repair_review_external_reference_result");
      assert.deepEqual(response.body.tenant, { organizationId: "org-admin", spaceId: "space-admin" });
      assert.equal(externalReferenceRecord.reviewId, DATASET_KERNEL_REPAIR_REVIEW_ID);
      assert.equal(externalReferenceRecord.externalStatus, "pending");
      assert.deepEqual(externalReferenceRecord.evidence, ["route contract pending external owner"]);
      assert.equal(externalReferenceInventory.referenceCount, 1);
      assert.deepEqual(externalReferenceInventory.externalSystemCounts, { data_connection: 1 });
      assert.deepEqual(externalReferenceInventory.externalStatusCounts, { pending: 1 });
      assert.equal(routingDecision.controlAction, "wait_for_external_owner");
      assert.deepEqual(routingDecision.nextReviewIds, [DATASET_KERNEL_REPAIR_REVIEW_ID]);
      assert.deepEqual([storageStatus.externalReferenceSystemCounts, storageStatus.externalReferenceStatusCounts], [{ data_connection: 1 }, { pending: 1 }]);
      assert.equal(records.length, 1);
      assert.equal((records[0]?.payload as JsonObject).externalReferenceId, "mirror-schema-review-route");
    });
  });
});
