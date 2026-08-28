import { createHash } from "node:crypto";
import type { MarketplaceProduct } from "#shared/marketplace";
import type {
  FoundryConfigDraftCreateRequest,
  FoundryConfigDraftRecord
} from "#shared/foundry-config";
import type {
  PlatformBlobReference,
  PlatformBlobStore
} from "../../core/persistence/platform_blob_store.js";
import {
  platformTenantScope,
  type PlatformTenantScope
} from "../../platform/tenancy/platform_tenant_scope.js";
import { mapWithConcurrency } from "../../core/limits/platform_concurrency.js";
import { marketplaceProductPackageBudgetIssues } from "./marketplace_product_package_budget.js";
import { validateMarketplaceProductPackage } from "./marketplace_product_package_validation.js";

export const MARKETPLACE_PRODUCT_BLOB_PACKAGE_SCHEMA = "marketplace-product-package/v1";
export const MARKETPLACE_PRODUCT_BLOB_COLLECTION_PREFIX = "marketplace-product-packages";
export const MARKETPLACE_PRODUCT_PACKAGE_HYDRATION_CONCURRENCY = 8;

export interface MarketplaceProductBlobPackageReference {
  schema: typeof MARKETPLACE_PRODUCT_BLOB_PACKAGE_SCHEMA;
  blobRef: string;
  sha256: string;
  sizeBytes: number;
  productId: string;
  storeId: string;
  version: string;
}

export interface ExternalizedMarketplaceProduct {
  descriptor: MarketplaceProduct;
  packageReference?: MarketplaceProductBlobPackageReference;
}

/**
 * Enforce the Marketplace package boundary for every normal Foundry Config
 * draft write, including callers that do not go through the Marketplace UI.
 * A supplied reference is accepted only with a metadata-only descriptor;
 * inline bytes plus a reference are ambiguous and fail closed.
 */
export async function externalizeMarketplaceProductDraftBody(
  body: FoundryConfigDraftCreateRequest,
  blobStore: PlatformBlobStore,
  tenant: PlatformTenantScope = {}
): Promise<FoundryConfigDraftCreateRequest> {
  const payload = recordPayload(body.payload);
  const product = payload ? marketplaceProduct(payload.marketplaceProduct) : undefined;
  if (!payload || !product) return body;
  const referenceValue = payload.marketplaceProductPackageRef;
  const reference = marketplaceProductBlobReference(referenceValue);
  if (referenceValue !== undefined && !reference) {
    throw new Error("Marketplace product package reference is invalid.");
  }
  if (reference && marketplaceProductHasInlineArtifacts(product)) {
    throw new Error("Marketplace product payload cannot contain inline package bytes together with a Blob reference.");
  }
  if (reference) {
    assertMarketplaceProductBlobReferenceTenant(reference, tenant);
    validateReferenceIdentity(product, reference);
    return {
      ...body,
      payload: {
        ...payload,
        marketplaceProduct: marketplaceProductDescriptor(product)
      }
    };
  }
  const externalized = await externalizeMarketplaceProductPackage(product, blobStore, tenant);
  if (!externalized.packageReference) return body;
  return {
    ...body,
    payload: {
      ...payload,
      marketplaceProduct: externalized.descriptor,
      marketplaceProductPackageRef: externalized.packageReference
    }
  };
}

/**
 * Published Foundry Config rows are control-plane metadata. Binary Marketplace
 * package bytes are content-addressed in the configured blob backend so every
 * immutable release does not duplicate Base64 payloads in PostgreSQL/TOAST.
 */
