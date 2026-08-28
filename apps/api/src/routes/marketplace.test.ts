import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import type {
  MarketplaceCatalogOptions,
  MarketplaceCatalogResponse,
  MarketplaceInstallation,
  MarketplaceInstallationPageOptions,
  MarketplaceInstallationResponse,
  MarketplaceInstallationsResponse,
  MarketplaceProduct,
  MarketplaceStore,
} from "#shared/marketplace";
import {
  platformDatasetKernelMarketplaceStorageMetadata,
  platformDatasetKernelWriteProjectionFromMarketplaceInstallations,
} from "#shared/platform-dataset-kernel";
import { platformDatasetKernelProjectionPublishReceiptFromActiveView } from "../core/persistence/platform_dataset_kernel_projection_receipt.js";
import type { PlatformMarketplaceService } from "../core/runtime/platform_runtime_services.js";
import { routeErrorBody, routeErrorStatus } from "../http/route_helpers.js";
import {
  PLATFORM_PERMISSION_FOUNDRY_DATA_GET_FILES,
  PLATFORM_PERMISSION_MARKETPLACE_EXPORT_BLOCK_SET,
  PLATFORM_PERMISSION_MARKETPLACE_IMPORT_WITH_PROVENANCE,
  PLATFORM_PERMISSION_MARKETPLACE_MANAGE_FOUNDRY_PRODUCTS,
  type PlatformAuthService,
} from "../platform/identity/platform_auth.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectRecord,
  PlatformProjectRole,
  PlatformProjectService,
} from "../platform/projects/platform_project_contract.js";
import { handleMarketplaceRoutes } from "./marketplace.js";

type JsonObject = Record<string, unknown>;
const TEST_MARKETPLACE_TENANT = {
  organizationId: "org-marketplace-routes-test",
  spaceId: "space-marketplace-routes-test",
} as const;

interface ApiResponse {
  status: number;
  body: JsonObject;
  headers: Headers;
}

