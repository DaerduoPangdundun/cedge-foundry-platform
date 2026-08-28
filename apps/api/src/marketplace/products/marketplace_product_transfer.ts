import {
  createHmac,
  createPrivateKey,
  createPublicKey,
  sign as signBytes,
  timingSafeEqual,
  verify as verifyBytes,
  type KeyObject
} from "node:crypto";
import type {
  MarketplaceProduct,
  MarketplaceProductImportPreviewResponse,
  MarketplaceStoreContentImportPreviewResponse,
  MarketplaceStoreContentTransferArtifact,
  MarketplaceProductTransferArtifact,
  MarketplaceProductTransferProvenance,
  MarketplaceProductVersion,
  MarketplaceStoreSeed
} from "#shared/marketplace";
import { MarketplaceError } from "../core/marketplace_error.js";
import { validateMarketplaceProductPackage } from "../packages/marketplace_product_package_validation.js";

export const MARKETPLACE_PRODUCT_TRANSFER_SCHEMA = "marketplace-product-transfer/v1";
export const MARKETPLACE_STORE_CONTENT_TRANSFER_SCHEMA = "marketplace-store-content-transfer/v1";
export const MARKETPLACE_STORE_CONTENT_TRANSFER_MAX_PRODUCTS = 100;
export const MARKETPLACE_PRODUCT_TRANSFER_DOWNLOAD_TTL_MS = 15 * 60 * 1_000;

export interface MarketplaceProductTransferSigner {
  algorithm: "ed25519" | "hmac-sha256";
  keyId: string;
  trustedKeyIds: readonly string[];
  sign(value: unknown): string;
  verify(value: unknown, signature: MarketplaceProductTransferArtifact["signature"]): boolean;
}

interface MarketplaceTransferVerificationKey {
  algorithm: "ed25519" | "hmac-sha256";
  verify(bytes: Buffer, signature: string): boolean;
}

interface MarketplaceTransferPrimaryKey {
  algorithm: "ed25519" | "hmac-sha256";
  sign(bytes: Buffer): string;
  verificationKey: MarketplaceTransferVerificationKey;
}

export function marketplaceProductTransferSigner(
  key: string | undefined,
  keyId = "marketplace-transfer-primary",
  trustedKeysJson?: string
): MarketplaceProductTransferSigner {
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{2,127}$/u.test(keyId)) {
    throw new MarketplaceError("Marketplace product transfer signing key id is invalid.", 503);
  }
  const primary = marketplaceSigningKey(key);
  const trusted = marketplaceTrustedTransferKeys(trustedKeysJson);
  trusted.set(keyId, primary.verificationKey);
  return {
    algorithm: primary.algorithm,
    keyId,
    trustedKeyIds: [...trusted.keys()].sort(),
    sign: (value) => primary.sign(marketplaceTransferBytes(value)),
    verify: (value, signature) => {
      const candidate = trusted.get(signature.keyId);
      if (!candidate || candidate.algorithm !== signature.algorithm) return false;
      return candidate.verify(marketplaceTransferBytes(value), signature.digest);
    }
  };
}

function marketplaceSigningKey(value: string | undefined): MarketplaceTransferPrimaryKey {
  const normalized = value?.trim() ?? "";
  if (normalized.startsWith("ed25519:")) {
    const privateKey = marketplaceEd25519PrivateKey(normalized.slice("ed25519:".length));
    const publicKey = createPublicKey(privateKey);
    return {
      algorithm: "ed25519",
      sign: (bytes) => signBytes(null, bytes, privateKey).toString("base64url"),
      verificationKey: marketplaceEd25519VerificationKey(publicKey)
    };
  }
  const secret = normalized.startsWith("hmac:") ? normalized.slice("hmac:".length) : normalized;
  if (Buffer.byteLength(secret, "utf8") < 32) {
    throw new MarketplaceError(
      "Marketplace product transfer signing infrastructure requires an Ed25519 private key or HMAC secret of at least 32 bytes.",
      503
    );
  }
  return {
    algorithm: "hmac-sha256",
    sign: (bytes) => createHmac("sha256", secret).update(bytes).digest("hex"),
    verificationKey: marketplaceHmacVerificationKey(secret)
  };
}

