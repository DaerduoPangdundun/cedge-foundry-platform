import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import type { PlatformSearchKind } from "#shared/runtime";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectRecord,
  PlatformProjectService
} from "../platform/projects/platform_project_contract.js";
import type { PlatformProjectContextFilters } from "../platform/projects/project_context_filtering.js";
import type { PlatformRuntime } from "../core/runtime/platform_runtime_core.js";
import type {
  PlatformAssetGraphService,
  PlatformAssetGraphScopedQueryRequest,
  PlatformRuntimeServices,
  PlatformSystemService,
  PlatformWorkshopService
} from "../core/runtime/platform_runtime_services.js";
import { composePlatformRuntime } from "../core/runtime/platform_runtime_composition.js";
import { createPlatformApiRouter } from "./api_router.js";

type JsonObject = Record<string, unknown>;

interface ApiResponse {
  status: number;
  body: JsonObject;
}

describe("platform route registry", () => {
  it("resolves plugin routes from the live registry snapshot after router creation", async () => {
    const services = {
      system: systemService("2026-06-25T00:00:00.000Z", [])
    } satisfies Partial<PlatformRuntimeServices>;
    const runtime = runtimeStub(services as PlatformRuntimeServices);
    const handleApi = createPlatformApiRouter({
      appRoot: process.cwd(),
      runtime,
      presets: [],
      plugins: [],
      pluginDescriptors: [],
      pluginRegistry: { plugins: [], diagnostics: [] } as never,
      pluginRegistrySnapshot: async () => ({
        plugins: [],
        pluginRegistry: { plugins: [], diagnostics: [] } as never,
        pluginDescriptors: [{
          id: "marketplace-installed-plugin",
          title: { default: "Marketplace Installed Plugin" },
          capabilities: [{
            id: "plugin.marketplaceInstalled",
            title: { default: "Marketplace Installed" },
            category: "core",
            routes: ["/api/marketplace-installed"]
          }],
          routes: [{
            id: "marketplace-installed-route",
            requiredCapabilityIds: ["plugin.marketplaceInstalled"],
            buildRouteEntry: () => ({
              id: "marketplace-installed-route",
              pathPrefixes: ["/api/marketplace-installed"],
              handle: async (_request, response, url) => {
                response.statusCode = 200;
                response.setHeader("content-type", "application/json");
                response.end(JSON.stringify({
                  ok: true,
                  path: url.pathname
                }));
                return true;
              }
            })
          }]
        }]
      })
    });

    await withApi(handleApi, async (request) => {
      const dynamicRoute = await request("/api/marketplace-installed/status");
      assert.equal(dynamicRoute.status, 200);
      assert.equal(dynamicRoute.body.ok, true);
      assert.equal(dynamicRoute.body.path, "/api/marketplace-installed/status");
    });
  });

  it("wires project access services into project-scoped runtime routes", async () => {
    const generatedAt = "2026-06-17T00:00:00.000Z";
    const projectCalls: Array<{ projectId: string; options?: PlatformProjectAccessOptions }> = [];
    const searchScopes: unknown[] = [];
    const assetQueries: PlatformAssetGraphScopedQueryRequest[] = [];
    const services = {
      system: systemService(generatedAt, searchScopes),
      projects: projectService(generatedAt, projectCalls),
      workshop: workshopService(),
      assetGraph: assetGraphService(generatedAt, assetQueries)
    } satisfies Partial<PlatformRuntimeServices>;
    const runtime = runtimeStub(services as PlatformRuntimeServices);
    const handleApi = createPlatformApiRouter({
      appRoot: process.cwd(),
      runtime,
      presets: [],
      plugins: [],
      pluginDescriptors: [],
      pluginRegistry: { plugins: [], diagnostics: [] } as never,
      auth: authService("member_user")
    });

    await withApi(handleApi, async (request) => {
      const search = await request("/api/search?projectId=project-one&q=asset");
      assert.equal(search.status, 200);
      assert.equal(search.body.kind, "platform_search");

      const capabilities = await request("/api/runtime/capabilities?projectId=project-one");
      assert.equal(capabilities.status, 200);
      assert.equal(capabilities.body.ok, true);

      const bindings = await request("/api/workshop/bindings?projectId=project-one");
      assert.equal(bindings.status, 200);
      assert.equal(bindings.body.kind, "workshop_bindings");

      const assetQuery = await request("/api/assets/graph/query?projectId=project-one&limit=1");
      assert.equal(assetQuery.status, 200);
      assert.equal(assetQuery.body.kind, "platform_asset_graph_query");
    });

    assert.deepEqual(projectCalls.map((call) => [call.projectId, call.options?.actor]), [
      ["project-one", "member_user"],
      ["project-one", "member_user"],
      ["project-one", "member_user"],
      ["project-one", "member_user"]
    ]);
    assert.equal((searchScopes[0] as { projectId?: string; actor?: string }).projectId, "project-one");
    assert.equal((searchScopes[0] as { projectId?: string; actor?: string }).actor, "member_user");
    assert.equal(assetQueries[0]?.projectScope?.projectId, "project-one");
    assert.equal((assetQueries[0]?.projectScope as { actor?: string } | undefined)?.actor, "member_user");
  });
});

