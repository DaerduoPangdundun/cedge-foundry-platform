import assert from "node:assert/strict";
import test from "node:test";
import type { FoundryConfigDraftCreateRequest } from "#shared/foundry-config";
import type { MarketplaceCatalogSeed, MarketplaceProduct } from "#shared/marketplace";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { createMarketplaceService } from "../../core/runtime/control_plane_services.js";

test("Marketplace service exports and stages a signed recalled product transfer", async () => {
  let captured: FoundryConfigDraftCreateRequest | undefined;
  const product = marketplaceProduct();
  const catalog: MarketplaceCatalogSeed = {
    stores: [
      {
        storeId: "source-store",
        projectId: "source-project",
        name: "Source",
        description: "Source",
        kind: "local",
        owner: "Source",
        tags: [],
        updatedAt: product.updatedAt
      },
      {
        storeId: "target-store",
        projectId: "target-project",
        name: "Target",
        description: "Target",
        kind: "local",
        owner: "Target",
        tags: [],
        requireApprovalForNewVersions: true,
        updatedAt: product.updatedAt
      }
    ],
    products: [],
    productVersions: [{
      productId: product.productId,
      version: product.version,
      releaseChannel: product.releaseChannel,
      status: "recalled",
      publishedAt: product.updatedAt,
      recalledAt: "2026-08-12T01:00:00.000Z",
      recalledBy: "source-reviewer",
      recallReason: "Source safety recall",
      product
    }]
  };
  const service = createMarketplaceService(
    "unused",
    catalog,
    { namespace: "marketplace-transfer-service" },
    createMemoryPlatformPersistence(),
    {
      productTransferSigningKey: "s".repeat(32),
      productTransferSigningKeyId: "service-test-key",
      installationSchedulerStatus: () => ({
        started: true,
        intervalMs: 60_000,
        limit: 100,
        ticks: 1,
        completedTicks: 1,
        emptyTicks: 1,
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
        lastTickAt: "2026-08-13T00:00:00.000Z"
      }),
      foundryConfig: {
        createDraft: async (body: FoundryConfigDraftCreateRequest) => {
          captured = body;
          return {
            draft: {
              draftId: "import-draft",
              kind: body.kind,
              title: body.title,
              status: "draft",
              createdAt: "2026-08-13T00:00:00.000Z",
              updatedAt: "2026-08-13T00:00:00.000Z",
              createdBy: body.createdBy ?? "",
              projectId: body.projectId,
              payload: body.payload,
              notes: body.notes ?? []
            },
            validation: { ok: true, errors: [], warnings: [] }
          };
        },
        createDrafts: async () => ({ drafts: [] }),
        listDrafts: async () => [],
        listPublishedDrafts: async () => [],
        publishDraft: async () => { throw new Error("not used"); },
      } as never
    }
  );
  const exported = await service.exportProduct!(
    product.productId,
    product.version,
    { actor: "exporter", projectId: "source-project", organizationId: "org-a", spaceId: "space-a" }
  );
  assert.equal(exported.encrypted, false);
  assert.equal(exported.oneTime, true);
  assert.match(exported.downloadUrl, /^\/api\/marketplace\/product-exports\/[A-Za-z0-9_-]{43}\?projectId=source-project$/u);
  const downloadToken = new URL(exported.downloadUrl, "http://marketplace.local")
    .pathname.split("/").at(-1)!;
  const download = await service.downloadProductExport!(downloadToken, {
    actor: "exporter",
    projectId: "source-project",
    organizationId: "org-a",
    spaceId: "space-a",
  });
  const artifact = JSON.parse(download.body) as import("#shared/marketplace").MarketplaceProductTransferArtifact;
  assert.match(artifact.signature.digest, /^[a-f0-9]{64}$/u);
  await assert.rejects(
    async () => service.downloadProductExport!(downloadToken, {
      actor: "exporter",
      projectId: "source-project",
      organizationId: "org-a",
      spaceId: "space-a",
    }),
    /already consumed, or expired/u,
  );
  const readiness = await service.productTransferReadiness!({
    projectId: "source-project",
    organizationId: "org-a",
    spaceId: "space-a"
  });
  assert.equal(readiness.ready, true);
  assert.equal(readiness.keyId, "service-test-key");
  assert.equal(readiness.algorithm, "hmac-sha256");
  assert.deepEqual(readiness.trustedKeyIds, ["service-test-key"]);
  assert.deepEqual(readiness.checks.map((check) => check.status), [
    "ready",
    "ready",
    "ready",
    "ready"
  ]);
  const releaseReadiness = await service.releaseReadiness!({
    projectId: "source-project",
    organizationId: "org-a",
    spaceId: "space-a"
  });
  assert.equal(releaseReadiness.ready, true);
  assert.equal(releaseReadiness.checks.length, 12);
  assert.equal(releaseReadiness.checks.some((check) => check.id === "product_settings"), true);
  assert.equal(releaseReadiness.checks.some((check) => check.id === "supported_resources"), true);
  assert.deepEqual(
    releaseReadiness.checks.map((check) => check.status),
    Array.from({ length: 12 }, () => "ready")
  );
  assert.equal(releaseReadiness.summary.stores, 2);
  product.foundryProduct = {
    provider: "apollo",
    distributionId: "apollo-distribution-one",
    portability: "cross_enrollment",
  };
  catalog.productVersions![0]!.status = "available";
  const managedReleaseReadiness = await service.releaseReadiness!({
    projectId: "source-project",
    organizationId: "org-a",
    spaceId: "space-a"
  });
  assert.equal(managedReleaseReadiness.ready, false);
  assert.deepEqual(
    managedReleaseReadiness.checks.find((check) => check.id === "foundry_product_lifecycle"),
    {
      id: "foundry_product_lifecycle",
      status: "blocked",
      message: "Portable Foundry products are published, but durable Apollo lifecycle status reporting is not configured.",
      details: { portableProducts: 1, statusReporting: false },
    },
  );
  delete product.foundryProduct;
  catalog.productVersions![0]!.status = "recalled";

  const preview = await service.previewProductImport!(
    "target-store",
    { artifact },
    { projectId: "target-project", organizationId: "org-a", spaceId: "space-a" }
  );
  assert.equal(preview.recalled, true);
  assert.equal(preview.product.storeId, "target-store");

  const imported = await service.createProductImportDraft!(
    "target-store",
    { artifact, createdBy: "importer" },
    { projectId: "target-project", organizationId: "org-a", spaceId: "space-a" }
  );
  assert.equal(imported.draft.draftId, "import-draft");
  assert.equal(
    ((captured?.payload as Record<string, unknown>)?.marketplaceProductVersionPolicy as { status?: string }).status,
    "recalled"
  );
  assert.equal(
    ((captured?.payload as Record<string, unknown>)?.marketplaceProductPublicationPolicy as { requireSeparateApprover?: boolean })
      .requireSeparateApprover,
    true
  );
});

