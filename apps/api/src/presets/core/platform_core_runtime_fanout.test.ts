import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SqlStudioWorkspaceResponse } from "#shared/sql-studio";
import type {
  CodeChangeSummary,
  CodeLineage,
  CodeProjectContext,
  CodeRepository
} from "#shared/code";
import type {
  PlatformProjectRecord,
  PlatformProjectResourceRecord,
  PlatformProjectService
} from "../../platform/projects/platform_project_contract.js";
import { bindVerifiedAgentObjectAccess } from "../../platform/agents/platform_agent_object_access.js";
import type { PlatformMemoryService } from "../../core/runtime/platform_runtime_services.js";
import { createListMcpToolsToolRun } from "./platform_core_runtime_action_tools.js";
import {
  createListDataConnectionsToolRun,
  createListPipelinesToolRun
} from "./platform_core_runtime_catalog_tools.js";
import { createListCodeToolRun } from "./platform_core_runtime_code_tools.js";
import {
  PLATFORM_CORE_CATALOG_FANOUT_CONCURRENCY,
  PLATFORM_CORE_DETAIL_FANOUT_CONCURRENCY
} from "./platform_core_runtime_concurrency.js";
import { createListFoundryConfigToolRun } from "./platform_core_runtime_foundry_config_tools.js";
import { createLongTurnMemoryToolRun } from "./platform_core_runtime_memory_tools.js";
import { createListProjectResourcesToolRun } from "./platform_core_runtime_project_resource_tools.js";
import { createListResourceManagementToolRun } from "./platform_core_runtime_state_tools.js";
import { createListSqlStudioToolRun } from "./platform_core_runtime_workspace_tools.js";

