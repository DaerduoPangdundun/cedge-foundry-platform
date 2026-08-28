import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { PlatformAuthSessionResponse } from "#shared/identity";
import type { PlatformBlobStore } from "../core/persistence/platform_blob_store.js";
import { createMemoryPlatformPersistence } from "../core/persistence/platform_persistence_memory.test_support.js";
import { PLATFORM_IDENTITY_SESSION_SECRET_ENV_FLAG } from "../core/runtime/runtime_env.js";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import { createPlatformMobilePushService } from "../platform/mobile/platform_mobile_push_service.js";
import { createPlatformMobileUploadService } from "../platform/mobile/platform_mobile_upload_service.js";
import { createPlatformSecretStore } from "../platform/secrets/platform_secret_store.js";
import { handleMobilePushRoutes } from "./mobile_push.js";
import { handleMobileUploadRoutes } from "./mobile_upload.js";

const originalSecret = process.env[PLATFORM_IDENTITY_SESSION_SECRET_ENV_FLAG];
const CHUNK_BYTES = 256 * 1024;

beforeEach(() => {
  process.env[PLATFORM_IDENTITY_SESSION_SECRET_ENV_FLAG] = "mobile-experience-matrix-session-secret";
});

afterEach(() => {
  if (originalSecret === undefined) delete process.env[PLATFORM_IDENTITY_SESSION_SECRET_ENV_FLAG];
  else process.env[PLATFORM_IDENTITY_SESSION_SECRET_ENV_FLAG] = originalSecret;
});

