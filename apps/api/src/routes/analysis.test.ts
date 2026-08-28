import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import type { AnalysisWorkspaceResponse } from "#shared/analysis";
import type { PlatformAnalysisService } from "../core/runtime/platform_runtime_services.js";
import type {
  PlatformAuthSessionResponse,
  PlatformAuthService,
  PlatformAuthUser
} from "../platform/identity/platform_auth.js";
import type {
  PlatformProjectRecord,
  PlatformProjectResourceRecord,
  PlatformProjectRole,
  PlatformProjectService
} from "../platform/projects/platform_project_contract.js";
import { handleAnalysisRoutes } from "./analysis.js";

type JsonObject = Record<string, unknown>;

interface ApiResponse {
  status: number;
  body: JsonObject;
}

interface ApiRequestOptions {
  headers?: Record<string, string>;
}

type ProjectAccessRead = {
  operation: "getProject" | "getResource" | "listResources";
  projectId: string;
  actor?: string;
  unrestricted?: boolean;
};

describe("analysis routes", () => {
  it("requires authenticated access for global Analysis workspace reads", async () => {
    let workspaceReads = 0;

    await withAnalysisApi(async ({ request }) => {
      const response = await request("/api/analysis");
      assert.equal(response.status, 401);
      assert.equal(response.body.error, "authentication required");
      assert.equal(workspaceReads, 0);
    }, {
      analysis: {
        workspace: async () => {
          workspaceReads += 1;
          return analysisWorkspaceResponse();
        }
      }
    });

    await withAnalysisApi(async ({ request }) => {
      const response = await request("/api/analysis");
      assert.equal(response.status, 403);
      assert.equal(response.body.error, "analysis global access requires platform admin permission");
      assert.equal(workspaceReads, 0);
    }, {
      analysis: {
        workspace: async () => {
          workspaceReads += 1;
          return analysisWorkspaceResponse();
        }
      },
      auth: authService("route-viewer")
    });

    await withAnalysisApi(async ({ request }) => {
      const response = await request("/api/analysis");
      assert.equal(response.status, 200);
      assert.equal(response.body.kind, "analysis_workspace");
      assert.equal(workspaceReads, 1);
    }, {
      analysis: {
        workspace: async () => {
          workspaceReads += 1;
          return analysisWorkspaceResponse();
        }
      },
      auth: authService("platform-admin", ["platform.admin"])
    });
  });

  it("checks project resource access before scoped Analysis workspace reads", async () => {
    const reads: Array<{ projectId: string; actor?: string }> = [];
    let workspaceOptions: Parameters<PlatformAnalysisService["workspace"]>[0] | undefined;

    await withAnalysisApi(async ({ request }) => {
      const response = await request("/api/analysis?projectId=project-one&resourceId=file-one&resourceType=upload-files");
      assert.equal(response.status, 200);
      assert.equal(response.body.kind, "analysis_workspace");
      assert.deepEqual(workspaceOptions, {
        locale: undefined,
        mode: "read",
        organizationId: "platform",
        principal: {
          attributes: {
            organizationId: "platform",
            spaceId: "platform-default",
            userId: "route-viewer"
          },
          displayName: "route-viewer",
          id: "route-viewer",
          organizationIds: ["platform"],
          source: "verified_session"
        },
        projectId: "project-one",
        resourceId: "file-one",
        resourceType: "upload-files",
        persistObjectSets: false,
        spaceId: "platform-default"
      });
      assert.deepEqual(reads, [
        { projectId: "project-one", actor: "route-viewer" }
      ]);
    }, {
      analysis: {
        workspace: async (options) => {
          workspaceOptions = options;
          return analysisWorkspaceResponse();
        }
      },
      auth: authService("route-viewer"),
      projects: projectServiceForAnalysis(reads)
    });
  });

  it("rejects missing, mismatched, and archived Analysis project resources", async () => {
    const reads: Array<{ projectId: string; actor?: string }> = [];
    let workspaceReads = 0;

    await withAnalysisApi(async ({ request }) => {
      let response = await request("/api/analysis?resourceId=file-one");
      assert.equal(response.status, 400);
      assert.equal(response.body.error, "analysis project resource scope requires projectId");

      response = await request("/api/analysis?projectId=project-one&resourceId=missing&resourceType=upload-files");
      assert.equal(response.status, 404);
      assert.equal(response.body.error, "analysis project resource not found");

      response = await request("/api/analysis?projectId=project-one&resourceId=file-one&resourceType=runtime-analysis");
      assert.equal(response.status, 409);
      assert.equal(response.body.error, "analysis project resource type mismatch");

      response = await request("/api/analysis?projectId=project-one&resourceId=archived-one&resourceType=upload-files");
      assert.equal(response.status, 410);
      assert.equal(response.body.error, "analysis project resource is archived");

      assert.equal(workspaceReads, 0);
      assert.equal(reads.length, 3);
    }, {
      analysis: {
        workspace: async () => {
          workspaceReads += 1;
          return analysisWorkspaceResponse();
        }
      },
      auth: authService("route-viewer"),
      projects: projectServiceForAnalysis(reads)
    });
  });

  it("uses authenticated session principals for scoped Analysis project reads", async () => {
    const outsiderReads: ProjectAccessRead[] = [];
    let workspaceReads = 0;

    await withAnalysisApi(async ({ request }) => {
      const response = await request("/api/analysis?projectId=project-one&resourceId=file-one&resourceType=upload-files", {
        headers: { "X-Platform-Principal": "member_user" }
      });

      assert.equal(response.status, 403);
      assert.equal(response.body.error, "analysis project access is forbidden");
      assert.equal(workspaceReads, 0);
      assert.deepEqual(outsiderReads, [{
        operation: "getProject",
        projectId: "project-one",
        actor: "outsider_user"
      }]);
    }, {
      analysis: {
        workspace: async () => {
          workspaceReads += 1;
          return analysisWorkspaceResponse();
        }
      },
      auth: authService("outsider_user"),
      projects: projectAccessService(outsiderReads, "viewer", "member_user")
    });

    const memberReads: ProjectAccessRead[] = [];
    await withAnalysisApi(async ({ request }) => {
      const response = await request("/api/analysis?projectId=project-one&resourceId=file-one&resourceType=upload-files", {
        headers: { "X-Platform-Principal": "outsider_user" }
      });

      assert.equal(response.status, 200);
      assert.equal(response.body.kind, "analysis_workspace");
      assert.deepEqual(memberReads, [
        {
          operation: "getProject",
          projectId: "project-one",
          actor: "member_user"
        },
        {
          operation: "getResource",
          projectId: "project-one",
          actor: "member_user"
        }
      ]);
    }, {
      analysis: {
        workspace: async () => analysisWorkspaceResponse()
      },
      auth: authService("member_user"),
      projects: projectAccessService(memberReads, "viewer", "member_user")
    });
  });
});

