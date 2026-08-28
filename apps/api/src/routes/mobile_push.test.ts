import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import type { PlatformMobilePushService } from "../platform/mobile/platform_mobile_push_service.js";
import { handleMobilePushRoutes } from "./mobile_push.js";

describe("mobile push routes", () => {
  it("binds registrations to the authenticated native device and tenant", async () => {
    const calls: string[] = [];
    await withRoutes(nativeAuth(), pushService(calls), async (request) => {
      const rejected = await request("/api/mobile/push-registrations", {
        method: "PUT",
        body: { ...registrationBody(), deviceId: "other-device" }
      });
      assert.equal(rejected.status, 403);

      const created = await request("/api/mobile/push-registrations", {
        method: "PUT",
        body: registrationBody()
      });
      assert.equal(created.status, 200);
      assert.equal(created.body.kind, "platform_mobile_push_registration");

      const listed = await request("/api/mobile/push-registrations");
      assert.equal(listed.status, 200);
      assert.equal(listed.body.kind, "platform_mobile_push_registrations");

      const removed = await request("/api/mobile/push-registrations/mpr-one", {
        method: "DELETE",
        body: { expectedUpdatedAt: "2026-08-24T00:00:00.000Z" }
      });
      assert.equal(removed.status, 200);
    });
    assert.deepEqual(calls, [
      "register:user-one:org-acme:space-operations:ios-device-001",
      "list:user-one:org-acme:space-operations",
      "unregister:mpr-one:2026-08-24T00:00:00.000Z:user-one:org-acme:space-operations"
    ]);
  });

  it("rejects cookie sessions and malformed provider tokens", async () => {
    await withRoutes(nativeAuth("cookie"), pushService([]), async (request) => {
      assert.equal((await request("/api/mobile/push-registrations")).status, 403);
    });
    await withRoutes(nativeAuth(), pushService([]), async (request) => {
      const malformed = await request("/api/mobile/push-registrations", {
        method: "PUT",
        body: { ...registrationBody(), token: "not-an-apns-token" }
      });
      assert.equal(malformed.status, 400);
      assert.equal(malformed.body.code, "INVALID_REQUEST_SCHEMA");
    });
  });
});

function nativeAuth(credentialSource: "bearer" | "cookie" = "bearer"): PlatformAuthService {
  return {
    currentSession: async () => ({
      ok: true,
      authenticated: true,
      user: {
        userId: "user-one",
        username: "operator",
        displayName: "Operator",
        status: "active",
        roles: [],
        groups: [],
        permissions: [],
        organizationId: "org-acme",
        defaultSpaceId: "space-operations",
        createdAt: "2026-08-24T00:00:00.000Z",
        updatedAt: "2026-08-24T00:00:00.000Z"
      },
      principal: { id: "user-one", displayName: "Operator", source: "verified_session", roles: [], groups: [], permissions: [] },
      session: {
        sessionId: "session-one",
        userId: "user-one",
        organizationId: "org-acme",
        spaceId: "space-operations",
        issuedAt: "2026-08-24T00:00:00.000Z",
        expiresAt: "2026-08-25T00:00:00.000Z",
        lastSeenAt: "2026-08-24T00:00:00.000Z",
        active: true,
        current: true,
        credentialSource,
        nativeDevice: { deviceId: "ios-device-001", platform: "ios", appId: "com.example.foundry" }
      },
      auth: { ok: true, kind: "platform_auth_status", generatedAt: "2026-08-24T00:00:00.000Z", enabled: true }
    })
  } as unknown as PlatformAuthService;
}

function pushService(calls: string[]): PlatformMobilePushService {
  const registration = {
    registrationId: "mpr-one",
    userId: "user-one",
    deviceId: "ios-device-001",
    appId: "com.example.foundry",
    provider: "apns" as const,
    environment: "sandbox" as const,
    status: "active" as const,
    tokenFingerprint: "sha256:1234",
    topics: [],
    createdAt: "2026-08-24T00:00:00.000Z",
    updatedAt: "2026-08-24T00:00:00.000Z"
  };
  return {
    register: async (request, actor, tenant) => {
      calls.push(`register:${actor.userId}:${tenant.organizationId}:${tenant.spaceId}:${request.deviceId}`);
      return { ok: true, kind: "platform_mobile_push_registration", registration };
    },
    list: async (actor, tenant) => {
      calls.push(`list:${actor.userId}:${tenant.organizationId}:${tenant.spaceId}`);
      return { ok: true, kind: "platform_mobile_push_registrations", registrations: [registration] };
    },
    unregister: async (registrationId, expectedUpdatedAt, actor, tenant) => {
      calls.push(`unregister:${registrationId}:${expectedUpdatedAt}:${actor.userId}:${tenant.organizationId}:${tenant.spaceId}`);
      return { ok: true, kind: "platform_mobile_push_registration", registration: { ...registration, status: "revoked" } };
    }
  };
}

function registrationBody() {
  return {
    deviceId: "ios-device-001",
    appId: "com.example.foundry",
    provider: "apns",
    environment: "sandbox",
    token: "a".repeat(64)
  };
}

async function withRoutes(
  auth: PlatformAuthService,
  push: PlatformMobilePushService,
  task: (request: (path: string, options?: { method?: string; body?: unknown }) => Promise<{ status: number; body: Record<string, unknown> }>) => Promise<void>
) {
  const server = createServer(async (incoming, response) => {
    const url = new URL(incoming.url ?? "/", "http://127.0.0.1");
    if (await handleMobilePushRoutes(incoming, response, url, { auth, push })) return;
    response.writeHead(404).end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  try {
    await task(async (path, options = {}) => {
      const response = await fetch(`http://127.0.0.1:${port}${path}`, {
        method: options.method ?? "GET",
        headers: { "content-type": "application/json" },
        body: options.body === undefined ? undefined : JSON.stringify(options.body)
      });
      return { status: response.status, body: await response.json() as Record<string, unknown> };
    });
  } finally {
    await close(server);
  }
}

function close(server: Server): Promise<void> {
  return new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}
