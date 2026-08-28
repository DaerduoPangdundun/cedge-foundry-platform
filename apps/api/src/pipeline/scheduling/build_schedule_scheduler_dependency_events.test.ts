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

describe("pipeline build scheduler dependency event sources", () => {
  it("reads job success from a persisted successful deployment, not a sync timestamp", async () => {
    let jobSucceededAt = "2026-08-01T01:00:00.000Z";
    let schedule = dependentSchedule({ kind: "job_succeeded", jobResourceId: "job:upstream" });
    let deployments = 0;
    const scheduler = createPipelineBuildScheduleScheduler({
      projects: projectService(() => jobSucceededAt),
      tenant,
      pipeline: pipelineService(
        (resourceId) => resourceId === "pipeline-dependent" ? [schedule] : [],
        async () => {
          deployments += 1;
          return deployment(`execution-${deployments}`);
        }
      ),
      dataConnection: dataConnectionService(registry()),
      persistRuntime: async (_scope, _expectedUpdatedAt, next) => {
        schedule = next;
        return { schedule: next, resourceUpdatedAt: "2026-07-31T02:00:00.001Z" };
      },
      now: () => new Date("2026-08-01T02:00:00.000Z")
    });

    const baseline = await scheduler.runOnce();
    assert.equal("baselinesRecorded" in baseline && baseline.baselinesRecorded, 1);
    jobSucceededAt = "2026-08-01T02:30:00.000Z";
    const triggered = await scheduler.runOnce();
    assert.equal("succeeded" in triggered && triggered.succeeded, 1);
    assert.equal(deployments, 1);
    assert.equal(schedule.lastObservedEventAt, jobSucceededAt);
  });

  it("reads schedule success from another schedule's persisted run", async () => {
    let upstreamFinishedAt = "2026-08-01T01:00:00.000Z";
    let dependent = dependentSchedule({ kind: "schedule_succeeded", scheduleId: "schedule-upstream" });
    const scheduler = createPipelineBuildScheduleScheduler({
      projects: projectService(() => "2026-08-01T00:00:00.000Z"),
      tenant,
      pipeline: pipelineService(
        (resourceId) => resourceId === "pipeline-dependent"
          ? [dependent]
          : [upstreamSchedule(upstreamFinishedAt)],
        async () => deployment("execution-schedule")
      ),
      dataConnection: dataConnectionService(registry()),
      persistRuntime: async (_scope, _expectedUpdatedAt, next) => {
        dependent = next;
        return { schedule: next, resourceUpdatedAt: "2026-07-31T02:00:00.001Z" };
      },
      now: () => new Date("2026-08-01T02:00:00.000Z")
    });

    const baseline = await scheduler.runOnce();
    assert.equal("baselinesRecorded" in baseline && baseline.baselinesRecorded, 1);
    upstreamFinishedAt = "2026-08-01T02:15:00.000Z";
    const triggered = await scheduler.runOnce();
    assert.equal("succeeded" in triggered && triggered.succeeded, 1);
    assert.equal(dependent.lastObservedEventAt, upstreamFinishedAt);
  });
});

function projectService(jobSucceededAt: () => string): PlatformProjectService {
  const project = (projectId: string) => ({
    projectId,
    name: projectId,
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
  });
  return {
    listProjects: async () => ({
      ok: true,
      kind: "platform_project_list",
      generatedAt: "",
      items: [project("project-dependent"), project("project-upstream")],
      summary: { total: 2, active: 2, archived: 0 },
      page: { limit: 500, nextCursor: null }
    }),
    listResources: async (projectId: string) => ({
      ok: true,
      kind: "platform_project_resource_list",
      generatedAt: "",
      projectId,
      items: [{
        projectId,
        resourceId: projectId === "project-dependent" ? "pipeline-dependent" : "pipeline-upstream",
        name: "Pipeline",
        kind: "workspace",
        resourceType: "data-pipeline",
        status: "active",
        icon: "pipeline",
        createdAt: "",
        createdBy: "",
        updatedAt: "2026-08-01T00:00:00.000Z",
        updatedBy: "tester",
        tags: [],
        metadata: projectId === "project-upstream" ? {
          pipelineDeployment: {
            status: "succeeded",
            deployedAt: jobSucceededAt(),
            artifacts: [{ targetId: "job:upstream" }]
          }
        } : {}
      }],
      summary: { total: 1, folders: 0, files: 0, repositories: 0, workspaces: 1, links: 0 },
      page: { limit: 500, nextCursor: null }
    })
  } as unknown as PlatformProjectService;
}

function pipelineService(
  schedules: (resourceId: string) => PipelineBuildScheduleRecord[],
  deploy: (request: PipelineWorkspaceDeployRequest) => Promise<PipelineWorkspaceDeployResponse>
): Pick<PlatformPipelineService, "schedules" | "deployWorkspace"> {
  return {
    schedules: async (scope) => ({
      ok: true,
      kind: "pipeline_build_schedules",
      generatedAt: "2026-08-01T02:00:00.000Z",
      projectBinding: {
        projectId: scope?.projectId ?? "",
        resourceId: scope?.resourceId ?? "",
        resourceType: "data-pipeline",
        resourceName: "Pipeline"
      },
      schedules: schedules(scope?.resourceId ?? "")
    }),
    deployWorkspace: async (request) => deploy(request)
  };
}

function dataConnectionService(value: DataConnectionRegistryResponse): Pick<PlatformDataConnectionService, "registry"> {
  return { registry: async () => value };
}

function dependentSchedule(trigger: PipelineBuildScheduleRecord["trigger"]): PipelineBuildScheduleRecord {
  return {
    scheduleId: "schedule-dependent",
    targetOutputId: "output:dependent",
    targetOutputName: "Dependent",
    enabled: true,
    trigger,
    createdAt: "2026-08-01T00:00:00.000Z",
    createdBy: "tester",
    updatedAt: "2026-08-01T00:00:00.000Z",
    updatedBy: "tester"
  };
}

function upstreamSchedule(finishedAt: string): PipelineBuildScheduleRecord {
  return {
    scheduleId: "schedule-upstream",
    targetOutputId: "output:upstream",
    targetOutputName: "Upstream",
    enabled: false,
    trigger: { kind: "new_logic" },
    createdAt: "2026-08-01T00:00:00.000Z",
    createdBy: "tester",
    updatedAt: "2026-08-01T00:00:00.000Z",
    updatedBy: "tester",
    lastRun: {
      runId: "run-upstream",
      triggerKind: "new_logic",
      status: "succeeded",
      startedAt: "2026-08-01T00:00:00.000Z",
      finishedAt
    }
  };
}

function deployment(executionId: string): PipelineWorkspaceDeployResponse {
  return { deployment: { executionId } } as PipelineWorkspaceDeployResponse;
}
