import { getMarketplaceInstallationById, listMarketplaceInstallationDependencyState, listMarketplaceInstallations, MarketplaceError } from "../core/marketplace.js";
import { marketplaceProjectAccess } from "../core/marketplace_project_access.js";
import { marketplaceOwnedUninstallResources } from "../uninstall/marketplace_uninstall.js";
import { marketplaceUninstallDependencyBlockers } from "../uninstall/marketplace_uninstall_dependencies.js";
import { listMarketplaceUninstallJobs } from "../uninstall/marketplace_uninstall_persistence.js";
import type { MarketplaceUninstallPreviewResponse } from "#shared/marketplace";
import type { PlatformMarketplaceService } from "../../core/runtime/platform_runtime_services.js";
import { persistenceNamespace } from "../../core/persistence/platform_persistence_helpers.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";

import type { MarketplaceServiceScope } from "./marketplace_service_scope.js";
import type { MarketplaceCatalogReader } from "./marketplace_service_dependencies.js";

export function createMarketplaceInstallationPreview(dependencies: MarketplaceServiceScope & MarketplaceCatalogReader) {
 const { appRoot, catalog, storage, persistence, context, scopedFilters, effectiveCatalog } = dependencies;
const uninstallPreview = async (
    installationId: string,
    filters: PlatformTenantScope & { projectId?: string } = {},
    projectAccess?: Parameters<NonNullable<PlatformMarketplaceService["previewUninstall"]>>[2]
  ): Promise<MarketplaceUninstallPreviewResponse> => {
    marketplaceProjectAccess({ projectAccess });
    if (!context.foundryConfig) {
      throw new MarketplaceError("Foundry Config is required for Marketplace uninstall", 503);
    }
    const projectId = filters.projectId?.trim();
    if (!projectId) {
      throw new MarketplaceError("Marketplace uninstall preview requires projectId");
    }
    const scope = scopedFilters(filters);
    const [installation, installations] = await Promise.all([
      getMarketplaceInstallationById(installationId, storage, persistence, scope),
      listMarketplaceInstallationDependencyState(storage, persistence, {
        ...(scope.organizationId ? { organizationId: scope.organizationId } : {}),
        ...(scope.spaceId ? { spaceId: scope.spaceId } : {})
      })
    ]);
    if (!installation) {
      throw new MarketplaceError("Marketplace installation was not found in project scope", 404);
    }
    if (installation.projectId !== projectId) {
      throw new MarketplaceError("Marketplace uninstall project scope mismatch", 403);
    }
    if (installation.status !== "installed" && installation.status !== "superseded") {
      throw new MarketplaceError("Only an installed Marketplace product or a superseded Marketplace product can be uninstalled", 409);
    }
    const ownershipDrafts = await Promise.all(
      installation.generatedDraftIds.map((draftId) =>
        context.foundryConfig!.getDraft(draftId, scope)
      )
    );
    const catalog = await effectiveCatalog(filters);
    const product = catalog.productVersions?.find((candidate) =>
      candidate.productId === installation.productId
      && candidate.version === installation.version
    )?.product ?? catalog.products.find((candidate) =>
      candidate.productId === installation.productId
      && candidate.version === installation.version
    ) ?? installation.productSnapshot;
    const catalogProducts = [
      ...(catalog.productVersions ?? []).map((version) => version.product),
      ...catalog.products
    ];
    const dependencyBlockers = product
      ? marketplaceUninstallDependencyBlockers(
          installation,
          product,
          installations,
          catalogProducts
        )
      : [];
    return {
      installationId: installation.installationId,
      productId: installation.productId,
      productName: installation.productName,
      version: installation.version,
      projectId: installation.projectId,
      resources: marketplaceOwnedUninstallResources(
        installation,
        ownershipDrafts,
        product
      ),
      ...(dependencyBlockers.length ? { dependencyBlockers } : {}),
      confirmationPhrase: "delete installation",
      irreversible: true
    };
  };
const attachUninstallJobs = async (
    installations: Awaited<ReturnType<typeof listMarketplaceInstallations>>,
    filters: PlatformTenantScope
  ) => {
    if (!persistence || !installations.length) return installations;
    const jobs = await listMarketplaceUninstallJobs(
      persistence,
      persistenceNamespace(storage.namespace),
      scopedFilters(filters)
    );
    const byInstallationId = new Map(
      jobs.map((job) => [job.installationId, job])
    );
    return installations.map((installation) => {
      const uninstall = byInstallationId.get(installation.installationId);
      return uninstall ? { ...installation, uninstall } : installation;
    });
  };
 return { uninstallPreview, attachUninstallJobs };
}
