import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import type { PlatformBlobStore } from "../../core/persistence/platform_blob_store.js";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { createPlatformMobileUploadService } from "./platform_mobile_upload_service.js";

const TENANT = { organizationId: "org-acme", spaceId: "space-operations" } as const;
const ACTOR = { userId: "user-one" };

describe("platform mobile resumable uploads", () => {
  it("persists chunk progress across service restarts and publishes a verified final blob", async () => {
    const persistence = createMemoryPlatformPersistence();
    const { store, values } = memoryBlobs();
    const service = createPlatformMobileUploadService(persistence.mobile!, store);
    const content = Buffer.concat([Buffer.alloc(256 * 1024, 0x11), Buffer.alloc(37, 0xfe)]);
    const initiated = await service.initiate({
      fileName: "inspection.bin",
      mediaType: "application/octet-stream",
      sizeBytes: content.byteLength,
      sha256: digest(content),
      chunkSizeBytes: 256 * 1024
    }, ACTOR, TENANT);
    assert.equal(initiated.upload.chunkCount, 2);
    assert.equal(initiated.upload.nextChunkIndex, 0);

    const first = content.subarray(0, 256 * 1024);
    const firstProgress = await service.putChunk(initiated.upload.uploadId, 0, first, digest(first), ACTOR, TENANT);
    assert.equal(firstProgress.upload.nextChunkIndex, 1);
    assert.equal(firstProgress.upload.receivedBytes, first.byteLength);
    assert.deepEqual(
      await service.putChunk(initiated.upload.uploadId, 0, first, digest(first), ACTOR, TENANT),
      firstProgress
    );

    const resumed = createPlatformMobileUploadService(persistence.mobile!, store);
    assert.equal((await resumed.status(initiated.upload.uploadId, ACTOR, TENANT)).upload.nextChunkIndex, 1);
    await assert.rejects(
      () => resumed.putChunk(initiated.upload.uploadId, 0, Buffer.from(first), "0".repeat(64), ACTOR, TENANT),
      /does not match stored chunk/u
    );
    const second = content.subarray(256 * 1024);
    await resumed.putChunk(initiated.upload.uploadId, 1, second, digest(second), ACTOR, TENANT);
    const completed = await resumed.complete(initiated.upload.uploadId, ACTOR, TENANT);
    assert.equal(completed.upload.status, "completed");
    assert.equal(completed.upload.blobRef?.includes("mobile-uploads"), true);
    assert.deepEqual(values.get(completed.upload.blobRef!), content);
    assert.equal(completed.upload.chunks.length, 2);
    await assert.rejects(
      () => resumed.status(initiated.upload.uploadId, { userId: "user-two" }, TENANT),
      /not found/u
    );
  });

  it("fails completion when the declared whole-file digest is wrong", async () => {
    const persistence = createMemoryPlatformPersistence();
    const { store } = memoryBlobs();
    const service = createPlatformMobileUploadService(persistence.mobile!, store);
    const content = Buffer.alloc(256 * 1024, 0x42);
    const initiated = await service.initiate({
      fileName: "bad.bin",
      mediaType: "application/octet-stream",
      sizeBytes: content.byteLength,
      sha256: "0".repeat(64),
      chunkSizeBytes: content.byteLength
    }, ACTOR, TENANT);
    await service.putChunk(initiated.upload.uploadId, 0, content, digest(content), ACTOR, TENANT);
    await assert.rejects(() => service.complete(initiated.upload.uploadId, ACTOR, TENANT), /digest or size/u);
    assert.equal((await service.status(initiated.upload.uploadId, ACTOR, TENANT)).upload.status, "uploading");
  });
});

function memoryBlobs(): { store: PlatformBlobStore; values: Map<string, Buffer> } {
  const values = new Map<string, Buffer>();
  const write = async (input: { collection?: string; content: Buffer }) => {
    const sha256 = digest(input.content);
    const blobRef = `memory://${input.collection ?? "general"}/${sha256}`;
    values.set(blobRef, Buffer.from(input.content));
    return { backend: "local-fs" as const, blobRef, sha256, sizeBytes: input.content.byteLength, metadata: {} };
  };
  const store: PlatformBlobStore = {
    delete: async (ref) => values.delete(ref),
    list: async () => [],
    read: async (ref) => Buffer.from(values.get(ref) ?? Buffer.alloc(0)),
    stream: async function* (ref) { yield Buffer.from(values.get(ref) ?? Buffer.alloc(0)); },
    write,
    writeStream: async (input) => {
      const chunks: Buffer[] = [];
      for await (const bytes of input.content) chunks.push(Buffer.from(bytes));
      const content = Buffer.concat(chunks);
      await input.validateBeforePublish?.({ sha256: digest(content), sizeBytes: content.byteLength });
      return write({ collection: input.collection, content });
    }
  };
  return { store, values };
}

function digest(value: Buffer): string { return createHash("sha256").update(value).digest("hex"); }
