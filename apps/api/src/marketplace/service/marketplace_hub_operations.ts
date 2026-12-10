import { listMarketplaceConnectedHubs, runMarketplaceConnectedHubPublishing, upsertMarketplaceConnectedHub, verifyMarketplaceConnectedHub } from "../hubs/marketplace_connected_hubs.js";
import { archiveMarketplaceInstallationDraft, listMarketplaceInstallationDrafts, saveMarketplaceInstallationDraft, validateMarketplaceInstallationDraftAgainstCatalog } from "../installation/marketplace_installation_drafts.js";
import type { PlatformMarketplaceService } from "../../core/runtime/platform_runtime_services.js";

import type { MarketplaceServiceDependencies } from "./marketplace_service_dependencies.js";

export function createMarketplaceHubOperations(dependencies: Pick<MarketplaceServiceDependencies, "connectedHubDependencies" | "installationDraftDependencies" | "effectiveCatalog">): Pick<PlatformMarketplaceService, "connectedHubs" | "upsertConnectedHub" | "verifyConnectedHub" | "publishConnectedHubReleases" | "installationDrafts" | "saveInstallationDraft" | "archiveInstallationDraft"> {
 const { connectedHubDependencies, installationDraftDependencies, effectiveCatalog } = dependencies;
 return {
connectedHubs: async (filters = {}) =>
      listMarketplaceConnectedHubs(connectedHubDependencies(filters)),
upsertConnectedHub: async (body, actor, filters = {}) => {
      const currentCatalog = await effectiveCatalog(filters);
      return upsertMarketplaceConnectedHub(
        connectedHubDependencies(filters),
        body,
        actor,
        currentCatalog.stores,
      );
    },
verifyConnectedHub: async (hubId, actor, filters = {}) =>
      verifyMarketplaceConnectedHub(connectedHubDependencies(filters), hubId, actor),
publishConnectedHubReleases: async (filters = {}, limit = 100, now = new Date()) => {
      const currentCatalog = await effectiveCatalog(filters);
      return runMarketplaceConnectedHubPublishing(
        connectedHubDependencies(filters),
        currentCatalog.productVersions ?? [],
        limit,
        now,
      );
    },
installationDrafts: async (projectId, filters = {}, limit = 50) =>
      listMarketplaceInstallationDrafts(
        installationDraftDependencies(filters),
        projectId,
        limit,
      ),
saveInstallationDraft: async (body, actor, filters = {}) => {
      validateMarketplaceInstallationDraftAgainstCatalog(
        body,
        await effectiveCatalog(filters),
      );
      return saveMarketplaceInstallationDraft(
        installationDraftDependencies(filters),
        body,
        actor,
      );
    },
archiveInstallationDraft: async (draftId, projectId, actor, filters = {}) =>
      archiveMarketplaceInstallationDraft(
        installationDraftDependencies(filters),
        draftId,
        projectId,
        actor,
      )
 };
}