describe("marketplace routes", () => {
  it("requires verified sessions before exposing marketplace metadata", async () => {
    let catalogCalls = 0;
    let catalogOptions: MarketplaceCatalogOptions | undefined;
    const marketplace: PlatformMarketplaceService = {
      forTenant: () => marketplace,
      catalog: async (_scope, options) => {
        catalogCalls += 1;
        catalogOptions = options;
        return {
          ...marketplaceCatalog(),
          installations:
            options?.includeInstallations === false
              ? []
              : [marketplaceInstallResponse().installation],
        };
      },
      stores: async () => [],
      products: async () => [],
      product: async () => marketplaceProduct(),
      authoringOptions: async () => ({
        applications: [],
        actionTypes: [],
        ontologyObjectTypes: [],
      }),
      previewProduct: async () => {
        throw new Error("not used");
      },
      createProductDraft: async () => {
        throw new Error("not used");
      },
      installations: async () => [],
      preflightInstall: async () => marketplacePreflightResponse(),
      install: async () => marketplaceInstallResponse(),
    };

    await withMarketplaceApi(
      marketplace,
      async ({ request }) => {
        const response = await request("/api/marketplace");
        assert.equal(response.status, 401);
        assert.equal(response.body.error, "authentication required");
        assert.equal(catalogCalls, 0);
      },
      {
        auth: null,
      },
    );

    await withMarketplaceApi(marketplace, async ({ request }) => {
      let response = await request("/api/marketplace");
      assert.equal(response.status, 200);
      assert.equal((response.body.products as unknown[]).length, 1);
      assert.equal(catalogCalls, 1);

      response = await request(
        "/api/marketplace?limit=2&cursorInstalledAt=2026-07-01T00%3A00%3A00.000Z&cursorInstallationId=cursor-installation",
      );
      assert.equal(response.status, 200);
      assert.equal(catalogCalls, 2);
      assert.deepEqual(catalogOptions, {
        installationPage: {
          limit: 2,
          cursor: {
            installedAt: "2026-07-01T00:00:00.000Z",
            installationId: "cursor-installation",
          },
        },
      });
    });

    await withMarketplaceApi(
      marketplace,
      async ({ request }) => {
        const response = await request("/api/marketplace");
        assert.equal(response.status, 200);
        assert.deepEqual(response.body.installations, []);
        assert.deepEqual(catalogOptions, { includeInstallations: false });

        const paged = await request("/api/marketplace?limit=1");
        assert.equal(paged.status, 403);
        assert.equal(
          paged.body.error,
          "global Marketplace installation reads require platform admin permission",
        );
      },
      {
        auth: authService("member"),
      },
    );
  });

  it("requires platform admin permission for global installation reads", async () => {
    let installationReads = 0;
    let installationPageReads = 0;
    let pageOptions: MarketplaceInstallationPageOptions | undefined;
    const marketplace: PlatformMarketplaceService = {
      forTenant: () => marketplace,
      catalog: async () => marketplaceCatalog(),
      stores: async () => [],
      products: async () => [],
      product: async () => marketplaceProduct(),
      authoringOptions: async () => ({
        applications: [],
        actionTypes: [],
        ontologyObjectTypes: [],
      }),
      previewProduct: async () => {
        throw new Error("not used");
      },
      createProductDraft: async () => {
        throw new Error("not used");
      },
      installations: async () => {
        installationReads += 1;
        return [marketplaceInstallResponse().installation];
      },
      installationsPage: async (_scope, options) => {
        installationPageReads += 1;
        pageOptions = options;
        return {
          items: [marketplaceInstallResponse().installation],
          page: {
            limit: options?.limit ?? 100,
            nextCursor: null,
          },
        };
      },
      preflightInstall: async () => marketplacePreflightResponse(),
      install: async () => marketplaceInstallResponse(),
    };

    await withMarketplaceApi(
      marketplace,
      async ({ request }) => {
        const response = await request("/api/marketplace/installations");
        assert.equal(response.status, 403);
        assert.equal(
          response.body.error,
          "marketplace global access requires platform admin permission",
        );
        assert.equal(installationReads, 0);
      },
      {
        auth: authService("member"),
      },
    );

    await withMarketplaceApi(marketplace, async ({ request }) => {
      let response = await request("/api/marketplace/installations");
      assert.equal(response.status, 200);
      assert.equal((response.body.items as unknown[]).length, 1);
      assert.equal(installationReads, 1);

      response = await request(
        "/api/marketplace/installations?limit=2&status=installing&productId=product-one&cursorInstalledAt=2026-07-01T00%3A00%3A00.000Z&cursorInstallationId=cursor-installation",
      );
      assert.equal(response.status, 200);
      assert.equal((response.body.items as unknown[]).length, 1);
      assert.equal(installationPageReads, 1);
      assert.deepEqual(pageOptions, {
        limit: 2,
        status: "installing",
        productId: "product-one",
        cursor: {
          installedAt: "2026-07-01T00:00:00.000Z",
          installationId: "cursor-installation",
        },
      });
    });
  });

  it("requires project access for scoped marketplace catalog and installation operations", async () => {
    const catalogScopes: unknown[] = [];
    const installationScopes: unknown[] = [];
    const reconciliationScopes: unknown[] = [];
    const preflightScopes: unknown[] = [];
    const verifiedProjectAccess: PlatformProjectAccessOptions[] = [];
    const uninstallProjectAccess: PlatformProjectAccessOptions[] = [];
    const batchTargetProjects: string[][] = [];
    const linkedCandidateLookups: Array<{
      downstreamProductId: string;
      downstreamVersion: string | undefined;
      projectIds: string[];
    }> = [];
    const boundTenants: unknown[] = [];
    const lockProjectScopes: unknown[] = [];
    let installedBy: string | undefined;
    let lockedBy: string | undefined;
    let reconciledBy: string | undefined;
    let unlockedBy: string | undefined;
    let placeholderActor: string | undefined;
    let installationDraftActor: string | undefined;
    const installationDraftScopes: unknown[] = [];
    const marketplace: PlatformMarketplaceService = {
      forTenant: (tenant) => {
        boundTenants.push(tenant);
        return marketplace;
      },
      catalog: async (scope) => {
        catalogScopes.push(scope);
        return marketplaceCatalog();
      },
      stores: async () => [],
      products: async () => [],
      product: async () => marketplaceProduct(),
      authoringOptions: async () => ({
        applications: [],
        actionTypes: [],
        ontologyObjectTypes: [],
      }),
      previewProduct: async () => {
        throw new Error("not used");
      },
      createProductDraft: async () => {
        throw new Error("not used");
      },
      installations: async (scope) => {
        installationScopes.push(scope);
        return [marketplaceInstallResponse().installation];
      },
      installationDrafts: async (projectId, scope) => {
        installationDraftScopes.push(scope);
        return { drafts: [marketplaceInstallationDraft(projectId)], truncated: false };
      },
      saveInstallationDraft: async (body, actor, scope) => {
        installationDraftActor = actor;
        installationDraftScopes.push(scope);
        return marketplaceInstallationDraft(body.projectId ?? "project-one");
      },
      archiveInstallationDraft: async (_draftId, projectId, actor, scope) => {
        installationDraftActor = actor;
        installationDraftScopes.push(scope);
        return { ...marketplaceInstallationDraft(projectId), status: "archived" };
      },
      linkedInstallationCandidates: async (downstreamProductId, downstreamVersion, projectIds) => {
        linkedCandidateLookups.push({ downstreamProductId, downstreamVersion, projectIds });
        const installation = {
          ...marketplaceInstallResponse().installation,
          installationId: "install-reference",
          productId: "ontology-pack",
          productName: "Ontology Pack",
          projectId: "project-two",
          projectName: "Project Two",
        };
        return {
          downstreamProductId,
          downstreamVersion: downstreamVersion ?? "1.0.0",
          linkedProducts: [{
            upstreamProductId: "ontology-pack",
            upstreamProductName: "Ontology Pack",
            upstreamStoreId: "local",
            versionRange: "^1.0.0",
            required: true,
            newInstallationAllowed: true,
            newInstallationVersion: "1.0.0",
            newInstallationMissingInputIds: [],
            candidates: [{
              installation,
              status: "compatible",
              referenceAllowed: true,
              upgradeAllowed: false,
              upgradeMissingInputIds: [],
            }],
          }],
        };
      },
      preflightInstall: async (_request, scope, projectAccess) => {
        preflightScopes.push(scope);
        if (projectAccess) verifiedProjectAccess.push(projectAccess);
        return marketplacePreflightResponse();
      },
      preflightBatch: async (request, _scope, projectAccess) => {
        const projectIds = projectAccess && "byProjectId" in projectAccess
          ? Object.keys(projectAccess.byProjectId)
          : [];
        batchTargetProjects.push(projectIds);
        return {
          ok: true,
          status: "ready",
          projectId: request.projectId!,
          projectIds: [...new Set(request.items.map((item) => item.projectId!))],
          productIds: request.items.map((item) => item.productId!),
          items: request.items.map(() => marketplacePreflightResponse()),
        };
      },
      installBatch: async (request, _scope, projectAccess) => {
        const projectIds = projectAccess && "byProjectId" in projectAccess
          ? Object.keys(projectAccess.byProjectId)
          : [];
        batchTargetProjects.push(projectIds);
        return {
          batch: {
            batchId: "batch-multi-project",
            projectId: request.projectId!,
            projectName: request.projectName ?? request.projectId!,
            projectIds: [...new Set(request.items.map((item) => item.projectId!))],
            productIds: request.items.map((item) => item.productId!),
            status: "completed",
            startedAt: "2026-08-14T00:00:00.000Z",
            updatedAt: "2026-08-14T00:00:01.000Z",
            installations: [],
          },
        };
      },
      install: async (request, scope, projectAccess) => {
        installedBy = request.installedBy;
        installationScopes.push(scope);
        if (projectAccess) verifiedProjectAccess.push(projectAccess);
        return marketplaceInstallResponse();
      },
      reconcileInstallation: async (
        _installationId,
        actor,
        scope,
        projectAccess,
      ) => {
        reconciledBy = actor;
        reconciliationScopes.push(scope);
        if (projectAccess) verifiedProjectAccess.push(projectAccess);
        return marketplaceInstallResponse();
      },
      unlockInstallationProject: async (
        installationId,
        request,
        actor,
        scope,
        projectAccess,
      ) => {
        unlockedBy = actor;
        installationScopes.push(scope);
        if (projectAccess) verifiedProjectAccess.push(projectAccess);
        return {
          installationId,
          projectId: "project-one",
          reason: request.reason,
          unlockedAt: "2026-08-13T02:00:00.000Z",
          unlockedBy: actor,
        };
      },
      lockInstallationProject: async (
        installationId,
        actor,
        scope,
        projectAccess,
      ) => {
        lockedBy = actor;
        lockProjectScopes.push(scope);
        if (projectAccess) verifiedProjectAccess.push(projectAccess);
        return {
          installationId,
          projectId: "project-one",
          lockedAt: "2026-08-13T01:30:00.000Z",
          lockedBy: actor,
        };
      },
      generatePlaceholderInputs: async (
        request,
        actor,
        scope,
        projectAccess,
      ) => {
        placeholderActor = actor;
        installationScopes.push(scope);
        if (projectAccess) verifiedProjectAccess.push(projectAccess);
        return {
          idempotencyKey: request.idempotencyKey,
          productId: request.productId,
          version: request.version ?? "1.0.0",
          projectId: request.projectId,
          folderId: request.folderId,
          inputs: request.inputIds.map((inputId) => ({
            inputId,
            resourceId: `placeholder-${inputId}`,
            resourceName: `Placeholder ${inputId}`,
            created: true,
          })),
        };
      },
      previewUninstall: async (_installationId, _scope, projectAccess) => {
        if (projectAccess) uninstallProjectAccess.push(projectAccess);
        return {
          installationId: "installation-one",
          productId: "quality-pack",
          productName: "Quality Pack",
          version: "1.0.0",
          projectId: "project-one",
          resources: [],
          confirmationPhrase: "delete installation",
          irreversible: true,
        };
      },
      retryUninstall: async (_uninstallId, _actor, _scope, projectAccess) => {
        if (projectAccess) uninstallProjectAccess.push(projectAccess);
        return marketplaceInstallResponse();
      },
      forceDeleteUninstall: async (
        _uninstallId,
        _actor,
        _reason,
        _scope,
        projectAccess,
      ) => {
        if (projectAccess) uninstallProjectAccess.push(projectAccess);
        return marketplaceInstallResponse();
      },
    };

    await withMarketplaceApi(
      marketplace,
      async ({ request }) => {
        let response = await request("/api/marketplace?projectId=project-one");
        assert.equal(response.status, 403);
        assert.equal(
          response.body.error,
          "marketplace project access is forbidden",
        );

        response = await request(
          "/api/marketplace/installations?projectId=project-one",
        );
        assert.equal(response.status, 403);
        assert.equal(
          response.body.error,
          "marketplace project access is forbidden",
        );

        response = await request(
          "/api/marketplace/installations/preflight?projectId=project-one",
          {
            method: "POST",
            body: { productId: "quality-pack", projectId: "project-one" },
          },
        );
        assert.equal(response.status, 403);

        response = await request(
          "/api/marketplace/linked-installation-candidates?projectId=project-one&downstreamProductId=quality-pack&downstreamVersion=1.0.0&projectIds=project-one,project-two",
        );
        assert.equal(response.status, 403);

        response = await request(
          "/api/marketplace/installations/installation-one/reconcile?projectId=project-one",
          { method: "POST" },
        );
        assert.equal(response.status, 403);
      },
      {
        auth: authService("outsider_user"),
        projects: projectService("viewer", "member"),
      },
    );

    await withMarketplaceApi(
      marketplace,
      async ({ request }) => {
        let response = await request("/api/marketplace?projectId=project-one");
        assert.equal(response.status, 200);

        response = await request(
          "/api/marketplace/installations?projectId=project-one",
        );
        assert.equal(response.status, 200);

        response = await request("/api/marketplace/installations", {
          method: "POST",
          body: {
            productId: "quality-pack",
            projectId: "project-one",
            inputValues: {},
          },
        });
        assert.equal(response.status, 400);
        assert.equal(
          response.body.error,
          "marketplace installation requires projectId",
        );

        response = await request(
          "/api/marketplace/installations?projectId=project-one",
          {
            method: "POST",
            body: {
              productId: "quality-pack",
              projectId: "project-two",
              inputValues: {},
            },
          },
        );
        assert.equal(response.status, 403);
        assert.equal(
          response.body.error,
          "marketplace installation projectId does not match request scope",
        );

        response = await request(
          "/api/marketplace/installations?projectId=project-one",
          {
            method: "POST",
            body: {
              productId: "quality-pack",
              projectId: "project-one",
              inputValues: {},
            },
          },
        );
        assert.equal(response.status, 201);
        const installBody =
          response.body as unknown as MarketplaceInstallationResponse;
        assert.equal(
          installBody.storage?.readSurface.surfaceId,
          "marketplace.installations",
        );
        assert.equal(
          installBody.storage?.readSurface.source,
          "marketplace_installations",
        );
        assert.equal(installedBy, "member");

        response = await request(
          "/api/marketplace/installations/preflight?projectId=project-one",
          {
            method: "POST",
            body: { productId: "quality-pack", projectId: "project-one" },
          },
        );
        assert.equal(response.status, 200);
        assert.equal(response.body.status, "ready");

        const installationDraftBody = {
          idempotencyKey: "installation-draft-attempt-one",
          projectId: "project-one",
          projectName: "Project One",
          productSelections: [{ productId: "quality-pack", storeId: "local", version: "1.0.0" }],
          currentProductId: "quality-pack",
          remainingProductIds: ["quality-pack"],
          items: [{
            productId: "quality-pack",
            version: "1.0.0",
            projectId: "project-one",
            projectName: "Project One",
            inputValues: {},
          }],
        };
        response = await request(
          "/api/marketplace/installation-drafts?projectId=project-one",
          { method: "POST", body: { ...installationDraftBody, projectId: "project-two" } },
        );
        assert.equal(response.status, 403);
        assert.equal(
          response.body.error,
          "marketplace installation draft projectId does not match request scope",
        );
        response = await request(
          "/api/marketplace/installation-drafts?projectId=project-one",
          { method: "POST", body: installationDraftBody },
        );
        assert.equal(response.status, 201);
        assert.equal((response.body.draft as JsonObject).draftId, "draft-one");
        assert.equal(installationDraftActor, "member");
        response = await request("/api/marketplace/installation-drafts?projectId=project-one");
        assert.equal(response.status, 200);
        assert.equal((response.body.drafts as JsonObject[]).length, 1);
        response = await request(
          "/api/marketplace/installation-drafts/draft-one/archive?projectId=project-one",
          { method: "POST" },
        );
        assert.equal(response.status, 200);
        assert.equal((response.body.draft as JsonObject).status, "archived");
        assert.equal(installationDraftScopes.length, 3);

        response = await request(
          "/api/marketplace/installations/preflight?projectId=project-one",
          {
            method: "POST",
            body: {
              productId: "quality-pack",
              projectId: "project-one",
              linkedProductReferences: [{
                upstreamProductId: "ontology-pack",
                upstreamStoreId: "local",
                installationId: "install-external",
                projectId: "project-three",
              }],
            },
          },
        );
        assert.equal(response.status, 400);
        assert.equal(
          response.body.error,
          "external linked product references require the marketplace installation batch preflight endpoint",
        );

        response = await request(
          "/api/marketplace/installations?projectId=project-one",
          {
            method: "POST",
            body: {
              productId: "quality-pack",
              projectId: "project-one",
              linkedProductReferences: [{
                upstreamProductId: "ontology-pack",
                upstreamStoreId: "local",
                installationId: "install-external",
                projectId: "project-three",
              }],
            },
          },
        );
        assert.equal(response.status, 400);
        assert.equal(
          response.body.error,
          "external linked product references require the marketplace installation batch endpoint",
        );

        response = await request(
          "/api/marketplace/linked-installation-candidates?projectId=project-one&downstreamProductId=quality-pack&downstreamVersion=1.0.0&projectIds=project-one,project-two",
        );
        assert.equal(response.status, 200);
        assert.equal(
          (((response.body.linkedProducts as JsonObject[])[0]?.candidates as JsonObject[])[0]
            ?.installation as JsonObject).installationId,
          "install-reference",
        );

        const multiProjectBatch = {
          idempotencyKey: "multi-project-route-batch",
          projectId: "project-one",
          projectName: "Project One",
          items: [
            {
              productId: "quality-pack",
              projectId: "project-one",
              linkedProductReferences: [{
                upstreamProductId: "ontology-pack",
                upstreamStoreId: "local",
                installationId: "install-external",
                projectId: "project-three",
              }],
            },
            { productId: "application-pack", projectId: "project-two" },
          ],
        };
        response = await request(
          "/api/marketplace/installation-batches/preflight?projectId=project-one",
          { method: "POST", body: multiProjectBatch },
        );
        assert.equal(response.status, 200);
        assert.deepEqual(response.body.projectIds, ["project-one", "project-two"]);
        response = await request(
          "/api/marketplace/installation-batches?projectId=project-one",
          { method: "POST", body: multiProjectBatch },
        );
        assert.equal(response.status, 201);
        assert.deepEqual((response.body.batch as JsonObject).projectIds, ["project-one", "project-two"]);

        response = await request(
          "/api/marketplace/installations/placeholders?projectId=project-one",
          {
            method: "POST",
            body: {
              idempotencyKey: "placeholder-route-0001",
              productId: "quality-pack",
              version: "1.0.0",
              projectId: "project-one",
              folderId: "folder-inputs",
              inputIds: ["changelog"],
            },
          },
        );
        assert.equal(response.status, 201);
        assert.equal(
          (response.body.inputs as JsonObject[])[0]?.resourceId,
          "placeholder-changelog",
        );
        assert.equal(placeholderActor, "member");

        response = await request(
          "/api/marketplace/installations/installation-one/reconcile?projectId=project-one",
          { method: "POST" },
        );
        assert.equal(response.status, 200);
        assert.equal(reconciledBy, "member");

        response = await request(
          "/api/marketplace/installations/installation-one/unlock-project?projectId=project-one",
          {
            method: "POST",
            body: {
              confirmation: "unlock project",
              reason: "Resume governed authoring",
            },
          },
        );
        assert.equal(response.status, 200);
        assert.equal(response.body.projectId, "project-one");
        assert.equal(unlockedBy, "member");

        response = await request(
          "/api/marketplace/installations/installation-one/lock-project?projectId=project-one",
          { method: "POST" },
        );
        assert.equal(response.status, 200);
        assert.equal(response.body.projectId, "project-one");
        assert.equal(lockedBy, "member");

        response = await request(
          "/api/marketplace/installations/installation-one/uninstall-preview?projectId=project-one",
        );
        assert.equal(response.status, 200);

        response = await request(
          "/api/marketplace/uninstalls/uninstall-one/retry?projectId=project-one",
          { method: "POST" },
        );
        assert.equal(response.status, 200);

        response = await request(
          "/api/marketplace/uninstalls/uninstall-one/force-delete?projectId=project-one",
          {
            method: "POST",
            body: {
              confirmation: "force delete installation",
              reason: "Retain resources after governed recovery failed",
            },
          },
        );
        assert.equal(response.status, 200);
      },
      {
        auth: authService("member"),
        projects: projectService("owner", "member"),
      },
    );

    await withMarketplaceApi(
      marketplace,
      async ({ request }) => {
        const response = await request(
          "/api/marketplace/installations/installation-one/unlock-project?projectId=project-one",
          {
            method: "POST",
            body: {
              confirmation: "unlock project",
              reason: "Attempted member unlock",
            },
          },
        );
        assert.equal(response.status, 403);
        assert.equal(
          response.body.error,
          "marketplace project unlock requires project owner access",
        );
        const lockResponse = await request(
          "/api/marketplace/installations/installation-one/lock-project?projectId=project-one",
          { method: "POST" },
        );
        assert.equal(lockResponse.status, 403);
        assert.equal(
          lockResponse.body.error,
          "marketplace project lock requires project owner access",
        );
      },
      {
        auth: authService("member"),
        projects: projectService("member", "member"),
      },
    );

    assert.deepEqual(
      catalogScopes.map((scope) => (scope as JsonObject).projectId),
      ["project-one"],
    );
    assert.deepEqual(
      installationScopes.map((scope) => (scope as JsonObject).projectId),
      ["project-one", "project-one", "project-one", "project-one"],
    );
    assert.deepEqual(
      catalogScopes.map((scope) => (scope as JsonObject).organizationId),
      [TEST_MARKETPLACE_TENANT.organizationId],
    );
    assert.deepEqual(
      installationScopes.map((scope) => (scope as JsonObject).organizationId),
      [
        TEST_MARKETPLACE_TENANT.organizationId,
        TEST_MARKETPLACE_TENANT.organizationId,
        TEST_MARKETPLACE_TENANT.organizationId,
        TEST_MARKETPLACE_TENANT.organizationId,
      ],
    );
    assert.deepEqual(
      installationScopes.map((scope) => (scope as JsonObject).spaceId),
      [
        TEST_MARKETPLACE_TENANT.spaceId,
        TEST_MARKETPLACE_TENANT.spaceId,
        TEST_MARKETPLACE_TENANT.spaceId,
        TEST_MARKETPLACE_TENANT.spaceId,
      ],
    );
    assert.deepEqual(
      preflightScopes.map((scope) => (scope as JsonObject).projectId),
      ["project-one"],
    );
    assert.deepEqual(
      preflightScopes.map((scope) => (scope as JsonObject).organizationId),
      [TEST_MARKETPLACE_TENANT.organizationId],
    );
    assert.deepEqual(reconciliationScopes, [
      {
        projectId: "project-one",
        organizationId: TEST_MARKETPLACE_TENANT.organizationId,
        spaceId: TEST_MARKETPLACE_TENANT.spaceId,
      },
    ]);
    assert.deepEqual(lockProjectScopes, [{
      projectId: "project-one",
      organizationId: TEST_MARKETPLACE_TENANT.organizationId,
      spaceId: TEST_MARKETPLACE_TENANT.spaceId,
    }]);
    assert.deepEqual(
      verifiedProjectAccess.map((access) => access.actor),
      ["member", "member", "member", "member", "member", "member"],
    );
    assert.equal(
      verifiedProjectAccess.every((access) => access.unrestricted !== true),
      true,
    );
    assert.deepEqual(
      uninstallProjectAccess.map((access) => access.actor),
      ["member", "member", "member"],
    );
    assert.deepEqual(batchTargetProjects, [
      ["project-one", "project-two", "project-three"],
      ["project-one", "project-two", "project-three"],
    ]);
    assert.deepEqual(linkedCandidateLookups, [{
      downstreamProductId: "quality-pack",
      downstreamVersion: "1.0.0",
      projectIds: ["project-one", "project-two"],
    }]);
    assert.ok(boundTenants.length >= 3);
    assert.equal(
      boundTenants.every(
        (tenant) =>
          (tenant as JsonObject).organizationId ===
            TEST_MARKETPLACE_TENANT.organizationId &&
          (tenant as JsonObject).spaceId === TEST_MARKETPLACE_TENANT.spaceId,
      ),
      true,
    );
  });

  it("separates product dependency preview from review-draft creation permission", async () => {
    let draftActor: string | undefined;
    const authoringAccess: PlatformProjectAccessOptions[] = [];
    const preview = {
      product: marketplaceProduct(),
      dependencies: {
        applications: [],
        discoveredActionTypeIds: [],
        selectedActionTypeIds: [],
        ontologyObjectTypeIds: [],
        externalOntologyObjectTypeIds: [],
      },
      validation: { ok: true, issues: [] },
    };
    const marketplace: PlatformMarketplaceService = {
      forTenant: () => marketplace,
      catalog: async () => marketplaceCatalog(),
      stores: async () => [],
      products: async () => [],
      product: async () => marketplaceProduct(),
      authoringOptions: async (_scope, projectAccess) => {
        if (projectAccess) authoringAccess.push(projectAccess);
        return {
          applications: [],
          actionTypes: [],
          ontologyObjectTypes: [],
        };
      },
      previewProduct: async (_body, _scope, projectAccess) => {
        if (projectAccess) authoringAccess.push(projectAccess);
        return preview;
      },
      createProductDraft: async (body, _scope, projectAccess) => {
        if (projectAccess) authoringAccess.push(projectAccess);
        draftActor = body.createdBy;
        return {
          ...preview,
          draft: {
            draftId: "marketplace-product-draft",
            kind: "workspace",
            title: "Marketplace product: Quality Pack",
            status: "draft",
            createdAt: "2026-07-28T00:00:00.000Z",
            updatedAt: "2026-07-28T00:00:00.000Z",
            createdBy: body.createdBy ?? "",
            payload: { marketplaceProduct: preview.product },
            notes: [],
          },
        };
      },
      installations: async () => [],
      preflightInstall: async () => marketplacePreflightResponse(),
      install: async () => marketplaceInstallResponse(),
    };
    const authoringBody = {
      productId: "quality-pack",
      storeId: "local",
      name: "Quality Pack",
      summary: "Quality",
      description: "Quality",
      category: "Quality",
      version: "1.0.0",
      releaseChannel: "stable",
      icon: "cube",
      tags: [],
      builder: "Foundry DevOps",
      workshopAppIds: ["quality-app"],
    };

    await withMarketplaceApi(
      marketplace,
      async ({ request }) => {
        assert.equal(
          (
            await request(
              "/api/marketplace/authoring/options?projectId=project-one",
            )
          ).status,
          200,
        );
        assert.equal(
          (
            await request(
              "/api/marketplace/products/preview?projectId=project-one",
              {
                method: "POST",
                body: authoringBody,
              },
            )
          ).status,
          200,
        );
        assert.equal(
          (
            await request(
              "/api/marketplace/products/drafts?projectId=project-one",
              {
                method: "POST",
                body: authoringBody,
              },
            )
          ).status,
          403,
        );
      },
      {
        auth: authService("viewer"),
        projects: projectService("viewer", "viewer"),
      },
    );

    await withMarketplaceApi(
      marketplace,
      async ({ request }) => {
        const response = await request(
          "/api/marketplace/products/drafts?projectId=project-one",
          {
            method: "POST",
            body: authoringBody,
          },
        );
        assert.equal(response.status, 201);
        assert.equal((response.body.draft as JsonObject).status, "draft");
        assert.equal(draftActor, "owner");
      },
      {
        auth: authService("owner"),
        projects: projectService("owner", "owner"),
      },
    );

    const previousRestrictedDownloads = process.env.FOUNDRY_MARKETPLACE_RESTRICT_DOWNLOADS;
    process.env.FOUNDRY_MARKETPLACE_RESTRICT_DOWNLOADS = "true";
    try {
      await withMarketplaceApi(
        marketplace,
        async ({ request }) => {
          const response = await request(
            "/api/marketplace/products/drafts?projectId=project-one",
            {
              method: "POST",
              body: { ...authoringBody, media: ["project-media"] },
            },
          );
          assert.equal(response.status, 403);
          assert.match(String(response.body.error), /foundry-data-proxy:get-files/u);
        },
        {
          auth: authService("owner"),
          projects: projectService("owner", "owner"),
        },
      );
      await withMarketplaceApi(
        marketplace,
        async ({ request }) => {
          const response = await request(
            "/api/marketplace/products/drafts?projectId=project-one",
            {
              method: "POST",
              body: { ...authoringBody, media: ["project-media"] },
            },
          );
          assert.equal(response.status, 201);
        },
        {
          auth: authService("owner", [PLATFORM_PERMISSION_FOUNDRY_DATA_GET_FILES]),
          projects: projectService("owner", "owner"),
        },
      );
    } finally {
      if (previousRestrictedDownloads === undefined) {
        delete process.env.FOUNDRY_MARKETPLACE_RESTRICT_DOWNLOADS;
      } else {
        process.env.FOUNDRY_MARKETPLACE_RESTRICT_DOWNLOADS = previousRestrictedDownloads;
      }
    }
    assert.deepEqual(
      authoringAccess.map((access) => access.actor),
      ["viewer", "viewer", "owner", "owner"],
    );
  });

  it("binds local store settings drafts to verified store-project write access", async () => {
    let createdBy = "";
    let receivedStoreId = "";
    let receivedLinkedStoreIds: string[] = [];
    let receivedFeaturedProductIds: string[] = [];
    const marketplace: PlatformMarketplaceService = {
      forTenant: () => marketplace,
      catalog: async () => marketplaceCatalog(),
      stores: async () => [],
      products: async () => [],
      product: async () => marketplaceProduct(),
      createStoreSettingsDraft: async (storeId, body) => {
        createdBy = body.createdBy ?? "";
        receivedStoreId = storeId;
        receivedLinkedStoreIds = body.linkedStoreIds ?? [];
        receivedFeaturedProductIds = body.featuredProductIds ?? [];
        return {
          store: {
            storeId,
            projectId: "project-one",
            name: "Local",
            description: "Local",
            kind: "local",
            owner: createdBy,
            tags: [],
            requireApprovalForNewVersions: true,
            updatedAt: "2026-08-13T00:00:00.000Z"
          },
          draft: {
            draftId: "store-settings-draft",
            kind: "workspace",
            title: "Store settings",
            status: "draft",
            createdAt: "2026-08-13T00:00:00.000Z",
            updatedAt: "2026-08-13T00:00:00.000Z",
            createdBy,
            projectId: "project-one",
            payload: {},
            notes: []
          }
        };
      },
      authoringOptions: async () => ({ applications: [], actionTypes: [], ontologyObjectTypes: [] }),
      previewProduct: async () => { throw new Error("not used"); },
      createProductDraft: async () => { throw new Error("not used"); },
      installations: async () => [],
      preflightInstall: async () => marketplacePreflightResponse(),
      install: async () => marketplaceInstallResponse()
    };

    await withMarketplaceApi(
      marketplace,
      async ({ request }) => {
        const response = await request(
          "/api/marketplace/stores/local/settings-drafts?projectId=project-one",
          {
            method: "POST",
            body: {
              requireApprovalForNewVersions: true,
              featuredProductIds: ["starter"],
              linkedStoreIds: ["shared-upstream"],
            }
          }
        );
        assert.equal(response.status, 201);
        assert.equal(receivedStoreId, "local");
        assert.equal(createdBy, "owner");
        assert.deepEqual(receivedFeaturedProductIds, ["starter"]);
        assert.deepEqual(receivedLinkedStoreIds, ["shared-upstream"]);
      },
      {
        auth: authService("owner"),
        projects: projectService("owner", "owner")
      }
    );

    await withMarketplaceApi(
      marketplace,
      async ({ request }) => {
        const response = await request(
          "/api/marketplace/stores/local/settings-drafts?projectId=project-one",
          {
            method: "POST",
            body: { linkedStoreIds: ["viewer-upstream"] },
          },
        );
        assert.equal(response.status, 201);
        assert.equal(createdBy, "viewer");
        assert.deepEqual(receivedLinkedStoreIds, ["viewer-upstream"]);
      },
      {
        auth: authService("viewer"),
        projects: projectService("viewer", "viewer"),
      },
    );

  });

  it("binds signed product export and import to verified local-store project access", async () => {
    const calls: string[] = [];
    const artifact = {
      schemaVersion: "marketplace-product-transfer/v1" as const,
      version: {
        productId: "quality-pack",
        version: "1.0.0",
        releaseChannel: "stable",
        status: "available" as const,
        publishedAt: "2026-08-13T00:00:00.000Z",
        product: marketplaceProduct()
      },
      provenance: {
        sourceStoreId: "local",
        sourceProductId: "quality-pack",
        sourceVersion: "1.0.0",
        exportedAt: "2026-08-13T00:00:00.000Z"
      },
      signature: {
        algorithm: "hmac-sha256" as const,
        keyId: "test-key",
        digest: "a".repeat(64)
      }
    };
    const storeContentArtifact = {
      schemaVersion: "marketplace-store-content-transfer/v1" as const,
      sourceStoreId: "local",
      exportedAt: "2026-08-13T00:00:00.000Z",
      products: [artifact],
      signature: {
        algorithm: "hmac-sha256" as const,
        keyId: "test-key",
        digest: "b".repeat(64)
      }
    };
    const marketplace: PlatformMarketplaceService = {
      forTenant: () => marketplace,
      catalog: async () => marketplaceCatalog(),
      stores: async () => [],
      products: async () => [],
      product: async () => marketplaceProduct(),
      productTransferReadiness: async () => {
        calls.push("readiness");
        return {
          ready: true,
          checkedAt: "2026-08-13T00:00:00.000Z",
          keyId: "test-key",
          checks: [
            { id: "signing", status: "ready", message: "Signing ready." },
            { id: "foundry_config", status: "ready", message: "Config ready." },
            { id: "catalog_projection", status: "ready", message: "Catalog ready." },
            { id: "blob_store", status: "ready", message: "Blob ready." }
          ]
        };
      },
      releaseReadiness: async () => {
        calls.push("release-readiness");
        return {
          ready: true,
          checkedAt: "2026-08-13T00:00:00.000Z",
          checks: [],
          summary: { stores: 1, products: 1, versions: 1 }
        };
      },
      exportProduct: async () => {
        calls.push("export");
        return {
          downloadUrl: "/api/marketplace/product-exports/test-download-token?projectId=project-one",
          fileName: "quality-pack-1.0.0.marketplace.json",
          downloadExpiresAt: "2026-08-13T00:15:00.000Z",
          contentType: "application/json",
          encrypted: false,
          oneTime: true,
        };
      },
      exportStoreContent: async (storeId, body) => {
        calls.push(`store-export:${storeId}:${body.products.length}`);
        return {
          downloadUrl: "/api/marketplace/product-exports/test-download-token?projectId=project-one",
          fileName: "local-store-contents.marketplace.json",
          downloadExpiresAt: "2026-08-13T00:15:00.000Z",
          contentType: "application/json",
          encrypted: false,
          oneTime: true
        };
      },
      downloadProductExport: async (token) => {
        calls.push(`download:${token}`);
        return {
          body: JSON.stringify(artifact, null, 2),
          fileName: "quality-pack-1.0.0.marketplace.json",
          expiresAt: "2026-08-13T00:15:00.000Z",
        };
      },
      previewProductImport: async (storeId) => {
        calls.push(`preview:${storeId}`);
        return {
          source: artifact.provenance,
          product: marketplaceProduct(),
          recalled: false,
          targetStoreId: storeId,
          validation: { ok: true, issues: [] }
        };
      },
      createProductImportDraft: async (storeId, body) => {
        calls.push(`draft:${storeId}:${body.createdBy}`);
        return {
          source: artifact.provenance,
          product: marketplaceProduct(),
          recalled: false,
          targetStoreId: storeId,
          validation: { ok: true, issues: [] },
          draft: {
            draftId: "import-draft",
            kind: "workspace",
            title: "Import",
            status: "draft",
            createdAt: "2026-08-13T00:00:00.000Z",
            updatedAt: "2026-08-13T00:00:00.000Z",
            createdBy: body.createdBy ?? "",
            projectId: "project-one",
            payload: {},
            notes: []
          }
        };
      },
      previewStoreContentImport: async (storeId) => {
        calls.push(`store-preview:${storeId}`);
        return {
          sourceStoreId: "local",
          targetStoreId: storeId,
          productCount: 1,
          products: [{
            source: artifact.provenance,
            product: marketplaceProduct(),
            recalled: false,
            targetStoreId: storeId,
            validation: { ok: true, issues: [] }
          }],
          validation: { ok: true, issues: [] }
        };
      },
      createStoreContentImportDrafts: async (storeId, body) => {
        calls.push(`store-drafts:${storeId}:${body.createdBy}`);
        return {
          sourceStoreId: "local",
          targetStoreId: storeId,
          productCount: 1,
          products: [{
            source: artifact.provenance,
            product: marketplaceProduct(),
            recalled: false,
            targetStoreId: storeId,
            validation: { ok: true, issues: [] }
          }],
          validation: { ok: true, issues: [] },
          drafts: [{
            draftId: "store-import-draft",
            kind: "workspace",
            title: "Store import",
            status: "draft",
            createdAt: "2026-08-13T00:00:00.000Z",
            updatedAt: "2026-08-13T00:00:00.000Z",
            createdBy: body.createdBy ?? "",
            projectId: "project-one",
            payload: {},
            notes: []
          }]
        };
      },
      authoringOptions: async () => ({ applications: [], actionTypes: [], ontologyObjectTypes: [] }),
      previewProduct: async () => { throw new Error("not used"); },
      createProductDraft: async () => { throw new Error("not used"); },
      installations: async () => [],
      preflightInstall: async () => marketplacePreflightResponse(),
      install: async () => marketplaceInstallResponse()
    };

    await withMarketplaceApi(
      marketplace,
      async ({ request }) => {
        let response = await request(
          "/api/marketplace/release-readiness?projectId=project-one"
        );
        assert.equal(response.status, 200);
        response = await request(
          "/api/marketplace/product-transfer/readiness?projectId=project-one"
        );
        assert.equal(response.status, 200);
        response = await request(
          "/api/marketplace/products/quality-pack/versions/1.0.0/export?projectId=project-one",
          { method: "POST" }
        );
        assert.equal(response.status, 200);
        assert.equal(response.body.artifact, undefined);
        const downloadUrl = String(response.body.downloadUrl);
        response = await request(downloadUrl);
        assert.equal(response.status, 200);
        assert.equal(response.body.schemaVersion, "marketplace-product-transfer/v1");
        assert.equal(response.headers.get("cache-control"), "private, no-store, max-age=0");
        assert.equal(
          response.headers.get("content-disposition"),
          'attachment; filename="quality-pack-1.0.0.marketplace.json"; filename*=UTF-8\'\'quality-pack-1.0.0.marketplace.json',
        );
        response = await request(
          "/api/marketplace/stores/local/imports/preview?projectId=project-one",
          { method: "POST", body: { artifact } }
        );
        assert.equal(response.status, 200);
        response = await request(
          "/api/marketplace/stores/local/imports/drafts?projectId=project-one",
          { method: "POST", body: { artifact } }
        );
        assert.equal(response.status, 201);
        response = await request(
          "/api/marketplace/stores/local/exports?projectId=project-one",
          { method: "POST", body: { products: [{ productId: "quality-pack", version: "1.0.0" }] } }
        );
        assert.equal(response.status, 200);
        response = await request(
          "/api/marketplace/stores/local/imports/content/preview?projectId=project-one",
          { method: "POST", body: { artifact: storeContentArtifact } }
        );
        assert.equal(response.status, 200);
        response = await request(
          "/api/marketplace/stores/local/imports/content/drafts?projectId=project-one",
          { method: "POST", body: { artifact: storeContentArtifact } }
        );
        assert.equal(response.status, 201);
        assert.deepEqual(calls, [
          "release-readiness",
          "readiness",
          "export",
          "download:test-download-token",
          "preview:local",
          "draft:local:owner",
          "store-export:local:1",
          "store-preview:local",
          "store-drafts:local:owner",
        ]);
      },
      {
        auth: authService("owner"),
        projects: projectService("owner", "owner")
      }
    );

    await withMarketplaceApi(
      marketplace,
      async ({ request }) => {
        let response = await request(
          "/api/marketplace/release-readiness?projectId=project-one"
        );
        assert.equal(response.status, 403);
        assert.match(String(response.body.error), /marketplace:export-block-set/u);

        response = await request(
          "/api/marketplace/products/quality-pack/versions/1.0.0/export?projectId=project-one",
          { method: "POST" }
        );
        assert.equal(response.status, 403);
        assert.match(String(response.body.error), /marketplace:export-block-set/u);
      },
      {
        auth: authService("member"),
        projects: projectService("member", "member")
      }
    );

    await withMarketplaceApi(
      marketplace,
      async ({ request }) => {
        let response = await request(
          "/api/marketplace/release-readiness?projectId=project-one"
        );
        assert.equal(response.status, 200);
        response = await request(
          "/api/marketplace/products/quality-pack/versions/1.0.0/export?projectId=project-one",
          { method: "POST" }
        );
        assert.equal(response.status, 200);
        response = await request(
          "/api/marketplace/stores/local/imports/preview?projectId=project-one",
          { method: "POST", body: { artifact } }
        );
        assert.equal(response.status, 200);
      },
      {
        auth: authService("member", [
          PLATFORM_PERMISSION_MARKETPLACE_EXPORT_BLOCK_SET,
          PLATFORM_PERMISSION_MARKETPLACE_IMPORT_WITH_PROVENANCE,
        ]),
        projects: projectService("member", "member")
      }
    );
  });

  it("separates enrollment visibility from provider-authorized managed Foundry product installation", async () => {
    let managedRequest: Record<string, unknown> | undefined;
    const marketplace: PlatformMarketplaceService = {
      forTenant: () => marketplace,
      catalog: async () => marketplaceCatalog(),
      stores: async () => [],
      products: async () => [],
      product: async () => marketplaceProduct(),
      authoringOptions: async () => ({ applications: [], actionTypes: [], ontologyObjectTypes: [] }),
      previewProduct: async () => { throw new Error("not used"); },
      createProductDraft: async () => { throw new Error("not used"); },
      installations: async () => [],
      foundryProductInstallations: async () => ({
        items: [],
        page: { limit: 500, nextCursor: null },
        summary: { pageTotal: 0, managed: 0, artifact: 0, healthy: 0, inProgress: 0, failed: 0 },
      }),
      preflightInstall: async () => marketplacePreflightResponse(),
      install: async () => marketplaceInstallResponse(),
      installManagedFoundryProduct: async (body) => {
        managedRequest = body as unknown as Record<string, unknown>;
        return marketplaceInstallResponse();
      },
    };

    await withMarketplaceApi(marketplace, async ({ request }) => {
      const denied = await request("/api/marketplace/foundry-products/installations");
      assert.equal(denied.status, 403);
    }, { auth: authService("member") });

    await withMarketplaceApi(marketplace, async ({ request }) => {
      const visible = await request("/api/marketplace/foundry-products/installations?limit=500");
      assert.equal(visible.status, 200);
      assert.deepEqual(visible.body.items, []);
    });

    const payload = {
      idempotencyKey: "managed-foundry-install",
      productId: "quality-pack",
      projectId: "project-one",
      provider: "apollo",
      providerInstallationId: "apollo-installation-one",
      changeId: "apollo-change-one",
      changedAt: "2026-08-14T00:00:00.000Z",
    };
    await withMarketplaceApi(marketplace, async ({ request }) => {
      const denied = await request(
        "/api/marketplace/foundry-products/installations?projectId=project-one",
        { method: "POST", body: payload },
      );
      assert.equal(denied.status, 403);
    }, { auth: authService("member"), projects: projectService("owner", "member") });

    await withMarketplaceApi(marketplace, async ({ request }) => {
      const installed = await request(
        "/api/marketplace/foundry-products/installations?projectId=project-one",
        { method: "POST", body: payload },
      );
      assert.equal(installed.status, 201);
      assert.equal(managedRequest?.installedBy, "provider-worker");
      assert.equal(managedRequest?.projectId, "project-one");
    }, {
      auth: authService("provider-worker", [PLATFORM_PERMISSION_MARKETPLACE_MANAGE_FOUNDRY_PRODUCTS]),
      projects: projectService("owner", "provider-worker"),
    });
  });

  it("keeps connected hub credentials and publishing controls behind enrollment administration", async () => {
    const calls: string[] = [];
    const marketplace: PlatformMarketplaceService = {
      forTenant: () => marketplace,
      catalog: async () => marketplaceCatalog(),
      stores: async () => [],
      products: async () => [],
      product: async () => marketplaceProduct(),
      authoringOptions: async () => ({ applications: [], actionTypes: [], ontologyObjectTypes: [] }),
      previewProduct: async () => { throw new Error("not used"); },
      createProductDraft: async () => { throw new Error("not used"); },
      installations: async () => [],
      preflightInstall: async () => marketplacePreflightResponse(),
      install: async () => marketplaceInstallResponse(),
      connectedHubs: async () => ({
        hubs: [],
        infrastructure: { persistence: true, secretStore: true, providerAdapter: true },
      }),
      upsertConnectedHub: async (body, actor) => {
        calls.push(`upsert:${actor}`);
        return connectedHub(body.hubId);
      },
      verifyConnectedHub: async (hubId, actor) => {
        calls.push(`verify:${hubId}:${actor}`);
        return connectedHub(hubId);
      },
      publishConnectedHubReleases: async () => {
        calls.push("publish");
        return { configured: true, scanned: 0, eligible: 0, ineligible: 0, attempted: 0, published: 0, retrying: 0, skipped: 0 };
      },
    };

    await withMarketplaceApi(marketplace, async ({ request }) => {
      const denied = await request("/api/marketplace/connected-hubs");
      assert.equal(denied.status, 403);
    }, { auth: authService("member") });

    await withMarketplaceApi(marketplace, async ({ request }) => {
      assert.equal((await request("/api/marketplace/connected-hubs")).status, 200);
      assert.equal((await request("/api/marketplace/connected-hubs/hub-one", {
        method: "PUT",
        body: {
          hubId: "hub-one",
          name: "Hub one",
          hubUrl: "https://apollo.example.test",
          apolloSpaceId: "space-one",
          clientId: "client-one",
          clientSecret: "secret",
        },
      })).status, 200);
      assert.equal((await request("/api/marketplace/connected-hubs/hub-one/verify", { method: "POST" })).status, 200);
      assert.equal((await request("/api/marketplace/connected-hubs/publish", { method: "POST" })).status, 200);
    });
    assert.deepEqual(calls, ["upsert:admin", "verify:hub-one:admin", "publish"]);
  });

  it("governs product draft group creation and dependency-ordered publication", async () => {
    const actors: string[] = [];
    const group = marketplaceDraftGroup();
    const marketplace: PlatformMarketplaceService = {
      forTenant: () => marketplace,
      catalog: async () => marketplaceCatalog(),
      stores: async () => [],
      products: async () => [],
      product: async () => marketplaceProduct(),
      authoringOptions: async () => ({ applications: [], actionTypes: [], ontologyObjectTypes: [] }),
      previewProduct: async () => { throw new Error("not used"); },
      createProductDraft: async () => { throw new Error("not used"); },
      productDraftGroups: async () => ({ groups: [group], truncated: false }),
      createProductDraftGroup: async (body) => {
        actors.push(`create:${body.createdBy}`);
        return {
          group,
          products: [],
          resolvedProducts: body.products,
          drafts: [],
        };
      },
      publishProductDraftGroup: async (_groupId, body) => {
        actors.push(`publish:${body.actor}`);
        return {
          ok: false,
          group: { ...group, status: "failed" },
          items: [{
            productId: "quality-pack",
            draftId: "draft-quality-pack",
            status: "failed",
            error: "publication policy rejected",
          }],
        };
      },
      installations: async () => [],
      preflightInstall: async () => marketplacePreflightResponse(),
      install: async () => marketplaceInstallResponse(),
    };
    await withMarketplaceApi(marketplace, async ({ request }) => {
      const listed = await request("/api/marketplace/draft-groups?projectId=project-one");
      assert.equal(listed.status, 200);
      assert.equal((listed.body.groups as unknown[]).length, 1);

      const created = await request("/api/marketplace/draft-groups?projectId=project-one", {
        method: "POST",
        body: {
          groupId: "quality-suite",
          storeId: "local",
          title: "Quality suite",
          products: [{
            productId: "quality-pack",
            storeId: "local",
            name: "Quality Pack",
            summary: "Quality",
            description: "Quality",
            category: "Quality",
            version: "2.0.0",
            releaseChannel: "release",
            icon: "cube",
            tags: [],
            builder: "test",
            workshopAppIds: [],
          }],
        },
      });
      assert.equal(created.status, 201);

      const published = await request(
        "/api/marketplace/draft-groups/quality-suite/publish?projectId=project-one",
        { method: "POST", body: { changeTicket: "REL-42" } },
      );
      assert.equal(published.status, 409);
      assert.equal(published.body.ok, false);
    });
    assert.deepEqual(actors, ["create:admin", "publish:admin"]);
  });
});

