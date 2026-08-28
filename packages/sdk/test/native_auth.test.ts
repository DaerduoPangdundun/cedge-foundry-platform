import assert from "node:assert/strict";
import test from "node:test";
import { PlatformNativeAuth, PlatformNativeAuthError } from "../src/native_auth.js";
import type { PlatformAuthNativeTokenResponse } from "#shared/identity";

function tokenResponse(generation: number): PlatformAuthNativeTokenResponse {
  return {
    ok: true,
    tokenType: "Bearer",
    accessToken: `access-${generation}`,
    expiresIn: 900,
    expiresAt: new Date(Date.now() + 900_000).toISOString(),
    refreshToken: `refresh-${generation}`,
    refreshExpiresAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
    user: {
      userId: "user-1",
      username: "operator",
      displayName: "Operator",
      organizationId: "org-1",
      organizationIds: ["org-1"],
      groups: [],
      roles: [],
      permissions: [],
      status: "active",
      createdAt: "2026-08-24T00:00:00.000Z",
      updatedAt: "2026-08-24T00:00:00.000Z"
    },
    principal: {
      id: "user-1",
      displayName: "Operator",
      organizationIds: ["org-1"],
      groups: [],
      roles: [],
      permissions: []
    },
    session: {
      sessionId: "session-1",
      userId: "user-1",
      issuedAt: "2026-08-24T00:00:00.000Z",
      lastSeenAt: "2026-08-24T00:00:00.000Z",
      expiresAt: new Date(Date.now() + 900_000).toISOString(),
      credentialSource: "bearer",
      nativeDevice: { deviceId: "device-1", platform: "ios", deviceName: "Test phone" }
    }
  };
}

test("logs in, stores only the rotating refresh credential, and supplies the access token", async () => {
  let stored: { refreshToken: string; refreshExpiresAt: string } | null = null;
  let requestBody: unknown;
  const auth = new PlatformNativeAuth({
    baseUrl: "https://foundry.example/",
    device: { deviceId: "device-1", platform: "ios", deviceName: "Test phone" },
    storage: {
      load: async () => stored,
      save: async (value) => { stored = value; },
      clear: async () => { stored = null; }
    },
    fetchImpl: (async (_input, init) => {
      requestBody = JSON.parse(String(init?.body));
      return Response.json(tokenResponse(1));
    }) as typeof fetch
  });

  await auth.login({
    username: "operator",
    password: "secret-password",
    organizationId: "org-1",
    spaceId: "space-1"
  });
  assert.deepEqual(requestBody, {
    username: "operator",
    password: "secret-password",
    organizationId: "org-1",
    spaceId: "space-1",
    device: { deviceId: "device-1", platform: "ios", deviceName: "Test phone" }
  });
  assert.deepEqual(stored, {
    refreshToken: "refresh-1",
    refreshExpiresAt: auth.current()?.refreshExpiresAt
  });
  assert.equal(await auth.getAccessToken(), "access-1");
});

