import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { DataConnectionStreamDefinitionRecord } from "#shared/data-connection";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformProjectResourceRecord } from "../../platform/projects/platform_project_contract.js";
import type { PlatformProjectResourceSearchFilters } from "../../platform/projects/platform_project_resource_persistence.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import { platformDataConnectionConfig } from "../config/config_types.js";
import {
  DATA_CONNECTION_SOURCE_RESOURCE_KIND,
  DATA_CONNECTION_SOURCE_RESOURCE_TYPE
} from "../resources/project_source_resources.js";
import type { DataConnectionConnectorAdapter, DataConnectionConnectorCatalog } from "./adapter.js";
import { builtInDataConnectionConnectorAdapters } from "./built_in.js";
import {
  MATLAB_AGENT_ID,
  MATLAB_ICON_URL,
  MATLAB_RESULTS_SYNC_ID,
  MATLAB_SOURCE_ID,
  MATLAB_SOURCE_TYPE_ID,
  MATLAB_WORKSPACE_SYNC_ID
} from "./matlab/matlab_connector_config.js";
import {
  createDataConnectionConnectorRegistryMaterializer,
  DATA_CONNECTION_REGISTRY_PROJECT_LOOKUP_CONCURRENCY
} from "./registry_materialization_service.js";

interface SearchRequest {
  namespace: string;
  filters: PlatformProjectResourceSearchFilters;
  tenant: PlatformTenantScope;
}

function tenantProjectScope() {
  return {
    projectId: "project-one",
    organizationId: "org-one",
    spaceId: "space-one"
  };
}

