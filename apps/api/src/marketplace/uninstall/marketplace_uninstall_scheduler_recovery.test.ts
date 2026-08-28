import assert from "node:assert/strict";
import test from "node:test";
import {
  createMemoryPlatformPersistence
} from "../../core/persistence/platform_persistence_memory.test_support.js";
import {
  createMarketplaceService
} from "../../core/runtime/control_plane_services.js";
import {
  seedUninstallReconciliation,
  uninstallScope
} from "./marketplace_uninstall_reconciliation.test_support.js";

test("resumes a persisted uninstall in its recorded project scope", async () => {
  const persistence = createMemoryPlatformPersistence();
  await seedUninstallReconciliation(persistence, "published");
  const service = createMarketplaceService(
    "unused",
    { stores: [], products: [] },
    {},
    persistence
  );

  const responses = await service.resumeUninstalls!(
    {
      organizationId: uninstallScope.organizationId,
      spaceId: uninstallScope.spaceId
    },
    10
  );

  assert.equal(responses.length, 1);
  assert.equal(responses[0]?.installation.projectId, uninstallScope.projectId);
  assert.equal(responses[0]?.installation.status, "uninstalled");
});