test("calls the host fetch without rebinding its receiver", async () => {
  const originalFetch = globalThis.fetch;
  let receiver: unknown;
  globalThis.fetch = function (this: unknown) {
    receiver = this;
    return Promise.resolve(Response.json(tokenResponse(1)));
  } as typeof fetch;
  try {
    const auth = new PlatformNativeAuth({
      baseUrl: "https://foundry.example",
      device: { deviceId: "device-browser", platform: "unknown" },
      storage: {
        load: async () => null,
        save: async () => undefined,
        clear: async () => undefined
      }
    });
    await auth.login({
      username: "operator",
      password: "secret-password",
      organizationId: "org-1",
      spaceId: "space-1"
    });
    assert.equal(receiver, globalThis);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("deduplicates concurrent refreshes and atomically replaces the refresh credential", async () => {
  const oldCredential = {
    refreshToken: "refresh-1",
    refreshExpiresAt: new Date(Date.now() + 86_400_000).toISOString()
  };
  let stored = oldCredential;
  let requests = 0;
  const auth = new PlatformNativeAuth({
    baseUrl: "https://foundry.example",
    device: { deviceId: "device-1", platform: "android" },
    storage: {
      load: async () => stored,
      save: async (value) => { stored = value; },
      clear: async () => { stored = oldCredential; }
    },
    fetchImpl: (async (_input, init) => {
      requests += 1;
      assert.deepEqual(JSON.parse(String(init?.body)), {
        refreshToken: "refresh-1",
        deviceId: "device-1"
      });
      return Response.json(tokenResponse(2));
    }) as typeof fetch
  });

  const [left, right] = await Promise.all([auth.getAccessToken(), auth.getAccessToken()]);
  assert.deepEqual([left, right], ["access-2", "access-2"]);
  assert.equal(requests, 1);
  assert.equal(stored.refreshToken, "refresh-2");
});

test("uses the governed bearer retry policy for authenticated platform reads", async () => {
  let stored = {
    refreshToken: "refresh-1",
    refreshExpiresAt: new Date(Date.now() + 86_400_000).toISOString()
  };
  const requests: Array<{ path: string; authorization: string | null }> = [];
  const auth = new PlatformNativeAuth({
    baseUrl: "https://foundry.example",
    device: { deviceId: "device-1", platform: "android" },
    storage: {
      load: async () => stored,
      save: async (value) => { stored = value; },
      clear: async () => undefined
    },
    fetchImpl: (async (input, init) => {
      const path = new URL(String(input)).pathname;
      requests.push({ path, authorization: new Headers(init?.headers).get("authorization") });
      if (path.endsWith("/login")) return Response.json(tokenResponse(1));
      if (path.endsWith("/refresh")) return Response.json(tokenResponse(2));
      if (requests.filter((item) => item.path === "/api/v1/projects").length === 1) {
        return Response.json({ error: "expired" }, { status: 401 });
      }
      return Response.json({ items: [{ projectId: "project-1" }] });
    }) as typeof fetch
  });

  await auth.login({
    username: "operator",
    password: "secret-password",
    organizationId: "org-1",
    spaceId: "space-1"
  });
  requests.length = 0;
  const result = await auth.requestJson<{ items: Array<{ projectId: string }> }>("/api/v1/projects");

  assert.deepEqual(result.items, [{ projectId: "project-1" }]);
  assert.deepEqual(requests, [
    { path: "/api/v1/projects", authorization: "Bearer access-1" },
    { path: "/api/v1/auth/native/refresh", authorization: null },
    { path: "/api/v1/projects", authorization: "Bearer access-2" }
  ]);
});

test("starts app-bound workspace provisioning without accepting product selection", async () => {
  const requests: Array<{ path: string; method: string; body: string | null; authorization: string | null }> = [];
  const auth = new PlatformNativeAuth({
    baseUrl: "https://foundry.example",
    device: { deviceId: "device-1", platform: "android", appId: "mainland-china-shrimp-mobile" },
    storage: {
      load: async () => null,
      save: async () => undefined,
      clear: async () => undefined
    },
    fetchImpl: (async (input, init) => {
      const path = new URL(String(input)).pathname;
      requests.push({
        path,
        method: init?.method ?? "GET",
        body: typeof init?.body === "string" ? init.body : null,
        authorization: new Headers(init?.headers).get("authorization")
      });
      if (path.endsWith("/login")) return Response.json(tokenResponse(1));
      return Response.json({
        ok: true,
        kind: "platform_mobile_workspace_provisioning",
        provisioning: {
          provisioningId: "mobile-workspace-one",
          status: "ready",
          appId: "mainland-china-shrimp-mobile",
          productId: "mainland-china-shrimp-operations",
          version: "0.1.0",
          userId: "user-1",
          organizationId: "org-1",
          spaceId: "space-1",
          attempt: 1,
          createdAt: "2026-08-25T00:00:00.000Z",
          updatedAt: "2026-08-25T00:00:00.000Z"
        }
      });
    }) as typeof fetch
  });
  await auth.login({
    username: "operator",
    password: "secret-password",
    organizationId: "org-1",
    spaceId: "space-1"
  });
  requests.length = 0;

  const response = await auth.provisionWorkspace();

  assert.equal(response.provisioning.productId, "mainland-china-shrimp-operations");
  assert.deepEqual(requests, [{
    path: "/api/v1/mobile/workspace-provisioning",
    method: "POST",
    body: "{}",
    authorization: "Bearer access-1"
  }]);
});

test("clears a rejected refresh credential", async () => {
  let cleared = false;
  const auth = new PlatformNativeAuth({
    baseUrl: "https://foundry.example",
    device: { deviceId: "device-1", platform: "android" },
    storage: {
      load: async () => ({
        refreshToken: "replayed-token",
        refreshExpiresAt: new Date(Date.now() + 86_400_000).toISOString()
      }),
      save: async () => undefined,
      clear: async () => { cleared = true; }
    },
    fetchImpl: (async () => Response.json({ error: "invalid refresh token" }, { status: 401 })) as typeof fetch
  });

  await assert.rejects(() => auth.getAccessToken(), PlatformNativeAuthError);
  assert.equal(cleared, true);
});

test("restores and revokes a server session when logout follows an app restart", async () => {
  let stored: { refreshToken: string; refreshExpiresAt: string } | null = {
    refreshToken: "refresh-1",
    refreshExpiresAt: new Date(Date.now() + 86_400_000).toISOString()
  };
  const requests: Array<{ path: string; authorization: string | null }> = [];
  const auth = new PlatformNativeAuth({
    baseUrl: "https://foundry.example",
    device: { deviceId: "device-1", platform: "ios" },
    storage: {
      load: async () => stored,
      save: async (value) => { stored = value; },
      clear: async () => { stored = null; }
    },
    fetchImpl: (async (input, init) => {
      const path = new URL(String(input)).pathname;
      requests.push({ path, authorization: new Headers(init?.headers).get("authorization") });
      return path.endsWith("/refresh")
        ? Response.json(tokenResponse(2))
        : Response.json({ ok: true });
    }) as typeof fetch
  });

  await auth.logout();

  assert.deepEqual(requests, [
    { path: "/api/v1/auth/native/refresh", authorization: null },
    { path: "/api/v1/auth/logout", authorization: "Bearer access-2" }
  ]);
  assert.equal(stored, null);
});

test("starts native SSO with the bound device and accepts the PKCE code exchange", async () => {
  let stored: { refreshToken: string; refreshExpiresAt: string } | null = null;
  const requests: Array<{ path: string; body: Record<string, unknown> }> = [];
  const auth = new PlatformNativeAuth({
    baseUrl: "https://foundry.example",
    device: { deviceId: "device-1", platform: "ios", appId: "operations-mobile" },
    storage: {
      load: async () => stored,
      save: async (value) => { stored = value; },
      clear: async () => { stored = null; }
    },
    fetchImpl: (async (input, init) => {
      const path = new URL(String(input)).pathname;
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      requests.push({ path, body });
      return path.endsWith("/start")
        ? Response.json({
            ok: true,
            protocol: "oidc",
            identitySource: {
              sourceId: "corporate",
              realmId: "corporate",
              displayName: "Corporate SSO",
              type: "oidc",
              authenticationMode: "external_sso"
            },
            redirectUrl: "https://idp.example/authorize",
            callbackUrl: "https://foundry.example/api/v1/auth/sso/corporate/callback",
            state: "state",
            nonce: "nonce",
            expiresAt: new Date(Date.now() + 600_000).toISOString()
          })
        : Response.json(tokenResponse(3));
    }) as typeof fetch
  });

  const start = await auth.startSso("corporate", {
    organizationId: "org-acme",
    spaceId: "space-lab",
    redirectUri: "foundry://auth/callback",
    codeChallenge: "A".repeat(43),
    codeChallengeMethod: "S256"
  });
  assert.equal(start.protocol, "oidc");
  assert.deepEqual(requests[0], {
    path: "/api/v1/auth/native/sso/corporate/start",
    body: {
      organizationId: "org-acme",
      spaceId: "space-lab",
      redirectUri: "foundry://auth/callback",
      codeChallenge: "A".repeat(43),
      codeChallengeMethod: "S256",
      device: { deviceId: "device-1", platform: "ios", appId: "operations-mobile" }
    }
  });

  assert.equal((await auth.exchangeSso({
    authorizationCode: "opaque-code",
    codeVerifier: "v".repeat(43)
  })).accessToken, "access-3");
  assert.deepEqual(stored, {
    refreshToken: "refresh-3",
    refreshExpiresAt: auth.current()?.refreshExpiresAt
  });
});

test("manages tenant-bound push registrations with the current native Bearer token", async () => {
  let stored: { refreshToken: string; refreshExpiresAt: string } | null = null;
  const requests: Array<{ path: string; method: string; authorization: string | null; body?: Record<string, unknown> }> = [];
  const registration = {
    registrationId: "mpr-one",
    userId: "user-one",
    deviceId: "device-1",
    appId: "operations-mobile",
    provider: "apns" as const,
    environment: "sandbox" as const,
    status: "active" as const,
    tokenFingerprint: "sha256:1234",
    topics: [],
    createdAt: "2026-08-24T00:00:00.000Z",
    updatedAt: "2026-08-24T00:00:00.000Z"
  };
  const auth = new PlatformNativeAuth({
    baseUrl: "https://foundry.example",
    device: { deviceId: "device-1", platform: "ios", appId: "operations-mobile" },
    storage: {
      load: async () => stored,
      save: async (value) => { stored = value; },
      clear: async () => { stored = null; }
    },
    fetchImpl: (async (input, init) => {
      const path = new URL(String(input)).pathname;
      requests.push({
        path,
        method: init?.method ?? "GET",
        authorization: new Headers(init?.headers).get("authorization"),
        ...(init?.body ? { body: JSON.parse(String(init.body)) as Record<string, unknown> } : {})
      });
      if (path.endsWith("/native/login")) return Response.json(tokenResponse(1));
      if (init?.method === "PUT") return Response.json({ ok: true, kind: "platform_mobile_push_registration", registration });
      if (init?.method === "DELETE") return Response.json({ ok: true, kind: "platform_mobile_push_registration", registration: { ...registration, status: "revoked" } });
      return Response.json({ ok: true, kind: "platform_mobile_push_registrations", registrations: [registration] });
    }) as typeof fetch
  });
  await auth.login({ organizationId: "org-acme", spaceId: "space-operations", usernameOrEmail: "operator", password: "secret" });
  await auth.registerPush({ provider: "apns", environment: "sandbox", token: "a".repeat(64) });
  await auth.listPushRegistrations();
  await auth.unregisterPush("mpr-one", registration.updatedAt);

  assert.deepEqual(requests.slice(1).map((item) => [item.path, item.method, item.authorization]), [
    ["/api/v1/mobile/push-registrations", "PUT", "Bearer access-1"],
    ["/api/v1/mobile/push-registrations", "GET", "Bearer access-1"],
    ["/api/v1/mobile/push-registrations/mpr-one", "DELETE", "Bearer access-1"]
  ]);
  assert.deepEqual(requests[1]?.body, {
    provider: "apns",
    environment: "sandbox",
    token: "a".repeat(64),
    deviceId: "device-1",
    appId: "operations-mobile"
  });
});

test("sends binary resumable chunks and offline mutation batches with Bearer authorization", async () => {
  let stored: { refreshToken: string; refreshExpiresAt: string } | null = null;
  const requests: Array<{ path: string; method: string; contentType: string | null; authorization: string | null; body: BodyInit | null | undefined }> = [];
  const auth = new PlatformNativeAuth({
    baseUrl: "https://foundry.example",
    device: { deviceId: "device-1", platform: "android", appId: "operations-mobile" },
    storage: {
      load: async () => stored,
      save: async (value) => { stored = value; },
      clear: async () => { stored = null; }
    },
    fetchImpl: (async (input, init) => {
      const path = new URL(String(input)).pathname;
      const headers = new Headers(init?.headers);
      requests.push({ path, method: init?.method ?? "GET", contentType: headers.get("content-type"), authorization: headers.get("authorization"), body: init?.body });
      if (path.endsWith("/native/login")) return Response.json(tokenResponse(1));
      if (path.endsWith("mutation-batches")) return Response.json({
        ok: true,
        kind: "platform_mobile_mutation_batch",
        batchId: "batch-one",
        results: [],
        summary: { applied: 0, duplicate: 0, conflict: 0, rejected: 0, retryable: 0 }
      });
      return Response.json({ ok: true, kind: "platform_mobile_upload", upload: { uploadId: "mup-one" } });
    }) as typeof fetch
  });
  await auth.login({ organizationId: "org-acme", spaceId: "space-operations", usernameOrEmail: "operator", password: "secret" });
  await auth.uploadChunk("mup-one", 0, new Uint8Array([0, 1, 2, 255]), "a".repeat(64));
  await auth.applyMutationBatch({
    batchId: "batch-one",
    mutations: [{ mutationId: "one", idempotencyKey: "stable-one", kind: "mobile.upload.cancel", payload: { uploadId: "mup-one" } }]
  });

  assert.equal(requests[1]?.contentType, "application/octet-stream");
  assert.equal(requests[1]?.authorization, "Bearer access-1");
  assert.equal(requests[2]?.contentType, "application/json");
  assert.equal(requests[2]?.authorization, "Bearer access-1");
  assert.equal(requests[2]?.path, "/api/v1/mobile/mutation-batches");
});
