import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { DataConnectionRegistryResponse } from "#shared/data-connection";
import type {
  PipelineBuildScheduleRecord,
  PipelineWorkspaceDeployRequest,
  PipelineWorkspaceDeployResponse
} from "#shared/pipeline";
import type {
  PlatformDataConnectionService,
  PlatformPipelineService
} from "../../core/runtime/platform_runtime_services.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import { createPipelineBuildScheduleScheduler } from "./build_schedule_scheduler.js";
import { registry } from "../core/service_test_support.js";

const tenant = { organizationId: "org-test", spaceId: "space-test" };

describe("pipeline build scheduler new-logic integration", () => {
  it("uses the saved workspace logic revision instead of runtime resource metadata churn", async () => {
    let logicUpdatedAt = "2026-07-31T01:00:00.000Z";
    let schedule = newLogicSchedule();
    let deployments = 0;
    const currentRegistry = registry();
    const projectService = projects(() => logicUpdatedAt);
    const scheduler = createPipelineBuildScheduleScheduler({
      projects: projectService,
      tenant,
      pipeline: pipelineService(
        () => [schedule],
        async (_request) => {
          deployments += 1;
          return deployment(`execution-${deployments}`);
        }
      ),
      dataConnection: dataConnectionService(currentRegistry),
      persistRuntime: async (_scope, _expectedUpdatedAt, next) => {
        schedule = next;
        return { schedule: next, resourceUpdatedAt: "2026-07-31T02:00:00.001Z" };
      },
      now: () => new Date("2026-07-31T02:00:00.000Z")
    });

    const baseline = await scheduler.runOnce();
    assert.equal("baselinesRecorded" in baseline && baseline.baselinesRecorded, 1);
    assert.equal(schedule.lastObservedLogicUpdateAt, logicUpdatedAt);

    const unchanged = await scheduler.runOnce();
    assert.equal("due" in unchanged && unchanged.due, 0);
    assert.equal(deployments, 0);

    logicUpdatedAt = "2026-07-31T02:30:00.000Z";
    const triggered = await scheduler.runOnce();
    assert.equal("succeeded" in triggered && triggered.succeeded, 1);
    assert.equal(deployments, 1);
    assert.equal(schedule.lastRun?.triggerKind, "new_logic");
    assert.equal(schedule.lastRun?.observedLogicUpdateAt, logicUpdatedAt);
  });
});

function pipelineService(
  schedules: () => PipelineBuildScheduleRecord[],
  deploy: (request: PipelineWorkspaceDeployRequest) => Promise<PipelineWorkspaceDeployResponse>
): Pick<PlatformPipelineService, "schedules" | "deployWorkspace"> {
  return {
    schedules: async (scope) => ({
      ok: true,
      kind: "pipeline_build_schedules",
      generatedAt: "2026-07-31T02:00:00.000Z",
      projectBinding: {
        projectId: scope?.projectId ?? "",
        resourceId: scope?.resourceId ?? "",
        resourceType: "data-pipeline",
        resourceName: "Pipeline"
      },
      schedules: schedules()
    }),
    deployWorkspace: async (request) => deploy(request)
  };
}

function projects(logicRevision: () => string): PlatformProjectService {
  const resource = {
    projectId: "project-1",
    resourceId: "pipeline-1",
    name: "Pipeline",
    kind: "workspace",
    resourceType: "data-pipeline",
    status: "active",
    icon: "pipeline",
    createdAt: "2026-07-30T00:00:00.000Z",
    createdBy: "tester",
    updatedAt: "2026-07-31T02:05:00.000Z",
    updatedBy: "runtime",
    tags: [],
    metadata: { pipelineWorkspaceSavedAt: logicRevision() }
  };
  return {
    listProjects: async () => ({
      ok: true,
      kind: "platform_project_list",
      generatedAt: "",
      items: [{
        projectId: "project-1",
        name: "Project",
        portfolio: "",
        role: "owner",
        status: "active",
        icon: "folder",
        createdAt: "",
        createdBy: "",
        updatedAt: "",
        updatedBy: "",
        tags: [],
        members: []
      }],
      summary: { total: 1, active: 1, archived: 0 },
      page: { limit: 500, nextCursor: null }
    }),
    listResources: async () => ({
      ok: true,
      kind: "platform_project_resource_list",
      generatedAt: "",
      projectId: "project-1",
      items: [{ ...resource, metadata: { pipelineWorkspaceSavedAt: logicRevision() } }],
      summary: { total: 1, folders: 0, files: 0, repositories: 0, workspaces: 1, links: 0 },
      page: { limit: 500, nextCursor: null }
    })
  } as unknown as PlatformProjectService;
}

function dataConnectionService(
  value: DataConnectionRegistryResponse
): Pick<PlatformDataConnectionService, "registry"> {
  return { registry: async () => value };
}

function newLogicSchedule(): PipelineBuildScheduleRecord {
  return {
    scheduleId: "schedule-logic",
    targetOutputId: "output:orders",
    targetOutputName: "Orders",
    enabled: true,
    trigger: { kind: "new_logic" },
    createdAt: "2026-07-31T01:00:00.000Z",
    createdBy: "tester",
    updatedAt: "2026-07-31T01:00:00.000Z",
    updatedBy: "tester"
  };
}

function deployment(executionId: string): PipelineWorkspaceDeployResponse {
  return { deployment: { executionId } } as PipelineWorkspaceDeployResponse;
}
