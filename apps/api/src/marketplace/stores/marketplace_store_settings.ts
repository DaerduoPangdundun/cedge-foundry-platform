import type {
  MarketplaceProductPublicationPolicy,
  MarketplaceProduct,
  MarketplaceStoreSeed,
  MarketplaceStoreSettingsRequest,
  MarketplaceStoreTagCategory
} from "#shared/marketplace";
import { MarketplaceError } from "../core/marketplace_error.js";

const STORE_TAG_ID = /^[a-z0-9][a-z0-9-]{1,63}$/u;
const MAVEN_GROUP_SEGMENT = /^[a-z0-9][a-z0-9-]{0,62}$/u;

export function marketplaceStoreWithSettings(
  store: MarketplaceStoreSeed,
  request: MarketplaceStoreSettingsRequest,
  availableStores: MarketplaceStoreSeed[] = [],
  availableProducts: MarketplaceProduct[] = [],
): MarketplaceStoreSeed {
  const name = request.name === undefined ? store.name : request.name.trim();
  const description = request.description === undefined
    ? store.description
    : request.description.trim();
  if (!name) throw new MarketplaceError("Marketplace store name is required");
  if (!description) throw new MarketplaceError("Marketplace store description is required");
  const tagCategories = request.tagCategories === undefined
    ? store.tagCategories
    : normalizeMarketplaceStoreTagCategories(request.tagCategories);
  const featuredProductIds = request.featuredProductIds === undefined
    ? store.featuredProductIds
    : normalizeMarketplaceFeaturedProductIds(
        store,
        request.featuredProductIds,
        availableProducts,
      );
  const linkedStoreIds = request.linkedStoreIds === undefined
    ? store.linkedStoreIds
    : normalizeMarketplaceLinkedStoreIds(
        store,
        request.linkedStoreIds,
        availableStores,
      );
  const mavenGroup = request.mavenGroup === undefined
    ? store.mavenGroup
    : normalizeMarketplaceStoreMavenGroup(store.storeId, request.mavenGroup);
  return {
    ...store,
    name,
    description,
    ...(tagCategories?.length ? { tagCategories } : { tagCategories: undefined }),
    ...(featuredProductIds?.length ? { featuredProductIds } : { featuredProductIds: undefined }),
    tags: tagCategories?.flatMap((category) => category.tags.map((tag) => tag.name))
      ?? store.tags,
    requireApprovalForNewVersions: request.requireApprovalForNewVersions
      ?? store.requireApprovalForNewVersions
      ?? false,
    ...(mavenGroup ? { mavenGroup } : { mavenGroup: undefined }),
    ...(linkedStoreIds?.length ? { linkedStoreIds } : { linkedStoreIds: undefined }),
    updatedAt: new Date().toISOString()
  };
}

export function normalizeMarketplaceFeaturedProductIds(
  store: MarketplaceStoreSeed,
  productIds: string[],
  availableProducts: MarketplaceProduct[] = [],
): string[] {
  if (!Array.isArray(productIds)) {
    throw new MarketplaceError("Marketplace featured product IDs must be an array", 422);
  }
  const normalized = [...new Set(productIds.map((productId) => {
    if (typeof productId !== "string") {
      throw new MarketplaceError("Marketplace featured product IDs must be strings", 422);
    }
    return productId.trim();
  }).filter(Boolean))];
  if (normalized.length > 12) {
    throw new MarketplaceError("Marketplace stores support at most 12 featured products", 422);
  }
  if (availableProducts.length) {
    const productsById = new Map(availableProducts.map((product) => [product.productId, product]));
    for (const productId of normalized) {
      const product = productsById.get(productId);
      if (!product) {
        throw new MarketplaceError(`Featured Marketplace product '${productId}' was not found`, 404);
      }
      if (product.storeId !== store.storeId) {
        throw new MarketplaceError(
          `Featured Marketplace product '${productId}' must belong to store '${store.storeId}'`,
          422,
        );
      }
    }
  }
  return normalized;
}

export function normalizeMarketplaceStoreMavenGroup(
  storeId: string,
  value: string | null,
): string | undefined {
  const normalized = value?.trim().toLowerCase();
  if (!normalized) return undefined;
  if (normalized.length > 255) {
    throw new MarketplaceError("Marketplace store Maven group must not exceed 255 characters", 422);
  }
  const segments = normalized.split(".");
  if (segments.length < 3 || segments.some((segment) => !MAVEN_GROUP_SEGMENT.test(segment))) {
    throw new MarketplaceError(
      "Marketplace store Maven group must contain at least three lowercase dot-separated identifiers",
      422,
    );
  }
  if (segments.at(-1) !== storeId) {
    throw new MarketplaceError(
      `Marketplace store Maven group must end with the store identifier '.${storeId}'`,
      422,
    );
  }
  return normalized;
}