describe("Platform Core runtime catalog fanout", () => {
  it("bounds the real SQL Studio account workspace catalog", async () => {
    const projectIds = Array.from({ length: 11 }, (_, index) => `project-${index}`);
    let active = 0;
    let peak = 0;
    const run = await createListSqlStudioToolRun(verifiedInput({
      scope: "account",
      projectIds,
      projectLimit: 20,
      limit: 20
    }), {
      sqlStudio: () => ({
        workspace: async (options) => {
          const projectId = options?.projectId ?? "unscoped";
          active += 1;
          peak = Math.max(peak, active);
          await new Promise((resolve) => setTimeout(resolve, 1));
          active -= 1;
          return emptySqlWorkspace(projectId);
        }
      })
    });

    const result = run.result as {
      ok?: boolean;
      projectIds?: string[];
      workspaceCount?: number;
    };
    assert.equal(peak, PLATFORM_CORE_CATALOG_FANOUT_CONCURRENCY);
    assert.equal(result.ok, true);
    assert.equal(result.workspaceCount, projectIds.length);
    assert.deepEqual(result.projectIds, projectIds);
  });

  it("bounds Code repository detail expansion to three repositories", async () => {
    const projectIds = Array.from({ length: 8 }, (_, index) => `project-${index}`);
    let activeDetails = 0;
    let peakDetails = 0;
    const detail = async <T>(value: T): Promise<T> => {
      activeDetails += 1;
      peakDetails = Math.max(peakDetails, activeDetails);
      await new Promise((resolve) => setTimeout(resolve, 1));
      activeDetails -= 1;
      return value;
    };
    const run = await createListCodeToolRun(verifiedInput({
      scope: "account",
      projectIds,
      projectLimit: 20,
      limit: 20
    }), {
      code: () => ({
        listRepositories: async (context) => context ? [repository(context)] : [],
        listBranches: async () => detail([]),
        listChecks: async () => detail([]),
        listBuilds: async () => detail([]),
        getChanges: async (repoId) => detail(changes(repoId)),
        getLineage: async (repoId) => detail(lineage(repoId))
      })
    });

    const result = run.result as {
      ok?: boolean;
      projectIds?: string[];
      repositoryCount?: number;
    };
    assert.equal(
      peakDetails,
      PLATFORM_CORE_DETAIL_FANOUT_CONCURRENCY * 5
    );
    assert.equal(result.ok, true);
    assert.equal(result.repositoryCount, projectIds.length);
    assert.deepEqual(result.projectIds, projectIds);
  });

  it("bounds project resource file inventory fanout", async () => {
    const projects = Array.from(
      { length: 3 },
      (_, index) => project(`project-${index}`)
    );
    const resources = projects.flatMap((projectRecord) => Array.from(
      { length: 5 },
      (_, index) => resource(projectRecord.projectId, `resource-${index}`)
    ));
    let active = 0;
    let peak = 0;
    const projectService = {
      listProjects: async () => ({
        ok: true as const,
        kind: "platform_projects" as const,
        generatedAt: "2026-08-13T00:00:00.000Z",
        total: projects.length,
        items: projects,
        page: { limit: 100, nextCursor: null }
      }),
      searchResources: async () => ({
        ok: true as const,
        kind: "platform_project_resources" as const,
        generatedAt: "2026-08-13T00:00:00.000Z",
        total: resources.length,
        items: resources,
        page: { limit: 100, nextCursor: null }
      }),
      listResourceFiles: async (projectId: string, resourceId: string) => {
        active += 1;
        peak = Math.max(peak, active);
        await new Promise((resolve) => setTimeout(resolve, 1));
        active -= 1;
        return {
    ok: true as const,
    kind: "platform_project_resource_files" as const,
    generatedAt: "2026-08-13T00:00:00.000Z",
    total: 1,
    items: [{
            projectId,
            resourceId,
            fileId: `${resourceId}-file`,
            fileName: "data.json",
            sizeBytes: 64,
            sha256: "a".repeat(64),
            createdAt: "2026-08-13T00:00:00.000Z",
            createdBy: "operator-test"
        }],
    page: { limit: 500, nextCursor: null }
};
      }
    } as Partial<PlatformProjectService> as PlatformProjectService;
    const run = await createListProjectResourcesToolRun(verifiedInput({
      scope: "account",
      projectLimit: 3,
      resourceLimit: 5,
      fileLimit: 2,
      includeFiles: true
    }), {
      projects: () => projectService
    });

    const result = run.result as {
      ok?: boolean;
      projectCount?: number;
      resourceCount?: number;
      filePreviewCount?: number;
    };
    assert.equal(peak, PLATFORM_CORE_CATALOG_FANOUT_CONCURRENCY);
    assert.equal(result.ok, true);
    assert.equal(result.projectCount, projects.length);
    assert.equal(result.resourceCount, resources.length);
    assert.equal(result.filePreviewCount, resources.length);
  });

  it("bounds Data Connection registry fanout across visible projects", async () => {
    const projectIds = Array.from({ length: 10 }, (_, index) => `project-${index}`);
    const tracker = fanoutTracker();
    const run = await createListDataConnectionsToolRun(verifiedInput({
      scope: "account",
      projectIds,
      projectLimit: 20,
      limit: 20
    }), {
      dataConnection: () => ({
        registry: async () => tracker.run(emptyDataConnectionRegistry())
      } as never)
    });

    const result = run.result as { ok?: boolean; registryCount?: number };
    assert.equal(tracker.peak, PLATFORM_CORE_CATALOG_FANOUT_CONCURRENCY);
    assert.equal(result.ok, true);
    assert.equal(result.registryCount, projectIds.length);
  });

  it("bounds Pipeline workspace expansion across resources", async () => {
    const projectIds = Array.from({ length: 3 }, (_, index) => `project-${index}`);
    const resources = projectIds.flatMap((projectId) => Array.from(
      { length: 5 },
      (_, index) => ({
        ...resource(projectId, `pipeline-${index}`),
        resourceType: "data-pipeline"
      })
    ));
    const tracker = fanoutTracker();
    const run = await createListPipelinesToolRun(verifiedInput({
      scope: "account",
      projectIds,
      includeGraph: false,
      includeWorkspace: true,
      limit: 20
    }), {
      pipeline: () => ({
        graph: async () => emptyPipelineGraph(),
        workspace: async (filters) => tracker.run(emptyPipelineWorkspace(
          filters?.projectId ?? "unscoped",
          filters?.resourceId ?? "unscoped"
        ))
      }),
      projects: () => ({
        searchResources: async () => ({
          ok: true as const,
          kind: "platform_project_resources" as const,
          generatedAt: "2026-08-13T00:00:00.000Z",
          total: resources.length,
          items: resources,
          page: { limit: 100, nextCursor: null }
        })
      } as never)
    });

    const result = run.result as { ok?: boolean; workspaceCount?: number };
    assert.equal(tracker.peak, PLATFORM_CORE_CATALOG_FANOUT_CONCURRENCY);
    assert.equal(result.ok, true);
    assert.equal(result.workspaceCount, resources.length);
  });

  it("shares one bounded project fanout across Foundry Config drafts and workspaces", async () => {
    const projectIds = Array.from({ length: 10 }, (_, index) => `project-${index}`);
    const tracker = fanoutTracker();
    const run = await createListFoundryConfigToolRun(verifiedInput({
      scope: "account",
      projectIds,
      projectLimit: 20,
      includeWorkspace: true,
      includeApprovals: false
    }), {
      foundryConfig: () => ({
        listDrafts: async () => tracker.run([]),
        workspace: async () => tracker.run(emptyFoundryConfigWorkspace()),
        listOntologyOverlayApprovals: async () => []
      })
    });

    const result = run.result as { ok?: boolean; workspaceCount?: number };
    assert.equal(tracker.peak, PLATFORM_CORE_CATALOG_FANOUT_CONCURRENCY);
    assert.equal(result.ok, true);
    assert.equal(result.workspaceCount, projectIds.length);
  });

  it("bounds long-turn memory search fanout across visible projects", async () => {
    const projectIds = Array.from({ length: 10 }, (_, index) => `project-${index}`);
    const tracker = fanoutTracker();
    const memory = {
      searchLongTurn: async (query: string, _datasetId: string | undefined, _limit: number | undefined, scope: { projectId?: string }) =>
        tracker.run({
          ok: true as const,
          query,
          projectId: scope.projectId,
          indexId: "platform_long_turn_memory",
          retrieval: "keyword" as const,
          results: []
        })
    } as Partial<PlatformMemoryService> as PlatformMemoryService;
    const run = await createLongTurnMemoryToolRun(verifiedInput({
      scope: "account",
      projectIds,
      projectLimit: 20,
      query: "bounded search"
    }), {
      memory: () => memory
    });

    const result = run.result as { ok?: boolean; projectIds?: string[] };
    assert.equal(tracker.peak, PLATFORM_CORE_CATALOG_FANOUT_CONCURRENCY);
    assert.equal(result.ok, true);
    assert.deepEqual(result.projectIds, projectIds);
  });

  it("bounds MCP tool-surface fanout across visible projects", async () => {
    const projectIds = Array.from({ length: 10 }, (_, index) => `project-${index}`);
    const tracker = fanoutTracker();
    const run = await createListMcpToolsToolRun(verifiedInput({
      scope: "account",
      projectIds,
      projectLimit: 20
    }), {
      mcp: () => ({
        toolSurface: async (scope) => tracker.run(emptyMcpSurface(scope?.projectId))
      })
    });

    const result = run.result as { ok?: boolean; projectIds?: string[] };
    assert.equal(tracker.peak, PLATFORM_CORE_CATALOG_FANOUT_CONCURRENCY);
    assert.equal(result.ok, true);
    assert.deepEqual(result.projectIds, projectIds);
  });

  it("bounds and caps Resource Management AIP usage fanout", async () => {
    const requestedProjectIds = Array.from({ length: 30 }, (_, index) => `project-${index}`);
    const tracker = fanoutTracker();
    let calls = 0;
    const run = await createListResourceManagementToolRun(verifiedInput({
      scope: "account",
      projectIds: requestedProjectIds,
      projectLimit: 200,
      includeAipUsage: true,
      includeResourceQueues: false
    }), {
      resourceManagement: () => ({
        listAipUsage: async () => {
          calls += 1;
          return tracker.run(emptyAipUsage());
        }
      } as never)
    });

    const result = run.result as { ok?: boolean; projectIds?: string[] };
    assert.equal(tracker.peak, PLATFORM_CORE_CATALOG_FANOUT_CONCURRENCY);
    assert.equal(calls, 20);
    assert.equal(result.ok, true);
    assert.deepEqual(result.projectIds, requestedProjectIds.slice(0, 20));
  });
});

