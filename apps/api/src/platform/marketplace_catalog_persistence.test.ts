import assert from "node:assert/strict";
import test from "node:test";
import type { FoundryConfigDraftRecord } from "#shared/foundry-config";
import type { MarketplaceProduct } from "#shared/marketplace";
import { createMemoryPlatformPersistence } from "../core/persistence/platform_persistence_memory.test_support.js";
import {
  marketplaceCatalogProjectionEntriesFromPublishedDraft,
  marketplaceCatalogProjectionDraftFromEntry
} from "./marketplace_catalog_persistence.js";

test("projects only valid published Marketplace payloads into typed entry kinds", () => {
  const draft = publishedDraft("catalog-v1", {
    marketplaceProduct: product("starter", "1.0.0"),
    marketplaceStore: {
      storeId: "local-store",
      projectId: "store-project",
      name: "Local Store",
      description: "Governed local store",
      kind: "local",
      owner: "builder",
      productCount: 1,
      tags: []
    },
    marketplaceProductVersionPolicy: {
      status: "recalled",
      productId: "starter",
      storeId: "local-store",
      version: "0.9.0",
      reason: "security",
      requestedAt: "2026-08-01T00:00:00.000Z",
      requestedBy: "builder"
    },
    marketplaceProductLifecyclePolicy: {
      status: "deprecated",
      productId: "starter",
      storeId: "local-store",
      reason: "replacement",
      requestedAt: "2026-08-01T00:00:00.000Z",
      requestedBy: "builder"
    },
    marketplaceRemoteStorePolicy: {
      storeId: "remote-store",
      enabled: true,
      allowedGroupIds: ["group-a"],
      updatedAt: "2026-08-01T00:00:00.000Z",
      updatedBy: "builder"
    },
    marketplaceAutoUpgradePolicy: {
      productId: "starter",
      projectId: "consumer-project",
      enabled: true,
      releaseChannel: "release",
      maintenanceWindow: {
        day: "monday",
        startTime: "01:00",
        endTime: "02:00",
        timeZone: "UTC"
      },
      requestedAt: "2026-08-01T00:00:00.000Z",
      requestedBy: "builder"
    }
  });

  assert.deepEqual(
    marketplaceCatalogProjectionEntriesFromPublishedDraft(draft).map((entry) => entry.entryKind),
    ["product", "store", "version_policy", "lifecycle_policy", "remote_store_policy", "auto_upgrade_policy"]
  );
  const coordinateEntries = marketplaceCatalogProjectionEntriesFromPublishedDraft(draft)
    .filter((entry) => ["product", "version_policy", "auto_upgrade_policy"].includes(entry.entryKind));
  assert.deepEqual(
    coordinateEntries.map((entry) => entry.entryId),
    [
      JSON.stringify(["starter", "1.0.0"]),
      JSON.stringify(["starter", "0.9.0"]),
      JSON.stringify(["consumer-project", "starter"]),
    ],
  );
  assert.equal(coordinateEntries.some((entry) => entry.entryId.includes("\u0000")), false);
  assert.equal(
    marketplaceCatalogProjectionEntriesFromPublishedDraft({ ...draft, status: "draft" }).length,
    0
  );
  assert.equal(
    marketplaceCatalogProjectionEntriesFromPublishedDraft({
      ...draft,
      payload: { marketplaceProduct: { productId: "malformed" } }
    }).length,
    0
  );
});

test("memory publication writes replace one source atomically and rebuilds by tenant", async () => {
  const persistence = createMemoryPlatformPersistence();
  const draft = publishedDraft("catalog-v1", { marketplaceProduct: product("starter", "1.0.0") });
  await persistence.writeBatch([{
    kind: "foundry-config.published-draft.upsert",
    namespace: "runtime-a",
    organizationId: "org-a",
    spaceId: "space-a",
    recordId: "record-1",
    draft,
    updatedAt: draft.updatedAt
  }]);

  const projection = persistence.marketplaceCatalog!;
  assert.equal(await projection.projectionReady("runtime-a", { organizationId: "org-a", spaceId: "space-a" }), false);
  assert.equal((await projection.listCurrentEntries("runtime-a", { organizationId: "org-a", spaceId: "space-a" })).length, 1);
  const sourceDrafts = await persistence.foundryConfig!.getPublishedDraftsByRecordIds!(
    "runtime-a",
    ["record-1"],
    { organizationId: "org-a", spaceId: "space-a" }
  );
  assert.equal(sourceDrafts[0]?.recordId, "record-1");
  assert.deepEqual(sourceDrafts[0]?.payload, draft.payload);

  const newerDraft = publishedDraft("catalog-v2", { marketplaceProduct: product("starter", "1.0.0") });
  const newerPublishedDraft = {
    ...newerDraft,
    publishedAt: "2026-08-02T00:00:00.000Z",
    updatedAt: "2026-08-02T00:00:00.000Z"
  };
  await persistence.writeBatch([{
    kind: "foundry-config.published-draft.upsert",
    namespace: "runtime-a",
    organizationId: "org-a",
    spaceId: "space-a",
    recordId: "record-2",
    draft: newerPublishedDraft,
    updatedAt: newerPublishedDraft.updatedAt
  }]);
  const currentAfterRepublish = await projection.listCurrentEntries("runtime-a", { organizationId: "org-a", spaceId: "space-a" });
  assert.equal(currentAfterRepublish.length, 1);
  assert.equal(currentAfterRepublish[0]?.sourceRecordId, "record-2");

  await persistence.writeBatch([{
    kind: "foundry-config.published-draft.upsert",
    namespace: "runtime-a",
    organizationId: "org-a",
    spaceId: "space-a",
    recordId: "record-1",
    draft: { ...draft, status: "draft", payload: {} },
    updatedAt: "2026-08-02T00:00:00.000Z"
  }]);
  assert.equal((await projection.listCurrentEntries("runtime-a", { organizationId: "org-a", spaceId: "space-a" })).length, 1);

  await projection.rebuild({
    namespace: "runtime-a",
    records: [draft, newerPublishedDraft],
    organizationId: "org-a",
    spaceId: "space-a"
  });
  assert.equal(await projection.projectionReady("runtime-a", { organizationId: "org-a", spaceId: "space-a" }), true);
  assert.equal((await projection.listCurrentEntries("runtime-a", { organizationId: "org-a", spaceId: "space-a" })).length, 1);
  assert.equal((await projection.listCurrentEntries("runtime-a", { organizationId: "org-b", spaceId: "space-a" })).length, 0);

  const projectedDraft = marketplaceCatalogProjectionDraftFromEntry(
    (await projection.listCurrentEntries("runtime-a", { organizationId: "org-a", spaceId: "space-a" }))[0]!
  );
  assert.deepEqual(projectedDraft.payload, {
    marketplaceProduct: {
      projectionVersion: 1,
      payloadMode: "metadata-only",
      productId: "starter",
      storeId: "local-store",
      name: "Starter 1.0.0",
      version: "1.0.0",
      releaseChannel: "release",
      category: "Applications",
      updatedAt: "2026-08-01T00:00:00.000Z",
      builder: "Platform",
      resourceCounts: {
        ontologyObjects: 0,
        actionTypes: 0,
        toolboxes: 0,
        scenarios: 0,
        codeTemplates: 0,
        dataSources: 0,
        functions: 0,
        mediaPackages: 0,
        documentPackages: 0
      }
    }
  });
});

