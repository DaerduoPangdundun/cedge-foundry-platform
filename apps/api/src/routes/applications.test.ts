import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import type {
  PlatformApplicationDetail,
  PlatformApplicationResponse,
  PlatformApplicationsResponse
} from "#shared/applications";
import type { PlatformApplicationRegistryService } from "../core/runtime/platform_runtime_services.js";
import { routeErrorBody, routeErrorStatus } from "../http/route_helpers.js";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import type { PlatformProjectContextFilters } from "../platform/projects/project_context_filtering.js";
import type {
  PlatformProjectRecord,
  PlatformProjectAccessOptions,
  PlatformProjectResourceRecord,
  PlatformProjectRole,
  PlatformProjectService
} from "../platform/projects/platform_project_contract.js";
import { handleApplicationRoutes } from "./applications.js";

type JsonObject = Record<string, unknown>;

interface ApiResponse {
  status: number;
  body: JsonObject;
}

interface ApiRequestOptions {
  method?: string;
  body?: unknown;
}

interface ApplicationCaptures {
  list: Array<PlatformProjectContextFilters & PlatformProjectAccessOptions & { limit?: number; producer?: string | null }>;
  get: Array<{ applicationId: string; filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions }>;
  getAt: Array<{ applicationId: string; at: string; filters?: PlatformProjectContextFilters & PlatformProjectAccessOptions }>;
}