export async function externalizeMarketplaceProductPackage(
  product: MarketplaceProduct,
  blobStore: PlatformBlobStore,
  tenant: PlatformTenantScope = {}
): Promise<ExternalizedMarketplaceProduct> {
  if (marketplaceProductHasMissingArtifactBytes(product)) {
    throw new Error("Marketplace product contains incomplete package bytes.");
  }
  if (!marketplaceProductHasInlineArtifacts(product)) return { descriptor: product };
  const issues = marketplaceProductPackageBudgetIssues(product);
  if (issues.length) throw new Error(issues.join(" "));
  const content = Buffer.from(JSON.stringify(product), "utf8");
  const stored = await blobStore.write({
    collection: marketplaceProductBlobCollection(tenant),
    content,
    fileName: `${safeFileSegment(product.productId)}-${safeFileSegment(product.version)}.json`,
    mediaType: "application/vnd.foundry.marketplace-product+json",
    metadata: {
      schema: MARKETPLACE_PRODUCT_BLOB_PACKAGE_SCHEMA,
      productId: product.productId,
      storeId: product.storeId,
      version: product.version
    }
  });
  return {
    descriptor: marketplaceProductDescriptor(product),
    packageReference: marketplaceProductBlobReference(product, stored)
  };
}

export function marketplaceProductBlobCollection(tenant: PlatformTenantScope = {}): string {
  const resolved = platformTenantScope(tenant);
  const tenantDigest = createHash("sha256")
    .update(`${resolved.organizationId}\u0000${resolved.spaceId}`)
    .digest("hex")
    .slice(0, 24);
  return `${MARKETPLACE_PRODUCT_BLOB_COLLECTION_PREFIX}-${tenantDigest}`;
}

export async function hydrateMarketplaceProductPackage(
  descriptor: MarketplaceProduct,
  reference: MarketplaceProductBlobPackageReference,
  blobStore: PlatformBlobStore,
  tenant: PlatformTenantScope = {}
): Promise<MarketplaceProduct> {
  assertMarketplaceProductBlobReferenceTenant(reference, tenant);
  validateReferenceIdentity(descriptor, reference);
  const content = await blobStore.read(reference.blobRef);
  const digest = createHash("sha256").update(content).digest("hex");
  if (content.length !== reference.sizeBytes || digest !== reference.sha256) {
    throw new Error(`Marketplace product package '${reference.productId} ${reference.version}' failed size or digest verification.`);
  }
  let product: MarketplaceProduct;
  try {
    product = JSON.parse(content.toString("utf8")) as MarketplaceProduct;
  } catch {
    throw new Error(`Marketplace product package '${reference.productId} ${reference.version}' is not valid JSON.`);
  }
  validateReferenceIdentity(product, reference);
  if (!sameDescriptorIdentity(descriptor, product)) {
    throw new Error(`Marketplace product package '${reference.productId} ${reference.version}' does not match its published descriptor.`);
  }
  const issues = marketplaceProductPackageBudgetIssues(product);
  if (issues.length) throw new Error(issues.join(" "));
  return product;
}

export async function hydrateMarketplacePublishedProductPackages(
  drafts: readonly FoundryConfigDraftRecord[],
  blobStore: PlatformBlobStore,
  tenant: PlatformTenantScope = {}
): Promise<FoundryConfigDraftRecord[]> {
  return mapWithConcurrency(drafts, MARKETPLACE_PRODUCT_PACKAGE_HYDRATION_CONCURRENCY, async (draft) => {
    const descriptor = marketplaceProduct(draft.payload.marketplaceProduct);
    const referenceValue = draft.payload.marketplaceProductPackageRef;
    const reference = marketplaceProductBlobReference(referenceValue);
    if (referenceValue !== undefined && !reference) {
      throw new Error(`Marketplace published draft '${draft.draftId}' has an invalid product package reference.`);
    }
    if (!descriptor) {
      if (reference) throw new Error(`Marketplace published draft '${draft.draftId}' has a package reference without a product descriptor.`);
      return draft;
    }
    if (!reference) {
      if (marketplaceProductHasMissingArtifactBytes(descriptor)) {
        throw new Error(`Marketplace published draft '${draft.draftId}' has incomplete package bytes and no product package reference.`);
      }
      return draft;
    }
    const hydrated = await hydrateMarketplaceProductPackage(descriptor, reference, blobStore, tenant);
    return {
      ...draft,
      payload: {
        ...draft.payload,
        marketplaceProduct: hydrated
      }
    };
  });
}

