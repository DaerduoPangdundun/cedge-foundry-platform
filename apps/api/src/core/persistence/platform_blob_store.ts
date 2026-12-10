import { createHash, randomUUID } from "node:crypto";
import type { Stats } from "node:fs";
import { copyFile, link, lstat, mkdir, mkdtemp, open, readdir, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, sep } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand
} from "@aws-sdk/client-s3";
import {
  platformStorageDir,
  type PlatformBlobBackend,
  type PlatformObjectBlobStoreConfig,
  type PlatformStorageOptions
} from "./platform_storage.js";
import { createBoundedPlatformS3Client } from "./platform_s3_client.js";

export const PLATFORM_BLOB_STORAGE_AREA = "blobs";
export const PLATFORM_BLOB_REF_SCHEME = "local://platform-blobs";
export const PLATFORM_S3_BLOB_REF_SCHEME = "s3://platform-blobs";
export const PLATFORM_OSS_BLOB_REF_SCHEME = "oss://platform-blobs";
export const PLATFORM_BLOB_BUFFER_MAX_BYTES = 64 * 1024 * 1024;
export const PLATFORM_BLOB_LIST_PAGE_MAX = 1000;
export const PLATFORM_BLOB_LIST_ALL_MAX = 10_000;
export const PLATFORM_BLOB_DIRECTORY_MAX_ENTRIES = 4096;
export const PLATFORM_OBJECT_BLOB_CHUNK_BYTES = 16 * 1024 * 1024;
export const PLATFORM_OBJECT_BLOB_MANIFEST_MAX_BYTES = 8 * 1024 * 1024;
export const PLATFORM_OBJECT_BLOB_MANIFEST_VERSION = 3;
export const PLATFORM_OBJECT_BLOB_MAX_CHUNKS = 65_536;

const SAFE_SEGMENT_RE = /^[A-Za-z0-9_.-]+$/;
const SHA256_RE = /^[a-f0-9]{64}$/;
const DEFAULT_BLOB_NAMESPACE = "default";
const DEFAULT_BLOB_COLLECTION = "general";
const LOCAL_BLOB_RENAME_ATTEMPT_DELAYS_MS = [0, 10, 20, 40, 80, 160, 320] as const;
const OBJECT_BLOB_CHUNK_MANIFEST_FORMAT = "platform-chunk-manifest-v3";
const DEFAULT_OBJECT_BLOB_GC_MINIMUM_AGE_MS = 48 * 60 * 60 * 1000;
const DEFAULT_OBJECT_BLOB_GC_MAX_DELETES = 1000;
const PLATFORM_OBJECT_BLOB_GC_MAX_SCAN = 1_000_000;

interface PlatformObjectBlobChunkManifest {
  version: typeof PLATFORM_OBJECT_BLOB_MANIFEST_VERSION;
  format: typeof OBJECT_BLOB_CHUNK_MANIFEST_FORMAT;
  sha256: string;
  sizeBytes: number;
  chunkSizeBytes: number;
  writerId: string;
  chunks: Array<{ epoch: string; sha256: string; sizeBytes: number }>;
}

export interface PlatformBlobWriteInput {
  collection?: string;
  content: Buffer;
  fileName?: string;
  mediaType?: string;
  metadata?: Record<string, unknown>;
}

export interface PlatformBlobStreamWriteInput extends Omit<PlatformBlobWriteInput, "content"> {
  content: AsyncIterable<Uint8Array>;
  /** Runs after the stream is fully hashed, but before its atomically visible blob manifest is published. */
  validateBeforePublish?: (evidence: { sha256: string; sizeBytes: number }) => void | Promise<void>;
}

export interface PlatformBlobReference {
  backend: PlatformBlobBackend;
  blobRef: string;
  metadata: Record<string, unknown>;
  sha256: string;
  sizeBytes: number;
}

export interface PlatformBlobListOptions {
  collection?: string;
}

export interface PlatformBlobListPageOptions extends PlatformBlobListOptions {
  cursor?: string;
  limit?: number;
}

export interface PlatformBlobListItem {
  blobRef: string;
  collection: string;
  sha256: string;
  sizeBytes: number;
  /** Storage-provided age evidence used by bounded retention jobs. */
  createdAt?: string;
}

export interface PlatformBlobListPage {
  blobs: PlatformBlobListItem[];
  nextCursor?: string;
}

export interface PlatformBlobGarbageCollectionOptions {
  /** Chunks younger than this grace period are never collected. Defaults to 48 hours. */
  minimumAgeMs?: number;
  /** Maximum orphan chunks deleted in one bounded sweep. Defaults to 1000. */
  maxDeletes?: number;
  /** Deterministic maintenance clock for tests and scheduled jobs. */
  now?: Date;
}

export interface PlatformBlobGarbageCollectionResult {
  deletedChunks: number;
  referencedChunks: number;
  retainedChunks: number;
  scannedChunks: number;
  scannedManifests: number;
  truncated: boolean;
}

export interface PlatformBlobStore {
  collectGarbage?(options?: PlatformBlobGarbageCollectionOptions): Promise<PlatformBlobGarbageCollectionResult>;
  delete(blobRef: string): Promise<boolean>;
  list(options?: PlatformBlobListOptions): Promise<PlatformBlobListItem[]>;
  listPage?(options?: PlatformBlobListPageOptions): Promise<PlatformBlobListPage>;
  read(blobRef: string): Promise<Buffer>;
  stream(blobRef: string): AsyncIterable<Buffer>;
  write(input: PlatformBlobWriteInput): Promise<PlatformBlobReference>;
  /** Hashes a bounded-memory stream before atomically publishing its content-addressed blob. */
  writeStream?(input: PlatformBlobStreamWriteInput): Promise<PlatformBlobReference>;
}

export interface PlatformBlobStoreOptions extends PlatformStorageOptions {
  blobBackend?: PlatformBlobBackend;
}

export interface PlatformS3BlobStoreOptions {
  backend?: Extract<PlatformBlobBackend, "s3" | "oss">;
  client?: PlatformS3BlobClient;
  config: PlatformObjectBlobStoreConfig;
  namespace?: string;
}

export interface PlatformS3BlobClient {
  send(command: unknown): Promise<any>;
}

export function createPlatformBlobStore(
  appRoot: string,
  storage: PlatformBlobStoreOptions = {}
): PlatformBlobStore {
  const backend = storage.blobBackend ?? "local-fs";
  if (backend === "local-fs") {
    return createLocalPlatformBlobStore(appRoot, storage);
  }
  if (backend === "s3" || backend === "oss") {
    if (!storage.blobObjectStore?.bucket) {
      throw new Error(`platform blob backend ${backend} requires a configured bucket`);
    }
    return createS3CompatiblePlatformBlobStore({
      backend,
      config: storage.blobObjectStore,
      namespace: storage.namespace
    });
  }
  throw new Error(`unsupported platform blob backend ${backend}`);
}

