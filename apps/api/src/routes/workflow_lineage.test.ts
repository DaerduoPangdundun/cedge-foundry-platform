import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import type {
  WorkflowLineageRelationshipDeleteRequest,
  WorkflowLineageRelationshipHistoryResponse,
  WorkflowLineageRelationshipMutation,
  WorkflowLineageRelationshipQuery,
  WorkflowLineageRelationshipsResponse,
  WorkflowLineageResponse,
  WorkflowLineageRunHistoryResponse,
  WorkflowLineageSecurityPrincipal,
  WorkflowLineageSettingsResponse,
  WorkflowLineageSettingsSaveRequest
} from "#shared/workflow-lineage";
import type { PlatformWorkflowLineageService } from "../core/runtime/platform_runtime_services.js";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import type { PlatformTenantScope } from "../platform/tenancy/platform_tenant_scope.js";
import type { PlatformProjectContextFilters } from "../platform/projects/project_context_filtering.js";
import type {
  PlatformProjectRecord,
  PlatformProjectRole,
  PlatformProjectService
} from "../platform/projects/platform_project_contract.js";
import { handleWorkflowLineageRoutes } from "./workflow_lineage.js";

type JsonObject = Record<string, unknown>;
type WorkflowLineageUserArg = Parameters<PlatformWorkflowLineageService["saveSettings"]>[1];
type WorkflowLineageMutationContextArg = Parameters<PlatformWorkflowLineageService["upsertRelationship"]>[1];

interface ApiResponse {
  status: number;
  body: JsonObject;
}

interface ApiRequestOptions {
  method?: string;
  body?: unknown;
}

interface WorkflowLineageCaptures {
  lineage: Array<{ locale: string; scope: WorkflowLineageScopedFilters }>;
  settingsReads: Array<{ locale: string; scope: WorkflowLineageScopedFilters }>;
  relationships: Array<{ query: WorkflowLineageRelationshipQuery | undefined; scope: WorkflowLineageScopedFilters }>;
  history: Array<{ relationshipId: string; limit: number | undefined; scope: WorkflowLineageScopedFilters }>;
  settings: Array<{ request: WorkflowLineageSettingsSaveRequest; user: WorkflowLineageUserArg; scope: WorkflowLineageScopedFilters }>;
  upserts: Array<{ mutation: WorkflowLineageRelationshipMutation; context: WorkflowLineageMutationContextArg }>;
  deletes: Array<{ relationshipId: string; request: WorkflowLineageRelationshipDeleteRequest; context: WorkflowLineageMutationContextArg }>;
  security: Array<{ locale: string; principal: WorkflowLineageSecurityPrincipal; scope: WorkflowLineageScopedFilters }>;
  runHistory: Array<{ query: unknown; scope: WorkflowLineageScopedFilters }>;
}

type WorkflowLineageScopedFilters = PlatformProjectContextFilters & PlatformTenantScope & { actor?: string };