function runtimeStub(services: PlatformRuntimeServices): PlatformRuntime {
  const composition = composePlatformRuntime({ services });
  return {
    id: "foundry-platform-test",
    title: "Foundry Platform Test",
    services,
    capabilities: composition.capabilities,
    metadata: async () => ({
      ok: true,
      kind: "platform_runtime",
      generatedAt: "2026-06-17T00:00:00.000Z",
      id: "foundry-platform-test",
      title: { default: "Foundry Platform Test" },
      capabilities: composition.capabilities.list(),
      capabilityDescriptors: composition.capabilityDescriptors,
      businessCapabilities: [],
      preset: { id: "foundry-platform-test", title: { default: "Foundry Platform Test" } },
      shell: {
        workspaceName: { default: "Test workspace" },
        searchPlaceholder: { default: "Search" },
        assistName: { default: "Assist" }
      },
      sections: [],
      applications: [],
      homeActions: [],
      scenarioAssets: [],
      assetPacks: []
    }),
    rebuildIndexes: async () => undefined
  } as unknown as PlatformRuntime;
}

function systemService(generatedAt: string, searchScopes: unknown[]): PlatformSystemService {
  return {
    health: () => ({ ok: true, runtime: "test", generatedAt }),
    summary: async () => ({
      ok: true,
      kind: "platform_summary",
      generatedAt,
      totals: {},
      highlights: []
    }),
    search: async (
      query: string,
      limit: number,
      kind?: PlatformSearchKind,
      scope?: PlatformProjectContextFilters & PlatformProjectAccessOptions
    ) => {
      searchScopes.push(scope);
      return {
        ok: true,
        kind: "platform_search",
        generatedAt,
        query,
        limit,
        ...(kind ? { filterKind: kind } : {}),
        results: []
      };
    },
    searchDiagnostics: async () => ({
      ok: true,
      kind: "platform_search_diagnostics",
      generatedAt,
      query: "",
      limit: 0,
      results: [],
      diagnostics: []
    }),
    listSessions: async () => []
  } as unknown as PlatformSystemService;
}

function projectService(
  generatedAt: string,
  projectCalls: Array<{ projectId: string; options?: PlatformProjectAccessOptions }>
): PlatformProjectService {
  const unused = async (): Promise<never> => {
    throw new Error("not used");
  };
  return {
    listProjects: unused,
    getProject: async (projectId: string, options?: PlatformProjectAccessOptions) => {
      projectCalls.push({ projectId, options });
      return {
        ok: true,
        kind: "platform_project",
        generatedAt,
        project: projectRecord(projectId, options?.actor ?? "member_user")
      };
    },
    createProject: unused,
    listProjectMembers: unused,
    updateProjectMember: unused,
    removeProjectMember: unused,
    listResourceTypes: unused,
    listResources: async () => ({
      ok: true,
      kind: "platform_project_resources",
      generatedAt,
      total: 0,
      items: [],
      page: { limit: 100, nextCursor: null }}),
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
    createdAt: "2026-06-17T00:00:00.000Z",
    createdBy: memberUserId,
    updatedAt: "2026-06-17T00:00:00.000Z",
    updatedBy: memberUserId,
    tags: [],
    members: [{
      principalId: memberUserId,
      role: "member",
      addedAt: "2026-06-17T00:00:00.000Z",
      addedBy: memberUserId
    }]
  };
}