export function createLocalPlatformBlobStore(
  appRoot: string,
  storage: PlatformStorageOptions = {}
): PlatformBlobStore {
  const namespace = safeBlobSegment(storage.namespace ?? DEFAULT_BLOB_NAMESPACE, "namespace");
  const root = platformStorageDir(appRoot, PLATFORM_BLOB_STORAGE_AREA, { namespace });
  const listPage = async (options: PlatformBlobListPageOptions = {}): Promise<PlatformBlobListPage> => {
    const limit = boundedBlobListLimit(options.limit);
    const collectionFilter = options.collection
      ? safeBlobSegment(options.collection, "collection")
      : undefined;
    if (options.cursor) {
      const cursor = parseLocalPlatformBlobRef(options.cursor, namespace);
      if (collectionFilter && cursor.collection !== collectionFilter) {
        throw new Error("platform blob list cursor collection mismatch");
      }
    }
    const collections = collectionFilter
      ? [collectionFilter]
      : await listDirectoryNames(root);
    const rows: PlatformBlobListItem[] = [];
    outer:
    for (const collection of collections) {
      let collectionRoot: string;
      try {
        collectionRoot = await resolveConfinedLocalBlobDirectory(root, [collection], false);
      } catch (error) {
        if (isNotFoundError(error)) continue;
        throw error;
      }
      for (const first of await listDirectoryNames(collectionRoot)) {
        for (const second of await listDirectoryNames(join(collectionRoot, first))) {
          const leafRoot = join(collectionRoot, first, second);
          for (const fileName of await listDirectoryNames(leafRoot)) {
            const sha256 = fileName;
            if (!SHA256_RE.test(sha256) || sha256.slice(0, 2) !== first || sha256.slice(2, 4) !== second) continue;
            const blobRef = localPlatformBlobRef(namespace, collection, sha256);
            if (options.cursor && blobRef <= options.cursor) continue;
            const file = await stat(join(leafRoot, fileName));
            if (!file.isFile()) continue;
            const createdAt = fileCreatedAt(file);
            rows.push({
              blobRef,
              collection,
              sha256,
              sizeBytes: file.size,
              ...(createdAt ? { createdAt } : {})
            });
            if (rows.length > limit) break outer;
          }
        }
      }
    }
    rows.sort((left, right) => left.blobRef.localeCompare(right.blobRef));
    const hasMore = rows.length > limit;
    const blobs = hasMore ? rows.slice(0, limit) : rows;
    return {
      blobs,
      ...(hasMore ? { nextCursor: blobs.at(-1)?.blobRef } : {})
    };
  };

  return {
    delete: async (blobRef) => {
      const parsed = parseLocalPlatformBlobRef(blobRef, namespace);
      let target: string;
      try {
        target = await resolveConfinedLocalBlobPath(root, parsed, false);
      } catch (error) {
        if (isNotFoundError(error)) return false;
        throw error;
      }
      await rm(target, { force: true });
      return true;
    },
    list: (options = {}) => collectBlobList(listPage, options),
    listPage,
    read: async (blobRef) => {
      const parsed = parseLocalPlatformBlobRef(blobRef, namespace);
      const content = await readBoundedLocalBlob(
        await resolveConfinedLocalBlobPath(root, parsed, false)
      );
      verifyBlobDigest(parsed.sha256, content);
      return content;
    },
    stream: async function* (blobRef) {
      const parsed = parseLocalPlatformBlobRef(blobRef, namespace);
      const target = await resolveConfinedLocalBlobPath(root, parsed, false);
      yield* verifiedLocalBlobStream(target, parsed.sha256);
    },
    write: async (input) => {
      const collection = safeBlobSegment(input.collection ?? DEFAULT_BLOB_COLLECTION, "collection");
      const sha256 = createHash("sha256").update(input.content).digest("hex");
      const target = await resolveConfinedLocalBlobPath(root, { collection, sha256 }, true);
      await writeBlobAtomically(target, sha256, input.content.byteLength,
        (temporary) => writeFile(temporary, input.content, { flag: "wx" }));
      const written = await stat(target);
      return {
        backend: "local-fs",
        blobRef: localPlatformBlobRef(namespace, collection, sha256),
        sha256,
        sizeBytes: written.size,
        metadata: {
          ...localBlobUserMetadata(input.metadata),
          backend: "local-fs",
          collection,
          digestAlgorithm: "sha256",
          sha256,
          sizeBytes: written.size,
          storageArea: PLATFORM_BLOB_STORAGE_AREA,
          ...(input.fileName ? { fileName: input.fileName } : {}),
          ...(input.mediaType ? { mediaType: input.mediaType } : {})
        }
      };
    },
    writeStream: async (input) => {
      const collection = safeBlobSegment(input.collection ?? DEFAULT_BLOB_COLLECTION, "collection");
      const spooled = await spoolPlatformBlobStream(input.content);
      try {
        await input.validateBeforePublish?.({ sha256: spooled.sha256, sizeBytes: spooled.sizeBytes });
        const target = await resolveConfinedLocalBlobPath(root, { collection, sha256: spooled.sha256 }, true);
        await writeBlobAtomically(target, spooled.sha256, spooled.sizeBytes,
          (temporary) => copyFile(spooled.path, temporary));
        return {
          backend: "local-fs",
          blobRef: localPlatformBlobRef(namespace, collection, spooled.sha256),
          sha256: spooled.sha256,
          sizeBytes: spooled.sizeBytes,
          metadata: {
            ...localBlobUserMetadata(input.metadata),
            backend: "local-fs",
            collection,
            digestAlgorithm: "sha256",
            sha256: spooled.sha256,
            sizeBytes: spooled.sizeBytes,
            storageArea: PLATFORM_BLOB_STORAGE_AREA,
            ...(input.fileName ? { fileName: input.fileName } : {}),
            ...(input.mediaType ? { mediaType: input.mediaType } : {})
          }
        };
      } finally {
        await spooled.cleanup();
      }
    }
  };
}

export function localPlatformBlobRef(namespace: string, collection: string, sha256: string): string {
  const safeNamespace = safeBlobSegment(namespace, "namespace");
  const safeCollection = safeBlobSegment(collection, "collection");
  if (!SHA256_RE.test(sha256)) throw new Error("invalid platform blob digest");
  return `${PLATFORM_BLOB_REF_SCHEME}/${safeNamespace}/${safeCollection}/${sha256}`;
}

