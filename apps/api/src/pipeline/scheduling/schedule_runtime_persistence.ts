import type { PipelineBuildScheduleRecord } from "#shared/pipeline";
import type { PlatformProjectContextFilters } from "../../platform/projects/access/project_context_filtering.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectService
} from "../../platform/projects/platform_project_contract.js";
import { propagatedProjectAccessElevation } from "../../platform/projects/access/platform_project_access_elevation.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import {
  PIPELINE_BUILD_SCHEDULES_METADATA_KEY,
  pipelineBuildSchedulesFromUnknown
} from "./schedules.js";

const PIPELINE_RESOURCE_TYPE = "data-pipeline";

export interface PipelineBuildScheduleRuntimePersistenceResult {
  schedule: PipelineBuildScheduleRecord;
  resourceUpdatedAt: string;
}

export async function persistPipelineBuildScheduleRuntime(
  projects: PlatformProjectService,
  filters: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope,
  expectedScheduleUpdatedAt: string,
  runtimeSchedule: PipelineBuildScheduleRecord,
  actor: string
): Promise<PipelineBuildScheduleRuntimePersistenceResult> {
  if (!projects.getResource) throw new Error("Pipeline schedule runtime persistence requires resource lookup.");
  const projectId = required(filters.projectId, "projectId");
  const resourceId = required(filters.resourceId, "resourceId");
  const access = accessOptions(filters);
  const resource = (await projects.getResource(projectId, resourceId, access)).resource;
  if (resource.resourceType !== PIPELINE_RESOURCE_TYPE) {
    throw new Error(`Pipeline schedule resource ${resourceId} is not a data pipeline.`);
  }
  const schedules = pipelineBuildSchedulesFromUnknown(
    resource.metadata?.[PIPELINE_BUILD_SCHEDULES_METADATA_KEY]
  );
  const index = schedules.findIndex((schedule) => schedule.scheduleId === runtimeSchedule.scheduleId);
  if (index < 0) throw conflict(`Pipeline schedule ${runtimeSchedule.scheduleId} was removed before runtime update.`);
  if (schedules[index]!.updatedAt !== expectedScheduleUpdatedAt) {
    throw conflict(`Pipeline schedule ${runtimeSchedule.scheduleId} changed before runtime update.`);
  }
  const mergedSchedule: PipelineBuildScheduleRecord = {
    ...schedules[index]!,
    ...(runtimeSchedule.nextRunAt ? { nextRunAt: runtimeSchedule.nextRunAt } : {}),
    ...(runtimeSchedule.lastObservedParentUpdateAt
      ? { lastObservedParentUpdateAt: runtimeSchedule.lastObservedParentUpdateAt }
      : {}),
    ...(runtimeSchedule.lastObservedLogicUpdateAt
      ? { lastObservedLogicUpdateAt: runtimeSchedule.lastObservedLogicUpdateAt }
      : {}),
    ...(runtimeSchedule.lastObservedEventAt
      ? { lastObservedEventAt: runtimeSchedule.lastObservedEventAt }
      : {}),
    ...(runtimeSchedule.lastObservedTriggerAtByIndex
      ? { lastObservedTriggerAtByIndex: runtimeSchedule.lastObservedTriggerAtByIndex }
      : {}),
    ...(runtimeSchedule.pendingRun ? { pendingRun: runtimeSchedule.pendingRun } : {}),
    ...(runtimeSchedule.lastRun ? { lastRun: runtimeSchedule.lastRun } : {}),
    ...(runtimeSchedule.runtimeUpdatedAt ? { runtimeUpdatedAt: runtimeSchedule.runtimeUpdatedAt } : {})
  };
  if (!runtimeSchedule.pendingRun) delete mergedSchedule.pendingRun;
  schedules[index] = mergedSchedule;
  const updated = await projects.updateResource(projectId, resourceId, {
    ...access,
    actor,
    expectedUpdatedAt: resource.updatedAt,
    metadata: {
      ...resource.metadata,
      [PIPELINE_BUILD_SCHEDULES_METADATA_KEY]: schedules,
      pipelineBuildScheduleRuntimeUpdatedAt: runtimeSchedule.runtimeUpdatedAt,
      pipelineBuildScheduleRuntimeUpdatedBy: actor
    }
  });
  return {
    schedule: pipelineBuildSchedulesFromUnknown(
      updated.resource.metadata?.[PIPELINE_BUILD_SCHEDULES_METADATA_KEY]
    ).find((schedule) => schedule.scheduleId === runtimeSchedule.scheduleId)!,
    resourceUpdatedAt: updated.resource.updatedAt
  };
}

function accessOptions(
  filters: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope
): PlatformProjectAccessOptions {
  const access = filters as PlatformProjectContextFilters & PlatformProjectAccessOptions;
  return {
    ...(access.actor ? { actor: access.actor } : {}),
    ...(access.organizationId ? { organizationId: access.organizationId } : {}),
    ...(access.spaceId ? { spaceId: access.spaceId } : {}),
    ...propagatedProjectAccessElevation(access)
  };
}

function required(value: string | undefined, name: string): string {
  if (!value?.trim()) throw new Error(`Pipeline schedule runtime persistence requires ${name}.`);
  return value;
}

function conflict(message: string): Error & { status: number } {
  return Object.assign(new Error(message), { status: 409 });
}
