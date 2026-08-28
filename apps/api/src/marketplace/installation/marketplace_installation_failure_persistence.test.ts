import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { MarketplaceCatalogSeed } from "#shared/marketplace";
import {
  createMemoryPlatformPersistence
} from "../../core/persistence/platform_persistence_memory.test_support.js";
import {
  installMarketplaceProduct,
  listMarketplaceInstallations
} from "../core/marketplace.js";

test("persists a failed job when output creation stops after installation started", async () => {
  const appRoot = await mkdtemp(join(tmpdir(), "marketplace-failed-job-"));
  const persistence = createMemoryPlatformPersistence();
  const writeBatch = persistence.writeBatch.bind(persistence);
  persistence.writeBatch = async (operations) => {
    if (operations.some((operation) => operation.kind === "foundry-config.draft.upsert")) {
      throw new Error("simulated output draft failure");
    }
    await writeBatch(operations);
  };
  try {
    await assert.rejects(
      installMarketplaceProduct(
        appRoot,
        catalog(),
        {
          idempotencyKey: "failed-output-install-0001",
          productId: "starter",
          version: "1.0.0",
          projectId: "project-one",
          projectName: "Project one",
          installedBy: "installer"
        },
        {},
        persistence,
        { projectId: "project-one" }
      ),
      /simulated output draft failure/
    );

    const installations = await listMarketplaceInstallations(
      appRoot,
      {},
      persistence,
      { projectId: "project-one" }
    );
    assert.equal(installations.length, 1);
    assert.equal(installations[0]?.status, "failed");
    assert.equal(installations[0]?.job?.phase, "failed");
    assert.match(installations[0]?.failureReason ?? "", /simulated output draft failure/);
    assert.ok(installations[0]?.completedAt);
  } finally {
    await rm(appRoot, { recursive: true, force: true });
  }
});

function catalog(): MarketplaceCatalogSeed {
  return {
    stores: [{
      storeId: "local",
      projectId: "project-one",
      name: "Local",
      description: "Local",
      kind: "local",
      owner: "owner",
      tags: [],
      updatedAt: "2026-01-01T00:00:00.000Z"
    }],
    products: [{
      productId: "starter",
      storeId: "local",
      name: "Starter",
      summary: "Starter",
      description: "Starter",
      category: "Applications",
      version: "1.0.0",
      releaseChannel: "release",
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
    }]
  };
}
