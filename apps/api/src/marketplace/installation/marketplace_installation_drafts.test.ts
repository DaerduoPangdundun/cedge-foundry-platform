import assert from "node:assert/strict";
import test from "node:test";
import type { MarketplaceProduct } from "#shared/marketplace";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import {
  archiveMarketplaceInstallationDraft,
  listMarketplaceInstallationDrafts,
  saveMarketplaceInstallationDraft,
  validateMarketplaceInstallationDraftAgainstCatalog,
} from "./marketplace_installation_drafts.js";

test("persists, updates, lists, and archives a tenant-scoped installation job draft", async () => {
  const persistence = createMemoryPlatformPersistence();
  const dependencies = {
    namespace: "test",
    persistence,
    tenant: { organizationId: "org-one", spaceId: "space-one" },
  };
  const created = await saveMarketplaceInstallationDraft(
    dependencies,
    request(),
    "builder-one",
    new Date("2026-08-14T00:00:00.000Z"),
  );
  assert.equal(created.status, "active");
  assert.equal(created.items.length, 1);

  const updated = await saveMarketplaceInstallationDraft(
    dependencies,
    {
      ...request(),
      draftId: created.draftId,
      expectedUpdatedAt: created.updatedAt,
      items: [{
        productId: "downstream",
        version: "2.0.0",
        projectId: "project-one",
        projectName: "Project one",
        inputValues: { dataset: "ri.dataset.one" },
      }],
    },
    "builder-two",
    new Date("2026-08-14T00:01:00.000Z"),
  );
  assert.equal(updated.createdBy, "builder-one");
  assert.equal(updated.updatedBy, "builder-two");
  assert.equal(updated.items[0]?.inputValues?.dataset, "ri.dataset.one");

  const listed = await listMarketplaceInstallationDrafts(
    dependencies,
    "project-one",
  );
  assert.deepEqual(listed.drafts.map((draft) => draft.draftId), [created.draftId]);

  const archived = await archiveMarketplaceInstallationDraft(
    dependencies,
    created.draftId,
    "project-one",
    "builder-two",
    new Date("2026-08-14T00:02:00.000Z"),
  );
  assert.equal(archived.status, "archived");
  assert.deepEqual(
    (await listMarketplaceInstallationDrafts(dependencies, "project-one")).drafts,
    [],
  );
});

test("validates exact catalog versions, recall state, and declared inputs before persistence", () => {
  const body = request();
  const catalog = {
    products: [product("upstream", "1.0.0"), product("downstream", "2.0.0")],
    productVersions: [],
  };
  assert.doesNotThrow(() => validateMarketplaceInstallationDraftAgainstCatalog(body, catalog));
  assert.throws(
    () => validateMarketplaceInstallationDraftAgainstCatalog(
      { ...body, items: [{ ...body.items[0], inputValues: { unknown: "value" } }] },
      catalog,
    ),
    /is not declared/u,
  );
  assert.throws(
    () => validateMarketplaceInstallationDraftAgainstCatalog(body, {
      ...catalog,
      productVersions: [{
        productId: "downstream",
        version: "2.0.0",
        releaseChannel: "release",
        status: "recalled",
        publishedAt: "2026-08-14T00:00:00.000Z",
        product: product("downstream", "2.0.0"),
      }],
    }),
    /has been recalled/u,
  );
});

test("fails closed for invalid draft graphs and cross-project archive", async () => {
  const persistence = createMemoryPlatformPersistence();
  const dependencies = {
    namespace: "test",
    persistence,
    tenant: { organizationId: "org-one", spaceId: "space-one" },
  };
  await assert.rejects(
    saveMarketplaceInstallationDraft(
      dependencies,
      { ...request(), currentProductId: "unknown" },
      "builder",
    ),
    /current product must be selected/u,
  );
  const created = await saveMarketplaceInstallationDraft(dependencies, request(), "builder");
  await assert.rejects(
    archiveMarketplaceInstallationDraft(
      dependencies,
      created.draftId,
      "project-two",
      "builder",
    ),
    /was not found/u,
  );
});

function request() {
  return {
    idempotencyKey: "draft-attempt-one",
    projectId: "project-one",
    projectName: "Project one",
    productSelections: [
      { productId: "upstream", storeId: "store-one", version: "1.0.0" },
      { productId: "downstream", storeId: "store-one", version: "2.0.0" },
    ],
    currentProductId: "downstream",
    remainingProductIds: ["downstream"],
    items: [{
      productId: "downstream",
      version: "2.0.0",
      projectId: "project-one",
      projectName: "Project one",
      inputValues: { dataset: "ri.dataset.one" },
    }],
  };
}

function product(productId: string, version: string): MarketplaceProduct {
  return {
    productId,
    storeId: "store-one",
    name: productId,
    summary: productId,
    description: productId,
    category: "Applications",
    version,
    releaseChannel: "release",
    icon: "applications",
    tags: [],
    updatedAt: "2026-08-14T00:00:00.000Z",
    builder: "Builder",
    content: {
      ontologyObjects: [],
      actionTypes: [],
      toolboxes: [],
      scenarios: [],
      codeTemplates: [],
      dataSources: [],
    },
    inputs: [{ id: "dataset", label: "Dataset", type: "string" as const, required: true }],
    changelog: [],
  };
}
