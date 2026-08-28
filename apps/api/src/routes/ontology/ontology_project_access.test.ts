import assert from "node:assert/strict";
import type { IncomingMessage } from "node:http";
import { describe, it } from "node:test";
import type { PlatformAuthSessionResponse } from "#shared/identity";
import {
  PLATFORM_PERMISSION_ONTOLOGY_EDIT,
  PLATFORM_PERMISSION_ONTOLOGY_OBJECT_SECURITY_MANAGE,
  PLATFORM_PERMISSION_ONTOLOGY_PUBLISH,
  PLATFORM_PERMISSION_ONTOLOGY_REVIEW,
  type PlatformAuthService
} from "../../platform/identity/platform_auth.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectOntologyCapability,
  PlatformProjectOntologyResourceAccessPolicy,
  PlatformProjectRecord,
  PlatformProjectRole,
  PlatformProjectService
} from "../../platform/projects/platform_project_contract.js";
import {
  requireRouteOntologyProjectAccess,
  requireRouteOntologyProjectResourcesAccess,
  requireRouteOntologyProjectResourcesViewAccess,
  type OntologyProjectCapability
} from "./ontology_project_access.js";

describe("requireRouteOntologyProjectAccess", () => {
  it("requires project owners to retain the matching account permission", async () => {
    for (const [capability, permission] of permissionCases()) {
      await assert.rejects(
        () => requireAccess("owner-user", "owner", [], capability),
        errorWithStatus(403, `ontology ${capability} requires matching account and project ontology ${capability} permission`)
      );
      const access = await requireAccess("owner-user", "owner", [permission], capability);
      assert.equal(access.actor, "owner-user");
    }
  });

  it("requires an explicit matching capability for ordinary project members", async () => {
    for (const [capability, permission] of permissionCases()) {
      await assert.rejects(
        () => requireAccess("member-user", "member", [], capability),
        errorWithStatus(403, `ontology ${capability} requires matching account and project ontology ${capability} permission`)
      );
      const access = await requireAccess("member-user", "member", [permission], capability);
      assert.equal(access.actor, "member-user");
    }
  });

  it("does not let one ontology capability imply another", async () => {
    await assert.rejects(
      () => requireAccess("editor-user", "member", [PLATFORM_PERMISSION_ONTOLOGY_EDIT], "publish"),
      errorWithStatus(403, "ontology publish requires matching account and project ontology publish permission")
    );
  });

  it("does not let an account-wide permission leak into a project without delegation", async () => {
    await assert.rejects(
      () => requireAccess(
        "editor-user",
        "member",
        [PLATFORM_PERMISSION_ONTOLOGY_EDIT],
        "edit",
        "editor-user",
        []
      ),
      errorWithStatus(403, "ontology edit requires matching account and project ontology edit permission")
    );
  });

  it("intersects ontology capability with project write access", async () => {
    await assert.rejects(
      () => requireAccess("viewer-user", "viewer", [PLATFORM_PERMISSION_ONTOLOGY_PUBLISH], "publish"),
      errorWithStatus(403, "ontology publish project write access is forbidden")
    );
  });

  it("requires platform administrators to hold project-side ontology authority", async () => {
    await assert.rejects(
      () => requireAccess("platform-admin", "viewer", ["platform.admin"], "publish", "different-user"),
      errorWithStatus(403, "ontology publish requires matching account and project ontology publish permission")
    );
    const access = await requireAccess("platform-admin", "member", ["platform.admin"], "publish");
    assert.equal(access.unrestricted, true);
  });

  it("does not treat project-wide administration as ontology authority", async () => {
    await assert.rejects(
      () => requireAccess("project-manager", "viewer", ["project.manage"], "publish", "different-user"),
      errorWithStatus(403, "ontology publish requires matching account and project ontology publish permission")
    );
  });

  it("requires a matching resource grant for restricted Object Type mutations", async () => {
    const restricted: PlatformProjectOntologyResourceAccessPolicy[] = [{
      resourceKind: "object_type",
      resourceId: "SensitiveAsset",
      inheritance: "restricted",
      grants: [{ principalId: "member-user", capabilities: ["view"] }]
    }];
    await assert.rejects(
      () => requireAccess(
        "member-user",
        "member",
        [PLATFORM_PERMISSION_ONTOLOGY_EDIT],
        "edit",
        "member-user",
        [PLATFORM_PERMISSION_ONTOLOGY_EDIT],
        restricted,
        { resourceKind: "object_type", resourceId: "SensitiveAsset" }
      ),
      errorWithStatus(403, "ontology edit requires matching account and project ontology edit permission")
    );
    restricted[0]!.grants[0]!.capabilities.push("ontology.edit");
    const access = await requireAccess(
      "member-user",
      "member",
      [PLATFORM_PERMISSION_ONTOLOGY_EDIT],
      "edit",
      "member-user",
      [PLATFORM_PERMISSION_ONTOLOGY_EDIT],
      restricted,
      { resourceKind: "object_type", resourceId: "SensitiveAsset" }
    );
    assert.equal(access.actor, "member-user");
  });

  it("fails a multi-resource mutation when any selected resource lacks the capability", async () => {
    const resourceAccess: PlatformProjectOntologyResourceAccessPolicy[] = [
      restrictedResource("object_type", "AllowedAsset", ["view", PLATFORM_PERMISSION_ONTOLOGY_EDIT]),
      restrictedResource("link_type", "RestrictedLink", ["view"])
    ];
    const request = {} as IncomingMessage;
    await assert.rejects(
      () => requireRouteOntologyProjectResourcesAccess(request, {
        auth: authService(sessionResponse("member-user", [PLATFORM_PERMISSION_ONTOLOGY_EDIT])),
        projects: projectService("member", "member-user", [PLATFORM_PERMISSION_ONTOLOGY_EDIT], resourceAccess),
        scope: { projectId: "project-one" },
        capability: "edit",
        area: "ontology batch edit",
        resources: [
          { resourceKind: "object_type", resourceId: "AllowedAsset" },
          { resourceKind: "link_type", resourceId: "RestrictedLink" }
        ]
      }),
      errorWithStatus(403, "ontology batch edit requires ontology edit permission for link_type RestrictedLink")
    );
  });

  it("loads project and session once for a large multi-resource decision", async () => {
    let sessionReads = 0;
    let projectReads = 0;
    const auth = authService(sessionResponse("member-user", [PLATFORM_PERMISSION_ONTOLOGY_EDIT]));
    auth.currentSession = async () => {
      sessionReads += 1;
      return sessionResponse("member-user", [PLATFORM_PERMISSION_ONTOLOGY_EDIT]);
    };
    const projects = projectService("member", "member-user", [PLATFORM_PERMISSION_ONTOLOGY_EDIT]);
    const getProject = projects.getProject.bind(projects);
    projects.getProject = async (...args) => {
      projectReads += 1;
      return getProject(...args);
    };
    await requireRouteOntologyProjectResourcesAccess({} as IncomingMessage, {
      auth,
      projects,
      scope: { projectId: "project-one" },
      capability: "edit",
      resources: Array.from({ length: 500 }, (_, index) => ({
        resourceKind: "object_type" as const,
        resourceId: `Asset${index}`
      }))
    });
    assert.equal(sessionReads, 1);
    assert.equal(projectReads, 1);
  });

  it("conceals restricted resources from metadata preflight reads", async () => {
    const resourceAccess = [restrictedResource("object_type", "SensitiveAsset", [])];
    await assert.rejects(
      () => requireRouteOntologyProjectResourcesViewAccess({} as IncomingMessage, {
        auth: authService(sessionResponse("member-user", [])),
        projects: projectService("member", "member-user", [], resourceAccess),
        scope: { projectId: "project-one" },
        area: "ontology preflight",
        resources: [{ resourceKind: "object_type", resourceId: "SensitiveAsset" }]
      }),
      errorWithStatus(404, "ontology preflight resource was not found")
    );
  });
});

