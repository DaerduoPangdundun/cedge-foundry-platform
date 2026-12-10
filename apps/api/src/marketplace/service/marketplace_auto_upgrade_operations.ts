import { listMarketplaceInstallationsPage, MarketplaceError } from "../core/marketplace.js";
import { marketplaceMaintenanceWindowContains, marketplaceAutoUpgradeCandidates, marketplaceAutoUpgradeIdempotencyKey, type MarketplaceAutoUpgradeRunResult } from "../products/marketplace_auto_upgrade_policy.js";
import { listFailedMarketplaceInstallationCommands } from "../installation/marketplace_installation_command_persistence.js";
import type { MarketplaceAutoUpgradePolicy, MarketplaceInstallRequest, MarketplaceInstallation, MarketplaceInstallationPageOptions } from "#shared/marketplace";
import type { PlatformMarketplaceService } from "../../core/runtime/platform_runtime_services.js";
import { marketplaceRecoveryAccessElevation } from "./marketplace_service_authority.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import { persistenceNamespace } from "../../core/persistence/platform_persistence_helpers.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";

import type { MarketplaceServiceDependencies } from "./marketplace_service_dependencies.js";

const MARKETPLACE_AUTO_UPGRADE_RELEVANT_STATUSES = [
  "installing",
  "installed",
  "uninstalling",
  "failed"
] as const;

async function listMarketplaceAutoUpgradeInstallations(
  persistence: PlatformPersistenceService,
  namespace: string,
  tenant: PlatformTenantScope,
  policies: MarketplaceAutoUpgradePolicy[],
  now: Date
): Promise<MarketplaceInstallation[]> {
  const experience = persistence.experience;
  if (!experience) {
    throw new MarketplaceError(
      "PostgreSQL dedicated Marketplace installation persistence is required for auto-upgrades",
      503
    );
  }

  const policyKeys = new Set<string>();
  const installations = new Map<string, MarketplaceInstallation>();
  const eligiblePolicies = policies.filter((policy) => {
    if (!policy.enabled || !marketplaceMaintenanceWindowContains(now, policy.maintenanceWindow)) {
      return false;
    }
    const key = `${policy.projectId}\u0000${policy.productId}`;
    if (policyKeys.has(key)) return false;
    policyKeys.add(key);
    return true;
  });

  for (const policy of eligiblePolicies) {
    let cursor: MarketplaceInstallationPageOptions["cursor"];
    const seenCursors = new Set<string>();
    do {
      const page = await experience.listMarketplaceInstallationsPage(namespace, {
        ...tenant,
        projectId: policy.projectId,
        productId: policy.productId,
        statuses: [...MARKETPLACE_AUTO_UPGRADE_RELEVANT_STATUSES],
        limit: 500,
        ...(cursor ? { cursor } : {})
      });
      for (const installation of page.installations) {
        installations.set(installation.installationId, installation);
      }
      const nextCursor = page.nextCursor;
      if (!nextCursor) {
        cursor = undefined;
      } else {
        const cursorKey = `${nextCursor.installedAt}:${nextCursor.installationId}`;
        if (seenCursors.has(cursorKey)) {
          throw new MarketplaceError(
            "Marketplace auto-upgrade installation pagination cursor did not advance",
            500
          );
        }
        seenCursors.add(cursorKey);
        cursor = nextCursor;
      }
    } while (cursor);
  }

  return [...installations.values()];
}

