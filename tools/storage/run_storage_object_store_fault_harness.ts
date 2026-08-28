import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { ListObjectsV2Command, type S3Client } from "@aws-sdk/client-s3";
import {
  createPlatformBlobStore,
  PLATFORM_OBJECT_BLOB_CHUNK_BYTES
} from "../../apps/api/src/core/persistence/platform_blob_store.js";
import { createBoundedPlatformS3Client } from "../../apps/api/src/core/persistence/platform_s3_client.js";
import {
  foundryRuntimeId,
  platformBlobBackendConfig,
  platformBlobObjectStoreConfig
} from "../../apps/api/src/core/runtime/runtime_env.js";

const ALLOW_EMPTY_BUCKET_FAULT = process.env.PLATFORM_STORAGE_OBJECT_STORE_FAULT_HARNESS === "1";

async function main(): Promise<void> {
  assert.equal(ALLOW_EMPTY_BUCKET_FAULT, true, "fault harness requires an explicitly disposable empty bucket");
  const backend = platformBlobBackendConfig();
  const config = platformBlobObjectStoreConfig(backend);
  assert.ok(backend !== "local-fs" && config?.bucket, "fault harness requires an object-store backend");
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
    const before = await listKeys(client, config.bucket);
    assert.deepEqual(before, [], "fault harness refuses a non-empty bucket");
    const store = createPlatformBlobStore(process.cwd(), {
      blobBackend: backend,
      blobObjectStore: config,
      namespace: foundryRuntimeId()
    });
    assert.ok(store.writeStream);
    const injectedFailure = `injected-object-store-producer-failure-${randomUUID()}`;
    async function* failedContent(): AsyncIterable<Buffer> {
      yield Buffer.alloc(PLATFORM_OBJECT_BLOB_CHUNK_BYTES, 0x6b);
      throw new Error(injectedFailure);
    }

    const startedAt = performance.now();
    await assert.rejects(
      () => store.writeStream!({
        collection: `fault-harness-${randomUUID()}`,
        content: failedContent(),
        mediaType: "application/octet-stream"
      }),
      new RegExp(injectedFailure)
    );
    const after = await listKeys(client, config.bucket);
    assert.deepEqual(after, [], "failed stream left unpublished object-store chunks");
    console.log(JSON.stringify({
      ok: true,
      kind: "storage_object_store_fault_harness",
      backend,
      bucket: config.bucket,
      injectedAfterBytes: PLATFORM_OBJECT_BLOB_CHUNK_BYTES,
      elapsedMs: Number((performance.now() - startedAt).toFixed(3)),
      beforeKeyCount: before.length,
      afterKeyCount: after.length,
      unpublishedChunksRemoved: true
    }, null, 2));
  } finally {
    client.destroy();
  }
}

async function listKeys(client: S3Client, bucket: string): Promise<string[]> {
  const result = await client.send(new ListObjectsV2Command({ Bucket: bucket, MaxKeys: 10 }));
  if (result.IsTruncated) throw new Error("fault harness bucket listing exceeded the empty-bucket safety bound");
  return (result.Contents ?? []).map((entry) => entry.Key).filter((key): key is string => Boolean(key));
}

main().catch((error: unknown) => {
  console.error(JSON.stringify({
    ok: false,
    kind: "storage_object_store_fault_harness",
    error: error instanceof Error ? error.message : String(error)
  }, null, 2));
  process.exitCode = 1;
});
