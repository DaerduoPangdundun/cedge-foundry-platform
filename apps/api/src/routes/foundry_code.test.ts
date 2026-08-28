import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import type {
  CodeBuildCreateRequest,
  CodeChecksRunRequest,
  CodeProjectContext,
  CodeFile,
  CodeFileSaveRequest,
  CodeFileSaveResult,
  CodeProposalCreateRequest,
  CodeProposalResponse
} from "#shared/code";
import type { PlatformCodeService } from "../core/runtime/platform_runtime_services.js";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import type {
  PlatformProjectRecord,
  PlatformProjectRole,
  PlatformProjectService
} from "../platform/projects/platform_project_contract.js";
import { handleFoundryCodeRoutes } from "./foundry_code.js";
import { PLATFORM_PERMISSION_PLATFORM_ADMIN } from "../platform/identity/platform_auth.js";

type JsonObject = Record<string, unknown>;

interface ApiResponse {
  status: number;
  body: JsonObject;
}

interface ApiRequestOptions {
  method?: string;
  body?: unknown;
}

describe("foundry code routes", () => {
  it("enforces project membership before scoped Foundry Code reads and writes", async () => {
    const viewerCode = testCodeService();
    await withFoundryCodeApi(viewerCode.service, async ({ request }) => {
      const repos = await request("/api/foundry-code/repos?projectId=project-one&projectName=Project%20One");
      assert.equal(repos.status, 200);
      assert.deepEqual(viewerCode.listRepositoryProjectContext, projectContext());

      const blockedWrite = await request("/api/foundry-code/repos/runtime-config/file?projectId=project-one&projectName=Project%20One", {
        method: "PUT",
        body: {
          path: "pipeline.sql",
          content: "select 1",
          actor: "body-spoof"
        } satisfies CodeFileSaveRequest
      });
      assert.equal(blockedWrite.status, 403);
      assert.equal(blockedWrite.body.error, "foundry code project write access is forbidden");
      assert.equal(viewerCode.savedFileRequest, undefined);
    }, {
      auth: authService("viewer_user"),
      projects: projectService("viewer", "viewer_user")
    });

    const memberCode = testCodeService();
    await withFoundryCodeApi(memberCode.service, async ({ request }) => {
      const response = await request("/api/foundry-code/repos/runtime-config/file?projectId=project-one&projectName=Project%20One", {
        method: "PUT",
        body: {
          path: "pipeline.sql",
          content: "select 1",
          actor: "body-spoof"
        } satisfies CodeFileSaveRequest
      });

      assert.equal(response.status, 200);
      assert.equal(response.body.ok, true);
      assert.equal(memberCode.savedFileRequest?.actor, "member_user");
    }, {
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });
  });

  it("rejects scoped Foundry Code access for non-members", async () => {
    const code = testCodeService();
    await withFoundryCodeApi(code.service, async ({ request }) => {
      const response = await request("/api/foundry-code/repos?projectId=project-one");
      assert.equal(response.status, 403);
      assert.equal(response.body.error, "foundry code project access is forbidden");
      assert.equal(code.listRepositoryProjectContext, undefined);
    }, {
      auth: authService("outsider_user"),
      projects: projectService("viewer", "viewer_user")
    });
  });

  it("requires project scope for Foundry Code reads when auth is configured", async () => {
    const code = testCodeService();
    await withFoundryCodeApi(code.service, async ({ request }) => {
      const response = await request("/api/foundry-code/repos");
      assert.equal(response.status, 400);
      assert.equal(response.body.error, "foundry code read access requires projectId");
      assert.equal(code.listRepositoryProjectContext, undefined);

      const nameOnly = await request("/api/foundry-code/repos?projectName=Project%20One");
      assert.equal(nameOnly.status, 400);
      assert.equal(nameOnly.body.error, "foundry code read access requires projectId");
      assert.equal(code.listRepositoryProjectContext, undefined);
    }, {
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });
  });

  it("requires project scope for Foundry Code writes when auth is configured", async () => {
    const code = testCodeService();
    await withFoundryCodeApi(code.service, async ({ request }) => {
      const response = await request("/api/foundry-code/repos/runtime-config/file", {
        method: "PUT",
        body: {
          path: "pipeline.sql",
          content: "select 1"
        } satisfies CodeFileSaveRequest
      });

      assert.equal(response.status, 400);
      assert.equal(response.body.error, "foundry code write access requires projectId");
      assert.equal(code.savedFileRequest, undefined);

      const proposalWithNameOnly = await request("/api/foundry-code/repos/runtime-config/proposals", {
        method: "POST",
        body: {
          title: "Publish runtime update"
        }
      });
      assert.equal(proposalWithNameOnly.status, 400);
      assert.equal(proposalWithNameOnly.body.error, "foundry code write access requires projectId");
      assert.equal(code.proposalRequest, undefined);
    }, {
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });
  });

  it("verifies repository project visibility before repo-scoped Foundry Code operations", async () => {
    const code = testCodeService();
    await withFoundryCodeApi(code.service, async ({ request }) => {
      const response = await request("/api/foundry-code/repos/other-repo/file?projectId=project-one&projectName=Project%20One", {
        method: "PUT",
        body: {
          path: "pipeline.sql",
          content: "select 1"
        } satisfies CodeFileSaveRequest
      });

      assert.equal(response.status, 404);
      assert.equal(response.body.error, "foundry code repository not found in requested project scope");
      assert.equal(code.savedFileRequest, undefined);
    }, {
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });
  });

  it("requires platform admin before exposing global Foundry Code build history", async () => {
    const code = testCodeService();
    await withFoundryCodeApi(code.service, async ({ request }) => {
      let response = await request("/api/foundry-code/builds");
      assert.equal(response.status, 403);
      assert.equal(response.body.error, "foundry code global build access requires platform admin permission");

      response = await request("/api/foundry-code/builds/build-one");
      assert.equal(response.status, 403);
      assert.equal(response.body.error, "foundry code global build access requires platform admin permission");
    }, {
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });

    await withFoundryCodeApi(code.service, async ({ request }) => {
      const response = await request("/api/foundry-code/builds");
      assert.equal(response.status, 200);
      assert.deepEqual(response.body.builds, []);
    }, {
      auth: authService("admin_user", [PLATFORM_PERMISSION_PLATFORM_ADMIN]),
      projects: projectService("member", "admin_user")
    });
  });

  it("requires a verified session before exposing Foundry Code workspace metadata", async () => {
    const code = testCodeService();
    await withFoundryCodeApi(code.service, async ({ request }) => {
      const response = await request("/api/foundry-code/workspaces");
      assert.equal(response.status, 401);
      assert.equal(response.body.error, "authentication required");
    });
  });

  it("rejects unverified shared file-save requests", async () => {
    const code = testCodeService();
    await withFoundryCodeApi(code.service, async ({ request }) => {
      const response = await request("/api/foundry-code/repos/runtime-config/file", {
        method: "PUT",
        body: {
          path: "pipeline.sql",
          content: "select 1",
          actor: "foundry-web"
        } satisfies CodeFileSaveRequest
      });

      assert.equal(response.status, 401);
      assert.equal(response.body.error, "authentication required");
      assert.equal(code.savedFileRequest, undefined);
    });
  });

  it("binds canonical proposal project context from shared proposal requests", async () => {
    const code = testCodeService();
    await withFoundryCodeApi(code.service, async ({ request }) => {
      const response = await request("/api/foundry-code/repos/runtime-config/proposals", {
        method: "POST",
        body: {
          title: "Publish runtime update",
          actor: "body-spoof",
          projectContext: {
            projectId: "project-one",
            name: "Project One",
            portfolio: "Manufacturing",
            location: "/Manufacturing/Project One",
            pathSegments: ["Manufacturing", "Project One"]
          }
        } satisfies CodeProposalCreateRequest
      });

      assert.equal(response.status, 201);
      assert.equal((response.body.proposal as JsonObject).proposalId, "proposal-one");
      assert.equal(code.proposalRequest?.actor, "member_user");
      assert.deepEqual(code.proposalRequest?.projectContext, {
        projectId: "project-one",
        name: "Project One",
        portfolio: "Manufacturing",
        location: "/Manufacturing/Project One",
        pathSegments: ["Manufacturing", "Project One"]
      });
    }, {
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });
  });
});

