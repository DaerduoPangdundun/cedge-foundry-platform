import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  createMemoryPlatformPersistence
} from "../../core/persistence/platform_persistence_memory.test_support.js";
import {
  reconcileMarketplaceInstallation
} from "../core/marketplace.js";
import {
  installRuntimeProduct,
  reconciliationScope,
  runtimePluginCatalog,
  setInstallationDraftStatus
} from "./marketplace_installation_reconciliation.test_support.js";

test("fails an installation when a governed output is rejected", async () => {
  const appRoot = await mkdtemp(join(tmpdir(), "marketplace-reconcile-rejected-"));
  const persistence = createMemoryPlatformPersistence();
  try {
    const installed = await installRuntimeProduct(appRoot, persistence);
    await setInstallationDraftStatus(
      appRoot,
      persistence,
      installed.installation.generatedDraftIds[0]!,
      "rejected"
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

    assert.equal(reconciled.installation.status, "failed");
    assert.equal(reconciled.installation.job?.phase, "failed");
    assert.equal(reconciled.installation.activation?.status, "failed");
    assert.match(
      reconciled.installation.failureReason ?? "",
      /draft review was rejected/
    );
  } finally {
    await rm(appRoot, { recursive: true, force: true });
  }
});

test("fails closed when post-review runtime activation cannot load the plugin", async () => {
  const appRoot = await mkdtemp(join(tmpdir(), "marketplace-reconcile-plugin-failure-"));
  const persistence = createMemoryPlatformPersistence();
  try {
    const installed = await installRuntimeProduct(appRoot, persistence);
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

    assert.equal(reconciled.installation.status, "failed");
    assert.equal(
      reconciled.installation.activation?.runtime.status,
      "failed_registry_activation"
    );
    assert.ok(reconciled.installation.failureReason);
  } finally {
    await rm(appRoot, { recursive: true, force: true });
  }
});
