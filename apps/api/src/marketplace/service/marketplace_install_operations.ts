import { getMarketplaceProduct, installMarketplaceProduct } from "../core/marketplace.js";
import { marketplaceProjectAccess, requireMarketplaceProjectOperationAccess } from "../core/marketplace_project_access.js";
import type { MarketplaceCatalogSeed, MarketplaceInstallRequest, MarketplaceFoundryProductManagedInstallRequest } from "#shared/marketplace";
import { marketplaceManagedFoundryProductExecution } from "../products/marketplace_foundry_products.js";
import { assertMarketplaceConnectedHubInstallationAllowed } from "../hubs/marketplace_connected_hubs.js";
import type { PlatformMarketplaceService } from "../../core/runtime/platform_runtime_services.js";
import { marketplaceInstallationAccessElevation } from "./marketplace_service_authority.js";

import type { MarketplaceServiceDependencies } from "./marketplace_service_dependencies.js";

export function createMarketplaceInstallOperations(dependencies: Pick<MarketplaceServiceDependencies, "appRoot" | "catalog" | "storage" | "persistence" | "context" | "scopedFilters" | "connectedHubDependencies" | "effectiveCatalog">): Pick<PlatformMarketplaceService, "install" | "installManagedFoundryProduct" | "installProductPackage"> {
 const { appRoot, catalog, storage, persistence, context, scopedFilters, connectedHubDependencies, effectiveCatalog } = dependencies;
 return {
install: async (body: MarketplaceInstallRequest, filters = {}, projectAccess, ontologyAuthorization) => {
      const serverIssuedProjectAccess = marketplaceProjectAccess({ projectAccess });
      requireMarketplaceProjectOperationAccess(
        body.installedBy?.trim() ?? "",
        serverIssuedProjectAccess,
        "install",
        filters.projectId ?? body.projectId ?? ""
      );
      const projectId = filters.projectId ?? body.projectId ?? "";
      const verifiedProjectAccess = marketplaceInstallationAccessElevation("execute governed Marketplace installation", { projectId });
      return installMarketplaceProduct(
        appRoot,
        await effectiveCatalog(filters),
        body,
        storage,
        persistence,
        scopedFilters(filters),
        { ...context, ...(ontologyAuthorization ? { pipelineOntologyAuthorization: ontologyAuthorization } : {}) },
        { projectAccess: verifiedProjectAccess }
      );
    },
installManagedFoundryProduct: async (
      body: MarketplaceFoundryProductManagedInstallRequest,
      filters = {},
      projectAccess
    ) => {
      const serverIssuedProjectAccess = marketplaceProjectAccess({ projectAccess });
      requireMarketplaceProjectOperationAccess(
        body.installedBy?.trim() ?? "",
        serverIssuedProjectAccess,
        "install",
        filters.projectId ?? body.projectId ?? ""
      );
      const { provider: _provider, providerInstallationId: _providerInstallationId,
        changeId: _changeId, changedAt: _changedAt, hubId: _hubId,
        apolloEnvironmentId: _apolloEnvironmentId, ...request } = body;
      const projectId = filters.projectId ?? request.projectId ?? "";
      const managedCatalog = await effectiveCatalog(filters);
      const product = getMarketplaceProduct(
        request.productId?.trim() || "",
        managedCatalog,
        request.version,
      );
      await assertMarketplaceConnectedHubInstallationAllowed(
        connectedHubDependencies(filters),
        body,
        product,
        scopedFilters(filters).spaceId,
      );
      const verifiedProjectAccess = marketplaceInstallationAccessElevation("execute governed Marketplace installation", { projectId });
      return installMarketplaceProduct(
        appRoot,
        managedCatalog,
        request,
        storage,
        persistence,
        scopedFilters(filters),
        context,
        {
          projectAccess: verifiedProjectAccess,
          foundryProduct: marketplaceManagedFoundryProductExecution(body)
        }
      );
    },
installProductPackage: async (product, body, filters = {}, projectAccess) => {
      const request: MarketplaceInstallRequest = {
        ...body,
        productId: product.productId,
        version: product.version
      };
      requireMarketplaceProjectOperationAccess(
        request.installedBy?.trim() ?? "",
        projectAccess,
        "install",
        filters.projectId ?? request.projectId ?? ""
      );
      const projectId = filters.projectId ?? request.projectId ?? "";
      const verifiedProjectAccess = marketplaceInstallationAccessElevation("execute governed Marketplace installation", { projectId });
      const catalog = await effectiveCatalog(filters);
      const generatedCatalog: MarketplaceCatalogSeed = {
        ...catalog,
        products: [
          ...catalog.products.filter((candidate) => !(
            candidate.productId === product.productId && candidate.version === product.version
          )),
          product
        ]
      };
      return installMarketplaceProduct(
        appRoot,
        generatedCatalog,
        request,
        storage,
        persistence,
        scopedFilters(filters),
        context,
        { projectAccess: verifiedProjectAccess }
      );
    }
 };
}
