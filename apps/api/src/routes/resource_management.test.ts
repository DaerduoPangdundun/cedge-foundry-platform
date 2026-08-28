import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import type { AipControlSettings } from "#shared/aip-control";
import type { ResourceManagementSummaryResponse } from "#shared/resource-management";
import type { PlatformAipControlService } from "../core/runtime/platform_runtime_services.js";
import type { PlatformAuthService, PlatformAuthUser } from "../platform/identity/platform_auth.js";
import { PLATFORM_PERMISSION_PROJECT_MANAGE } from "../platform/identity/platform_auth.js";
import { createMemoryPlatformPersistence } from "../core/persistence/platform_persistence_memory.test_support.js";
import type {
  PlatformProjectRecord,
  PlatformProjectResourceRecord,
  PlatformProjectService
} from "../platform/projects/platform_project_contract.js";
import {
  createPlatformResourceManagementService,
  type PlatformResourceManagementService
} from "../platform/resource-management/platform_resource_management.js";
import { buildResourceManagementSummary } from "../platform/resource-management/resource_management_summary.js";
import { projectTestServiceAccessElevation } from "../platform/projects/platform_project_access_elevation.js";
import { handleResourceManagementRoutes } from "./resource_management.js";

type JsonObject = Record<string, unknown>;

interface ApiResponse {
  body: JsonObject;
  status: number;
}

interface ApiRequestOptions {
  body?: unknown;
  method?: string;
}

interface ProjectServiceCalls {
  listProjects: number;
  listResources: number;
  searchResources: number;
  searchResourceOptions: Array<Record<string, unknown>>;
}

