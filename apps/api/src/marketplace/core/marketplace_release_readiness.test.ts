import assert from "node:assert/strict";
import test from "node:test";
import type { MarketplaceCatalogSeed, MarketplaceProduct } from "#shared/marketplace";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { marketplaceReleaseReadiness } from "./marketplace_release_readiness.js";

test("portable Foundry product release readiness requires and accepts a configured durable reporter", async () => {
  const response = await marketplaceReleaseReadiness({
    persistence: createMemoryPlatformPersistence(),
    namespace: "foundry-product-readiness",
    tenant: { organizationId: "org-readiness", spaceId: "space-readiness" },
    projectId: "project-readiness",
    foundryConfig: {
      listPublishedDrafts: async () => [],
      listDrafts: async () => [],
      createDraft: async () => { throw new Error("not used"); },
      createDrafts: async () => { throw new Error("not used"); },
      publishDraft: async () => { throw new Error("not used"); },
    },
    blobStore: {
      list: async () => [],
      listPage: async () => ({ objects: [] }),
    } as never,
    productTransferSigningKey: "r".repeat(32),
    productTransferSigningKeyId: "readiness-key",
    catalogProbe: async (): Promise<MarketplaceCatalogSeed> => ({
      stores: [],
      products: [portableProduct()],
    }),
    schedulerStatus: () => ({
      started: true,
      intervalMs: 60_000,
      limit: 100,
      ticks: 1,
      completedTicks: 1,
      emptyTicks: 0,
      failedTicks: 0,
      scannedInstallations: 0,
      reconciledInstallations: 0,
      pendingInstallations: 0,
      failedInstallations: 0,
      resumedBatches: 0,
      resumedInstallations: 0,
      resumedUninstalls: 0,
      autoUpgradeInstallations: 0,
      autoUpgradeFailures: 0,
      autoUpgradeManualActions: 0,
      foundryProductReportingConfigured: true,
      foundryProductReportsAttempted: 1,
      foundryProductReportsReported: 1,
      foundryProductReportsRetrying: 0,
      connectedHubPublicationsAttempted: 0,
      connectedHubPublicationsPublished: 0,
      connectedHubPublicationsRetrying: 0,
    }),
    foundryProductStatusReporterConfigured: true,
  });

  assert.equal(response.ready, true);
  assert.deepEqual(
    response.checks.find((check) => check.id === "foundry_product_lifecycle"),
    {
      id: "foundry_product_lifecycle",
      status: "ready",
      message: "Portable Foundry product lifecycle ledger and durable Apollo status reporting are configured.",
      details: { portableProducts: 1, statusReporting: true },
    },
  );
});

test("blocks release readiness when product draft-group publication infrastructure is incomplete", async () => {
  const response = await marketplaceReleaseReadiness({
    persistence: createMemoryPlatformPersistence(),
    namespace: "draft-group-readiness",
    tenant: { organizationId: "org-readiness", spaceId: "space-readiness" },
    projectId: "project-readiness",
    foundryConfig: {
      listPublishedDrafts: async () => [],
      createDraft: async () => { throw new Error("not used"); },
      createDrafts: async () => { throw new Error("not used"); },
    } as never,
    blobStore: {
      list: async () => [],
      listPage: async () => ({ objects: [] }),
    } as never,
    productTransferSigningKey: "r".repeat(32),
    productTransferSigningKeyId: "readiness-key",
    catalogProbe: async () => ({ stores: [], products: [] }),
    schedulerStatus: () => ({
      started: true,
      intervalMs: 60_000,
      limit: 100,
      ticks: 1,
      completedTicks: 1,
      emptyTicks: 0,
      failedTicks: 0,
      scannedInstallations: 0,
      reconciledInstallations: 0,
      pendingInstallations: 0,
      failedInstallations: 0,
      resumedBatches: 0,
      resumedInstallations: 0,
      resumedUninstalls: 0,
      autoUpgradeInstallations: 0,
      autoUpgradeFailures: 0,
      autoUpgradeManualActions: 0,
      foundryProductReportsAttempted: 0,
      foundryProductReportsReported: 0,
      foundryProductReportsRetrying: 0,
      connectedHubPublicationsAttempted: 0,
      connectedHubPublicationsPublished: 0,
      connectedHubPublicationsRetrying: 0,
    }),
  });
  assert.equal(response.ready, false);
  assert.match(
    response.checks.find((check) => check.id === "foundry_config")?.message ?? "",
    /draft-group reads/u,
  );
});

