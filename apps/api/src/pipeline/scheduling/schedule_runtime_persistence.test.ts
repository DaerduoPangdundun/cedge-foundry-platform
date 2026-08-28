import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PipelineBuildScheduleRecord } from "#shared/pipeline";
import type {
  PlatformProjectResourceRecord,
  PlatformProjectResourceUpdateRequest
} from "#shared/projects";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import { persistPipelineBuildScheduleRuntime } from "./schedule_runtime_persistence.js";
import { projectTestServiceAccessElevation } from "../../platform/projects/platform_project_access_elevation.js";

describe("pipeline schedule runtime persistence", () => {
  it("persists only runtime evidence while preserving the user-edit concurrency token", async () => {
    let resource = pipelineResource(schedule());
    const projects = projectService(
      () => resource,
      (next) => { resource = next; }
    );
    const runtime = {
      ...schedule(),
      nextRunAt: "2026-07-31T03:00:00.000Z",
      runtimeUpdatedAt: "2026-07-31T02:00:00.000Z",
      lastRun: {
        runId: "run-1",
        triggerKind: "time" as const,
        status: "succeeded" as const,
        startedAt: "2026-07-31T02:00:00.000Z",
        finishedAt: "2026-07-31T02:00:00.100Z",
        executionId: "execution-1"
      }
    };

    const persisted = await persistPipelineBuildScheduleRuntime(
      projects,
      {
        projectId: "project-1",
        resourceId: "pipeline-1",
        resourceType: "data-pipeline",
        organizationId: "org-1",
        spaceId: "space-1",
        ...projectTestServiceAccessElevation("platform:pipeline-build-scheduler", "persist scheduled pipeline runtime evidence")
      },
      schedule().updatedAt,
      runtime,
      "platform:pipeline-build-scheduler"
    );

    assert.equal(persisted.schedule.lastRun?.executionId, "execution-1");
    assert.equal(persisted.schedule.updatedAt, schedule().updatedAt);
    assert.equal(persisted.resourceUpdatedAt, "2026-07-31T02:00:01.000Z");
    assert.equal(resource.updatedBy, "platform:pipeline-build-scheduler");
  });

  it("rejects runtime writes after a concurrent schedule edit", async () => {
    const edited = { ...schedule(), updatedAt: "2026-07-31T02:01:00.000Z" };
    const resource = pipelineResource(edited);
    await assert.rejects(
      persistPipelineBuildScheduleRuntime(
        projectService(() => resource, () => undefined),
        {
          projectId: "project-1",
          resourceId: "pipeline-1",
          resourceType: "data-pipeline"
        },
        "2026-07-31T01:00:00.000Z",
        edited,
        "platform:pipeline-build-scheduler"
      ),
      /changed before runtime update/
    );
  });

  it("persists a pre-deployment reservation and clears it only with the terminal run", async () => {
    let resource = pipelineResource(schedule());
    const projects = projectService(
      () => resource,
      (next) => { resource = next; }
    );
    const pendingRun = {
      runId: "run-pending",
      executionId: "execution-pending",
      triggerKind: "time" as const,
      startedAt: "2026-07-31T02:00:00.000Z",
      scheduledFor: "2026-07-31T02:00:00.000Z"
    };
    const filters = {
      projectId: "project-1",
      resourceId: "pipeline-1",
      resourceType: "data-pipeline",
      ...projectTestServiceAccessElevation("platform:pipeline-build-scheduler", "persist scheduled pipeline runtime evidence")
    };

    const reserved = await persistPipelineBuildScheduleRuntime(
      projects,
      filters,
      schedule().updatedAt,
      { ...schedule(), pendingRun, runtimeUpdatedAt: pendingRun.startedAt },
      "platform:pipeline-build-scheduler"
    );
    assert.equal(reserved.schedule.pendingRun?.executionId, "execution-pending");

    const { pendingRun: _pendingRun, ...reservedSchedule } = reserved.schedule;
    const completed = await persistPipelineBuildScheduleRuntime(
      projects,
      filters,
      schedule().updatedAt,
      {
        ...reservedSchedule,
        nextRunAt: "2026-07-31T03:00:00.000Z",
        runtimeUpdatedAt: "2026-07-31T02:00:00.100Z",
        lastRun: {
          runId: pendingRun.runId,
          executionId: pendingRun.executionId,
          triggerKind: pendingRun.triggerKind,
          status: "succeeded",
          startedAt: pendingRun.startedAt,
          finishedAt: "2026-07-31T02:00:00.100Z"
        }
      },
      "platform:pipeline-build-scheduler"
    );

    assert.equal(completed.schedule.pendingRun, undefined);
    assert.equal(completed.schedule.lastRun?.executionId, "execution-pending");
  });
});

function schedule(): PipelineBuildScheduleRecord {
  return {
    scheduleId: "schedule-1",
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

function pipelineResource(value: PipelineBuildScheduleRecord): PlatformProjectResourceRecord {
  return {
    projectId: "project-1",
    resourceId: "pipeline-1",
    name: "Pipeline",
    kind: "workspace",
    resourceType: "data-pipeline",
    status: "active",
    icon: "pipeline",
    createdAt: "2026-07-31T00:00:00.000Z",
    createdBy: "tester",
    updatedAt: "2026-07-31T01:00:00.000Z",
    updatedBy: "tester",
    tags: [],
    metadata: { pipelineBuildSchedules: [value] }
  };
}

function projectService(
  read: () => PlatformProjectResourceRecord,
  write: (resource: PlatformProjectResourceRecord) => void
): PlatformProjectService {
  return {
    getResource: async () => ({ ok: true, kind: "platform_project_resource", generatedAt: "", resource: read() }),
    updateResource: async (
      _projectId: string,
      _resourceId: string,
      request: PlatformProjectResourceUpdateRequest
    ) => {
      const next = {
        ...read(),
        updatedAt: "2026-07-31T02:00:01.000Z",
        updatedBy: request.actor ?? "",
        metadata: request.metadata as Record<string, unknown>
      };
      write(next);
      return { ok: true, kind: "platform_project_resource", generatedAt: "", resource: next };
    }
  } as unknown as PlatformProjectService;
}