function testCodeService(): {
  service: PlatformCodeService;
  listRepositoryProjectContext?: CodeProjectContext;
  savedFileRequest?: CodeFileSaveRequest;
  proposalRequest?: CodeProposalCreateRequest;
} {
  const state: {
    listRepositoryProjectContext?: CodeProjectContext;
    savedFileRequest?: CodeFileSaveRequest;
    proposalRequest?: CodeProposalCreateRequest;
  } = {};
  const file: CodeFile = {
    repoId: "runtime-config",
    path: "pipeline.sql",
    language: "sql",
    content: "select 1",
    size: 8,
    modifiedAt: "2026-06-03T00:00:00.000Z"
  };
  return {
    ...state,
    get listRepositoryProjectContext() {
      return state.listRepositoryProjectContext;
    },
    get savedFileRequest() {
      return state.savedFileRequest;
    },
    get proposalRequest() {
      return state.proposalRequest;
    },
    service: {
      foundry: {
        workspace: async () => ({
          ok: true,
          kind: "foundry_code_workspace",
          generatedAt: "2026-06-03T00:00:00.000Z",
          root: "",
          defaultRepoId: "runtime-config",
          capabilities: [],
          nextActions: []
        }),
        listRepositories: async (projectContext?: CodeProjectContext) => {
          state.listRepositoryProjectContext = projectContext;
          return [];
        },
        getRepository: async (repoId: string, projectContext?: CodeProjectContext) => {
          if (repoId !== "runtime-config") {
            const error = new Error("foundry code repository not found in requested project scope") as Error & { status?: number };
            error.status = 404;
            throw error;
          }
          return {
            repoId,
            name: "Runtime config",
            branch: "master",
            root: "",
            managed: true,
            provider: "postgres",
            status: "active",
            languages: ["sql"],
            updatedAt: "2026-06-03T00:00:00.000Z",
            capabilities: [],
            ...(projectContext ? { projectContext, projectId: projectContext.projectId } : {})
          };
        },
        listBranches: async () => [],
        listChecks: async () => [],
        runChecks: async (_repoId: string, _request: CodeChecksRunRequest) => ({ build: { buildId: "build-one" } as never, checks: [] }),
        getChanges: async () => ({
          repoId: "runtime-config",
          branch: "master",
          changedFiles: [],
          stagedFiles: [],
          lastCommit: null
        }),
        getTree: async () => ({ repoId: "runtime-config", path: "", recursive: true, items: [] }),
        readFile: async () => file,
        saveFile: async (_repoId: string, request: CodeFileSaveRequest): Promise<CodeFileSaveResult> => {
          state.savedFileRequest = request;
          return { ok: true, file, savedAt: "2026-06-03T00:00:00.000Z" };
        },
        listBuilds: async () => [],
        createBuild: async (_repoId: string, _request: CodeBuildCreateRequest) => ({ build: { buildId: "build-one" } as never }),
        getBuild: async () => ({ buildId: "build-one" } as never),
        getLineage: async () => ({ repoId: "runtime-config", nodes: [], edges: [], diagnostics: [] }),
        preview: async () => ({ repoId: "runtime-config", dataset: "default", rows: [] }),
        createProposal: async (_repoId: string, request: CodeProposalCreateRequest): Promise<CodeProposalResponse> => {
          state.proposalRequest = request;
          return {
            proposal: {
              proposalId: "proposal-one",
              repoId: "runtime-config",
              branch: "master",
              targetBranch: "master",
              title: request.title ?? "Proposal",
              description: request.description ?? "",
              status: "open",
              createdAt: "2026-06-03T00:00:00.000Z",
              createdBy: request.actor ?? "foundry-web",
              projectContext: request.projectContext,
              changeSummary: {
                repoId: "runtime-config",
                branch: "master",
                dirty: false,
                files: [],
                generatedAt: "2026-06-03T00:00:00.000Z",
                summary: {
                  changedFiles: 0
                }
              },
              checks: [],
              comments: [],
              reviews: []
            }
          };
        }
      }
    } as unknown as PlatformCodeService
  };
}