async function withAnalysisApi(
  run: (context: { request: (path: string, options?: ApiRequestOptions) => Promise<ApiResponse> }) => Promise<void>,
  services: {
    analysis: PlatformAnalysisService;
    projects?: PlatformProjectService;
    auth?: PlatformAuthService;
  }
) {
  const server = createServer((request, response) => {
    void (async () => {
      const handled = await handleAnalysisRoutes(
        request,
        response,
        new URL(request.url ?? "/", "http://127.0.0.1"),
        services
      );
      if (!handled) {
        response.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
        response.end(JSON.stringify({ error: "not found" }));
      }
    })().catch((error: unknown) => {
      response.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
    });
  });

  try {
    await listen(server);
    const { port } = server.address() as AddressInfo;
    await run({
      request: async (path, options = {}) => {
        const response = await fetch(`http://127.0.0.1:${port}${path}`, {
          headers: options.headers
        });
        return {
          status: response.status,
          body: await response.json() as JsonObject
        };
      }
    });
  } finally {
    await close(server);
  }
}

function authService(userId: string, permissions: string[] = []): PlatformAuthService {
  const user = authUser(userId);
  const issuedAt = "2026-06-05T00:00:00.000Z";
  const session: PlatformAuthSessionResponse = {
    ok: true,
    authenticated: true,
    user: {
      ...user,
      permissions
    },
    principal: {
      id: user.userId,
      displayName: user.displayName,
      roles: user.roles,
      groups: user.groups,
      permissions,
      organizationIds: ["platform"],
      attributes: {
        organizationId: "platform",
        spaceId: "platform-default"
      },
      source: "verified_session"
    },
    session: {
      sessionId: `session-${userId}`,
      userId,
      organizationId: "platform",
      spaceId: "platform-default",
      issuedAt,
      expiresAt: "2026-06-06T00:00:00.000Z",
      lastSeenAt: issuedAt,
      credentialSource: "cookie",
      authenticationMethods: ["password", "totp"],
      assurance: "multi_factor"
    },
    auth: {
      ok: true
    }
  } as unknown as PlatformAuthSessionResponse;
  return {
    currentSession: async () => session
  } as unknown as PlatformAuthService;
}