describe("data connection connector registry materializer", () => {
  it("coalesces full-registry catalog work across replicas through shared coordination", async () => {
    let catalogCalls = 0;
    let releaseCatalog: (() => void) | undefined;
    const catalogGate = new Promise<void>((resolve) => {
      releaseCatalog = resolve;
    });
    const baseAdapter = adapter();
    const countedAdapter: DataConnectionConnectorAdapter = {
      ...baseAdapter,
      catalog: async (generatedAt) => {
        catalogCalls += 1;
        await catalogGate;
        return baseAdapter.catalog(generatedAt);
      }
    };
    const coordination = new TestRegistryCoordination();
    const materializerOptions = {
      appRoot: process.cwd(),
      adapters: [countedAdapter],
      loadedConfig: platformDataConnectionConfig(),
      registryCacheTtlMs: 30_000,
      registryCoordination: coordination,
      version: "registry-cross-replica-test"
    };
    const first = createDataConnectionConnectorRegistryMaterializer(materializerOptions);
    const second = createDataConnectionConnectorRegistryMaterializer(materializerOptions);

    const firstRead = first.loadFullRegistry();
    await new Promise<void>((resolve) => setImmediate(resolve));
    const secondRead = second.loadFullRegistry();
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.equal(catalogCalls, 1);
    releaseCatalog?.();

    const [firstRegistry, secondRegistry] = await Promise.all([firstRead, secondRead]);
    assert.deepEqual(secondRegistry, firstRegistry);
    assert.equal(catalogCalls, 1);
  });

  it("invalidates the shared full-registry snapshot without coordinating actor-scoped projections", async () => {
    let catalogCalls = 0;
    const baseAdapter = adapter();
    const countedAdapter: DataConnectionConnectorAdapter = {
      ...baseAdapter,
      catalog: async (generatedAt) => {
        catalogCalls += 1;
        return baseAdapter.catalog(generatedAt);
      }
    };
    const coordination = new TestRegistryCoordination();
    const options = {
      appRoot: process.cwd(),
      adapters: [countedAdapter],
      loadedConfig: platformDataConnectionConfig(),
      registryCoordination: coordination,
      version: "registry-shared-invalidation-test"
    };
    const first = createDataConnectionConnectorRegistryMaterializer(options);
    const second = createDataConnectionConnectorRegistryMaterializer(options);

    await first.loadFullRegistry();
    await second.loadFullRegistry();
    assert.equal(catalogCalls, 1);
    first.invalidate();
    await new Promise<void>((resolve) => setImmediate(resolve));
    second.invalidate();
    await new Promise<void>((resolve) => setImmediate(resolve));
    await second.loadFullRegistry();
    assert.equal(catalogCalls, 2);
  });

  it("reuses the connector catalog snapshot while resolving project resources on every scoped read", async () => {
    let catalogCalls = 0;
    let projectResourceSearches = 0;
    const baseAdapter = adapter();
    const countedAdapter: DataConnectionConnectorAdapter = {
      ...baseAdapter,
      catalog: async (generatedAt) => {
        catalogCalls += 1;
        return baseAdapter.catalog(generatedAt);
      }
    };
    const persistence = {
      projectResources: {
        searchResources: async () => {
          projectResourceSearches += 1;
          return [];
        }
      }
    } as unknown as PlatformPersistenceService;
    const materializer = createDataConnectionConnectorRegistryMaterializer({
      appRoot: process.cwd(),
      adapters: [countedAdapter],
      loadedConfig: platformDataConnectionConfig(),
      persistence,
      projects: { getProject: async () => ({ project: { projectId: "project-one" } }) } as never,
      storage: { namespace: "registry-performance-test" }
    });

    await materializer.loadScopedRegistry(tenantProjectScope());
    await materializer.loadScopedRegistry(tenantProjectScope());
    await materializer.loadScopedRegistry(tenantProjectScope());

    assert.equal(catalogCalls, 1);
    assert.equal(projectResourceSearches, 6);
  });

  it("coalesces concurrent scoped reads without making sequential reads stale", async () => {
    let projectResourceSearches = 0;
    let releaseSearch: (() => void) | undefined;
    const searchGate = new Promise<void>((resolve) => {
      releaseSearch = resolve;
    });
    const persistence = {
      projectResources: {
        searchResources: async () => {
          projectResourceSearches += 1;
          await searchGate;
          return [];
        }
      }
    } as unknown as PlatformPersistenceService;
    const materializer = createDataConnectionConnectorRegistryMaterializer({
      appRoot: process.cwd(),
      adapters: [adapter()],
      loadedConfig: platformDataConnectionConfig(),
      persistence,
      projects: { getProject: async () => ({ project: { projectId: "project-one" } }) } as never,
      storage: { namespace: "registry-single-flight-test" }
    });

    const reads = [
      materializer.loadScopedRegistry({ ...tenantProjectScope(), actor: "actor-one" }),
      materializer.loadScopedRegistry({ ...tenantProjectScope(), actor: "actor-one" }),
      materializer.loadScopedRegistry({ ...tenantProjectScope(), actor: "actor-one" })
    ];
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.equal(projectResourceSearches, 1);
    releaseSearch?.();
    await Promise.all(reads);

    await materializer.loadScopedRegistry({ ...tenantProjectScope(), actor: "actor-one" });
    assert.equal(projectResourceSearches, 4);
  });

  it("exposes MATLAB as a built-in connector source in the registry response", async () => {
    await withEnv(MATLAB_ENV_KEYS, {}, async () => {
      const materializer = createDataConnectionConnectorRegistryMaterializer({
        appRoot: process.cwd(),
        adapters: builtInDataConnectionConnectorAdapters({ appRoot: process.cwd() }),
        loadedConfig: platformDataConnectionConfig(),
        registryCacheTtlMs: 0
      });

      const registry = await materializer.loadFullRegistry();
      const sourceTypes = registry.sourceTypes ?? [];
      const sourceType = sourceTypes.find((sourceType) => sourceType.id === MATLAB_SOURCE_TYPE_ID);
      const source = registry.sources.find((source) => source.id === MATLAB_SOURCE_ID);

      assert.equal(sourceType?.name, "MATLAB Engine");
      assert.equal(sourceType?.protocol, "MATLAB Engine / local service");
      assert.equal(sourceType?.iconUrl, MATLAB_ICON_URL);
      assert.equal(sourceType?.capabilities.includes("Workspace variables"), true);
      assert.equal(sourceType?.displayOrder, 3.5);
      assert.equal(source?.kind, MATLAB_SOURCE_TYPE_ID);
      assert.equal(source?.iconUrl, MATLAB_ICON_URL);
      assert.equal(source?.runtime, "external_http");
      assert.equal(source?.status, "planned");
      assert.deepEqual(source?.syncIds, [MATLAB_WORKSPACE_SYNC_ID, MATLAB_RESULTS_SYNC_ID]);
      assert.equal(registry.syncs.some((sync) => sync.id === MATLAB_WORKSPACE_SYNC_ID), true);
      assert.equal(registry.syncs.some((sync) => sync.id === MATLAB_RESULTS_SYNC_ID), true);
      assert.equal(registry.agents.some((agent) => agent.id === MATLAB_AGENT_ID), true);
      assert.equal(registry.gaps.includes("Duplicate connector source type id: matlab-engine"), false);
    });
  });

  it("loads scoped project source resources through paged projection search", async () => {
    let listResourcesCalls = 0;
    const searchRequests: SearchRequest[] = [];
    const firstPage = Array.from({ length: 501 }, (_, index) => projectResource({
      resourceId: `source-page-one-${String(index).padStart(3, "0")}`,
      updatedAt: new Date(Date.UTC(2026, 6, 3, 0, 0, 501 - index)).toISOString()
    }));
    const secondPageResource = projectResource({
      resourceId: "source-page-two",
      name: "Paged Source",
      updatedAt: "2026-07-02T00:00:00.000Z",
      metadata: {
        dataConnection: {
          kind: DATA_CONNECTION_SOURCE_RESOURCE_KIND,
          sourceTypeId: "registry-materializer-test",
          sourceId: "source-registry-materializer-test",
          objectRef: "paged-object",
          syncIds: [],
          savedAt: "2026-07-02T00:00:00.000Z"
        }
      }
    });
    const persistence = {
      projectResources: {
        listResources: async () => {
          listResourcesCalls += 1;
          throw new Error("scoped registry materialization must not scan project resource lists");
        },
        searchResources: async (
          namespace: string,
          filters: PlatformProjectResourceSearchFilters = {},
          tenant: PlatformTenantScope = {}
        ) => {
          searchRequests.push({ namespace, filters, tenant });
          return filters.cursor ? [secondPageResource] : firstPage;
        }
      }
    } as unknown as PlatformPersistenceService;
    const materializer = createDataConnectionConnectorRegistryMaterializer({
      appRoot: process.cwd(),
      adapters: [adapter({
        sources: [catalogSource("source-registry-materializer-test", [])],
        syncs: [catalogSync("configured-sync", "source-registry-materializer-test")]
      })],
      loadedConfig: platformDataConnectionConfig(),
      persistence,
      storage: { namespace: "registry-materializer-test" }
    });

    const registry = await materializer.loadScopedRegistry({
      projectId: "project-one",
      organizationId: "org-one",
      spaceId: "space-one"
    });

    assert.equal(listResourcesCalls, 0);
    assert.equal(searchRequests.length, 4);
    const sourceSearchRequests = searchRequests.filter((request) => request.filters.resourceType === DATA_CONNECTION_SOURCE_RESOURCE_TYPE);
    assert.equal(sourceSearchRequests.length, 2);
    assert.equal(sourceSearchRequests[0]?.namespace, "registry-materializer-test");
    assert.deepEqual(sourceSearchRequests[0]?.filters, {
      projectId: "project-one",
      status: "active",
      resourceType: DATA_CONNECTION_SOURCE_RESOURCE_TYPE,
      limit: 501
    });
    assert.equal(typeof sourceSearchRequests[1]?.filters.cursor, "string");
    assert.deepEqual(sourceSearchRequests[1]?.filters, {
      projectId: "project-one",
      status: "active",
      resourceType: DATA_CONNECTION_SOURCE_RESOURCE_TYPE,
      cursor: sourceSearchRequests[1]?.filters.cursor,
      limit: 501
    });
    assert.deepEqual(sourceSearchRequests[0]?.tenant, {
      organizationId: "org-one",
      spaceId: "space-one"
    });
    assert.deepEqual(sourceSearchRequests[1]?.tenant, {
      organizationId: "org-one",
      spaceId: "space-one"
    });
    assert.equal(registry.sources.some((source) => source.id === "source-page-two"), true);
  });

  it("projects persisted project Streams into the scoped registry with the same tenant boundary", async () => {
    const streamRequests: Array<{
      namespace: string;
      filters: Record<string, unknown>;
    }> = [];
    const sourceResource = projectResource({
      resourceId: "redis-resource",
      name: "Project Redis",
      metadata: {
        dataConnection: {
          kind: DATA_CONNECTION_SOURCE_RESOURCE_KIND,
          sourceTypeId: "registry-materializer-test",
          sourceId: "source-registry-materializer-test",
          objectRef: "redis-streams",
          syncIds: [],
          savedAt: "2026-07-28T00:00:00.000Z"
        }
      }
    });
    const persistence = {
      projectResources: {
        searchResources: async () => [sourceResource]
      },
      dataConnectionStream: {
        listDefinitions: async (namespace: string, filters: Record<string, unknown>) => {
          streamRequests.push({ namespace, filters });
          return [{
            streamId: "stream-one",
            projectId: "project-one",
            resourceId: "stream-resource",
            sourceId: "redis-resource",
            syncId: "streaming-sync",
            sourceBinding: {
              kind: "redis_stream",
              streamKey: "orders",
              consumerGroup: "foundry"
            },
            name: "Orders stream",
            status: "configured",
            partitionCount: 1,
            compression: "zstd",
            schemaMode: "explicit",
            schemaDigest: "digest",
            schema: [{ name: "orderId", type: "string", nullable: false }],
            hotRetentionSeconds: 3600,
            createdAt: "2026-07-28T00:00:00.000Z",
            updatedAt: "2026-07-28T00:00:00.000Z"
          }];
        }
      }
    } as unknown as PlatformPersistenceService;
    const materializer = createDataConnectionConnectorRegistryMaterializer({
      appRoot: process.cwd(),
      adapters: [adapter({
        sources: [catalogSource("source-registry-materializer-test", [])]
      })],
      loadedConfig: platformDataConnectionConfig(),
      persistence,
      storage: { namespace: "registry-stream-projection" }
    });

    const registry = await materializer.loadScopedRegistry({
      projectId: "project-one",
      organizationId: "org-one",
      spaceId: "space-one"
    });

    assert.deepEqual(streamRequests, [{
      namespace: "registry-stream-projection",
      filters: {
        projectId: "project-one",
        organizationId: "org-one",
        spaceId: "space-one",
        limit: 10_001
      }
    }]);
    assert.equal(registry.syncs.find((sync) => sync.id === "streaming-sync")?.mode, "streaming");
    assert.deepEqual(
      registry.sources.find((source) => source.id === "redis-resource")?.syncIds,
      ["streaming-sync"]
    );
  });

  it("fails closed before scoped project resources can grow past the control-plane budget", async () => {
    let requestedLimit = 0;
    const persistence = {
      projectResources: {
        searchResources: async (
          _namespace: string,
          filters: PlatformProjectResourceSearchFilters = {}
        ) => {
          requestedLimit = filters.limit ?? 0;
          return Array.from({ length: 3 }, (_, index) => projectResource({
            resourceId: `bounded-source-${index}`,
            updatedAt: new Date(Date.UTC(2026, 6, 3, 0, 0, 3 - index)).toISOString()
          }));
        }
      }
    } as unknown as PlatformPersistenceService;
    const materializer = createDataConnectionConnectorRegistryMaterializer({
      appRoot: process.cwd(),
      adapters: [adapter()],
      loadedConfig: platformDataConnectionConfig(),
      persistence,
      scopedRegistryResourceLimit: 2
    });

    await assert.rejects(
      materializer.loadScopedRegistry(tenantProjectScope()),
      /project resources control-plane limit of 2/
    );
    assert.equal(requestedLimit, 3);
  });

  it("fails closed when persisted Stream definitions exceed the registry budget", async () => {
    let requestedLimit = 0;
    const persistence = {
      projectResources: {
        searchResources: async () => []
      },
      dataConnectionStream: {
        listDefinitions: async (_namespace: string, filters: { limit?: number }) => {
          requestedLimit = filters.limit ?? 0;
          return [streamDefinition("stream-a"), streamDefinition("stream-b"), streamDefinition("stream-c")];
        }
      }
    } as unknown as PlatformPersistenceService;
    const materializer = createDataConnectionConnectorRegistryMaterializer({
      appRoot: process.cwd(),
      adapters: [adapter()],
      loadedConfig: platformDataConnectionConfig(),
      persistence,
      scopedRegistryStreamDefinitionLimit: 2
    });

    await assert.rejects(
      materializer.loadScopedRegistry(tenantProjectScope()),
      /Stream definitions control-plane limit of 2/
    );
    assert.equal(requestedLimit, 3);
  });

  it("fails closed when scoped project resource pagination stalls", async () => {
    const stalledPage = Array.from({ length: 501 }, (_, index) => projectResource({
      resourceId: `source-stalled-${String(index).padStart(3, "0")}`,
      updatedAt: new Date(Date.UTC(2026, 6, 4, 0, 0, 501 - index)).toISOString()
    }));
    const persistence = {
      projectResources: {
        searchResources: async () => stalledPage
      }
    } as unknown as PlatformPersistenceService;
    const materializer = createDataConnectionConnectorRegistryMaterializer({
      appRoot: process.cwd(),
      adapters: [adapter()],
      loadedConfig: platformDataConnectionConfig(),
      persistence,
      storage: { namespace: "registry-materializer-stalled" }
    });

    await assert.rejects(
      materializer.loadScopedRegistry(tenantProjectScope()),
      /scoped registry pagination cursor did not advance/
    );
  });

  it("preserves project resource persistence method context while loading scoped resources", async () => {
    class ContextualProjectResources {
      public searched = false;

      async searchResources(): Promise<PlatformProjectResourceRecord[]> {
        this.searched = true;
        return [];
      }
    }

    const projectResources = new ContextualProjectResources();
    const materializer = createDataConnectionConnectorRegistryMaterializer({
      appRoot: process.cwd(),
      adapters: [adapter()],
      loadedConfig: platformDataConnectionConfig(),
      persistence: {
        projectResources
      } as unknown as PlatformPersistenceService
    });

    await materializer.loadScopedRegistry({
      projectId: "project-one",
      organizationId: "org-one",
      spaceId: "space-one"
    });

    assert.equal(projectResources.searched, true);
  });

  it("does not expose configured source bindings for unavailable scoped projects", async () => {
    let searched = false;
    const materializer = createDataConnectionConnectorRegistryMaterializer({
      appRoot: process.cwd(),
      adapters: [adapter({
        sources: [
          catalogSource("configured-source", ["missing-project"]),
          catalogGlobalSource("global-source")
        ],
        syncs: [
          catalogSync("configured-sync", "configured-source"),
          catalogSync("global-sync", "global-source")
        ]
      })],
      loadedConfig: platformDataConnectionConfig(),
      persistence: {
        projectResources: {
          getProject: async () => null,
          searchResources: async () => {
            searched = true;
            return [];
          }
        }
      } as unknown as PlatformPersistenceService
    });

    const registry = await materializer.loadScopedRegistry({
      projectId: "missing-project",
      organizationId: "org-one",
      spaceId: "space-one"
    });

    assert.equal(searched, false);
    assert.deepEqual(registry.sources.map((source) => source.id), ["global-source"]);
    assert.deepEqual(registry.syncs.map((sync) => sync.id), ["global-sync"]);
    assert.equal(registry.summary.sources, 1);
    assert.equal(registry.gaps.some((gap) => gap.includes("missing-project")), true);
  });

  it("filters unavailable configured project bindings from the full registry", async () => {
    const materializer = createDataConnectionConnectorRegistryMaterializer({
      appRoot: process.cwd(),
      adapters: [adapter({
        sources: [catalogSource("configured-source", ["project-one", "legacy-project"])]
      })],
      loadedConfig: platformDataConnectionConfig(),
      projects: {
        getProject: async (projectId: string) => ({
          ok: true,
          kind: "platform_project",
          generatedAt: "2026-07-05T00:00:00.000Z",
          project: projectId === "project-one" ? projectRecord(projectId) : null
        })
      }
    });

    const registry = await materializer.loadFullRegistry();

    assert.deepEqual(
      registry.sources.find((source) => source.id === "configured-source")?.projectBindings?.map((binding) => binding.projectId),
      ["project-one"]
    );
    assert.equal(registry.gaps.some((gap) => gap.includes("legacy-project")), true);
  });

  it("bounds configured project binding validation fanout", async () => {
    const projectIds = Array.from({ length: 12 }, (_, index) => `project-${index}`);
    let active = 0;
    let peak = 0;
    const materializer = createDataConnectionConnectorRegistryMaterializer({
      appRoot: process.cwd(),
      adapters: [adapter({
        sources: [catalogSource("configured-source", projectIds)]
      })],
      loadedConfig: platformDataConnectionConfig(),
      projects: {
        getProject: async (projectId: string) => {
          active += 1;
          peak = Math.max(peak, active);
          await new Promise((resolve) => setTimeout(resolve, 1));
          active -= 1;
          return {
            ok: true,
            kind: "platform_project" as const,
            generatedAt: "2026-08-13T00:00:00.000Z",
            project: projectRecord(projectId)
          };
        }
      }
    });

    const registry = await materializer.loadFullRegistry();

    assert.equal(peak, DATA_CONNECTION_REGISTRY_PROJECT_LOOKUP_CONCURRENCY);
    assert.deepEqual(
      registry.sources.find((source) => source.id === "configured-source")?.projectBindings?.map((binding) => binding.projectId),
      projectIds
    );
  });
});