test("Marketplace transfer readiness fails closed when signing infrastructure is absent", async () => {
  const service = createMarketplaceService(
    "unused",
    { stores: [], products: [] },
    { namespace: "marketplace-transfer-readiness-blocked" },
    createMemoryPlatformPersistence(),
    {
      foundryConfig: {
        createDraft: async () => { throw new Error("not used"); },
        listPublishedDrafts: async () => []
      } as never
    }
  );
  const readiness = await service.productTransferReadiness!({
    projectId: "project-one",
    organizationId: "org-a",
    spaceId: "space-a"
  });
  assert.equal(readiness.ready, false);
  assert.equal(readiness.checks.find((check) => check.id === "signing")?.status, "blocked");
});

test("Marketplace transfer readiness requires atomic multi-draft infrastructure", async () => {
  const service = createMarketplaceService(
    "unused",
    { stores: [], products: [] },
    { namespace: "marketplace-transfer-batch-readiness-blocked" },
    createMemoryPlatformPersistence(),
    {
      productTransferSigningKey: "r".repeat(32),
      foundryConfig: {
        createDraft: async () => { throw new Error("not used"); },
        listPublishedDrafts: async () => []
      } as never
    }
  );
  const readiness = await service.productTransferReadiness!({
    projectId: "project-one",
    organizationId: "org-a",
    spaceId: "space-a"
  });
  assert.equal(readiness.ready, false);
  assert.equal(readiness.checks.find((check) => check.id === "foundry_config")?.status, "blocked");
  assert.match(
    readiness.checks.find((check) => check.id === "foundry_config")?.message ?? "",
    /atomic batch-draft/u
  );
});