async function withFoundryCodeApi(
  code: PlatformCodeService,
  callback: (client: { request: (path: string, options?: ApiRequestOptions) => Promise<ApiResponse> }) => Promise<void>,
  options: { auth?: PlatformAuthService; projects?: PlatformProjectService } = {}
): Promise<void> {
  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const handled = await handleFoundryCodeRoutes(request, response, url, {
      code,
      auth: options.auth,
      projects: options.projects
    });
    if (!handled) {
      response.statusCode = 404;
      response.end(JSON.stringify({ error: "not found" }));
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address() as AddressInfo;
    await callback({
      request: (path, options = {}) => requestJson(address.port, path, options)
    });
  } finally {
    await closeServer(server);
  }
}

async function requestJson(port: number, path: string, options: ApiRequestOptions): Promise<ApiResponse> {
  const response = await fetch(`http://127.0.0.1:${port}${path}`, {
    method: options.method ?? "GET",
    headers: options.body === undefined ? undefined : { "Content-Type": "application/json" },
    body: options.body === undefined ? undefined : JSON.stringify(options.body)
  });
  const body = await response.json() as JsonObject;
  return { status: response.status, body };
}

function projectContext(): CodeProjectContext {
  return {
    projectId: "project-one",
    name: "Project One",
    portfolio: "Runtime Workspace",
    location: "/Runtime Workspace/Project One",
    pathSegments: ["Runtime Workspace", "Project One"]
  };
}

