import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, open, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  PLATFORM_BLOB_BUFFER_MAX_BYTES,
  PLATFORM_OBJECT_BLOB_CHUNK_BYTES,
  createPlatformBlobStore,
  createLocalPlatformBlobStore,
  createS3CompatiblePlatformBlobStore,
  localPlatformBlobRef
} from "./platform_blob_store.js";

describe("platform blob store", () => {
  it("writes content-addressed blobs under scoped runtime storage", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "platform-blob-store-"));
    try {
      const store = createLocalPlatformBlobStore(appRoot, { namespace: "tenant-a" });
      const content = Buffer.from("large project file");
      const sha256 = createHash("sha256").update(content).digest("hex");

      const stored = await store.write({
        collection: "project-resource-files",
        content,
        fileName: "parts.csv",
        mediaType: "text/csv",
        metadata: {
          projectId: "project-1",
          resourceId: "resource-1",
          fileId: "file-1",
          backend: "spoofed",
          collection: "spoofed",
          digestAlgorithm: "md5",
          fileName: "spoofed.exe",
          mediaType: "application/x-spoofed",
          sha256: "0".repeat(64),
          sizeBytes: 999_999,
          storageArea: "outside"
        }
      });

      assert.equal(stored.backend, "local-fs");
      assert.equal(stored.sha256, sha256);
      assert.equal(stored.sizeBytes, content.length);
      assert.equal(stored.blobRef, localPlatformBlobRef("tenant-a", "project-resource-files", sha256));
      assert.deepEqual(stored.metadata, {
        backend: "local-fs",
        collection: "project-resource-files",
        digestAlgorithm: "sha256",
        fileId: "file-1",
        fileName: "parts.csv",
        mediaType: "text/csv",
        projectId: "project-1",
        resourceId: "resource-1",
        sha256,
        sizeBytes: content.length,
        storageArea: "blobs"
      });
      assert.equal((await store.read(stored.blobRef)).toString("utf8"), "large project file");
      assert.equal((await collectBlobStream(store.stream(stored.blobRef))).toString("utf8"), "large project file");
      const listed = await store.list({ collection: "project-resource-files" });
      assert.equal(typeof listed[0]?.createdAt, "string");
      assert.deepEqual(listed.map(({ createdAt: _createdAt, ...blob }) => blob), [{
        blobRef: stored.blobRef,
        collection: "project-resource-files",
        sha256,
        sizeBytes: content.length
      }]);
      assert.equal((await stat(join(
        appRoot,
        ".platform",
        "runtimes",
        "tenant-a",
        "blobs",
        "project-resource-files",
        sha256.slice(0, 2),
        sha256.slice(2, 4),
        sha256
      ))).size, content.length);
      assert.equal(await store.delete(stored.blobRef), true);
      assert.equal(await store.delete(stored.blobRef), false);
      assert.deepEqual(await store.list({ collection: "project-resource-files" }), []);
      await assert.rejects(
        () => store.read(stored.blobRef),
        /ENOENT/
      );
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("writes local content-addressed blobs from a bounded-memory stream", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "platform-blob-stream-store-"));
    try {
      const store = createLocalPlatformBlobStore(appRoot, { namespace: "tenant-stream" });
      assert.ok(store.writeStream);
      const content = Buffer.concat([
        Buffer.alloc(1024 * 1024, 0x61),
        Buffer.alloc(1024 * 1024, 0x62),
        Buffer.from("tail")
      ]);
      const stored = await store.writeStream({
        collection: "large-objects",
        content: asyncIterableBody(content),
        fileName: "large.bin"
      });

      assert.equal(stored.sha256, createHash("sha256").update(content).digest("hex"));
      assert.equal(stored.sizeBytes, content.byteLength);
      assert.deepEqual(await store.read(stored.blobRef), content);
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("does not publish a streamed blob when pre-publish validation fails", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "platform-blob-stream-validation-"));
    try {
      const store = createLocalPlatformBlobStore(appRoot, { namespace: "tenant-validation" });
      assert.ok(store.writeStream);
      await assert.rejects(
        () => store.writeStream!({
          collection: "large-objects",
          content: asyncIterableBody(Buffer.from("must-not-publish")),
          validateBeforePublish: () => {
            throw new Error("validation rejected stream");
          }
        }),
        /validation rejected stream/
      );
      assert.deepEqual(await store.list({ collection: "large-objects" }), []);
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("rejects unsafe blob collections and references", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "platform-blob-store-"));
    try {
      const store = createLocalPlatformBlobStore(appRoot, { namespace: "tenant-a" });
      await assert.rejects(
        () => store.write({ collection: "../bad", content: Buffer.from("x") }),
        /invalid platform blob collection/
      );
      await assert.rejects(
        () => store.write({ collection: "..", content: Buffer.from("x") }),
        /invalid platform blob collection/
      );
      await assert.rejects(
        () => store.write({ collection: ".", content: Buffer.from("x") }),
        /invalid platform blob collection/
      );
      await assert.rejects(
        () => store.read("local://platform-blobs/tenant-a/../bad/not-a-digest"),
        /invalid platform blob reference/
      );
      await assert.rejects(
        () => store.read(`local://platform-blobs/tenant-a/../${"a".repeat(64)}`),
        /invalid platform blob collection/
      );
      await assert.rejects(
        () => store.read(localPlatformBlobRef("other-tenant", "project-resource-files", "a".repeat(64))),
        /platform blob namespace mismatch/
      );
      assert.throws(
        () => createLocalPlatformBlobStore(appRoot, { namespace: ".." }),
        /invalid platform blob namespace/
      );
      assert.throws(
        () => createLocalPlatformBlobStore(appRoot, { namespace: "." }),
        /invalid platform blob namespace/
      );
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("paginates local blob collections with stable opaque cursors", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "platform-blob-store-pages-"));
    try {
      const store = createLocalPlatformBlobStore(appRoot, { namespace: "tenant-a" });
      const stored = await Promise.all(["first", "second", "third"].map((content) =>
        store.write({ collection: "project-resource-files", content: Buffer.from(content) })
      ));
      assert.ok(store.listPage);
      const firstPage = await store.listPage({ collection: "project-resource-files", limit: 2 });
      const secondPage = await store.listPage({
        collection: "project-resource-files",
        limit: 2,
        cursor: firstPage.nextCursor
      });

      assert.equal(firstPage.blobs.length, 2);
      assert.ok(firstPage.nextCursor);
      assert.equal(secondPage.nextCursor, undefined);
      assert.deepEqual(
        [...firstPage.blobs, ...secondPage.blobs].map((blob) => blob.blobRef),
        stored.map((blob) => blob.blobRef).sort()
      );
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("rejects local blob collections redirected through directory junctions", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "platform-blob-store-junction-"));
    const externalRoot = await mkdtemp(join(tmpdir(), "platform-blob-store-junction-target-"));
    try {
      const namespace = "tenant-a";
      const collection = "redirected";
      const content = Buffer.from("external content must remain untouched");
      const sha256 = createHash("sha256").update(content).digest("hex");
      const externalBlob = join(externalRoot, sha256.slice(0, 2), sha256.slice(2, 4), sha256);
      await mkdir(join(externalRoot, sha256.slice(0, 2), sha256.slice(2, 4)), { recursive: true });
      await writeFile(externalBlob, content);
      const blobRoot = join(appRoot, ".platform", "runtimes", namespace, "blobs");
      await mkdir(blobRoot, { recursive: true });
      await symlink(externalRoot, join(blobRoot, collection), "junction");
      const store = createLocalPlatformBlobStore(appRoot, { namespace });
      const blobRef = localPlatformBlobRef(namespace, collection, sha256);

      await assert.rejects(() => store.read(blobRef), /directory must be a real directory/);
      await assert.rejects(() => collectBlobStream(store.stream(blobRef)), /directory must be a real directory/);
      await assert.rejects(() => store.delete(blobRef), /directory must be a real directory/);
      await assert.rejects(
        () => store.write({ collection, content: Buffer.from("new content") }),
        /directory must be a real directory/
      );
      assert.deepEqual(await readFile(externalBlob), content);
    } finally {
      await rm(appRoot, { recursive: true, force: true });
      await rm(externalRoot, { recursive: true, force: true });
    }
  });

  it("detects corrupted local content-addressed blobs on read and stream", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "platform-blob-store-"));
    try {
      const store = createLocalPlatformBlobStore(appRoot, { namespace: "tenant-a" });
      const content = Buffer.from("original local content");
      const sha256 = createHash("sha256").update(content).digest("hex");
      const stored = await store.write({
        collection: "project-resource-files",
        content
      });
      await writeFile(join(
        appRoot,
        ".platform",
        "runtimes",
        "tenant-a",
        "blobs",
        "project-resource-files",
        sha256.slice(0, 2),
        sha256.slice(2, 4),
        sha256
      ), Buffer.from("corrupted local content"));

      await assert.rejects(
        () => store.read(stored.blobRef),
        /platform blob digest mismatch/
      );
      await assert.rejects(
        () => collectBlobStream(store.stream(stored.blobRef)),
        /platform blob digest mismatch/
      );
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("rejects oversized local blobs before allocating their contents", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "platform-blob-store-large-"));
    try {
      const store = createLocalPlatformBlobStore(appRoot, { namespace: "tenant-a" });
      const stored = await store.write({
        collection: "aip-media",
        content: Buffer.from("audio")
      });
      const path = join(
        appRoot,
        ".platform",
        "runtimes",
        "tenant-a",
        "blobs",
        "aip-media",
        stored.sha256.slice(0, 2),
        stored.sha256.slice(2, 4),
        stored.sha256
      );
      const handle = await open(path, "r+");
      try {
        await handle.truncate(PLATFORM_BLOB_BUFFER_MAX_BYTES + 1);
      } finally {
        await handle.close();
      }

      await assert.rejects(
        () => store.read(stored.blobRef),
        new RegExp(`${PLATFORM_BLOB_BUFFER_MAX_BYTES}-byte buffered read limit`)
      );
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("repairs an oversized existing digest target without buffering the corrupt file", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "platform-blob-store-large-repair-"));
    try {
      const store = createLocalPlatformBlobStore(appRoot, { namespace: "tenant-a" });
      const content = Buffer.from("bounded replacement");
      const stored = await store.write({ collection: "aip-media", content });
      const path = join(
        appRoot,
        ".platform",
        "runtimes",
        "tenant-a",
        "blobs",
        "aip-media",
        stored.sha256.slice(0, 2),
        stored.sha256.slice(2, 4),
        stored.sha256
      );
      const handle = await open(path, "r+");
      try {
        await handle.truncate(PLATFORM_BLOB_BUFFER_MAX_BYTES + 1);
      } finally {
        await handle.close();
      }

      const repaired = await store.write({ collection: "aip-media", content });

      assert.equal(repaired.blobRef, stored.blobRef);
      assert.deepEqual(await store.read(stored.blobRef), content);
      assert.equal((await stat(path)).size, content.byteLength);
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("repairs same-size corrupted local blobs when writing the same digest again", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "platform-blob-store-"));
    try {
      const store = createLocalPlatformBlobStore(appRoot, { namespace: "tenant-a" });
      const content = Buffer.from("stable local payload");
      const sha256 = createHash("sha256").update(content).digest("hex");
      const stored = await store.write({
        collection: "project-resource-files",
        content
      });
      const blobPath = join(
        appRoot,
        ".platform",
        "runtimes",
        "tenant-a",
        "blobs",
        "project-resource-files",
        sha256.slice(0, 2),
        sha256.slice(2, 4),
        sha256
      );
      await writeFile(blobPath, Buffer.from("corrupt same length"));
      await assert.rejects(
        () => store.read(stored.blobRef),
        /platform blob digest mismatch/
      );

      const repaired = await store.write({
        collection: "project-resource-files",
        content
      });
      assert.equal(repaired.blobRef, stored.blobRef);
      assert.equal((await store.read(stored.blobRef)).toString("utf8"), "stable local payload");
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("selects the configured blob backend boundary", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "platform-blob-store-"));
    try {
      const local = createPlatformBlobStore(appRoot, {
        namespace: "tenant-a",
        blobBackend: "local-fs"
      });
      const stored = await local.write({
        collection: "project-resource-files",
        content: Buffer.from("local backend")
      });
      assert.equal(stored.backend, "local-fs");
      assert.equal((await local.read(stored.blobRef)).toString("utf8"), "local backend");

      assert.throws(
        () => createPlatformBlobStore(appRoot, {
          namespace: "tenant-a",
          blobBackend: "s3"
        }),
        /platform blob backend s3 requires a configured bucket/
      );
      assert.throws(
        () => createPlatformBlobStore(appRoot, {
          namespace: "tenant-a",
          blobBackend: "oss"
        }),
        /platform blob backend oss requires a configured bucket/
      );
      assert.throws(
        () => createPlatformBlobStore(appRoot, {
          namespace: "tenant-a",
          blobBackend: "s3",
          blobObjectStore: { bucket: "platform-blobs" }
        }),
        /platform blob backend s3 requires a configured region/
      );
      assert.throws(
        () => createPlatformBlobStore(appRoot, {
          namespace: "tenant-a",
          blobBackend: "oss",
          blobObjectStore: { bucket: "platform-blobs", region: "cn-hangzhou" }
        }),
        /platform blob backend oss requires a configured endpoint/
      );
      assert.throws(
        () => createPlatformBlobStore(appRoot, {
          namespace: "tenant-a",
          blobBackend: "s3",
          blobObjectStore: {
            bucket: "platform-blobs",
            region: "ap-southeast-1",
            accessKeyId: "configured-without-secret"
          }
        }),
        /requires both access key id and secret access key/
      );
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("rejects oversized object blobs from metadata before consuming the body", async () => {
    let bodyRead = false;
    const client = {
      send: async (command: unknown) => {
        assert.equal((command as { constructor: { name: string } }).constructor.name, "HeadObjectCommand");
        return {
          ContentLength: PLATFORM_BLOB_BUFFER_MAX_BYTES + 1
        };
      }
    };
    const store = createS3CompatiblePlatformBlobStore({
      client,
      config: { bucket: "platform-blobs" },
      namespace: "tenant-a"
    });

    await assert.rejects(
      () => store.read(`s3://platform-blobs/tenant-a/aip-media/${"a".repeat(64)}`),
      new RegExp(`${PLATFORM_BLOB_BUFFER_MAX_BYTES}-byte buffered read limit`)
    );
    assert.equal(bodyRead, false);
  });

  it("bounds object blob bodies when content length metadata is absent", async () => {
    const chunk = Buffer.alloc(1024 * 1024);
    let yieldedChunks = 0;
    const store = createS3CompatiblePlatformBlobStore({
      client: {
        send: async () => ({
          Body: (async function* () {
            while (yieldedChunks <= PLATFORM_BLOB_BUFFER_MAX_BYTES / chunk.byteLength) {
              yieldedChunks += 1;
              yield chunk;
            }
          })()
        })
      },
      config: { bucket: "platform-blobs" },
      namespace: "tenant-a"
    });

    await assert.rejects(
      () => store.read(`s3://platform-blobs/tenant-a/aip-media/${"a".repeat(64)}`),
      new RegExp(`${PLATFORM_BLOB_BUFFER_MAX_BYTES}-byte buffered read limit`)
    );
    assert.equal(yieldedChunks, PLATFORM_BLOB_BUFFER_MAX_BYTES / chunk.byteLength + 1);
  });

  it("stores content-addressed blobs in an S3-compatible backend", async () => {
    const client = new FakeS3BlobClient();
    const store = createS3CompatiblePlatformBlobStore({
      client,
      config: {
        bucket: "platform-blobs",
        prefix: "foundry/blobs"
      },
      namespace: "tenant-a"
    });
    const content = Buffer.from("s3 compatible backend");
    const sha256 = createHash("sha256").update(content).digest("hex");

    const stored = await store.write({
      collection: "project-resource-files",
      content,
      fileName: "parts.csv",
      mediaType: "text/csv",
      metadata: {
        projectId: "project-1",
        sha256: "user-supplied-digest",
        sizeBytes: 999
      }
    });

    assert.equal(stored.backend, "s3");
    assert.equal(stored.blobRef, `s3://platform-blobs/tenant-a/project-resource-files/${sha256}`);
    assert.equal(stored.metadata.bucket, "platform-blobs");
    assert.equal(stored.metadata.key, `foundry/blobs/tenant-a/project-resource-files/${sha256.slice(0, 2)}/${sha256.slice(2, 4)}/${sha256}`);
    assert.equal(client.puts[0]?.Metadata?.projectId, "project-1");
    assert.equal(client.puts[0]?.Metadata?.sha256, sha256);
    assert.equal(client.puts[0]?.Metadata?.sizeBytes, String(content.length));
    assert.equal(stored.metadata.projectId, "project-1");
    assert.equal(stored.metadata.sha256, sha256);
    assert.equal(stored.metadata.sizeBytes, content.length);
    assert.equal((await store.read(stored.blobRef)).toString("utf8"), "s3 compatible backend");
    assert.equal((await collectBlobStream(store.stream(stored.blobRef))).toString("utf8"), "s3 compatible backend");
    assert.deepEqual(await store.list({ collection: "project-resource-files" }), [{
      blobRef: stored.blobRef,
      collection: "project-resource-files",
      sha256,
      sizeBytes: content.length
    }]);
    assert.equal(await store.delete(stored.blobRef), true);
    assert.equal(await store.delete(stored.blobRef), false);
    assert.deepEqual(await store.list({ collection: "project-resource-files" }), []);
    await assert.rejects(
      () => store.read(stored.blobRef),
      /NoSuchKey/
    );
  });

  it("publishes S3-compatible streams through an atomic chunk manifest without local spooling", async () => {
    const client = new FakeS3BlobClient();
    const store = createS3CompatiblePlatformBlobStore({
      client,
      config: { bucket: "platform-blobs" },
      namespace: "tenant-stream"
    });
    assert.ok(store.writeStream);
    const content = Buffer.concat([Buffer.alloc(4096, 0x78), Buffer.from("stream-tail")]);

    const stored = await store.writeStream({
      collection: "large-objects",
      content: asyncIterableBody(content),
      mediaType: "application/octet-stream"
    });

    assert.equal(stored.sizeBytes, content.byteLength);
    assert.equal(stored.sha256, createHash("sha256").update(content).digest("hex"));
    assert.deepEqual(await store.read(stored.blobRef), content);
    assert.equal(stored.metadata.blobFormat, "platform-chunk-manifest-v3");
    assert.equal(client.puts.length, 2);
    assert.match(String(client.puts[0]?.Key), /\.platform-chunks\/tenant-stream\//);
    assert.equal(client.puts[1]?.Key, stored.metadata.key);
    assert.equal(client.objects.size, 2);
    assert.equal(await store.delete(stored.blobRef), true);
    assert.equal(client.objects.size, 0);
    assert.equal(await store.delete(stored.blobRef), false);
  });

  it("keeps S3-compatible large-object memory bounded to fixed chunks", async () => {
    const client = new FakeS3BlobClient();
    const store = createS3CompatiblePlatformBlobStore({
      client,
      config: { bucket: "platform-blobs" },
      namespace: "tenant-large-stream"
    });
    const tail = Buffer.from("bounded-tail");
    async function* content() {
      const unit = Buffer.alloc(1024 * 1024, 0x4a);
      for (let index = 0; index < PLATFORM_OBJECT_BLOB_CHUNK_BYTES / unit.byteLength; index += 1) yield unit;
      yield tail;
    }

    const stored = await store.writeStream!({ collection: "large-objects", content: content() });

    assert.equal(stored.sizeBytes, PLATFORM_OBJECT_BLOB_CHUNK_BYTES + tail.byteLength);
    assert.equal(stored.metadata.chunkCount, 2);
    assert.equal(client.puts.filter((put) => String(put.Key).includes(".platform-chunks/")).length, 2);
    assert.equal(client.puts.at(-1)?.Key, stored.metadata.key);
    assert.equal((await collectBlobStream(store.stream(stored.blobRef))).byteLength, stored.sizeBytes);
  });

  it("eagerly removes unpublished chunks when a streaming producer fails", async () => {
    const client = new FakeS3BlobClient();
    const store = createS3CompatiblePlatformBlobStore({
      client,
      config: { bucket: "platform-blobs" },
      namespace: "tenant-failed-stream"
    });
    async function* content() {
      yield Buffer.alloc(PLATFORM_OBJECT_BLOB_CHUNK_BYTES, 0x5a);
      throw new Error("injected producer failure");
    }

    await assert.rejects(
      () => store.writeStream!({ collection: "large-objects", content: content() }),
      /injected producer failure/
    );

    assert.equal(client.puts.filter((put) => String(put.Key).includes(".platform-chunks/")).length, 1);
    assert.equal(client.objects.size, 0);
    assert.equal(client.objectMetadata.size, 0);
  });

  it("collects only unreferenced chunks from closed storage epochs", async () => {
    const client = new FakeS3BlobClient();
    const store = createS3CompatiblePlatformBlobStore({
      client,
      config: { bucket: "platform-blobs" },
      namespace: "tenant-gc"
    });
    const referencedBody = Buffer.from("referenced-old-chunk");
    const referencedSha = createHash("sha256").update(referencedBody).digest("hex");
    const orphanBody = Buffer.from("orphan-old-chunk");
    const orphanSha = createHash("sha256").update(orphanBody).digest("hex");
    const epoch = "20260817";
    const referencedWriterId = "writer-referenced";
    const orphanWriterId = "writer-orphan";
    const referencedChunkKey = `platform-blobs/.platform-chunks/tenant-gc/${epoch}/${referencedWriterId}/${referencedSha.slice(0, 2)}/${referencedSha.slice(2, 4)}/${referencedSha}`;
    const orphanChunkKey = `platform-blobs/.platform-chunks/tenant-gc/${epoch}/${orphanWriterId}/${orphanSha.slice(0, 2)}/${orphanSha.slice(2, 4)}/${orphanSha}`;
    const manifest = Buffer.from(JSON.stringify({
      version: 3,
      format: "platform-chunk-manifest-v3",
      sha256: referencedSha,
      sizeBytes: referencedBody.byteLength,
      chunkSizeBytes: PLATFORM_OBJECT_BLOB_CHUNK_BYTES,
      writerId: referencedWriterId,
      chunks: [{ epoch, sha256: referencedSha, sizeBytes: referencedBody.byteLength }]
    }));
    const manifestKey = `platform-blobs/tenant-gc/large-objects/${referencedSha.slice(0, 2)}/${referencedSha.slice(2, 4)}/${referencedSha}`;
    for (const [key, body] of [[referencedChunkKey, referencedBody], [orphanChunkKey, orphanBody], [manifestKey, manifest]] as const) {
      client.objects.set(key, body);
      client.objectModified.set(key, new Date("2026-08-17T00:00:00.000Z"));
    }
    client.objectMetadata.set(manifestKey, {
      blobFormat: "platform-chunk-manifest-v3",
      sha256: referencedSha,
      sizeBytes: String(referencedBody.byteLength)
    });

    const result = await store.collectGarbage!({
      minimumAgeMs: 24 * 60 * 60 * 1000,
      now: new Date("2026-08-20T00:00:00.000Z")
    });

    assert.equal(result.deletedChunks, 1);
    assert.equal(result.referencedChunks, 1);
    assert.equal(client.objects.has(referencedChunkKey), true);
    assert.equal(client.objects.has(orphanChunkKey), false);
    assert.deepEqual(await store.read(`s3://platform-blobs/tenant-gc/large-objects/${referencedSha}`), referencedBody);
  });

  it("stores content-addressed blobs with an OSS-compatible reference scheme", async () => {
    const client = new FakeS3BlobClient();
    const store = createS3CompatiblePlatformBlobStore({
      backend: "oss",
      client,
      config: {
        bucket: "platform-blobs",
        prefix: "foundry/blobs"
      },
      namespace: "tenant-a"
    });
    const content = Buffer.from("oss compatible backend");
    const sha256 = createHash("sha256").update(content).digest("hex");
    const stored = await store.write({
      collection: "project-resource-files",
      content
    });

    assert.equal(stored.backend, "oss");
    assert.equal(stored.blobRef, `oss://platform-blobs/tenant-a/project-resource-files/${sha256}`);
    assert.equal((await store.read(stored.blobRef)).toString("utf8"), "oss compatible backend");
    await assert.rejects(
      () => store.read(`s3://platform-blobs/tenant-a/project-resource-files/${sha256}`),
      /invalid platform blob reference/
    );
  });

  it("lists S3-compatible blobs across pages and ignores malformed keys", async () => {
    const client = new FakeS3BlobClient({ pageSize: 1 });
    const store = createS3CompatiblePlatformBlobStore({
      client,
      config: {
        bucket: "platform-blobs",
        prefix: "foundry/blobs"
      },
      namespace: "tenant-a"
    });
    const first = await store.write({
      collection: "project-resource-files",
      content: Buffer.from("first")
    });
    const second = await store.write({
      collection: "project-resource-files",
      content: Buffer.from("second")
    });
    client.objects.set(
      "platform-blobs/foundry/blobs/tenant-a/project-resource-files/not-a-digest",
      Buffer.from("bad")
    );
    client.objects.set(
      "platform-blobs/foundry/blobs/other-tenant/project-resource-files/aa/bb/" + "a".repeat(64),
      Buffer.from("other")
    );

    assert.deepEqual(
      (await store.list({ collection: "project-resource-files" })).map((blob) => blob.blobRef),
      [first.blobRef, second.blobRef].sort()
    );
    assert.ok(client.listCalls.length > 1);
    assert.ok(store.listPage);
    const page = await store.listPage({ collection: "project-resource-files", limit: 1 });
    assert.equal(page.blobs.length <= 1, true);
    assert.equal(client.listCalls.at(-1)?.MaxKeys, 1);
  });

  it("fails closed when object list pagination does not advance", async () => {
    const store = createS3CompatiblePlatformBlobStore({
      client: {
        send: async () => ({
          Contents: [],
          IsTruncated: true,
          NextContinuationToken: undefined
        })
      },
      config: { bucket: "platform-blobs" },
      namespace: "tenant-a"
    });

    await assert.rejects(
      () => store.list({ collection: "project-resource-files" }),
      /pagination cursor did not advance/
    );
  });

  it("detects corrupted S3-compatible content-addressed blobs on read and stream", async () => {
    const client = new FakeS3BlobClient();
    const store = createS3CompatiblePlatformBlobStore({
      client,
      config: {
        bucket: "platform-blobs",
        prefix: "foundry/blobs"
      },
      namespace: "tenant-a"
    });
    const stored = await store.write({
      collection: "project-resource-files",
      content: Buffer.from("original object content")
    });
    client.objects.set(`platform-blobs/${stored.metadata.key}`, Buffer.from("corrupted object content"));

    await assert.rejects(
      () => store.read(stored.blobRef),
      /platform blob digest mismatch/
    );
    await assert.rejects(
      () => collectBlobStream(store.stream(stored.blobRef)),
      /platform blob digest mismatch/
    );
  });

  it("refuses object-store bodies that can only materialize the complete object", async () => {
    const content = Buffer.from("must remain streamed");
    const sha256 = createHash("sha256").update(content).digest("hex");
    let transformed = false;
    const store = createS3CompatiblePlatformBlobStore({
      client: {
        send: async (command: any) => {
          const name = command.constructor.name;
          if (name === "HeadObjectCommand") return { ContentLength: content.byteLength };
          if (name === "GetObjectCommand") {
            return {
              Body: {
                transformToByteArray: async () => {
                  transformed = true;
                  return content;
                }
              }
            };
          }
          throw new Error(`unsupported test command ${name}`);
        }
      },
      config: { bucket: "platform-blobs" },
      namespace: "tenant-stream-only"
    });
    const blobRef = `s3://platform-blobs/tenant-stream-only/large-objects/${sha256}`;

    await assert.rejects(
      () => store.read(blobRef),
      /must be a byte buffer or async iterable stream/
    );
    assert.equal(transformed, false);
  });
});

