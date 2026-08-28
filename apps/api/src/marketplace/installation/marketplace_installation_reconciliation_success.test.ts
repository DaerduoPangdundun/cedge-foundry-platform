import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  createMemoryPlatformPersistence
} from "../../core/persistence/platform_persistence_memory.test_support.js";
import {
  loadPlatformPluginRegistry
} from "../../core/plugins/platform_plugin_registry.js";
import {
  reconcileMarketplaceInstallation,
  reconcileMarketplaceInstallationIfChanged
} from "../core/marketplace.js";
import { listPlatformDatasetKernelProjectionTestEntries } from "../../core/persistence/platform_dataset_kernel_projection_test_support.js";
import {
  installRuntimeProduct,
  reconciliationScope,
  runtimePluginCatalog,
  setInstallationDraftStatus,
  writeRuntimePluginModule
} from "./marketplace_installation_reconciliation.test_support.js";

test("activates a runtime plugin only after every governed output is published", async () => {
  const appRoot = await mkdtemp(join(tmpdir(), "marketplace-reconcile-success-"));
  const persistence = createMemoryPlatformPersistence();
  try {
    await writeRuntimePluginModule(appRoot);
    const installed = await installRuntimeProduct(appRoot, persistence);

    assert.equal(installed.installation.job?.phase, "awaiting_review");
    assert.equal(
      installed.installation.activation?.runtime.status,
      "requires_registry_activation"
    );
    assert.deepEqual(
      (await loadPlatformPluginRegistry({ appRoot })).manifest.plugins,
      []
    );

    const beforeFirstPoll = (await listPlatformDatasetKernelProjectionTestEntries(persistence)).length;
    const firstPoll = await reconcileMarketplaceInstallationIfChanged(
      appRoot,
      runtimePluginCatalog(),
      installed.installation.installationId,
      "runtime:marketplace-reconciler",
      {},
      persistence,
      reconciliationScope
    );
    const afterFirstPoll = (await listPlatformDatasetKernelProjectionTestEntries(persistence)).length;
    assert.ok(firstPoll);
    assert.ok(afterFirstPoll > beforeFirstPoll);

    const noop = await reconcileMarketplaceInstallationIfChanged(
      appRoot,
      runtimePluginCatalog(),
      installed.installation.installationId,
      "runtime:marketplace-reconciler",
      {},
      persistence,
      reconciliationScope
    );
    const afterNoop = (await listPlatformDatasetKernelProjectionTestEntries(persistence)).length;
    assert.equal(noop, undefined);
    assert.equal(afterNoop, afterFirstPoll);

    await setInstallationDraftStatus(
      appRoot,
      persistence,
      installed.installation.generatedDraftIds[0]!,
      "published"
    );
    const reconciled = await reconcileMarketplaceInstallation(
      appRoot,
      runtimePluginCatalog(),
      installed.installation.installationId,
      "reviewer",
      {},
      persistence,
      reconciliationScope
    );

    assert.equal(reconciled.installation.status, "installed");
    assert.equal(reconciled.installation.job?.phase, "completed");
    assert.equal(reconciled.installation.activation?.status, "active");
    assert.equal(reconciled.installation.activation?.runtime.status, "active");
    assert.deepEqual(
      (await loadPlatformPluginRegistry({ appRoot }))
        .manifest.plugins.map((plugin) => plugin.id),
      ["connector-pack-plugin"]
    );
  } finally {
    await rm(appRoot, { recursive: true, force: true });
  }
});