export function createS3CompatiblePlatformBlobStore(options: PlatformS3BlobStoreOptions): PlatformBlobStore {
  const backend = options.backend ?? "s3";
  const namespace = safeBlobSegment(options.namespace ?? DEFAULT_BLOB_NAMESPACE, "namespace");
  const bucket = safeObjectStoreBucket(options.config.bucket);
  const keyPrefix = normalizeObjectStorePrefix(options.config.prefix);
  const client = options.client ?? createObjectBlobClient(backend, options.config);
  const streamBlob = async function* (blobRef: string): AsyncIterable<Buffer> {
    const parsed = parseObjectPlatformBlobRef(blobRef, namespace, backend);
    const key = objectBlobKey(keyPrefix, namespace, parsed.collection, parsed.sha256);
    const object = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    if (objectMetadataValue(object.Metadata, "blobFormat") === OBJECT_BLOB_CHUNK_MANIFEST_FORMAT) {
      const manifest = parseObjectBlobChunkManifest(
        await objectBodyToBuffer(object.Body, PLATFORM_OBJECT_BLOB_MANIFEST_MAX_BYTES),
        parsed.sha256
      );
      const digest = createHash("sha256");
      let sizeBytes = 0;
      for (const chunk of manifest.chunks) {
        const storedChunk = await client.send(new GetObjectCommand({
          Bucket: bucket,
          Key: objectBlobChunkKey(keyPrefix, namespace, chunk.epoch, manifest.writerId, chunk.sha256)
        }));
        let chunkBytes = 0;
        for await (const bytes of verifiedBlobStream(objectBodyToAsyncIterable(storedChunk.Body), chunk.sha256)) {
          chunkBytes += bytes.byteLength;
          sizeBytes += bytes.byteLength;
          if (chunkBytes > chunk.sizeBytes || sizeBytes > manifest.sizeBytes) {
            throw new Error("platform chunked blob exceeded its manifest size");
          }
          digest.update(bytes);
          yield bytes;
        }
        if (chunkBytes !== chunk.sizeBytes) throw new Error("platform chunked blob size does not match its manifest");
      }
      if (sizeBytes !== manifest.sizeBytes || digest.digest("hex") !== parsed.sha256) {
        throw new Error(`platform blob digest mismatch: expected ${parsed.sha256}`);
      }
      return;
    }
    yield* verifiedBlobStream(objectBodyToAsyncIterable(object.Body), parsed.sha256);
  };
  const listPage = async (listOptions: PlatformBlobListPageOptions = {}): Promise<PlatformBlobListPage> => {
    const collection = listOptions.collection ? safeBlobSegment(listOptions.collection, "collection") : undefined;
    const prefix = collection
      ? objectBlobKeyPrefix(keyPrefix, namespace, collection)
      : objectBlobNamespacePrefix(keyPrefix, namespace);
    const page = await client.send(new ListObjectsV2Command({
      Bucket: bucket,
      ContinuationToken: listOptions.cursor,
      MaxKeys: boundedBlobListLimit(listOptions.limit),
      Prefix: prefix
    }));
    const blobs: PlatformBlobListItem[] = [];
    for (const object of page.Contents ?? []) {
      const parsed = parseObjectBlobKey(object.Key ?? "", keyPrefix, namespace);
      if (!parsed) continue;
      if (collection && parsed.collection !== collection) continue;
      const head = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: object.Key }));
      const logicalSize = objectMetadataSafeInteger(head.Metadata, "sizeBytes") ?? object.Size ?? 0;
      const createdAt = isoDate(object.LastModified);
      blobs.push({
        blobRef: objectPlatformBlobRef(namespace, parsed.collection, parsed.sha256, backend),
        collection: parsed.collection,
        sha256: parsed.sha256,
        sizeBytes: logicalSize,
        ...(createdAt ? { createdAt } : {})
      });
    }
    return {
      blobs: blobs.sort((left, right) => left.blobRef.localeCompare(right.blobRef)),
      ...(page.IsTruncated
        ? { nextCursor: requiredBlobListNextCursor(page.NextContinuationToken, listOptions.cursor) }
        : {})
    };
  };

  return {
    collectGarbage: (garbageOptions = {}) => collectObjectBlobChunkGarbage({
      bucket,
      client,
      keyPrefix,
      namespace,
      options: garbageOptions
    }),
    delete: async (blobRef) => {
      const parsed = parseObjectPlatformBlobRef(blobRef, namespace, backend);
      const key = objectBlobKey(keyPrefix, namespace, parsed.collection, parsed.sha256);
      let manifest: PlatformObjectBlobChunkManifest | undefined;
      try {
        const head = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
        if (objectMetadataValue(head.Metadata, "blobFormat") === OBJECT_BLOB_CHUNK_MANIFEST_FORMAT) {
          const stored = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
          manifest = parseObjectBlobChunkManifest(
            await objectBodyToBuffer(stored.Body, PLATFORM_OBJECT_BLOB_MANIFEST_MAX_BYTES),
            parsed.sha256
          );
        }
      } catch (error) {
        if (isS3NotFoundError(error)) return false;
        throw error;
      }
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
      if (manifest) {
        const chunkKeys = new Set(manifest.chunks.map((chunk) =>
          objectBlobChunkKey(keyPrefix, namespace, chunk.epoch, manifest!.writerId, chunk.sha256)
        ));
        const failures: unknown[] = [];
        for (const chunkKey of chunkKeys) {
          try {
            await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: chunkKey }));
          } catch (error) {
            failures.push(error);
          }
        }
        if (failures.length) {
          throw new AggregateError(
            failures,
            `platform blob manifest was deleted but ${failures.length} exclusive chunk deletion(s) failed; run object Blob garbage collection`
          );
        }
      }
      return true;
    },
    list: (listOptions = {}) => collectBlobList(listPage, listOptions),
    listPage,
    read: async (blobRef) => {
      const parsed = parseObjectPlatformBlobRef(blobRef, namespace, backend);
      const head = await client.send(new HeadObjectCommand({
        Bucket: bucket,
        Key: objectBlobKey(keyPrefix, namespace, parsed.collection, parsed.sha256)
      }));
      const declaredSize = objectMetadataSafeInteger(head.Metadata, "sizeBytes") ?? head.ContentLength;
      if (declaredSize !== undefined
        && (!Number.isSafeInteger(declaredSize) || declaredSize < 0 || declaredSize > PLATFORM_BLOB_BUFFER_MAX_BYTES)) {
        throw new Error(`platform blob exceeds the ${PLATFORM_BLOB_BUFFER_MAX_BYTES}-byte buffered read limit`);
      }
      return objectBodyToBuffer(streamBlob(blobRef), PLATFORM_BLOB_BUFFER_MAX_BYTES);
    },
    stream: streamBlob,
    write: async (input) => {
      const collection = safeBlobSegment(input.collection ?? DEFAULT_BLOB_COLLECTION, "collection");
      const sha256 = createHash("sha256").update(input.content).digest("hex");
      const key = objectBlobKey(keyPrefix, namespace, collection, sha256);
      const metadata = objectStoreMetadata({
        collection,
        fileName: input.fileName,
        mediaType: input.mediaType,
        sha256,
        sizeBytes: input.content.length,
        userMetadata: input.metadata
      });
      await client.send(new PutObjectCommand({
        Body: input.content,
        Bucket: bucket,
        ContentLength: input.content.length,
        ContentType: input.mediaType,
        Key: key,
        Metadata: metadata
      }));
      return {
        backend,
        blobRef: objectPlatformBlobRef(namespace, collection, sha256, backend),
        sha256,
        sizeBytes: input.content.length,
        metadata: {
          backend,
          bucket,
          collection,
          digestAlgorithm: "sha256",
          key,
          sha256,
          sizeBytes: input.content.length,
          storageArea: PLATFORM_BLOB_STORAGE_AREA,
          ...(input.fileName ? { fileName: input.fileName } : {}),
          ...(input.mediaType ? { mediaType: input.mediaType } : {}),
          ...objectStoreUserMetadata(input.metadata)
        }
      };
    },
    writeStream: async (input) => {
      const collection = safeBlobSegment(input.collection ?? DEFAULT_BLOB_COLLECTION, "collection");
      const published = await publishChunkedObjectBlob({
        bucket,
        client,
        collection,
        content: input.content,
        fileName: input.fileName,
        keyPrefix,
        mediaType: input.mediaType,
        metadata: input.metadata,
        namespace,
        validateBeforePublish: input.validateBeforePublish
      });
      return {
        backend,
        blobRef: objectPlatformBlobRef(namespace, collection, published.sha256, backend),
        sha256: published.sha256,
        sizeBytes: published.sizeBytes,
        metadata: {
          backend,
          bucket,
          collection,
          digestAlgorithm: "sha256",
          key: published.key,
          sha256: published.sha256,
          sizeBytes: published.sizeBytes,
          storageArea: PLATFORM_BLOB_STORAGE_AREA,
          blobFormat: OBJECT_BLOB_CHUNK_MANIFEST_FORMAT,
          chunkCount: published.chunkCount,
          chunkSizeBytes: PLATFORM_OBJECT_BLOB_CHUNK_BYTES,
          ...(input.fileName ? { fileName: input.fileName } : {}),
          ...(input.mediaType ? { mediaType: input.mediaType } : {}),
          ...objectStoreUserMetadata(input.metadata)
        }
      };
    }
  };
}