function marketplaceTrustedTransferKeys(
  value: string | undefined
): Map<string, MarketplaceTransferVerificationKey> {
  const trusted = new Map<string, MarketplaceTransferVerificationKey>();
  if (!value?.trim()) return trusted;
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new MarketplaceError("Marketplace product transfer trusted keyring must be valid JSON.", 503);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new MarketplaceError("Marketplace product transfer trusted keyring must be a key-id object.", 503);
  }
  for (const [keyId, encoded] of Object.entries(parsed as Record<string, unknown>)) {
    if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{2,127}$/u.test(keyId) || typeof encoded !== "string") {
      throw new MarketplaceError("Marketplace product transfer trusted keyring contains an invalid entry.", 503);
    }
    if (encoded.startsWith("ed25519:")) {
      trusted.set(keyId, marketplaceEd25519VerificationKey(
        marketplaceEd25519PublicKey(encoded.slice("ed25519:".length))
      ));
      continue;
    }
    const secret = encoded.startsWith("hmac:") ? encoded.slice("hmac:".length) : encoded;
    if (Buffer.byteLength(secret, "utf8") < 32) {
      throw new MarketplaceError("Marketplace product transfer trusted HMAC keys require at least 32 bytes.", 503);
    }
    trusted.set(keyId, marketplaceHmacVerificationKey(secret));
  }
  if (trusted.size > 32) {
    throw new MarketplaceError("Marketplace product transfer trusted keyring exceeds 32 keys.", 503);
  }
  return trusted;
}

function marketplaceEd25519PrivateKey(encoded: string): KeyObject {
  try {
    const key = createPrivateKey({ key: Buffer.from(encoded, "base64"), format: "der", type: "pkcs8" });
    if (key.asymmetricKeyType !== "ed25519") throw new Error("wrong key type");
    return key;
  } catch {
    throw new MarketplaceError("Marketplace product transfer Ed25519 private key is invalid.", 503);
  }
}

function marketplaceEd25519PublicKey(encoded: string): KeyObject {
  try {
    const key = createPublicKey({ key: Buffer.from(encoded, "base64"), format: "der", type: "spki" });
    if (key.asymmetricKeyType !== "ed25519") throw new Error("wrong key type");
    return key;
  } catch {
    throw new MarketplaceError("Marketplace product transfer trusted Ed25519 public key is invalid.", 503);
  }
}

function marketplaceEd25519VerificationKey(publicKey: KeyObject): MarketplaceTransferVerificationKey {
  return {
    algorithm: "ed25519",
    verify: (bytes, signature) => {
      try {
        return verifyBytes(null, bytes, publicKey, Buffer.from(signature, "base64url"));
      } catch {
        return false;
      }
    }
  };
}

function marketplaceHmacVerificationKey(secret: string): MarketplaceTransferVerificationKey {
  return {
    algorithm: "hmac-sha256",
    verify: (bytes, signature) => {
      if (!/^[a-f0-9]{64}$/u.test(signature)) return false;
      const expected = Buffer.from(createHmac("sha256", secret).update(bytes).digest("hex"), "hex");
      const actual = Buffer.from(signature, "hex");
      return actual.length === expected.length && timingSafeEqual(actual, expected);
    }
  };
}

function marketplaceTransferSignatureMetadataIsValid(
  signature: MarketplaceProductTransferArtifact["signature"] | undefined
): signature is MarketplaceProductTransferArtifact["signature"] {
  if (!signature || !/^[A-Za-z0-9][A-Za-z0-9._:-]{2,127}$/u.test(signature.keyId ?? "")) return false;
  if (signature.algorithm === "hmac-sha256") return /^[a-f0-9]{64}$/u.test(signature.digest ?? "");
  if (signature.algorithm === "ed25519") return /^[A-Za-z0-9_-]{86}$/u.test(signature.digest ?? "");
  return false;
}

export function createMarketplaceProductTransferArtifact(
  version: MarketplaceProductVersion,
  sourceStore: MarketplaceStoreSeed,
  signer: MarketplaceProductTransferSigner,
  tenant: { organizationId?: string; spaceId?: string } = {},
  exportedAt = new Date().toISOString()
): MarketplaceProductTransferArtifact {
  if (sourceStore.kind !== "local" || version.product.storeId !== sourceStore.storeId) {
    throw new MarketplaceError("Marketplace products can be exported only from their owning local store.", 409);
  }
  validateMarketplaceProductPackage(version.product);
  const provenance: MarketplaceProductTransferProvenance = {
    sourceStoreId: sourceStore.storeId,
    sourceProductId: version.productId,
    sourceVersion: version.version,
    ...(tenant.organizationId ? { sourceOrganizationId: tenant.organizationId } : {}),
    ...(tenant.spaceId ? { sourceSpaceId: tenant.spaceId } : {}),
    exportedAt,
    ...marketplaceImportedProvenance(version.product)
  };
  const unsigned = {
    schemaVersion: MARKETPLACE_PRODUCT_TRANSFER_SCHEMA,
    version: structuredClone(version),
    provenance
  } as const;
  return {
    ...unsigned,
    signature: {
      algorithm: signer.algorithm,
      keyId: signer.keyId,
      digest: signer.sign(unsigned)
    }
  };
}