function workshopService(): PlatformWorkshopService {
  return {
    listDrafts: async () => [],
    getDraft: async () => null,
    saveDraft: async () => {
      throw new Error("not used");
    },
    listPublishedApps: async () => [],
    getPublishedApp: async () => null,
    publishDraft: async () => {
      throw new Error("not used");
    }
  };
}

function assetGraphService(
  generatedAt: string,
  assetQueries: PlatformAssetGraphScopedQueryRequest[]
): PlatformAssetGraphService {
  return {
    hasPersistedAssetGraph: () => false,
    schema: () => ({
      ok: true,
      kind: "platform_asset_graph_schema",
      generatedAt,
      nodeKinds: [],
      edgeKinds: []
    }),
    materialize: async () => ({
      ok: true,
      kind: "platform_asset_graph",
      generatedAt,
      runtimeId: "foundry-platform-test",
      nodes: [],
      edges: [],
      summary: {
        nodes: 0,
        edges: 0,
        nodeKinds: [],
        edgeKinds: [],
        sources: []
      }
    }),
    latestSnapshot: async () => ({ ok: false, status: 404, body: { error: "not found" } }),
    validate: async () => ({
      ok: true,
      kind: "platform_asset_graph_validation",
      generatedAt,
      issues: [],
      summary: { errors: 0, warnings: 0 }
    }),
    query: async (request: PlatformAssetGraphScopedQueryRequest) => {
      assetQueries.push(request);
      return {
        ok: true,
        kind: "platform_asset_graph_query",
        generatedAt,
        query: request,
        nodes: [],
        edges: [],
        total: 0,
        summary: {
          nodes: 0,
          edges: 0,
          nodeKinds: [],
          edgeKinds: [],
          sources: []
        }
      };
    },
    lineage: async () => ({
      ok: true,
      kind: "platform_asset_graph_lineage",
      generatedAt,
      root: null,
      nodes: [],
      edges: []
    }),
    impact: async () => ({
      ok: true,
      kind: "platform_asset_impact",
      generatedAt,
      root: null,
      nodes: [],
      edges: []
    })
  } as unknown as PlatformAssetGraphService;
}

function authService(userId: string): PlatformAuthService {
  return {
    authorizeRequest: async () => ({ allowed: true }),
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
        createdAt: "2026-06-17T00:00:00.000Z",
        updatedAt: "2026-06-17T00:00:00.000Z"
      },
      principal: {
        id: userId,
        displayName: userId,
        roles: [],
        groups: [],
        permissions: [],
        source: "verified_session"
      },
      auth: { ok: true },
      session: {
        sessionId: "session-member",
        userId,
        status: "active",
        createdAt: "2026-06-17T00:00:00.000Z",
        expiresAt: "2026-06-18T00:00:00.000Z",
        organizationId: "platform",
        spaceId: "platform-default"
      }
    })
  } as unknown as PlatformAuthService;
}

async function withApi(
  handleApi: ReturnType<typeof createPlatformApiRouter>,
  run: (request: (path: string) => Promise<ApiResponse>) => Promise<void>
): Promise<void> {
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    void handleApi(request, response, url);
  });

  try {
    await listen(server);
    const { port } = server.address() as AddressInfo;
    await run(async (path) => {
      const response = await fetch(`http://127.0.0.1:${port}${path}`);
      return {
        status: response.status,
        body: await response.json() as JsonObject
      };
    });
  } finally {
    await close(server);
  }
}

async function listen(server: Server): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });
}

async function close(server: Server): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => {
      if (error) {
        reject(error);
        return;
      }
      resolve();
    });
  });
}
