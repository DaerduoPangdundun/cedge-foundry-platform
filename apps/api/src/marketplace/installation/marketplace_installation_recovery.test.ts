import assert from "node:assert/strict";
import test from "node:test";
import type {
  MarketplaceCatalogSeed,
  MarketplaceInstallRequest
} from "#shared/marketplace";
import {
  createMemoryPlatformPersistence
} from "../../core/persistence/platform_persistence_memory.test_support.js";
import {
  listFoundryConfigDrafts
} from "../../platform/foundry-config/foundry_config.js";
import {
  installMarketplaceProduct,
  listMarketplaceInstallations
} from "../core/marketplace.js";

test("rolls back an interrupted staging transaction and recreates its outputs once", async () => {
  const persistence = createMemoryPlatformPersistence();
  const writeBatch = persistence.writeBatch.bind(persistence);
  persistence.writeBatch = async (operations) => {
    if (
      operations.some((operation) => operation.kind === "foundry-config.draft.upsert")
    ) {
      throw new Error("simulated staging transaction interruption");
    }
    if (
      operations.some((operation) =>
        operation.kind === "marketplace-installation.upsert"
        && operation.installation.status === "failed"
      )
    ) {
      throw new Error("simulated hard process interruption before failure persistence");
    }
    await writeBatch(operations);
  };

  await assert.rejects(
    installMarketplaceProduct(
      "unused", catalog(), request(), {}, persistence, scope()
    ),
    /failure state could not be persisted/
  );

  const interrupted = await listMarketplaceInstallations(
    "unused", {}, persistence, scope()
  );
  assert.equal(interrupted[0]?.status, "installing");
  assert.equal(interrupted[0]?.job?.phase, "creating_outputs");
  assert.deepEqual(interrupted[0]?.generatedDraftIds, []);
  assert.equal(interrupted[0]?.resourceTransaction?.status, "prepared");
  assert.equal((await drafts(persistence)).length, 0);

  persistence.writeBatch = writeBatch;
  const resumed = await installMarketplaceProduct(
    "unused", catalog(), request(), {}, persistence, scope()
  );

  assert.equal(resumed.installation.job?.phase, "awaiting_review");
  assert.equal(resumed.installation.job?.attempt, 2);
  assert.equal(resumed.installation.job?.completedOutputs, 1);
  assert.equal(resumed.installation.job?.totalOutputs, 1);
  assert.ok(resumed.installation.job?.recoveredAt);
  assert.equal(resumed.installation.resourceTransaction?.attempt, 2);
  assert.equal(resumed.installation.resourceTransaction?.status, "awaiting_review");
  assert.equal((await drafts(persistence)).length, 1);
  assert.equal((await listMarketplaceInstallations(
    "unused", {}, persistence, scope()
  )).length, 1);
});

function drafts(
  persistence: ReturnType<typeof createMemoryPlatformPersistence>
) {
  return listFoundryConfigDrafts(
    "unused", { projectId: "project-one" }, {}, persistence
  );
}

function request(): MarketplaceInstallRequest {
  return {
    idempotencyKey: "recover-install-request-0001",
    productId: "starter",
    version: "1.0.0",
    projectId: "project-one",
    projectName: "Project one",
    installedBy: "installer"
  };
}

function scope() {
  return { projectId: "project-one" };
}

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
    }]
  };
}