class TestRegistryCoordination {
  private readonly values = new Map<string, unknown>();
  private readonly locks = new Set<string>();

  async delete(key: string): Promise<number> {
    return this.values.delete(key) ? 1 : 0;
  }

  async getJson<T>(key: string): Promise<T | null> {
    return (this.values.get(key) as T | undefined) ?? null;
  }

  async setJson(key: string, value: unknown): Promise<void> {
    this.values.set(key, value);
  }

  async withLock<T>(key: string, _ttlMs: number, task: () => Promise<T>): Promise<T> {
    if (this.locks.has(key)) throw new Error(`Redis lock is already held: ${key}`);
    this.locks.add(key);
    try {
      return await task();
    } finally {
      this.locks.delete(key);
    }
  }
}

function projectResource(overrides: Partial<PlatformProjectResourceRecord> = {}): PlatformProjectResourceRecord {
  return {
    resourceId: "source-resource",
    projectId: "project-one",
    name: "Source Resource",
    kind: "link",
    resourceType: DATA_CONNECTION_SOURCE_RESOURCE_TYPE,
    icon: "database",
    status: "active",
    createdAt: "2026-07-01T00:00:00.000Z",
    createdBy: "tester",
    updatedAt: "2026-07-01T00:00:00.000Z",
    updatedBy: "tester",
    tags: [],
    ...overrides
  };
}

