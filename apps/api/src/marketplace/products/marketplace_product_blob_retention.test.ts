import assert from "node:assert/strict";
import test from "node:test";
import type {
  PlatformBlobListItem,
  PlatformBlobStore
} from "../../core/persistence/platform_blob_store.js";
import {
  applyMarketplaceProductBlobRetention,
  planMarketplaceProductBlobRetention
} from "./marketplace_product_blob_retention.js";

test("Marketplace product Blob retention protects references, honors grace, and bounds candidates", async () => {
  const old = blob("old", "2026-07-01T00:00:00.000Z");
  const young = blob("young", "2026-08-06T12:00:00.000Z");
  const protectedBlob = blob("protected", "2026-07-01T00:00:00.000Z");
  const noAge = blob("no-age", undefined);
  const store = memoryBlobStore([old, young, protectedBlob, noAge]);

  const plan = await planMarketplaceProductBlobRetention(
    store,
    "marketplace-product-packages-tenant",
    new Set([protectedBlob.blobRef]),
    {
      now: "2026-08-07T00:00:00.000Z",
      gracePeriodMs: 24 * 60 * 60 * 1000,
      pageLimit: 2,
      maxPages: 10,
      maxBlobs: 10
    }
  );

  assert.equal(plan.complete, true);
  assert.equal(plan.scannedBlobs, 4);
  assert.equal(plan.protectedBlobs, 1);
  assert.equal(plan.youngBlobs, 1);
  assert.equal(plan.missingAgeBlobs, 1);
  assert.deepEqual(plan.candidates.map((candidate) => candidate.blob.blobRef), [old.blobRef]);
});

test("Marketplace product Blob retention fails closed on repeated cursors", async () => {
  const store = memoryBlobStore([
    blob("one", "2026-07-01T00:00:00.000Z"),
    blob("two", "2026-07-01T00:00:00.000Z")
  ], true);
  await assert.rejects(
    planMarketplaceProductBlobRetention(store, "marketplace-product-packages-tenant", new Set(), {
      now: "2026-08-07T00:00:00.000Z",
      gracePeriodMs: 1,
      pageLimit: 1,
      maxPages: 10,
      maxBlobs: 10
    }),
    /pagination cursor did not advance/u
  );
});

test("Marketplace product Blob retention rechecks references before deleting", async () => {
  const old = blob("old", "2026-07-01T00:00:00.000Z");
  const store = memoryBlobStore([old]);
  const plan = await planMarketplaceProductBlobRetention(
    store,
    "marketplace-product-packages-tenant",
    new Set(),
    { now: "2026-08-07T00:00:00.000Z", gracePeriodMs: 1 }
  );
  const result = await applyMarketplaceProductBlobRetention(
    store,
    plan,
    async () => new Set([old.blobRef])
  );

  assert.deepEqual(result.deletedBlobRefs, []);
  assert.deepEqual(result.skippedReprotectedBlobRefs, [old.blobRef]);
  assert.equal((await store.list({ collection: old.collection })).length, 1);
});

function blob(name: string, createdAt: string | undefined): PlatformBlobListItem {
  return {
    blobRef: `memory://${name}`,
    collection: "marketplace-product-packages-tenant",
    sha256: name.padEnd(64, "0"),
    sizeBytes: name.length,
    ...(createdAt ? { createdAt } : {})
  };
}

function memoryBlobStore(blobs: PlatformBlobListItem[], repeatCursor = false): PlatformBlobStore {
  const state = new Map(blobs.map((item) => [item.blobRef, item]));
  let pageCalls = 0;
  return {
    async delete(blobRef) { return state.delete(blobRef); },
    async list(options = {}) {
      return [...state.values()].filter((item) => !options.collection || item.collection === options.collection);
    },
    async listPage(options = {}) {
      pageCalls += 1;
      const rows = [...state.values()]
        .filter((item) => !options.collection || item.collection === options.collection)
        .sort((left, right) => left.blobRef.localeCompare(right.blobRef));
      const start = options.cursor ? rows.findIndex((item) => item.blobRef === options.cursor) + 1 : 0;
      const page = rows.slice(Math.max(0, start), Math.max(0, start) + (options.limit ?? 500));
      const next = page.at(-1)?.blobRef;
      return {
        blobs: page,
        ...(next ? { nextCursor: repeatCursor && pageCalls > 1 ? options.cursor ?? next : next } : {})
      };
    },
    async read() { throw new Error("not used"); },
    async *stream() { throw new Error("not used"); },
    async write() { throw new Error("not used"); }
  };
}
