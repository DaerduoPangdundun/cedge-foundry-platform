import type {
  MarketplaceInstallation,
  MarketplaceProduct,
  MarketplaceUninstallDependencyBlocker
} from "#shared/marketplace";
import { marketplaceVersionSatisfiesRange } from "../core/marketplace_dependency_contract.js";

const downstreamStatuses = new Set<MarketplaceInstallation["status"]>([
  "installed",
  "superseded",
  "installing",
  "uninstalling"
]);

const replacementStatuses = new Set<MarketplaceInstallation["status"]>([
  "installed",
  "superseded"
]);

/**
 * Resolves downstream product links before an uninstall is authorized. The
 * check is intentionally conservative: if a downstream product version is
 * not available to the scoped catalog, the dependency graph cannot be
 * proven safe and the uninstall is blocked.
 */
export function marketplaceUninstallDependencyBlockers(
  target: MarketplaceInstallation,
  targetProduct: MarketplaceProduct,
  installations: MarketplaceInstallation[],
  products: MarketplaceProduct[]
): MarketplaceUninstallDependencyBlocker[] {
  const productsByCoordinate = new Map<string, MarketplaceProduct>();
  for (const product of products) {
    const coordinate = productCoordinate(product.productId, product.version);
    if (!productsByCoordinate.has(coordinate)) {
      productsByCoordinate.set(coordinate, product);
    }
  }

  const blockers = new Map<string, MarketplaceUninstallDependencyBlocker>();
  const downstreamInstallations = installations
    .filter((installation) => (
      installation.installationId !== target.installationId
      && downstreamStatuses.has(installation.status)
    ))
    .sort(compareInstallations);

  for (const downstream of downstreamInstallations) {
    const downstreamProduct = productsByCoordinate.get(
      productCoordinate(downstream.productId, downstream.version)
    );
    if (!downstreamProduct) {
      addBlocker(blockers, downstream, {
        source: "unknown",
        required: true,
        reason: `The published product version '${downstream.productId} ${downstream.version}' cannot be resolved in the scoped Marketplace catalog, so its dependency graph cannot be verified.`
      });
      continue;
    }

    for (const link of downstreamProduct.linkedProducts ?? []) {
      const explicitReference = downstream.linkedProductReferences?.find((reference) =>
        reference.upstreamProductId === link.upstreamProductId
        && reference.upstreamStoreId === link.upstreamStoreId
      );
      const mappingRequested = dependencyMappingRequested(
        downstream,
        downstreamProduct,
        link
      );
      const dependencyIsActive = Boolean(explicitReference)
        || link.source === "installation"
        || link.required === true
        || link.source !== "same_store"
        || mappingRequested;
      if (!dependencyIsActive) continue;

      const directlyReferencesTarget = explicitReference
        ? explicitReference.installationId === target.installationId
          && explicitReference.projectId === target.projectId
        : link.source === "installation"
        ? link.sourceInstallationId === target.installationId
        : downstream.projectId === target.projectId
          && link.upstreamProductId === target.productId
          && link.upstreamStoreId === targetProduct.storeId
          && marketplaceVersionSatisfiesRange(target.version, link.versionRange);
      if (!directlyReferencesTarget) continue;

      if (
        !explicitReference
        && link.source !== "installation"
        && installations.some((candidate) => (
          candidate.projectId === target.projectId
          && candidate.installationId !== target.installationId
        && replacementStatuses.has(candidate.status)
        && candidate.productId === target.productId
        && candidate.productId === link.upstreamProductId
        && candidate.version !== target.version
        && productsByCoordinate.get(
          productCoordinate(candidate.productId, candidate.version)
        )?.storeId === link.upstreamStoreId
        && marketplaceVersionSatisfiesRange(candidate.version, link.versionRange)
      ))
      ) {
        continue;
      }

      addBlocker(blockers, downstream, {
        source: link.source,
        required: link.source === "installation"
          || link.required === true
          || link.source !== "same_store"
          || mappingRequested,
        reason: explicitReference
          ? `This downstream installation explicitly references source installation '${target.installationId}' from project '${target.projectId}'.`
          : link.source === "installation"
          ? `This downstream installation explicitly depends on source installation '${target.installationId}'.`
          : `This downstream installation depends on '${target.productId} ${target.version}' through a ${link.source} Marketplace link, and no other active installation satisfies '${link.versionRange}'.`
      });
    }
  }

  return [...blockers.values()].sort((left, right) => (
    left.downstreamInstallationId.localeCompare(right.downstreamInstallationId)
    || left.downstreamProductId.localeCompare(right.downstreamProductId)
    || left.source.localeCompare(right.source)
  ));
}

function dependencyMappingRequested(
  installation: MarketplaceInstallation,
  product: MarketplaceProduct,
  link: NonNullable<MarketplaceProduct["linkedProducts"]>[number]
): boolean {
  const inputValues = installation.inputValues ?? {};
  return link.mappings.some((mapping) => (
    inputMatches(inputValues[mapping.inputId], mapping.upstreamObjectTypeId)
    || inputMatches(
      product.inputs.find((input) => input.id === mapping.inputId)?.defaultValue,
      mapping.upstreamObjectTypeId
    )
  )) || (link.resourceMappings ?? []).some((mapping) => (
    inputMatches(inputValues[mapping.inputId], mapping.upstreamResourceKey)
    || inputMatches(
      product.inputs.find((input) => input.id === mapping.inputId)?.defaultValue,
      mapping.upstreamResourceKey
    )
  ));
}

function inputMatches(value: string | undefined, expected: string): boolean {
  return value?.trim() === expected;
}

function addBlocker(
  blockers: Map<string, MarketplaceUninstallDependencyBlocker>,
  downstream: MarketplaceInstallation,
  blocker: Pick<MarketplaceUninstallDependencyBlocker, "source" | "required" | "reason">
): void {
  const key = [downstream.installationId, blocker.source].join("\u0000");
  if (blockers.has(key)) return;
  blockers.set(key, {
    downstreamInstallationId: downstream.installationId,
    downstreamProductId: downstream.productId,
    downstreamProductName: downstream.productName,
    downstreamVersion: downstream.version,
    ...blocker
  });
}

function productCoordinate(productId: string, version: string): string {
  return `${productId}\u0000${version}`;
}

function compareInstallations(
  left: MarketplaceInstallation,
  right: MarketplaceInstallation
): number {
  return left.installationId.localeCompare(right.installationId)
    || left.productId.localeCompare(right.productId)
    || left.version.localeCompare(right.version);
}
