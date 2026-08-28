import assert from "node:assert/strict";
import { IncomingMessage } from "node:http";
import { describe, it } from "node:test";
import type { PlatformAuthSessionResponse } from "#shared/identity";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import { PLATFORM_PERMISSION_PLATFORM_ADMIN } from "../platform/identity/platform_auth.js";
import {
  requireRoutePermission,
  requireRouteUser,
  requireStrongInteractiveAuthentication,
  routeSessionTenantScope
} from "./route_auth.js";

describe("route auth", () => {
  it("requires a verified platform session principal", async () => {
    await assert.rejects(
      () => requireRouteUser(request(), authService({
        ok: true,
        authenticated: true,
        user: user()
      } as unknown as PlatformAuthSessionResponse)),
      errorWithStatus(401, "authentication required")
    );

    await assert.rejects(
      () => requireRouteUser(request(), authService({
        ok: true,
        authenticated: true,
        user: user(),
        principal: {
          id: "header-user",
          displayName: "Header User",
          roles: [],
          groups: [],
          permissions: [],
          source: "unknown"
        }
      } as unknown as PlatformAuthSessionResponse)),
      errorWithStatus(401, "authentication required")
    );

    const verified = await requireRouteUser(request(), authService(verifiedSession()));
    assert.equal(verified.userId, "admin");

    const apiKey = await requireRouteUser(request(), authService(apiKeySession()));
    assert.equal(apiKey.userId, "admin");
  });

  it("checks permissions only from verified sessions", async () => {
    const verified = await requireRoutePermission(
      request(),
      authService(verifiedSession([PLATFORM_PERMISSION_PLATFORM_ADMIN])),
      "platform.admin"
    );
    assert.equal(verified.userId, "admin");

    const apiKey = await requireRoutePermission(
      request(),
      authService(apiKeySession([PLATFORM_PERMISSION_PLATFORM_ADMIN])),
      "platform.admin"
    );
    assert.equal(apiKey.userId, "admin");

    const lowAssuranceSession: PlatformAuthSessionResponse = {
      ...verifiedSession([PLATFORM_PERMISSION_PLATFORM_ADMIN]),
      session: {
        ...verifiedSession().session!,
        authenticationMethods: ["password"],
        assurance: "single_factor",
        mfaEnrollmentRequired: true
      }
    };
    assert.equal(
      (await requireRoutePermission(
        request(),
        authService(lowAssuranceSession),
        "platform.admin"
      )).userId,
      "admin"
    );
    assert.throws(
      () => requireStrongInteractiveAuthentication(lowAssuranceSession),
      errorWithStatus(403, "strong authentication is required; use a passkey or complete multi-factor authentication")
    );

    await assert.rejects(
      () => requireRoutePermission(
        request(),
        authService({
          ...verifiedSession([PLATFORM_PERMISSION_PLATFORM_ADMIN]),
          principal: {
            id: "admin",
            displayName: "Admin",
            roles: [],
            groups: [],
            permissions: [PLATFORM_PERMISSION_PLATFORM_ADMIN],
            source: "unknown"
          }
        }),
        "platform.admin"
      ),
      errorWithStatus(401, "authentication required")
    );
  });

  it("uses one immutable session snapshot throughout a request", async () => {
    const routeRequest = request();
    let reads = 0;
    const auth = {
      currentSession: async () => {
        reads += 1;
        return reads === 1
          ? verifiedSession([PLATFORM_PERMISSION_PLATFORM_ADMIN])
          : ({ ok: true, authenticated: false } as PlatformAuthSessionResponse);
      }
    } as unknown as PlatformAuthService;

    assert.equal((await requireRouteUser(routeRequest, auth)).userId, "admin");
    assert.equal((await requireRoutePermission(routeRequest, auth, PLATFORM_PERMISSION_PLATFORM_ADMIN)).userId, "admin");
    assert.equal(reads, 1);
  });

  it("requires an explicit authenticated tenant instead of falling back to the platform tenant", () => {
    assert.throws(
      () => routeSessionTenantScope(verifiedSession() as PlatformAuthSessionResponse & { user: ReturnType<typeof user> }),
      errorWithStatus(401, "authenticated tenant context is required")
    );
    assert.deepEqual(
      routeSessionTenantScope({
        ...verifiedSession(),
        session: {
          sessionId: "session-admin",
          userId: "admin",
          organizationId: "org-session",
          spaceId: "space-session",
          issuedAt: "2026-06-06T00:00:00.000Z",
          expiresAt: "2026-06-06T01:00:00.000Z",
          lastSeenAt: "2026-06-06T00:00:00.000Z",
          credentialSource: "cookie"
        }
      } as PlatformAuthSessionResponse & { user: ReturnType<typeof user> }),
      { organizationId: "org-session", spaceId: "space-session" }
    );
  });
});

function request(): IncomingMessage {
  return { headers: {} } as IncomingMessage;
}

function authService(session: PlatformAuthSessionResponse): PlatformAuthService {
  return {
    currentSession: async () => session
  } as unknown as PlatformAuthService;
}

function verifiedSession(permissions: string[] = []): PlatformAuthSessionResponse {
  return {
    ok: true,
    authenticated: true,
    user: user(permissions),
    principal: {
      id: "admin",
      displayName: "Admin",
      roles: [],
      groups: [],
      permissions,
      source: "verified_session"
    },
    session: {
      sessionId: "session-admin",
      userId: "admin",
      issuedAt: "2026-06-06T00:00:00.000Z",
      expiresAt: "2026-06-06T01:00:00.000Z",
      lastSeenAt: "2026-06-06T00:00:00.000Z",
      credentialSource: "cookie",
      authenticationMethods: ["password", "totp"],
      assurance: "multi_factor"
    }
  } as unknown as PlatformAuthSessionResponse;
}

function apiKeySession(permissions: string[] = []): PlatformAuthSessionResponse {
  return {
    ...verifiedSession(permissions),
    principal: {
      id: "admin",
      displayName: "Admin",
      roles: [],
      groups: [],
      permissions,
      source: "api_key"
    }
  } as unknown as PlatformAuthSessionResponse;
}

function user(permissions: string[] = []) {
  return {
    userId: "admin",
    username: "admin",
    displayName: "Admin",
    status: "active",
    roles: [],
    groups: [],
    permissions,
    createdAt: "2026-06-06T00:00:00.000Z",
    updatedAt: "2026-06-06T00:00:00.000Z"
  } as const;
}

function errorWithStatus(status: number, message: string) {
  return (error: unknown) => {
    assert.equal((error as { status?: number }).status, status);
    assert.equal((error as Error).message, message);
    return true;
  };
}
