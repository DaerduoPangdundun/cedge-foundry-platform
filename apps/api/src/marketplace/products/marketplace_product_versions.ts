import type { FoundryConfigDraftRecord } from "#shared/foundry-config";
import type {
  MarketplaceProduct,
  MarketplaceProductVersion,
  MarketplaceProductVersionRecallPolicy
} from "#shared/marketplace";

export function marketplaceProductVersions(
  seedProducts: MarketplaceProduct[],
  publishedDrafts: FoundryConfigDraftRecord[],
  seededVersions: MarketplaceProductVersion[] = []
): MarketplaceProductVersion[] {
  const byCoordinate = new Map<string, MarketplaceProductVersion>();
  for (const version of seededVersions) {
    byCoordinate.set(productCoordinate(version), version);
  }
  for (const product of seedProducts) {
    const coordinate = productCoordinate(product);
    if (byCoordinate.has(coordinate)) continue;
    byCoordinate.set(coordinate, {
      productId: product.productId,
      version: product.version,
      releaseChannel: product.releaseChannel,
      status: "available",
      publishedAt: product.updatedAt,
      product
    });
  }
  for (const draft of publishedDrafts) {
    const product = marketplaceProductFromDraft(draft);
    if (!product) continue;
    const version: MarketplaceProductVersion = {
      productId: product.productId,
      version: product.version,
      releaseChannel: product.releaseChannel,
      status: "available",
      publishedAt: draft.publishedAt ?? draft.updatedAt,
      ...(draft.publishedBy ? { publishedBy: draft.publishedBy } : {}),
      sourceDraftId: draft.draftId,
      ...(draft.publishedVersion
        ? { sourcePublishedVersion: draft.publishedVersion }
        : {}),
      product
    };
    const coordinate = productCoordinate(product);
    const existing = byCoordinate.get(coordinate);
    if (!existing || comparePublication(version, existing) > 0) {
      byCoordinate.set(coordinate, version);
    }
  }
  for (const draft of [...publishedDrafts].sort(comparePublishedDraft)) {
    const policy = marketplaceVersionRecallPolicyFromDraft(draft);
    if (!policy) continue;
    const coordinate = policyCoordinate(policy);
    const version = byCoordinate.get(coordinate);
    if (!version) continue;
    byCoordinate.set(coordinate, {
      ...version,
      status: "recalled",
      recalledAt: draft.publishedAt ?? draft.updatedAt,
      ...(draft.publishedBy ? { recalledBy: draft.publishedBy } : {}),
      recallReason: policy.reason
    });
  }
  return [...byCoordinate.values()].sort((left, right) => (
    right.publishedAt.localeCompare(left.publishedAt)
    || compareMarketplaceProductVersion(right.version, left.version)
    || left.productId.localeCompare(right.productId)
  ));
}

export function latestMarketplaceProducts(
  versions: MarketplaceProductVersion[]
): MarketplaceProduct[] {
  const latestByProduct = new Map<string, MarketplaceProductVersion>();
  for (const version of versions) {
    if (version.status === "recalled") continue;
    const current = latestByProduct.get(version.productId);
    if (!current || comparePublication(version, current) > 0) {
      latestByProduct.set(version.productId, version);
    }
  }
  return [...latestByProduct.values()]
    .map((version) => version.product)
    .sort((left, right) => left.name.localeCompare(right.name));
}

export function marketplaceProductFromDraft(
  draft: FoundryConfigDraftRecord
): MarketplaceProduct | null {
  const product = draft.payload.marketplaceProduct;
  return isMarketplaceProduct(product) ? product : null;
}

export function marketplaceVersionRecallPolicyFromDraft(
  draft: FoundryConfigDraftRecord
): MarketplaceProductVersionRecallPolicy | null {
  const value = draft.payload.marketplaceProductVersionPolicy;
  if (!value || typeof value !== "object") return null;
  const policy = value as Partial<MarketplaceProductVersionRecallPolicy>;
  if (
    policy.status !== "recalled"
    || typeof policy.productId !== "string"
    || !policy.productId.trim()
    || typeof policy.storeId !== "string"
    || !policy.storeId.trim()
    || typeof policy.version !== "string"
    || !policy.version.trim()
    || typeof policy.reason !== "string"
    || !policy.reason.trim()
    || typeof policy.requestedAt !== "string"
    || typeof policy.requestedBy !== "string"
  ) return null;
  return policy as MarketplaceProductVersionRecallPolicy;
}

export function isMarketplaceProduct(value: unknown): value is MarketplaceProduct {
  if (!value || typeof value !== "object") return false;
  const product = value as Partial<MarketplaceProduct>;
  return typeof product.productId === "string"
    && typeof product.storeId === "string"
    && typeof product.name === "string"
    && typeof product.version === "string"
    && Boolean(product.content)
    && Array.isArray(product.content?.actionTypes)
    && Array.isArray(product.content?.ontologyObjects);
}

function comparePublication(
  left: MarketplaceProductVersion,
  right: MarketplaceProductVersion
): number {
  return left.publishedAt.localeCompare(right.publishedAt)
    || compareMarketplaceProductVersion(left.version, right.version)
    || (left.sourceDraftId ?? "").localeCompare(right.sourceDraftId ?? "");
}

export function compareMarketplaceProductVersion(left: string, right: string): number {
  const leftParts = versionParts(left);
  const rightParts = versionParts(right);
  const length = Math.max(leftParts.length, rightParts.length);
  for (let index = 0; index < length; index += 1) {
    const difference = (leftParts[index] ?? 0) - (rightParts[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return left.localeCompare(right);
}

function productCoordinate(product: Pick<MarketplaceProduct, "productId" | "version">) {
  return `${product.productId}\u0000${product.version}`;
}

function policyCoordinate(
  policy: Pick<MarketplaceProductVersionRecallPolicy, "productId" | "version">
) {
  return `${policy.productId}\u0000${policy.version}`;
}

function comparePublishedDraft(
  left: FoundryConfigDraftRecord,
  right: FoundryConfigDraftRecord
) {
  return (left.publishedAt ?? left.updatedAt).localeCompare(
    right.publishedAt ?? right.updatedAt
  ) || left.draftId.localeCompare(right.draftId);
}

function versionParts(value: string): number[] {
  return value.split(/[^\d]+/).filter(Boolean).map((part) => Number(part));
}
