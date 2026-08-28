import { mapWithConcurrency } from "../../core/limits/platform_concurrency.js";
import type { MarketplaceInstallation } from "#shared/marketplace";

export const MARKETPLACE_READ_LOOKUP_CONCURRENCY = 8;

export function mapMarketplaceReadLookups<T, R>(
  items: readonly T[],
  lookup: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  return mapWithConcurrency(items, MARKETPLACE_READ_LOOKUP_CONCURRENCY, lookup);
}

export async function readMarketplaceInstallationValidationState(options: {
  dependencyProductIds: readonly string[];
  exactInstallationIds: readonly string[];
  projectId?: string;
  listInstalledByProductId(productId: string): Promise<MarketplaceInstallation[]>;
  getExactInstallation(installationId: string): Promise<MarketplaceInstallation | undefined>;
}): Promise<MarketplaceInstallation[]> {
  const groups = await mapMarketplaceReadLookups([
    ...options.dependencyProductIds.map((productId) => ({ kind: "dependency" as const, productId })),
    ...options.exactInstallationIds.map((installationId) => ({ kind: "exact" as const, installationId }))
  ], async (lookup): Promise<MarketplaceInstallation[]> => {
    if (lookup.kind === "dependency") return options.listInstalledByProductId(lookup.productId);
    const installation = await options.getExactInstallation(lookup.installationId);
    return installation ? [installation] : [];
  });
  const byId = new Map(groups.flat().map((installation) => [installation.installationId, installation]));
  return [...byId.values()]
    .filter((installation) => installation.projectId === options.projectId)
    .sort((left, right) =>
      right.installedAt.localeCompare(left.installedAt)
      || right.installationId.localeCompare(left.installationId)
    );
}
