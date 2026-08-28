import type {
  MarketplaceLinkedProduct,
  MarketplaceProduct,
  MarketplaceStoreSeed,
} from "#shared/marketplace";
import { marketplaceProductResourceManifest } from "../packages/marketplace_resource_manifest.js";

export interface MarketplaceProductDependencyLinkOptions {
  /** Compatibility switch used by the same-store-only projection. */
  includeCrossStore?: boolean;
  /** One-way downstream store -> authorized upstream stores relationship. */
  linkedStoreIdsByStore?: ReadonlyMap<string, ReadonlySet<string>>;
}

export function marketplaceLinkedStoreIdsByStore(
  stores: MarketplaceStoreSeed[],
): ReadonlyMap<string, ReadonlySet<string>> {
  const localStoreIds = new Set(
    stores.filter((store) => store.kind === "local").map((store) => store.storeId),
  );
  return new Map(stores
    .filter((store) => store.kind === "local")
    .map((store) => [
      store.storeId,
      new Set((store.linkedStoreIds ?? []).filter((storeId) =>
        storeId !== store.storeId && localStoreIds.has(storeId)
      )),
    ] as const));
}

/**
 * Backwards-compatible same-store projection used by older callers.
 * New callers should use marketplaceProductsWithDependencyLinks so explicit
 * cross-store and installation-based links survive catalog projection.
 */
export function marketplaceProductsWithSameStoreLinks(
  products: MarketplaceProduct[],
  upstreamProducts: MarketplaceProduct[] = products
): MarketplaceProduct[] {
  return marketplaceProductsWithDependencyLinks(products, upstreamProducts, {
    includeCrossStore: false
  });
}

export function marketplaceProductsWithDependencyLinks(
  products: MarketplaceProduct[],
  upstreamProducts: MarketplaceProduct[] = products,
  options: MarketplaceProductDependencyLinkOptions = {}
): MarketplaceProduct[] {
  return products.map((product) => {
    const linkedStoreIds = options.linkedStoreIdsByStore?.get(product.storeId)
      ?? new Set<string>();
    const explicitLinks = (product.linkedProducts ?? [])
      .filter((link) => link.source !== "cross_store"
        || (options.includeCrossStore !== false && linkedStoreIds.has(link.upstreamStoreId)));
    const linksByKey = new Map(
      explicitLinks.map((link) => [dependencyLinkKey(link), link])
    );
    for (const link of derivedLinksFor(product, upstreamProducts, linkedStoreIds)) {
      if (!linksByKey.has(dependencyLinkKey(link))) linksByKey.set(dependencyLinkKey(link), link);
    }
    return {
      ...product,
      linkedProducts: [...linksByKey.values()].sort(compareLinks)
    };
  });
}

function derivedLinksFor(
  downstream: MarketplaceProduct,
  products: MarketplaceProduct[],
  linkedStoreIds: ReadonlySet<string>,
): MarketplaceLinkedProduct[] {
  const ontologyDependencies = downstream.inputs.flatMap((input) =>
    input.ontologyObjectDependency
      ? [{
          inputId: input.id,
          sourceObjectTypeId: input.ontologyObjectDependency.sourceObjectTypeId
        }]
      : []
  );
  const resourceDependencies = downstream.inputs.flatMap((input) =>
    input.resourceDependency
      ? [{
          inputId: input.id,
          sourceResourceKey: input.resourceDependency.sourceResourceKey,
          requiredKind: input.resourceDependency.requiredKind
        }]
      : []
  );
  if (!ontologyDependencies.length && !resourceDependencies.length) return [];

  return products.flatMap((upstream) => {
    const sameStore = upstream.storeId === downstream.storeId;
    if (upstream.productId === downstream.productId
      || (!sameStore && !linkedStoreIds.has(upstream.storeId))) {
      return [];
    }
    const outputIds = new Set(
      upstream.content.ontologyObjects.map((item) => item.definition.id)
    );
    const mappings = ontologyDependencies.flatMap((dependency) =>
      outputIds.has(dependency.sourceObjectTypeId)
        ? [{
            ...dependency,
            upstreamObjectTypeId: dependency.sourceObjectTypeId
          }]
        : []
    );
    const upstreamResources = marketplaceProductResourceManifest(upstream).resources;
    const resourceMappings = resourceDependencies.flatMap((dependency) => {
      const resource = upstreamResources.find((candidate) =>
        resourceKey(candidate.kind, candidate.resourceId) === dependency.sourceResourceKey
        && (!dependency.requiredKind || candidate.kind === dependency.requiredKind)
      );
      return resource
        ? [{
            inputId: dependency.inputId,
            sourceResourceKey: dependency.sourceResourceKey,
            upstreamResourceKey: resourceKey(resource.kind, resource.resourceId)
          }]
        : [];
    });
    if (!mappings.length && !resourceMappings.length) return [];
    return [{
      source: sameStore ? "same_store" as const : "cross_store" as const,
      upstreamProductId: upstream.productId,
      upstreamProductName: upstream.name,
      upstreamStoreId: upstream.storeId,
      versionRange: `^${upstream.version}`,
      ...(mappings.length ? { mappings } : { mappings: [] }),
      ...(resourceMappings.length ? { resourceMappings } : {})
    }];
  }).sort(compareLinks);
}

function dependencyLinkKey(link: MarketplaceLinkedProduct): string {
  return [
    link.source,
    link.upstreamStoreId,
    link.upstreamProductId,
    link.sourceInstallationId ?? ""
  ].join("\u0000");
}

function compareLinks(left: MarketplaceLinkedProduct, right: MarketplaceLinkedProduct): number {
  return left.upstreamProductName.localeCompare(right.upstreamProductName)
    || left.upstreamStoreId.localeCompare(right.upstreamStoreId)
    || left.upstreamProductId.localeCompare(right.upstreamProductId)
    || left.source.localeCompare(right.source);
}

function resourceKey(kind: string, resourceId: string): string {
  return `${kind}:${resourceId.trim()}`;
}
