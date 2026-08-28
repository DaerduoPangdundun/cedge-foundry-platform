import assert from "node:assert/strict";
import test from "node:test";
import {
  createMemoryPlatformPersistence
} from "../../core/persistence/platform_persistence_memory.test_support.js";
import {
  retryMarketplaceUninstall
} from "./marketplace_uninstall_failure_recovery.js";
import {
  marketplaceUninstallCleanupDraftId
} from "./marketplace_uninstall.js";
import {
  seedFailedUninstallReconciliation,
  uninstallId,
  uninstallScope
} from "./marketplace_uninstall_reconciliation.test_support.js";

test("requeues only failed uninstall resources under the published authorization", async () => {
  const persistence = createMemoryPlatformPersistence();
  await seedFailedUninstallReconciliation(persistence);

  const response = await retryMarketplaceUninstall(
    "unused",
    uninstallId,
    "project-owner",
    {},
    persistence,
    uninstallScope,
    { actor: "project-owner" }
  );

  assert.equal(response.installation.status, "uninstalling");
  assert.equal(response.installation.uninstall?.status, "creating_cleanup_drafts");
  assert.equal(response.installation.uninstall?.attempt, 2);
  assert.equal(response.installation.uninstall?.resources[0]?.status, "pending");
  assert.equal(response.installation.uninstall?.lastRetriedBy, "project-owner");
});

test("uses a fresh deterministic cleanup draft identity for each retry attempt", () => {
  assert.notEqual(
    marketplaceUninstallCleanupDraftId("installation-one", 1),
    marketplaceUninstallCleanupDraftId("installation-one", 2)
  );
  assert.equal(
    marketplaceUninstallCleanupDraftId("installation-one", 2),
    marketplaceUninstallCleanupDraftId("installation-one", 2)
  );
});