function createObjectBlobClient(
  backend: Extract<PlatformBlobBackend, "s3" | "oss">,
  config: PlatformObjectBlobStoreConfig
): PlatformS3BlobClient {
  const region = config.region?.trim();
  const endpoint = config.endpoint?.trim();
  if (!region) {
    throw new Error(`platform blob backend ${backend} requires a configured region`);
  }
  if (backend === "oss" && !endpoint) {
    throw new Error("platform blob backend oss requires a configured endpoint");
  }
  if (Boolean(config.accessKeyId) !== Boolean(config.secretAccessKey)) {
    throw new Error(`platform blob backend ${backend} requires both access key id and secret access key`);
  }
  return createBoundedPlatformS3Client({
    endpoint,
    forcePathStyle: config.forcePathStyle,
    region,
    connectionTimeoutMs: config.connectionTimeoutMs,
    requestTimeoutMs: config.requestTimeoutMs,
    socketTimeoutMs: config.socketTimeoutMs,
    maxAttempts: config.maxAttempts,
    maxSockets: config.maxSockets,
    ...(config.accessKeyId && config.secretAccessKey
      ? { credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey } }
      : {})
  });
}

function parseLocalPlatformBlobRef(blobRef: string, expectedNamespace: string): { collection: string; sha256: string } {
  const match = /^local:\/\/platform-blobs\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/([a-f0-9]{64})$/.exec(blobRef);
  if (!match) throw new Error("invalid platform blob reference");
  const [, namespace, collection, sha256] = match;
  if (namespace !== expectedNamespace) throw new Error("platform blob namespace mismatch");
  return {
    collection: safeBlobSegment(collection, "collection"),
    sha256
  };
}

function localBlobPath(root: string, ref: { collection: string; sha256: string }): string {
  if (!SHA256_RE.test(ref.sha256)) throw new Error("invalid platform blob digest");
  return join(root, ref.collection, ref.sha256.slice(0, 2), ref.sha256.slice(2, 4), ref.sha256);
}

async function resolveConfinedLocalBlobPath(
  root: string,
  ref: { collection: string; sha256: string },
  createParents: boolean
): Promise<string> {
  if (!SHA256_RE.test(ref.sha256)) throw new Error("invalid platform blob digest");
  const parent = await resolveConfinedLocalBlobDirectory(
    root,
    [ref.collection, ref.sha256.slice(0, 2), ref.sha256.slice(2, 4)],
    createParents
  );
  const target = join(parent, ref.sha256);
  try {
    const info = await lstat(target);
    if (info.isSymbolicLink() || !info.isFile()) {
      throw new Error("platform blob target must be a real file");
    }
  } catch (error) {
    if (createParents && isNotFoundError(error)) return target;
    throw error;
  }
  return target;
}

async function resolveConfinedLocalBlobDirectory(
  root: string,
  components: string[],
  create: boolean
): Promise<string> {
  if (create) await mkdir(root, { recursive: true });
  const canonicalRoot = await realpath(root);
  let current = root;
  for (const component of components) {
    safeBlobSegment(component, "path segment");
    current = join(current, component);
    if (create) {
      try {
        await mkdir(current);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      }
    }
    const info = await lstat(current);
    if (!info.isDirectory() || info.isSymbolicLink()) {
      throw new Error("platform blob directory must be a real directory");
    }
  }
  const canonicalDirectory = await realpath(current);
  const pathFromRoot = relative(canonicalRoot, canonicalDirectory);
  const expectedPath = components.join(sep);
  if (pathFromRoot !== expectedPath || isAbsolute(pathFromRoot)) {
    throw new Error("platform blob directory escapes its configured root");
  }
  return canonicalDirectory;
}

function objectPlatformBlobRef(
  namespace: string,
  collection: string,
  sha256: string,
  backend: Extract<PlatformBlobBackend, "s3" | "oss">
): string {
  const safeNamespace = safeBlobSegment(namespace, "namespace");
  const safeCollection = safeBlobSegment(collection, "collection");
  if (!SHA256_RE.test(sha256)) throw new Error("invalid platform blob digest");
  const scheme = backend === "oss" ? PLATFORM_OSS_BLOB_REF_SCHEME : PLATFORM_S3_BLOB_REF_SCHEME;
  return `${scheme}/${safeNamespace}/${safeCollection}/${sha256}`;
}

function parseObjectPlatformBlobRef(
  blobRef: string,
  expectedNamespace: string,
  backend: Extract<PlatformBlobBackend, "s3" | "oss">
): { collection: string; sha256: string } {
  const scheme = backend === "oss" ? "oss" : "s3";
  const match = new RegExp(`^${scheme}:\\/\\/platform-blobs\\/([A-Za-z0-9_.-]+)\\/([A-Za-z0-9_.-]+)\\/([a-f0-9]{64})$`).exec(blobRef);
  if (!match) throw new Error("invalid platform blob reference");
  const [, namespace, collection, sha256] = match;
  if (namespace !== expectedNamespace) throw new Error("platform blob namespace mismatch");
  return {
    collection: safeBlobSegment(collection, "collection"),
    sha256
  };
}

function objectBlobNamespacePrefix(prefix: string, namespace: string): string {
  return `${prefix}${safeBlobSegment(namespace, "namespace")}/`;
}

function objectBlobKeyPrefix(prefix: string, namespace: string, collection: string): string {
  return `${objectBlobNamespacePrefix(prefix, namespace)}${safeBlobSegment(collection, "collection")}/`;
}

function objectBlobKey(prefix: string, namespace: string, collection: string, sha256: string): string {
  if (!SHA256_RE.test(sha256)) throw new Error("invalid platform blob digest");
  return `${objectBlobKeyPrefix(prefix, namespace, collection)}${sha256.slice(0, 2)}/${sha256.slice(2, 4)}/${sha256}`;
}

function objectBlobChunkKey(prefix: string, namespace: string, epoch: string, writerId: string, sha256: string): string {
  if (!/^\d{8}$/u.test(epoch)) throw new Error("invalid platform blob chunk epoch");
  const safeWriterId = safeBlobSegment(writerId, "chunk writer id");
  if (!SHA256_RE.test(sha256)) throw new Error("invalid platform blob chunk digest");
  return `${prefix}.platform-chunks/${safeBlobSegment(namespace, "namespace")}/${epoch}/${safeWriterId}/${sha256.slice(0, 2)}/${sha256.slice(2, 4)}/${sha256}`;
}

function objectBlobChunkEpoch(date: Date): string {
  return date.toISOString().slice(0, 10).replaceAll("-", "");
}

function parseObjectBlobChunkKey(
  key: string,
  prefix: string,
  namespace: string
): { epoch: string; writerId: string; sha256: string } | undefined {
  const root = `${prefix}.platform-chunks/${safeBlobSegment(namespace, "namespace")}/`;
  if (!key.startsWith(root)) return undefined;
  const [epoch, writerId, first, second, sha256, ...extra] = key.slice(root.length).split("/");
  if (extra.length || !/^\d{8}$/u.test(epoch ?? "") || !SAFE_SEGMENT_RE.test(writerId ?? "") || !SHA256_RE.test(sha256 ?? "")) return undefined;
  if (sha256!.slice(0, 2) !== first || sha256!.slice(2, 4) !== second) return undefined;
  return { epoch: epoch!, writerId: writerId!, sha256: sha256! };
}