test("blocks release readiness when a published product contains an unsupported resource output", async () => {
  const unsupportedProduct = portableProduct();
  unsupportedProduct.foundryProduct = undefined;
  unsupportedProduct.productId = "unsupported-data-source-output";
  unsupportedProduct.content.dataSourcePackages = [{
    dataSourceId: "source-one",
    sourceId: "source-one",
    sourceTypeId: "rest-api",
    objectRef: "rest:source-one",
    name: "Source one",
    type: "source",
    path: "source-one",
    description: "Unsupported Marketplace output",
    childCount: 0,
    metadata: {},
  }];
  const response = await marketplaceReleaseReadiness({
    persistence: createMemoryPlatformPersistence(),
    namespace: "unsupported-resource-readiness",
    tenant: { organizationId: "org-readiness", spaceId: "space-readiness" },
    foundryConfig: {
      listPublishedDrafts: async () => [],
      listDrafts: async () => [],
      createDraft: async () => { throw new Error("not used"); },
      createDrafts: async () => { throw new Error("not used"); },
      publishDraft: async () => { throw new Error("not used"); },
    },
    blobStore: {
      list: async () => [],
      listPage: async () => ({ objects: [] }),
    } as never,
    productTransferSigningKey: "r".repeat(32),
    productTransferSigningKeyId: "readiness-key",
    catalogProbe: async () => ({ stores: [], products: [unsupportedProduct] }),
    schedulerStatus: () => ({
      started: true,
      intervalMs: 60_000,
      limit: 100,
      ticks: 1,
      completedTicks: 1,
      emptyTicks: 0,
      failedTicks: 0,
      scannedInstallations: 0,
      reconciledInstallations: 0,
      pendingInstallations: 0,
      failedInstallations: 0,
      resumedBatches: 0,
      resumedInstallations: 0,
      resumedUninstalls: 0,
      autoUpgradeInstallations: 0,
      autoUpgradeFailures: 0,
      autoUpgradeManualActions: 0,
      foundryProductReportsAttempted: 0,
      foundryProductReportsReported: 0,
      foundryProductReportsRetrying: 0,
      connectedHubPublicationsAttempted: 0,
      connectedHubPublicationsPublished: 0,
      connectedHubPublicationsRetrying: 0,
    }),
  });

  assert.equal(response.ready, false);
  assert.deepEqual(response.checks.find((check) => check.id === "supported_resources"), {
    id: "supported_resources",
    status: "blocked",
    message: "Marketplace publication is blocked by 1 unsupported resource output.",
    details: { products: 1, unsupportedResources: 1 },
  });
});

function portableProduct(): MarketplaceProduct {
  return {
    productId: "portable-readiness-product",
    storeId: "portable-store",
    name: "Portable readiness product",
    summary: "Portable",
    description: "Portable",
    category: "Applications",
    version: "1.0.0",
    releaseChannel: "stable",
    foundryProduct: {
      provider: "apollo",
      distributionId: "distribution-readiness-one",
      portability: "cross_enrollment",
    },
    icon: "application",
    tags: [],
    updatedAt: "2026-08-14T00:00:00.000Z",
    builder: "Platform",
    content: {
      ontologyObjects: [], actionTypes: [], toolboxes: [], scenarios: [], codeTemplates: [], dataSources: [],
    },
    inputs: [],
    changelog: [],
  };
}