function connectedHub(hubId: string) {
  return {
    hubId,
    name: "Hub one",
    hubUrl: "https://apollo.example.test",
    apolloSpaceId: "space-one",
    clientId: "client-one",
    clientSecretRef: `marketplace:connected-hub:${hubId}:client-secret`,
    connection: { status: "valid" as const },
    publishingStoreIds: [],
    thirdPartyInstallationsEnabled: false,
    installationPolicy: {
      deniedResourceKinds: [],
      spaceRestriction: { mode: "any" as const },
      organizationMarkingIds: [],
      mandatoryMarkingIds: [],
    },
    updatedAt: "2026-08-14T00:00:00.000Z",
    updatedBy: "admin",
  };
}

function marketplaceDraftGroup() {
  return {
    schemaVersion: 1 as const,
    groupId: "quality-suite",
    storeId: "local",
    title: "Quality suite",
    projectId: "project-one",
    status: "draft" as const,
    productIds: ["quality-pack"],
    publishOrder: ["quality-pack"],
    nodes: [{
      productId: "quality-pack",
      productName: "Quality Pack",
      version: "2.0.0",
      storeId: "local",
      scope: "group" as const,
    }],
    edges: [],
    validation: { ok: true, issues: [], warnings: [] },
  };
}

function marketplaceInstallationDraft(projectId: string) {
  return {
    schemaVersion: "marketplace-installation-draft/v1" as const,
    draftId: "draft-one",
    status: "active" as const,
    idempotencyKey: "installation-draft-attempt-one",
    projectId,
    projectName: "Project One",
    productSelections: [{ productId: "quality-pack", storeId: "local", version: "1.0.0" }],
    currentProductId: "quality-pack",
    remainingProductIds: ["quality-pack"],
    items: [{
      productId: "quality-pack",
      version: "1.0.0",
      projectId,
      projectName: "Project One",
      inputValues: {},
    }],
    createdAt: "2026-08-14T00:00:00.000Z",
    createdBy: "member",
    updatedAt: "2026-08-14T00:00:00.000Z",
    updatedBy: "member",
  };
}