function authService(userId: string, permissions: string[] = []): PlatformAuthService {
  return {
    currentSession: async () => ({
      ok: true,
      authenticated: true,
      user: {
        userId,
        username: userId,
        displayName: userId,
        status: "active",
        organizationId: "org-foundry-code-routes-test",
        defaultSpaceId: "space-foundry-code-routes-test",
        roles: [],
        groups: [],
        permissions,
        createdAt: "2026-06-05T00:00:00.000Z",
        updatedAt: "2026-06-05T00:00:00.000Z"
      },
      session: {
        organizationId: "org-foundry-code-routes-test",
        spaceId: "space-foundry-code-routes-test",
        assurance: "multi_factor"
      },
      principal: {
        id: userId,
        displayName: userId,
        roles: [],
        groups: [],
        permissions,
        source: "verified_session"
      },
      auth: {
        ok: true
      }
    })
  } as unknown as PlatformAuthService;
}

function projectService(role: PlatformProjectRole, memberUserId: string): PlatformProjectService {
  const unused = async (): Promise<never> => {
    throw new Error("not used");
  };
  return {
    listProjects: unused,
    getProject: async (projectId, options = {}) => ({
      ok: true,
      kind: "platform_project",
      generatedAt: "2026-06-05T00:00:00.000Z",
      project: options.unrestricted || options.actor === memberUserId
        ? projectRecord(projectId, memberUserId, role)
        : null
    }),
    createProject: unused,
    listProjectMembers: unused,
    updateProjectMember: unused,
    removeProjectMember: unused,
    listResourceTypes: unused,
    listResources: async () => ({
      ok: true,
      kind: "platform_project_resources",
      generatedAt: "2026-06-05T00:00:00.000Z",
      total: 0,
      items: [],
      page: { limit: 100, nextCursor: null }}),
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

async function closeServer(server: Server): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
}
