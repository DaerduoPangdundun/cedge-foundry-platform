import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import type {
  AiDesignResponse,
  AiScenario,
  AiScenarioRunRecord,
  AiScenarioRunRequest,
  AiScenarioRunResponse
} from "#shared/ai";
import type {
  PlatformAiService,
  PlatformObjectService,
  PlatformObjectSetAccessRequest
} from "../core/runtime/platform_runtime_services.js";
import type {
  PlatformAuthService,
  PlatformAuthUser
} from "../platform/identity/platform_auth.js";
import {
  DEFAULT_PLATFORM_ORGANIZATION_ID,
  DEFAULT_PLATFORM_SPACE_ID,
  PLATFORM_PERMISSION_PLATFORM_ADMIN
} from "../platform/identity/platform_auth.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectRecord,
  PlatformProjectService
} from "../platform/projects/platform_project_contract.js";
import { routeErrorBody, routeErrorStatus } from "../http/route_helpers.js";
import { handleAiRoutes } from "./ai.js";

type JsonObject = Record<string, unknown>;

interface ApiResponse {
  status: number;
  body: JsonObject;
}

interface ApiRequestOptions {
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
}

describe("ai routes", () => {
  it("requires scoped project access or platform admin permission for scenario catalog reads", async () => {
    await withAiApi(async ({ request }) => {
      const design = await request("/api/ai/design");
      assert.equal(design.status, 401);
      assert.equal(design.body.error, "authentication required");

      const scenarios = await request("/api/ai/scenarios");
      assert.equal(scenarios.status, 401);
      assert.equal(scenarios.body.error, "authentication required");

      const runs = await request("/api/ai/scenario-runs");
      assert.equal(runs.status, 401);
      assert.equal(runs.body.error, "authentication required");
    });

    await withAiApi(async ({ request }) => {
      const design = await request("/api/ai/design");
      assert.equal(design.status, 403);
      assert.equal(design.body.error, "global AI design requires platform admin permission");

      const scenarios = await request("/api/ai/scenarios");
      assert.equal(scenarios.status, 403);
      assert.equal(scenarios.body.error, "global AI scenarios require platform admin permission");

      const scenario = await request("/api/ai/scenarios/asset-risk-review");
      assert.equal(scenario.status, 403);
      assert.equal(scenario.body.error, "global AI scenarios require platform admin permission");
    }, {
      auth: authService(authUser("session-analyst"))
    });

    await withAiApi(async ({ request }) => {
      const design = await request("/api/ai/design");
      assert.equal(design.status, 200);
      assert.equal(design.body.ok, true);
    }, {
      auth: authService(authUser("admin", [], [PLATFORM_PERMISSION_PLATFORM_ADMIN]))
    });

    await withAiApi(async ({ request }) => {
      const design = await request("/api/ai/design?projectId=project-one");
      assert.equal(design.status, 200);
      assert.equal(design.body.ok, true);

      const scenarios = await request("/api/ai/scenarios?projectId=project-one");
      assert.equal(scenarios.status, 200);
      assert.equal((scenarios.body.scenarios as unknown[]).length, 1);

      const scenario = await request("/api/ai/scenarios/asset-risk-review?projectId=project-one");
      assert.equal(scenario.status, 200);
      assert.equal((scenario.body.scenario as JsonObject).id, "asset-risk-review");
    }, {
      auth: authService(authUser("session-analyst")),
      projects: projectService("session-analyst")
    });
  });

  it("uses authenticated session principals for saved ObjectSet scenario targets", async () => {
    let capturedAccess: PlatformObjectSetAccessRequest | undefined;
    let capturedRun: AiScenarioRunRequest | undefined;
    let capturedScenarioScope: unknown;

    await withAiApi(async ({ request }) => {
      const response = await request("/api/ai/scenario-runs?projectId=project-one", {
        method: "POST",
        headers: { "X-Platform-Principal": "header-actor" },
        body: {
          scenarioId: "asset-risk-review",
          savedObjectSetId: "object-set-one"
        } satisfies AiScenarioRunRequest
      });

      assert.equal(response.status, 200, JSON.stringify(response.body));
      assert.equal((response.body.run as JsonObject).runId, "run-one");
      assert.equal(capturedAccess?.mode, "use");
      assert.equal(capturedAccess?.principal?.id, "session-analyst");
      assert.equal(capturedAccess?.principal?.source, "verified_session");
      assert.equal(capturedRun?.executionTarget?.kind, "saved_object_set");
      assert.equal((capturedRun as unknown as JsonObject | undefined)?.projectId, "project-one");
      assert.equal((capturedRun as unknown as JsonObject | undefined)?.requestedBy, "session-analyst");
      assert.equal((response.body.validation as { ok?: boolean } | undefined)?.ok, true);
    }, {
      auth: authService(authUser("session-analyst", ["analyst"])),
      projects: projectService("session-analyst"),
      objects: objectService((access) => {
        capturedAccess = access;
      }),
      ai: aiService((request) => {
        capturedRun = request;
      }, (_scenarioId, scope) => {
        capturedScenarioScope = scope;
      })
    });
    assert.equal((capturedScenarioScope as JsonObject | undefined)?.projectId, "project-one");
    assert.equal((capturedScenarioScope as JsonObject | undefined)?.organizationId, DEFAULT_PLATFORM_ORGANIZATION_ID);
    assert.equal((capturedScenarioScope as JsonObject | undefined)?.spaceId, DEFAULT_PLATFORM_SPACE_ID);
  });

  it("passes the authenticated tenant into global and project AI catalog reads", async () => {
    const observed: unknown[] = [];
    const base = aiService();
    const ai: PlatformAiService = {
      ...base,
      design: async (scope) => {
        observed.push(scope);
        return aiDesignResponse();
      },
      scenarios: async (scope) => {
        observed.push(scope);
        return base.scenarios(scope);
      },
      scenario: async (scenarioId, scope) => {
        observed.push(scope);
        return base.scenario(scenarioId, scope);
      }
    };

    const tenantUser = {
      ...authUser("tenant-admin", [], [PLATFORM_PERMISSION_PLATFORM_ADMIN]),
      organizationId: "org-ai",
      defaultSpaceId: "space-ai"
    };
    await withAiApi(async ({ request }) => {
      assert.equal((await request("/api/ai/design")).status, 200);
      assert.equal((await request("/api/ai/scenarios")).status, 200);
      assert.equal((await request("/api/ai/scenarios/asset-risk-review")).status, 200);
    }, { ai, auth: authService(tenantUser) });
    assert.deepEqual(observed, [
      { organizationId: "org-ai", spaceId: "space-ai" },
      { organizationId: "org-ai", spaceId: "space-ai" },
      { organizationId: "org-ai", spaceId: "space-ai" }
    ]);

    observed.length = 0;
    await withAiApi(async ({ request }) => {
      assert.equal((await request("/api/ai/design?projectId=project-one")).status, 200);
      assert.equal((await request("/api/ai/scenarios?projectId=project-one")).status, 200);
      assert.equal((await request("/api/ai/scenarios/asset-risk-review?projectId=project-one")).status, 200);
    }, { ai, auth: authService(tenantUser), projects: projectService("tenant-admin") });
    assert.deepEqual(observed, [
      { organizationId: "org-ai", projectId: "project-one", spaceId: "space-ai" },
      { organizationId: "org-ai", projectId: "project-one", spaceId: "space-ai" },
      { organizationId: "org-ai", projectId: "project-one", spaceId: "space-ai" }
    ]);
  });

  it("requires project access for scenario run state", async () => {
    let listScope: unknown;
    let getScope: unknown;

    await withAiApi(async ({ request }) => {
      let response = await request("/api/ai/scenario-runs");
      assert.equal(response.status, 400);
      assert.equal(response.body.error, "ai scenario runs access requires projectId");

      response = await request("/api/ai/scenario-runs?projectId=project-one");
      assert.equal(response.status, 200);
      assert.equal((listScope as JsonObject).projectId, "project-one");
      assert.equal((listScope as JsonObject).actor, "session-analyst");

      response = await request("/api/ai/scenario-runs/run-one?projectId=project-one");
      assert.equal(response.status, 200);
      assert.equal((getScope as JsonObject).projectId, "project-one");
      assert.equal((getScope as JsonObject).actor, "session-analyst");
    }, {
      auth: authService(authUser("session-analyst", ["analyst"])),
      projects: projectService("session-analyst"),
      ai: {
        ...aiService(),
        listRuns: async (_limit, scope) => {
          listScope = scope;
          return [];
        },
        getRun: async (_runId, scope) => {
          getScope = scope;
          return runRecord({ scenarioId: "asset-risk-review" });
        }
      }
    });
  });

  it("requires authentication before scenario target validation when auth is configured", async () => {
    let validationCalls = 0;
    let runCalls = 0;

    await withAiApi(async ({ request }) => {
      const response = await request("/api/ai/scenario-runs", {
        method: "POST",
        headers: { "X-Platform-Principal": "header-actor" },
        body: {
          scenarioId: "asset-risk-review",
          savedObjectSetId: "object-set-one"
        } satisfies AiScenarioRunRequest
      });

      assert.equal(response.status, 401);
      assert.equal(response.body.error, "authentication required");
      assert.equal(validationCalls, 0);
      assert.equal(runCalls, 0);
    }, {
      auth: authService(undefined),
      objects: objectService(() => {
        validationCalls += 1;
      }),
      ai: aiService(() => {
        runCalls += 1;
      })
    });
  });
});

