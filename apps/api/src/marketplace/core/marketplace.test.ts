import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { describe, it } from "node:test";
import type { OntologyRegistryResponse } from "#shared/ontology";
import { listFoundryConfigDrafts } from "../../platform/foundry-config/foundry_config.js";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { listPlatformDatasetKernelProjectionTestEntries } from "../../core/persistence/platform_dataset_kernel_projection_test_support.js";
import type { PlatformPersistenceWriteOperation } from "../../core/persistence/platform_persistence_service.js";
import {
  getMarketplaceCatalog,
  getMarketplaceInstallations,
  installMarketplaceProduct,
  listMarketplaceActiveInstallationsForProduct,
  listMarketplaceInstallations,
  listMarketplaceInstallationsPage,
  MarketplaceError,
  type MarketplaceCatalogSeed,
  type MarketplaceInstallation,
  type MarketplaceInstallRequest
} from "./marketplace.js";

describe("marketplace project scope", () => {
  it("reads catalog metadata without touching the installation ledger", async () => {
    const appRoot = await tempAppRoot();
    try {
      const response = await getMarketplaceCatalog(
        appRoot,
        marketplaceSeed(),
        {},
        undefined,
        {},
        { includeInstallations: false }
      );

      assert.ok(response.stores.length);
      assert.ok(response.products.length);
      assert.deepEqual(response.installations, []);
      assert.equal(response.storage, undefined);
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("requires PostgreSQL persistence for Marketplace installation state", async () => {
    const appRoot = await tempAppRoot();
    try {
      await assert.rejects(
        () => getMarketplaceCatalog(appRoot, marketplaceSeed()),
        /PostgreSQL persistence is required for Marketplace installations/
      );
      await assert.rejects(
        () => listMarketplaceInstallations(appRoot),
        /PostgreSQL persistence is required for Marketplace installations/
      );
      await assert.rejects(
        () => installMarketplaceProduct(
          appRoot,
          marketplaceSeed(),
          { productId: "quality-pack", projectId: "project-a", installedBy: "route-test" }
        ),
        /PostgreSQL persistence is required for Marketplace installations/
      );
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("rejects installs without an explicit project id", async () => {
    const appRoot = await tempAppRoot();
    const persistence = createMemoryPlatformPersistence();
    try {
      await assert.rejects(
        () => installMarketplaceProduct(appRoot, marketplaceSeed(), { productId: "quality-pack" }, {}, persistence),
        MarketplaceError
      );
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("rejects installs when body project does not match route scope", async () => {
    const appRoot = await tempAppRoot();
    const persistence = createMemoryPlatformPersistence();
    try {
      await assert.rejects(
        () => installMarketplaceProduct(
          appRoot,
          marketplaceSeed(),
          { productId: "quality-pack", projectId: "project-b", installedBy: "route-test" },
          {},
          persistence,
          { projectId: "project-a" }
        ),
        { status: 403 }
      );
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("rejects unsafe Action packages before writing installation state", async () => {
    const appRoot = await tempAppRoot();
    const persistence = createMemoryPlatformPersistence();
    const seed = marketplaceSeed();
    seed.products[0]!.content.actionTypes[0]!.definition.effects.push({
      id: "notify-one-user",
      kind: "notify",
      target: "Inspection",
      description: "Notify one user",
      notification: {
        recipients: [{ source: "static", userIds: ["user-one"] }]
      }
    });
    try {
      await assert.rejects(
        () => installMarketplaceProduct(
          appRoot,
          seed,
          {
            idempotencyKey: "unsafe-action-package-install-0001",
            productId: "quality-pack",
            projectId: "project-a",
            installedBy: "route-test"
          },
          {},
          persistence,
          { projectId: "project-a" }
        ),
        (error: unknown) =>
          error instanceof MarketplaceError
          && error.status === 422
          && /specific users/.test(error.message)
      );
      assert.deepEqual(
        await listMarketplaceInstallations(appRoot, {}, persistence, { projectId: "project-a" }),
        []
      );
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("rejects unsupported Ontology packages before writing installation state", async () => {
    const appRoot = await tempAppRoot();
    const persistence = createMemoryPlatformPersistence();
    const seed = marketplaceSeed();
    seed.products[0]!.content.ontologyObjects[0]!.definition.properties.push({
      id: "embedding",
      label: "Embedding",
      type: "vector"
    });
    try {
      await assert.rejects(
        () => installMarketplaceProduct(
          appRoot,
          seed,
          {
            idempotencyKey: "unsafe-ontology-package-install-0001",
            productId: "quality-pack",
            projectId: "project-a",
            installedBy: "route-test"
          },
          {},
          persistence,
          { projectId: "project-a" }
        ),
        (error: unknown) =>
          error instanceof MarketplaceError
          && error.status === 422
          && /unsupported Marketplace property types: vector/.test(error.message)
      );
      assert.deepEqual(
        await listMarketplaceInstallations(appRoot, {}, persistence, { projectId: "project-a" }),
        []
      );
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("writes installations and generated drafts into the requested project scope", async () => {
    const appRoot = await tempAppRoot();
    const persistence = createMemoryPlatformPersistence();
    try {
      const result = await installMarketplaceProduct(
        appRoot,
        marketplaceSeed(),
        marketplaceInstallRequest({ projectName: "Project A" }),
        {},
        persistence,
        { projectId: "project-a" },
        marketplaceInstallContext()
      );

      assert.equal(result.installation.projectId, "project-a");
      assert.equal(result.installation.projectName, "Project A");
      assert.equal(result.installation.status, "installing", JSON.stringify(result.installation.activation));
      assert.equal(result.installation.activation?.status, "pending_runtime_activation");
      assert.equal(result.installation.activation?.activeDraftIds.length, 0);
      assert.equal(result.installation.activation?.pendingDraftIds.length, 3);
      assert.equal(result.installation.activation?.failedDraftIds.length, 0);
      assert.equal(result.installation.resourceTransaction?.protocolVersion, "marketplace-resource-installation-v1");
      assert.equal(result.installation.resourceTransaction?.status, "awaiting_review");
      assert.equal(result.installation.resourceTransaction?.attempt, 1);
      assert.ok((result.installation.resourceTransaction?.operationCount ?? 0) > 0);
      const ontologyActivation = result.installation.activation?.drafts.find((draft) =>
        draft.kind === "ontology_object_type"
      );
      assert.equal(ontologyActivation?.status, "pending_review");
      assert.match(ontologyActivation?.reason ?? "", /require review/);
      assert.equal(result.storage?.readSurface.surfaceId, "marketplace.installations");
      assert.equal(result.storage?.readSurface.source, "marketplace_installations");
      assert.equal(result.storage?.activeView?.viewId, "marketplace-installations:active-view");
      assert.equal(result.storage?.activeView?.dataset.projectId, "project-a");
      assert.equal(result.storage?.activeView?.rowCount, 1);
      const installationKernelRead = result.storage?.kernelRead;
      assert.ok(installationKernelRead);
      assert.equal(installationKernelRead.kind, "marketplace_dataset_kernel_read_diagnostic");
      assert.equal(installationKernelRead.datasetId, "marketplace-installations");
      assert.equal(installationKernelRead.status, "ready");
      assert.equal(installationKernelRead.recommendedAction, "serve_current_view");
      assert.equal(installationKernelRead.activeViewTransactionId, result.storage?.activeView?.transactionId);
      assert.equal(result.writeProjection.projectionPlan.provider, "marketplace_installation");
      assert.equal(result.writeProjection.projectionPlan.status, "ready");
      assert.equal(result.writeProjection.activeView.dataset.datasetId, "marketplace-installations");
      assert.equal(result.writeProjection.activeView.dataset.projectId, "project-a");
      assert.equal(result.writeProjection.activeView.rowCount, 1);
      assert.equal(result.writeProjection.activeView.transactionId, result.writeProjection.transactions[0]?.transactionId);
      assert.equal(result.activeView.transactionId, result.writeProjection.activeView.transactionId);
      assert.equal(result.activeView.rowCount, 1);
      assert.equal(result.publishReceipt.kind, "platform_dataset_kernel_projection_publish_receipt");
      assert.equal(result.publishReceipt.provider, "marketplace_installation");
      assert.equal(result.publishReceipt.transactionId, result.writeProjection.transactions[0]?.transactionId);
      const receiptActiveView = result.publishReceipt.activeView;
      assert.ok(receiptActiveView);
      assert.equal(receiptActiveView.transactionId, result.activeView.transactionId);
      const installationEvent = result.writeProjection.rowEvents[0]?.payload.installation as MarketplaceInstallation | undefined;
      assert.equal(installationEvent?.installationId, result.installation.installationId);
      assert.equal(installationEvent?.status, "installing");
      assert.equal(result.writeProjection.rowEvents[0]?.schemaGovernance?.schemaDigest, result.writeProjection.schemaGovernance?.schemaDigest);
      assert.ok(result.writeProjection.rowEvents[0]?.lineage?.evidence.includes(
        `marketplace-installation:${result.installation.installationId}`
      ));
      assert.equal(result.storage?.activeView?.transactionId, result.writeProjection.activeView.transactionId);
      assert.equal((await listMarketplaceInstallations(appRoot, {}, persistence, { projectId: "project-a" })).length, 1);
      assert.equal((await listMarketplaceInstallations(appRoot, {}, persistence, { projectId: "project-b" })).length, 0);
      const persistedInstallations = await persistence.experience?.listMarketplaceInstallationsPage(
        "default",
        { projectId: "project-a", limit: 10 }
      );
      assert.deepEqual(persistedInstallations?.installations.map((installation) => ({
        installationId: installation.installationId,
        status: installation.status
      })), [{
        installationId: result.installation.installationId,
        status: "installing"
      }]);

      const drafts = await listFoundryConfigDrafts(appRoot, { limit: 20, projectId: "project-a" }, {}, persistence);
      assert.equal(drafts.length, 3);
      assert.deepEqual(new Set(drafts.map((draft) => draft.projectId)), new Set(["project-a"]));
      assert.deepEqual(
        drafts
          .filter((draft) => draft.kind === "ontology_object_type" || draft.kind === "action_type")
          .map((draft) => draft.status)
          .sort(),
        ["draft", "draft"]
      );
      assert.equal(drafts.find((draft) => draft.kind === "workspace")?.status, "draft");
      const objectPayload = drafts.find((draft) =>
        draft.kind === "ontology_object_type"
      )?.payload as {
        dataSources?: string[];
        properties?: Array<{ id?: string; sourceField?: string }>;
        marketplace?: { dataSourceResolutions?: unknown[] };
      };
      assert.deepEqual(objectPayload.dataSources, ["target-inspection-dataset"]);
      assert.deepEqual(
        objectPayload.properties?.map(({ id, sourceField }) => ({ id, sourceField })),
        [{
          id: "inspectionId",
          sourceField: "target_inspection_id"
        }, {
          id: "name",
          sourceField: "target_inspection_name"
        }]
      );
      assert.equal(objectPayload.marketplace?.dataSourceResolutions?.length, 1);
      const actionDraft = drafts.find((draft) => draft.kind === "action_type");
      const actionPayload = actionDraft?.payload as {
        id?: string;
        title?: string;
        riskLevel?: string;
        approvalRequired?: boolean;
        effects?: Array<{ id?: string; kind?: string }>;
        authorization?: { approvalGroups?: string[] };
        marketplace?: { dependencies?: { ontologyObjectTypeIds?: string[] } };
      };
      assert.equal(actionPayload.id, "review_inspection");
      assert.equal(actionPayload.title, "Review Inspection");
      assert.equal(actionPayload.riskLevel, "medium");
      assert.equal(actionPayload.approvalRequired, true);
      assert.deepEqual(actionPayload.effects, [{
        id: "review",
        kind: "update",
        target: "Inspection",
        targetObjectTypeId: "Inspection",
        description: "Review inspection"
      }]);
      assert.deepEqual(actionPayload.authorization?.approvalGroups, ["inspection-reviewers"]);
      assert.deepEqual(
        actionPayload.marketplace?.dependencies?.ontologyObjectTypeIds,
        ["Inspection"]
      );
      assert.equal(drafts.every((draft) => {
        const payload = draft.payload as { projectBinding?: { projectId?: string } };
        return payload.projectBinding?.projectId === "project-a";
      }), true);

      const ledger = await listPlatformDatasetKernelProjectionTestEntries(persistence);
      const marketplaceLedgers = ledger.filter((entry) =>
        entry.payload.provider === "marketplace_installation"
      );
      const marketplaceLedger = marketplaceLedgers[marketplaceLedgers.length - 1];
      assert.deepEqual(marketplaceLedgers.map((entry) => entry.payload.rowEventCount), [1]);
      assert.ok(marketplaceLedger);
      assert.equal(marketplaceLedger.payload.dataset.datasetId, "marketplace-installations");
      assert.equal(marketplaceLedger.payload.rowEventCount, 1);
      assert.equal(marketplaceLedger.payload.activeView.rowCount, 1);
      assert.equal(marketplaceLedger.payload.commitContract?.decision, "commit");

      const catalog = await getMarketplaceCatalog(
        appRoot,
        marketplaceSeed(),
        {},
        persistence,
        { projectId: "project-a" }
      );
      assert.equal(catalog.storage?.readSurface.surfaceId, "marketplace.catalog");
      assert.equal(catalog.storage?.readSurface.source, "marketplace_catalog");
      assert.equal(catalog.storage?.activeView?.viewId, "marketplace-installations:active-view");
      const catalogKernelRead = catalog.storage?.kernelRead;
      assert.ok(catalogKernelRead);
      assert.equal(catalogKernelRead.status, "ready");
      assert.equal(catalogKernelRead.recommendedAction, "serve_current_view");

      const installationsResponse = await getMarketplaceInstallations(
        appRoot,
        {},
        persistence,
        { projectId: "project-a" }
      );
      assert.equal(installationsResponse.storage?.readSurface.surfaceId, "marketplace.installations");
      assert.equal(installationsResponse.storage?.readSurface.source, "marketplace_installations");
      assert.equal(installationsResponse.storage?.activeView?.rowCount, 1);
      const installationsKernelRead = installationsResponse.storage?.kernelRead;
      assert.ok(installationsKernelRead);
      assert.equal(installationsKernelRead.status, "ready");
      assert.equal(installationsKernelRead.recommendedAction, "serve_current_view");
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("surfaces Marketplace installation read-plan repair diagnostics", async () => {
    const appRoot = await tempAppRoot();
    const persistence = createMemoryPlatformPersistence();
    try {
      const response = await getMarketplaceInstallations(
        appRoot,
        {},
        persistence,
        { projectId: "project-a" }
      );

      assert.deepEqual(response.items, []);
      assert.equal(response.storage?.activeView, undefined);
      const missingKernelRead = response.storage?.kernelRead;
      assert.ok(missingKernelRead);
      assert.equal(missingKernelRead.kind, "marketplace_dataset_kernel_read_diagnostic");
      assert.equal(missingKernelRead.datasetId, "marketplace-installations");
      assert.match(missingKernelRead.planId, /dataset-kernel:read:marketplace-installations/);
      assert.equal(missingKernelRead.status, "missing_active_view");
      assert.equal(missingKernelRead.recommendedAction, "refresh_materialization");
      assert.equal(missingKernelRead.failedProofStep, "active_view");
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("reads Marketplace installation current state from dedicated paged persistence", async () => {
    const appRoot = await tempAppRoot();
    const persistence = createMemoryPlatformPersistence();
    try {
      const installations = Array.from({ length: 620 }, (_, index) =>
        marketplaceInstallation(index)
      );
      await persistence.writeBatch(installations.map((installation): PlatformPersistenceWriteOperation => ({
        kind: "marketplace-installation.upsert",
        namespace: "default",
        installation
      })));

      const response = await listMarketplaceInstallations(
        appRoot,
        {},
        persistence,
        { projectId: "project-a" }
      );
      const marketplaceLedgers = (await listPlatformDatasetKernelProjectionTestEntries(persistence))
        .filter((entry) => entry.payload.provider === "marketplace_installation");

      assert.equal(response.length, 620);
      assert.equal(response[0]?.installationId, "direct-installation-0619");
      assert.equal(response[619]?.installationId, "direct-installation-0000");
      assert.equal(marketplaceLedgers.length, 0);
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("pages every active installation when checking a product-wide singleton constraint", async () => {
    const appRoot = await tempAppRoot();
    const persistence = createMemoryPlatformPersistence();
    try {
      const installations = Array.from({ length: 620 }, (_, index) =>
        marketplaceInstallation(index)
      );
      await persistence.writeBatch(installations.map((installation): PlatformPersistenceWriteOperation => ({
        kind: "marketplace-installation.upsert",
        namespace: "default",
        installation
      })));

      const active = await listMarketplaceActiveInstallationsForProduct(
        "quality-pack",
        {},
        persistence,
        { projectId: "project-a" }
      );

      assert.equal(active.length, 620);
      assert.equal(active[0]?.installationId, "direct-installation-0619");
      assert.equal(active[619]?.installationId, "direct-installation-0000");
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("exposes a bounded Marketplace installation page without draining the ledger", async () => {
    const appRoot = await tempAppRoot();
    const persistence = createMemoryPlatformPersistence();
    try {
      const installations = Array.from({ length: 3 }, (_, index) => marketplaceInstallation(index));
      await persistence.writeBatch(installations.map((installation): PlatformPersistenceWriteOperation => ({
        kind: "marketplace-installation.upsert",
        namespace: "default",
        installation
      })));

      const firstPage = await listMarketplaceInstallationsPage(
        appRoot,
        {},
        persistence,
        { projectId: "project-a" },
        { limit: 2 }
      );
      assert.deepEqual(firstPage.items.map((item) => item.installationId), [
        "direct-installation-0002",
        "direct-installation-0001"
      ]);
      assert.deepEqual(firstPage.page, {
        limit: 2,
        nextCursor: {
          installedAt: installations[1]!.installedAt,
          installationId: installations[1]!.installationId
        }
      });

      const secondPage = await listMarketplaceInstallationsPage(
        appRoot,
        {},
        persistence,
        { projectId: "project-a" },
        { limit: 2, cursor: firstPage.page!.nextCursor }
      );
      assert.deepEqual(secondPage.items.map((item) => item.installationId), [
        "direct-installation-0000"
      ]);
      assert.deepEqual(secondPage.page, { limit: 2, nextCursor: null });
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("reports the bounded catalog installation page limit", async () => {
    const appRoot = await tempAppRoot();
    const persistence = createMemoryPlatformPersistence();
    try {
      const response = await getMarketplaceCatalog(
        appRoot,
        marketplaceSeed(),
        {},
        persistence,
        { projectId: "project-a" },
        { installationPage: { limit: 999 } }
      );
      assert.deepEqual(response.installationPage, { limit: 500, nextCursor: null });
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("pushes installation status filters into the paged read contract", async () => {
    const appRoot = await tempAppRoot();
    const persistence = createMemoryPlatformPersistence();
    try {
      const installed = marketplaceInstallation(0);
      const installing = { ...marketplaceInstallation(1), status: "installing" as const };
      await persistence.writeBatch([installed, installing].map((installation): PlatformPersistenceWriteOperation => ({
        kind: "marketplace-installation.upsert",
        namespace: "default",
        installation
      })));

      const page = await listMarketplaceInstallationsPage(
        appRoot,
        {},
        persistence,
        { projectId: "project-a" },
        { limit: 1, status: "installing" }
      );
      assert.deepEqual(page.items.map((item) => item.installationId), [installing.installationId]);
      assert.deepEqual(page.page, { limit: 1, nextCursor: null });
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("keeps install validation reads targeted without reading the project projection view", async () => {
    const appRoot = await tempAppRoot();
    const persistence = createMemoryPlatformPersistence();
    const experience = persistence.experience;
    assert.ok(experience);
    const pageOptions: Array<Record<string, unknown>> = [];
    const listPage = experience.listMarketplaceInstallationsPage.bind(experience);
    experience.listMarketplaceInstallationsPage = async (namespace, options = {}) => {
      pageOptions.push({ ...options });
      return listPage(namespace, options);
    };
    try {
      const historicalInstallations = Array.from({ length: 620 }, (_, index) => ({
        ...marketplaceInstallation(index),
        status: "superseded" as const,
        supersededByInstallationId: "current-installation"
      }));
      await persistence.writeBatch(historicalInstallations.map((installation): PlatformPersistenceWriteOperation => ({
        kind: "marketplace-installation.upsert",
        namespace: "default",
        installation
      })));

      const result = await installMarketplaceProduct(
        appRoot,
        marketplaceSeed(),
        marketplaceInstallRequest({ activationMode: "draft_only" }),
        {},
        persistence,
        { projectId: "project-a" },
        marketplaceInstallContext()
      );

      const exactReadIndex = pageOptions.findIndex((options) =>
        options.installationId === result.installation.installationId
      );
      const projectionReadIndex = pageOptions.findIndex((options) =>
        options.installationId === undefined
        && options.status === undefined
        && options.statuses === undefined
        && options.productId === undefined
      );
      assert.ok(exactReadIndex >= 0, JSON.stringify(pageOptions));
      assert.equal(projectionReadIndex, -1, JSON.stringify(pageOptions));
      assert.equal(result.activeView.rowCount, historicalInstallations.length + 1);
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("fails closed when the Marketplace installation cursor does not advance", async () => {
    const appRoot = await tempAppRoot();
    const persistence = createMemoryPlatformPersistence();
    const experience = persistence.experience;
    assert.ok(experience);
    const repeatedCursor = {
      installedAt: "2026-07-22T00:00:00.000Z",
      installationId: "installation-stalled"
    };
    experience.listMarketplaceInstallationsPage = async () => ({
      installations: [],
      nextCursor: repeatedCursor
    });
    try {
      await assert.rejects(
        listMarketplaceInstallations(appRoot, {}, persistence, { projectId: "project-a" }),
        /Marketplace installation pagination cursor did not advance/
      );
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("keeps generated assets in review when draft-only activation is requested", async () => {
    const appRoot = await tempAppRoot();
    const persistence = createMemoryPlatformPersistence();
    try {
      const result = await installMarketplaceProduct(
        appRoot,
        marketplaceSeed(),
        marketplaceInstallRequest({
          projectName: "Project A",
          activationMode: "draft_only"
        }),
        {},
        persistence,
        { projectId: "project-a" },
        marketplaceInstallContext()
      );

      assert.equal(result.installation.status, "installed", JSON.stringify(result.installation.activation));
      assert.equal(result.installation.activation?.mode, "draft_only");
      assert.equal(result.installation.activation?.status, "draft_only");
      assert.equal(result.installation.activation?.activeDraftIds.length, 0);
      assert.equal(result.installation.activation?.pendingDraftIds.length, 3);

      const drafts = await listFoundryConfigDrafts(appRoot, { limit: 20, projectId: "project-a" }, {}, persistence);
      assert.deepEqual(new Set(drafts.map((draft) => draft.status)), new Set(["draft"]));
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("atomically supersedes a singleton source after each completed version transition", async () => {
    const appRoot = await tempAppRoot();
    const persistence = createMemoryPlatformPersistence();
    const seed = marketplaceSeed();
    const baseProduct = seed.products![0]!;
    const versions = ["1.0.0", "2.0.0", "3.0.0"];
    seed.products = [{ ...baseProduct, installationMode: "singleton" }];
    seed.productVersions = versions.map((version) => ({
      productId: baseProduct.productId,
      version,
      releaseChannel: baseProduct.releaseChannel,
      status: "available" as const,
      publishedAt: `2026-08-0${Number(version[0])}T00:00:00.000Z`,
      product: {
        ...baseProduct,
        version,
        installationMode: "singleton" as const
      }
    }));
    try {
      const first = await installMarketplaceProduct(
        appRoot,
        seed,
        marketplaceInstallRequest({
          version: "1.0.0",
          installationMode: "singleton",
          activationMode: "draft_only"
        }),
        {},
        persistence,
        { projectId: "project-a" },
        marketplaceInstallContext()
      );
      const second = await installMarketplaceProduct(
        appRoot,
        seed,
        marketplaceInstallRequest({
          version: "2.0.0",
          installationMode: "singleton",
          operation: "upgrade",
          sourceInstallationId: first.installation.installationId,
          activationMode: "draft_only"
        }),
        {},
        persistence,
        { projectId: "project-a" },
        marketplaceInstallContext()
      );
      const third = await installMarketplaceProduct(
        appRoot,
        seed,
        marketplaceInstallRequest({
          version: "3.0.0",
          installationMode: "singleton",
          operation: "upgrade",
          sourceInstallationId: second.installation.installationId,
          activationMode: "draft_only"
        }),
        {},
        persistence,
        { projectId: "project-a" },
        marketplaceInstallContext()
      );

      const installations = await listMarketplaceInstallations(
        appRoot,
        {},
        persistence,
        { projectId: "project-a" }
      );
      assert.deepEqual(
        installations
          .sort((left, right) => left.version.localeCompare(right.version))
          .map((installation) => ({
            version: installation.version,
            status: installation.status,
            supersededByInstallationId: installation.supersededByInstallationId
          })),
        [
          {
            version: "1.0.0",
            status: "superseded",
            supersededByInstallationId: second.installation.installationId
          },
          {
            version: "2.0.0",
            status: "superseded",
            supersededByInstallationId: third.installation.installationId
          },
          {
            version: "3.0.0",
            status: "installed",
            supersededByInstallationId: undefined
          }
        ]
      );
      assert.equal(third.activeView.rowCount, 3);
      assert.equal(third.installation.transition?.sourceInstallationId, second.installation.installationId);
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("projects marketplace installation events against the current installation active view", async () => {
    const appRoot = await tempAppRoot();
    const persistence = createMemoryPlatformPersistence();
    try {
      const first = await installMarketplaceProduct(
        appRoot,
        marketplaceSeed(),
        marketplaceInstallRequest({ projectName: "Project A" }),
        {},
        persistence,
        { projectId: "project-a" },
        marketplaceInstallContext()
      );
      const second = await installMarketplaceProduct(
        appRoot,
        marketplaceSeed(),
        marketplaceInstallRequest({ projectName: "Project A" }),
        {},
        persistence,
        { projectId: "project-a" },
        marketplaceInstallContext()
      );
      const third = await installMarketplaceProduct(
        appRoot,
        marketplaceSeed(),
        marketplaceInstallRequest({ projectName: "Project B" }),
        {},
        persistence,
        { projectId: "project-b" },
        marketplaceInstallContext()
      );

      const ledger = (await listPlatformDatasetKernelProjectionTestEntries(persistence))
        .filter((entry) => entry.payload.provider === "marketplace_installation");
      assert.equal(ledger.length, 3);
      assert.deepEqual(ledger.map((entry) => entry.payload.rowEventCount), [1, 1, 1]);
      assert.deepEqual(ledger.map((entry) => entry.payload.activeView.rowCount), [1, 2, 1]);
      assert.deepEqual(ledger.map((entry) => entry.payload.dataset.projectId), [
        "project-a",
        "project-a",
        "project-b"
      ]);
      assert.deepEqual(ledger.map((entry) => entry.payload.commitContract?.decision), [
        "commit", "commit", "commit"
      ]);
      assert.equal(ledger.every((entry) => Boolean(entry.payload.lineage.recordId)), true);
      assert.equal(ledger.every((entry) => entry.payload.writeProjection === undefined), true);

      const installationsResponse = await getMarketplaceInstallations(
        appRoot,
        {},
        persistence,
        { projectId: "project-a" }
      );
      assert.equal(installationsResponse.items.length, 2);
      assert.deepEqual(installationsResponse.items.map((installation) => installation.status), ["installing", "installing"]);
      assert.equal(
        installationsResponse.storage?.activeView?.rowCount,
        2,
        JSON.stringify(installationsResponse.storage)
      );
      assert.equal(installationsResponse.storage?.activeView?.dataset.projectId, "project-a");

      const otherProjectInstallationsResponse = await getMarketplaceInstallations(
        appRoot,
        {},
        persistence,
        { projectId: "project-b" }
      );
      assert.equal(otherProjectInstallationsResponse.items.length, 1);
      assert.equal(otherProjectInstallationsResponse.storage?.activeView?.rowCount, 1);
      assert.equal(otherProjectInstallationsResponse.storage?.activeView?.dataset.projectId, "project-b");
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("keeps Marketplace installation DatasetKernel views isolated by tenant", async () => {
    const appRoot = await tempAppRoot();
    const basePersistence = createMemoryPlatformPersistence();
    const writeBatches: PlatformPersistenceWriteOperation[][] = [];
    const persistence = {
      ...basePersistence,
      writeBatch: async (operations: PlatformPersistenceWriteOperation[]): Promise<void> => {
        writeBatches.push(operations);
        await basePersistence.writeBatch(operations);
      }
    };
    const tenantA = { organizationId: "org-a", spaceId: "space-a" };
    const tenantB = { organizationId: "org-b", spaceId: "space-b" };
    try {
      await installMarketplaceProduct(
        appRoot,
        marketplaceSeed(),
        marketplaceInstallRequest({ projectName: "Project A", installedBy: "route-test-a" }),
        {},
        persistence,
        { projectId: "project-a", ...tenantA },
        marketplaceInstallContext()
      );
      await installMarketplaceProduct(
        appRoot,
        marketplaceSeed(),
        marketplaceInstallRequest({ projectName: "Project A", installedBy: "route-test-b" }),
        {},
        persistence,
        { projectId: "project-a", ...tenantB },
        marketplaceInstallContext()
      );

      const tenantAInstallations = await getMarketplaceInstallations(
        appRoot,
        {},
        persistence,
        { projectId: "project-a", ...tenantA }
      );
      const tenantBInstallations = await getMarketplaceInstallations(
        appRoot,
        {},
        persistence,
        { projectId: "project-a", ...tenantB }
      );
      const defaultInstallations = await getMarketplaceInstallations(
        appRoot,
        {},
        persistence,
        { projectId: "project-a" }
      );
      const ledgerA = await listPlatformDatasetKernelProjectionTestEntries(persistence, tenantA);
      const ledgerB = await listPlatformDatasetKernelProjectionTestEntries(persistence, tenantB);
      const tenantADrafts = await listFoundryConfigDrafts(appRoot, {
        limit: 20,
        projectId: "project-a",
        ...tenantA
      }, {}, persistence);
      const tenantBDrafts = await listFoundryConfigDrafts(appRoot, {
        limit: 20,
        projectId: "project-a",
        ...tenantB
      }, {}, persistence);
      const defaultDrafts = await listFoundryConfigDrafts(appRoot, {
        limit: 20,
        projectId: "project-a"
      }, {}, persistence);

      assert.deepEqual(tenantAInstallations.items.map((installation) => installation.installedBy), ["route-test-a"]);
      assert.deepEqual(tenantBInstallations.items.map((installation) => installation.installedBy), ["route-test-b"]);
      assert.deepEqual(defaultInstallations.items, []);
      assert.equal(tenantADrafts.length, 3);
      assert.equal(tenantBDrafts.length, 3);
      assert.deepEqual(defaultDrafts, []);
      assert.equal(tenantAInstallations.storage?.activeView?.dataset.projectId, "project-a");
      assert.equal(tenantBInstallations.storage?.activeView?.dataset.projectId, "project-a");
      assert.equal(tenantAInstallations.storage?.activeView?.rowCount, 1);
      assert.equal(tenantBInstallations.storage?.activeView?.rowCount, 1);
      assert.deepEqual(
        ledgerA
          .filter((entry) => entry.payload.provider === "marketplace_installation")
          .map((entry) => entry.payload.activeView.rowCount),
        [1]
      );
      assert.deepEqual(
        ledgerB
          .filter((entry) => entry.payload.provider === "marketplace_installation")
          .map((entry) => entry.payload.activeView.rowCount),
        [1]
      );
      const installEvents = writeBatches
        .flat()
        .filter((operation) => operation.kind === "event.append")
        .map((operation) => operation.event)
        .filter((event) => event.area === "marketplace" && event.eventType === "marketplace.product.installed");
      assert.deepEqual(installEvents.map((event) => ({
        organizationId: event.organizationId,
        spaceId: event.spaceId,
        projectId: event.payload.projectId
      })), [
        { organizationId: "org-a", spaceId: "space-a", projectId: "project-a" },
        { organizationId: "org-b", spaceId: "space-b", projectId: "project-a" }
      ]);
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

});

async function tempAppRoot(): Promise<string> {
  return mkdtemp(join(tmpdir(), "foundry-platform-marketplace-"));
}

function marketplaceSeed(): MarketplaceCatalogSeed {
  return {
    stores: [{
      storeId: "local",
      name: "Local",
      description: "Local marketplace store",
      kind: "local",
      owner: "platform",
      tags: [],
      updatedAt: "2026-06-01T00:00:00.000Z"
    }],
    products: [{
      productId: "quality-pack",
      storeId: "local",
      name: "Quality Pack",
      summary: "Quality ontology and action assets",
      description: "Installs quality assets.",
      category: "Quality",
      version: "1.0.0",
      releaseChannel: "stable",
      icon: "cube",
      tags: [],
      updatedAt: "2026-06-01T00:00:00.000Z",
      builder: "platform",
      content: {
        ontologyObjects: [{
          definition: {
            id: "Inspection",
            label: "Inspection",
            description: "A packaged quality inspection.",
            category: "Quality",
            primaryKey: "inspectionId",
            displayField: "name",
            dataSources: ["inspection-dataset"],
            properties: [{
              id: "inspectionId",
              label: "Inspection ID",
              type: "string",
              required: true,
              sourceField: "inspection_id"
            }, {
              id: "name",
              label: "Name",
              type: "string",
              sourceField: "inspection_name"
            }],
            tools: [],
            sourceBlueprint: {
              kind: "batch"
            }
          },
          datasourceMode: "batch"
        }],
        actionTypes: [{
          definition: {
            id: "review_inspection",
            version: "1.0.0",
            title: "Review Inspection",
            description: "Review one packaged Inspection object.",
            operation: "review_inspection",
            objectTypes: ["Inspection"],
            ontology: {
              primaryObjectType: "Inspection",
              affectedObjectTypes: ["Inspection"],
              effectObjectTypes: ["Inspection"]
            },
            riskLevel: "medium",
            executionMode: "proposal_only",
            approvalRequired: true,
            realWriteEnvironmentFlag: "PLATFORM_ENABLE_REAL_WRITES",
            parameters: [],
            validationRules: [],
            effects: [{
              id: "review",
              kind: "update",
              target: "Inspection",
              targetObjectTypeId: "Inspection",
              description: "Review inspection"
            }],
            requiredToolboxes: [],
            authorization: {
              approvalGroups: ["inspection-reviewers"]
            },
            guardrails: []
          },
          dependencies: {
            ontologyObjectTypeIds: ["Inspection"],
            interfaceIds: [],
            structTypeIds: [],
            functionIds: [],
            scheduleRids: [],
            workshopModuleIds: []
          }
        }],
        toolboxes: [],
        scenarios: [],
        codeTemplates: [],
        dataSources: []
      },
      inputs: [{
        id: "data-source:inspection-dataset",
        label: "Inspection datasource",
        type: "data_source",
        required: true,
        dataSourceDependency: {
          sourceDataSourceId: "inspection-dataset",
          objectMappings: [{
            objectTypeId: "Inspection",
            sourceMappingId: "packaged-inspection-mapping",
            columns: [{
              propertyId: "inspectionId",
              propertyType: "string",
              sourceField: "inspection_id",
              sourceType: "string",
              nullable: false
            }, {
              propertyId: "name",
              propertyType: "string",
              sourceField: "inspection_name",
              sourceType: "string",
              nullable: true
            }]
          }]
        }
      }],
      changelog: []
    }]
  };
}

function marketplaceInstallation(index: number): MarketplaceInstallation {
  return {
    installationId: `direct-installation-${index.toString().padStart(4, "0")}`,
    productId: "quality-pack",
    productName: "Quality Pack",
    version: "1.0.0",
    projectId: "project-a",
    projectName: "Project A",
    status: "installed",
    installedAt: new Date(Date.UTC(2026, 5, 1, 0, 0, index)).toISOString(),
    installedBy: "persistence-test",
    inputValues: {},
    generatedDraftIds: []
  };
}

let marketplaceInstallRequestSequence = 0;

function marketplaceInstallRequest(
  overrides: Partial<MarketplaceInstallRequest> = {}
): MarketplaceInstallRequest {
  marketplaceInstallRequestSequence += 1;
  return {
    idempotencyKey: `marketplace-test-install-${String(marketplaceInstallRequestSequence).padStart(4, "0")}`,
    productId: "quality-pack",
    installedBy: "route-test",
    dataSourceBindings: {
      "data-source:inspection-dataset": {
        dataSourceId: "target-inspection-dataset",
        sourceMappingId: "target-inspection-mapping",
        columnMappings: {
          inspection_id: "target_inspection_id",
          inspection_name: "target_inspection_name"
        }
      }
    },
    ...overrides
  };
}

function marketplaceInstallContext() {
  return {
    ontologyRegistryForScope: async () => marketplaceTargetOntology()
  };
}

function marketplaceTargetOntology(): OntologyRegistryResponse {
  return {
    dataSources: [{
      id: "target-inspection-dataset",
      label: "Target inspection dataset",
      kind: "dataset",
      status: "ready",
      description: "Target inspection dataset",
      evidence: []
    }],
    sourceMappings: [{
      id: "target-inspection-mapping",
      label: "Target inspection mapping",
      description: "Target inspection mapping",
      sourceId: "target-inspection-source",
      artifactId: "target-inspection-artifact",
      entityId: "target-inspection-entity",
      dataSourceId: "target-inspection-dataset",
      fieldFingerprint: "target-inspection-v1",
      status: "ready",
      targetObjectTypeId: "Inspection",
      fields: [{
        sourceField: "target_inspection_id",
        sourceType: "string",
        targetPropertyId: "inspectionId",
        nullable: false
      }, {
        sourceField: "target_inspection_name",
        sourceType: "string",
        targetPropertyId: "name",
        nullable: true
      }],
      evidence: []
    }]
  } as unknown as OntologyRegistryResponse;
}
