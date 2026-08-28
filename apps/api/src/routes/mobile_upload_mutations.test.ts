import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import type { PlatformBlobStore } from "../core/persistence/platform_blob_store.js";
import { createMemoryPlatformPersistence } from "../core/persistence/platform_persistence_memory.test_support.js";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import { createPlatformMobileMutationService } from "../platform/mobile/platform_mobile_mutation_service.js";
import { createPlatformMobileUploadService } from "../platform/mobile/platform_mobile_upload_service.js";
import { handleMobileMutationRoutes } from "./mobile_mutations.js";
import { handleMobileUploadRoutes } from "./mobile_upload.js";

describe("mobile upload and offline mutation routes", () => {
  it("accepts opaque binary chunks and cancels through an idempotent offline batch", async () => {
    const persistence = createMemoryPlatformPersistence();
    const uploads = createPlatformMobileUploadService(persistence.mobile!, memoryBlobs());
    const mutations = createPlatformMobileMutationService(persistence.mobile!, {
      "mobile.push_registration.upsert": async () => ({}),
      "mobile.push_registration.revoke": async () => ({}),
      "mobile.upload.cancel": async (payload, context) => {
        const result = await uploads.cancel(String(payload.uploadId), context.actor, context.tenant);
        return { result: result as unknown as Record<string, unknown>, resourceVersion: result.upload.updatedAt };
      }
    });
    await withRoutes(uploads, mutations, async (request) => {
      const bytes = Buffer.alloc(256 * 1024, 0xff);
      const initiated = await request("/api/mobile/uploads", {
        method: "POST",
        json: { fileName: "binary.bin", mediaType: "application/octet-stream", sizeBytes: bytes.byteLength, sha256: digest(bytes), chunkSizeBytes: bytes.byteLength }
      });
      assert.equal(initiated.status, 201);
      const uploadId = (initiated.body.upload as { uploadId: string }).uploadId;

      const chunk = await request(`/api/mobile/uploads/${uploadId}/chunks/0`, {
        method: "PUT",
        body: bytes,
        headers: { "content-type": "application/octet-stream", "x-content-sha256": digest(bytes) }
      });
      assert.equal(chunk.status, 200);
      assert.equal((chunk.body.upload as { receivedBytes: number }).receivedBytes, bytes.byteLength);
      const completed = await request(`/api/mobile/uploads/${uploadId}/complete`, { method: "POST" });
      assert.equal((completed.body.upload as { status: string }).status, "completed");

      const cancelTarget = await request("/api/mobile/uploads", {
        method: "POST",
        json: { fileName: "cancel.bin", mediaType: "application/octet-stream", sizeBytes: bytes.byteLength, sha256: digest(bytes), chunkSizeBytes: bytes.byteLength }
      });
      const cancelId = (cancelTarget.body.upload as { uploadId: string }).uploadId;
      const batchBody = {
        batchId: "batch-one",
        mutations: [{ mutationId: "cancel-one", idempotencyKey: "device-one:cancel-one", kind: "mobile.upload.cancel", payload: { uploadId: cancelId } }]
      };
      const first = await request("/api/mobile/mutation-batches", { method: "POST", json: batchBody });
      const duplicate = await request("/api/mobile/mutation-batches", { method: "POST", json: batchBody });
      assert.equal((first.body.results as Array<{ status: string }>)[0]?.status, "applied");
      assert.equal((duplicate.body.results as Array<{ status: string }>)[0]?.status, "duplicate");
    });
  });
});

async function withRoutes(
  uploads: ReturnType<typeof createPlatformMobileUploadService>,
  mutations: ReturnType<typeof createPlatformMobileMutationService>,
  task: (request: (path: string, options?: RequestOptions) => Promise<{ status: number; body: Record<string, unknown> }>) => Promise<void>
) {
  const auth = nativeAuth();
  const server = createServer(async (incoming, response) => {
    const url = new URL(incoming.url ?? "/", "http://127.0.0.1");
    if (await handleMobileUploadRoutes(incoming, response, url, { auth, uploads })) return;
    if (await handleMobileMutationRoutes(incoming, response, url, { auth, mutations })) return;
    response.writeHead(404).end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  try {
    await task(async (path, options = {}) => {
      const response = await fetch(`http://127.0.0.1:${port}${path}`, {
        method: options.method ?? "GET",
        headers: options.headers ?? (options.json === undefined ? undefined : { "content-type": "application/json" }),
        body: options.body ?? (options.json === undefined ? undefined : JSON.stringify(options.json))
      });
      return { status: response.status, body: await response.json() as Record<string, unknown> };
    });
  } finally {
    await close(server);
  }
}

interface RequestOptions { method?: string; json?: unknown; body?: BodyInit; headers?: Record<string, string> }

function nativeAuth(): PlatformAuthService {
  return { currentSession: async () => ({
    ok: true,
    authenticated: true,
    user: { userId: "user-one", username: "operator", displayName: "Operator", status: "active", roles: [], groups: [], permissions: [], organizationId: "org-acme", defaultSpaceId: "space-operations", createdAt: new Date(0).toISOString(), updatedAt: new Date(0).toISOString() },
    principal: { id: "user-one", source: "verified_session", roles: [], groups: [], permissions: [] },
    session: { sessionId: "session-one", userId: "user-one", organizationId: "org-acme", spaceId: "space-operations", issuedAt: new Date(0).toISOString(), expiresAt: new Date(Date.now() + 60_000).toISOString(), lastSeenAt: new Date(0).toISOString(), active: true, current: true, credentialSource: "bearer", nativeDevice: { deviceId: "device-one", platform: "ios" } },
    auth: { ok: true, kind: "platform_auth_status", generatedAt: new Date(0).toISOString(), enabled: true }
  }) } as unknown as PlatformAuthService;
}

function memoryBlobs(): PlatformBlobStore {
  const values = new Map<string, Buffer>();
  const write: PlatformBlobStore["write"] = async (input) => {
    const sha256 = digest(input.content);
    const blobRef = `memory://${input.collection}/${sha256}`;
    values.set(blobRef, Buffer.from(input.content));
    return { backend: "local-fs", blobRef, sha256, sizeBytes: input.content.byteLength, metadata: {} };
  };
  return {
    delete: async (ref) => values.delete(ref), list: async () => [], read: async (ref) => values.get(ref) ?? Buffer.alloc(0),
    stream: async function* (ref) { yield values.get(ref) ?? Buffer.alloc(0); }, write,
    writeStream: async (input) => {
      const parts: Buffer[] = [];
      for await (const part of input.content) parts.push(Buffer.from(part));
      const content = Buffer.concat(parts);
      await input.validateBeforePublish?.({ sha256: digest(content), sizeBytes: content.byteLength });
      return write({ ...input, content });
    }
  };
}

function digest(value: Buffer): string { return createHash("sha256").update(value).digest("hex"); }
function close(server: Server): Promise<void> { return new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())); }