function verifiedInput<T extends Record<string, unknown>>(input: T): T {
  return bindVerifiedAgentObjectAccess(input, {
    organizationId: "org-test",
    spaceId: "space-test",
    mode: "read",
    principal: {
      id: "operator-test",
      displayName: "Operator Test",
      roles: [],
      groups: ["operators"],
      permissions: [],
      source: "verified_session"
    }
  });
}

function emptySqlWorkspace(projectId: string): SqlStudioWorkspaceResponse {
  return {
    ok: true,
    kind: "sql_studio_workspace",
    generatedAt: "2026-08-13T00:00:00.000Z",
    project: {
      id: projectId,
      name: projectId,
      path: `/Core/${projectId}`,
      owner: "operator-test"
    },
    folders: [],
    worksheets: [],
    history: [],
    builds: [],
    lineage: { nodes: [], edges: [] }
  };
}

function repository(context: CodeProjectContext): CodeRepository {
  return {
    repoId: `${context.projectId}-code`,
    name: `${context.projectId} Code`,
    description: "Performance test repository",
    branch: "main",
    root: `/code/${context.projectId}`,
    managed: true,
    kind: "pipeline",
    status: "active",
    entrypoint: "transforms/main.py",
    languages: ["python"],
    updatedAt: "2026-08-13T00:00:00.000Z",
    capabilities: ["checks", "lineage"],
    tags: [],
    projectContext: context,
    projectId: context.projectId,
    resourceId: `${context.projectId}-code-resource`,
    resourceType: "code-repository"
  };
}

function changes(repoId: string): CodeChangeSummary {
  return {
    repoId,
    branch: "main",
    dirty: false,
    generatedAt: "2026-08-13T00:00:00.000Z",
    files: [],
    summary: { changedFiles: 0, checksFailed: 0 }
  };
}

