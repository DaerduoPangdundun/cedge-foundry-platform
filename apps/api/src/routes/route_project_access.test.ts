import assert from "node:assert/strict";
import type { IncomingMessage } from "node:http";
import { describe, it } from "node:test";
import type { PlatformAuthSessionResponse } from "#shared/identity";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectRecord,
  PlatformProjectRole,
  PlatformProjectService
} from "../platform/projects/platform_project_contract.js";
import { requireRouteProjectAccess } from "./route_project_access.js";

describe("requireRouteProjectAccess", () => {
  it("rejects unscoped access without a verified session user", async () => {
    await assert.rejects(
      () => requireRouteProjectAccess(request(), {
        auth: authService(sessionResponse())
      }),
      errorWithStatus(401, "authentication required")
    );
  });

  it("rejects session users without a verified session principal", async () => {
    await assert.rejects(
      () => requireRouteProjectAccess(request(), {
        auth: authService({
          ...sessionResponse({ userId: "header-user" }),
          principal: {
            id: "header-user",
            source: "unknown"
          }
        } as PlatformAuthSessionResponse),
        scope: { projectId: "project-one" },
        projects: projectService("owner", "header-user")
      }),
      errorWithStatus(401, "authentication required")
    );
  });

  it("rejects unscoped access for verified users", async () => {
    await assert.rejects(
      () => requireRouteProjectAccess(request(), {
        area: "sql studio",
        auth: authService(sessionResponse({
          userId: "analyst",
          permissions: []
        }))
      }),
      errorWithStatus(400, "sql studio access requires projectId")
    );
  });

  it("rejects unscoped access for platform admins", async () => {
    await assert.rejects(
      () => requireRouteProjectAccess(request(), {
        area: "sql studio",
        auth: authService(sessionResponse({
          userId: "admin",
          permissions: ["platform.admin"]
        }))
      }),
      errorWithStatus(400, "sql studio access requires projectId")
    );
  });

  it("rejects platform admins whose verified identity has no tenant context", async () => {
    await assert.rejects(
      () => requireRouteProjectAccess(request(), {
        area: "sql studio",
        auth: authService(sessionResponse({
          userId: "admin",
          permissions: ["project.manage"]
        })),
        projects: projectService("owner", "owner_user"),
        scope: { projectId: "project-one" }
      }),
      errorWithStatus(401, "authenticated tenant context is required")
    );
  });

  it("carries the verified identity and tenant into elevated access options", async () => {
    const access = await requireRouteProjectAccess(request(), {
      area: "sql studio",
      auth: authService(sessionResponse({
        userId: "tenant-admin",
        permissions: ["project.manage"],
        organizationId: "tenant-a",
        spaceId: "space-a"
      })),
      projects: projectService("owner", "owner_user"),
      scope: { projectId: "project-one" }
    });

    assert.deepEqual(access.accessOptions, {
      actor: "tenant-admin",
      actorPermissions: ["project.manage"],
      unrestricted: true,
      elevation: {
        kind: "platform_permission",
        principalId: "tenant-admin",
        permission: "project.manage",
        reason: "project.manage"
      },
      organizationId: "tenant-a",
      spaceId: "space-a"
    });
    assert.equal(access.organizationId, "tenant-a");
    assert.equal(access.spaceId, "space-a");
  });
});

function request(): IncomingMessage {
  return {} as IncomingMessage;
}

function authService(response: PlatformAuthSessionResponse): PlatformAuthService {
  return {
    currentSession: async () => response
  } as unknown as PlatformAuthService;
}

function sessionResponse(options: {
  userId?: string;
  permissions?: string[];
  organizationId?: string;
  spaceId?: string;
} = {}): PlatformAuthSessionResponse {
  const now = new Date(0).toISOString();
  const userId = options.userId;
  return {
    ok: true,
    authenticated: Boolean(userId),
    ...(userId
      ? {
          user: {
            userId,
            username: userId,
            displayName: userId,
            status: "active",
            roles: [],
            groups: [],
            permissions: options.permissions ?? [],
            createdAt: now,
            updatedAt: now
          },
          principal: {
            id: userId,
            permissions: options.permissions ?? [],
            source: "verified_session"
          },
          session: {
            sessionId: `session-${userId}`,
            userId,
            ...(options.organizationId ? { organizationId: options.organizationId } : {}),
            ...(options.spaceId ? { spaceId: options.spaceId } : {}),
            issuedAt: now,
            expiresAt: now,
            lastSeenAt: now,
            credentialSource: "cookie"
          }
        }
      : {}),
    auth: {
      ok: true,
      kind: "platform_auth_status",
      generatedAt: now,
      enabled: true,
      requireLogin: true,
      bootstrapRequired: false,
      users: { total: userId ? 1 : 0, active: userId ? 1 : 0, disabled: 0 },
      sessions: { active: userId ? 1 : 0 },
      persistence: { backend: "postgres" },
      cookie: {
        name: "platform_session",
        secure: false,
        sameSite: "Lax",
        httpOnly: true,
        maxAgeSeconds: 3600
      }
    }
  };
}

function errorWithStatus(status: number, message: string): (error: unknown) => boolean {
  return (error: unknown) => {
    assert.equal((error as { status?: number }).status, status);
    assert.equal((error as Error).message, message);
    return true;
  };
}

function projectService(role: PlatformProjectRole, memberUserId: string): PlatformProjectService {
  return {
    getProject: async (projectId: string, options: PlatformProjectAccessOptions = {}) => ({
      ok: true,
      kind: "platform_project",
      generatedAt: new Date(0).toISOString(),
      project: options.unrestricted || options.actor === memberUserId ? projectRecord(projectId, memberUserId, role) : null
    })
  } as unknown as PlatformProjectService;
}

function projectRecord(projectId: string, memberUserId: string, role: PlatformProjectRole): PlatformProjectRecord {
  const now = new Date(0).toISOString();
  return {
    projectId,
    name: "Project One",
    portfolio: "Tests",
    role: "owner",
    status: "active",
    icon: "folder-close",
    createdAt: now,
    createdBy: "owner_user",
    updatedAt: now,
    updatedBy: "owner_user",
    tags: [],
    members: [{
      principalId: memberUserId,
      role,
      addedAt: now,
      addedBy: "owner_user"
    }]
  };
}
