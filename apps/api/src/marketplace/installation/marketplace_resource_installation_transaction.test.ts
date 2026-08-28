import assert from "node:assert/strict";
import test from "node:test";
import type { MarketplaceInstallation } from "#shared/marketplace";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { writeMarketplaceResourceInstallationTransaction } from "./marketplace_resource_installation_transaction.js";

const tenant = { organizationId: "org-transaction", spaceId: "space-transaction" };

test("recovers a committed Marketplace transaction when its write acknowledgement is lost", async () => {
  const persistence = createMemoryPlatformPersistence();
  const writeBatch = persistence.writeBatch.bind(persistence);
  let droppedAcknowledgement = false;
  persistence.writeBatch = async (operations) => {
    await writeBatch(operations);
    if (
      !droppedAcknowledgement
      && operations.some((operation) => operation.kind === "transaction.append")
    ) {
      droppedAcknowledgement = true;
      throw new Error("simulated lost commit acknowledgement");
    }
  };

  const result = await writeMarketplaceResourceInstallationTransaction({
    installations: [installation()],
    persistence,
    namespace: "marketplace-transaction-test",
    tenant,
    lockKey: "marketplace-transaction-test-lock"
  });

  assert.equal(droppedAcknowledgement, true);
  assert.equal(result.publishReceipt.status, "already_published");
  assert.equal(result.activeView.transactionId, result.writeProjection.activeView.transactionId);
  assert.equal((await persistence.experience!.listMarketplaceInstallations(
    "marketplace-transaction-test",
    10,
    { ...tenant, projectId: "project-transaction" }
  )).length, 1);
});

function installation(): MarketplaceInstallation {
  return {
    installationId: "installation-transaction",
    productId: "product-transaction",
    productName: "Transaction product",
    version: "1.0.0",
    projectId: "project-transaction",
    projectName: "Transaction project",
    status: "installed",
    installedAt: "2026-08-13T00:00:00.000Z",
    completedAt: "2026-08-13T00:00:00.000Z",
    installedBy: "installer",
    inputValues: {},
    generatedDraftIds: []
  };
}