async function withMarketplaceApi(
  marketplace: PlatformMarketplaceService,
  run: (context: {
    request: (
      path: string,
      options?: { method?: string; body?: unknown },
    ) => Promise<ApiResponse>;
  }) => Promise<void>,
  options: {
    auth?: PlatformAuthService | null;
    projects?: PlatformProjectService;
  } = {},
): Promise<void> {
  const routeAuth =
    options.auth === null
      ? undefined
      : (options.auth ?? authService("admin", ["platform.admin"]));
  const routeProjects = options.projects ?? projectService("owner", "admin");
  const server = createServer((request, response) => {
    void (async () => {
      const handled = await handleMarketplaceRoutes(
        request,
        response,
        new URL(request.url ?? "/", "http://127.0.0.1"),
        {
          marketplace,
          projects: routeProjects,
          auth: routeAuth,
        },
      );
      if (!handled) {
        response.writeHead(404, {
          "Content-Type": "application/json; charset=utf-8",
        });
        response.end(JSON.stringify({ error: "not found" }));
      }
    })().catch((error: unknown) => {
      response.writeHead(routeErrorStatus(error), {
        "Content-Type": "application/json; charset=utf-8",
      });
      response.end(JSON.stringify(routeErrorBody(error)));
    });
  });

  try {
    await listen(server);
    const { port } = server.address() as AddressInfo;
    await run({
      request: async (path, options = {}) => {
        const hasBody = options.body !== undefined;
        const response = await fetch(`http://127.0.0.1:${port}${path}`, {
          method: options.method ?? "GET",
          headers: hasBody ? { "Content-Type": "application/json" } : undefined,
          body: hasBody ? JSON.stringify(options.body) : undefined,
        });
        return {
          status: response.status,
          body: (await response.json()) as JsonObject,
          headers: response.headers,
        };
      },
    });
  } finally {
    await close(server);
  }
}