function restrictedResource(
  resourceKind: "object_type" | "link_type",
  resourceId: string,
  capabilities: PlatformProjectOntologyResourceAccessPolicy["grants"][number]["capabilities"]
): PlatformProjectOntologyResourceAccessPolicy {
  return {
    resourceKind,
    resourceId,
    inheritance: "restricted",
    grants: [{ principalId: "member-user", capabilities }]
  };
}

function permissionCases(): Array<[OntologyProjectCapability, string]> {
  return [
    ["edit", PLATFORM_PERMISSION_ONTOLOGY_EDIT],
    ["manageObjectSecurity", PLATFORM_PERMISSION_ONTOLOGY_OBJECT_SECURITY_MANAGE],
    ["review", PLATFORM_PERMISSION_ONTOLOGY_REVIEW],
    ["publish", PLATFORM_PERMISSION_ONTOLOGY_PUBLISH]
  ];
}

async function requireAccess(
  userId: string,
  role: PlatformProjectRole,
  permissions: string[],
  capability: OntologyProjectCapability,
  projectMemberId = userId,
  projectCapabilities: PlatformProjectOntologyCapability[] = [
    PLATFORM_PERMISSION_ONTOLOGY_EDIT,
    PLATFORM_PERMISSION_ONTOLOGY_OBJECT_SECURITY_MANAGE,
    PLATFORM_PERMISSION_ONTOLOGY_REVIEW,
    PLATFORM_PERMISSION_ONTOLOGY_PUBLISH
  ],
  resourceAccess: PlatformProjectOntologyResourceAccessPolicy[] = [],
  resource?: { resourceKind: "object_type" | "link_type"; resourceId: string }
) {
  return requireRouteOntologyProjectAccess({} as IncomingMessage, {
    auth: authService(sessionResponse(userId, permissions)),
    projects: projectService(role, projectMemberId, projectCapabilities, resourceAccess),
    scope: { projectId: "project-one" },
    capability,
    area: `ontology ${capability}`,
    resource
  });
}

