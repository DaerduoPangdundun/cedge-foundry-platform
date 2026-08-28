import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import test from "node:test";
import type { MarketplaceProduct, MarketplaceProductVersion, MarketplaceStore } from "#shared/marketplace";
import {
  createMarketplaceProductTransferArtifact,
  createMarketplaceStoreContentTransferArtifact,
  marketplaceProductImportDraftPayload,
  marketplaceProductTransferSigner,
  previewMarketplaceProductImport,
  previewMarketplaceStoreContentImport
} from "./marketplace_product_transfer.js";

const signer = marketplaceProductTransferSigner("x".repeat(32), "test-transfer-key");

test("exports a signed local-store product and imports it into another local store", () => {
  const artifact = createMarketplaceProductTransferArtifact(
    version(),
    store("source-store", "source-project"),
    signer,
    { organizationId: "org-a", spaceId: "space-a" },
    "2026-08-13T00:00:00.000Z"
  );
  const preview = previewMarketplaceProductImport(
    artifact,
    store("target-store", "target-project"),
    signer
  );
  assert.equal(preview.product.storeId, "target-store");
  assert.equal(preview.source.sourceStoreId, "source-store");
  assert.equal(preview.validation.ok, true);
});

test("rejects a modified signed product transfer", () => {
  const artifact = createMarketplaceProductTransferArtifact(
    version(),
    store("source-store", "source-project"),
    signer
  );
  artifact.version.product.name = "Tampered";
  assert.throws(
    () => previewMarketplaceProductImport(
      artifact,
      store("target-store", "target-project"),
      signer
    ),
    /signature verification failed/u
  );
});

test("retains source recall status and provenance in the governed import draft", () => {
  const recalled = version({
    status: "recalled",
    recalledAt: "2026-08-12T00:00:00.000Z",
    recalledBy: "source-reviewer",
    recallReason: "Unsafe source package"
  });
  const artifact = createMarketplaceProductTransferArtifact(
    recalled,
    store("source-store", "source-project"),
    signer
  );
  const preview = previewMarketplaceProductImport(
    artifact,
    store("target-store", "target-project"),
    signer
  );
  const payload = marketplaceProductImportDraftPayload(
    artifact,
    preview,
    "importer",
    "2026-08-13T01:00:00.000Z"
  );
  assert.equal(preview.recalled, true);
  assert.deepEqual(payload.marketplaceProductVersionPolicy, {
    productId: "portable-product",
    storeId: "target-store",
    version: "1.0.0",
    status: "recalled",
    reason: "Unsafe source package",
    requestedAt: "2026-08-13T01:00:00.000Z",
    requestedBy: "importer"
  });
  assert.deepEqual(payload.marketplaceProductImportProvenance, artifact.provenance);
});

test("fails closed without signing infrastructure or for a remote target store", () => {
  assert.throws(
    () => marketplaceProductTransferSigner("short"),
    /at least 32 bytes/u
  );
  const artifact = createMarketplaceProductTransferArtifact(
    version(),
    store("source-store", "source-project"),
    signer
  );
  assert.throws(
    () => previewMarketplaceProductImport(
      artifact,
      { ...store("target-store", "target-project"), kind: "remote" },
      signer
    ),
    /only into a local store/u
  );
});

test("exports multiple products as one signed store-content artifact", () => {
  const artifact = createMarketplaceStoreContentTransferArtifact(
    [version(), versionFor("portable-product-two", "2.0.0")],
    store("source-store", "source-project"),
    signer,
    { organizationId: "org-a", spaceId: "space-a" },
    "2026-08-13T00:00:00.000Z"
  );
  const preview = previewMarketplaceStoreContentImport(
    artifact,
    store("target-store", "target-project"),
    signer
  );
  assert.equal(preview.productCount, 2);
  assert.deepEqual(preview.products.map((item) => item.product.storeId), ["target-store", "target-store"]);
  assert.deepEqual(preview.products.map((item) => item.product.productId), ["portable-product", "portable-product-two"]);
});

