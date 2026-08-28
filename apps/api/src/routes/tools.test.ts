import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import type { RegisteredToolDescriptor, ToolResultRecord } from "#shared";
import type { PlatformToolService } from "../core/runtime/platform_runtime_services.js";
import { routeErrorBody, routeErrorStatus } from "../http/route_helpers.js";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import type { PlatformProjectContextFilters } from "../platform/projects/project_context_filtering.js";
import type {
  PlatformProjectRecord,
  PlatformProjectResourceRecord,
  PlatformProjectRole,
  PlatformProjectService
} from "../platform/projects/platform_project_contract.js";
import { handleToolRoutes } from "./tools.js";

type JsonObject = Record<string, unknown>;

interface ApiResponse {
  status: number;
  body: JsonObject;
}

interface ApiRequestOptions {
  method?: string;
  body?: unknown;
}

describe("tool routes", () => {
  it("requires verified sessions before exposing tool catalog metadata", async () => {
    let listCalls = 0;
    const service: PlatformToolService = {
      listToolboxes: () => {
        listCalls += 1;
        return [{
          toolboxId: "platform.agent-studio",
          title: "Agent Studio",
          description: "Agent tools",
          category: "agent-studio",
          tools: 1
        }] as never;
      },
      listByToolbox: () => ({
        toolboxId: "platform.agent-studio",
        title: "Agent Studio",
        tools: []
      }) as never,
      describe: () => ({
        name: "agent.query_objects",
        description: "Query objects",
        permission: "read",
        category: "agent-studio",
        toolboxId: "platform.agent-studio",
        inputSchema: { type: "object", properties: {} },
        outputHint: "objects"
      }),
      getResult: async () => null,
      run: async () => null,
      runAndStore: async () => ({ ok: false, compact: true, error: "not used" })
    };

    await withToolApi(service, async ({ request }) => {
      const response = await request("/api/toolboxes");
      assert.equal(response.status, 401);
      assert.equal(response.body.error, "authentication required");
      assert.equal(listCalls, 0);
    }, {
      auth: null
    });

    await withToolApi(service, async ({ request }) => {
      const response = await request("/api/toolboxes");
      assert.equal(response.status, 200);
      assert.equal((response.body.toolboxes as unknown[]).length, 1);

      const detail = await request("/api/tools/agent.query_objects");
      assert.equal(detail.status, 200);
      assert.equal((detail.body.tool as { name?: string }).name, "agent.query_objects");
    });
  });

  it("hides unexpected tool execution errors", async () => {
    await withToolApi(toolServiceThatThrows(new Error("secret tool backend detail")), async ({ request }) => {
      const response = await request("/api/tools/run", {
        method: "POST",
        body: { name: "tool.secret" }
      });

      assert.equal(response.status, 500);
      assert.equal(response.body.ok, false);
      assert.equal(response.body.error, "internal server error");
    });
  });

  it("preserves route error statuses from tool execution", async () => {
    const error = new Error("tool disabled") as Error & { status: number };
    error.status = 409;

    await withToolApi(toolServiceThatThrows(error), async ({ request }) => {
      const response = await request("/api/tools/run", {
        method: "POST",
        body: { name: "tool.disabled" }
      });

      assert.equal(response.status, 409);
      assert.equal(response.body.ok, false);
      assert.equal(response.body.error, "tool disabled");
    });
  });

  it("requires platform admin before unscoped tool execution", async () => {
    let runCalls = 0;
    const service: PlatformToolService = {
      listToolboxes: () => [],
      listByToolbox: () => null,
      describe: () => null,
      getResult: async () => null,
      run: async () => null,
      runAndStore: async () => {
        runCalls += 1;
        return { ok: true, compact: true, resultPreview: { ok: true } };
      }
    };

    await withToolApi(service, async ({ request }) => {
      const response = await request("/api/tools/run", {
        method: "POST",
        body: { name: "agent.query_objects" }
      });

      assert.equal(response.status, 403);
      assert.equal(response.body.ok, false);
      assert.equal(response.body.error, "unscoped tool execution requires platform admin permission");
      assert.equal(runCalls, 0);
    }, {
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });
  });

  it("requires project scope for scoped tool result reads", async () => {
    await withToolApi(toolServiceWithResult(scopedToolResult()), async ({ request }) => {
      const missing = await request("/api/tool-results/result-one");
      assert.equal(missing.status, 400);
      assert.equal(missing.body.error, "tool result read requires projectId, resourceId, and resourceType");

      const hidden = await request("/api/tool-results/result-one?projectId=project-one&resourceId=resource-two&resourceType=runtime-agent");
      assert.equal(hidden.status, 404);
      assert.equal(hidden.body.error, "tool result not found in requested project scope");

      const scoped = await request("/api/tool-results/result-one?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent");
      assert.equal(scoped.status, 200);
      assert.equal((scoped.body.record as { resultId?: string }).resultId, "result-one");
    });
  });

  it("enforces project membership before scoped tool result reads and runs", async () => {
    let getResultCalls = 0;
    let runCalls = 0;
    let runScope: PlatformProjectContextFilters | undefined;
    const service: PlatformToolService = {
      ...toolServiceWithResult(scopedToolResult()),
      getResult: async (resultId, filters) => {
        getResultCalls += 1;
        return resultId === "result-one" && filters?.projectId === "project-one" ? scopedToolResult() : null;
      },
      runAndStore: async (_toolName, _input, options) => {
        runCalls += 1;
        runScope = options?.scope;
        return { ok: true, compact: true, resultPreview: { ok: true } };
      }
    };

    await withToolApi(service, async ({ request }) => {
      const read = await request("/api/tool-results/result-one?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent");
      assert.equal(read.status, 200);

      const blockedRun = await request("/api/tools/run?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent", {
        method: "POST",
        body: { name: "agent.query_objects" }
      });
      assert.equal(blockedRun.status, 403);
      assert.equal(blockedRun.body.error, "tool project write access is forbidden");
      assert.equal(runCalls, 0);
    }, {
      auth: authService("viewer_user"),
      projects: projectService("viewer", "viewer_user")
    });

    await withToolApi(service, async ({ request }) => {
      const response = await request("/api/tools/run?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent", {
        method: "POST",
        body: { name: "agent.query_objects" }
      });
      assert.equal(response.status, 200);
      assert.equal(runCalls, 1);
      assert.deepEqual(runScope, {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "runtime-agent",
        organizationId: "org-tools-write",
        spaceId: "space-tools-write"
      });
    }, {
      auth: authService("member_user", [], {
        organizationId: "org-tools-write",
        defaultSpaceId: "space-tools-write"
      }),
      projects: projectService("member", "member_user")
    });

    await withToolApi(service, async ({ request }) => {
      const response = await request("/api/tool-results/result-one?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent");
      assert.equal(response.status, 403);
      assert.equal(response.body.error, "tool project access is forbidden");
    }, {
      auth: authService("outsider_user"),
      projects: projectService("viewer", "viewer_user")
    });

    assert.equal(getResultCalls, 1);
  });

  it("uses first-class tool result scope metadata and ignores input scope", async () => {
    await withToolApi(toolServiceWithResult({
      ...scopedToolResult(),
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent",
      projectBinding: {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "runtime-agent"
      },
      input: {
        projectId: "spoofed-project",
        resourceId: "spoofed-resource",
        resourceType: "runtime-agent"
      }
    }), async ({ request }) => {
      const scoped = await request("/api/tool-results/result-one?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent");
      assert.equal(scoped.status, 200);
      assert.equal((scoped.body.record as { resourceId?: string }).resourceId, "resource-one");
    });
  });

  it("passes project scope filters into tool result storage reads", async () => {
    let capturedFilters: unknown;
    const service: PlatformToolService = {
      listToolboxes: () => [],
      listByToolbox: () => null,
      describe: () => null,
      getResult: async (resultId, filters) => {
        capturedFilters = filters;
        return resultId === "result-one" ? scopedToolResult() : null;
      },
      run: async () => null,
      runAndStore: async () => ({ ok: false, compact: true, error: "not used" })
    };

    await withToolApi(service, async ({ request }) => {
      const scoped = await request("/api/tool-results/result-one?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent");
      assert.equal(scoped.status, 200);
    }, {
      auth: authService("admin", ["platform.admin"], {
        organizationId: "org-tools-read",
        defaultSpaceId: "space-tools-read"
      })
    });

    assert.deepEqual(capturedFilters, {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent",
      organizationId: "org-tools-read",
      spaceId: "space-tools-read"
    });
  });

  it("prevents tool execution from bypassing project isolation via input body spoofing", async () => {
    let runCalls = 0;
    const service: PlatformToolService = {
      listToolboxes: () => [],
      listByToolbox: () => null,
      describe: () => null,
      getResult: async () => null,
      run: async () => null,
      runAndStore: async () => {
        runCalls += 1;
        return { ok: true, compact: true, resultPreview: { ok: true } };
      }
    };

    await withToolApi(service, async ({ request }) => {
      // Attempt bypass: omit projectId from URL but include it in body
      const bypassed = await request("/api/tools/run", {
        method: "POST",
        body: { name: "agent.query_objects", input: { projectId: "project-one" } }
      });
      assert.equal(bypassed.status, 403);
      assert.equal(bypassed.body.error, "tool input projectId must match route scope");
      assert.equal(runCalls, 0);

      // Attempt mismatch: use one project in URL and another in body
      const mismatched = await request("/api/tools/run?projectId=project-two", {
        method: "POST",
        body: { name: "agent.query_objects", input: { projectId: "project-one" } }
      });
      assert.equal(mismatched.status, 403);
      assert.equal(mismatched.body.error, "tool input projectId must match route scope");
      assert.equal(runCalls, 0);
    });
  });

  it("rejects unscoped tool results when a runtime-agent scope is requested", async () => {
    const { projectId: _projectId, resourceId: _resourceId, resourceType: _resourceType, projectBinding: _projectBinding, ...unscoped } = scopedToolResult();
    await withToolApi(toolServiceWithResult(unscoped), async ({ request }) => {
      const hidden = await request("/api/tool-results/result-one?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent");
      assert.equal(hidden.status, 404);
      assert.equal(hidden.body.error, "tool result not found in requested project scope");
    });
  });

  it("requires platform admin before exposing unscoped tool results", async () => {
    const { projectId: _projectId, resourceId: _resourceId, resourceType: _resourceType, projectBinding: _projectBinding, ...unscoped } = scopedToolResult();
    await withToolApi(toolServiceWithResult(unscoped), async ({ request }) => {
      const response = await request("/api/tool-results/result-one");
      assert.equal(response.status, 403);
      assert.equal(response.body.error, "unscoped tool result access requires platform admin permission");
    }, {
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });

    await withToolApi(toolServiceWithResult(unscoped), async ({ request }) => {
      const response = await request("/api/tool-results/result-one");
      assert.equal(response.status, 200);
      assert.equal((response.body.record as { resultId?: string }).resultId, "result-one");
    });
  });
});

