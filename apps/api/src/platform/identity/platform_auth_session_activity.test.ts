import assert from "node:assert/strict";
import type { IncomingMessage } from "node:http";
import test from "node:test";
import { platformAuthAuthorizationModel, type PlatformAuthStoredSession } from "./platform_auth_model.js";
import { resolvePlatformAuthRequest } from "./platform_auth_service_helpers.js";
import { signSessionToken, tokenHash } from "./platform_auth_session_model.js";
import { PLATFORM_IDENTITY_SESSION_COOKIE } from "./platform_identity.js";

test("request authentication skips recent last-seen writes and persists an older observation", async () => {
  const secret = "session-activity-test-secret-0000000000000000";
  const now = Date.now();
  const token = signSessionToken({
    sub: "user-one",
    sid: "session-one",
    org: "org-one",
    space: "space-one",
    iat: Math.floor(now / 1000) - 60,
    exp: Math.floor(now / 1000) + 3600
  }, secret);
  const session: PlatformAuthStoredSession = {
    sessionId: "session-one",
    userId: "user-one",
    organizationId: "org-one",
    spaceId: "space-one",
    tokenHash: tokenHash(token),
    issuedAt: new Date(now - 60_000).toISOString(),
    expiresAt: new Date(now + 3_600_000).toISOString(),
    lastSeenAt: new Date(now - 30_000).toISOString(),
    credentialSource: "cookie"
  };
  const writes: string[] = [];
  const repository = {
    getSession: async () => session,
    getUser: async () => ({
      userId: "user-one",
      username: "user-one",
      usernameNormalized: "user-one",
      displayName: "User One",
      status: "active" as const,
      roles: ["operator"],
      groups: [],
      permissions: [],
      realmId: "internal",
      organizationId: "org-one",
      defaultSpaceId: "space-one",
      externalIdentities: [],
      mfa: { totpEnabled: false },
      createdAt: new Date(now - 60_000).toISOString(),
      updatedAt: new Date(now - 60_000).toISOString()
    }),
    updateSessionSeen: async (_sessionId: string, at: string) => { writes.push(at); },
    listGroups: async () => [],
    listGroupsByIds: async () => [],
    readAuthorizationModel: async () => platformAuthAuthorizationModel()
  };
  const request = {
    headers: { cookie: `${PLATFORM_IDENTITY_SESSION_COOKIE}=${encodeURIComponent(token)}` },
    socket: {}
  } as IncomingMessage;

  const recent = await resolvePlatformAuthRequest(repository as never, secret, request);
  assert.equal(recent.authenticated, true);
  assert.equal(writes.length, 0);

  session.lastSeenAt = new Date(now - 120_000).toISOString();
  const stale = await resolvePlatformAuthRequest(repository as never, secret, request);
  assert.equal(stale.authenticated, true);
  assert.equal(writes.length, 1);
});
