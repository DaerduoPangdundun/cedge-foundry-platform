import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { HeadObjectCommand } from "@aws-sdk/client-s3";
import {
  createPlatformBlobStore,
  PLATFORM_BLOB_BUFFER_MAX_BYTES
} from "../../apps/api/src/core/persistence/platform_blob_store.js";
import type {
  PlatformObjectBlobStoreConfig
} from "../../apps/api/src/core/persistence/platform_storage.js";
import { createBoundedPlatformS3Client } from "../../apps/api/src/core/persistence/platform_s3_client.js";
import {
  foundryRuntimeId,
  platformBlobBackendConfig,
  platformBlobObjectStoreConfig
} from "../../apps/api/src/core/runtime/runtime_env.js";

const REQUIRE_CONFIG = process.argv.includes("--require-config");

async function main() {
  const payloadBytes = harnessPayloadBytes();
  const payloadSeed = Buffer.from(`foundry-platform object-store harness ${randomUUID()}\n`, "utf8");
  const payloadSha256 = await streamSha256(makePayloadStream(payloadBytes, payloadSeed));
  const backend = platformBlobBackendConfig();
  const objectStore = platformBlobObjectStoreConfig(backend);
  if (backend === "local-fs" || !objectStore?.bucket) {
    const result = {
      ok: true,
      kind: "storage_object_store_harness",
      skipped: true,
      backend,
      reason: backend === "local-fs"
        ? "PLATFORM_BLOB_BACKEND is local-fs"
        : `PLATFORM_BLOB_${backend.toUpperCase()}_BUCKET is not configured`,
      payloadBytes
    };
    if (REQUIRE_CONFIG) {
      console.error(JSON.stringify({
        ...result,
        ok: false
      }, null, 2));
      process.exitCode = 1;
      return;
    }
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  const namespace = foundryRuntimeId();
  const collection = `object-store-harness-${randomUUID()}`;
  const store = createPlatformBlobStore(process.cwd(), {
    blobBackend: backend,
    blobObjectStore: objectStore,
    namespace
  });
  assert.ok(store.writeStream, "configured platform blob store must support bounded-memory streaming writes");
  const written = await timed(() => store.writeStream!({
    collection,
    content: makePayloadStream(payloadBytes, payloadSeed),
    fileName: "object-store-harness.txt",
    mediaType: "text/plain",
    metadata: {
      harness: "storage_object_store_harness"
    }
  }));
  const stored = written.value;
  assert.equal(stored.backend, backend);
  assert.equal(stored.sha256, payloadSha256);
  assert.equal(stored.sizeBytes, payloadBytes);
  const head = await timed(() => readObjectMetadata(objectStore, String(stored.metadata.key)));
  const objectMetadata = assertObjectMetadata(head.value, {
    sha256: payloadSha256,
    sizeBytes: payloadBytes,
    storageArea: "blobs",
    harness: "storage_object_store_harness"
  });

  const read = payloadBytes <= PLATFORM_BLOB_BUFFER_MAX_BYTES
    ? await timed(() => store.read(stored.blobRef))
    : undefined;
  if (read) assert.equal(createHash("sha256").update(read.value).digest("hex"), payloadSha256);
  const streamedResult = await timed(() => collectStream(store.stream(stored.blobRef)));
  const streamed = streamedResult.value;
  assert.equal(streamed.sha256, payloadSha256);
  const listedResult = await timed(() => store.list({ collection }));
  const listed = listedResult.value;
  assert.deepEqual(listed.map((item) => item.blobRef), [stored.blobRef]);
  const deleted = await timed(() => store.delete(stored.blobRef));
  assert.equal(deleted.value, true);
  const secondDelete = await timed(() => store.delete(stored.blobRef));
  assert.equal(secondDelete.value, false);
  const finalList = await timed(() => store.list({ collection }));
  assert.deepEqual(finalList.value, []);

  console.log(JSON.stringify({
    ok: true,
    kind: "storage_object_store_harness",
    skipped: false,
    backend,
    namespace,
    bucket: objectStore.bucket,
    endpointConfigured: Boolean(objectStore.endpoint),
    prefix: objectStore.prefix ?? "",
    blob: {
      blobRef: stored.blobRef,
      collection,
      key: stored.metadata.key,
      objectMetadata,
      sha256: stored.sha256,
      sizeBytes: stored.sizeBytes
    },
    readback: {
      bufferedReadSkipped: !read,
      downloadedBytes: read?.value.byteLength ?? 0,
      streamedBytes: streamed.bytes,
      streamedChunks: streamed.chunks,
      sha256: streamed.sha256
    },
    payload: {
      bytes: payloadBytes
    },
    timings: {
      writeMs: written.ms,
      headObjectMs: head.ms,
      readMs: read?.ms ?? null,
      streamMs: streamedResult.ms,
      listMs: listedResult.ms,
      deleteMs: deleted.ms,
      secondDeleteMs: secondDelete.ms,
      finalListMs: finalList.ms,
      writeBytesPerSecond: bytesPerSecond(payloadBytes, written.ms),
      readBytesPerSecond: read ? bytesPerSecond(read.value.byteLength, read.ms) : null,
      streamBytesPerSecond: bytesPerSecond(streamed.bytes, streamedResult.ms)
    },
    cleanup: {
      deleted: true,
      secondDeleteDeleted: false,
      remainingBlobs: 0
    }
  }, null, 2));
}

async function timed<T>(task: () => Promise<T>): Promise<{ ms: number; value: T }> {
  const start = performance.now();
  const value = await task();
  return {
    ms: Number((performance.now() - start).toFixed(3)),
    value
  };
}

function bytesPerSecond(bytes: number, ms: number): number {
  return ms <= 0 ? bytes : Math.round(bytes / (ms / 1000));
}

async function readObjectMetadata(
  config: PlatformObjectBlobStoreConfig,
  key: string
): Promise<Record<string, string>> {
  const client = createBoundedPlatformS3Client({
    endpoint: config.endpoint,
    forcePathStyle: config.forcePathStyle,
    region: config.region ?? "us-east-1",
    connectionTimeoutMs: config.connectionTimeoutMs,
    requestTimeoutMs: config.requestTimeoutMs,
    socketTimeoutMs: config.socketTimeoutMs,
    maxAttempts: config.maxAttempts,
    maxSockets: config.maxSockets,
    ...(config.accessKeyId && config.secretAccessKey
      ? { credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey } }
      : {})
  });
  try {
    const response = await client.send(new HeadObjectCommand({
      Bucket: config.bucket,
      Key: key
    }));
    return response.Metadata ?? {};
  } finally {
    client.destroy();
  }
}

