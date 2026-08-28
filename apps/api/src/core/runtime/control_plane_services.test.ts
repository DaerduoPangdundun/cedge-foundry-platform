import assert from "node:assert/strict";
import test from "node:test";
import type { MarketplaceProduct } from "#shared/marketplace";
import type { PlatformPersistenceService } from "../persistence/platform_persistence_service.js";
import { createMemoryPlatformPersistence } from "../persistence/platform_persistence_memory.test_support.js";
import type { MarketplaceCatalogProjectionPersistence } from "../../platform/marketplace_catalog_persistence.js";
import type { PlatformFoundryConfigService } from "./platform_runtime_services.js";
import {
  createMarketplaceService,
  rebuildMarketplaceCatalogProjection
} from "./control_plane_services.js";

test("Marketplace catalog rebuild keeps the Foundry Config history query tenant-scoped", async () => {
  let observedHistoryOptions: Record<string, unknown> | undefined;
  let observedRebuildOptions: Record<string, unknown> | undefined;
  const projection: MarketplaceCatalogProjectionPersistence = {
    listCurrentEntries: async () => [],
    listCurrentEntriesPage: async () => ({ entries: [] }),
    projectionReady: async () => false,
    rebuild: async (options) => {
      observedRebuildOptions = options as unknown as Record<string, unknown>;
    }
  };
  const persistence = {
    marketplaceCatalog: projection
  } as unknown as PlatformPersistenceService;
  const foundryConfig: Pick<PlatformFoundryConfigService, "listPublishedDrafts"> = {
    listPublishedDrafts: async (options) => {
      observedHistoryOptions = options as unknown as Record<string, unknown>;
      return [];
    }
  };

  await rebuildMarketplaceCatalogProjection(
    persistence,
    foundryConfig,
    "runtime",
    { organizationId: "org-a", spaceId: "space-a" }
  );

  assert.equal(observedHistoryOptions?.organizationId, "org-a");
  assert.equal(observedHistoryOptions?.spaceId, "space-a");
  assert.equal(observedRebuildOptions?.organizationId, "org-a");
  assert.equal(observedRebuildOptions?.spaceId, "space-a");
});

test("Marketplace catalog restores full product sources after reading metadata-only projection rows", async () => {
  const persistence = createMemoryPlatformPersistence();
  const tenant = { organizationId: "org-marketplace", spaceId: "space-marketplace" };
  const product = marketplaceProductWithPackage();
  const draft = {
    draftId: "marketplace-product-draft",
    kind: "workspace" as const,
    title: "Marketplace product",
    status: "published" as const,
    createdAt: "2026-08-07T00:00:00.000Z",
    updatedAt: "2026-08-07T00:00:00.000Z",
    publishedAt: "2026-08-07T00:00:00.000Z",
    createdBy: "publisher",
    publishedBy: "publisher",
    payload: { marketplaceProduct: product },
    notes: []
  };
  await persistence.writeBatch([{
    kind: "foundry-config.published-draft.upsert",
    namespace: "runtime",
    recordId: "marketplace-product-record",
    draft,
    updatedAt: draft.updatedAt,
    ...tenant
  }]);
  await persistence.marketplaceCatalog!.rebuild({
    namespace: "runtime",
    records: [{ ...draft, recordId: "marketplace-product-record" }],
    ...tenant
  });

  const service = createMarketplaceService(
    process.cwd(),
    {
      products: [],
      stores: [{
        storeId: "local-store",
        projectId: "store-project",
        name: "Local Store",
        description: "Local store",
        kind: "local",
        owner: "publisher",
        productCount: 1,
        tags: []
      }]
    } as never,
    { namespace: "runtime" },
    persistence,
    {}
  );

  const resolved = await service.product(product.productId, tenant);
  assert.equal(resolved.content.mediaPackages?.[0]?.contentBase64, "media-bytes");
  assert.equal(resolved.content.documentPackages?.[0]?.contentBase64, "document-bytes");
  assert.equal(resolved.content.functions?.[0]?.artifact.contentBase64, "function-bytes");
});

function marketplaceProductWithPackage(): MarketplaceProduct {
  return {
    productId: "full-product",
    storeId: "local-store",
    name: "Full Product",
    summary: "Full product",
    description: "Full product",
    category: "Applications",
    version: "1.0.0",
    releaseChannel: "release",
    icon: "applications",
    tags: [],
    updatedAt: "2026-08-07T00:00:00.000Z",
    builder: "Platform",
    content: {
      ontologyObjects: [],
      actionTypes: [],
      toolboxes: [],
      scenarios: [],
      codeTemplates: [],
      dataSources: [],
      mediaPackages: [{
        mediaId: "media-one",
        name: "Media",
        fileName: "media.bin",
        mimeType: "application/octet-stream",
        contentBase64: "media-bytes"
      }],
      documentPackages: [{
        documentId: "document-one",
        name: "Document",
        fileName: "document.txt",
        mimeType: "text/plain",
        contentBase64: "document-bytes"
      }],
      functions: [{
        definition: {} as never,
        versionMode: "stable",
        includeSourceCode: false,
        artifact: {
          metadata: {} as never,
          contentBase64: "function-bytes"
        }
      }]
    },
    inputs: [],
    changelog: []
  };
}