export function createMarketplaceStoreContentTransferArtifact(
  versions: readonly MarketplaceProductVersion[],
  sourceStore: MarketplaceStoreSeed,
  signer: MarketplaceProductTransferSigner,
  tenant: { organizationId?: string; spaceId?: string } = {},
  exportedAt = new Date().toISOString()
): MarketplaceStoreContentTransferArtifact {
  if (sourceStore.kind !== "local") {
    throw new MarketplaceError("Marketplace store contents can be exported only from a local store.", 409);
  }
  if (!versions.length || versions.length > MARKETPLACE_STORE_CONTENT_TRANSFER_MAX_PRODUCTS) {
    throw new MarketplaceError(
      `Marketplace store content export requires between 1 and ${MARKETPLACE_STORE_CONTENT_TRANSFER_MAX_PRODUCTS} products.`,
      400
    );
  }
  const products = [...versions]
    .sort((left, right) => {
      const leftCoordinate = `${left.productId}\u0000${left.version}`;
      const rightCoordinate = `${right.productId}\u0000${right.version}`;
      return leftCoordinate < rightCoordinate ? -1 : leftCoordinate > rightCoordinate ? 1 : 0;
    })
    .map((version) => createMarketplaceProductTransferArtifact(
      version,
      sourceStore,
      signer,
      tenant,
      exportedAt
    ));
  assertUniqueTransferProducts(products);
  const unsigned = {
    schemaVersion: MARKETPLACE_STORE_CONTENT_TRANSFER_SCHEMA,
    sourceStoreId: sourceStore.storeId,
    exportedAt,
    products
  } as const;
  return {
    ...unsigned,
    signature: {
      algorithm: signer.algorithm,
      keyId: signer.keyId,
      digest: signer.sign(unsigned)
    }
  };
}

export function previewMarketplaceProductImport(
  artifact: MarketplaceProductTransferArtifact,
  targetStore: MarketplaceStoreSeed,
  signer: MarketplaceProductTransferSigner
): MarketplaceProductImportPreviewResponse {
  if (targetStore.kind !== "local") {
    throw new MarketplaceError("Marketplace products can be imported only into a local store.", 409);
  }
  assertMarketplaceProductTransferArtifact(artifact, signer);
  const product: MarketplaceProduct = {
    ...structuredClone(artifact.version.product),
    storeId: targetStore.storeId,
    updatedAt: new Date().toISOString()
  };
  validateMarketplaceProductPackage(product);
  return {
    source: structuredClone(artifact.provenance),
    product,
    recalled: artifact.version.status === "recalled",
    targetStoreId: targetStore.storeId,
    validation: { ok: true, issues: [] }
  };
}

export function previewMarketplaceStoreContentImport(
  artifact: MarketplaceStoreContentTransferArtifact,
  targetStore: MarketplaceStoreSeed,
  signer: MarketplaceProductTransferSigner
): MarketplaceStoreContentImportPreviewResponse {
  if (targetStore.kind !== "local") {
    throw new MarketplaceError("Marketplace store contents can be imported only into a local store.", 409);
  }
  assertMarketplaceStoreContentTransferArtifact(artifact, signer);
  const products = artifact.products.map((product) =>
    previewMarketplaceProductImport(product, targetStore, signer)
  );
  return {
    sourceStoreId: artifact.sourceStoreId,
    targetStoreId: targetStore.storeId,
    productCount: products.length,
    products,
    validation: { ok: true, issues: [] }
  };
}

export function marketplaceProductImportDraftPayload(
  artifact: MarketplaceProductTransferArtifact,
  preview: MarketplaceProductImportPreviewResponse,
  requestedBy: string,
  requestedAt = new Date().toISOString()
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    marketplaceProduct: {
      ...preview.product,
      transferProvenance: structuredClone(preview.source)
    },
    marketplaceProductImportProvenance: structuredClone(preview.source)
  };
  if (artifact.version.status === "recalled") {
    payload.marketplaceProductVersionPolicy = {
      productId: preview.product.productId,
      storeId: preview.targetStoreId,
      version: preview.product.version,
      status: "recalled",
      reason: artifact.version.recallReason?.trim() || "Recalled in the source Marketplace store.",
      requestedAt,
      requestedBy
    };
  }
  return payload;
}

export function marketplaceProductTransferFileName(
  version: Pick<MarketplaceProductVersion, "productId" | "version">
): string {
  const safeProduct = version.productId.replace(/[^A-Za-z0-9._-]+/gu, "-");
  const safeVersion = version.version.replace(/[^A-Za-z0-9._-]+/gu, "-");
  return `${safeProduct}-${safeVersion}.marketplace.json`;
}

export function marketplaceStoreContentTransferFileName(
  store: Pick<MarketplaceStoreSeed, "storeId">
): string {
  const safeStore = store.storeId.replace(/[^A-Za-z0-9._-]+/gu, "-");
  return `${safeStore}-store-contents.marketplace.json`;
}