/**
 * Publication validation must prove that a metadata-only Marketplace
 * descriptor still has an authoritative, tenant-owned package. This keeps a
 * missing or reclaimed Blob from becoming a published catalog entry that
 * only fails when an installer reads it later.
 */
export async function marketplaceProductDraftPackageIssues(
  payload: Record<string, unknown>,
  blobStore: PlatformBlobStore,
  tenant: PlatformTenantScope = {}
): Promise<string[]> {
  const product = marketplaceProduct(payload.marketplaceProduct);
  const referenceValue = payload.marketplaceProductPackageRef;
  const reference = marketplaceProductBlobReference(referenceValue);
  if (referenceValue !== undefined && !reference) {
    return ["Marketplace product package reference is invalid."];
  }
  if (!product) {
    return reference
      ? ["Marketplace product package reference requires a Marketplace product descriptor."]
      : [];
  }
  if (!reference) {
    if (marketplaceProductHasMissingArtifactBytes(product)) {
      return ["Marketplace product contains incomplete package bytes and no Blob reference."];
    }
    if (marketplaceProductHasInlineArtifacts(product)) {
      return ["Marketplace product package bytes must be externalized before review or publication."];
    }
    return marketplaceProductPublicationValidationIssues(product);
  }
  if (marketplaceProductHasInlineArtifacts(product)) {
    return ["Marketplace product payload cannot contain inline package bytes together with a Blob reference."];
  }
  try {
    const hydrated = await hydrateMarketplaceProductPackage(product, reference, blobStore, tenant);
    return marketplaceProductPublicationValidationIssues(hydrated);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return [`Marketplace product package reference could not be verified: ${message}`];
  }
}

/**
 * Foundry Config is a public authoring boundary, so publication must repeat
 * the complete portable-package validation instead of trusting that the
 * draft came through the Marketplace builder preview.
 */
function marketplaceProductPublicationValidationIssues(product: MarketplaceProduct): string[] {
  try {
    validateMarketplaceProductPackage(product);
    return [];
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return [`Marketplace product package is not publishable: ${message}`];
  }
}

export function hasMarketplaceProductDraft(payload: Record<string, unknown>): boolean {
  return Boolean(marketplaceProduct(payload.marketplaceProduct));
}

export function marketplaceProductHasInlineArtifacts(product: MarketplaceProduct): boolean {
  return Boolean(
    product.content.mediaPackages?.some((packaged) => typeof packaged.contentBase64 === "string" && packaged.contentBase64.length > 0)
    || product.content.documentPackages?.some((packaged) => typeof packaged.contentBase64 === "string" && packaged.contentBase64.length > 0)
    || product.content.functions?.some((packaged) => typeof packaged.artifact.contentBase64 === "string" && packaged.artifact.contentBase64.length > 0)
  );
}

export function marketplaceProductHasMissingArtifactBytes(product: MarketplaceProduct): boolean {
  return Boolean(
    product.content.mediaPackages?.some((packaged) => typeof packaged.contentBase64 !== "string")
    || product.content.documentPackages?.some((packaged) => typeof packaged.contentBase64 !== "string")
    || product.content.functions?.some((packaged) => typeof packaged.artifact.contentBase64 !== "string")
  );
}

export function marketplaceProductDescriptor(product: MarketplaceProduct): MarketplaceProduct {
  const descriptor = structuredClone(product) as MarketplaceProduct & {
    content: MarketplaceProduct["content"] & Record<string, unknown>;
  };
  descriptor.content.mediaPackages = descriptor.content.mediaPackages?.map((packaged) => {
    const { contentBase64: _contentBase64, ...metadata } = packaged;
    return metadata as typeof packaged;
  });
  descriptor.content.documentPackages = descriptor.content.documentPackages?.map((packaged) => {
    const { contentBase64: _contentBase64, ...metadata } = packaged;
    return metadata as typeof packaged;
  });
  descriptor.content.functions = descriptor.content.functions?.map((packaged) => ({
    ...packaged,
    artifact: {
      metadata: packaged.artifact.metadata
    } as typeof packaged.artifact
  }));
  return descriptor;
}

