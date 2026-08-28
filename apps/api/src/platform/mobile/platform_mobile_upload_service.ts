import { randomUUID } from "node:crypto";
import type {
  PlatformMobileUpload,
  PlatformMobileUploadInitiateRequest,
  PlatformMobileUploadResponse
} from "#shared";
import type { PlatformBlobStore } from "../../core/persistence/platform_blob_store.js";
import type { PlatformMobilePersistence } from "../../core/persistence/platform_mobile_persistence.js";
import { HttpRouteError } from "../../http/route_helpers.js";
import type { ResolvedPlatformTenantScope } from "../tenancy/platform_tenant_scope.js";

export const PLATFORM_MOBILE_UPLOAD_DEFAULT_CHUNK_BYTES = 1024 * 1024;
export const PLATFORM_MOBILE_UPLOAD_MAX_CHUNK_BYTES = 4 * 1024 * 1024;
export const PLATFORM_MOBILE_UPLOAD_MAX_BYTES = 4 * 1024 * 1024 * 1024;
const PLATFORM_MOBILE_UPLOAD_MAX_CHUNKS = 4096;
const PLATFORM_MOBILE_UPLOAD_TTL_MS = 24 * 60 * 60 * 1000;
const SHA256_PATTERN = /^[a-f0-9]{64}$/u;

interface StoredMobileUpload extends PlatformMobileUpload {
  chunkBlobRefs: string[];
}

export interface PlatformMobileUploadActor { userId: string }

export interface PlatformMobileUploadService {
  initiate(request: PlatformMobileUploadInitiateRequest, actor: PlatformMobileUploadActor, tenant: ResolvedPlatformTenantScope): Promise<PlatformMobileUploadResponse>;
  status(uploadId: string, actor: PlatformMobileUploadActor, tenant: ResolvedPlatformTenantScope): Promise<PlatformMobileUploadResponse>;
  putChunk(uploadId: string, index: number, bytes: Buffer, sha256: string, actor: PlatformMobileUploadActor, tenant: ResolvedPlatformTenantScope): Promise<PlatformMobileUploadResponse>;
  complete(uploadId: string, actor: PlatformMobileUploadActor, tenant: ResolvedPlatformTenantScope): Promise<PlatformMobileUploadResponse>;
  cancel(uploadId: string, actor: PlatformMobileUploadActor, tenant: ResolvedPlatformTenantScope): Promise<PlatformMobileUploadResponse>;
}