test("Marketplace catalog projection pages advance by the stable entry cursor", async () => {
  const persistence = createMemoryPlatformPersistence();
  const tenant = { organizationId: "org-page", spaceId: "space-page" };
  await persistence.marketplaceCatalog!.rebuild({
    namespace: "runtime-page",
    records: [
      publishedDraft("catalog-alpha", { marketplaceProduct: product("alpha", "1.0.0") }),
      publishedDraft("catalog-beta", { marketplaceProduct: product("beta", "1.0.0") })
    ],
    ...tenant
  });

  const first = await persistence.marketplaceCatalog!.listCurrentEntriesPage("runtime-page", {
    ...tenant,
    limit: 1
  });
  assert.equal(first.entries.length, 1);
  assert.ok(first.nextCursor);

  const second = await persistence.marketplaceCatalog!.listCurrentEntriesPage("runtime-page", {
    ...tenant,
    limit: 1,
    cursor: first.nextCursor
  });
  assert.equal(second.entries.length, 1);
  assert.notEqual(second.entries[0]?.entryId, first.entries[0]?.entryId);
  assert.equal(second.nextCursor, undefined);
  await assert.rejects(
    persistence.marketplaceCatalog!.listCurrentEntries("runtime-page", { ...tenant, limit: 1 }),
    /use listCurrentEntriesPage/
  );
});

test("keeps Marketplace projection rows free of install package bytes", () => {
  const packageBearingProduct = product("packaged", "1.0.0");
  packageBearingProduct.content.mediaPackages = [{
    mediaId: "media-one",
    name: "Media",
    fileName: "media.bin",
    mimeType: "application/octet-stream",
    contentBase64: "A".repeat(100_000)
  }];
  packageBearingProduct.content.documentPackages = [{
    documentId: "document-one",
    name: "Document",
    fileName: "document.txt",
    mimeType: "text/plain",
    contentBase64: "B".repeat(100_000)
  }];
  packageBearingProduct.content.functions = [{
    definition: {} as never,
    versionMode: "stable",
    includeSourceCode: false,
    artifact: {
      metadata: {} as never,
      contentBase64: "C".repeat(100_000)
    }
  }];
  const [entry] = marketplaceCatalogProjectionEntriesFromPublishedDraft(
    publishedDraft("packaged", { marketplaceProduct: packageBearingProduct })
  );

  assert.equal(entry?.entryKind, "product");
  assert.doesNotMatch(JSON.stringify(entry?.payload), /contentBase64/);
  assert.ok(Buffer.byteLength(JSON.stringify(entry?.payload), "utf8") < 4096);
});

function product(productId: string, version: string): MarketplaceProduct {
  return {
    productId,
    storeId: "local-store",
    name: `Starter ${version}`,
    summary: "Starter",
    description: "Starter product",
    category: "Applications",
    version,
    releaseChannel: "release",
    icon: "applications",
    tags: [],
    updatedAt: "2026-08-01T00:00:00.000Z",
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

function publishedDraft(draftId: string, payload: Record<string, unknown>): FoundryConfigDraftRecord {
  return {
    draftId,
    kind: "workspace",
    title: draftId,
    status: "published",
    createdAt: "2026-08-01T00:00:00.000Z",
    updatedAt: "2026-08-01T00:00:00.000Z",
    publishedAt: "2026-08-01T00:00:00.000Z",
    createdBy: "builder",
    publishedBy: "builder",
    payload,
    notes: []
  };
}