function marketplaceProductBlobReference(
  product: MarketplaceProduct,
  stored: PlatformBlobReference
): MarketplaceProductBlobPackageReference;
function marketplaceProductBlobReference(value: unknown): MarketplaceProductBlobPackageReference | undefined;
function marketplaceProductBlobReference(
  value: MarketplaceProduct | unknown,
  stored?: PlatformBlobReference
): MarketplaceProductBlobPackageReference | undefined {
  if (stored) {
    const product = value as MarketplaceProduct;
    return {
      schema: MARKETPLACE_PRODUCT_BLOB_PACKAGE_SCHEMA,
      blobRef: stored.blobRef,
      sha256: stored.sha256,
      sizeBytes: stored.sizeBytes,
      productId: product.productId,
      storeId: product.storeId,
      version: product.version
    };
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const candidate = value as Record<string, unknown>;
  if (
    candidate.schema !== MARKETPLACE_PRODUCT_BLOB_PACKAGE_SCHEMA
    || typeof candidate.blobRef !== "string"
    || !/^[a-f0-9]{64}$/u.test(String(candidate.sha256 ?? ""))
    || !Number.isSafeInteger(candidate.sizeBytes)
    || Number(candidate.sizeBytes) <= 0
    || typeof candidate.productId !== "string"
    || typeof candidate.storeId !== "string"
    || typeof candidate.version !== "string"
  ) return undefined;
  return candidate as unknown as MarketplaceProductBlobPackageReference;
}

function marketplaceProduct(value: unknown): MarketplaceProduct | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const candidate = value as Partial<MarketplaceProduct>;
  return typeof candidate.productId === "string"
    && typeof candidate.storeId === "string"
    && typeof candidate.version === "string"
    && candidate.content !== undefined
    ? candidate as MarketplaceProduct
    : undefined;
}

function recordPayload(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function validateReferenceIdentity(
  product: MarketplaceProduct,
  reference: MarketplaceProductBlobPackageReference
): void {
  if (reference.schema !== MARKETPLACE_PRODUCT_BLOB_PACKAGE_SCHEMA) {
    throw new Error("Marketplace product package reference has an unsupported schema.");
  }
  if (
    product.productId !== reference.productId
    || product.storeId !== reference.storeId
    || product.version !== reference.version
  ) {
    throw new Error(`Marketplace product package '${reference.productId} ${reference.version}' identity does not match its published reference.`);
  }
}

function assertMarketplaceProductBlobReferenceTenant(
  reference: MarketplaceProductBlobPackageReference,
  tenant: PlatformTenantScope
): void {
  const expectedCollection = marketplaceProductBlobCollection(tenant);
  const collection = marketplaceProductBlobReferenceCollection(reference.blobRef);
  if (!collection || collection !== expectedCollection) {
    throw new Error("Marketplace product package reference is outside the active tenant Blob collection.");
  }
}

function marketplaceProductBlobReferenceCollection(blobRef: string): string | undefined {
  const match = /^(?:local|s3|oss):\/\/platform-blobs\/[A-Za-z0-9_.-]+\/([A-Za-z0-9_.-]+)\/[a-f0-9]{64}$/u.exec(blobRef);
  return match?.[1];
}

function sameDescriptorIdentity(left: MarketplaceProduct, right: MarketplaceProduct): boolean {
  return left.productId === right.productId
    && left.storeId === right.storeId
    && left.version === right.version
    && left.name === right.name
    && left.builder === right.builder
    && left.updatedAt === right.updatedAt;
}

function safeFileSegment(value: string): string {
  return value.replace(/[^A-Za-z0-9_.-]+/gu, "-").slice(0, 120) || "product";
}