describe("resource management routes", () => {
  it("requires authentication", async () => {
    await withResourceManagementApi(async ({ request }) => {
      const response = await request("/api/resource-management/summary");
      assert.equal(response.status, 401);
      assert.equal(response.body.error, "authentication required");
    }, { auth: undefined });
  });

  it("returns official Resource Management dimensions backed by real project inventory", async () => {
    await withResourceManagementApi(async ({ request }) => {
      const response = await request("/api/resource-management/summary");
      assert.equal(response.status, 200);
      const body = response.body as unknown as ResourceManagementSummaryResponse;
      assert.equal(body.kind, "resource_management_summary");
      assert.ok(body.inventory.projects >= 1);
      assert.ok(body.inventory.resources >= 3);
      assert.equal(body.projectRecords.length, 1);
      assert.equal(body.resourceRows.length, 3);
      assert.ok(body.inventory.activeResources >= 1);
      assert.ok(body.inventory.draftResources >= 1);
      assert.ok(body.inventory.archivedResources >= 1);
      assert.ok(body.inventory.files >= 7);
      assert.ok(body.usageAccounts.some((account) =>
        account.name === "Operations Usage" && account.projectCount === 1 && account.resourceCount === 3
      ));
      assert.ok(body.projectLabels.some((label) =>
        label.label === "capacity" && label.projectCount === 1 && label.resourceCount === 3
      ));
      assert.ok(body.resourceTypes.some((type) =>
        type.resourceType === "dataset" && type.archived === 1 && type.fileCount === 4
      ));
      assert.equal(body.aip?.registeredModelCount, 1);
      assert.equal(body.aip?.models[0]?.rateLimits?.tokensPerMinute, 120000);
      assert.equal(body.aipUsage.status, "missing");
      assert.equal(body.usageCost.status, "missing");
      assert.equal(body.budgets.status, "missing");
      assert.equal(body.anomalyDetection.status, "missing");
      assert.equal(body.signals.find((signal) => signal.id === "resource_inventory")?.status, "connected");
      assert.equal(body.signals.find((signal) => signal.id === "usage_cost_billing")?.status, "missing");
      assert.equal(body.signals.find((signal) => signal.id === "budgets")?.status, "missing");
      assert.equal(body.signals.find((signal) => signal.id === "anomaly_detection")?.status, "missing");
      assert.equal(body.signals.find((signal) => signal.id === "resource_queues")?.status, "missing");
      assert.equal(body.signals.find((signal) => signal.id === "aip_usage_telemetry")?.status, "missing");
    }, {
      auth: authService(user("admin")),
      aipControl: aipControlService()
    });
  });

  it("serves restricted summaries from the latest snapshot without rescanning projects and resources", async () => {
    const snapshotSummary = await buildResourceManagementSummary({
      projects: snapshotProjectService(),
      projectAccess: projectTestServiceAccessElevation(
        "resource-management-summary-test",
        "build a restricted summary fixture from all projects"
      )
    });
    const resourceManagement = {
      latestSummarySnapshot: async () => ({
        snapshotId: "summary-snapshot-one",
        generatedAt: snapshotSummary.generatedAt,
        projectCount: snapshotSummary.inventory.projects,
        resourceCount: snapshotSummary.inventory.resources,
        summary: snapshotSummary
      })
    } as PlatformResourceManagementService;

    await withResourceManagementApi(async ({ request, projectCalls }) => {
      const response = await request("/api/resource-management/summary");
      assert.equal(response.status, 200);
      const body = response.body as unknown as ResourceManagementSummaryResponse;
      assert.equal(body.inventory.projects, 1);
      assert.equal(body.inventory.resources, 1);
      assert.deepEqual(body.projectRecords.map((project) => project.projectId), ["project-visible"]);
      assert.deepEqual(body.resourceRows.map((row) => row.resource.resourceId), ["resource-visible"]);
      assert.equal(projectCalls.listProjects, 0);
      assert.equal(projectCalls.listResources, 0);
    }, {
      auth: authService(user("viewer", [], [])),
      resourceManagement
    });
  });

  it("builds summaries from batched project-resource projection search", async () => {
    const projectCalls = emptyProjectServiceCalls();
    const summary = await buildResourceManagementSummary({
      projects: projectService(projectCalls),
      projectAccess: { actor: "admin", organizationId: "org-one", spaceId: "space-one" }
    });

    assert.equal(summary.inventory.resources, 3);
    assert.equal(projectCalls.listProjects, 1);
    assert.equal(projectCalls.searchResources, 2);
    assert.equal(projectCalls.listResources, 0);
    assert.deepEqual(projectCalls.searchResourceOptions, [{
      actor: "admin",
      limit: 500,
      limitPerProject: 500,
      organizationId: "org-one",
      projectIds: ["project-capacity"],
      spaceId: "space-one",
      status: null
    }, {
      actor: "admin",
      limit: 500,
      limitPerProject: 500,
      organizationId: "org-one",
      projectIds: ["project-capacity"],
      spaceId: "space-one",
      status: "archived"
    }]);
  });

  it("pages Resource Management project inventory through project cursors", async () => {
    const firstProject = projectRecord("project-page-one", "Project Page One");
    const secondProject = projectRecord("project-page-two", "Project Page Two");
    const listProjectOptions: Array<{ cursor?: string; limit?: number; status?: string | null }> = [];
    const searchResourceOptions: Array<Record<string, unknown>> = [];
    const projects = {
      listProjects: async (options: { cursor?: string; limit?: number; status?: string | null } = {}) => {
        listProjectOptions.push({
          ...(options.cursor ? { cursor: options.cursor } : {}),
          limit: options.limit,
          status: options.status
        });
        return {
          ok: true,
          kind: "platform_projects",
          generatedAt: new Date(0).toISOString(),
          total: 1,
          items: options.cursor ? [secondProject] : [firstProject],
          page: {
            limit: 100,
            nextCursor: options.cursor ? null : "cursor-page-two",
          },
        };
      },
      listResources: async () => {
        throw new Error("Resource Management summary must not fan out to listResources");
      },
      searchResources: async (options: {
        limit?: number;
        limitPerProject?: number;
        projectIds?: readonly string[];
        status?: string | null;
      } = {}) => {
        searchResourceOptions.push({
          limit: options.limit,
          limitPerProject: options.limitPerProject,
          projectIds: options.projectIds,
          status: options.status ?? null
        });
        return {
          ok: true,
          kind: "platform_project_resources",
          generatedAt: new Date(0).toISOString(),
          total: 0,
          items: [],
          page: { limit: 100, nextCursor: null }};
      }
    } as unknown as PlatformProjectService;

    const summary = await buildResourceManagementSummary({
      projects,
      projectAccess: { actor: "admin", organizationId: "org-one", spaceId: "space-one" }
    });

    assert.deepEqual(summary.projectRecords.map((project) => project.projectId), [
      firstProject.projectId,
      secondProject.projectId
    ]);
    assert.deepEqual(listProjectOptions, [
      { limit: 500, status: null },
      { cursor: "cursor-page-two", limit: 500, status: null }
    ]);
    assert.deepEqual(searchResourceOptions.map((options) => options.projectIds), [
      [firstProject.projectId, secondProject.projectId],
      [firstProject.projectId, secondProject.projectId]
    ]);
  });

  it("does not fall back to per-project resource scans when projection search fails", async () => {
    const projectCalls = emptyProjectServiceCalls();
    const projects = {
      ...projectService(projectCalls),
      listResources: async () => {
        projectCalls.listResources += 1;
        throw new Error("listResources must not be called");
      },
      searchResources: async () => {
        projectCalls.searchResources += 1;
        throw new Error("projection offline");
      }
    } as unknown as PlatformProjectService;

    await assert.rejects(
      () => buildResourceManagementSummary({
        projects,
        projectAccess: { actor: "admin", organizationId: "org-one", spaceId: "space-one" }
      }),
      /projection offline/
    );
    assert.equal(projectCalls.searchResources, 2);
    assert.equal(projectCalls.listResources, 0);
  });

  it("caps Resource Management projection pages instead of requesting wide resource batches", async () => {
    const searchResourceOptions: Array<Record<string, unknown>> = [];
    const projects = Array.from({ length: 120 }, (_, index) =>
      projectRecord(`project-${index + 1}`, `Project ${index + 1}`)
    );
    const projectService = {
      listProjects: async () => ({
        ok: true,
        kind: "platform_projects",
        generatedAt: new Date(0).toISOString(),
        total: projects.length,
        items: projects,
        page: { limit: 100, nextCursor: null }}),
      listResources: async () => {
        throw new Error("Resource Management summary must not fan out to listResources");
      },
      searchResources: async (options: {
        limit?: number;
        limitPerProject?: number;
        projectIds?: readonly string[];
        status?: string | null;
      } = {}) => {
        searchResourceOptions.push({
          limit: options.limit,
          limitPerProject: options.limitPerProject,
          projectCount: options.projectIds?.length,
          status: options.status ?? null
        });
        return {
          ok: true,
          kind: "platform_project_resources",
          generatedAt: new Date(0).toISOString(),
          total: 0,
          items: [],
          page: { limit: 100, nextCursor: null }};
      }
    } as unknown as PlatformProjectService;

    await buildResourceManagementSummary({
      projects: projectService,
      projectAccess: { actor: "admin", organizationId: "org-one", spaceId: "space-one" }
    });

    assert.deepEqual(searchResourceOptions, [{
      limit: 50000,
      limitPerProject: 500,
      projectCount: 120,
      status: null
    }, {
      limit: 50000,
      limitPerProject: 500,
      projectCount: 120,
      status: "archived"
    }]);
  });

  it("records AIP usage and resource queues for Resource Management summaries", async () => {
    await withResourceManagementApi(async ({ request }) => {
      const usage = await request("/api/resource-management/aip-usage", {
        method: "POST",
        body: {
          usageId: "usage-one",
          recordedAt: "2026-06-19T01:02:03.000Z",
          projectId: "project-capacity",
          resourceId: "resource-workshop",
          resourceType: "runtime-workshop",
          userId: "operator-one",
          modelId: "gpt-capacity",
          model: "GPT Capacity",
          provider: "openai",
          requestCount: 3,
          promptTokens: 1000,
          completionTokens: 250,
          rateLimitHits: 2
        }
      });
      assert.equal(usage.status, 201);
      assert.equal(usage.body.totalTokens, 1250);

      const computeUsage = await request("/api/resource-management/usage", {
        method: "POST",
        body: {
          usageId: "usage-compute",
          recordedAt: "2026-06-19T03:00:00.000Z",
          finishedAt: "2026-06-19T03:05:00.000Z",
          projectId: "project-capacity",
          resourceId: "resource-workshop",
          resourceType: "runtime-workshop",
          usageAccountId: "operations",
          metric: "compute_seconds",
          quantity: 7200,
          costUsd: 24,
          billingCategory: "spark"
        }
      });
      assert.equal(computeUsage.status, 201);
      assert.equal(computeUsage.body.usageDate, "2026-06-19");

      const storageUsage = await request("/api/resource-management/usage", {
        method: "POST",
        body: {
          usageId: "usage-storage",
          usageDate: "2026-06-19",
          projectId: "project-capacity",
          usageAccountId: "operations",
          metric: "storage_gb_months",
          quantity: 80,
          costUsd: 2
        }
      });
      assert.equal(storageUsage.status, 201);
      assert.equal(storageUsage.body.unit, "gigabyte-months");

      const budget = await request("/api/resource-management/budgets/operations-budget", {
        method: "PUT",
        body: {
          name: "Operations Budget",
          scope: { kind: "usage_account", id: "operations", label: "Operations Usage" },
          frequency: "monthly",
          periodStart: "2026-06-01",
          periodEnd: "2026-06-30",
          amount: 25,
          thresholds: [{ percent: 80, subscriberIds: ["admin"] }],
          subscribers: ["admin"]
        }
      });
      assert.equal(budget.status, 200);
      assert.equal(budget.body.status, "exceeded");

      const anomalyDetector = await request("/api/resource-management/anomaly-detectors/zero-usage", {
        method: "PUT",
        body: {
          name: "Zero usage detector",
          scope: { kind: "enrollment", label: "Enrollment" },
          strategy: "zero_usage",
          zeroUsageHours: 24,
          subscribers: ["admin"],
          recentAnomalyCount: 1
        }
      });
      assert.equal(anomalyDetector.status, 200);
      assert.equal(anomalyDetector.body.strategy, "zero_usage");

      const queue = await request("/api/resource-management/resource-queues/default-vcpu", {
        method: "PUT",
        body: {
          name: "Default vCPU",
          type: "vcpu",
          computeGroup: "spark-general",
          limit: 100,
          used: 40,
          queued: 5,
          projectIds: ["project-capacity"],
          defaultQueue: true
        }
      });
      assert.equal(queue.status, 200);
      assert.equal(queue.body.utilization, 0.4);

      const summary = await request("/api/resource-management/summary");
      assert.equal(summary.status, 200);
      const body = summary.body as unknown as ResourceManagementSummaryResponse;
      assert.equal(body.aipUsage.status, "connected");
      assert.equal(body.aipUsage.totals.requests, 3);
      assert.equal(body.aipUsage.totals.totalTokens, 1250);
      assert.equal(body.aipUsage.byModel[0]?.id, "gpt-capacity");
      assert.equal(body.usageCost.status, "connected");
      assert.equal(body.usageCost.totals.computeSeconds, 7200);
      assert.equal(body.usageCost.totals.storageGbMonths, 80);
      assert.equal(body.usageCost.totals.spendUsd, 26);
      assert.equal(body.budgets.status, "connected");
      assert.equal(body.budgets.currentSpend, 26);
      assert.equal(body.budgets.budgets[0]?.status, "exceeded");
      assert.equal(body.anomalyDetection.status, "connected");
      assert.equal(body.anomalyDetection.activeDetectorCount, 1);
      assert.equal(body.resourceQueues.status, "connected");
      assert.equal(body.resourceQueues.queues[0]?.queueId, "default-vcpu");
      assert.equal(body.signals.find((signal) => signal.id === "usage_cost_billing")?.status, "connected");
      assert.equal(body.signals.find((signal) => signal.id === "budgets")?.status, "connected");
      assert.equal(body.signals.find((signal) => signal.id === "anomaly_detection")?.status, "connected");
      assert.equal(body.signals.find((signal) => signal.id === "resource_queues")?.status, "connected");
      assert.equal(body.signals.find((signal) => signal.id === "aip_usage_telemetry")?.status, "connected");
    }, {
      auth: authService(user("admin", [PLATFORM_PERMISSION_PROJECT_MANAGE])),
      aipControl: aipControlService(),
      resourceManagement: createPlatformResourceManagementService()
    });
  });

  it("persists AIP usage and resource queues through the Resource Management persistence adapter", async () => {
    const persistence = createMemoryPlatformPersistence();
    const storage = { namespace: "resource-management-persistence-test" };
    const tenant = { organizationId: "org-one", spaceId: "space-one" };
    const writer = createPlatformResourceManagementService({ persistence, storage });

    await writer.recordAipUsage({
      usageId: "usage-persisted",
      recordedAt: "2026-06-19T01:02:03.000Z",
      projectId: "project-capacity",
      resourceId: "resource-workshop",
      resourceType: "runtime-workshop",
      userId: "operator-one",
      modelId: "gpt-capacity",
      model: "GPT Capacity",
      provider: "openai",
      requestCount: 3,
      promptTokens: 1000,
      completionTokens: 250,
      rateLimitHits: 2
    }, "admin", tenant);
    await writer.upsertResourceQueue({
      queueId: "default-vcpu",
      name: "Default vCPU",
      type: "vcpu",
      computeGroup: "spark-general",
      limit: 100,
      used: 40,
      queued: 5,
      projectIds: ["project-capacity"],
      defaultQueue: true
    }, "admin", tenant);

    const reader = createPlatformResourceManagementService({ persistence, storage });
    const usage = await reader.listAipUsage(tenant);
    const queues = await reader.listResourceQueues(tenant);

    assert.equal(usage.status, "connected");
    assert.equal(usage.totals.requests, 3);
    assert.equal(usage.totals.totalTokens, 1250);
    assert.equal(usage.records[0]?.usageId, "usage-persisted");
    assert.equal(queues.status, "connected");
    assert.equal(queues.queues[0]?.queueId, "default-vcpu");
    assert.equal(queues.queues[0]?.updatedBy, "admin");
  });

  it("requires project management permission for telemetry and queue writes", async () => {
    await withResourceManagementApi(async ({ request }) => {
      const usage = await request("/api/resource-management/aip-usage", {
        method: "POST",
        body: {
          projectId: "project-capacity",
          modelId: "gpt-capacity"
        }
      });
      assert.equal(usage.status, 403);
      assert.equal(usage.body.error, "project.manage permission is required");
    }, {
      auth: authService(user("viewer", [], [])),
      resourceManagement: createPlatformResourceManagementService()
    });
  });
});