describe("native mobile registration and upload experience matrix", () => {
  it("keeps iOS/APNs and Android/FCM registration lifecycle uniform and tenant isolated", async () => {
    await withMobileExperience(async ({ request }) => {
      const ios = await request("ios-access", "/api/v1/mobile/push-registrations", {
        method: "PUT",
        json: pushBody({
          deviceId: "ios-device-001",
          provider: "apns",
          environment: "sandbox",
          token: "a".repeat(64),
          topics: ["alerts", "operations", "alerts"]
        })
      });
      assertSuccess(ios, 200, "platform_mobile_push_registration");
      assert.equal(JSON.stringify(ios.body).includes("a".repeat(64)), false);
      assert.deepEqual(registration(ios).topics, ["alerts", "operations"]);

      const android = await request("android-access", "/api/v1/mobile/push-registrations", {
        method: "PUT",
        json: pushBody({
          deviceId: "android-device-001",
          provider: "fcm",
          environment: "production",
          token: "fcm-production-registration-token-001",
          topics: ["operations"]
        })
      });
      assertSuccess(android, 200, "platform_mobile_push_registration");

      const initialList = await request("ios-access", "/api/v1/mobile/push-registrations");
      assertSuccess(initialList, 200, "platform_mobile_push_registrations");
      assert.deepEqual(
        registrations(initialList).map((item) => [item.deviceId, item.provider, item.environment]).sort(),
        [
          ["android-device-001", "fcm", "production"],
          ["ios-device-001", "apns", "sandbox"]
        ]
      );

      const updatedIos = await request("ios-access", "/api/v1/mobile/push-registrations", {
        method: "PUT",
        json: pushBody({
          deviceId: "ios-device-001",
          provider: "apns",
          environment: "sandbox",
          token: "b".repeat(64),
          appVersion: "2.4.0",
          locale: "zh-CN",
          timeZone: "Asia/Shanghai",
          topics: ["alerts", "voyages"]
        })
      });
      assertSuccess(updatedIos, 200, "platform_mobile_push_registration");
      assert.equal(registration(updatedIos).registrationId, registration(ios).registrationId);
      assert.notEqual(registration(updatedIos).tokenFingerprint, registration(ios).tokenFingerprint);
      assert.equal(registrations(await request("ios-access", "/api/v1/mobile/push-registrations")).length, 2);

      assertClientError(await request("ios-access", "/api/v1/mobile/push-registrations", {
        method: "PUT",
        json: pushBody({ deviceId: "android-device-001", provider: "fcm", environment: "production", token: "fcm-wrong-device-token" })
      }), 403);
      assertClientError(await request("ios-access", "/api/v1/mobile/push-registrations", {
        method: "PUT",
        json: pushBody({ deviceId: "ios-device-001", provider: "apns", environment: "sandbox", token: "not-an-apns-token" })
      }), 400, "INVALID_REQUEST_SCHEMA");

      assert.equal(registrations(await request("other-user-access", "/api/v1/mobile/push-registrations")).length, 0);
      assert.equal(registrations(await request("other-tenant-access", "/api/v1/mobile/push-registrations")).length, 0);

      const removed = await request("ios-access", `/api/v1/mobile/push-registrations/${registration(updatedIos).registrationId}`, {
        method: "DELETE",
        json: { expectedUpdatedAt: registration(updatedIos).updatedAt }
      });
      assertSuccess(removed, 200, "platform_mobile_push_registration");
      assert.equal(registration(removed).status, "revoked");
      assert.equal(registrations(await request("ios-access", "/api/v1/mobile/push-registrations")).length, 1);

      const restored = await request("ios-access", "/api/v1/mobile/push-registrations", {
        method: "PUT",
        json: pushBody({ deviceId: "ios-device-001", provider: "apns", environment: "sandbox", token: "c".repeat(64) })
      });
      assertSuccess(restored, 200, "platform_mobile_push_registration");
      assert.equal(registration(restored).registrationId, registration(ios).registrationId);
      assert.equal(registration(restored).status, "active");
    });
  });

  it("uploads JSON, image and binary data with resume, retry, integrity and cancellation semantics", async () => {
    await withMobileExperience(async ({ request, blobs }) => {
      const fixtures = [
        { fileName: "inspection.json", mediaType: "application/json", content: Buffer.from(JSON.stringify({ vesselId: "v-001", status: "ready" })) },
        { fileName: "deck-photo.jpg", mediaType: "image/jpeg", content: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(CHUNK_BYTES + 31, 0x5a)]) },
        { fileName: "sensor-snapshot.bin", mediaType: "application/octet-stream", content: Buffer.concat([Buffer.alloc(CHUNK_BYTES * 2, 0x11), Buffer.alloc(57, 0xfe)]) }
      ];

      for (const [fixtureIndex, fixture] of fixtures.entries()) {
        const initiated = await request("ios-access", "/api/v1/mobile/uploads", {
          method: "POST",
          json: {
            fileName: fixture.fileName,
            mediaType: fixture.mediaType,
            sizeBytes: fixture.content.byteLength,
            sha256: digest(fixture.content),
            chunkSizeBytes: CHUNK_BYTES
          }
        });
        assertSuccess(initiated, 201, "platform_mobile_upload");
        const uploadId = upload(initiated).uploadId;

        if (upload(initiated).chunkCount > 1) {
          const secondChunk = fixture.content.subarray(CHUNK_BYTES, Math.min(CHUNK_BYTES * 2, fixture.content.length));
          assertClientError(await putChunk(request, "ios-access", uploadId, 1, secondChunk), 409);
          assertClientError(await request("ios-access", `/api/v1/mobile/uploads/${uploadId}/complete`, { method: "POST" }), 409);
        }

        for (let index = 0; index < upload(initiated).chunkCount; index += 1) {
          const content = fixture.content.subarray(index * CHUNK_BYTES, Math.min((index + 1) * CHUNK_BYTES, fixture.content.length));
          if (index === 0 && fixtureIndex === fixtures.length - 1) {
            assertClientError(await putChunk(request, "ios-access", uploadId, index, content, "0".repeat(64)), 422);
          }
          const progress = await putChunk(request, "ios-access", uploadId, index, content);
          assertSuccess(progress, 200, "platform_mobile_upload");
          assert.equal(upload(progress).nextChunkIndex, index + 1);

          if (index === 0) {
            const retry = await putChunk(request, "ios-access", uploadId, index, content);
            assertSuccess(retry, 200, "platform_mobile_upload");
            assert.equal(upload(retry).receivedBytes, content.byteLength);
            const resumed = await request("ios-access", `/api/v1/mobile/uploads/${uploadId}`);
            assertSuccess(resumed, 200, "platform_mobile_upload");
            assert.equal(upload(resumed).nextChunkIndex, 1);
            assertClientError(await request("other-user-access", `/api/v1/mobile/uploads/${uploadId}`), 404);
            assertClientError(await request("other-tenant-access", `/api/v1/mobile/uploads/${uploadId}`), 404);
          }
        }

        const completed = await request("ios-access", `/api/v1/mobile/uploads/${uploadId}/complete`, { method: "POST" });
        assertSuccess(completed, 200, "platform_mobile_upload");
        assert.equal(upload(completed).status, "completed");
        assert.equal(upload(completed).receivedBytes, fixture.content.byteLength);
        assert.deepEqual(blobs.get(upload(completed).blobRef ?? ""), fixture.content);
        assertClientError(await request("ios-access", `/api/v1/mobile/uploads/${uploadId}`, { method: "DELETE" }), 409);
      }

      const cancellable = Buffer.alloc(CHUNK_BYTES + 9, 0x77);
      const initiated = await request("android-access", "/api/v1/mobile/uploads", {
        method: "POST",
        json: { fileName: "cancel.bin", mediaType: "application/octet-stream", sizeBytes: cancellable.length, sha256: digest(cancellable), chunkSizeBytes: CHUNK_BYTES }
      });
      const uploadId = upload(initiated).uploadId;
      await putChunk(request, "android-access", uploadId, 0, cancellable.subarray(0, CHUNK_BYTES));
      const cancelled = await request("android-access", `/api/v1/mobile/uploads/${uploadId}`, { method: "DELETE" });
      assertSuccess(cancelled, 200, "platform_mobile_upload");
      assert.equal(upload(cancelled).status, "cancelled");
      assert.equal(upload(await request("android-access", `/api/v1/mobile/uploads/${uploadId}`, { method: "DELETE" })).status, "cancelled");
      assertClientError(await putChunk(request, "android-access", uploadId, 1, cancellable.subarray(CHUNK_BYTES)), 409);

      assertClientError(await request("ios-access", "/api/v1/mobile/uploads", {
        method: "POST",
        json: { fileName: "empty.bin", mediaType: "application/octet-stream", sizeBytes: 0, sha256: digest(Buffer.alloc(0)), chunkSizeBytes: CHUNK_BYTES }
      }), 400, "INVALID_REQUEST_SCHEMA");
    });
  });
});

