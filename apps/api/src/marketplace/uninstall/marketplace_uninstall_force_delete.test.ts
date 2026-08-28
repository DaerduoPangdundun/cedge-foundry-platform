import assert from "node:assert/strict";
import test from "node:test";
import {
  createMemoryPlatformPersistence
} from "../../core/persistence/platform_persistence_memory.test_support.js";
import {
  forceDeleteMarketplaceUninstall
} from "./marketplace_uninstall_failure_recovery.js";
import {
  seedFailedUninstallReconciliation,
  uninstallId,
  uninstallScope
} from "./marketplace_uninstall_reconciliation.test_support.js";

test("force deletes a failed installation while retaining undeleted resources", async () => {
  const persistence = createMemoryPlatformPersistence();
  await seedFailedUninstallReconciliation(persistence);

  const response = await forceDeleteMarketplaceUninstall(
    "unused",
    uninstallId,
    "platform-admin",
    "Cleanup cannot be completed by the target ontology.",
    {},
    persistence,
    uninstallScope,
    { actor: "platform-admin" }
  );

  assert.equal(response.installation.status, "uninstalled");
  assert.equal(response.installation.uninstall?.status, "completed");
  assert.equal(response.installation.uninstall?.forced, true);
  assert.equal(response.installation.uninstall?.forcedBy, "platform-admin");
  assert.equal(response.installation.uninstall?.resources[0]?.status, "retained");
  assert.match(
    response.installation.uninstall?.resources[0]?.reason ?? "",
    /Retained after force delete/
  );
});
