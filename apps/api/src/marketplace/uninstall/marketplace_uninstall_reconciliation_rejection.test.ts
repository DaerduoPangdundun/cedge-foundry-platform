import assert from "node:assert/strict";
import test from "node:test";
import {
  createMemoryPlatformPersistence
} from "../../core/persistence/platform_persistence_memory.test_support.js";
import {
  reconcileMarketplaceUninstall
} from "./marketplace_uninstall_reconciliation.js";
import {
  seedUninstallReconciliation,
  uninstallId,
  uninstallScope
} from "./marketplace_uninstall_reconciliation.test_support.js";

test("fails closed when the uninstall authorization is rejected", async () => {
  const persistence = createMemoryPlatformPersistence();
  await seedUninstallReconciliation(persistence, "rejected");

  const response = await reconcileMarketplaceUninstall(
    "unused",
    uninstallId,
    "runtime:marketplace-reconciler",
    {},
    persistence,
    uninstallScope
  );

  assert.equal(response.installation.status, "installed");
  assert.equal(response.installation.uninstall?.status, "failed");
  assert.match(
    response.installation.uninstall?.failureReason ?? "",
    /authorization was rejected/
  );
});
