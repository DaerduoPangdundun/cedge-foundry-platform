import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformMaterializationJobRecord } from "../../core/persistence/platform_materialization_persistence.js";
import type { PlatformProjectService } from "../projects/platform_project_contract.js";
import { createPlatformResourceManagementService } from "./platform_resource_management.js";
import {
  resourceSummaryCompactionMaterializationHandler,
  resourceSummaryRebuildMaterializationHandler
} from "./resource_management_materialization.js";

describe("resource summary materialization", () => {
  it("rebuilds a resource summary snapshot through the materialization worker handler", async () => {
    const resourceManagement = createPlatformResourceManagementService();
    const handler = resourceSummaryRebuildMaterializationHandler({
      projects: projectService(),
      resourceManagement
    });

    const result = await handler(materializationJob({
      kind: "resource_summary_rebuild",
      target: {
        kind: "resource_summary",
        projectionId: "resource-summary",
        stream: "resource-management"
      }
    }), {
      namespace: "foundry-platform",
      workerId: "worker-one"
    });

    assert.equal(result.output?.kind, "projection");
    assert.match(result.output?.snapshotId ?? "", /^resource-summary:/);
    assert.equal(result.progress?.phase, "succeeded");
    assert.equal(result.progress?.current, 1);
    assert.match(result.progress?.message ?? "", /1 projects and 1 resources/);
    const latest = await resourceManagement.latestSummarySnapshot?.();
    assert.equal(latest?.summary.inventory.projects, 1);
    assert.equal(latest?.summary.inventory.resources, 1);
  });

  it("fails closed when the resource summary project cursor does not advance", async () => {
    const baseProjects = projectService();
    const projects = {
      ...baseProjects,
      listProjects: async () => ({
        ok: true,
        kind: "platform_projects",
        generatedAt: "2026-07-22T00:00:00.000Z",
        total: 0,
        items: [],
        page: { limit: 100, nextCursor: "project-stalled" }
      })
    } as PlatformProjectService;
    const handler = resourceSummaryRebuildMaterializationHandler({
      projects,
      resourceManagement: createPlatformResourceManagementService()
    });

    await assert.rejects(
      handler(materializationJob({
        kind: "resource_summary_rebuild",
        target: {
          kind: "resource_summary",
          projectionId: "resource-summary",
          stream: "resource-management"
        }
      }), {
        namespace: "foundry-platform",
        workerId: "worker-one"
      }),
      /resource management project pagination cursor did not advance/
    );
  });

  it("fails closed when the resource summary project inventory exceeds its total budget", async () => {
    const baseProjects = projectService();
    let pageIndex = 0;
    const projects = {
      ...baseProjects,
      listProjects: async () => {
        const currentPage = pageIndex;
        pageIndex += 1;
        return {
          ok: true,
          kind: "platform_projects",
          generatedAt: "2026-07-23T00:00:00.000Z",
          total: 10_500,
          items: Array.from({ length: 500 }, (_, index) => ({
            projectId: `project-${currentPage}-${index}`,
            name: `Project ${currentPage}-${index}`,
            portfolio: "Operations",
            role: "owner",
            status: "active",
            icon: "folder-close",
            createdAt: "2026-07-23T00:00:00.000Z",
            createdBy: "admin",
            updatedAt: "2026-07-23T00:00:00.000Z",
            updatedBy: "admin",
            tags: [],
            members: []
          })),
          page: { limit: 100, nextCursor: `project-page-${pageIndex}` }
        };
      }
    } as PlatformProjectService;
    const handler = resourceSummaryRebuildMaterializationHandler({
      projects,
      resourceManagement: createPlatformResourceManagementService()
    });

    await assert.rejects(
      handler(materializationJob({
        kind: "resource_summary_rebuild",
        target: {
          kind: "resource_summary",
          projectionId: "resource-summary",
          stream: "resource-management"
        }
      }), {
        namespace: "foundry-platform",
        workerId: "worker-one"
      }),
      /project inventory exceeds the summary budget/
    );
    assert.equal(pageIndex, 20);
  });

  it("fails closed when the resource summary project pagination exceeds its call budget", async () => {
    const baseProjects = projectService();
    let pageIndex = 0;
    const projects = {
      ...baseProjects,
      listProjects: async () => {
        const currentPage = pageIndex;
        pageIndex += 1;
        return {
          ok: true,
          kind: "platform_projects",
          generatedAt: "2026-07-23T00:00:00.000Z",
          total: 10_001,
          items: [{
            projectId: `project-${currentPage}`,
            name: `Project ${currentPage}`,
            portfolio: "Operations",
            role: "owner",
            status: "active",
            icon: "folder-close",
            createdAt: "2026-07-23T00:00:00.000Z",
            createdBy: "admin",
            updatedAt: "2026-07-23T00:00:00.000Z",
            updatedBy: "admin",
            tags: [],
            members: []
          }],
          page: { limit: 100, nextCursor: `project-page-${pageIndex}` }
        };
      }
    } as PlatformProjectService;
    const handler = resourceSummaryRebuildMaterializationHandler({
      projects,
      resourceManagement: createPlatformResourceManagementService()
    });

    await assert.rejects(
      handler(materializationJob({
        kind: "resource_summary_rebuild",
        target: {
          kind: "resource_summary",
          projectionId: "resource-summary",
          stream: "resource-management"
        }
      }), {
        namespace: "foundry-platform",
        workerId: "worker-one"
      }),
      /project pagination exceeded the page budget/
    );
    assert.equal(pageIndex, 1000);
  });

  it("compacts resource summary snapshots through the materialization worker handler", async () => {
    const handler = resourceSummaryCompactionMaterializationHandler({
      compactSummarySnapshots: async () => ({
        latestSnapshotId: "summary-latest",
        retainedSnapshots: 3,
        staleSnapshotIds: ["summary-old-1", "summary-old-2"],
        snapshotRowsDeleted: 2
      })
    } as never);

    const result = await handler(materializationJob({
      kind: "resource_summary_compaction",
      target: {
        kind: "resource_summary",
        projectionId: "resource-summary",
        stream: "resource-management"
      }
    }), {
      namespace: "foundry-platform",
      workerId: "worker-one"
    });

    assert.deepEqual(result.output, {
      kind: "projection",
      snapshotId: "summary-latest"
    });
    assert.equal(result.progress?.current, 2);
    assert.equal(result.progress?.total, 2);
    assert.match(result.progress?.message ?? "", /deleted 2 snapshots/);
    assert.deepEqual(result.diagnostics, [
      "retainedSnapshots=3",
      "staleSnapshots=2"
    ]);
  });
});