async function collectObjectBlobChunkGarbage(input: {
  bucket: string;
  client: PlatformS3BlobClient;
  keyPrefix: string;
  namespace: string;
  options: PlatformBlobGarbageCollectionOptions;
}): Promise<PlatformBlobGarbageCollectionResult> {
  const now = input.options.now ?? new Date();
  if (!Number.isFinite(now.getTime())) throw new Error("platform blob garbage collection clock is invalid");
  const minimumAgeMs = input.options.minimumAgeMs ?? DEFAULT_OBJECT_BLOB_GC_MINIMUM_AGE_MS;
  const maxDeletes = input.options.maxDeletes ?? DEFAULT_OBJECT_BLOB_GC_MAX_DELETES;
  if (!Number.isSafeInteger(minimumAgeMs) || minimumAgeMs < 0) {
    throw new Error("platform blob garbage collection minimumAgeMs must be a non-negative safe integer");
  }
  if (!Number.isSafeInteger(maxDeletes) || maxDeletes <= 0 || maxDeletes > 100_000) {
    throw new Error("platform blob garbage collection maxDeletes must be between 1 and 100000");
  }

  const referenced = new Set<string>();
  let scannedManifests = 0;
  for await (const object of listAllObjectStoreEntries(
    input.client,
    input.bucket,
    objectBlobNamespacePrefix(input.keyPrefix, input.namespace)
  )) {
    const parsed = parseObjectBlobKey(object.Key ?? "", input.keyPrefix, input.namespace);
    if (!parsed) continue;
    scannedManifests += 1;
    if (scannedManifests > PLATFORM_OBJECT_BLOB_GC_MAX_SCAN) {
      throw new Error("platform blob garbage collection manifest scan limit exceeded before deletion");
    }
    const head = await input.client.send(new HeadObjectCommand({ Bucket: input.bucket, Key: object.Key }));
    if (objectMetadataValue(head.Metadata, "blobFormat") !== OBJECT_BLOB_CHUNK_MANIFEST_FORMAT) continue;
    const stored = await input.client.send(new GetObjectCommand({ Bucket: input.bucket, Key: object.Key }));
    const manifest = parseObjectBlobChunkManifest(
      await objectBodyToBuffer(stored.Body, PLATFORM_OBJECT_BLOB_MANIFEST_MAX_BYTES),
      parsed.sha256
    );
    for (const chunk of manifest.chunks) referenced.add(`${chunk.epoch}:${manifest.writerId}:${chunk.sha256}`);
  }

  const currentEpoch = objectBlobChunkEpoch(now);
  const cutoff = now.getTime() - minimumAgeMs;
  const candidates: string[] = [];
  let scannedChunks = 0;
  let retainedChunks = 0;
  for await (const object of listAllObjectStoreEntries(
    input.client,
    input.bucket,
    `${input.keyPrefix}.platform-chunks/${safeBlobSegment(input.namespace, "namespace")}/`
  )) {
    const parsed = parseObjectBlobChunkKey(object.Key ?? "", input.keyPrefix, input.namespace);
    if (!parsed) continue;
    scannedChunks += 1;
    if (scannedChunks > PLATFORM_OBJECT_BLOB_GC_MAX_SCAN) {
      throw new Error("platform blob garbage collection chunk scan limit exceeded before deletion");
    }
    const modified = object.LastModified instanceof Date
      ? object.LastModified.getTime()
      : typeof object.LastModified === "string" ? Date.parse(object.LastModified) : Number.NaN;
    if (referenced.has(`${parsed.epoch}:${parsed.writerId}:${parsed.sha256}`)
      || parsed.epoch >= currentEpoch
      || !Number.isFinite(modified)
      || modified > cutoff) {
      retainedChunks += 1;
      continue;
    }
    candidates.push(object.Key!);
  }

  const selected = candidates.slice(0, maxDeletes);
  for (const key of selected) {
    await input.client.send(new DeleteObjectCommand({ Bucket: input.bucket, Key: key }));
  }
  return {
    deletedChunks: selected.length,
    referencedChunks: referenced.size,
    retainedChunks,
    scannedChunks,
    scannedManifests,
    truncated: candidates.length > selected.length
  };
}

async function* listAllObjectStoreEntries(
  client: PlatformS3BlobClient,
  bucket: string,
  prefix: string
): AsyncGenerator<{ Key?: string; LastModified?: Date | string; Size?: number }> {
  let cursor: string | undefined;
  do {
    const page = await client.send(new ListObjectsV2Command({
      Bucket: bucket,
      ContinuationToken: cursor,
      MaxKeys: PLATFORM_BLOB_LIST_PAGE_MAX,
      Prefix: prefix
    }));
    for (const object of page.Contents ?? []) yield object;
    cursor = page.IsTruncated
      ? requiredBlobListNextCursor(page.NextContinuationToken, cursor)
      : undefined;
  } while (cursor);
}