function adapter(catalog: Partial<DataConnectionConnectorCatalog> = {}): DataConnectionConnectorAdapter {
  return {
    manifest: {
      id: "platform.registry-materializer-test",
      sourceTypeId: "registry-materializer-test",
      name: "Registry Materializer Test",
      vendor: "Test",
      family: "Test",
      protocol: "test",
      version: "0.1.0",
      status: "experimental",
      capabilities: [],
      operations: [],
      auth: {
        mode: "none",
        secretRefRequired: false,
        fields: []
      },
      runtime: {
        placement: "connector_service",
        adapterId: "platform.registry-materializer-test"
      },
      tags: [],
      governance: {
        dataClassification: [],
        networkPolicy: "local test",
        writebackPolicy: "read-only",
        auditEvents: []
      }
    },
    catalog: () => ({
      sourceTypes: [],
      sources: catalog.sources ?? [],
      syncs: catalog.syncs ?? [],
      agents: catalog.agents ?? [],
      webhooks: catalog.webhooks ?? [],
      governance: {
        credentialStorage: "test",
        writebackPolicy: "read-only",
        audit: []
      },
      ...(catalog.sourceTypes ? { sourceTypes: catalog.sourceTypes } : {}),
      ...(catalog.governance ? { governance: catalog.governance } : {})
    })
  };
}

