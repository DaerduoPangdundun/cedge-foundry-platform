import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import type {
  MarketplaceProductDraftGroup,
  MarketplaceProductDraftGroupDraftResponse,
  MarketplaceProductDraftGroupPreviewResponse,
  MarketplaceProductDraftGroupPublishRequest,
  MarketplaceProductDraftGroupPublishResponse,
  MarketplaceProductDraftGroupRequest,
  MarketplaceProductDraftGroupsResponse,
} from "#shared/marketplace";
import type { PlatformMarketplaceService } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformAuthService } from "../../platform/identity/platform_auth.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import { projectContextFiltersFromUrl } from "../../platform/projects/access/project_context_filtering.js";
import { sendJson } from "../../http/http.js";
import {
  HttpRouteError,
  matchRoutePath,
  readJsonBodyWithSchema,
  sendRouteError,
} from "../../http/route_helpers.js";
import { requestIdSchema, requestRequiredTextSchema, requestStrictObject, requestTextSchema } from "../../http/request_schema.js";
import {
  MARKETPLACE_OPERATIONS,
  marketplaceRestrictedDownloadsEnabled,
  requireExplicitMarketplaceOperation,
  requireMarketplaceOperation,
  requireMarketplaceOperations,
} from "./marketplace_route_permissions.js";
import { requireRouteProjectAccess } from "../access/route_project_access.js";
import { requireRouteSessionUser, routeSessionTenantScope } from "../route_auth.js";

interface MarketplaceProductDraftGroupRouteContext {
  marketplace: PlatformMarketplaceService;
  projects?: PlatformProjectService;
  auth?: PlatformAuthService;
}

const marketplaceProductDraftGroupRequestSchema = requestStrictObject({
  groupId: requestIdSchema.optional(),
  storeId: requestIdSchema,
  title: requestRequiredTextSchema,
  products: z.array(z.record(z.string(), z.json())).min(1).max(10_000),
  inputMoves: z.array(requestStrictObject({
    downstreamProductId: requestIdSchema,
    inputId: requestIdSchema,
    upstreamProductId: requestIdSchema
  })).max(100_000).optional()
});

const marketplaceProductDraftGroupPublishRequestSchema: z.ZodType<MarketplaceProductDraftGroupPublishRequest> = requestStrictObject({
  changeTicket: requestTextSchema.optional(),
  notes: z.array(requestTextSchema).max(10_000).optional()
});

export async function handleMarketplaceProductDraftGroupRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: MarketplaceProductDraftGroupRouteContext,
): Promise<boolean> {
  if (!url.pathname.startsWith("/api/marketplace/draft-groups")) return false;
  const filters = projectContextFiltersFromUrl(url);
  try {
    if (!filters.projectId) {
      throw new HttpRouteError("Marketplace product draft groups require projectId", 400);
    }
    const session = await requireRouteSessionUser(request, context.auth);
    const userTenant = routeSessionTenantScope(session);
    const marketplace = context.marketplace.forTenant(userTenant);
    const groupRoute = matchRoutePath(url, "/api/marketplace/draft-groups/:groupId");
    const publishRoute = matchRoutePath(url, "/api/marketplace/draft-groups/:groupId/publish");

    if (request.method === "GET" && url.pathname === "/api/marketplace/draft-groups") {
      if (!marketplace.productDraftGroups) {
        throw new HttpRouteError("Marketplace product draft groups are unavailable", 503);
      }
      const access = await requireRouteProjectAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope: filters,
        mode: "read",
        area: "marketplace",
      });
      requireMarketplaceOperation(
        access,
        MARKETPLACE_OPERATIONS.readLocalStore,
        "viewer",
        "marketplace product draft groups",
      );
      const body: MarketplaceProductDraftGroupsResponse = await marketplace.productDraftGroups({
        ...filters,
        organizationId: access.organizationId,
        spaceId: access.spaceId,
      });
      sendJson(response, body);
      return true;
    }

    if (request.method === "GET" && groupRoute) {
      if (!marketplace.productDraftGroup) {
        throw new HttpRouteError("Marketplace product draft groups are unavailable", 503);
      }
      const access = await requireRouteProjectAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope: filters,
        mode: "read",
        area: "marketplace",
      });
      requireMarketplaceOperation(
        access,
        MARKETPLACE_OPERATIONS.readLocalStore,
        "viewer",
        "marketplace product draft group",
      );
      const body: MarketplaceProductDraftGroup = await marketplace.productDraftGroup(
        groupRoute.groupId,
        {
          ...filters,
          organizationId: access.organizationId,
          spaceId: access.spaceId,
        },
      );
      sendJson(response, body);
      return true;
    }

    if (request.method === "POST" && url.pathname === "/api/marketplace/draft-groups/preview") {
      if (!marketplace.previewProductDraftGroup) {
        throw new HttpRouteError("Marketplace product draft group preview is unavailable", 503);
      }
      const body = await readJsonBodyWithSchema(request, marketplaceProductDraftGroupRequestSchema) as unknown as MarketplaceProductDraftGroupRequest;
      const access = await requireRouteProjectAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope: filters,
        mode: "read",
        area: "marketplace",
      });
      requireMarketplaceOperation(
        access,
        MARKETPLACE_OPERATIONS.readLocalStore,
        "viewer",
        "marketplace product draft group preview",
      );
      requireDataFilePermission(body, access, "marketplace product draft group preview");
      const preview: MarketplaceProductDraftGroupPreviewResponse =
        await marketplace.previewProductDraftGroup(
          body,
          {
            ...filters,
            organizationId: access.organizationId,
            spaceId: access.spaceId,
          },
          access.accessOptions,
        );
      sendJson(response, preview);
      return true;
    }

    if (request.method === "POST" && url.pathname === "/api/marketplace/draft-groups") {
      if (!marketplace.createProductDraftGroup) {
        throw new HttpRouteError("Marketplace product draft group creation is unavailable", 503);
      }
      const body = await readJsonBodyWithSchema(request, marketplaceProductDraftGroupRequestSchema) as unknown as MarketplaceProductDraftGroupRequest;
      const access = await requireRouteProjectAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope: filters,
        mode: "write",
        area: "marketplace",
      });
      requireMarketplaceOperations(access, [
        { operation: MARKETPLACE_OPERATIONS.createProduct, normallyGrantedTo: "editor" },
        { operation: MARKETPLACE_OPERATIONS.editProduct, normallyGrantedTo: "editor" },
        { operation: MARKETPLACE_OPERATIONS.uploadAttachment, normallyGrantedTo: "editor" },
      ], "marketplace product draft group");
      requireDataFilePermission(body, access, "marketplace product draft group");
      const created: MarketplaceProductDraftGroupDraftResponse =
        await marketplace.createProductDraftGroup(
          { ...body, createdBy: access.actor },
          {
            ...filters,
            organizationId: access.organizationId,
            spaceId: access.spaceId,
          },
          access.accessOptions,
        );
      sendJson(response, created, 201);
      return true;
    }

    if (request.method === "POST" && publishRoute) {
      if (!marketplace.publishProductDraftGroup) {
        throw new HttpRouteError("Marketplace product draft group publication is unavailable", 503);
      }
      const body = await readJsonBodyWithSchema(request, marketplaceProductDraftGroupPublishRequestSchema);
      const access = await requireRouteProjectAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope: filters,
        mode: "write",
        area: "marketplace",
      });
      requireMarketplaceOperation(
        access,
        MARKETPLACE_OPERATIONS.finalizeProduct,
        "owner",
        "marketplace product draft group publication",
      );
      const result: MarketplaceProductDraftGroupPublishResponse =
        await marketplace.publishProductDraftGroup(
          publishRoute.groupId,
          { ...body, actor: access.actor },
          {
            ...filters,
            organizationId: access.organizationId,
            spaceId: access.spaceId,
          },
          access.accessOptions,
        );
      sendJson(response, result, result.ok ? 200 : 409);
      return true;
    }

    throw new HttpRouteError("Marketplace product draft group route not found", 404);
  } catch (error) {
    sendRouteError(response, error);
    return true;
  }
}

function requireDataFilePermission(
  request: MarketplaceProductDraftGroupRequest,
  access: Awaited<ReturnType<typeof requireRouteProjectAccess>>,
  area: string,
): void {
  if (!marketplaceRestrictedDownloadsEnabled()) return;
  const readsDataFiles = request.products.some((product) => Boolean(
    product.media?.length
    || product.mediaPackages?.length
    || product.documents?.length
    || product.documentPackages?.length,
  ));
  if (readsDataFiles) {
    requireExplicitMarketplaceOperation(access, MARKETPLACE_OPERATIONS.getResourceFiles, area);
  }
}