function assertObjectMetadata(
  metadata: Record<string, string>,
  expected: { sha256: string; sizeBytes: number; storageArea: string; harness?: string }
): Record<string, string> {
  assert.equal(objectMetadataValue(metadata, "sha256"), expected.sha256);
  assert.equal(objectMetadataValue(metadata, "sizeBytes"), String(expected.sizeBytes));
  assert.equal(objectMetadataValue(metadata, "storageArea"), expected.storageArea);
  if (expected.harness) {
    assert.equal(objectMetadataValue(metadata, "harness"), expected.harness);
  }
  return {
    ...(expected.harness ? { harness: objectMetadataValue(metadata, "harness") } : {}),
    sha256: objectMetadataValue(metadata, "sha256") ?? "",
    sizeBytes: objectMetadataValue(metadata, "sizeBytes") ?? "",
    storageArea: objectMetadataValue(metadata, "storageArea") ?? ""
  };
}

function objectMetadataValue(metadata: Record<string, string>, key: string): string | undefined {
  return metadata[key] ?? metadata[key.toLowerCase()];
}

function harnessPayloadBytes(): number {
  const configured = Number(process.env.PLATFORM_STORAGE_OBJECT_STORE_HARNESS_BYTES);
  if (!Number.isFinite(configured) || configured <= 0) return 1024 * 1024;
  const max = Number(process.env.PLATFORM_STORAGE_OBJECT_STORE_HARNESS_MAX_BYTES);
  const maxBytes = Number.isFinite(max) && max > 0 ? max : 64 * 1024 * 1024;
  if (configured > maxBytes) {
    throw new Error(`PLATFORM_STORAGE_OBJECT_STORE_HARNESS_BYTES must be <= ${maxBytes}`);
  }
  return Math.floor(configured);
}

async function* makePayloadStream(bytes: number, seed: Buffer): AsyncIterable<Buffer> {
  const maxChunkBytes = 1024 * 1024;
  let remaining = bytes;
  let seedOffset = 0;
  while (remaining > 0) {
    const chunk = Buffer.allocUnsafe(Math.min(maxChunkBytes, remaining));
    let offset = 0;
    while (offset < chunk.byteLength) {
      const copied = seed.copy(chunk, offset, seedOffset);
      offset += copied;
      seedOffset = (seedOffset + copied) % seed.byteLength;
    }
    remaining -= chunk.byteLength;
    yield chunk;
  }
}

async function streamSha256(stream: AsyncIterable<Uint8Array>): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of stream) hash.update(chunk);
  return hash.digest("hex");
}

async function collectStream(stream: AsyncIterable<Buffer>): Promise<{ bytes: number; chunks: number; sha256: string }> {
  const hash = createHash("sha256");
  let bytes = 0;
  let chunks = 0;
  for await (const chunk of stream) {
    hash.update(chunk);
    bytes += chunk.byteLength;
    chunks += 1;
  }
  return {
    bytes,
    chunks,
    sha256: hash.digest("hex")
  };
}

main().catch((error: unknown) => {
  console.error(JSON.stringify({
    ok: false,
    kind: "storage_object_store_harness",
    error: error instanceof Error ? error.message : String(error)
  }, null, 2));
  process.exitCode = 1;
});