function toolServiceThatThrows(error: unknown): PlatformToolService {
  return {
    listToolboxes: () => [],
    listByToolbox: () => null,
    describe: () => null,
    getResult: async () => null,
    run: async () => null,
    runAndStore: async () => {
      throw error;
    }
  };
}

function toolServiceWithResult(record: ToolResultRecord): PlatformToolService {
  return {
    listToolboxes: () => [],
    listByToolbox: () => null,
    describe: () => null,
    getResult: async (resultId) => resultId === record.resultId ? record : null,
    run: async () => null,
    runAndStore: async () => ({ ok: false, compact: true, error: "not used" })
  };
}

function scopedToolResult(): ToolResultRecord {
  const tool: RegisteredToolDescriptor = {
    name: "agent.query_objects",
    description: "Query objects",
    permission: "read",
    category: "agent-studio",
    toolboxId: "platform.agent-studio",
    inputSchema: { type: "object", properties: {} },
    outputHint: "objects"
  };
  return {
    resultId: "result-one",
    createdAt: "2026-05-31T00:00:00.000Z",
    projectId: "project-one",
    resourceId: "resource-one",
    resourceType: "runtime-agent",
    projectBinding: {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent"
    },
    tool,
    toolCall: {
      name: tool.name,
      permission: tool.permission,
      input: {},
      resultSummary: "Queried objects"
    },
    input: {},
    result: { ok: true },
    bytes: 2,
    sha256: "sha"
  };
}