async function publishChunkedObjectBlob(input: {
  bucket: string;
  client: PlatformS3BlobClient;
  collection: string;
  content: AsyncIterable<Uint8Array>;
  fileName?: string;
  keyPrefix: string;
  mediaType?: string;
  metadata?: Record<string, unknown>;
  namespace: string;
  validateBeforePublish?: PlatformBlobStreamWriteInput["validateBeforePublish"];
}): Promise<{ chunkCount: number; key: string; sha256: string; sizeBytes: number }> {
  const digest = createHash("sha256");
  const chunks: PlatformObjectBlobChunkManifest["chunks"] = [];
  const attemptedChunkKeys = new Set<string>();
  const chunkEpoch = objectBlobChunkEpoch(new Date());
  const writerId = randomUUID();
  let pending = Buffer.alloc(0);
  let pendingBytes = 0;
  let sizeBytes = 0;
  const uploadPending = async () => {
    if (!pendingBytes) return;
    if (chunks.length >= PLATFORM_OBJECT_BLOB_MAX_CHUNKS) {
      throw new Error(`platform chunked blob exceeds ${PLATFORM_OBJECT_BLOB_MAX_CHUNKS} chunks`);
    }
    const body = pending.subarray(0, pendingBytes);
    pending = Buffer.alloc(0);
    pendingBytes = 0;
    digest.update(body);
    sizeBytes += body.byteLength;
    const sha256 = createHash("sha256").update(body).digest("hex");
    const chunkKey = objectBlobChunkKey(input.keyPrefix, input.namespace, chunkEpoch, writerId, sha256);
    attemptedChunkKeys.add(chunkKey);
    await input.client.send(new PutObjectCommand({
      Body: body,
      Bucket: input.bucket,
      ContentLength: body.byteLength,
      Key: chunkKey,
      Metadata: {
        blobFormat: "platform-chunk-v3",
        digestAlgorithm: "sha256",
        sha256,
        sizeBytes: String(body.byteLength),
        storageArea: PLATFORM_BLOB_STORAGE_AREA
      }
    }));
    chunks.push({ epoch: chunkEpoch, sha256, sizeBytes: body.byteLength });
  };

  let sha256 = "";
  let body = Buffer.alloc(0);
  let key = "";
  try {
    for await (const bytes of input.content) {
      let offset = 0;
      while (offset < bytes.byteLength) {
        const take = Math.min(PLATFORM_OBJECT_BLOB_CHUNK_BYTES - pendingBytes, bytes.byteLength - offset);
        const requiredCapacity = pendingBytes + take;
        if (requiredCapacity > pending.byteLength) {
          const capacity = Math.min(PLATFORM_OBJECT_BLOB_CHUNK_BYTES, Math.max(requiredCapacity, pending.byteLength * 2));
          const expanded = Buffer.allocUnsafe(capacity);
          pending.copy(expanded, 0, 0, pendingBytes);
          pending = expanded;
        }
        // A producer can reuse its buffer as soon as it resumes.
        pending.set(bytes.subarray(offset, offset + take), pendingBytes);
        pendingBytes = requiredCapacity;
        offset += take;
        if (pendingBytes === PLATFORM_OBJECT_BLOB_CHUNK_BYTES) await uploadPending();
      }
    }
    await uploadPending();
    sha256 = digest.digest("hex");
    await input.validateBeforePublish?.({ sha256, sizeBytes });
    if (objectBlobChunkEpoch(new Date()) !== chunkEpoch) {
      throw new Error("platform chunked blob crossed a storage epoch before publication; retry the write");
    }
    const manifest: PlatformObjectBlobChunkManifest = {
      version: PLATFORM_OBJECT_BLOB_MANIFEST_VERSION,
      format: OBJECT_BLOB_CHUNK_MANIFEST_FORMAT,
      sha256,
      sizeBytes,
      chunkSizeBytes: PLATFORM_OBJECT_BLOB_CHUNK_BYTES,
      writerId,
      chunks
    };
    body = Buffer.from(JSON.stringify(manifest));
    if (body.byteLength > PLATFORM_OBJECT_BLOB_MANIFEST_MAX_BYTES) {
      throw new Error(`platform chunk manifest exceeds ${PLATFORM_OBJECT_BLOB_MANIFEST_MAX_BYTES} bytes`);
    }
    key = objectBlobKey(input.keyPrefix, input.namespace, input.collection, sha256);
  } catch (error) {
    await deleteUnpublishedObjectBlobChunks(input.client, input.bucket, [...attemptedChunkKeys]);
    throw error;
  }
  // Once manifest upload starts its outcome can be ambiguous. Never delete chunks
  // here; a potentially published manifest must remain readable and delayed GC
  // safely collects chunks only when no manifest references them.
  await input.client.send(new PutObjectCommand({
    Body: body,
    Bucket: input.bucket,
    ContentLength: body.byteLength,
    ContentType: "application/vnd.foundry.platform-blob-manifest+json",
    Key: key,
    Metadata: {
      ...objectStoreMetadata({
        collection: input.collection,
        fileName: input.fileName,
        mediaType: input.mediaType,
        sha256,
        sizeBytes,
        userMetadata: input.metadata
      }),
      blobFormat: OBJECT_BLOB_CHUNK_MANIFEST_FORMAT,
      chunkCount: String(chunks.length),
      chunkSizeBytes: String(PLATFORM_OBJECT_BLOB_CHUNK_BYTES)
    }
  }));
  return { chunkCount: chunks.length, key, sha256, sizeBytes };
}

async function deleteUnpublishedObjectBlobChunks(
  client: PlatformS3BlobClient,
  bucket: string,
  keys: string[]
): Promise<void> {
  const concurrency = 16;
  for (let offset = 0; offset < keys.length; offset += concurrency) {
    await Promise.all(keys.slice(offset, offset + concurrency).map(async (key) => {
      try {
        await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
      } catch {
        // Current-epoch retention and the bounded object-store GC remain the
        // fallback when an eager cleanup request itself cannot be confirmed.
      }
    }));
  }
}

function parseObjectBlobChunkManifest(body: Buffer, expectedSha256: string): PlatformObjectBlobChunkManifest {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body.toString("utf8"));
  } catch {
    throw new Error("platform chunk manifest is not valid JSON");
  }
  if (!isJsonRecord(parsed)
    || parsed.version !== PLATFORM_OBJECT_BLOB_MANIFEST_VERSION
    || parsed.format !== OBJECT_BLOB_CHUNK_MANIFEST_FORMAT
    || parsed.sha256 !== expectedSha256
    || !Number.isSafeInteger(parsed.sizeBytes)
    || parsed.sizeBytes < 0
    || parsed.chunkSizeBytes !== PLATFORM_OBJECT_BLOB_CHUNK_BYTES
    || typeof parsed.writerId !== "string"
    || !SAFE_SEGMENT_RE.test(parsed.writerId)
    || !Array.isArray(parsed.chunks)
    || parsed.chunks.length > PLATFORM_OBJECT_BLOB_MAX_CHUNKS) {
    throw new Error("platform chunk manifest is invalid");
  }
  const chunks: PlatformObjectBlobChunkManifest["chunks"] = [];
  let totalBytes = 0;
  for (const candidate of parsed.chunks) {
    if (!isJsonRecord(candidate)
      || typeof candidate.epoch !== "string"
      || !/^\d{8}$/u.test(candidate.epoch)
      || typeof candidate.sha256 !== "string"
      || !SHA256_RE.test(candidate.sha256)
      || !Number.isSafeInteger(candidate.sizeBytes)
      || candidate.sizeBytes <= 0
      || candidate.sizeBytes > PLATFORM_OBJECT_BLOB_CHUNK_BYTES) {
      throw new Error("platform chunk manifest contains an invalid chunk");
    }
    totalBytes += candidate.sizeBytes;
    if (!Number.isSafeInteger(totalBytes) || totalBytes > parsed.sizeBytes) {
      throw new Error("platform chunk manifest size is invalid");
    }
    chunks.push({ epoch: candidate.epoch, sha256: candidate.sha256, sizeBytes: candidate.sizeBytes });
  }
  if (totalBytes !== parsed.sizeBytes || (parsed.sizeBytes === 0 && chunks.length !== 0)) {
    throw new Error("platform chunk manifest size is invalid");
  }
  return {
    version: PLATFORM_OBJECT_BLOB_MANIFEST_VERSION,
    format: OBJECT_BLOB_CHUNK_MANIFEST_FORMAT,
    sha256: parsed.sha256,
    sizeBytes: parsed.sizeBytes,
    chunkSizeBytes: parsed.chunkSizeBytes,
    writerId: parsed.writerId,
    chunks
  };
}

function parseObjectBlobKey(
  key: string,
  prefix: string,
  namespace: string
): { collection: string; sha256: string } | undefined {
  const namespacePrefix = objectBlobNamespacePrefix(prefix, namespace);
  if (!key.startsWith(namespacePrefix)) return undefined;
  const tail = key.slice(namespacePrefix.length);
  const parts = tail.split("/");
  if (parts.length !== 4) return undefined;
  const [collection, first, second, sha256] = parts;
  if (!SAFE_SEGMENT_RE.test(collection)) return undefined;
  if (!SHA256_RE.test(sha256) || sha256.slice(0, 2) !== first || sha256.slice(2, 4) !== second) return undefined;
  return { collection, sha256 };
}

function safeBlobSegment(value: string, label: string): string {
  if (!SAFE_SEGMENT_RE.test(value) || value === "." || value === "..") {
    throw new Error(`invalid platform blob ${label}`);
  }
  return value;
}