export function createPlatformMobileUploadService(
  persistence: PlatformMobilePersistence,
  blobs: PlatformBlobStore
): PlatformMobileUploadService {
  async function owned(uploadId: string, actor: PlatformMobileUploadActor, tenant: ResolvedPlatformTenantScope) {
    const record = await persistence.getUpload<StoredMobileUpload>(uploadId, tenant);
    if (!record || record.payload.userId !== actor.userId) throw new HttpRouteError("mobile upload not found", 404);
    return record;
  }
  return {
    initiate: async (request, actor, tenant) => {
      const chunkSizeBytes = boundedChunkSize(request.chunkSizeBytes);
      if (!Number.isSafeInteger(request.sizeBytes) || request.sizeBytes < 1 || request.sizeBytes > PLATFORM_MOBILE_UPLOAD_MAX_BYTES) {
        throw new HttpRouteError(`upload size must be between 1 and ${PLATFORM_MOBILE_UPLOAD_MAX_BYTES} bytes`, 400);
      }
      if (!SHA256_PATTERN.test(request.sha256)) throw new HttpRouteError("upload sha256 must be lowercase hexadecimal", 400);
      const chunkCount = Math.ceil(request.sizeBytes / chunkSizeBytes);
      if (chunkCount > PLATFORM_MOBILE_UPLOAD_MAX_CHUNKS) throw new HttpRouteError("upload requires too many chunks", 400);
      const now = new Date();
      const upload: StoredMobileUpload = {
        uploadId: `mup_${randomUUID()}`,
        userId: actor.userId,
        fileName: request.fileName,
        mediaType: request.mediaType,
        sizeBytes: request.sizeBytes,
        sha256: request.sha256,
        chunkSizeBytes,
        chunkCount,
        receivedBytes: 0,
        nextChunkIndex: 0,
        chunks: [],
        chunkBlobRefs: [],
        status: "uploading",
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
        expiresAt: new Date(now.getTime() + PLATFORM_MOBILE_UPLOAD_TTL_MS).toISOString()
      };
      await persistence.commitUpload(upload.uploadId, {
        payload: upload, createdAt: upload.createdAt, updatedAt: upload.updatedAt
      }, {
        eventType: "mobile.upload_initiated",
        payload: { userId: actor.userId, sizeBytes: upload.sizeBytes, chunkCount }
      }, tenant);
      return response(upload);
    },
    status: async (uploadId, actor, tenant) => response((await owned(uploadId, actor, tenant)).payload),
    putChunk: async (uploadId, index, bytes, sha256, actor, tenant) => {
      const existing = await owned(uploadId, actor, tenant);
      const upload = existing.payload;
      assertUploadOpen(upload);
      if (!Number.isInteger(index) || index < 0 || index >= upload.chunkCount) throw new HttpRouteError("upload chunk index is invalid", 400);
      if (!SHA256_PATTERN.test(sha256)) throw new HttpRouteError("chunk sha256 must be lowercase hexadecimal", 400);
      const prior = upload.chunks[index];
      if (prior) {
        if (prior.sha256 !== sha256 || prior.sizeBytes !== bytes.byteLength) throw new HttpRouteError("upload chunk retry does not match stored chunk", 409);
        return response(upload);
      }
      if (index !== upload.nextChunkIndex) throw new HttpRouteError(`next upload chunk index is ${upload.nextChunkIndex}`, 409);
      const expectedSize = index === upload.chunkCount - 1
        ? upload.sizeBytes - upload.chunkSizeBytes * (upload.chunkCount - 1)
        : upload.chunkSizeBytes;
      if (bytes.byteLength !== expectedSize) throw new HttpRouteError(`upload chunk must contain ${expectedSize} bytes`, 400);
      const written = await blobs.write({
        collection: chunkCollection(upload.uploadId),
        content: bytes,
        metadata: { uploadId: upload.uploadId, index }
      });
      if (written.sha256 !== sha256) {
        await blobs.delete(written.blobRef).catch(() => false);
        throw new HttpRouteError("upload chunk digest does not match content", 422);
      }
      const updatedAt = nextTimestamp(existing.updatedAt);
      const next: StoredMobileUpload = {
        ...upload,
        receivedBytes: upload.receivedBytes + bytes.byteLength,
        nextChunkIndex: index + 1,
        chunks: [...upload.chunks, { index, sizeBytes: bytes.byteLength, sha256 }],
        chunkBlobRefs: [...upload.chunkBlobRefs, written.blobRef],
        updatedAt
      };
      try {
        await persistence.upsertUpload(uploadId, { payload: next, createdAt: next.createdAt, updatedAt }, tenant, { updatedAt: existing.updatedAt });
      } catch (error) {
        await blobs.delete(written.blobRef).catch(() => false);
        throw error;
      }
      return response(next);
    },
    complete: async (uploadId, actor, tenant) => {
      const existing = await owned(uploadId, actor, tenant);
      const upload = existing.payload;
      assertUploadOpen(upload);
      if (upload.chunks.length !== upload.chunkCount || upload.receivedBytes !== upload.sizeBytes) {
        throw new HttpRouteError("upload is incomplete", 409);
      }
      if (!blobs.writeStream) throw new HttpRouteError("streaming blob storage is unavailable", 503);
      const finalBlob = await blobs.writeStream({
        collection: "mobile-uploads",
        fileName: upload.fileName,
        mediaType: upload.mediaType,
        content: streamChunks(blobs, upload.chunkBlobRefs),
        validateBeforePublish: (evidence) => {
          if (evidence.sizeBytes !== upload.sizeBytes || evidence.sha256 !== upload.sha256) {
            throw new HttpRouteError("completed upload digest or size does not match initiation", 422);
          }
        }
      });
      const completedAt = nextTimestamp(existing.updatedAt);
      const completed: StoredMobileUpload = { ...upload, status: "completed", blobRef: finalBlob.blobRef, completedAt, updatedAt: completedAt };
      try {
        await persistence.commitUpload(uploadId, {
          payload: completed, createdAt: completed.createdAt, updatedAt: completedAt
        }, {
          eventType: "mobile.upload_completed",
          payload: { userId: actor.userId, blobRef: finalBlob.blobRef, sha256: finalBlob.sha256, sizeBytes: finalBlob.sizeBytes }
        }, tenant, { updatedAt: existing.updatedAt });
      } catch (error) {
        await blobs.delete(finalBlob.blobRef).catch(() => false);
        throw error;
      }
      await deleteChunks(blobs, upload.chunkBlobRefs);
      return response(completed);
    },
    cancel: async (uploadId, actor, tenant) => {
      const existing = await owned(uploadId, actor, tenant);
      if (existing.payload.status === "cancelled") return response(existing.payload);
      if (existing.payload.status === "completed") throw new HttpRouteError("completed upload cannot be cancelled", 409);
      const cancelledAt = nextTimestamp(existing.updatedAt);
      const cancelled: StoredMobileUpload = { ...existing.payload, status: "cancelled", cancelledAt, updatedAt: cancelledAt };
      await persistence.upsertUpload(uploadId, { payload: cancelled, createdAt: cancelled.createdAt, updatedAt: cancelledAt }, tenant, { updatedAt: existing.updatedAt });
      await deleteChunks(blobs, cancelled.chunkBlobRefs);
      return response(cancelled);
    }
  };
}

function boundedChunkSize(value?: number): number {
  const size = value ?? PLATFORM_MOBILE_UPLOAD_DEFAULT_CHUNK_BYTES;
  if (!Number.isInteger(size) || size < 256 * 1024 || size > PLATFORM_MOBILE_UPLOAD_MAX_CHUNK_BYTES) {
    throw new HttpRouteError(`chunkSizeBytes must be between ${256 * 1024} and ${PLATFORM_MOBILE_UPLOAD_MAX_CHUNK_BYTES}`, 400);
  }
  return size;
}

function assertUploadOpen(upload: StoredMobileUpload): void {
  if (upload.status !== "uploading") throw new HttpRouteError(`upload is ${upload.status}`, 409);
  if (Date.parse(upload.expiresAt) <= Date.now()) throw new HttpRouteError("upload has expired", 410);
}

function chunkCollection(uploadId: string): string { return `mobile-${uploadId.replace(/[^A-Za-z0-9_.-]/gu, "-")}`; }
function nextTimestamp(previous: string): string { return new Date(Math.max(Date.now(), Date.parse(previous) + 1)).toISOString(); }
async function* streamChunks(blobs: PlatformBlobStore, refs: string[]) { for (const ref of refs) yield* blobs.stream(ref); }
async function deleteChunks(blobs: PlatformBlobStore, refs: string[]) { await Promise.allSettled(refs.map((ref) => blobs.delete(ref))); }
function response(upload: StoredMobileUpload): PlatformMobileUploadResponse {
  const { chunkBlobRefs: _chunkBlobRefs, ...value } = upload;
  return { ok: true, kind: "platform_mobile_upload", upload: value };
}
