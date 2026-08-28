import assert from "node:assert/strict";
import test from "node:test";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { reconcileMarketplaceUninstall } from "./marketplace_uninstall_reconciliation.js";
import {
  seedLegacyOntologyUninstallReconciliation,
  uninstallId,
  uninstallScope
} from "./marketplace_uninstall_reconciliation.test_support.js";

test("legacy uninstall jobs cannot create ontology cleanup drafts without persisted edit evidence", async () => {
  const persistence = createMemoryPlatformPersistence();
  await seedLegacyOntologyUninstallReconciliation(persistence);

  await assert.rejects(
    reconcileMarketplaceUninstall(
      "unused",
      uninstallId,
      "runtime:marketplace-reconciler",
      {},
      persistence,
      uninstallScope
    ),
    (error: unknown) => {
      assert.equal((error as { status?: number }).status, 403);
      assert.match((error as Error).message, /persisted ontology edit authorization evidence/);
      return true;
    }
  );
});
