import {bodylessMutationRequestSchema} from "../http/bodyless_mutation_request_schema.js";
import {readJsonBodyWithLimitAndSchema} from "../http/route_helpers.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import { sendJson } from "../http/http.js";
import { HttpRouteError, matchRoutePath, readJsonBodyWithSchema, sendRouteError } from "../http/route_helpers.js";
import type { PlatformMarketplaceService } from "../core/runtime/platform_runtime_services.js";
import { projectContextFiltersFromUrl } from "../platform/projects/access/project_context_filtering.js";
import {
  PLATFORM_PERMISSION_PLATFORM_ADMIN,
  type PlatformAuthService
} from "../platform/identity/platform_auth.js";
import type { PlatformProjectService } from "../platform/projects/platform_project_contract.js";
import { requireRouteProjectAccess } from "./access/route_project_access.js";
import { contentDispositionFileName } from "./projects/project_route_common.js";
import {
  MARKETPLACE_OPERATIONS,
  marketplaceRestrictedDownloadsEnabled,
  requireExplicitMarketplaceOperation,
  requireMarketplaceOperation,
  requireMarketplaceOperations,
} from "./marketplace/marketplace_route_permissions.js";
import {
  handleMarketplaceInstallationRoutes,
  readMarketplaceInstallationPageOptions
} from "./marketplace/marketplace_installation_routes.js";
import { handleMarketplaceProductDraftGroupRoutes } from "./marketplace/marketplace_product_draft_group_routes.js";
import {
  requireRoutePermission,
  requireRouteSessionUser,
  routeSessionTenantScope
} from "./route_auth.js";
import type {
  MarketplaceAutoUpgradePolicyDraftResponse,
  MarketplaceAutoUpgradePolicyRequest,
  MarketplaceCatalogOptions,
  MarketplaceProductAuthoringOptionsResponse,
  MarketplaceProductAuthoringPreviewResponse,
  MarketplaceProductAuthoringRequest,
  MarketplaceProductDeprecationDraftResponse,
  MarketplaceProductDeprecationRequest,
  MarketplaceProductDraftResponse,
  MarketplaceProductExportResponse,
  MarketplaceProductImportDraftResponse,
  MarketplaceProductImportPreviewResponse,
  MarketplaceProductImportRequest,
  MarketplaceStoreContentExportRequest,
  MarketplaceStoreContentImportDraftResponse,
  MarketplaceStoreContentImportPreviewResponse,
  MarketplaceStoreContentImportRequest,
  MarketplaceReleaseReadinessResponse,
  MarketplaceProductTransferReadinessResponse,
  MarketplaceProductVersionRecallDraftResponse,
  MarketplaceProductVersionRecallRequest,
  MarketplaceProductResponse,
  MarketplaceRemoteStoreGovernanceResponse,
  MarketplaceRemoteStorePolicyDraftResponse,
  MarketplaceRemoteStorePolicyRequest,
  MarketplaceProductsResponse,
  MarketplaceStoreAuthoringRequest,
  MarketplaceStoreDraftResponse,
  MarketplaceStoreSettingsRequest,
  MarketplaceStoreSettingsDraftResponse,
  MarketplaceStoresResponse,
  MarketplaceConnectedHub,
  MarketplaceConnectedHubsResponse,
  MarketplaceConnectedHubUpsertRequest,
  MarketplaceConnectedHubPublishRunResult
} from "#shared/marketplace";
import {
  marketplaceAutoUpgradePolicyRequestBodySchema,
  marketplaceConnectedHubUpsertRequestBodySchema,
  marketplaceProductAuthoringRequestBodySchema,
  marketplaceProductDeprecationRequestBodySchema,
  marketplaceProductImportRequestBodySchema,
  marketplaceReasonRequestBodySchema,
  marketplaceRemoteStorePolicyRequestBodySchema,
  marketplaceStoreAuthoringRequestBodySchema,
  marketplaceStoreContentExportRequestBodySchema,
  marketplaceStoreContentImportRequestBodySchema,
  marketplaceStoreSettingsRequestBodySchema
} from "./marketplace/marketplace_request_schemas.js";