function authService(response: PlatformAuthSessionResponse): PlatformAuthService {
  return { currentSession: async () => response } as unknown as PlatformAuthService;
}

function sessionResponse(userId: string, permissions: string[]): PlatformAuthSessionResponse {
  const now = new Date(0).toISOString();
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
      permissions,
      organizationId: "platform",
      defaultSpaceId: "platform-default",
      createdAt: now,
      updatedAt: now
    },
    principal: { id: userId, permissions, source: "verified_session" },
    session: {
      sessionId: `session-${userId}`,
      userId,
      organizationId: "platform",
      spaceId: "platform-default",
      issuedAt: now,
      expiresAt: now,
      lastSeenAt: now,
      credentialSource: "cookie"
    },
    auth: {
      ok: true,
      kind: "platform_auth_status",
      generatedAt: now,
      enabled: true,
      requireLogin: true,
      bootstrapRequired: false,
      users: { total: 1, active: 1, disabled: 0 },
      sessions: { active: 1 },
      persistence: { backend: "postgres" },
      cookie: { name: "session", secure: false, sameSite: "Lax", httpOnly: true, maxAgeSeconds: 3600 }
    }
  };
}

function projectService(
  role: PlatformProjectRole,
  memberUserId: string,
  capabilities: PlatformProjectOntologyCapability[],
  resourceAccess: PlatformProjectOntologyResourceAccessPolicy[] = []
): PlatformProjectService {
  return {
    getProject: async (projectId: string, options: PlatformProjectAccessOptions = {}) => ({
      ok: true,
      kind: "platform_project",
      generatedAt: new Date(0).toISOString(),
      project: options.unrestricted || options.actor === memberUserId
        ? projectRecord(projectId, memberUserId, role, capabilities, resourceAccess)
        : null
    })
  } as unknown as PlatformProjectService;
}

function projectRecord(
  projectId: string,
  memberUserId: string,
  role: PlatformProjectRole,
  capabilities: PlatformProjectOntologyCapability[],
  resourceAccess: PlatformProjectOntologyResourceAccessPolicy[] = []
): PlatformProjectRecord {
  const now = new Date(0).toISOString();
  return {
    projectId,
    name: "Project One",
    portfolio: "Tests",
    role: "owner",
    status: "active",
    icon: "folder-close",
    createdAt: now,
    createdBy: "owner-user",
    updatedAt: now,
    updatedBy: "owner-user",
    tags: [],
    ...(resourceAccess.length ? { ontologyResourceAccess: resourceAccess } : {}),
    members: [{
      principalId: memberUserId,
      role,
      capabilities,
      addedAt: now,
      addedBy: "owner-user"
    }]
  };
}

function errorWithStatus(status: number, message: string): (error: unknown) => boolean {
  return (error: unknown) => {
    assert.equal((error as { status?: number }).status, status);
    assert.equal((error as Error).message, message);
    return true;
  };
}
