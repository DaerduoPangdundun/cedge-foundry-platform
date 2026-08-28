import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import type { MarketplaceProduct } from "#shared/marketplace";
import type { PlatformBlobStore } from "../../core/persistence/platform_blob_store.js";
import {
  MARKETPLACE_PRODUCT_PACKAGE_HYDRATION_CONCURRENCY,
  externalizeMarketplaceProductDraftBody,
  externalizeMarketplaceProductPackage,
  hydrateMarketplaceProductPackage,
  hydrateMarketplacePublishedProductPackages,
  marketplaceProductBlobCollection
} from "./marketplace_product_blob_package.js";

test("externalizes Marketplace binary package bytes and hydrates exact content", async () => {
  const { store, blobs, writes } = memoryBlobStore();
  const product = packagedProduct();
  const externalized = await externalizeMarketplaceProductPackage(product, store);

  assert.equal(writes[0]?.collection, marketplaceProductBlobCollection());
  assert.equal(externalized.descriptor.content.mediaPackages?.[0] && "contentBase64" in externalized.descriptor.content.mediaPackages[0], false);
  assert.equal(externalized.descriptor.content.documentPackages?.[0] && "contentBase64" in externalized.descriptor.content.documentPackages[0], false);
  assert.equal(externalized.descriptor.content.functions?.[0]?.artifact && "contentBase64" in externalized.descriptor.content.functions[0].artifact, false);
  assert.doesNotMatch(JSON.stringify(externalized.descriptor), /binary-media|binary-document|binary-function/u);
  assert.ok(externalized.packageReference);

  const hydrated = await hydrateMarketplaceProductPackage(
    externalized.descriptor,
    externalized.packageReference!,
    store
  );
  assert.deepEqual(hydrated, product);
  assert.equal(blobs.size, 1);
});

test("Marketplace package hydration rejects a Blob reference from another tenant collection", async () => {
  const { store } = memoryBlobStore();
  const product = packagedProduct();
  const externalized = await externalizeMarketplaceProductPackage(
    product,
    store,
    { organizationId: "org-a", spaceId: "space-a" }
  );

  await assert.rejects(
    hydrateMarketplaceProductPackage(
      externalized.descriptor,
      externalized.packageReference!,
      store,
      { organizationId: "org-b", spaceId: "space-a" }
    ),
    /outside the active tenant Blob collection/u
  );
});

test("Marketplace product Blob collections are stable and tenant-isolated", () => {
  assert.equal(
    marketplaceProductBlobCollection({ organizationId: "org-a", spaceId: "space-a" }),
    marketplaceProductBlobCollection({ organizationId: "org-a", spaceId: "space-a" })
  );
  assert.notEqual(
    marketplaceProductBlobCollection({ organizationId: "org-a", spaceId: "space-a" }),
    marketplaceProductBlobCollection({ organizationId: "org-b", spaceId: "space-a" })
  );
});

test("Foundry Config draft payloads externalize inline Marketplace bytes at the persistence boundary", async () => {
  const { store } = memoryBlobStore();
  const product = packagedProduct();
  const externalized = await externalizeMarketplaceProductDraftBody(
    { kind: "workspace", title: "Product", payload: { marketplaceProduct: product } },
    store,
    { organizationId: "org-a", spaceId: "space-a" }
  );
  const payload = externalized.payload as Record<string, unknown>;
  const descriptor = payload.marketplaceProduct as MarketplaceProduct;
  assert.equal("contentBase64" in descriptor.content.mediaPackages![0]!, false);
  assert.equal(typeof payload.marketplaceProductPackageRef, "object");
});

test("Foundry Config draft payloads reject ambiguous inline bytes and Blob references", async () => {
  const { store } = memoryBlobStore();
  const product = packagedProduct();
  await assert.rejects(
    externalizeMarketplaceProductDraftBody(
      {
        payload: {
          marketplaceProduct: product,
          marketplaceProductPackageRef: {
            schema: "marketplace-product-package/v1",
            blobRef: "local://platform-blobs/default/collection/" + "a".repeat(64),
            sha256: "a".repeat(64),
            sizeBytes: 1,
            productId: product.productId,
            storeId: product.storeId,
            version: product.version
          }
        }
      },
      store
    ),
    /cannot contain inline package bytes together with a Blob reference/u
  );
});

test("published Marketplace package hydration fails closed on a changed reference", async () => {
  const { store } = memoryBlobStore();
  const product = packagedProduct();
  const externalized = await externalizeMarketplaceProductPackage(product, store);
  const reference = { ...externalized.packageReference!, sha256: "0".repeat(64) };

  await assert.rejects(
    hydrateMarketplacePublishedProductPackages([{
      draftId: "draft-one", kind: "workspace", title: "Product", status: "published",
      createdAt: product.updatedAt, updatedAt: product.updatedAt, createdBy: "publisher", notes: [],
      payload: { marketplaceProduct: externalized.descriptor, marketplaceProductPackageRef: reference }
    }], store),
    /failed size or digest verification/u
  );
});