function projectService(
  role: PlatformProjectRole,
  memberUserId: string,
): PlatformProjectService {
  const unused = async (): Promise<never> => {
    throw new Error("not used");
  };
  return {
    listProjects: unused,
    getProject: async (
      projectId: string,
      options: PlatformProjectAccessOptions = {},
    ) => ({
      ok: true,
      kind: "platform_project",
      generatedAt: "2026-06-06T00:00:00.000Z",
      project:
        options.unrestricted || options.actor === memberUserId
          ? projectRecord(projectId, memberUserId, role)
          : null,
    }),
    createProject: unused,
    listProjectMembers: unused,
    updateProjectMember: unused,
    removeProjectMember: unused,
    listResourceTypes: unused,
    listResources: unused,
    createResource: unused,
    updateResource: unused,
    archiveResource: unused,
    listResourceFiles: unused,
    readResourceFile: unused,
  } as unknown as PlatformProjectService;
}

function projectRecord(
  projectId: string,
  memberUserId: string,
  role: PlatformProjectRole,
): PlatformProjectRecord {
  return {
    projectId,
    name: "Project One",
    portfolio: "Tests",
    role: "owner",
    status: "active",
    icon: "folder-close",
    createdAt: "2026-06-06T00:00:00.000Z",
    createdBy: memberUserId,
    updatedAt: "2026-06-06T00:00:00.000Z",
    updatedBy: memberUserId,
    tags: [],
    members: [
      {
        principalId: memberUserId,
        role,
        addedAt: "2026-06-06T00:00:00.000Z",
        addedBy: memberUserId,
      },
    ],
  };
}