async function withToolApi(
  service: PlatformToolService,
  run: (context: { request: (path: string, options?: ApiRequestOptions) => Promise<ApiResponse> }) => Promise<void>,
  options: {
    auth?: PlatformAuthService | null;
    projects?: PlatformProjectService;
  } = {}
): Promise<void> {
  const routeAuth = options.auth === null ? undefined : options.auth ?? authService("admin", ["platform.admin"]);
  const routeProjects = options.projects ?? projectService("owner", "admin");
  const server = createServer((request, response) => {
    void (async () => {
      const handled = await handleToolRoutes(
        request,
        response,
        new URL(request.url ?? "/", "http://127.0.0.1"),
        {
          tools: service,
          auth: routeAuth,
          projects: routeProjects
        }
      );
      if (!handled) {
        response.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
        response.end(JSON.stringify({ error: "not found" }));
      }
    })().catch((error: unknown) => {
      response.writeHead(routeErrorStatus(error), { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify(routeErrorBody(error)));
    });
  });

  try {
    await listen(server);
    const { port } = server.address() as AddressInfo;
    await run({
      request: async (path, options = {}) => {
        const hasBody = options.body !== undefined;
        const response = await fetch(`http://127.0.0.1:${port}${path}`, {
          method: options.method ?? "GET",
          headers: hasBody ? { "Content-Type": "application/json" } : undefined,
          body: hasBody
            ? typeof options.body === "string"
              ? options.body
              : JSON.stringify(options.body)
            : undefined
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

function authService(
  userId: string,
  permissions: string[] = [],
  options: { organizationId?: string; defaultSpaceId?: string } = {
    organizationId: "org-tools-test",
    defaultSpaceId: "space-tools-test"
  }
): PlatformAuthService {
  return {
    currentSession: async () => ({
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
        ...options,
        createdAt: "2026-06-05T00:00:00.000Z",
        updatedAt: "2026-06-05T00:00:00.000Z"
      },
      session: {
        organizationId: options.organizationId ?? "org-tools-test",
        spaceId: options.defaultSpaceId ?? "space-tools-test",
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
    listResources: async (projectId, options = {}) => ({
      ok: true,
      kind: "platform_project_resources",
      generatedAt: "2026-06-05T00:00:00.000Z",
      total: projectId === "project-one" ? 2 : 0,
      items: projectId === "project-one"
        ? [
            projectResource(options.actor ?? memberUserId, "resource-one"),
            projectResource(options.actor ?? memberUserId, "resource-two")
          ]
        : [],
      page: { limit: 100, nextCursor: null }}),
    getResource: async (projectId, resourceId, options = {}) => {
      if (projectId !== "project-one") throw new Error(`project resource ${projectId}/${resourceId} was not found`);
      return {
        ok: true,
        kind: "platform_project_resource",
        generatedAt: "2026-06-05T00:00:00.000Z",
        resource: projectResource(options.actor ?? memberUserId, resourceId)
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

function projectResource(actor: string, resourceId = "resource-one"): PlatformProjectResourceRecord {
  return {
    projectId: "project-one",
    resourceId,
    name: "Runtime agent",
    kind: "workspace",
    resourceType: "runtime-agent",
    status: "active",
    icon: "bot",
    createdAt: "2026-06-05T00:00:00.000Z",
    createdBy: actor,
    updatedAt: "2026-06-05T00:00:00.000Z",
    updatedBy: actor,
    tags: []
  };
}

function listen(server: Server): Promise<void> {
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
}

function close(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
}