function lineage(repoId: string): CodeLineage {
  return {
    repoId,
    generatedAt: "2026-08-13T00:00:00.000Z",
    transforms: [],
    nodes: [],
    edges: [],
    diagnostics: []
  };
}

function project(projectId: string): PlatformProjectRecord {
  return {
    projectId,
    name: projectId,
    portfolio: "Core",
    role: "member",
    status: "active",
    icon: "folder",
    createdAt: "2026-08-13T00:00:00.000Z",
    createdBy: "operator-test",
    updatedAt: "2026-08-13T00:00:00.000Z",
    updatedBy: "operator-test",
    tags: [],
    members: []
  };
}

function resource(
  projectId: string,
  resourceId: string
): PlatformProjectResourceRecord {
  return {
    projectId,
    resourceId: `${projectId}-${resourceId}`,
    name: resourceId,
    kind: "file",
    resourceType: "upload-files",
    status: "active",
    icon: "database",
    createdAt: "2026-08-13T00:00:00.000Z",
    createdBy: "operator-test",
    updatedAt: "2026-08-13T00:00:00.000Z",
    updatedBy: "operator-test",
    tags: []
  };
}

function fanoutTracker() {
  return {
    active: 0,
    peak: 0,
    async run<T>(value: T): Promise<T> {
      this.active += 1;
      this.peak = Math.max(this.peak, this.active);
      await new Promise((resolve) => setTimeout(resolve, 1));
      this.active -= 1;
      return value;
    }
  };
}

function emptyDataConnectionRegistry() {
  return {
    ok: true,
    kind: "data_connection_registry" as const,
    generatedAt: "2026-08-13T00:00:00.000Z",
    version: "test",
    summary: { sources: 0, syncs: 0, agents: 0, webhooks: 0, ready: 0, partial: 0, blocked: 0, planned: 0 },
    sources: [],
    sourceInstances: [],
    sourceTypes: [],
    syncs: [],
    agents: [],
    webhooks: [],
    configuration: {
      configured: false,
      root: "/test",
      mode: "configuration_required" as const,
      files: [],
      validation: { ok: true, errors: [], warnings: [] }
    },
    governance: { credentialStorage: "test", writebackPolicy: "test", audit: [] },
    gaps: [],
    nextActions: []
  };
}

function emptyPipelineGraph() {
  return {
    ok: true as const,
    kind: "pipeline_graph" as const,
    generatedAt: "2026-08-13T00:00:00.000Z",
    nodes: [],
    edges: [],
    outputs: [],
    summary: { sources: 0, syncs: 0, outputs: 0, joins: 0, trainedModels: 0 },
    provenance: { providers: [], diagnostics: [] }
  };
}

function emptyPipelineWorkspace(projectId: string, resourceId: string) {
  const projectBinding = { projectId, resourceId, resourceType: "data-pipeline" as const };
  return {
    ok: true as const,
    kind: "pipeline_workspace" as const,
    generatedAt: "2026-08-13T00:00:00.000Z",
    persisted: true,
    projectBinding,
    workspace: {
      version: 1 as const,
      projectBinding,
      layout: {},
      localUploads: [],
      localTransforms: [],
      localJoins: [],
      localOutputs: []
    },
    resource: {
      projectId,
      resourceId,
      resourceType: "data-pipeline",
      name: resourceId,
      status: "active",
      updatedAt: "2026-08-13T00:00:00.000Z"
    }
  };
}

function emptyFoundryConfigWorkspace() {
  return {
    ok: true as const,
    kind: "foundry_config_workspace" as const,
    generatedAt: "2026-08-13T00:00:00.000Z",
    root: "/test",
    summary: { total: 0, draft: 0, validated: 0, in_review: 0, published: 0, rejected: 0 },
    drafts: [],
    capabilities: [],
    nextActions: []
  };
}

function emptyMcpSurface(projectId?: string) {
  return {
    ok: true as const,
    kind: "mcp_tool_surface" as const,
    generatedAt: "2026-08-13T00:00:00.000Z",
    version: "test",
    ...(projectId ? { projectId } : {}),
    summary: {
      total: 0,
      ontologyObjectQueries: 0,
      ontologyActions: 0,
      logicFunctions: 0,
      agentFunctions: 0,
      runtimeTools: 0,
      readOnly: 0,
      writeCapable: 0
    },
    tools: [],
    gaps: [],
    nextActions: []
  };
}

function emptyAipUsage() {
  return {
    status: "connected" as const,
    generatedAt: "2026-08-13T00:00:00.000Z",
    totals: {
      requests: 0,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      rateLimitHits: 0,
      projectCount: 0,
      resourceCount: 0,
      userCount: 0,
      modelCount: 0
    },
    byModel: [],
    byProject: [],
    records: []
  };
}