function fileCreatedAt(file: Stats): string | undefined {
  // Re-publishing an existing content address renews the upload grace period.
  const timestamps = [file.birthtime.getTime(), file.mtime.getTime()].filter(Number.isFinite);
  return timestamps.length ? isoDate(new Date(Math.max(...timestamps))) : undefined;
}

function isoDate(value: unknown): string | undefined {
  const date = value instanceof Date ? value : typeof value === "string" ? new Date(value) : undefined;
  if (!date || !Number.isFinite(date.getTime())) return undefined;
  return date.toISOString();
}

function verifyBlobDigest(expectedSha256: string, content: Buffer): void {
  const actual = createHash("sha256").update(content).digest("hex");
  if (actual !== expectedSha256) {
    throw new Error(`platform blob digest mismatch: expected ${expectedSha256} but read ${actual}`);
  }
}

async function* verifiedBlobStream(stream: AsyncIterable<Buffer | Uint8Array | string>, expectedSha256: string): AsyncIterable<Buffer> {
  const hash = createHash("sha256");
  for await (const chunk of stream) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    hash.update(buffer);
    yield buffer;
  }
  const actual = hash.digest("hex");
  if (actual !== expectedSha256) {
    throw new Error(`platform blob digest mismatch: expected ${expectedSha256} but read ${actual}`);
  }
}

function safeObjectStoreBucket(value: string): string {
  if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{1,254}$/.test(value)) throw new Error("invalid platform blob object store bucket");
  return value;
}

function normalizeObjectStorePrefix(prefix: string | undefined): string {
  if (!prefix) return "";
  const normalized = prefix.replace(/^\/+/, "").replace(/\/+$/, "");
  if (!normalized) return "";
  for (const segment of normalized.split("/")) {
    safeBlobSegment(segment, "object store prefix");
  }
  return `${normalized}/`;
}

function objectStoreMetadata(input: {
  collection: string;
  fileName?: string;
  mediaType?: string;
  sha256: string;
  sizeBytes: number;
  userMetadata?: Record<string, unknown>;
}): Record<string, string> {
  const metadata: Record<string, string> = {
    collection: input.collection,
    digestAlgorithm: "sha256",
    sha256: input.sha256,
    sizeBytes: String(input.sizeBytes),
    storageArea: PLATFORM_BLOB_STORAGE_AREA,
    ...(input.fileName ? { fileName: input.fileName } : {}),
    ...(input.mediaType ? { mediaType: input.mediaType } : {})
  };
  return {
    ...metadata,
    ...objectStoreUserMetadata(input.userMetadata)
  };
}

function objectMetadataValue(metadata: unknown, key: string): string | undefined {
  if (!isJsonRecord(metadata)) return undefined;
  const requested = key.toLowerCase();
  for (const [candidate, value] of Object.entries(metadata)) {
    if (candidate.toLowerCase() === requested && typeof value === "string" && value.trim()) return value;
  }
  return undefined;
}

function objectMetadataSafeInteger(metadata: unknown, key: string): number | undefined {
  const value = objectMetadataValue(metadata, key);
  if (value === undefined) return undefined;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : undefined;
}

const OBJECT_STORE_RESERVED_METADATA_KEYS = new Set([
  "collection",
  "blobFormat",
  "chunkCount",
  "chunkSizeBytes",
  "digestAlgorithm",
  "fileName",
  "mediaType",
  "sha256",
  "sizeBytes",
  "storageArea"
]);

function isJsonRecord(value: unknown): value is Record<string, any> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function localBlobUserMetadata(userMetadata?: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(userMetadata ?? {})
      .filter(([key]) => !OBJECT_STORE_RESERVED_METADATA_KEYS.has(key))
  );
}

function objectStoreUserMetadata(userMetadata?: Record<string, unknown>): Record<string, string> {
  const metadata: Record<string, string> = {};
  for (const [key, value] of Object.entries(userMetadata ?? {})) {
    if (!SAFE_SEGMENT_RE.test(key)) continue;
    if (OBJECT_STORE_RESERVED_METADATA_KEYS.has(key)) continue;
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
      metadata[key] = String(value);
    }
  }
  return metadata;
}

async function objectBodyToBuffer(body: unknown, maxBytes: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  for await (const chunk of objectBodyToAsyncIterable(body)) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buffer.byteLength;
    if (totalBytes > maxBytes) {
      throw new Error(`platform blob exceeds the ${maxBytes}-byte buffered read limit`);
    }
    chunks.push(buffer);
  }
  return Buffer.concat(chunks, totalBytes);
}

async function readBoundedLocalBlob(path: string): Promise<Buffer> {
  const handle = await open(path, "r");
  try {
    const metadata = await handle.stat();
    await assertLocalBlobHandleMatchesPath(path, metadata);
    if (
      !metadata.isFile()
      || metadata.size < 0
      || metadata.size > PLATFORM_BLOB_BUFFER_MAX_BYTES
    ) {
      throw new Error(`platform blob exceeds the ${PLATFORM_BLOB_BUFFER_MAX_BYTES}-byte buffered read limit`);
    }
    const bytes = Number(metadata.size);
    const content = Buffer.allocUnsafe(bytes);
    let offset = 0;
    while (offset < bytes) {
      const { bytesRead } = await handle.read(content, offset, bytes - offset, offset);
      if (!bytesRead) throw new Error("platform blob ended before its declared size");
      offset += bytesRead;
    }
    if ((await handle.stat()).size !== metadata.size) {
      throw new Error("platform blob changed while it was being read");
    }
    await assertLocalBlobHandleMatchesPath(path, metadata);
    return content;
  } finally {
    await handle.close();
  }
}

async function* verifiedLocalBlobStream(path: string, expectedSha256: string): AsyncIterable<Buffer> {
  const handle = await open(path, "r");
  try {
    const metadata = await handle.stat();
    await assertLocalBlobHandleMatchesPath(path, metadata, true);
    yield* verifiedBlobStream(handle.createReadStream({ autoClose: false }), expectedSha256);
    await assertLocalBlobHandleMatchesPath(path, metadata, true);
  } finally {
    await handle.close();
  }
}

async function assertLocalBlobHandleMatchesPath(
  path: string,
  handleInfo: Awaited<ReturnType<Awaited<ReturnType<typeof open>>["stat"]>>,
  verifyContentMetadata = false
): Promise<void> {
  const pathInfo = await lstat(path);
  if (
    pathInfo.isSymbolicLink()
    || !pathInfo.isFile()
    || pathInfo.dev !== handleInfo.dev
    || pathInfo.ino !== handleInfo.ino
    // Removing the publisher's staging link can change ctime without changing the contents.
    || verifyContentMetadata && (pathInfo.size !== handleInfo.size || pathInfo.mtimeMs !== handleInfo.mtimeMs)
  ) {
    throw new Error("platform blob file changed while it was being opened");
  }
}

async function* objectBodyToAsyncIterable(body: unknown): AsyncIterable<Buffer> {
  if (!body) return;
  if (Buffer.isBuffer(body)) {
    yield body;
    return;
  }
  if (body instanceof Uint8Array) {
    yield Buffer.from(body);
    return;
  }
  if (typeof body === "object" && body !== null && Symbol.asyncIterator in body) {
    for await (const chunk of body as AsyncIterable<Buffer | Uint8Array | string>) {
      yield Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    }
    return;
  }
  // Node object-store clients expose GetObject bodies as AsyncIterable streams.
  // Do not fall back to transformToByteArray(): that helper materializes the
  // entire remote object before our byte limits or downstream backpressure can
  // take effect.
  throw new Error("platform blob object body must be a byte buffer or async iterable stream");
}

