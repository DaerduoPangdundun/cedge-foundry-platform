import { MarketplaceError } from "../core/marketplace.js";
import { listActiveMarketplaceUninstallJobs } from "../uninstall/marketplace_uninstall_persistence.js";
import { reconcileMarketplaceUninstall } from "../uninstall/marketplace_uninstall_reconciliation.js";
import { forceDeleteMarketplaceUninstall, retryMarketplaceUninstall } from "../uninstall/marketplace_uninstall_failure_recovery.js";
import type { PlatformMarketplaceService } from "../../core/runtime/platform_runtime_services.js";
import { persistenceNamespace } from "../../core/persistence/platform_persistence_helpers.js";

import type { MarketplaceServiceDependencies } from "./marketplace_service_dependencies.js";

export function createMarketplaceUninstallOperations(dependencies: Pick<MarketplaceServiceDependencies, "appRoot" | "storage" | "persistence" | "context" | "scopedFilters" | "effectiveCatalog" | "service">): Pick<PlatformMarketplaceService, "reconcileUninstall" | "retryUninstall" | "forceDeleteUninstall" | "resumeUninstalls"> {
 const { appRoot, storage, persistence, context, scopedFilters, effectiveCatalog, service } = dependencies;
 return {
reconcileUninstall: async (uninstallId, actor, filters = {}) =>
      reconcileMarketplaceUninstall(
        appRoot,
        uninstallId,
        actor,
        storage,
        persistence,
        scopedFilters(filters),
        context,
        await effectiveCatalog(filters)
      ),
retryUninstall: async (uninstallId, actor, filters = {}, projectAccess) =>
      retryMarketplaceUninstall(
        appRoot,
        uninstallId,
        actor,
        storage,
        persistence,
        scopedFilters(filters),
        projectAccess
      ),
forceDeleteUninstall: async (uninstallId, actor, reason, filters = {}, projectAccess) =>
      forceDeleteMarketplaceUninstall(
        appRoot,
        uninstallId,
        actor,
        reason,
        storage,
        persistence,
        scopedFilters(filters),
        projectAccess
      ),
resumeUninstalls: async (filters = {}, limit = 50) => {
      if (!persistence) {
        throw new MarketplaceError(
          "PostgreSQL persistence is required for Marketplace uninstall recovery.",
          503
        );
      }
      const scope = scopedFilters(filters);
      const jobs = await listActiveMarketplaceUninstallJobs(
        persistence,
        persistenceNamespace(storage.namespace),
        scope,
        limit
      );
      const results = [];
      for (const job of jobs) {
        results.push(await service.reconcileUninstall!(
          job.uninstallId,
          "runtime:marketplace-reconciler",
          { ...scope, projectId: job.projectId }
        ));
      }
      return results;
    }
 };
}
