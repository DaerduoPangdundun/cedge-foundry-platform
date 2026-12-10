import { listMarketplaceActiveInstallationsForProduct, MarketplaceError } from "../core/marketplace.js";
import { isMarketplaceMaintenanceDay, marketplaceOfficialReleaseChannel, validMarketplaceMaintenanceTime } from "../products/marketplace_auto_upgrade_policy.js";
import type { MarketplaceMaintenanceWindow } from "#shared/marketplace";
import type { PlatformMarketplaceService } from "../../core/runtime/platform_runtime_services.js";

import type { MarketplaceServiceDependencies } from "./marketplace_service_dependencies.js";

export function createMarketplacePolicyOperations(dependencies: Pick<MarketplaceServiceDependencies, "storage" | "persistence" | "context" | "scopedFilters" | "effectiveCatalog">): Pick<PlatformMarketplaceService, "createVersionRecallDraft" | "createProductDeprecationDraft" | "createAutoUpgradePolicyDraft"> {
 const { storage, persistence, context, scopedFilters, effectiveCatalog } = dependencies;
 return {
createVersionRecallDraft: async (productId, version, body, filters = {}) => {
      if (!context.foundryConfig) {
        throw new MarketplaceError("Foundry Config is required for Marketplace version recall", 503);
      }
      const projectId = filters.projectId;
      if (!projectId) throw new MarketplaceError("Marketplace version recall requires projectId");
      const actor = body.createdBy?.trim();
      if (!actor) throw new MarketplaceError("Marketplace version recall requires verified actor", 401);
      const reason = body.reason?.trim();
      if (!reason) throw new MarketplaceError("Marketplace version recall requires a reason");
      const recallCatalog = await effectiveCatalog(filters);
      const productVersion = recallCatalog.productVersions?.find((item) =>
        item.productId === productId
        && item.version === version
        && item.status !== "recalled"
      );
      if (!productVersion) {
        throw new MarketplaceError("Marketplace product version was not found or is already recalled", 404);
      }
      const store = recallCatalog.stores.find((item) =>
        item.storeId === productVersion.product.storeId
      );
      if (!store) throw new MarketplaceError("Marketplace product store was not found", 404);
      if (store.kind !== "local") {
        throw new MarketplaceError("Remote Marketplace product versions cannot be recalled", 422);
      }
      if (store.projectId && store.projectId !== projectId) {
        throw new MarketplaceError(
          "Marketplace version recall requires write access through the store project",
          403
        );
      }
      const policy = {
        productId,
        storeId: store.storeId,
        version,
        status: "recalled" as const,
        reason,
        requestedAt: new Date().toISOString(),
        requestedBy: actor
      };
      const result = await context.foundryConfig.createDraft({
        kind: "workspace",
        title: `Recall Marketplace product ${productVersion.product.name} ${version}`,
        createdBy: actor,
        projectId,
        payload: { marketplaceProductVersionPolicy: policy },
        notes: [
          "Governed Marketplace recall policy.",
          "Publish this Foundry Config draft to block new installs and upgrades to this version."
        ]
      });
      return { policy, draft: result.draft };
    },
createProductDeprecationDraft: async (productId, body, filters = {}) => {
      if (!context.foundryConfig) {
        throw new MarketplaceError("Foundry Config is required for Marketplace product deprecation", 503);
      }
      const projectId = filters.projectId;
      if (!projectId) throw new MarketplaceError("Marketplace product deprecation requires projectId");
      const actor = body.createdBy?.trim();
      if (!actor) {
        throw new MarketplaceError("Marketplace product deprecation requires verified actor", 401);
      }
      const reason = body.reason?.trim();
      if (!reason) throw new MarketplaceError("Marketplace product deprecation requires a reason");
      const currentCatalog = await effectiveCatalog(filters);
      if (currentCatalog.productLifecyclePolicies?.some((policy) =>
        policy.productId === productId && policy.status === "deprecated"
      )) {
        throw new MarketplaceError("Marketplace product is already deprecated", 409);
      }
      const product = currentCatalog.productVersions?.find((version) =>
        version.productId === productId
      )?.product;
      if (!product) throw new MarketplaceError("Marketplace product was not found", 404);
      const store = currentCatalog.stores.find((candidate) =>
        candidate.storeId === product.storeId
      );
      if (!store) throw new MarketplaceError("Marketplace product store was not found", 404);
      if (store.kind !== "local") {
        throw new MarketplaceError("Remote Marketplace products cannot be deprecated locally", 422);
      }
      if (store.projectId !== projectId) {
        throw new MarketplaceError(
          "Marketplace product deprecation requires write access through the store project",
          403
        );
      }
      const replacementProductId = body.replacementProductId?.trim();
      if (replacementProductId === productId) {
        throw new MarketplaceError("Marketplace replacement product must be different");
      }
      if (
        replacementProductId
        && !currentCatalog.products.some((candidate) =>
          candidate.productId === replacementProductId
        )
      ) {
        throw new MarketplaceError("Marketplace replacement product was not found", 404);
      }
      const policy = {
        productId,
        storeId: store.storeId,
        status: "deprecated" as const,
        reason,
        ...(replacementProductId ? { replacementProductId } : {}),
        requestedAt: new Date().toISOString(),
        requestedBy: actor
      };
      const result = await context.foundryConfig.createDraft({
        kind: "workspace",
        title: `Deprecate Marketplace product ${product.name}`,
        createdBy: actor,
        projectId,
        payload: { marketplaceProductLifecyclePolicy: policy },
        notes: [
          "Governed Marketplace product deprecation policy.",
          "Publishing hides this product from the storefront; it does not hard-delete versions or existing installations."
        ]
      });
      return { policy, draft: result.draft };
    },
createAutoUpgradePolicyDraft: async (productId, body, filters = {}) => {
      if (!context.foundryConfig) {
        throw new MarketplaceError("Foundry Config is required for Marketplace auto-upgrade policy", 503);
      }
      const projectId = filters.projectId;
      if (!projectId) throw new MarketplaceError("Marketplace auto-upgrade policy requires projectId");
      const actor = body.createdBy?.trim();
      if (!actor) {
        throw new MarketplaceError("Marketplace auto-upgrade policy requires verified actor", 401);
      }
      const currentCatalog = await effectiveCatalog(filters);
      const versions = (currentCatalog.productVersions ?? []).filter((version) =>
        version.productId === productId && version.status === "available"
      );
      if (!versions.length) throw new MarketplaceError("Marketplace product was not found", 404);
      const installations = await listMarketplaceActiveInstallationsForProduct(
        productId,
        storage,
        persistence,
        scopedFilters(filters)
      );
      const installationId = body.installationId?.trim();
      if (!installationId) {
        throw new MarketplaceError(
          "Marketplace auto-upgrade policy requires installationId",
          400
        );
      }
      const installation = installations.find((candidate) =>
        candidate.installationId === installationId
        && candidate.status === "installed"
      );
      if (!installation) {
        throw new MarketplaceError(
          "Marketplace auto-upgrade policy requires the selected installed product in the target project",
          409
        );
      }
      const releaseChannel = marketplaceOfficialReleaseChannel(
        body.releaseChannel ?? "release",
      );
      if (!releaseChannel) {
        throw new MarketplaceError(
          "Marketplace installation release channel must be Release, Pre-Stable, or Stable",
          422,
        );
      }
      const maintenanceMode = body.maintenanceWindow?.mode ?? "scheduled";
      if (maintenanceMode !== "always_open" && maintenanceMode !== "scheduled") {
        throw new MarketplaceError("Marketplace maintenance window mode is invalid");
      }
      let maintenanceWindow: MarketplaceMaintenanceWindow;
      if (maintenanceMode === "always_open") {
        maintenanceWindow = { mode: "always_open" };
      } else {
        const day = body.maintenanceWindow?.day?.trim().toLowerCase() || "sunday";
        const startTime = body.maintenanceWindow?.startTime?.trim() || "02:00";
        const endTime = body.maintenanceWindow?.endTime?.trim() || "04:00";
        const timeZone = body.maintenanceWindow?.timeZone?.trim() || "UTC";
        if (!isMarketplaceMaintenanceDay(day)) {
          throw new MarketplaceError("Marketplace maintenance window day is invalid");
        }
        if (
          !validMarketplaceMaintenanceTime(startTime)
          || !validMarketplaceMaintenanceTime(endTime)
          || startTime === endTime
        ) {
          throw new MarketplaceError("Marketplace maintenance window times must be distinct HH:mm values");
        }
        try {
          new Intl.DateTimeFormat("en", { timeZone }).format();
        } catch {
          throw new MarketplaceError("Marketplace maintenance window time zone is invalid");
        }
        maintenanceWindow = {
          mode: "scheduled",
          day,
          startTime,
          endTime,
          timeZone
        };
      }
      const policy = {
        productId,
        projectId,
        installationId: installation.installationId,
        enabled: body.enabled === true,
        releaseChannel,
        maintenanceWindow,
        requestedAt: new Date().toISOString(),
        requestedBy: actor
      };
      const result = await context.foundryConfig.createDraft({
        kind: "workspace",
        title: `Marketplace auto-upgrade policy: ${versions[0]!.product.name}`,
        createdBy: actor,
        projectId,
        payload: { marketplaceAutoUpgradePolicy: policy },
        notes: [
          "Governed installation-scoped Marketplace auto-upgrade policy.",
          "Automatic upgrades remain disabled unless this published policy explicitly enables them."
        ]
      });
      return { policy, draft: result.draft };
    }
 };
}