function catalogSource(
  sourceId: string,
  projectIds: string[]
): DataConnectionConnectorCatalog["sources"][number] {
  return {
    id: sourceId,
    name: sourceId,
    kind: "registry-materializer-test",
    status: "ready",
    runtime: "external_http",
    system: "test",
    description: sourceId,
    owner: "test",
    authMode: "none",
    ontologyDataSources: [],
    capabilities: [],
    syncIds: ["configured-sync"],
    agentIds: [],
    webhookIds: [],
    projectBindings: projectIds.map((projectId) => ({
      projectId,
      origin: "configured_source" as const
    })),
    health: {
      configured: true,
      diagnostics: []
    }
  };
}

function catalogGlobalSource(sourceId: string): DataConnectionConnectorCatalog["sources"][number] {
  return {
    id: sourceId,
    name: sourceId,
    kind: "registry-materializer-test",
    status: "ready",
    runtime: "external_http",
    system: "test",
    description: sourceId,
    owner: "test",
    authMode: "none",
    ontologyDataSources: [],
    capabilities: [],
    syncIds: ["global-sync"],
    agentIds: [],
    webhookIds: [],
    health: {
      configured: true,
      diagnostics: []
    }
  };
}

function catalogSync(
  syncId: string,
  sourceId: string
): DataConnectionConnectorCatalog["syncs"][number] {
  return {
    id: syncId,
    sourceId,
    name: syncId,
    mode: "manual",
    status: "ready",
    target: "test",
    description: syncId,
    schedule: "manual",
    tools: [],
    blockers: []
  };
}

