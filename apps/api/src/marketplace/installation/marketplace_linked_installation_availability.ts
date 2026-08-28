import type {
  MarketplaceCatalogSeed,
  MarketplaceInstallation,
  MarketplaceLinkedInstallationCandidatesResponse,
  MarketplaceLinkedProduct,
  MarketplaceProduct,
  MarketplaceProductInput,
  MarketplaceProductVersion,
} from "#shared/marketplace";
import {
  getMarketplaceProduct,
  withMarketplaceCatalog,
} from "../core/marketplace_product_contract.js";
import { marketplaceVersionSatisfiesRange } from "../core/marketplace_dependency_contract.js";
import { compareMarketplaceProductVersion } from "../products/marketplace_product_versions.js";

/**
 * Builds the governed choices displayed for one downstream installation draft.
 * Cross-store products can be referenced, but only same-store products may be
 * installed or upgraded as participants in the same job.
 */
export function marketplaceLinkedInstallationAvailability(
  catalogSeed: MarketplaceCatalogSeed,
  downstreamProductId: string,
  downstreamVersion: string | undefined,
  installations: MarketplaceInstallation[],
  projectIds: string[],
): MarketplaceLinkedInstallationCandidatesResponse {
  const catalog = withMarketplaceCatalog(catalogSeed);
  const downstream = getMarketplaceProduct(
    downstreamProductId.trim(),
    catalog,
    downstreamVersion?.trim() || undefined,
  );
  const projectIdSet = new Set(projectIds.map((value) => value.trim()).filter(Boolean));
  const linkedProducts = (downstream.linkedProducts ?? []).map((link) => {
    const sameStoreJob = link.upstreamStoreId === downstream.storeId;
    const compatibleVersions = availableCompatibleVersions(catalog.productVersions, link);
    const newInstallation = sameStoreJob ? compatibleVersions[0] : undefined;
    const candidates = installations
      .filter((installation) =>
        installation.status === "installed"
        && projectIdSet.has(installation.projectId)
        && installation.productId === link.upstreamProductId
        && (!link.sourceInstallationId
          || installation.installationId === link.sourceInstallationId)
        && installationStoreId(installation, catalog.productVersions) === link.upstreamStoreId
      )
      .map((installation) => {
        const referenceAllowed = marketplaceVersionSatisfiesRange(
          installation.version,
          link.versionRange,
        );
        const upgrade = sameStoreJob
          ? compatibleVersions.find((version) =>
              compareMarketplaceProductVersion(version.version, installation.version) > 0
            )
          : undefined;
        const upgradeAllowed = Boolean(upgrade);
        const status = referenceAllowed
          ? (upgradeAllowed ? "upgrade_available" as const : "compatible" as const)
          : (upgradeAllowed ? "upgrade_required" as const : "unavailable" as const);
        return {
          installation,
          status,
          referenceAllowed,
          upgradeAllowed,
          ...(upgrade ? { upgradeVersion: upgrade.version } : {}),
          upgradeMissingInputIds: upgrade
            ? missingRequiredInputIds(upgrade.product, installation)
            : [],
        };
      })
      .sort((left, right) =>
        right.installation.installedAt.localeCompare(left.installation.installedAt)
        || left.installation.installationId.localeCompare(right.installation.installationId)
      );
    return {
      upstreamProductId: link.upstreamProductId,
      upstreamProductName: link.upstreamProductName,
      upstreamStoreId: link.upstreamStoreId,
      versionRange: link.versionRange,
      required: Boolean(link.required),
      newInstallationAllowed: Boolean(newInstallation),
      ...(newInstallation ? { newInstallationVersion: newInstallation.version } : {}),
      newInstallationMissingInputIds: newInstallation
        ? missingRequiredInputIds(newInstallation.product)
        : [],
      candidates,
    };
  });
  return {
    downstreamProductId: downstream.productId,
    downstreamVersion: downstream.version,
    linkedProducts,
  };
}

function availableCompatibleVersions(
  versions: MarketplaceProductVersion[],
  link: MarketplaceLinkedProduct,
): MarketplaceProductVersion[] {
  return versions
    .filter((version) =>
      version.productId === link.upstreamProductId
      && version.product.storeId === link.upstreamStoreId
      && version.status !== "recalled"
      && marketplaceVersionSatisfiesRange(version.version, link.versionRange)
    )
    .sort((left, right) =>
      compareMarketplaceProductVersion(right.version, left.version)
      || right.publishedAt.localeCompare(left.publishedAt)
    );
}

function installationStoreId(
  installation: MarketplaceInstallation,
  versions: MarketplaceProductVersion[],
): string | undefined {
  return installation.productSnapshot?.storeId
    ?? versions.find((version) =>
      version.productId === installation.productId
      && version.version === installation.version
    )?.product.storeId;
}

function missingRequiredInputIds(
  product: MarketplaceProduct,
  source?: MarketplaceInstallation,
): string[] {
  return product.inputs
    .filter((input) => input.required && !resolvedInputValue(input, source))
    .map((input) => input.id)
    .sort();
}

function resolvedInputValue(
  input: MarketplaceProductInput,
  source?: MarketplaceInstallation,
): string {
  const existing = source?.inputValues[input.id]?.trim();
  if (existing) return existing;
  const defaultValue = input.defaultValue?.trim();
  if (defaultValue) return defaultValue;
  if (input.type === "project") return source?.projectName?.trim() || "target-project";
  return "";
}