function authUser(userId: string): PlatformAuthUser {
  return {
    userId,
    username: userId,
    displayName: userId,
    status: "active",
    roles: [],
    groups: [],
    permissions: [],
    createdAt: "2026-06-05T00:00:00.000Z",
    updatedAt: "2026-06-05T00:00:00.000Z"
  };
}

function analysisWorkspaceResponse(): AnalysisWorkspaceResponse {
  return {
    ok: true,
    kind: "analysis_workspace",
    generatedAt: "2026-06-01T00:00:00.000Z",
    ontologyVersion: "test",
    summary: {
      objectTypes: 0,
      links: 0,
      dataSources: 0,
      queryPatterns: 0,
      scenarios: 0,
      savedObjectSets: 0,
      totalSamples: 0
    },
    objectMetrics: [],
    relationshipMetrics: [],
    scenarioMetrics: [],
    objects: [],
    relationships: [],
    scenarios: [],
    warnings: []
  };
}

function projectAccessService(
  reads: ProjectAccessRead[],
  role: PlatformProjectRole,
  memberUserId: string
): PlatformProjectService {
  const unused = async (): Promise<never> => {
    throw new Error("not used");
  };
  return {
    listProjects: unused,
    getProject: async (projectId, options = {}) => {
      reads.push({
        operation: "getProject",
        projectId,
        ...(options.actor ? { actor: options.actor } : {}),
        ...(options.unrestricted ? { unrestricted: true } : {})
      });
      return {
        ok: true,
        kind: "platform_project",
        generatedAt: "2026-06-05T00:00:00.000Z",
        project: options.unrestricted || options.actor === memberUserId
          ? projectRecord(projectId, memberUserId, role)
          : null
      };
    },
    createProject: unused,
    listProjectMembers: unused,
    updateProjectMember: unused,
    removeProjectMember: unused,
    listResourceTypes: unused,
    listResources: async (projectId, options = {}) => {
      reads.push({
        operation: "listResources",
        projectId,
        ...(options.actor ? { actor: options.actor } : {}),
        ...(options.unrestricted ? { unrestricted: true } : {})
      });
      return {
        ok: true,
        kind: "platform_project_resources",
        generatedAt: "2026-06-05T00:00:00.000Z",
        total: options.unrestricted || options.actor === memberUserId ? 1 : 0,
        items: options.unrestricted || options.actor === memberUserId ? [projectResource()] : [],
        page: { limit: 100, nextCursor: null }};
    },
    getResource: async (projectId, resourceId, options = {}) => {
      reads.push({
        operation: "getResource",
        projectId,
        ...(options.actor ? { actor: options.actor } : {}),
        ...(options.unrestricted ? { unrestricted: true } : {})
      });
      return {
        ok: true,
        kind: "platform_project_resource",
        generatedAt: "2026-06-05T00:00:00.000Z",
        resource: projectResource({ projectId, resourceId })
      };
    },
    createResource: unused,
    updateResource: unused,
    archiveResource: unused,
    listResourceFiles: unused,
    readResourceFile: unused
  };
}