export function normalizeMarketplaceLinkedStoreIds(
  downstreamStore: MarketplaceStoreSeed,
  linkedStoreIds: string[],
  availableStores: MarketplaceStoreSeed[],
): string[] {
  if (!Array.isArray(linkedStoreIds)) {
    throw new MarketplaceError("Marketplace linked store IDs must be an array", 422);
  }
  const normalized = [...new Set(linkedStoreIds.map((storeId) => {
    if (typeof storeId !== "string") {
      throw new MarketplaceError("Marketplace linked store IDs must be strings", 422);
    }
    return storeId.trim();
  }).filter(Boolean))].sort();
  if (normalized.length > 50) {
    throw new MarketplaceError("Marketplace stores support at most 50 upstream store links", 422);
  }
  if (normalized.includes(downstreamStore.storeId)) {
    throw new MarketplaceError("Marketplace stores cannot link to themselves", 422);
  }
  if (availableStores.length) {
    const storesById = new Map(availableStores.map((store) => [store.storeId, store]));
    for (const storeId of normalized) {
      const upstream = storesById.get(storeId);
      if (!upstream) {
        throw new MarketplaceError(`Linked Marketplace store '${storeId}' was not found`, 404);
      }
      if (upstream.kind !== "local") {
        throw new MarketplaceError(
          `Linked Marketplace store '${storeId}' must be a local store`,
          422,
        );
      }
    }
  }
  return normalized;
}

export function normalizeMarketplaceStoreTagCategories(
  categories: MarketplaceStoreTagCategory[]
): MarketplaceStoreTagCategory[] {
  if (categories.length > 50) {
    throw new MarketplaceError("Marketplace store supports at most 50 tag categories", 422);
  }
  const categoryIds = new Set<string>();
  const categoryNames = new Set<string>();
  return categories.map((category) => {
    const categoryId = category.categoryId.trim();
    const name = category.name.trim();
    assertStoreTagIdentity("category", categoryId, name, categoryIds, categoryNames);
    if (!Array.isArray(category.tags) || category.tags.length > 100) {
      throw new MarketplaceError(
        `Marketplace tag category '${categoryId}' supports at most 100 tags`,
        422
      );
    }
    const tagIds = new Set<string>();
    const tagNames = new Set<string>();
    return {
      categoryId,
      name,
      tags: category.tags.map((tag) => {
        const tagId = tag.tagId.trim();
        const tagName = tag.name.trim();
        assertStoreTagIdentity(
          `tag in category '${categoryId}'`,
          tagId,
          tagName,
          tagIds,
          tagNames
        );
        return { tagId, name: tagName };
      })
    };
  });
}

export function marketplaceProductPublicationPolicy(
  store: MarketplaceStoreSeed
): MarketplaceProductPublicationPolicy {
  return {
    schemaVersion: "marketplace-product-publication-policy/v1",
    storeId: store.storeId,
    requireSeparateApprover: store.requireApprovalForNewVersions === true
  };
}

export function marketplaceProductsWithEffectiveStoreTags(
  products: MarketplaceProduct[],
  stores: MarketplaceStoreSeed[]
): MarketplaceProduct[] {
  const tagsByStore = new Map(stores.flatMap((store) => {
    if (!store.tagCategories) return [];
    return [[store.storeId, new Set(store.tagCategories.flatMap((category) =>
      category.tags.flatMap((tag) => [tag.tagId, tag.name])
    ))] as const];
  }));
  return products.map((product) => {
    const tags = tagsByStore.get(product.storeId);
    return tags
      ? { ...product, tags: product.tags.filter((tag) => tags.has(tag)) }
      : product;
  });
}

function assertStoreTagIdentity(
  kind: string,
  id: string,
  name: string,
  ids: Set<string>,
  names: Set<string>
): void {
  if (!STORE_TAG_ID.test(id)) {
    throw new MarketplaceError(
      `Marketplace ${kind} ID must use 2-64 lowercase letters, numbers, or hyphens`,
      422
    );
  }
  if (!name) throw new MarketplaceError(`Marketplace ${kind} name is required`, 422);
  const normalizedName = name.toLocaleLowerCase("en-US");
  if (ids.has(id) || names.has(normalizedName)) {
    throw new MarketplaceError(`Marketplace ${kind} IDs and names must be unique`, 422);
  }
  ids.add(id);
  names.add(normalizedName);
}
