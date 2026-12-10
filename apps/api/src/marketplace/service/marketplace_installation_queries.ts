import { listMarketplaceInstallationPlanningState, listMarketplaceInstallations, listMarketplaceInstallationsPage, MarketplaceError } from "../core/marketplace.js";
import { marketplaceLinkedInstallationAvailability } from "../installation/marketplace_linked_installation_availability.js";
import type { MarketplaceInstallationPageOptions } from "#shared/marketplace";
import { marketplaceFoundryProductInstallationRecord } from "../products/marketplace_foundry_products.js";
import { reportPendingMarketplaceFoundryProductStatuses } from "../products/marketplace_foundry_product_reporting.js";
import type { PlatformMarketplaceService } from "../../core/runtime/platform_runtime_services.js";

import type { MarketplaceServiceDependencies } from "./marketplace_service_dependencies.js";

export function createMarketplaceInstallationQueries(dependencies: Pick<MarketplaceServiceDependencies, "appRoot" | "storage" | "persistence" | "context" | "scopedFilters" | "effectiveCatalog" | "attachUninstallJobs" | "service">): Pick<PlatformMarketplaceService, "installations" | "installationsPage" | "linkedInstallationCandidates" | "foundryProductInstallations" | "reportFoundryProductStatuses"> {
 const { appRoot, storage, persistence, context, scopedFilters, effectiveCatalog, attachUninstallJobs, service } = dependencies;
 return {
installations: async (filters = {}) => attachUninstallJobs(
      await listMarketplaceInstallations(
        appRoot,
        storage,
        persistence,
        scopedFilters(filters)
      ),
      filters
    ),
installationsPage: async (filters = {}, options: MarketplaceInstallationPageOptions = {}) => {
      const result = await listMarketplaceInstallationsPage(
        appRoot,
        storage,
        persistence,
        scopedFilters(filters),
        options
      );
      return {
        ...result,
        installations: await attachUninstallJobs(result.items, filters)
      };
    },
linkedInstallationCandidates: async (
      downstreamProductId,
      downstreamVersion,
      projectIds,
      filters = {},
    ) => {
      const productId = downstreamProductId.trim();
      const projectIdSet = new Set(projectIds.map((value) => value.trim()).filter(Boolean));
      if (!productId) {
        throw new MarketplaceError("Marketplace linked installation candidate lookup requires downstream product id.");
      }
      if (!projectIdSet.size || projectIdSet.size > 100) {
        throw new MarketplaceError("Marketplace linked installation candidate lookup requires 1-100 project ids.");
      }
      const candidates = await listMarketplaceInstallationPlanningState(
        storage,
        persistence,
        scopedFilters(filters)
      );
      return marketplaceLinkedInstallationAvailability(
        await effectiveCatalog(filters),
        productId,
        downstreamVersion,
        candidates,
        [...projectIdSet],
      );
    },
foundryProductInstallations: async (filters = {}, options: MarketplaceInstallationPageOptions = {}) => {
      const result = await service.installationsPage!(filters, {
        ...options,
        foundryProductOnly: true
      });
      const installations = result.items
        .map(marketplaceFoundryProductInstallationRecord)
        .filter((record) => record !== undefined);
      return {
        items: installations,
        page: result.page,
        summary: {
          pageTotal: installations.length,
          managed: installations.filter((record) => record.management.deliveryMode === "managed").length,
          artifact: installations.filter((record) => record.management.deliveryMode === "artifact").length,
          healthy: installations.filter((record) => record.health === "healthy").length,
          inProgress: installations.filter((record) => record.health === "in_progress").length,
          failed: installations.filter((record) => record.health === "failed").length
        }
      };
    },
reportFoundryProductStatuses: async (filters = {}, limit = 100, now = new Date()) =>
      reportPendingMarketplaceFoundryProductStatuses({
        storage,
        persistence,
        tenant: scopedFilters(filters),
        reporter: context.foundryProductStatusReporter,
        limit,
        now
      })
 };
}