test("published Marketplace package hydration rejects malformed and missing authority", async () => {
  const { store } = memoryBlobStore();
  const product = packagedProduct();
  const externalized = await externalizeMarketplaceProductPackage(product, store);
  const draft = {
    draftId: "draft-one", kind: "workspace" as const, title: "Product", status: "published" as const,
    createdAt: product.updatedAt, updatedAt: product.updatedAt, createdBy: "publisher", notes: [],
    payload: { marketplaceProduct: externalized.descriptor }
  };
  await assert.rejects(
    hydrateMarketplacePublishedProductPackages([draft], store),
    /incomplete package bytes and no product package reference/u
  );
  await assert.rejects(
    hydrateMarketplacePublishedProductPackages([{
      ...draft,
      payload: { ...draft.payload, marketplaceProductPackageRef: { schema: "broken" } }
    }], store),
    /invalid product package reference/u
  );
});

test("published Marketplace package hydration bounds Blob reads and preserves draft order", async () => {
  const { store } = memoryBlobStore();
  const product = packagedProduct();
  const externalized = await externalizeMarketplaceProductPackage(product, store);
  const drafts = Array.from(
    { length: MARKETPLACE_PRODUCT_PACKAGE_HYDRATION_CONCURRENCY * 3 },
    (_, index) => ({
      draftId: `draft-${index}`,
      kind: "workspace" as const,
      title: `Product ${index}`,
      status: "published" as const,
      createdAt: product.updatedAt,
      updatedAt: product.updatedAt,
      createdBy: "publisher",
      notes: [],
      payload: {
        marketplaceProduct: externalized.descriptor,
        marketplaceProductPackageRef: externalized.packageReference
      }
    })
  );
  let active = 0;
  let peak = 0;
  const boundedStore: PlatformBlobStore = {
    ...store,
    async read(blobRef) {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise<void>((resolve) => setImmediate(resolve));
      try {
        return await store.read(blobRef);
      } finally {
        active -= 1;
      }
    }
  };

  const hydrated = await hydrateMarketplacePublishedProductPackages(drafts, boundedStore);

  assert.equal(peak, MARKETPLACE_PRODUCT_PACKAGE_HYDRATION_CONCURRENCY);
  assert.deepEqual(hydrated.map((draft) => draft.draftId), drafts.map((draft) => draft.draftId));
});

function memoryBlobStore(): {
  store: PlatformBlobStore;
  blobs: Map<string, Buffer>;
  writes: Array<{ collection?: string }>;
} {
  const blobs = new Map<string, Buffer>();
  const writes: Array<{ collection?: string }> = [];
  const store: PlatformBlobStore = {
    async write(input) {
      writes.push({ collection: input.collection });
      const sha256 = createHash("sha256").update(input.content).digest("hex");
      const blobRef = `local://platform-blobs/default/${input.collection}/${sha256}`;
      blobs.set(blobRef, input.content);
      return { backend: "local-fs", blobRef, sha256, sizeBytes: input.content.length, metadata: {} };
    },
    async read(blobRef) {
      const content = blobs.get(blobRef);
      if (!content) throw new Error("missing blob");
      return content;
    },
    async *stream(blobRef) { yield await store.read(blobRef); },
    async delete(blobRef) { return blobs.delete(blobRef); },
    async list() { return []; }
  };
  return { store, blobs, writes };
}

function packagedProduct(): MarketplaceProduct {
  return {
    productId: "component-kit", storeId: "local", name: "Component kit", summary: "Kit",
    description: "Kit", category: "Applications", version: "1.0.0", releaseChannel: "release",
    icon: "applications", tags: [], updatedAt: "2026-08-07T00:00:00.000Z", builder: "Platform",
    content: {
      ontologyObjects: [], actionTypes: [], toolboxes: [], scenarios: [], codeTemplates: [], dataSources: [],
      mediaPackages: [{ mediaId: "media", name: "Media", fileName: "media.bin", mimeType: "image/png", contentBase64: "binary-media" }],
      documentPackages: [{ documentId: "document", name: "Document", fileName: "document.txt", mimeType: "text/plain", contentBase64: "binary-document" }],
      functions: [{ definition: {} as never, versionMode: "stable", includeSourceCode: false, artifact: { metadata: {} as never, contentBase64: "binary-function" } }]
    },
    inputs: [], changelog: []
  };
}