function materializationJob(
  options: Pick<PlatformMaterializationJobRecord, "kind" | "target">
): PlatformMaterializationJobRecord {
  return {
    jobId: `${options.kind}:job-one`,
    materializationId: `${options.kind}:materialization-one`,
    kind: options.kind,
    status: "running",
    target: options.target,
    trigger: "manual",
    requestedAt: "2026-06-19T00:00:00.000Z",
    queuedAt: "2026-06-19T00:00:00.000Z",
    updatedAt: "2026-06-19T00:00:00.000Z"
  };
}

function projectService(): PlatformProjectService {
  const project = {
    projectId: "manufacturing-demo",
    name: "Manufacturing Demo",
    portfolio: "Operations",
    role: "owner",
    status: "active",
    icon: "folder-close",
    createdAt: "2026-06-19T00:00:00.000Z",
    createdBy: "admin",
    updatedAt: "2026-06-19T00:00:00.000Z",
    updatedBy: "admin",
    tags: ["demo"],
    members: []
  };
  const resource = {
    projectId: project.projectId,
    resourceId: "analysis-path",
    resourceType: "analysis_path",
    kind: "analysis",
    name: "Analysis Path",
    status: "active",
    createdAt: "2026-06-19T00:00:00.000Z",
    createdBy: "admin",
    updatedAt: "2026-06-19T00:00:00.000Z",
    updatedBy: "admin",
    metadata: {},
    files: []
  };
  const unused = async (): Promise<never> => {
    throw new Error("not used");
  };
  return {
    listProjects: async () => ({
      ok: true,
      kind: "platform_projects",
      generatedAt: "2026-06-19T00:00:00.000Z",
      items: [project],
      page: { limit: 100, nextCursor: null }} as never),
    getProject: unused,
    createProject: unused,
    listProjectMembers: unused,
    updateProjectMember: unused,
    removeProjectMember: unused,
    listResourceTypes: unused,
    listResources: async () => ({
      ok: true,
      kind: "platform_project_resources",
      generatedAt: "2026-06-19T00:00:00.000Z",
      items: [resource],
      page: { limit: 100, nextCursor: null }} as never),
    searchResources: async () => ({
      ok: true,
      kind: "platform_project_resources",
      generatedAt: "2026-06-19T00:00:00.000Z",
      items: [resource],
      page: { limit: 100, nextCursor: null }} as never),
    createResource: unused,
    updateResource: unused,
    archiveResource: unused,
    listResourceFiles: unused,
    readResourceFile: unused
  };
}