test("rejects dropped, reordered, duplicate, or mixed-store products in a store-content artifact", () => {
  const artifact = createMarketplaceStoreContentTransferArtifact(
    [version(), versionFor("portable-product-two", "2.0.0")],
    store("source-store", "source-project"),
    signer
  );
  artifact.products.reverse();
  assert.throws(
    () => previewMarketplaceStoreContentImport(artifact, store("target-store", "target-project"), signer),
    /signature verification failed/u
  );

  const duplicateVersions = [version(), version()];
  assert.throws(
    () => createMarketplaceStoreContentTransferArtifact(
      duplicateVersions,
      store("source-store", "source-project"),
      signer
    ),
    /duplicate product versions/u
  );

  const mixedStoreVersion = versionFor("foreign-product", "1.0.0");
  mixedStoreVersion.product.storeId = "foreign-store";
  assert.throws(
    () => createMarketplaceStoreContentTransferArtifact(
      [mixedStoreVersion],
      store("source-store", "source-project"),
      signer
    ),
    /owning local store/u
  );
});

test("verifies an Ed25519-signed store transfer across enrollment trust keyrings", () => {
  const sourceKeys = generateKeyPairSync("ed25519");
  const targetKeys = generateKeyPairSync("ed25519");
  const sourceSigner = marketplaceProductTransferSigner(
    `ed25519:${sourceKeys.privateKey.export({ format: "der", type: "pkcs8" }).toString("base64")}`,
    "enrollment-source-2026"
  );
  const targetSigner = marketplaceProductTransferSigner(
    `ed25519:${targetKeys.privateKey.export({ format: "der", type: "pkcs8" }).toString("base64")}`,
    "enrollment-target-2026",
    JSON.stringify({
      "enrollment-source-2026": `ed25519:${sourceKeys.publicKey.export({ format: "der", type: "spki" }).toString("base64")}`
    })
  );
  const artifact = createMarketplaceStoreContentTransferArtifact(
    [version(), versionFor("portable-product-two", "2.0.0")],
    store("source-store", "source-project"),
    sourceSigner
  );
  assert.equal(artifact.signature.algorithm, "ed25519");
  assert.match(artifact.signature.digest, /^[A-Za-z0-9_-]{86}$/u);
  assert.equal(
    previewMarketplaceStoreContentImport(
      artifact,
      store("target-store", "target-project"),
      targetSigner
    ).productCount,
    2
  );

  const untrustedTarget = marketplaceProductTransferSigner(
    `ed25519:${targetKeys.privateKey.export({ format: "der", type: "pkcs8" }).toString("base64")}`,
    "enrollment-target-2026"
  );
  assert.throws(
    () => previewMarketplaceStoreContentImport(
      artifact,
      store("target-store", "target-project"),
      untrustedTarget
    ),
    /signature verification failed/u
  );
});

function store(storeId: string, projectId: string): MarketplaceStore {
  return {
    storeId,
    projectId,
    name: storeId,
    description: storeId,
    kind: "local",
    owner: "Platform",
    tags: [],
    productCount: 1,
    updatedAt: "2026-08-13T00:00:00.000Z"
  };
}

function version(
  overrides: Partial<MarketplaceProductVersion> = {}
): MarketplaceProductVersion {
  const product: MarketplaceProduct = {
    productId: "portable-product",
    storeId: "source-store",
    name: "Portable product",
    summary: "Portable",
    description: "Portable",
    category: "Applications",
    version: "1.0.0",
    releaseChannel: "stable",
    icon: "application",
    tags: [],
    updatedAt: "2026-08-12T00:00:00.000Z",
    builder: "Platform",
    content: {
      ontologyObjects: [],
      actionTypes: [],
      toolboxes: [],
      scenarios: [],
      codeTemplates: [],
      dataSources: []
    },
    inputs: [],
    changelog: []
  };
  return {
    productId: product.productId,
    version: product.version,
    releaseChannel: product.releaseChannel,
    status: "available",
    publishedAt: product.updatedAt,
    product,
    ...overrides
  };
}

function versionFor(productId: string, productVersion: string): MarketplaceProductVersion {
  const result = version();
  result.productId = productId;
  result.version = productVersion;
  result.product.productId = productId;
  result.product.version = productVersion;
  return result;
}