function authService(
  userId: string,
  permissions: string[] = [],
): PlatformAuthService {
  return {
    currentSession: async () => ({
      ok: true,
      authenticated: true,
      user: {
        userId,
        username: userId,
        displayName: userId,
        status: "active",
        organizationId: TEST_MARKETPLACE_TENANT.organizationId,
        defaultSpaceId: TEST_MARKETPLACE_TENANT.spaceId,
        roles: [],
        groups: [],
        permissions,
        createdAt: "2026-06-05T00:00:00.000Z",
        updatedAt: "2026-06-05T00:00:00.000Z",
      },
      session: {
        organizationId: TEST_MARKETPLACE_TENANT.organizationId,
        spaceId: TEST_MARKETPLACE_TENANT.spaceId,
        assurance: "multi_factor",
      },
      principal: {
        id: userId,
        displayName: userId,
        roles: [],
        groups: [],
        permissions,
        source: "verified_session",
      },
      auth: {
        ok: true,
      },
    }),
  } as unknown as PlatformAuthService;
}

function marketplaceCatalog(): MarketplaceCatalogResponse {
  return {
    ok: true,
    kind: "marketplace_catalog",
    root: "test-marketplace",
    generatedAt: "2026-06-05T00:00:00.000Z",
    stores: [marketplaceStore()],
    products: [marketplaceProduct()],
    installations: [],
  };
}