async function withAiApi(
  run: (context: { request: (path: string, options?: ApiRequestOptions) => Promise<ApiResponse> }) => Promise<void>,
  context: {
    ai?: PlatformAiService;
    objects?: PlatformObjectService;
    auth?: PlatformAuthService;
    projects?: PlatformProjectService;
  } = {}
): Promise<void> {
  const server = createServer((request, response) => {
    void (async () => {
      const handled = await handleAiRoutes(
        request,
        response,
        new URL(request.url ?? "/", "http://127.0.0.1"),
        {
          ai: context.ai ?? aiService(),
          objects: context.objects,
          projects: context.projects,
          auth: context.auth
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
          headers: hasBody
            ? { "Content-Type": "application/json", ...options.headers }
            : options.headers,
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

function aiService(
  onRun: (request: AiScenarioRunRequest) => void = () => undefined,
  onScenario: (scenarioId: string, scope: unknown) => void = () => undefined
): PlatformAiService {
  return {
    design: async (_filters) => aiDesignResponse(),
    scenarios: async (_filters) => ({
      ok: true,
      generatedAt: "2026-06-05T00:00:00.000Z",
      designVersion: "test",
      scenarios: [scenario()]
    }),
    scenario: async (scenarioId, filters) => {
      onScenario(scenarioId, filters);
      return scenarioId === "asset-risk-review" ? {
          ok: true,
          generatedAt: "2026-06-05T00:00:00.000Z",
          designVersion: "test",
          scenario: scenario()
        } : null;
    },
    listRuns: async () => [],
    getRun: async () => runRecord({
      scenarioId: "asset-risk-review"
    }),
    runScenario: async (request): Promise<AiScenarioRunResponse> => {
      onRun(request);
      return {
        run: runRecord(request),
        audit: { written: false }
      };
    }
  };
}

function objectService(onRead: (access?: PlatformObjectSetAccessRequest) => void): PlatformObjectService {
  return {
    getSavedObjectSet: async (_objectSetId: string, access?: PlatformObjectSetAccessRequest) => {
      onRead(access);
      return {
        ok: true,
        kind: "saved_object_set",
        generatedAt: "2026-06-05T00:00:00.000Z",
        objectSet: {
          objectSetId: "object-set-one",
          sourceObjectSetId: "source-object-set-one",
          name: "Object Set One",
          query: { objectTypeId: "Asset" },
          objectTypeId: "Asset",
          total: 1,
          objectIds: ["asset-1"],
          membershipVersion: "membership-v1",
          savedAt: "2026-06-05T00:00:00.000Z",
          updatedAt: "2026-06-05T00:00:00.000Z"
        },
        records: [{
          objectTypeId: "Asset",
          objectId: "asset-1",
          displayName: "Asset 1",
          properties: { id: "asset-1", name: "Asset 1" }
        }]
      };
    }
  } as unknown as PlatformObjectService;
}

function scenario(): AiScenario {
  return {
    id: "asset-risk-review",
    title: "Asset Risk Review",
    status: "ready",
    riskLevel: "medium",
    writeCapable: false,
    ontology: {
      primaryObjectType: "Asset",
      objectTypeIds: ["Asset"]
    },
    requiredToolboxes: [],
    requiredTools: [],
    workflow: [],
    currentGaps: [],
    nextAction: "Run review"
  };
}

function aiDesignResponse(): AiDesignResponse {
  return {
    ok: true,
    generatedAt: "2026-06-05T00:00:00.000Z",
    designVersion: "test",
    summary: {
      objects: 0,
      objectLinks: 0,
      sourceConnectors: 0,
      domainExtensions: 0,
      documents: 0,
      documentsWithPrimaryContent: 0,
      parts: 0,
      bomUses: 0,
      containers: 0,
      toolboxes: 0,
      tools: 0,
      auditSessions: 0,
      proposals: 0,
      executions: 0,
      toolResults: 0,
      scenarioRuns: 0,
      capaPackages: 0,
      memoryEntries: 0,
      memoryProposals: 0,
      memorySkills: 0,
      actionTypes: 0,
      executorV0ActionTypes: 0,
      blockedActionTypes: 0,
      actionValidations: 0,
      ontologyBoundScenarios: 1,
      approvalGateConfigured: false,
      realWritesEnabled: false
    },
    layers: [],
    scenarios: [scenario()],
    nextBuildPriorities: [],
    guardrails: []
  };
}

function runRecord(request: Pick<AiScenarioRunRequest, "scenarioId" | "target" | "executionTarget">): AiScenarioRunRecord {
  const activeScenario = scenario();
  return {
    runId: "run-one",
    createdAt: "2026-06-05T00:00:00.000Z",
    completedAt: "2026-06-05T00:00:00.000Z",
    mode: "scenario_run",
    scenarioId: request.scenarioId,
    scenarioTitle: activeScenario.title,
    target: request.target ?? "Object Set One",
    ...(request.executionTarget ? { executionTarget: request.executionTarget } : {}),
    status: "completed",
    riskLevel: activeScenario.riskLevel,
    writeCapable: activeScenario.writeCapable,
    ontology: {
      ...activeScenario.ontology,
      toolNames: [],
      completedToolNames: [],
      resultRefs: []
    },
    selectedToolboxes: [],
    steps: [],
    report: {
      summary: "ok",
      findings: [],
      nextActions: [],
      resultRefs: []
    }
  };
}

function authService(user: PlatformAuthUser | undefined): PlatformAuthService {
  return {
    currentSession: async () => ({
      ok: true,
      authenticated: Boolean(user),
      ...(user ? { user } : {}),
      ...(user ? {
        session: {
          organizationId: user.organizationId ?? DEFAULT_PLATFORM_ORGANIZATION_ID,
          spaceId: user.defaultSpaceId ?? DEFAULT_PLATFORM_SPACE_ID,
          assurance: "multi_factor"
        }
      } : {}),
      ...(user ? {
        principal: {
          id: user.userId,
          displayName: user.displayName,
          roles: user.roles,
          groups: user.groups,
          permissions: user.permissions,
          source: "verified_session"
        }
      } : {}),
      auth: {
        ok: true
      }
    })
  } as unknown as PlatformAuthService;
}

function authUser(userId: string, roles: string[] = [], permissions: string[] = []): PlatformAuthUser {
  return {
    userId,
    username: userId,
    displayName: userId,
    organizationId: DEFAULT_PLATFORM_ORGANIZATION_ID,
    defaultSpaceId: DEFAULT_PLATFORM_SPACE_ID,
    status: "active",
    roles,
    groups: [],
    permissions,
    createdAt: "2026-06-05T00:00:00.000Z",
    updatedAt: "2026-06-05T00:00:00.000Z"
  };
}

function projectService(memberUserId: string): PlatformProjectService {
  const unused = async (): Promise<never> => {
    throw new Error("not used");
  };
  return {
    listProjects: unused,
    getProject: async (projectId: string, options: PlatformProjectAccessOptions = {}) => ({
      ok: true,
      kind: "platform_project",
      generatedAt: "2026-06-06T00:00:00.000Z",
      project: options.actor === memberUserId || options.unrestricted ? projectRecord(projectId, memberUserId) : null
    }),
    createProject: unused,
    listProjectMembers: unused,
    updateProjectMember: unused,
    removeProjectMember: unused,
    listResourceTypes: unused,
    listResources: unused,
    createResource: unused,
    updateResource: unused,
    archiveResource: unused,
    listResourceFiles: unused,
    readResourceFile: unused
  } as unknown as PlatformProjectService;
}

function projectRecord(projectId: string, memberUserId: string): PlatformProjectRecord {
  return {
    projectId,
    name: "Project One",
    portfolio: "Tests",
    role: "owner",
    status: "active",
    icon: "folder-close",
    createdAt: "2026-06-06T00:00:00.000Z",
    createdBy: memberUserId,
    updatedAt: "2026-06-06T00:00:00.000Z",
    updatedBy: memberUserId,
    tags: [],
    members: [{
      principalId: memberUserId,
      role: "owner",
      addedAt: "2026-06-06T00:00:00.000Z",
      addedBy: memberUserId
    }]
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