describe("application routes", () => {
  it("enforces project membership before scoped application list and detail reads", async () => {
    const captures = applicationCaptures();
    const service = applicationService(captures);

    await withApplicationApi(service, async ({ request }) => {
      const list = await request("/api/apps?projectId=project-one&limit=10");
      assert.equal(list.status, 200);
      assert.deepEqual(captures.list[0], {
        limit: 10,
        producer: null,
        projectId: "project-one",
        actor: "viewer_user",
        organizationId: "org-route",
        spaceId: "space-route"
      });

      const detail = await request("/api/apps/agent%3Aagent-one?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent");
      assert.equal(detail.status, 200);
      assert.deepEqual(captures.get[0], {
        applicationId: "agent:agent-one",
        filters: {
          projectId: "project-one",
          resourceId: "resource-one",
          resourceType: "runtime-agent",
          actor: "viewer_user",
          organizationId: "org-route",
          spaceId: "space-route"
        }
      });

      const historicalDetail = await request("/api/apps/agent%3Aagent-one?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent&at=2026-07-20T01%3A02%3A03Z");
      assert.equal(historicalDetail.status, 200);
      assert.deepEqual(captures.getAt[0], {
        applicationId: "agent:agent-one",
        at: "2026-07-20T01:02:03Z",
        filters: {
          projectId: "project-one",
          resourceId: "resource-one",
          resourceType: "runtime-agent",
          actor: "viewer_user",
          organizationId: "org-route",
          spaceId: "space-route"
        }
      });

      const bootstrap = await request("/api/operational-apps/agent%3Aagent-one/bootstrap?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent");
      assert.equal(bootstrap.status, 200);
      assert.equal(bootstrap.body.kind, "platform_operational_application_bootstrap");
      assert.deepEqual(bootstrap.body.scope, {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "runtime-agent"
      });
      assert.deepEqual(bootstrap.body.manifest, {
        schemaVersion: "platform.operational-application/v1",
        applicationId: "agent:agent-one",
        applicationVersion: 1,
        producer: "agent",
        producerAppId: "agent-one",
        scope: {
          projectId: "project-one",
          resourceId: "resource-one",
          resourceType: "runtime-agent"
        },
        entrypoint: {
          capabilityId: "core.agents",
          route: "/api/agents/apps/agent-one"
        },
        assets: {
          ontologyObjectTypes: [],
          savedObjectSets: [],
          actionTypes: [],
          tools: ["agent.query_objects"]
        }
      });
      assert.deepEqual(bootstrap.body.readiness, {
        state: "ready",
        required: 0,
        available: 0,
        declared: 0,
        unavailable: 0
      });

      const situation = await request("/api/operational-apps/agent%3Aagent-one/situation?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent");
      assert.equal(situation.status, 200);
      assert.equal(situation.body.kind, "platform_operational_application_situation");
      assert.deepEqual(situation.body.scope, {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "runtime-agent"
      });
      assert.deepEqual(situation.body.summary, {
        sources: 0,
        available: 0,
        unavailable: 0,
        total: 0,
        returned: 0
      });
      assert.deepEqual(situation.body.projection, {
        mode: "current",
        source: "saved_object_set_current",
        coverage: "available",
        ontology: "unavailable",
        diagnostics: []
      });

      const historicalSituation = await request("/api/operational-apps/agent%3Aagent-one/situation?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent&at=2026-07-20T01%3A02%3A03Z");
      assert.equal(historicalSituation.status, 200);
      assert.deepEqual(historicalSituation.body.projection, {
        mode: "historical",
        source: "object_index_snapshots",
        coverage: "available",
        requestedAt: "2026-07-20T01:02:03.000Z",
        ontology: "unavailable",
        diagnostics: []
      });

      const invalidSituationTime = await request("/api/operational-apps/agent%3Aagent-one/situation?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent&at=not-a-time");
      assert.equal(invalidSituationTime.status, 400);
      assert.equal(invalidSituationTime.body.error, "at must be an ISO-8601 timestamp");

      const decisions = await request("/api/operational-apps/agent%3Aagent-one/decisions?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent");
      assert.equal(decisions.status, 200);
      assert.equal(decisions.body.kind, "platform_operational_application_decisions");
      assert.equal(decisions.body.state, "ready");
      assert.deepEqual(decisions.body.scope, {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "runtime-agent"
      });
      assert.deepEqual(decisions.body.summary, {
        actions: 0,
        availableActions: 0,
        unavailableActions: 0,
        proposals: 0,
        draft: 0,
        approved: 0,
        rejected: 0,
        withdrawn: 0,
        executed: 0,
        failed: 0,
        evidenceSources: 0,
        decisionSources: 0
      });
      assert.deepEqual(decisions.body.projection, {
        mode: "current",
        coverage: "available",
        actions: "current",
        proposals: "current",
        diagnostics: []
      });

      const historicalDecisions = await request("/api/operational-apps/agent%3Aagent-one/decisions?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent&at=2026-07-20T01%3A02%3A03Z");
      assert.equal(historicalDecisions.status, 200);
      assert.equal(historicalDecisions.body.state, "ready");
      assert.deepEqual(historicalDecisions.body.projection, {
        mode: "historical",
        coverage: "available",
        requestedAt: "2026-07-20T01:02:03.000Z",
        actions: "historical",
        proposals: "historical",
        diagnostics: ["Historical proposal lifecycle is projected only from immutable governed-write events at or before the requested time."]
      });
      assert.deepEqual(historicalDecisions.body.history, {
        requestedAt: "2026-07-20T01:02:03.000Z",
        coverage: "available",
        scannedEvents: 0,
        truncated: false,
        proposals: [],
        transitions: [],
        diagnostics: []
      });

      const invalidDecisionTime = await request("/api/operational-apps/agent%3Aagent-one/decisions?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent&at=not-a-time");
      assert.equal(invalidDecisionTime.status, 400);
      assert.equal(invalidDecisionTime.body.error, "at must be an ISO-8601 timestamp");

      const activity = await request("/api/operational-apps/agent%3Aagent-one/activity?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent");
      assert.equal(activity.status, 200);
      assert.equal(activity.body.kind, "platform_operational_application_activity");
      assert.equal(activity.body.state, "degraded");
      assert.deepEqual(activity.body.scope, {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "runtime-agent"
      });
      assert.deepEqual(activity.body.page, { limit: 100, nextCursor: null });
      assert.deepEqual(activity.body.query, {});

      const invalidActivityWindow = await request("/api/operational-apps/agent%3Aagent-one/activity?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent&from=not-a-date");
      assert.equal(invalidActivityWindow.status, 400);
      assert.equal(invalidActivityWindow.body.error, "from must be an ISO-8601 timestamp");

      const missingBootstrapScope = await request("/api/operational-apps/agent%3Aagent-one/bootstrap");
      assert.equal(missingBootstrapScope.status, 400);
      assert.equal(missingBootstrapScope.body.error, "application access requires projectId");

      const missingSituationScope = await request("/api/operational-apps/agent%3Aagent-one/situation");
      assert.equal(missingSituationScope.status, 400);
      assert.equal(missingSituationScope.body.error, "application access requires projectId");

      const missingDecisionScope = await request("/api/operational-apps/agent%3Aagent-one/decisions");
      assert.equal(missingDecisionScope.status, 400);
      assert.equal(missingDecisionScope.body.error, "application access requires projectId");

      const missingActivityScope = await request("/api/operational-apps/agent%3Aagent-one/activity");
      assert.equal(missingActivityScope.status, 400);
      assert.equal(missingActivityScope.body.error, "application access requires projectId");
    }, {
      auth: authService("viewer_user"),
      projects: projectService("viewer", "viewer_user")
    });

    await withApplicationApi(service, async ({ request }) => {
      const response = await request("/api/apps?projectId=project-one");
      assert.equal(response.status, 403);
      assert.equal(response.body.error, "application project access is forbidden");
      assert.equal(captures.list.length, 1);
    }, {
      auth: authService("outsider_user"),
      projects: projectService("viewer", "viewer_user")
    });
  });
});