async function withResourceManagementApi(
  run: (context: {
    projectCalls: ProjectServiceCalls;
    projects: PlatformProjectService;
    request: (path: string, init?: ApiRequestOptions) => Promise<ApiResponse>;
  }) => Promise<void>,
  options: {
    aipControl?: PlatformAipControlService;
    auth?: PlatformAuthService;
    resourceManagement?: PlatformResourceManagementService;
  } = {}
): Promise<void> {
  const projectCalls = emptyProjectServiceCalls();
  const projects = projectService(projectCalls);
  const server = createServer((request, response) => {
    void (async () => {
      const handled = await handleResourceManagementRoutes(
        request,
        response,
        new URL(request.url ?? "/", "http://127.0.0.1"),
        {
          projects,
          aipControl: options.aipControl,
          resourceManagement: options.resourceManagement,
          auth: options.auth
        }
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
      projectCalls,
      projects,
      request: async (path, init = {}) => {
        const response = await fetch(`http://127.0.0.1:${port}${path}`, {
          method: init.method,
          ...(init.body === undefined
            ? {}
            : {
                headers: {
                  "Content-Type": "application/json"
                },
                body: JSON.stringify(init.body)
              })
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

function emptyProjectServiceCalls(): ProjectServiceCalls {
  return {
    listProjects: 0,
    listResources: 0,
    searchResources: 0,
    searchResourceOptions: []
  };
}

function projectService(calls?: ProjectServiceCalls): PlatformProjectService {
  const project = projectRecord();
  const resources = resourceRecords(project.projectId);
  return {
    listProjects: async () => {
      if (calls) calls.listProjects += 1;
      return {
        ok: true,
        kind: "platform_projects",
        generatedAt: new Date(0).toISOString(),
        total: 1,
        items: [project],
        page: { limit: 100, nextCursor: null }};
    },
    listResources: async (_projectId: string, options: { status?: string | null } = {}) => {
      if (calls) calls.listResources += 1;
      const visible = options.status === "archived"
        ? resources.filter((resource) => resource.status === "archived")
        : resources.filter((resource) => resource.status !== "archived");
      return {
        ok: true,
        kind: "platform_project_resources",
        generatedAt: new Date(0).toISOString(),
        total: visible.length,
        items: visible,
        page: { limit: 100, nextCursor: null }};
    },
    searchResources: async (options: {
      limit?: number;
      limitPerProject?: number;
      projectIds?: readonly string[];
      status?: string | null;
    } = {}) => {
      if (calls) {
        calls.searchResources += 1;
        calls.searchResourceOptions.push({
          actor: (options as { actor?: string }).actor,
          limit: options.limit,
          limitPerProject: options.limitPerProject,
          organizationId: (options as { organizationId?: string }).organizationId,
          projectIds: options.projectIds,
          spaceId: (options as { spaceId?: string }).spaceId,
          status: options.status ?? null
        });
      }
      const projectIds = new Set(options.projectIds ?? [project.projectId]);
      const visible = resources
        .filter((resource) => projectIds.has(resource.projectId))
        .filter((resource) => options.status === "archived"
          ? resource.status === "archived"
          : resource.status !== "archived")
        .slice(0, options.limit ?? 500);
      return {
        ok: true,
        kind: "platform_project_resources",
        generatedAt: new Date(0).toISOString(),
        total: visible.length,
        items: visible,
        page: { limit: 100, nextCursor: null }};
    },
    getProject: async () => ({
      ok: true,
      kind: "platform_project",
      generatedAt: new Date(0).toISOString(),
      project
    })
  } as unknown as PlatformProjectService;
}

function snapshotProjectService(): PlatformProjectService {
  const visibleProject = projectRecord("project-visible", "Visible Project", "viewer");
  const hiddenProject = projectRecord("project-hidden", "Hidden Project", "other-user");
  const resources = new Map([
    [visibleProject.projectId, [{
      ...resourceRecords(visibleProject.projectId)[0],
      resourceId: "resource-visible"
    }]],
    [hiddenProject.projectId, [{
      ...resourceRecords(hiddenProject.projectId)[0],
      resourceId: "resource-hidden"
    }]]
  ]);
  return {
    listProjects: async () => ({
      ok: true,
      kind: "platform_projects",
      generatedAt: new Date(0).toISOString(),
      total: 2,
      items: [visibleProject, hiddenProject],
      page: { limit: 100, nextCursor: null }}),
    listResources: async (projectId: string) => ({
      ok: true,
      kind: "platform_project_resources",
      generatedAt: new Date(0).toISOString(),
      total: resources.get(projectId)?.length ?? 0,
      items: resources.get(projectId) ?? [],
      page: { limit: 100, nextCursor: null }}),
    searchResources: async (options: {
      limit?: number;
      projectIds?: readonly string[];
      status?: string | null;
    } = {}) => {
      const projectIds = new Set(options.projectIds ?? [visibleProject.projectId, hiddenProject.projectId]);
      const visible = Array.from(resources.entries())
        .filter(([projectId]) => projectIds.has(projectId))
        .flatMap(([, projectResources]) => projectResources)
        .filter((resource) => options.status === "archived"
          ? resource.status === "archived"
          : resource.status !== "archived")
        .slice(0, options.limit ?? 500);
      return {
        ok: true,
        kind: "platform_project_resources",
        generatedAt: new Date(0).toISOString(),
        total: visible.length,
        items: visible,
        page: { limit: 100, nextCursor: null }};
    }
  } as unknown as PlatformProjectService;
}

function projectRecord(
  projectId = "project-capacity",
  name = "Capacity Project",
  memberPrincipalId?: string
): PlatformProjectRecord {
  return {
    projectId,
    name,
    portfolio: "Operations Usage",
    role: "owner",
    status: "active",
    icon: "folder-open",
    createdAt: new Date(0).toISOString(),
    createdBy: "admin",
    updatedAt: new Date(1).toISOString(),
    updatedBy: "admin",
    tags: ["capacity", "ops"],
    members: memberPrincipalId
      ? [{
          principalId: memberPrincipalId,
          displayName: memberPrincipalId,
          role: "viewer",
          addedAt: new Date(0).toISOString(),
          addedBy: "admin"
        }]
      : []
  };
}

function resourceRecords(projectId: string): PlatformProjectResourceRecord[] {
  return [
    {
      resourceId: "resource-workshop",
      projectId,
      name: "Pipeline workspace",
      kind: "workspace",
      resourceType: "runtime-workshop",
      status: "active",
      icon: "application",
      createdAt: new Date(0).toISOString(),
      createdBy: "admin",
      updatedAt: new Date(3).toISOString(),
      updatedBy: "admin",
      tags: ["workflow"],
      fileCount: 2
    },
    {
      resourceId: "resource-policy",
      projectId,
      name: "Draft policy",
      kind: "file",
      resourceType: "runtime-notepad",
      status: "draft",
      icon: "document",
      createdAt: new Date(0).toISOString(),
      createdBy: "admin",
      updatedAt: new Date(2).toISOString(),
      updatedBy: "admin",
      tags: ["docs"],
      fileNames: ["policy.md"]
    },
    {
      resourceId: "resource-archived",
      projectId,
      name: "Archived dataset",
      kind: "file",
      resourceType: "dataset",
      status: "archived",
      icon: "th",
      createdAt: new Date(0).toISOString(),
      createdBy: "admin",
      updatedAt: new Date(1).toISOString(),
      updatedBy: "admin",
      tags: ["stale"],
      fileCount: 4
    }
  ];
}

function aipControlService(): PlatformAipControlService {
  const settings = aipSettings();
  return {
    readSettings: async () => settings,
    writeSettings: async () => settings,
    writeModelCredential: async () => {
      throw new Error("not used");
    },
    writeProviderCredential: async () => {
      throw new Error("not used");
    },
    deleteModelCredential: async () => {
      throw new Error("not used");
    },
    listModelCredentials: async () => [],
    effectiveSettings: (current) => ({
      chatModelOptions: current.registeredModels.filter((model) => model.kind === "chat").map((model) => model.id),
      embeddingModelOptions: current.registeredModels.filter((model) => model.kind === "embedding").map((model) => model.id),
      speechModelOptions: current.registeredModels.filter((model) => model.kind === "speech").map((model) => model.id),
      defaultChatModel: current.defaultChatModelId,
      defaultEmbeddingModel: current.defaultEmbeddingModelId,
      defaultSpeechModel: current.defaultSpeechModelId || null,
      providerConnectionCount: current.providerConnections.length,
      configuredProviderConnectionCount: current.providerConnections.filter((connection) => connection.credentialRefs?.length).length,
      registeredModelCount: current.registeredModels.length,
      enabledModelCount: current.registeredModels.filter((model) => model.status === "enabled").length,
      enabledChatModelCount: current.registeredModels.filter((model) => model.status === "enabled" && model.kind === "chat").length,
      enabledEmbeddingModelCount: current.registeredModels.filter((model) => model.status === "enabled" && model.kind === "embedding").length,
      enabledSpeechModelCount: current.registeredModels.filter((model) => model.status === "enabled" && model.kind === "speech").length,
      registeredModelAccess: current.registeredModelAccess
    }),
    testLlmConnection: async () => ({
      ok: true,
      kind: "aip_llm_connection_test",
      generatedAt: new Date(0).toISOString(),
      durationMs: 0,
      consumer: "test",
      dryRun: true,
      status: "ready",
      provider: "test",
      modelId: "gpt-capacity",
      model: "gpt-capacity",
      apiBase: "https://api.example.test"
    })
  };
}

function aipSettings(): AipControlSettings {
  return {
    version: 1,
    aipEnabled: true,
    palantirModelAccess: {
      mode: "everyone",
      groupIds: []
    },
    registeredModelAccess: {
      mode: "everyone",
      groupIds: []
    },
    allowExperimentalModels: false,
    geoRestriction: "unrestricted",
    defaultChatModelId: "gpt-capacity",
    defaultEmbeddingModelId: "embedding-capacity",
    defaultSpeechModelId: "",
    providerConnections: [{
      id: "openai",
      kind: "chat",
      provider: "openai",
      displayName: "OpenAI",
      status: "enabled",
      apiBase: "https://api.openai.com/v1",
      updatedAt: new Date(0).toISOString(),
      updatedBy: "test"
    }],
    updatedAt: new Date(0).toISOString(),
    updatedBy: "test",
    registeredModels: [{
      id: "gpt-capacity",
      kind: "chat",
      displayName: "GPT Capacity",
      provider: "openai",
      model: "gpt-capacity",
      status: "enabled",
      capabilities: ["chat", "tools"],
      contextWindow: 128000,
      maxOutputTokens: 4096,
      updatedAt: new Date(0).toISOString(),
      updatedBy: "test",
      rateLimits: {
        tokensPerMinute: 120000,
        requestsPerMinute: 900,
        concurrentRequests: 20
      }
    }]
  };
}

function authService(authUser: PlatformAuthUser): PlatformAuthService {
  return {
    currentSession: async () => ({
      ok: true,
      authenticated: true,
      user: authUser,
      principal: {
        id: authUser.userId,
        displayName: authUser.displayName,
        roles: authUser.roles,
        groups: authUser.groups,
        permissions: authUser.permissions,
        source: "verified_session"
      },
      session: {
        sessionId: "session-resource-management",
        userId: authUser.userId,
        createdAt: new Date(0).toISOString(),
        expiresAt: new Date(Date.now() + 3600000).toISOString(),
        organizationId: authUser.organizationId,
        spaceId: authUser.defaultSpaceId
      }
    })
  } as unknown as PlatformAuthService;
}

function user(userId: string, permissions: string[] = [], roles: string[] = ["admin"]): PlatformAuthUser {
  return {
    userId,
    username: userId,
    displayName: "Admin User",
    organizationId: "org-default",
    defaultSpaceId: "space-default",
    status: "active",
    roles,
    groups: [],
    permissions,
    createdAt: new Date(0).toISOString(),
    updatedAt: new Date(0).toISOString()
  };
}

async function listen(server: Server): Promise<void> {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
}

async function close(server: Server): Promise<void> {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}