async function collectBlobStream(stream: AsyncIterable<Buffer>): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

class FakeS3BlobClient {
  readonly objects = new Map<string, Buffer>();
  readonly objectMetadata = new Map<string, Record<string, string>>();
  readonly objectModified = new Map<string, Date>();
  readonly puts: Array<Record<string, any>> = [];
  readonly listCalls: Array<Record<string, any>> = [];

  constructor(private readonly options: { pageSize?: number } = {}) {}

  async send(command: any): Promise<any> {
    const input = command.input ?? {};
    const name = command.constructor.name;
    const key = `${input.Bucket}/${input.Key}`;
    if (name === "PutObjectCommand") {
      this.puts.push(input);
      this.objects.set(key, Buffer.isBuffer(input.Body)
        ? Buffer.from(input.Body)
        : await collectBlobStream(input.Body));
      this.objectMetadata.set(key, { ...(input.Metadata ?? {}) });
      return {};
    }
    if (name === "GetObjectCommand") {
      const body = this.objects.get(key);
      if (!body) throw s3NotFound();
      return { Body: asyncIterableBody(body), Metadata: this.objectMetadata.get(key) };
    }
    if (name === "HeadObjectCommand") {
      const body = this.objects.get(key);
      if (!body) throw s3NotFound();
      return { ContentLength: body.length, Metadata: this.objectMetadata.get(key) };
    }
    if (name === "DeleteObjectCommand") {
      this.objects.delete(key);
      this.objectMetadata.delete(key);
      this.objectModified.delete(key);
      return {};
    }
    if (name === "ListObjectsV2Command") {
      this.listCalls.push(input);
      const contents = [...this.objects.entries()]
        .filter(([objectKey]) => objectKey.startsWith(`${input.Bucket}/${input.Prefix ?? ""}`))
        .map(([objectKey, body]) => ({
          Key: objectKey.slice(`${input.Bucket}/`.length),
          Size: body.length,
          LastModified: this.objectModified.get(objectKey)
        }));
      const start = input.ContinuationToken ? Number(input.ContinuationToken) : 0;
      const pageSize = this.options.pageSize ?? contents.length;
      const page = contents.slice(start, start + pageSize);
      const next = start + pageSize;
      return {
        Contents: page,
        IsTruncated: next < contents.length,
        NextContinuationToken: next < contents.length ? String(next) : undefined
      };
    }
    throw new Error(`unsupported fake S3 command ${name}`);
  }
}

async function* asyncIterableBody(body: Buffer): AsyncIterable<Buffer> {
  yield body.slice(0, 2);
  yield body.slice(2);
}

function s3NotFound(): Error {
  const error = new Error("NoSuchKey") as Error & { $metadata: { httpStatusCode: number }; name: string };
  error.name = "NoSuchKey";
  error.$metadata = { httpStatusCode: 404 };
  return error;
}