export function createMarketplaceAutoUpgradeOperations(dependencies: Pick<MarketplaceServiceDependencies, "storage" | "persistence" | "scopedFilters" | "effectiveCatalog" | "service">): Pick<PlatformMarketplaceService, "runAutoUpgrades"> {
 const { storage, persistence, scopedFilters, effectiveCatalog, service } = dependencies;
 return {
runAutoUpgrades: async (
      filters = {},
      limit = 50,
      actor = "runtime:marketplace-auto-upgrader",
      now = new Date()
    ): Promise<MarketplaceAutoUpgradeRunResult> => {
      if (!persistence) {
        throw new MarketplaceError(
          "PostgreSQL persistence is required for Marketplace auto-upgrades.",
          503
        );
      }
      const installedBy = actor.trim();
      if (!installedBy) {
        throw new MarketplaceError("Marketplace auto-upgrade requires verified actor", 401);
      }
      const scope = scopedFilters(filters);
      const currentCatalog = await effectiveCatalog(scope);
      const installations = await listMarketplaceAutoUpgradeInstallations(
        persistence,
        persistenceNamespace(storage.namespace),
        scope,
        currentCatalog.autoUpgradePolicies ?? [],
        now
      );
      const failedCommands = await listFailedMarketplaceInstallationCommands(
        persistence,
        persistenceNamespace(storage.namespace),
        scope,
        Math.max(100, (Number.isFinite(limit) ? Math.floor(limit) : 0) * 4)
      );
      const failedIdempotencyKeys = new Set(
        failedCommands
          .filter((command) =>
            command.request.operation === "upgrade"
            && command.request.idempotencyKey?.startsWith("marketplace-auto-upgrade:")
          )
          .map((command) => command.request.idempotencyKey!)
      );
      const candidates = marketplaceAutoUpgradeCandidates(
        currentCatalog.autoUpgradePolicies ?? [],
        currentCatalog.productVersions ?? [],
        installations,
        now,
        { failedIdempotencyKeys }
      ).slice(0, Math.max(0, Number.isFinite(limit) ? Math.floor(limit) : 0));
      const result: MarketplaceAutoUpgradeRunResult = {
        started: [],
        failed: [],
        manualActionRequired: []
      };
      for (const candidate of candidates) {
        const upgradeRequest: MarketplaceInstallRequest = {
          idempotencyKey: marketplaceAutoUpgradeIdempotencyKey(candidate),
          productId: candidate.targetVersion.product.productId,
          version: candidate.targetVersion.version,
          installationMode: candidate.sourceInstallation.installationMode
            ?? candidate.targetVersion.product.installationMode,
          operation: "upgrade",
          sourceInstallationId: candidate.sourceInstallation.installationId,
          projectId: candidate.sourceInstallation.projectId,
          projectName: candidate.sourceInstallation.projectName,
          target: candidate.sourceInstallation.target,
          installedBy,
          inputValues: { ...candidate.sourceInstallation.inputValues },
          inputPresetSelections: candidate.sourceInstallation.inputPresetSelections,
          dataSourceBindings: candidate.sourceInstallation.dataSourceBindings,
          activationMode: candidate.sourceInstallation.activation?.mode
        };
        try {
          const projectAccess = marketplaceRecoveryAccessElevation("run governed Marketplace auto upgrade", { projectId: candidate.sourceInstallation.projectId });
          const preflight = await service.preflightInstall(
            upgradeRequest,
            { ...scope, projectId: candidate.sourceInstallation.projectId },
            projectAccess
          );
          if (!preflight.ok) {
            result.manualActionRequired.push({
              projectId: candidate.sourceInstallation.projectId,
              productId: candidate.sourceInstallation.productId,
              sourceInstallationId: candidate.sourceInstallation.installationId,
              targetVersion: candidate.targetVersion.version,
              reason: preflight.issues.map((issue) => issue.message).join("; ")
                || "Marketplace auto-upgrade requires manual input or validation review"
            });
            continue;
          }
          const response = await service.install(
            upgradeRequest,
            { ...scope, projectId: candidate.sourceInstallation.projectId },
            projectAccess
          );
          if (response.installation.status === "failed") {
            result.failed.push({
              projectId: candidate.sourceInstallation.projectId,
              productId: candidate.sourceInstallation.productId,
              sourceInstallationId: candidate.sourceInstallation.installationId,
              targetVersion: candidate.targetVersion.version,
              reason: response.installation.failureReason ?? "Marketplace auto-upgrade installation failed"
            });
          } else {
            result.started.push(response);
          }
        } catch (error) {
          if (error instanceof MarketplaceError && [400, 422].includes(error.status)) {
            result.manualActionRequired.push({
              projectId: candidate.sourceInstallation.projectId,
              productId: candidate.sourceInstallation.productId,
              sourceInstallationId: candidate.sourceInstallation.installationId,
              targetVersion: candidate.targetVersion.version,
              reason: error.message
            });
            continue;
          }
          result.failed.push({
            projectId: candidate.sourceInstallation.projectId,
            productId: candidate.sourceInstallation.productId,
            sourceInstallationId: candidate.sourceInstallation.installationId,
            targetVersion: candidate.targetVersion.version,
            reason: error instanceof Error ? error.message : String(error)
          });
        }
      }
      return result;
    }
 };
}