test("Marketplace service exports and atomically stages a signed multi-product store transfer", async () => {
  const first = marketplaceProduct("portable-product", "1.0.0");
  const second = marketplaceProduct("portable-product-two", "2.0.0");
  let batchRequests: readonly FoundryConfigDraftCreateRequest[] = [];
  const service = createMarketplaceService(
    "unused",
    {
      stores: [
        { storeId: "source-store", projectId: "source-project", name: "Source", description: "Source", kind: "local", owner: "Source", tags: [], updatedAt: first.updatedAt },
        { storeId: "target-store", projectId: "target-project", name: "Target", description: "Target", kind: "local", owner: "Target", tags: [], updatedAt: first.updatedAt }
      ],
      products: [],
      productVersions: [first, second].map((product) => ({
        productId: product.productId,
        version: product.version,
        releaseChannel: product.releaseChannel,
        status: "available" as const,
        publishedAt: product.updatedAt,
        product
      }))
    },
    { namespace: "marketplace-store-content-transfer" },
    createMemoryPlatformPersistence(),
    {
      productTransferSigningKey: "b".repeat(32),
      productTransferSigningKeyId: "batch-transfer-key",
      foundryConfig: {
        createDraft: async () => { throw new Error("single draft path must not be used"); },
        createDrafts: async (bodies: readonly FoundryConfigDraftCreateRequest[]) => {
          batchRequests = bodies;
          return {
            drafts: bodies.map((body, index) => ({
              draftId: `batch-import-${index + 1}`,
              kind: body.kind,
              title: body.title,
              status: "draft" as const,
              revision: 1,
              createdAt: "2026-08-13T00:00:00.000Z",
              updatedAt: "2026-08-13T00:00:00.000Z",
              createdBy: body.createdBy ?? "",
              projectId: body.projectId,
              payload: body.payload,
              notes: body.notes ?? []
            }))
          };
        },
        listPublishedDrafts: async () => []
      } as never
    }
  );
  const exported = await service.exportStoreContent!(
    "source-store",
    { products: [first, second].map((product) => ({ productId: product.productId, version: product.version })) },
    { actor: "exporter", projectId: "source-project", organizationId: "org-a", spaceId: "space-a" }
  );
  const token = new URL(exported.downloadUrl, "http://marketplace.local").pathname.split("/").at(-1)!;
  const download = await service.downloadProductExport!(token, {
    actor: "exporter",
    projectId: "source-project",
    organizationId: "org-a",
    spaceId: "space-a"
  });
  const artifact = JSON.parse(download.body) as import("#shared/marketplace").MarketplaceStoreContentTransferArtifact;
  assert.equal(artifact.products.length, 2);
  const preview = await service.previewStoreContentImport!(
    "target-store",
    { artifact },
    { projectId: "target-project", organizationId: "org-a", spaceId: "space-a" }
  );
  assert.equal(preview.productCount, 2);
  const imported = await service.createStoreContentImportDrafts!(
    "target-store",
    { artifact, createdBy: "importer" },
    { projectId: "target-project", organizationId: "org-a", spaceId: "space-a" }
  );
  assert.deepEqual(imported.drafts.map((draft) => draft.draftId), ["batch-import-1", "batch-import-2"]);
  assert.equal(batchRequests.length, 2);
  assert.deepEqual(
    batchRequests.map((request) => ((request.payload as { marketplaceProduct: MarketplaceProduct }).marketplaceProduct.storeId)),
    ["target-store", "target-store"]
  );
});

function marketplaceProduct(productId = "portable-product", version = "1.0.0"): MarketplaceProduct {
  return {
    productId,
    storeId: "source-store",
    name: "Portable product",
    summary: "Portable",
    description: "Portable",
    category: "Applications",
    version,
    releaseChannel: "stable",
    icon: "application",
    tags: [],
    updatedAt: "2026-08-12T00:00:00.000Z",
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