function projectRecord(projectId: string, memberUserId: string, role: PlatformProjectRole): PlatformProjectRecord {
  return {
    projectId,
    name: "Project One",
    portfolio: "Tests",
    role: "owner",
    status: "active",
    icon: "folder-close",
    createdAt: "2026-06-05T00:00:00.000Z",
    createdBy: "owner_user",
    updatedAt: "2026-06-05T00:00:00.000Z",
    updatedBy: "owner_user",
    tags: [],
    members: [{
      principalId: memberUserId,
      role,
      addedAt: "2026-06-05T00:00:00.000Z",
      addedBy: "owner_user"
    }]
  };
}

function projectServiceForAnalysis(reads: Array<{ projectId: string; actor?: string }>): PlatformProjectService {
  const unused = async (): Promise<never> => {
    throw new Error("not used");
  };
  return {
    listProjects: unused,
    getProject: async (projectId, options = {}) => ({
      ok: true,
      kind: "platform_project",
      generatedAt: "2026-06-01T00:00:00.000Z",
      project: options.actor ? projectRecord(projectId, options.actor, "viewer") : null
    }),
    createProject: unused,
    listProjectMembers: unused,
    updateProjectMember: unused,
    removeProjectMember: unused,
    listResourceTypes: unused,
    listResources: async (projectId, options = {}) => {
      reads.push({
        projectId,
        ...(options.actor ? { actor: options.actor } : {})
      });
      if (!options.actor) {
        const error = new Error("project resource read is forbidden") as Error & { status?: number };
        error.status = 403;
        throw error;
      }
      return {
        ok: true,
        kind: "platform_project_resources",
        generatedAt: "2026-06-01T00:00:00.000Z",
        total: 2,
        items: [
          projectResource(),
          projectResource({
            resourceId: "archived-one",
            status: "archived"
          })
        ],
        page: { limit: 100, nextCursor: null }};
    },
    getResource: async (projectId, resourceId, options = {}) => {
      reads.push({
        projectId,
        ...(options.actor ? { actor: options.actor } : {})
      });
      if (!options.actor) {
        const error = new Error("project resource read is forbidden") as Error & { status?: number };
        error.status = 403;
        throw error;
      }
      const resource = [
        projectResource(),
        projectResource({ resourceId: "archived-one", status: "archived" })
      ].find((candidate) => candidate.projectId === projectId && candidate.resourceId === resourceId);
      if (!resource) {
        const error = new Error("project resource not found") as Error & { status?: number };
        error.status = 404;
        throw error;
      }
      return {
        ok: true,
        kind: "platform_project_resource",
        generatedAt: "2026-06-01T00:00:00.000Z",
        resource
      };
    },
    createResource: unused,
    updateResource: unused,
    archiveResource: unused,
    listResourceFiles: unused,
    readResourceFile: unused
  };
}

function projectResource(patch: Partial<PlatformProjectResourceRecord> = {}): PlatformProjectResourceRecord {
  return {
    resourceId: "file-one",
    projectId: "project-one",
    name: "Sales.csv",
    kind: "file",
    resourceType: "upload-files",
    status: "active",
    icon: "th",
    createdAt: "2026-06-01T00:00:00.000Z",
    createdBy: "route-owner",
    updatedAt: "2026-06-01T00:00:00.000Z",
    updatedBy: "route-owner",
    fileNames: ["Sales.csv"],
    fileCount: 1,
    tags: [],
    metadata: {},
    ...patch
  };
}

function listen(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.listen(0, "127.0.0.1", () => resolve());
    server.once("error", reject);
  });
}

function close(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
}