type JsonRecord = Record<string, unknown>;
type MobileResponse = { status: number; body: JsonRecord };
interface RequestOptions { method?: string; json?: unknown; body?: BodyInit; headers?: Record<string, string> }
interface PushRegistrationView extends JsonRecord {
  registrationId: string;
  deviceId: string;
  provider: string;
  environment: string;
  tokenFingerprint: string;
  topics: string[];
  status: string;
  updatedAt: string;
}
interface MobileUploadView extends JsonRecord {
  uploadId: string;
  chunkCount: number;
  nextChunkIndex: number;
  receivedBytes: number;
  status: string;
  blobRef?: string;
}

async function withMobileExperience(
  task: (context: {
    request: (accessToken: string, pathname: string, options?: RequestOptions) => Promise<MobileResponse>;
    blobs: Map<string, Buffer>;
  }) => Promise<void>
): Promise<void> {
  const persistence = createMemoryPlatformPersistence();
  const secrets = createPlatformSecretStore("unused", {}, persistence);
  const { store, values } = memoryBlobs();
  const push = createPlatformMobilePushService(persistence.mobile!, secrets);
  const uploads = createPlatformMobileUploadService(persistence.mobile!, store);
  const auth = matrixAuth();
  const server = createServer(async (incoming, response) => {
    const externalUrl = new URL(incoming.url ?? "/", "http://127.0.0.1");
    const internalUrl = new URL(externalUrl);
    internalUrl.pathname = externalUrl.pathname.replace(/^\/api\/v1(?:\/|$)/u, "/api/");
    if (await handleMobilePushRoutes(incoming, response, internalUrl, { auth, push })) return;
    if (await handleMobileUploadRoutes(incoming, response, internalUrl, { auth, uploads })) return;
    response.writeHead(404, { "content-type": "application/json" }).end(JSON.stringify({ error: "endpoint not found" }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  try {
    await task({
      blobs: values,
      request: async (accessToken, pathname, options = {}) => {
        const headers = new Headers(options.headers);
        headers.set("accept", "application/json");
        headers.set("authorization", `Bearer ${accessToken}`);
        if (options.json !== undefined) headers.set("content-type", "application/json");
        const response = await fetch(`http://127.0.0.1:${port}${pathname}`, {
          method: options.method ?? "GET",
          headers,
          body: options.body ?? (options.json === undefined ? undefined : JSON.stringify(options.json))
        });
        return { status: response.status, body: await response.json() as JsonRecord };
      }
    });
  } finally {
    await close(server);
  }
}

function matrixAuth(): PlatformAuthService {
  const sessions = new Map<string, PlatformAuthSessionResponse>([
    ["ios-access", nativeSession("user-one", "org-acme", "space-operations", "ios-device-001", "ios")],
    ["android-access", nativeSession("user-one", "org-acme", "space-operations", "android-device-001", "android")],
    ["other-user-access", nativeSession("user-two", "org-acme", "space-operations", "other-user-device", "android")],
    ["other-tenant-access", nativeSession("user-one", "org-other", "space-other", "other-tenant-device", "ios")]
  ]);
  return {
    currentSession: async (request: IncomingMessage) => {
      const authorization = request.headers.authorization ?? "";
      return sessions.get(authorization.replace(/^Bearer\s+/iu, "")) ?? ({
        ok: true,
        authenticated: false,
        auth: { ok: true, kind: "platform_auth_status", generatedAt: new Date().toISOString(), enabled: true }
      } as unknown as PlatformAuthSessionResponse);
    }
  } as unknown as PlatformAuthService;
}

function nativeSession(
  userId: string,
  organizationId: string,
  spaceId: string,
  deviceId: string,
  platform: "ios" | "android"
): PlatformAuthSessionResponse {
  const now = "2026-08-25T00:00:00.000Z";
  return {
    ok: true,
    authenticated: true,
    user: {
      userId,
      username: userId,
      displayName: userId,
      status: "active",
      roles: [],
      groups: [],
      permissions: [],
      organizationId,
      defaultSpaceId: spaceId,
      createdAt: now,
      updatedAt: now
    },
    principal: { id: userId, source: "verified_session", roles: [], groups: [], permissions: [] },
    session: {
      sessionId: `${userId}-${deviceId}`,
      userId,
      organizationId,
      spaceId,
      issuedAt: now,
      expiresAt: "2026-08-26T00:00:00.000Z",
      lastSeenAt: now,
      credentialSource: "bearer",
      nativeDevice: { deviceId, platform, appId: "com.example.foundry" }
    },
    auth: { ok: true, kind: "platform_auth_status", generatedAt: now, enabled: true }
  } as unknown as PlatformAuthSessionResponse;
}

function pushBody(input: JsonRecord): JsonRecord {
  return {
    appId: "com.example.foundry",
    appVersion: "1.0.0",
    locale: "en-US",
    timeZone: "UTC",
    ...input
  };
}

async function putChunk(
  request: (accessToken: string, pathname: string, options?: RequestOptions) => Promise<MobileResponse>,
  accessToken: string,
  uploadId: string,
  index: number,
  content: Buffer,
  sha256 = digest(content)
): Promise<MobileResponse> {
  return request(accessToken, `/api/v1/mobile/uploads/${uploadId}/chunks/${index}`, {
    method: "PUT",
    body: content as unknown as BodyInit,
    headers: { "content-type": "application/octet-stream", "x-content-sha256": sha256 }
  });
}

function assertSuccess(response: MobileResponse, status: number, kind: string): void {
  assert.equal(response.status, status);
  assert.equal(response.body.ok, true);
  assert.equal(response.body.kind, kind);
  assert.equal("error" in response.body, false);
}

function assertClientError(response: MobileResponse, status: number, code?: string): void {
  assert.equal(response.status, status);
  assert.equal(typeof response.body.error, "string");
  assert.equal((response.body.error as string).length > 0, true);
  assert.equal(JSON.stringify(response.body).includes("stack"), false);
  if (code) assert.equal(response.body.code, code);
}

function registration(response: MobileResponse): PushRegistrationView {
  return response.body.registration as PushRegistrationView;
}

function registrations(response: MobileResponse): PushRegistrationView[] {
  return response.body.registrations as PushRegistrationView[];
}

function upload(response: MobileResponse): MobileUploadView {
  return response.body.upload as MobileUploadView;
}

function memoryBlobs(): { store: PlatformBlobStore; values: Map<string, Buffer> } {
  const values = new Map<string, Buffer>();
  const write: PlatformBlobStore["write"] = async (input) => {
    const sha256 = digest(input.content);
    const blobRef = `memory://${input.collection ?? "general"}/${sha256}`;
    values.set(blobRef, Buffer.from(input.content));
    return { backend: "local-fs", blobRef, sha256, sizeBytes: input.content.byteLength, metadata: {} };
  };
  return {
    values,
    store: {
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
    }
  };
}

function digest(value: Buffer): string {
  return createHash("sha256").update(value).digest("hex");
}

function close(server: Server): Promise<void> {
  return new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}