describe("workflow lineage routes", () => {
  it("enforces project membership before scoped Workflow Lineage reads and writes", async () => {
    const viewerCaptures = workflowLineageCaptures();
    await withWorkflowLineageApi(async ({ request }) => {
      const lineage = await request("/api/workflow-lineage?projectId=project-one&locale=zh-CN");
      assert.equal(lineage.status, 200);
      assert.equal(lineage.body.kind, "workflow_lineage");
      assert.deepEqual(viewerCaptures.lineage[0], {
        locale: "zh-CN",
        scope: workflowLineageScope({ projectId: "project-one" }, "viewer_user")
      });

      const settings = await request("/api/workflow-lineage/workflow?projectId=project-one&locale=zh-CN");
      assert.equal(settings.status, 200);
      assert.equal((settings.body.settings as JsonObject).workflowName, "Project workflow");
      assert.deepEqual(viewerCaptures.settingsReads[0], {
        locale: "zh-CN",
        scope: workflowLineageScope({ projectId: "project-one" }, "viewer_user")
      });

      const relationships = await request("/api/workflow-lineage/relationships?projectId=project-one&limit=5");
      assert.equal(relationships.status, 200);
      assert.deepEqual(viewerCaptures.relationships[0]?.scope, workflowLineageScope({ projectId: "project-one" }, "viewer_user"));

      const blockedWrite = await request("/api/workflow-lineage/workflow?projectId=project-one", {
        method: "PUT",
        body: {
          workflowName: "Body workflow",
          actor: "body-spoof"
        }
      });
      assert.equal(blockedWrite.status, 403);
      assert.equal(blockedWrite.body.error, "workflow lineage project write access is forbidden");
      assert.equal(viewerCaptures.settings.length, 0);
    }, {
      workflowLineage: workflowLineageService(viewerCaptures),
      auth: authService("viewer_user"),
      projects: projectService("viewer", "viewer_user")
    });

    const memberCaptures = workflowLineageCaptures();
    await withWorkflowLineageApi(async ({ request }) => {
      const saved = await request("/api/workflow-lineage/workflow?projectId=project-one", {
        method: "PUT",
        body: {
          workflowName: "Project workflow",
          actor: "body-spoof"
        }
      });
      assert.equal(saved.status, 200);
      assert.equal(memberCaptures.settings[0]?.request.actor, "member_user");
      assert.equal(memberCaptures.settings[0]?.user?.userId, "member_user");
      assert.deepEqual(memberCaptures.settings[0]?.scope, workflowLineageScope({ projectId: "project-one" }, "member_user"));

      const upserted = await request("/api/workflow-lineage/relationships?projectId=project-one", {
        method: "PUT",
        body: {
          from: "source-one",
          to: "target-one",
          relationType: "feeds",
          actor: "body-spoof"
        }
      });
      assert.equal(upserted.status, 200);
      assert.equal(memberCaptures.upserts[0]?.context.actor, "member_user");
      assert.equal(memberCaptures.upserts[0]?.context.user?.userId, "member_user");
      assert.deepEqual(memberCaptures.upserts[0]?.context.scope, workflowLineageScope({ projectId: "project-one" }, "member_user"));

      const deleted = await request("/api/workflow-lineage/relationships/relationship-one?projectId=project-one", {
        method: "DELETE",
        body: {
          actor: "body-spoof"
        }
      });
      assert.equal(deleted.status, 200);
      assert.equal(memberCaptures.deletes[0]?.relationshipId, "relationship-one");
      assert.equal(memberCaptures.deletes[0]?.request.actor, "member_user");
      assert.equal(memberCaptures.deletes[0]?.context.actor, "member_user");
      assert.deepEqual(memberCaptures.deletes[0]?.context.scope, workflowLineageScope({ projectId: "project-one" }, "member_user"));
    }, {
      workflowLineage: workflowLineageService(memberCaptures),
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });
  });

  it("rejects scoped Workflow Lineage access for non-members", async () => {
    const captures = workflowLineageCaptures();
    await withWorkflowLineageApi(async ({ request }) => {
      const response = await request("/api/workflow-lineage?projectId=project-one");
      assert.equal(response.status, 403);
      assert.equal(response.body.error, "workflow lineage project access is forbidden");
      assert.equal(captures.lineage.length, 0);
    }, {
      workflowLineage: workflowLineageService(captures),
      auth: authService("outsider_user"),
      projects: projectService("viewer", "viewer_user")
    });
  });

  it("requires project scope for Workflow Lineage writes when auth is configured", async () => {
    const captures = workflowLineageCaptures();
    await withWorkflowLineageApi(async ({ request }) => {
      const response = await request("/api/workflow-lineage/workflow", {
        method: "PUT",
        body: {
          workflowName: "Unscoped workflow"
        }
      });
      assert.equal(response.status, 400);
      assert.equal(response.body.error, "workflow lineage write access requires projectId");
      assert.equal(captures.settings.length, 0);
    }, {
      workflowLineage: workflowLineageService(captures),
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });
  });

  it("requires project scope for Workflow Lineage reads when auth is configured", async () => {
    const captures = workflowLineageCaptures();
    await withWorkflowLineageApi(async ({ request }) => {
      const lineage = await request("/api/workflow-lineage");
      assert.equal(lineage.status, 400);
      assert.equal(lineage.body.error, "workflow lineage read access requires projectId");
      assert.equal(captures.lineage.length, 0);

      const relationships = await request("/api/workflow-lineage/relationships");
      assert.equal(relationships.status, 400);
      assert.equal(relationships.body.error, "workflow lineage read access requires projectId");
      assert.equal(captures.relationships.length, 0);
    }, {
      workflowLineage: workflowLineageService(captures),
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });
  });

  it("resolves active users and their effective groups for governed View as user analysis", async () => {
    const captures = workflowLineageCaptures();
    const auth = {
      ...authService("member_user"),
      listProjectPrincipals: async () => ({
        ok: true as const,
        kind: "platform_project_principals" as const,
        generatedAt: "2026-07-30T00:00:00.000Z",
        total: 1,
        items: [{
          principalId: "user-operator",
          principalType: "user" as const,
          displayName: "Operator",
          status: "active" as const
        }],
        page: { limit: 100, nextCursor: null }
      }),
      resolveProjectPrincipal: async () => ({
        principalId: "user-operator",
        principalType: "user" as const,
        displayName: "Operator",
        status: "active" as const,
        groups: ["group-operators"],
        permissions: []
      })
    } as PlatformAuthService;

    await withWorkflowLineageApi(async ({ request }) => {
      const principals = await request("/api/workflow-lineage/security/principals?projectId=project-one&search=oper");
      assert.equal(principals.status, 200);
      assert.equal(principals.body.total, 1);

      const analysis = await request(
        "/api/workflow-lineage/security/analysis?projectId=project-one&principalId=user-operator&locale=en-US"
      );
      assert.equal(analysis.status, 200);
      assert.equal((analysis.body.principal as JsonObject).principalId, "user-operator");
      assert.deepEqual(captures.security[0], {
        locale: "en-US",
        principal: {
          principalId: "user-operator",
          displayName: "Operator",
          groups: ["group-operators"],
          permissions: [],
          projectRole: null
        },
        scope: workflowLineageScope({ projectId: "project-one" }, "member_user")
      });
    }, {
      workflowLineage: workflowLineageService(captures),
      auth,
      projects: projectService("member", "member_user")
    });
  });

  it("enforces project membership and passes supported run history filters", async () => {
    const captures = workflowLineageCaptures();
    await withWorkflowLineageApi(async ({ request }) => {
      const response = await request(
        "/api/workflow-lineage/run-history?projectId=project-one&sourceExecutor=logic&status=failure&user=member_user&minRuntimeMs=10&limit=5"
      );
      assert.equal(response.status, 200);
      assert.equal(response.body.kind, "workflow_lineage_run_history");
      assert.deepEqual(captures.runHistory[0], {
        query: {
          sourceExecutor: "logic",
          status: "failure",
          user: "member_user",
          minRuntimeMs: 10,
          limit: 5
        },
        scope: workflowLineageScope({ projectId: "project-one" }, "member_user")
      });
    }, {
      workflowLineage: workflowLineageService(captures),
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });
  });
});