function marketplaceStore(): MarketplaceStore {
  return {
    storeId: "local",
    name: "Local",
    description: "Local marketplace store",
    kind: "local",
    owner: "platform",
    productCount: 1,
    tags: [],
    updatedAt: "2026-06-01T00:00:00.000Z",
  };
}

function marketplaceProduct(): MarketplaceProduct {
  return {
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
      ontologyObjects: [],
      actionTypes: [],
      toolboxes: [],
      scenarios: [],
      codeTemplates: [],
      dataSources: [],
    },
    inputs: [],
    changelog: [],
  };
}

function marketplaceInstallResponse(): MarketplaceInstallationResponse {
  const installation: MarketplaceInstallation = {
    installationId: "install-one",
    productId: "quality-pack",
    productName: "Quality Pack",
    version: "1.0.0",
    installedAt: "2026-06-05T00:00:00.000Z",
    installedBy: "admin",
    projectId: "project-one",
    projectName: "Project One",
    status: "installed",
    inputValues: {},
    generatedDraftIds: [],
  };
  const writeProjection =
    platformDatasetKernelWriteProjectionFromMarketplaceInstallations({
      generatedAt: "2026-06-05T00:00:00.000Z",
      snapshotId: "marketplace-installations:route-test",
      installations: [installation],
      activeViewInstallations: [installation],
      actor: installation.installedBy,
    });
  return {
    installation,
    writeProjection,
    publishReceipt: platformDatasetKernelProjectionPublishReceiptFromActiveView(
      writeProjection,
      writeProjection.activeView,
      "published",
    )!,
    activeView: writeProjection.activeView,
    storage: platformDatasetKernelMarketplaceStorageMetadata({
      source: "marketplace_installations",
      generatedAt: "2026-06-05T00:00:00.000Z",
    }),
  };
}

function marketplacePreflightResponse() {
  return {
    ok: true,
    status: "ready" as const,
    productId: "quality-pack",
    projectId: "project-one",
    transition: { operation: "install" as const, toVersion: "1.0.0" },
    issues: [],
    dataSourceOptions: [],
    ontologyObjectOptions: [],
    dataSourceResolutions: [],
  };
}

function marketplaceInstallationsResponse(
  installations: MarketplaceInstallation[],
): MarketplaceInstallationsResponse {
  return {
    items: installations,
    page: { limit: Math.max(1, installations.length), nextCursor: null }
  };
}

function listen(server: Server): Promise<void> {
  return new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve()),
  );
}

function close(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}