export function assertMarketplaceProductTransferArtifact(
  artifact: MarketplaceProductTransferArtifact,
  signer: MarketplaceProductTransferSigner
): void {
  if (!artifact || typeof artifact !== "object") {
    throw new MarketplaceError("Marketplace product transfer artifact is malformed.", 400);
  }
  if (artifact.schemaVersion !== MARKETPLACE_PRODUCT_TRANSFER_SCHEMA) {
    throw new MarketplaceError("Marketplace product transfer artifact schema is unsupported.", 400);
  }
  if (
    !marketplaceTransferSignatureMetadataIsValid(artifact.signature)
  ) {
    throw new MarketplaceError("Marketplace product transfer signature metadata is invalid.", 400);
  }
  const unsigned = {
    schemaVersion: artifact.schemaVersion,
    version: artifact.version,
    provenance: artifact.provenance
  };
  if (!signer.verify(unsigned, artifact.signature)) {
    throw new MarketplaceError(
      "Marketplace product transfer signature verification failed; the artifact may have been modified.",
      409
    );
  }
  if (
    artifact.version.productId !== artifact.version.product.productId
    || artifact.version.version !== artifact.version.product.version
    || artifact.provenance.sourceProductId !== artifact.version.productId
    || artifact.provenance.sourceVersion !== artifact.version.version
    || artifact.provenance.sourceStoreId !== artifact.version.product.storeId
  ) {
    throw new MarketplaceError("Marketplace product transfer provenance does not match its product version.", 409);
  }
  validateMarketplaceProductPackage(artifact.version.product);
}

export function assertMarketplaceStoreContentTransferArtifact(
  artifact: MarketplaceStoreContentTransferArtifact,
  signer: MarketplaceProductTransferSigner
): void {
  if (!artifact || typeof artifact !== "object") {
    throw new MarketplaceError("Marketplace store content transfer artifact is malformed.", 400);
  }
  if (artifact.schemaVersion !== MARKETPLACE_STORE_CONTENT_TRANSFER_SCHEMA) {
    throw new MarketplaceError("Marketplace store content transfer artifact schema is unsupported.", 400);
  }
  if (
    !marketplaceTransferSignatureMetadataIsValid(artifact.signature)
  ) {
    throw new MarketplaceError("Marketplace store content transfer signature metadata is invalid.", 400);
  }
  if (
    !Array.isArray(artifact.products)
    || !artifact.products.length
    || artifact.products.length > MARKETPLACE_STORE_CONTENT_TRANSFER_MAX_PRODUCTS
  ) {
    throw new MarketplaceError(
      `Marketplace store content transfer must contain between 1 and ${MARKETPLACE_STORE_CONTENT_TRANSFER_MAX_PRODUCTS} products.`,
      400
    );
  }
  const unsigned = {
    schemaVersion: artifact.schemaVersion,
    sourceStoreId: artifact.sourceStoreId,
    exportedAt: artifact.exportedAt,
    products: artifact.products
  };
  if (!signer.verify(unsigned, artifact.signature)) {
    throw new MarketplaceError(
      "Marketplace store content transfer signature verification failed; the artifact may have been modified.",
      409
    );
  }
  if (!artifact.sourceStoreId?.trim() || !Number.isFinite(Date.parse(artifact.exportedAt))) {
    throw new MarketplaceError("Marketplace store content transfer provenance is invalid.", 400);
  }
  for (const product of artifact.products) {
    assertMarketplaceProductTransferArtifact(product, signer);
    if (
      product.provenance.sourceStoreId !== artifact.sourceStoreId
      || product.provenance.exportedAt !== artifact.exportedAt
    ) {
      throw new MarketplaceError("Marketplace store content transfer contains mixed store provenance.", 409);
    }
  }
  assertUniqueTransferProducts(artifact.products);
}

function marketplaceTransferBytes(value: unknown): Buffer {
  return Buffer.from(stableJson(value), "utf8");
}

function assertUniqueTransferProducts(
  products: readonly MarketplaceProductTransferArtifact[]
): void {
  const coordinates = new Set<string>();
  for (const product of products) {
    const coordinate = `${product.version.productId}\u0000${product.version.version}`;
    if (coordinates.has(coordinate)) {
      throw new MarketplaceError("Marketplace store content transfer contains duplicate product versions.", 409);
    }
    coordinates.add(coordinate);
  }
}

function stableJson(value: unknown): string {
  if (value === undefined || value === null) return "null";
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .filter((key) => record[key] !== undefined)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableJson(record[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

function marketplaceImportedProvenance(
  product: MarketplaceProduct
): { importedFrom?: MarketplaceProductTransferProvenance } {
  const candidate = (product as MarketplaceProduct & {
    transferProvenance?: MarketplaceProductTransferProvenance;
  }).transferProvenance;
  if (!candidate || typeof candidate !== "object") return {};
  return { importedFrom: structuredClone(candidate) };
}