async function withApplicationApi(
  service: PlatformApplicationRegistryService,
  run: (context: { request: (path: string, options?: ApiRequestOptions) => Promise<ApiResponse> }) => Promise<void>,
  options: {
    auth?: PlatformAuthService;
    projects?: PlatformProjectService;
  } = {}
): Promise<void> {
  const server = createServer((request, response) => {
    void (async () => {
      const handled = await handleApplicationRoutes(
        request,
        response,
        new URL(request.url ?? "/", "http://127.0.0.1"),
        {
          applications: service,
          auth: options.auth,
          projects: options.projects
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

function applicationCaptures(): ApplicationCaptures {
  return {
    list: [],
    get: [],
    getAt: []
  };
}

function applicationService(captures: ApplicationCaptures): PlatformApplicationRegistryService {
  return {
    list: async (options = {}) => {
      captures.list.push(options);
      return applicationsResponse();
    },
    get: async (applicationId, filters = {}) => {
      captures.get.push({ applicationId, filters });
      return applicationResponse();
    },
    getAt: async (applicationId, at, filters = {}) => {
      captures.getAt.push({ applicationId, at, filters });
      return applicationResponse();
    }
  };
}

function applicationsResponse(): PlatformApplicationsResponse {
  const app = applicationDetail();
  return {
    ok: true,
    kind: "platform_applications",
    generatedAt: "2026-06-05T00:00:00.000Z",
    total: 1,
    apps: [app],
    summary: {
      apps: 1,
      workshop: 0,
      agents: 1,
      workbench: 0,
      objectTypes: 0,
      savedObjectSets: 0,
      actionTypes: 0,
      tools: 1
    },
    provenance: {
      source: "platform.application-registry",
      producers: ["agent"],
      diagnostics: []
    }
  };
}

function applicationResponse(): PlatformApplicationResponse {
  return {
    ok: true,
    kind: "platform_application",
    generatedAt: "2026-06-05T00:00:00.000Z",
    app: applicationDetail(),
    provenance: {
      source: "platform.application-registry",
      producer: "agent",
      diagnostics: []
    }
  };
}

function applicationDetail(): PlatformApplicationDetail {
  return {
    applicationId: "agent:agent-one",
    producer: "agent",
    producerAppId: "agent-one",
    selectionType: "platformApplication",
    title: "Agent One",
    description: "Agent application",
    projectId: "project-one",
    resourceId: "resource-one",
    resourceType: "runtime-agent",
    projectBinding: {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent"
    },
    status: "published",
    publishedAt: "2026-06-05T00:00:00.000Z",
    publishedBy: "member_user",
    version: 1,
    references: {
      ontologyObjectTypes: [],
      savedObjectSets: [],
      actionTypes: [],
      tools: ["agent.query_objects"]
    },
    assetReferences: [],
    counts: {
      objectTypes: 0,
      savedObjectSets: 0,
      actionTypes: 0,
      tools: 1,
      variables: 0,
      widgets: 0
    },
    source: {
      kind: "agent_published_app",
      route: "/api/agents/apps/agent-one",
      capabilityId: "core.agents"
    },
    dependencies: [],
    versionHistory: [{
      version: 1,
      publishedAt: "2026-06-05T00:00:00.000Z",
      publishedBy: "member_user",
      producerVersion: 1
    }],
    producerDetailRoute: "/api/agents/apps/agent-one"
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
        status: "active",
        roles: [],
        groups: [],
        permissions: [],
        organizationId: "org-route",
        defaultSpaceId: "space-route",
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
      auth: {
        ok: true
      },
      session: {
        organizationId: "org-route",
        spaceId: "space-route"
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
      total: projectId === "project-one" ? 1 : 0,
      items: projectId === "project-one"
        ? [projectResource(options.actor ?? memberUserId)]
        : [],
      page: { limit: 100, nextCursor: null }}),
    getResource: async (projectId, resourceId, options = {}) => ({
      ok: true,
      kind: "platform_project_resource",
      generatedAt: "2026-06-05T00:00:00.000Z",
      resource: {
        ...projectResource(options.actor ?? memberUserId),
        projectId,
        resourceId
      }
    }),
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

function projectResource(actor: string): PlatformProjectResourceRecord {
  return {
    projectId: "project-one",
    resourceId: "resource-one",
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