function projectRecord(projectId: string) {
  return {
    projectId,
    name: projectId,
    description: projectId,
    portfolio: "test",
    role: "owner" as const,
    status: "active" as const,
    icon: "database",
    createdAt: "2026-07-05T00:00:00.000Z",
    createdBy: "tester",
    updatedAt: "2026-07-05T00:00:00.000Z",
    updatedBy: "tester",
    tags: [],
    members: []
  };
}

function streamDefinition(streamId: string): DataConnectionStreamDefinitionRecord {
  return {
    streamId,
    projectId: "project-one",
    resourceId: `resource-${streamId}`,
    sourceId: "source-registry-materializer-test",
    syncId: `sync-${streamId}`,
    sourceBinding: {
      kind: "redis_stream",
      streamKey: streamId,
      consumerGroup: "foundry"
    },
    name: streamId,
    status: "configured",
    partitionCount: 1,
    compression: "zstd",
    schemaMode: "explicit",
    schemaDigest: `digest-${streamId}`,
    schema: [{ name: "id", type: "string", nullable: false }],
    hotRetentionSeconds: 3_600,
    createdAt: "2026-07-28T00:00:00.000Z",
    updatedAt: "2026-07-28T00:00:00.000Z"
  };
}

const MATLAB_ENV_KEYS = [
  "MATLAB_CONNECTOR_SERVICE_URL",
  "PLATFORM_MATLAB_CONNECTOR_SERVICE_URL",
  "MATLAB_CONNECTOR_PUBLIC_ENDPOINT",
  "PLATFORM_MATLAB_CONNECTOR_PUBLIC_ENDPOINT",
  "MATLAB_CONNECTOR_SESSION",
  "PLATFORM_MATLAB_CONNECTOR_SESSION"
];

async function withEnv<T>(
  keys: string[],
  overrides: Record<string, string>,
  run: () => Promise<T>
): Promise<T> {
  const original = new Map(keys.map((key) => [key, process.env[key]]));
  try {
    for (const key of keys) delete process.env[key];
    for (const [key, value] of Object.entries(overrides)) process.env[key] = value;
    return await run();
  } finally {
    for (const key of keys) {
      const value = original.get(key);
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  }
}
