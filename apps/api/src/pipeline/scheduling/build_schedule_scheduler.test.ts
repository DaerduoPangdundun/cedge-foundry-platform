import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  PipelineBuildScheduleRecord,
  PipelineWorkspaceDeployRequest,
  PipelineWorkspaceDeployResponse
} from "#shared/pipeline";
import type { DataConnectionRegistryResponse } from "#shared/data-connection";
import type {
  PlatformDataConnectionService,
  PlatformPipelineInternalExecution,
  PlatformPipelineService
} from "../../core/runtime/platform_runtime_services.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import { createPipelineBuildScheduleScheduler } from "./build_schedule_scheduler.js";
import { registry } from "../core/service_test_support.js";

const tenant = { organizationId: "org-test", spaceId: "space-test" };
const resource = { projectId: "project-1", resourceId: "pipeline-1" };

describe("pipeline build schedule scheduler", () => {
  it("deploys only a due target and persists execution evidence with the next time", async () => {
    let schedule = timeSchedule();
    const deployRequests: PipelineWorkspaceDeployRequest[] = [];
    const scopes: Array<{ organizationId?: string; spaceId?: string }> = [];
    const scheduler = createPipelineBuildScheduleScheduler({
      projects: projectService(scopes),
      tenant,
      pipeline: pipelineService(
        () => [schedule],
        async (request) => {
          deployRequests.push(request);
          return deployment("execution-time");
        }
      ),
      dataConnection: dataConnectionService(registry()),
      persistRuntime: async (_scope, expectedUpdatedAt, next) => {
        assert.equal(expectedUpdatedAt, schedule.updatedAt);
        schedule = next;
        return { schedule: next, resourceUpdatedAt: "2026-07-31T02:00:00.001Z" };
      },
      now: () => new Date("2026-07-31T02:00:00.000Z")
    });

    const run = await scheduler.runOnce();

    assert.equal("succeeded" in run && run.succeeded, 1);
    assert.deepEqual(deployRequests[0]?.scope?.outputIds, ["output:orders"]);
    assert.equal(schedule.lastRun?.executionId, "execution-time");
    assert.equal(schedule.lastRun?.status, "succeeded");
    assert.equal(schedule.nextRunAt, "2026-07-31T03:00:00.000Z");
    assert.equal(scopes.every((scope) =>
      scope.organizationId === tenant.organizationId
      && scope.spaceId === tenant.spaceId
    ), true);
  });

  it("baselines parent state and builds only after the governed sync lastRunAt advances", async () => {
    let schedule = parentSchedule();
    const currentRegistry = registry();
    currentRegistry.syncs[0]!.lastRunAt = "2026-07-31T01:00:00.000Z";
    let deployments = 0;
    const scheduler = createPipelineBuildScheduleScheduler({
      projects: projectService([]),
      tenant,
      pipeline: pipelineService(
        () => [schedule],
        async () => {
          deployments += 1;
          return deployment("execution-parent");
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
    await scheduler.runOnce();
    currentRegistry.syncs[0]!.lastRunAt = "2026-07-31T02:30:00.000Z";
    const triggered = await scheduler.runOnce();

    assert.equal("baselinesRecorded" in baseline && baseline.baselinesRecorded, 1);
    assert.equal("succeeded" in triggered && triggered.succeeded, 1);
    assert.equal(deployments, 1);
    assert.equal(schedule.lastObservedParentUpdateAt, "2026-07-31T02:30:00.000Z");
    assert.equal(schedule.lastRun?.triggerKind, "parent_update");
  });

  it("reuses a durable execution after deployment succeeds but completion persistence fails", async () => {
    let schedule = timeSchedule();
    let failCompletionOnce = true;
    let materializations = 0;
    const completedExecutionIds = new Set<string>();
    const attemptedExecutionIds: string[] = [];
    const scheduler = createPipelineBuildScheduleScheduler({
      projects: projectService([]),
      tenant,
      pipeline: pipelineService(
        () => [schedule],
        async (_request, internalExecution) => {
          const executionId = internalExecution?.executionId;
          assert.ok(executionId);
          attemptedExecutionIds.push(executionId);
          if (!completedExecutionIds.has(executionId)) {
            completedExecutionIds.add(executionId);
            materializations += 1;
          }
          return deployment(executionId);
        }
      ),
      dataConnection: dataConnectionService(registry()),
      persistRuntime: async (_scope, _expectedUpdatedAt, next) => {
        if (!next.pendingRun && next.lastRun?.status === "succeeded" && failCompletionOnce) {
          failCompletionOnce = false;
          throw new Error("simulated crash-window persistence failure");
        }
        schedule = next;
        return { schedule: next, resourceUpdatedAt: "2026-07-31T02:00:00.001Z" };
      },
      now: () => new Date("2026-07-31T02:00:00.000Z"),
      logger: { warn: () => undefined }
    });

    const first = await scheduler.runOnce();
    const reservedRunId = schedule.pendingRun?.runId;
    const second = await scheduler.runOnce();

    assert.equal("failed" in first && first.failed, 1);
    assert.equal("succeeded" in second && second.succeeded, 1);
    assert.equal(materializations, 1);
    assert.equal(attemptedExecutionIds.length, 2);
    assert.equal(attemptedExecutionIds[0], attemptedExecutionIds[1]);
    assert.equal(schedule.pendingRun, undefined);
    assert.equal(schedule.lastRun?.runId, reservedRunId);
    assert.equal(schedule.lastRun?.executionId, attemptedExecutionIds[0]);
  });
});

function pipelineService(
  schedules: () => PipelineBuildScheduleRecord[],
  deploy: (
    request: PipelineWorkspaceDeployRequest,
    internalExecution?: PlatformPipelineInternalExecution
  ) => Promise<PipelineWorkspaceDeployResponse>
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
    deployWorkspace: async (request, _filters, _ontologyAuthorization, internalExecution) =>
      deploy(request, internalExecution)
  };
}

function projectService(
  scopes: Array<{ organizationId?: string; spaceId?: string }>
): PlatformProjectService {
  return {
    listProjects: async (scope = {}) => {
      scopes.push(scope);
      return {
        ok: true,
        kind: "platform_project_list",
        generatedAt: "",
        items: [{
          projectId: resource.projectId,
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
      };
    },
    listResources: async (_projectId: string, scope = {}) => {
      scopes.push(scope);
      return {
        ok: true,
        kind: "platform_project_resource_list",
        generatedAt: "",
        projectId: resource.projectId,
        items: [{
          ...resource,
          name: "Pipeline",
          kind: "workspace",
          resourceType: "data-pipeline",
          status: "active",
          icon: "pipeline",
          createdAt: "",
          createdBy: "",
          updatedAt: "",
          updatedBy: "",
          tags: []
        }],
        summary: { total: 1, folders: 0, files: 0, repositories: 0, workspaces: 1, links: 0 },
        page: { limit: 500, nextCursor: null }
      };
    }
  } as unknown as PlatformProjectService;
}

function dataConnectionService(
  value: DataConnectionRegistryResponse
): Pick<PlatformDataConnectionService, "registry"> {
  return { registry: async () => value };
}

function timeSchedule(): PipelineBuildScheduleRecord {
  return {
    scheduleId: "schedule-time",
    targetOutputId: "output:orders",
    targetOutputName: "Orders",
    enabled: true,
    trigger: {
      kind: "time",
      cadence: "hourly",
      interval: 1,
      minute: 0,
      timezone: "UTC"
    },
    nextRunAt: "2026-07-31T02:00:00.000Z",
    createdAt: "2026-07-31T01:00:00.000Z",
    createdBy: "tester",
    updatedAt: "2026-07-31T01:00:00.000Z",
    updatedBy: "tester"
  };
}

function parentSchedule(): PipelineBuildScheduleRecord {
  return {
    ...timeSchedule(),
    scheduleId: "schedule-parent",
    trigger: { kind: "parent_update", parentResourceId: "orders-sync" },
    nextRunAt: undefined
  };
}

function deployment(executionId: string): PipelineWorkspaceDeployResponse {
  return {
    deployment: { executionId }
  } as PipelineWorkspaceDeployResponse;
}