function boundedBlobListLimit(value: number | undefined): number {
  if (value === undefined) return PLATFORM_BLOB_LIST_PAGE_MAX;
  if (!Number.isInteger(value) || value <= 0 || value > PLATFORM_BLOB_LIST_PAGE_MAX) {
    throw new Error(`platform blob list limit must be between 1 and ${PLATFORM_BLOB_LIST_PAGE_MAX}`);
  }
  return value;
}

function requiredBlobListNextCursor(value: unknown, previous: string | undefined): string {
  if (typeof value !== "string" || !value || value === previous) {
    throw new Error("platform blob list pagination cursor did not advance");
  }
  return value;
}

async function collectBlobList(
  listPage: (options?: PlatformBlobListPageOptions) => Promise<PlatformBlobListPage>,
  options: PlatformBlobListOptions
): Promise<PlatformBlobListItem[]> {
  const blobs: PlatformBlobListItem[] = [];
  let cursor: string | undefined;
  do {
    const page = await listPage({
      ...options,
      limit: PLATFORM_BLOB_LIST_PAGE_MAX,
      ...(cursor ? { cursor } : {})
    });
    blobs.push(...page.blobs);
    if (blobs.length > PLATFORM_BLOB_LIST_ALL_MAX) {
      throw new Error(
        `platform blob list exceeds ${PLATFORM_BLOB_LIST_ALL_MAX} entries; use paginated listPage instead`
      );
    }
    cursor = page.nextCursor
      ? requiredBlobListNextCursor(page.nextCursor, cursor)
      : undefined;
  } while (cursor);
  return blobs.sort((left, right) => left.blobRef.localeCompare(right.blobRef));
}

async function listDirectoryNames(path: string): Promise<string[]> {
  try {
    const entries = await readdir(path, { withFileTypes: true });
    if (entries.length > PLATFORM_BLOB_DIRECTORY_MAX_ENTRIES) {
      throw new Error(
        `platform blob directory exceeds ${PLATFORM_BLOB_DIRECTORY_MAX_ENTRIES} entries`
      );
    }
    return entries
      .filter((entry) => entry.isDirectory() || entry.isFile())
      .map((entry) => entry.name)
      .sort();
  } catch (error) {
    if (isNotFoundError(error)) return [];
    throw error;
  }
}

async function writeBlobAtomically(
  target: string,
  sha256: string,
  sizeBytes: number,
  stage: (temporary: string) => Promise<void>
): Promise<void> {
  const existing = await inspectExistingLocalBlob(target, sha256, sizeBytes);
  if (existing?.matches) return;
  const temporary = join(dirname(target), `.${randomUUID()}.tmp`);
  try {
    await stage(temporary);
    try {
      // Only the first writer creates the digest path. Established readers keep their inode.
      await link(temporary, target);
    } catch (error) {
      if (!canPublishLocalBlobByRename(error)) throw error;
      await publishLocalBlobByRename(temporary, target, sha256, sizeBytes, existing?.file);
    }
  } finally {
    await rm(temporary, { force: true });
  }
}

async function publishLocalBlobByRename(
  temporary: string,
  target: string,
  sha256: string,
  sizeBytes: number,
  lastMismatch: Stats | undefined
): Promise<void> {
  let renameFailure: unknown;
  for (const waitMs of LOCAL_BLOB_RENAME_ATTEMPT_DELAYS_MS) {
    if (waitMs > 0) await delay(waitMs);
    const current = await lstat(target).catch((error) => {
      if (isNotFoundError(error)) return undefined;
      throw error;
    });
    if (current && (current.isSymbolicLink() || !current.isFile())) {
      throw new Error("platform blob target must be a real file");
    }
    // Reopening an unchanged corrupt file on each retry can itself block Windows renames.
    if (current && (!lastMismatch || !sameLocalBlobVersion(current, lastMismatch))) {
      const existing = await inspectExistingLocalBlob(target, sha256, sizeBytes);
      if (existing?.matches) return;
      lastMismatch = existing?.file;
    }
    try {
      await rename(temporary, target);
      return;
    } catch (error) {
      renameFailure = error;
      if (!isLocalBlobRenameSharingError(error)) break;
    }
  }
  const winner = await inspectExistingLocalBlob(target, sha256, sizeBytes).catch(() => undefined);
  if (winner?.matches) return;
  throw renameFailure;
}

function sameLocalBlobVersion(first: Stats, second: Stats): boolean {
  return first.dev === second.dev && first.ino === second.ino
    && first.size === second.size && first.mtimeMs === second.mtimeMs && first.ctimeMs === second.ctimeMs;
}

function isLocalBlobRenameSharingError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error
    && (error.code === "EPERM" || error.code === "EBUSY" || error.code === "EACCES");
}

function canPublishLocalBlobByRename(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && typeof error.code === "string"
    && ["EEXIST", "ENOSYS", "ENOTSUP", "EOPNOTSUPP", "EPERM", "EXDEV"].includes(error.code);
}

async function spoolPlatformBlobStream(content: AsyncIterable<Uint8Array>): Promise<{
  cleanup: () => Promise<void>;
  path: string;
  sha256: string;
  sizeBytes: number;
}> {
  const directory = await mkdtemp(join(tmpdir(), "foundry-platform-blob-write-"));
  const path = join(directory, "content.bin");
  const handle = await open(path, "wx");
  const hash = createHash("sha256");
  let sizeBytes = 0;
  try {
    for await (const value of content) {
      const chunk = Buffer.isBuffer(value) ? value : Buffer.from(value);
      hash.update(chunk);
      let offset = 0;
      while (offset < chunk.byteLength) {
        const written = await handle.write(chunk, offset, chunk.byteLength - offset);
        if (!written.bytesWritten) throw new Error("platform blob stream spool made no write progress");
        offset += written.bytesWritten;
      }
      sizeBytes += chunk.byteLength;
    }
  } catch (error) {
    await handle.close().catch(() => undefined);
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
  await handle.close();
  return {
    cleanup: () => rm(directory, { recursive: true, force: true }),
    path,
    sha256: hash.digest("hex"),
    sizeBytes
  };
}

async function inspectExistingLocalBlob(
  target: string,
  sha256: string,
  sizeBytes: number
): Promise<{ file: Stats; matches: boolean } | undefined> {
  const handle = await open(target, "r").catch((error) => {
    if (isNotFoundError(error)) return undefined;
    throw error;
  });
  if (!handle) return undefined;
  try {
    const metadata = await handle.stat();
    await assertLocalBlobHandleMatchesPath(target, metadata, true);
    if (metadata.size !== sizeBytes) return { file: metadata, matches: false };
    const hash = createHash("sha256");
    for await (const chunk of handle.createReadStream({ autoClose: false })) hash.update(chunk);
    await assertLocalBlobHandleMatchesPath(target, metadata, true);
    return { file: metadata, matches: hash.digest("hex") === sha256 };
  } finally {
    await handle.close();
  }
}

function isNotFoundError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}

function isS3NotFoundError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const candidate = error as { $metadata?: { httpStatusCode?: number }; name?: string };
  return candidate.$metadata?.httpStatusCode === 404 || candidate.name === "NotFound" || candidate.name === "NoSuchKey";
}