interface MarketplaceRouteContext {
  marketplace: PlatformMarketplaceService;
  projects?: PlatformProjectService;
  auth?: PlatformAuthService;
}

export async function handleMarketplaceRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: MarketplaceRouteContext
): Promise<boolean> {
  if (!url.pathname.startsWith("/api/marketplace")) {
    return false;
  }

  if (await handleMarketplaceProductDraftGroupRoutes(request, response, url, context)) {
    return true;
  }

  const filters = projectContextFiltersFromUrl(url);
  try {
    const session = await requireRouteSessionUser(request, context.auth);
    const user = session.user;
    const userTenant = routeSessionTenantScope(session);
    const marketplace = context.marketplace.forTenant(userTenant);

    if (request.method === "GET" && url.pathname === "/api/marketplace") {
      let scope = { ...filters, ...userTenant, viewerGroupIds: user.groups };
      if (filters.projectId) {
        const access = await requireRouteProjectAccess(request, {
          auth: context.auth,
          projects: context.projects,
          scope: filters,
          mode: "read",
          area: "marketplace"
        });
        requireMarketplaceOperation(access, MARKETPLACE_OPERATIONS.readLocalStore, "viewer", "marketplace store view");
        scope = { ...scope, organizationId: access.organizationId, spaceId: access.spaceId };
      }
      const installationPage = readMarketplaceInstallationPageOptions(url);
      const rawIncludeInstallations = url.searchParams.get("includeInstallations")?.trim().toLowerCase();
      if (
        rawIncludeInstallations !== undefined
        && rawIncludeInstallations !== "true"
        && rawIncludeInstallations !== "false"
      ) {
        throw new HttpRouteError("includeInstallations must be true or false", 400);
      }
      const requestedIncludeInstallations = rawIncludeInstallations === undefined
        ? undefined
        : rawIncludeInstallations === "true";
      let catalogOptions: MarketplaceCatalogOptions | undefined;
      if (installationPage) {
        if (requestedIncludeInstallations === false) {
          throw new HttpRouteError(
            "includeInstallations=false cannot be combined with an installation page",
            400
          );
        }
        if (!filters.projectId) {
          await requireRoutePermission(
            request,
            context.auth,
            PLATFORM_PERMISSION_PLATFORM_ADMIN,
            "global Marketplace installation reads require platform admin permission"
          );
        }
        catalogOptions = { installationPage };
      } else if (requestedIncludeInstallations === true && !filters.projectId) {
        await requireRoutePermission(
          request,
          context.auth,
          PLATFORM_PERMISSION_PLATFORM_ADMIN,
          "global Marketplace installation reads require platform admin permission"
        );
        catalogOptions = { includeInstallations: true };
      } else if (requestedIncludeInstallations === false || !filters.projectId) {
        catalogOptions = { includeInstallations: false };
      }
      sendJson(response, await marketplace.catalog(
        scope,
        catalogOptions
      ));
      return true;
    }

    if (
      request.method === "GET"
      && url.pathname === "/api/marketplace/release-readiness"
    ) {
      if (!marketplace.releaseReadiness) {
        throw new HttpRouteError("marketplace release readiness is unavailable", 503);
      }
      if (!filters.projectId) {
        throw new HttpRouteError("marketplace release readiness requires projectId", 400);
      }
      const access = await requireRouteProjectAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope: filters,
        mode: "write",
        area: "marketplace release readiness"
      });
      requireMarketplaceOperation(
        access,
        MARKETPLACE_OPERATIONS.exportProduct,
        "owner",
        "marketplace release readiness",
      );
      const body: MarketplaceReleaseReadinessResponse = await marketplace.releaseReadiness({
        ...filters,
        organizationId: access.organizationId,
        spaceId: access.spaceId
      });
      sendJson(response, body);
      return true;
    }

    if (
      request.method === "GET"
      && url.pathname === "/api/marketplace/product-transfer/readiness"
    ) {
      if (!marketplace.productTransferReadiness) {
        throw new HttpRouteError("marketplace product transfer readiness is unavailable", 503);
      }
      if (!filters.projectId) {
        throw new HttpRouteError("marketplace product transfer readiness requires projectId", 400);
      }
      const access = await requireRouteProjectAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope: filters,
        mode: "read",
        area: "marketplace product transfer readiness"
      });
      requireMarketplaceOperation(access, MARKETPLACE_OPERATIONS.readLocalStore, "viewer", "marketplace product transfer readiness");
      const body: MarketplaceProductTransferReadinessResponse =
        await marketplace.productTransferReadiness({
          ...filters,
          organizationId: access.organizationId,
          spaceId: access.spaceId
        });
      sendJson(response, body);
      return true;
    }

    if (request.method === "GET" && url.pathname === "/api/marketplace/stores") {
      const body: MarketplaceStoresResponse = {
        stores: await marketplace.stores({ ...userTenant, viewerGroupIds: user.groups })
      };
      sendJson(response, body);
      return true;
    }

    if (request.method === "GET" && url.pathname === "/api/marketplace/connected-hubs") {
      if (!marketplace.connectedHubs) {
        throw new HttpRouteError("connected hubs are unavailable", 503);
      }
      await requireRoutePermission(
        request,
        context.auth,
        PLATFORM_PERMISSION_PLATFORM_ADMIN,
        "connected hubs require enrollment administration permission"
      );
      const body: MarketplaceConnectedHubsResponse = await marketplace.connectedHubs(userTenant);
      sendJson(response, body);
      return true;
    }

    const connectedHubRoute = matchRoutePath(url, "/api/marketplace/connected-hubs/:hubId");
    if (request.method === "PUT" && connectedHubRoute) {
      if (!marketplace.upsertConnectedHub) {
        throw new HttpRouteError("connected hub configuration is unavailable", 503);
      }
      await requireRoutePermission(
        request,
        context.auth,
        PLATFORM_PERMISSION_PLATFORM_ADMIN,
        "connected hub configuration requires enrollment administration permission"
      );
      const requestBody = await readJsonBodyWithSchema(request, marketplaceConnectedHubUpsertRequestBodySchema) as MarketplaceConnectedHubUpsertRequest;
      if (requestBody.hubId && requestBody.hubId !== connectedHubRoute.hubId) {
        throw new HttpRouteError("connected hub ID does not match request path", 409);
      }
      const body: MarketplaceConnectedHub = await marketplace.upsertConnectedHub(
        { ...requestBody, hubId: connectedHubRoute.hubId },
        user.userId,
        userTenant,
      );
      sendJson(response, body);
      return true;
    }

    const connectedHubVerifyRoute = matchRoutePath(url, "/api/marketplace/connected-hubs/:hubId/verify");
    if (request.method === "POST" && connectedHubVerifyRoute) {
      if (!marketplace.verifyConnectedHub) {
        throw new HttpRouteError("connected hub verification is unavailable", 503);
      }
      await requireRoutePermission(
        request,
        context.auth,
        PLATFORM_PERMISSION_PLATFORM_ADMIN,
        "connected hub verification requires enrollment administration permission"
      );
      await readJsonBodyWithLimitAndSchema(request, 1024, bodylessMutationRequestSchema);
      const body: MarketplaceConnectedHub = await marketplace.verifyConnectedHub(
        connectedHubVerifyRoute.hubId,
        user.userId,
        userTenant,
      );
      sendJson(response, body);
      return true;
    }

    if (request.method === "POST" && url.pathname === "/api/marketplace/connected-hubs/publish") {
      if (!marketplace.publishConnectedHubReleases) {
        throw new HttpRouteError("connected hub publishing is unavailable", 503);
      }
      await requireRoutePermission(
        request,
        context.auth,
        PLATFORM_PERMISSION_PLATFORM_ADMIN,
        "connected hub publishing requires enrollment administration permission"
      );
      await readJsonBodyWithLimitAndSchema(request, 1024, bodylessMutationRequestSchema);
      const body: MarketplaceConnectedHubPublishRunResult =
        await marketplace.publishConnectedHubReleases(userTenant, 100);
      sendJson(response, body);
      return true;
    }

    if (request.method === "GET" && url.pathname === "/api/marketplace/remote-stores/governance") {
      if (!marketplace.remoteStoreGovernance) {
        throw new HttpRouteError("remote Marketplace store governance is unavailable", 503);
      }
      await requireRoutePermission(
        request,
        context.auth,
        PLATFORM_PERMISSION_PLATFORM_ADMIN,
        "remote Marketplace store governance requires platform admin permission"
      );
      const body: MarketplaceRemoteStoreGovernanceResponse =
        await marketplace.remoteStoreGovernance(userTenant);
      sendJson(response, body);
      return true;
    }

    const remoteStorePolicyRoute = matchRoutePath(
      url,
      "/api/marketplace/remote-stores/:storeId/policy-drafts"
    );
    if (request.method === "POST" && remoteStorePolicyRoute) {
      if (!marketplace.createRemoteStorePolicyDraft) {
        throw new HttpRouteError("remote Marketplace store policy is unavailable", 503);
      }
      await requireRoutePermission(
        request,
        context.auth,
        PLATFORM_PERMISSION_PLATFORM_ADMIN,
        "remote Marketplace store policy requires platform admin permission"
      );
      const requestBody = await readJsonBodyWithSchema(request, marketplaceRemoteStorePolicyRequestBodySchema) as MarketplaceRemoteStorePolicyRequest;
      const body: MarketplaceRemoteStorePolicyDraftResponse =
        await marketplace.createRemoteStorePolicyDraft(
          remoteStorePolicyRoute.storeId,
          { ...requestBody, createdBy: user.userId },
          userTenant
        );
      sendJson(response, body, 201);
      return true;
    }

    if (request.method === "POST" && url.pathname === "/api/marketplace/stores/drafts") {
      if (!marketplace.createStoreDraft) {
        throw new HttpRouteError("marketplace store authoring is unavailable", 503);
      }
      const requestBody = await readJsonBodyWithSchema(request, marketplaceStoreAuthoringRequestBodySchema) as MarketplaceStoreAuthoringRequest;
      if (!filters.projectId) {
        throw new HttpRouteError("marketplace store draft requires projectId", 400);
      }
      const access = await requireRouteProjectAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope: filters,
        mode: "write",
        area: "marketplace"
      });
      requireMarketplaceOperation(access, MARKETPLACE_OPERATIONS.createLocalStore, "editor", "marketplace store creation");
      const body: MarketplaceStoreDraftResponse = await marketplace.createStoreDraft(
        { ...requestBody, createdBy: access.actor },
        {
          ...filters,
          organizationId: access.organizationId,
          spaceId: access.spaceId
        }
      );
      sendJson(response, body, 201);
      return true;
    }

    const storeSettingsRoute = matchRoutePath(
      url,
      "/api/marketplace/stores/:storeId/settings-drafts"
    );
    if (request.method === "POST" && storeSettingsRoute) {
      if (!marketplace.createStoreSettingsDraft) {
        throw new HttpRouteError("marketplace store settings are unavailable", 503);
      }
      const requestBody = await readJsonBodyWithSchema(request, marketplaceStoreSettingsRequestBodySchema) as MarketplaceStoreSettingsRequest;
      if (!filters.projectId) {
        throw new HttpRouteError("marketplace store settings require projectId", 400);
      }
      const editsStoreDefinition = requestBody.name !== undefined
        || requestBody.description !== undefined
        || requestBody.featuredProductIds !== undefined
        || requestBody.tagCategories !== undefined
        || requestBody.requireApprovalForNewVersions !== undefined;
      const editsStoreLinks = requestBody.linkedStoreIds !== undefined;
      if (!editsStoreDefinition && !editsStoreLinks) {
        throw new HttpRouteError("marketplace store settings require at least one change", 400);
      }
      const access = await requireRouteProjectAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope: filters,
        mode: editsStoreDefinition ? "write" : "read",
        area: "marketplace store settings"
      });
      if (editsStoreDefinition) {
        requireMarketplaceOperation(
          access,
          MARKETPLACE_OPERATIONS.editLocalStore,
          "editor",
          "marketplace store settings",
        );
      }
      if (editsStoreLinks) {
        requireMarketplaceOperation(
          access,
          MARKETPLACE_OPERATIONS.linkToLocalStore,
          "viewer",
          "marketplace cross-store links",
        );
      }
      const body: MarketplaceStoreSettingsDraftResponse =
        await marketplace.createStoreSettingsDraft(
          storeSettingsRoute.storeId,
          { ...requestBody, createdBy: access.actor },
          {
            ...filters,
            organizationId: access.organizationId,
            spaceId: access.spaceId
          }
        );
      sendJson(response, body, 201);
      return true;
    }

    const storeImportPreviewRoute = matchRoutePath(
      url,
      "/api/marketplace/stores/:storeId/imports/preview"
    );
    const storeImportDraftRoute = matchRoutePath(
      url,
      "/api/marketplace/stores/:storeId/imports/drafts"
    );
    if (request.method === "POST" && (storeImportPreviewRoute || storeImportDraftRoute)) {
      const storeId = (storeImportPreviewRoute ?? storeImportDraftRoute)!.storeId;
      if (!filters.projectId) {
        throw new HttpRouteError("marketplace product import requires projectId", 400);
      }
      const access = await requireRouteProjectAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope: filters,
        mode: "write",
        area: "marketplace product import"
      });
      requireMarketplaceOperation(access, MARKETPLACE_OPERATIONS.importProduct, "owner", "marketplace product import");
      const requestBody = await readJsonBodyWithSchema(request, marketplaceProductImportRequestBodySchema) as unknown as MarketplaceProductImportRequest;
      const scope = {
        ...filters,
        organizationId: access.organizationId,
        spaceId: access.spaceId
      };
      if (storeImportPreviewRoute) {
        if (!marketplace.previewProductImport) {
          throw new HttpRouteError("marketplace product import is unavailable", 503);
        }
        const body: MarketplaceProductImportPreviewResponse =
          await marketplace.previewProductImport(storeId, requestBody, scope);
        sendJson(response, body);
      } else {
        if (!marketplace.createProductImportDraft) {
          throw new HttpRouteError("marketplace product import is unavailable", 503);
        }
        const body: MarketplaceProductImportDraftResponse =
          await marketplace.createProductImportDraft(
            storeId,
            { ...requestBody, createdBy: access.actor },
            scope
          );
        sendJson(response, body, 201);
      }
      return true;
    }

    const storeContentImportPreviewRoute = matchRoutePath(
      url,
      "/api/marketplace/stores/:storeId/imports/content/preview"
    );
    const storeContentImportDraftRoute = matchRoutePath(
      url,
      "/api/marketplace/stores/:storeId/imports/content/drafts"
    );
    if (request.method === "POST" && (storeContentImportPreviewRoute || storeContentImportDraftRoute)) {
      const storeId = (storeContentImportPreviewRoute ?? storeContentImportDraftRoute)!.storeId;
      if (!filters.projectId) throw new HttpRouteError("marketplace store content import requires projectId", 400);
      const access = await requireRouteProjectAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope: filters,
        mode: "write",
        area: "marketplace store content import"
      });
      requireMarketplaceOperation(access, MARKETPLACE_OPERATIONS.importProduct, "owner", "marketplace store content import");
      const requestBody = await readJsonBodyWithSchema(request, marketplaceStoreContentImportRequestBodySchema) as unknown as MarketplaceStoreContentImportRequest;
      const scope = {
        ...filters,
        organizationId: access.organizationId,
        spaceId: access.spaceId
      };
      if (storeContentImportPreviewRoute) {
        if (!marketplace.previewStoreContentImport) {
          throw new HttpRouteError("marketplace store content import is unavailable", 503);
        }
        const body: MarketplaceStoreContentImportPreviewResponse =
          await marketplace.previewStoreContentImport(storeId, requestBody, scope);
        sendJson(response, body);
      } else {
        if (!marketplace.createStoreContentImportDrafts) {
          throw new HttpRouteError("marketplace store content import is unavailable", 503);
        }
        const body: MarketplaceStoreContentImportDraftResponse =
          await marketplace.createStoreContentImportDrafts(
            storeId,
            { ...requestBody, createdBy: access.actor },
            scope
          );
        sendJson(response, body, 201);
      }
      return true;
    }

    if (request.method === "GET" && url.pathname === "/api/marketplace/products") {
      const storeId = url.searchParams.get("storeId");
      const body: MarketplaceProductsResponse = {
        products: await marketplace.products(
          storeId ?? undefined,
          { ...userTenant, viewerGroupIds: user.groups }
        )
      };
      sendJson(response, body);
      return true;
    }

    if (request.method === "GET" && url.pathname === "/api/marketplace/authoring/options") {
      if (!filters.projectId) {
        throw new HttpRouteError("marketplace authoring requires projectId", 400);
      }
      const access = await requireRouteProjectAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope: filters,
        mode: "read",
        area: "marketplace"
      });
      requireMarketplaceOperation(access, MARKETPLACE_OPERATIONS.readLocalStore, "viewer", "marketplace product authoring options");
      const body: MarketplaceProductAuthoringOptionsResponse = await marketplace.authoringOptions(
        {
          ...filters,
          organizationId: access.organizationId,
          spaceId: access.spaceId
        },
        access.accessOptions
      );
      sendJson(response, body);
      return true;
    }

    if (request.method === "POST" && url.pathname === "/api/marketplace/products/preview") {
      const requestBody = await readJsonBodyWithSchema(request, marketplaceProductAuthoringRequestBodySchema) as unknown as MarketplaceProductAuthoringRequest;
      if (!filters.projectId) {
        throw new HttpRouteError("marketplace product preview requires projectId", 400);
      }
      const access = await requireRouteProjectAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope: filters,
        mode: "read",
        area: "marketplace"
      });
      requireMarketplaceOperation(access, MARKETPLACE_OPERATIONS.readLocalStore, "viewer", "marketplace product preview");
      if (marketplaceRestrictedDownloadsEnabled() && marketplaceAuthoringReadsDataFiles(requestBody)) {
        requireExplicitMarketplaceOperation(access, MARKETPLACE_OPERATIONS.getResourceFiles, "marketplace data-bearing product preview");
      }
      const body: MarketplaceProductAuthoringPreviewResponse = await marketplace.previewProduct(
        requestBody,
        {
          ...filters,
          organizationId: access.organizationId,
          spaceId: access.spaceId
        },
        access.accessOptions
      );
      sendJson(response, body);
      return true;
    }

    if (request.method === "POST" && url.pathname === "/api/marketplace/products/drafts") {
      const requestBody = await readJsonBodyWithSchema(request, marketplaceProductAuthoringRequestBodySchema) as unknown as MarketplaceProductAuthoringRequest;
      if (!filters.projectId) {
        throw new HttpRouteError("marketplace product draft requires projectId", 400);
      }
      const access = await requireRouteProjectAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope: filters,
        mode: "write",
        area: "marketplace"
      });
      requireMarketplaceOperations(access, [
        { operation: MARKETPLACE_OPERATIONS.createProduct, normallyGrantedTo: "editor" },
        { operation: MARKETPLACE_OPERATIONS.editProduct, normallyGrantedTo: "editor" },
        { operation: MARKETPLACE_OPERATIONS.uploadAttachment, normallyGrantedTo: "editor" },
      ], "marketplace product draft");
      if (marketplaceRestrictedDownloadsEnabled() && marketplaceAuthoringReadsDataFiles(requestBody)) {
        requireExplicitMarketplaceOperation(access, MARKETPLACE_OPERATIONS.getResourceFiles, "marketplace data-bearing product draft");
      }
      const body: MarketplaceProductDraftResponse = await marketplace.createProductDraft(
        { ...requestBody, createdBy: access.actor },
        {
          ...filters,
          organizationId: access.organizationId,
          spaceId: access.spaceId
        },
        access.accessOptions
      );
      sendJson(response, body, 201);
      return true;
    }

    const versionRecallRoute = matchRoutePath(
      url,
      "/api/marketplace/products/:productId/versions/:version/recall-drafts"
    );
    if (request.method === "POST" && versionRecallRoute) {
      if (!marketplace.createVersionRecallDraft) {
        throw new HttpRouteError("marketplace version recall is unavailable", 503);
      }
      const requestBody = await readJsonBodyWithSchema(request, marketplaceReasonRequestBodySchema) as MarketplaceProductVersionRecallRequest;
      if (!filters.projectId) {
        throw new HttpRouteError("marketplace version recall requires projectId", 400);
      }
      const access = await requireRouteProjectAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope: filters,
        mode: "write",
        area: "marketplace"
      });
      requireMarketplaceOperation(access, MARKETPLACE_OPERATIONS.editProduct, "editor", "marketplace version recall");
      const body: MarketplaceProductVersionRecallDraftResponse =
        await marketplace.createVersionRecallDraft(
          versionRecallRoute.productId,
          versionRecallRoute.version,
          { ...requestBody, createdBy: access.actor },
          {
            ...filters,
            organizationId: access.organizationId,
            spaceId: access.spaceId
          }
        );
      sendJson(response, body, 201);
      return true;
    }

    const productExportRoute = matchRoutePath(
      url,
      "/api/marketplace/products/:productId/versions/:version/export"
    );
    const productExportDownloadRoute = matchRoutePath(
      url,
      "/api/marketplace/product-exports/:downloadToken"
    );
    const storeContentExportRoute = matchRoutePath(
      url,
      "/api/marketplace/stores/:storeId/exports"
    );
    if (request.method === "GET" && productExportDownloadRoute) {
      if (!marketplace.downloadProductExport) {
        throw new HttpRouteError("marketplace product export download is unavailable", 503);
      }
      if (!filters.projectId) {
        throw new HttpRouteError("marketplace product export download requires projectId", 400);
      }
      const access = await requireRouteProjectAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope: filters,
        mode: "read",
        area: "marketplace product export download"
      });
      requireMarketplaceOperation(
        access,
        MARKETPLACE_OPERATIONS.exportProduct,
        "owner",
        "marketplace product export download",
      );
      const download = await marketplace.downloadProductExport(
        productExportDownloadRoute.downloadToken,
        {
          ...filters,
          actor: access.actor,
          organizationId: access.organizationId,
          spaceId: access.spaceId
        }
      );
      sendMarketplaceProductExportDownload(response, download);
      return true;
    }
    if (request.method === "POST" && productExportRoute) {
      if (!marketplace.exportProduct) {
        throw new HttpRouteError("marketplace product export is unavailable", 503);
      }
      if (!filters.projectId) {
        throw new HttpRouteError("marketplace product export requires projectId", 400);
      }
      const access = await requireRouteProjectAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope: filters,
        mode: "write",
        area: "marketplace product export"
      });
      requireMarketplaceOperation(access, MARKETPLACE_OPERATIONS.exportProduct, "owner", "marketplace product export");
      await readJsonBodyWithLimitAndSchema(request, 1024, bodylessMutationRequestSchema);
      const body: MarketplaceProductExportResponse = await marketplace.exportProduct(
        productExportRoute.productId,
        productExportRoute.version,
        {
          ...filters,
          actor: access.actor,
          organizationId: access.organizationId,
          spaceId: access.spaceId
        }
      );
      sendJson(response, body);
      return true;
    }
    if (request.method === "POST" && storeContentExportRoute) {
      if (!marketplace.exportStoreContent) {
        throw new HttpRouteError("marketplace store content export is unavailable", 503);
      }
      if (!filters.projectId) throw new HttpRouteError("marketplace store content export requires projectId", 400);
      const access = await requireRouteProjectAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope: filters,
        mode: "write",
        area: "marketplace store content export"
      });
      requireMarketplaceOperation(access, MARKETPLACE_OPERATIONS.exportProduct, "owner", "marketplace store content export");
      const requestBody = await readJsonBodyWithSchema(request, marketplaceStoreContentExportRequestBodySchema) as MarketplaceStoreContentExportRequest;
      const body: MarketplaceProductExportResponse = await marketplace.exportStoreContent(
        storeContentExportRoute.storeId,
        requestBody,
        {
          ...filters,
          actor: access.actor,
          organizationId: access.organizationId,
          spaceId: access.spaceId
        }
      );
      sendJson(response, body);
      return true;
    }

    const productRoute = matchRoutePath(url, "/api/marketplace/products/:productId");
    const productDeprecationRoute = matchRoutePath(
      url,
      "/api/marketplace/products/:productId/deprecation-drafts"
    );
    if (request.method === "POST" && productDeprecationRoute) {
      if (!marketplace.createProductDeprecationDraft) {
        throw new HttpRouteError("marketplace product deprecation is unavailable", 503);
      }
      const requestBody = await readJsonBodyWithSchema(request, marketplaceProductDeprecationRequestBodySchema) as MarketplaceProductDeprecationRequest;
      if (!filters.projectId) {
        throw new HttpRouteError("marketplace product deprecation requires projectId", 400);
      }
      const access = await requireRouteProjectAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope: filters,
        mode: "write",
        area: "marketplace"
      });
      requireMarketplaceOperation(access, MARKETPLACE_OPERATIONS.editProduct, "editor", "marketplace product deprecation");
      const body: MarketplaceProductDeprecationDraftResponse =
        await marketplace.createProductDeprecationDraft(
          productDeprecationRoute.productId,
          { ...requestBody, createdBy: access.actor },
          {
            ...filters,
            organizationId: access.organizationId,
            spaceId: access.spaceId
          }
        );
      sendJson(response, body, 201);
      return true;
    }

    const autoUpgradePolicyRoute = matchRoutePath(
      url,
      "/api/marketplace/products/:productId/auto-upgrade-policy-drafts"
    );
    if (request.method === "POST" && autoUpgradePolicyRoute) {
      if (!marketplace.createAutoUpgradePolicyDraft) {
        throw new HttpRouteError("marketplace auto-upgrade policy is unavailable", 503);
      }
      const requestBody = await readJsonBodyWithSchema(request, marketplaceAutoUpgradePolicyRequestBodySchema) as MarketplaceAutoUpgradePolicyRequest;
      if (!filters.projectId) {
        throw new HttpRouteError("marketplace auto-upgrade policy requires projectId", 400);
      }
      const access = await requireRouteProjectAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope: filters,
        mode: "write",
        area: "marketplace"
      });
      requireMarketplaceOperation(access, MARKETPLACE_OPERATIONS.editProduct, "editor", "marketplace automatic upgrade policy");
      const body: MarketplaceAutoUpgradePolicyDraftResponse =
        await marketplace.createAutoUpgradePolicyDraft(
          autoUpgradePolicyRoute.productId,
          { ...requestBody, createdBy: access.actor },
          {
            ...filters,
            organizationId: access.organizationId,
            spaceId: access.spaceId
          }
        );
      sendJson(response, body, 201);
      return true;
    }

    if (request.method === "GET" && productRoute) {
      const body: MarketplaceProductResponse = {
        product: await marketplace.product(
          productRoute.productId,
          { ...userTenant, viewerGroupIds: user.groups }
        )
      };
      sendJson(response, body);
      return true;
    }

    if (await handleMarketplaceInstallationRoutes(request, response, url, {
      marketplace,
      projects: context.projects,
      auth: context.auth,
      filters,
      userTenant
    })) return true;

    sendJson(response, { error: "marketplace endpoint not found" }, 404);
    return true;
  } catch (error) {
    sendRouteError(response, error);
    return true;
  }
}

function sendMarketplaceProductExportDownload(
  response: ServerResponse,
  download: { body: string; fileName: string; expiresAt: string },
): void {
  const body = Buffer.from(download.body, "utf8");
  response.writeHead(200, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": body.byteLength,
    "Content-Disposition": contentDispositionFileName(download.fileName),
    "Cache-Control": "private, no-store, max-age=0",
    "Pragma": "no-cache",
    "Expires": "0",
    "X-Content-Type-Options": "nosniff",
    "X-Marketplace-Download-Expires-At": download.expiresAt,
  });
  response.end(body);
}

function marketplaceAuthoringReadsDataFiles(request: MarketplaceProductAuthoringRequest): boolean {
  return Boolean(
    request.media?.length
    || request.mediaPackages?.length
    || request.documents?.length
    || request.documentPackages?.length
  );
}
