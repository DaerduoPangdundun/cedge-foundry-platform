import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { MarketplaceInstallation, MarketplaceProduct } from "#shared/marketplace";
import { createMarketplaceService } from "../../core/runtime/control_plane_services.js";
import {
  createMemoryPlatformPersistence
} from "../../core/persistence/platform_persistence_memory.test_support.js";
import { marketplaceTestProjectAccess } from "../core/marketplace_project_access.test_support.js";

test("creates a new installation job linked to the failed attempt", async () => {
  const appRoot = await mkdtemp(join(tmpdir(), "marketplace-retry-"));
  const persistence = createMemoryPlatformPersistence();
  const source = failedInstallation();
  await persistence.writeBatch([{
    kind: "marketplace-installation.upsert",
    namespace: "default",
    installation: source
  }]);
  try {
    const service = createMarketplaceService(appRoot, {
      stores: [{
        storeId: "local",
        name: "Local",
        description: "Local",
        kind: "local",
        owner: "owner",
        tags: [],
        updatedAt: "2026-01-01T00:00:00.000Z"
      }],
      products: [product()]
    }, {}, persistence);
    const response = await service.retryInstallation!(
      source.installationId,
      "retry-operator",
      { projectId: "project-one" },
      marketplaceTestProjectAccess()
    );

    assert.notEqual(response.installation.installationId, source.installationId);
    assert.deepEqual(response.installation.transition, {
      operation: "retry",
      sourceInstallationId: source.installationId,
      fromVersion: "1.0.0",
      toVersion: "1.0.0"
    });
    assert.equal(response.installation.installedBy, "retry-operator");
  } finally {
    await rm(appRoot, { recursive: true, force: true });
  }
});

function failedInstallation(): MarketplaceInstallation {
  return {
    installationId: "failed-one",
    productId: "starter",
    productName: "Starter",
    version: "1.0.0",
    projectId: "project-one",
    projectName: "Project one",
    status: "failed",
    installedAt: "2026-01-01T00:00:00.000Z",
    installedBy: "owner",
    inputValues: {},
    generatedDraftIds: [],
    failureReason: "simulated failure"
  };
}

function product(): MarketplaceProduct {
  return {
    productId: "starter",
    storeId: "local",
    name: "Starter",
    summary: "Starter",
    description: "Starter",
    category: "Applications",
    version: "1.0.0",
    releaseChannel: "stable",
    icon: "applications",
    tags: [],
    updatedAt: "2026-01-01T00:00:00.000Z",
    builder: "Platform",
    content: {
      ontologyObjects: [],
      actionTypes: [],
      toolboxes: [],
      scenarios: [],
      codeTemplates: [],
      dataSources: []
    },
    inputs: [],
    changelog: []
  };
}
