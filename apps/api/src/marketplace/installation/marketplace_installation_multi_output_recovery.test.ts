import assert from "node:assert/strict";
import test from "node:test";
import type { MarketplaceInstallRequest } from "#shared/marketplace";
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
import {
  emptyTargetRegistry,
  linkedBatchCatalog
} from "./marketplace_installation_batch.test_support.js";

test("rolls back every output in a failed multi-output staging transaction", async () => {
  const persistence = createMemoryPlatformPersistence();
  const writeBatch = persistence.writeBatch.bind(persistence);
  persistence.writeBatch = async (operations) => {
    if (
      operations.some((operation) => operation.kind === "foundry-config.draft.upsert")
    ) {
      throw new Error("simulated multi-output transaction interruption");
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
      "unused",
      linkedBatchCatalog(),
      request(),
      {},
      persistence,
      scope(),
      { ontologyRegistryForScope: async () => emptyTargetRegistry() }
    ),
    /failure state could not be persisted/
  );

  const interrupted = (await listMarketplaceInstallations(
    "unused", {}, persistence, scope()
  ))[0]!;
  assert.equal(interrupted.job?.completedOutputs, 0);
  assert.equal(interrupted.generatedDraftIds.length, 0);
  assert.equal(interrupted.resourceTransaction?.status, "prepared");
  assert.equal((await drafts(persistence)).length, 0);

  persistence.writeBatch = writeBatch;
  const resumed = await installMarketplaceProduct(
    "unused",
    linkedBatchCatalog(),
    request(),
    {},
    persistence,
    scope(),
    { ontologyRegistryForScope: async () => emptyTargetRegistry() }
  );

  assert.equal(resumed.installation.job?.attempt, 2);
  assert.equal(resumed.installation.job?.completedOutputs, 2);
  assert.equal(resumed.installation.job?.totalOutputs, 2);
  assert.deepEqual(
    new Set(resumed.installation.generatedDraftIds).size,
    2
  );
  assert.equal((await drafts(persistence)).length, 2);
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
    idempotencyKey: "recover-multi-output-request-0001",
    productId: "inspection-ontology",
    version: "1.0.0",
    projectId: "project-one",
    projectName: "Project one",
    installedBy: "installer",
    dataSourceBindings: {
      "data-source:source-inspections": {
        dataSourceId: "target-inspections",
        sourceMappingId: "target-mapping",
        columnMappings: {
          inspection_id: "target_inspection_id"
        }
      }
    }
  };
}

function scope() {
  return { projectId: "project-one" };
}