async function withWorkflowLineageApi(
  run: (context: { request: (path: string, options?: ApiRequestOptions) => Promise<ApiResponse> }) => Promise<void>,
  services: {
    workflowLineage: PlatformWorkflowLineageService;
    auth?: PlatformAuthService;
    projects?: PlatformProjectService;
  }
): Promise<void> {
  const server = createServer((request, response) => {
    void (async () => {
      const handled = await handleWorkflowLineageRoutes(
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
        const hasBody = options.body !== undefined;
        const response = await fetch(`http://127.0.0.1:${port}${path}`, {
          method: options.method ?? "GET",
          headers: hasBody ? { "Content-Type": "application/json" } : undefined,
          body: hasBody ? JSON.stringify(options.body) : undefined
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

function workflowLineageCaptures(): WorkflowLineageCaptures {
  return {
    lineage: [],
    settingsReads: [],
    relationships: [],
    history: [],
    settings: [],
    upserts: [],
    deletes: [],
    security: [],
    runHistory: []
  };
}

function workflowLineageScope(filters: PlatformProjectContextFilters, actor?: string): WorkflowLineageScopedFilters {
  return {
    ...filters,
    ...(actor ? { actor } : {}),
    organizationId: "platform",
    spaceId: "platform-default"
  };
}

function workflowLineageService(captures: WorkflowLineageCaptures): PlatformWorkflowLineageService {
  return {
    lineage: async (locale, scope = {}) => {
      captures.lineage.push({ locale, scope });
      return lineageResponse();
    },
    settings: async (locale, scope = {}) => {
      captures.settingsReads.push({ locale, scope });
      return settingsResponse("Project workflow");
    },
    securityAnalysis: async (locale, principal, scope = {}) => {
      captures.security.push({ locale, principal, scope });
      return {
        ok: true,
        kind: "workflow_lineage_security_analysis",
        generatedAt: "2026-07-30T00:00:00.000Z",
        projectId: scope.projectId ?? "",
        principal,
        permissions: [],
        resourcePermissions: [],
        summary: {
          resources: 0,
          accessible: 0,
          noAccess: 0
        }
      };
    },
    runHistory: async (query = {}, scope = {}) => {
      captures.runHistory.push({ query, scope });
      return runHistoryResponse();
    },
    relationshipHistory: async (relationshipId, limit, scope = {}) => {
      captures.history.push({ relationshipId, limit, scope });
      return relationshipHistoryResponse(relationshipId);
    },
    relationships: async (query, scope = {}) => {
      captures.relationships.push({ query, scope });
      return relationshipsResponse(query);
    },
    saveSettings: async (request, user, scope = {}) => {
      captures.settings.push({ request, user, scope });
      return settingsResponse(request.workflowName ?? request.name ?? "Project workflow", request.actor ?? user?.userId);
    },
    upsertRelationship: async (mutation, context) => {
      captures.upserts.push({ mutation, context });
      return relationshipsResponse();
    },
    deleteRelationship: async (relationshipId, request, context) => {
      captures.deletes.push({ relationshipId, request, context });
      return relationshipsResponse();
    }
  };
}

function lineageResponse(): WorkflowLineageResponse {
  return {
    ok: true,
    kind: "workflow_lineage",
    generatedAt: "2026-06-05T00:00:00.000Z",
    runtimeId: "route-test",
    workflowName: "Project workflow",
    settings: workflowSettings(),
    workspaceLabel: "Project workflow",
    workspaceDescription: "Route test workflow",
    branchName: "main",
    nodes: [],
    edges: [],
    branchResources: [],
    history: [],
    relationships: workflowRelationships(),
    stats: {
      resources: 0,
      changed: 0,
      blocked: 0,
      partial: 0
    },
    provenance: {
      providers: [],
      diagnostics: []
    }
  };
}

function settingsResponse(workflowName: string, updatedBy = "route-test"): WorkflowLineageSettingsResponse {
  return {
    ok: true,
    generatedAt: "2026-06-05T00:00:00.000Z",
    runtimeId: "route-test",
    settings: workflowSettings(workflowName, updatedBy)
  };
}

function relationshipsResponse(query?: WorkflowLineageRelationshipQuery): WorkflowLineageRelationshipsResponse {
  return {
    ok: true,
    generatedAt: "2026-06-05T00:00:00.000Z",
    runtimeId: "route-test",
    relationships: workflowRelationships(),
    ...(query ? { query } : {})
  };
}

function relationshipHistoryResponse(relationshipId: string): WorkflowLineageRelationshipHistoryResponse {
  return {
    ok: true,
    generatedAt: "2026-06-05T00:00:00.000Z",
    runtimeId: "route-test",
    relationshipId,
    history: []
  };
}

function runHistoryResponse(): WorkflowLineageRunHistoryResponse {
  return {
    ok: true,
    kind: "workflow_lineage_run_history",
    generatedAt: "2026-06-05T00:00:00.000Z",
    runtimeId: "route-test",
    filters: {},
    runs: [],
    total: 0,
    truncated: false,
    capabilities: {
      sourceContracts: ["logic.run_history"],
      supportedFilters: ["status", "timestamp", "user", "runtime", "version", "failureType", "sourceExecutor"],
      unsupportedFilters: ["caller"]
    },
    diagnostics: []
  };
}

function workflowSettings(workflowName = "Project workflow", updatedBy = "route-test") {
  return {
    workflowName,
    updatedAt: "2026-06-05T00:00:00.000Z",
    updatedBy
  };
}

function workflowRelationships() {
  return {
    relationships: [],
    removedEdgeIds: [],
    updatedAt: "2026-06-05T00:00:00.000Z",
    updatedBy: "route-test"
  };
}

function authService(userId: string): PlatformAuthService {
  return {
    currentSession: async () => ({
      ok: true,
      authenticated: true,
      user: {
        userId,
        username: userId,
        displayName: userId,
        organizationId: "platform",
        defaultSpaceId: "platform-default",
        status: "active",
        roles: [],
        groups: [],
        permissions: [],
        createdAt: "2026-06-05T00:00:00.000Z",
        updatedAt: "2026-06-05T00:00:00.000Z"
      },
      principal: {
        id: userId,
        displayName: userId,
        roles: [],
        groups: [],
        permissions: [],
        source: "verified_session"
      },
      session: {
        sessionId: `session-${userId}`,
        userId,
        organizationId: "platform",
        spaceId: "platform-default",
        createdAt: "2026-06-05T00:00:00.000Z",
        expiresAt: "2026-06-06T00:00:00.000Z",
        lastSeenAt: "2026-06-05T00:00:00.000Z"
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

function listen(server: Server): Promise<void> {
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });
}

function close(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => {
      if (error) reject(error);
      else resolve();
    });
  });
}
