import { createPipelineSchedulerLoop, warnScheduler, type PipelineSchedulerOptions } from "./pipeline_scheduler_loop.js";
import { randomUUID } from "node:crypto";
import type {
  PipelineBuildSchedulePendingRunRecord,
  PipelineBuildScheduleRecord
} from "#shared/pipeline";
import type {
  PlatformDataConnectionService,
  PlatformPipelineService
} from "../../core/runtime/platform_runtime_services.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectService
} from "../../platform/projects/platform_project_contract.js";
import { projectServiceAccessElevation } from "../../platform/projects/access/platform_project_access_elevation.js";
import { pipelineCatalogAccess } from "../core/pipeline_dataset_access.js";
import { PipelineResourceQueueWait } from "../builds/pipeline_resource_queue.js";
import type { ResolvedPlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import {
  pipelineScheduleAfterBaseline,
  pipelineScheduleAfterRun,
  pipelineScheduleDecision,
  pipelineScheduleWithPendingRun,
  type PipelineScheduleDecision,
  type PipelineScheduleEventContext
} from "./schedule_execution.js";
import type { PipelineBuildScheduleRuntimePersistenceResult } from "./schedule_runtime_persistence.js";

const ACTOR = "platform:pipeline-build-scheduler";
const PAGE_SIZE = 500;
const DEFAULT_INTERVAL_MS = 60_000;
const DEFAULT_LIMIT = 20;

type PipelineScheduleScope = ResolvedPlatformTenantScope & PlatformProjectAccessOptions & {
  projectId: string;
  resourceId: string;
  resourceType: "data-pipeline";
};

export type { PipelineSchedulerTimer as PipelineBuildScheduleSchedulerTimer } from "./pipeline_scheduler_loop.js";

export interface PipelineBuildScheduleSchedulerRun {
  runId: string;
  startedAt: string;
  finishedAt: string;
  resourcesScanned: number;
  schedulesScanned: number;
  baselinesRecorded: number;
  due: number;
  succeeded: number;
  failed: number;
  results: Array<{
    projectId: string;
    resourceId: string;
    scheduleId?: string;
    status: "baseline" | "queued" | "succeeded" | "failed";
    executionId?: string;
    error?: string;
  }>;
}

export interface PipelineBuildScheduleSchedulerStatus {
  started: boolean;
  running: boolean;
  intervalMs: number;
  limit: number;
  ticks: number;
  completedTicks: number;
  emptyTicks: number;
  failedTicks: number;
  skippedTicks: number;
  lastStartedAt?: string;
  lastFinishedAt?: string;
  lastError?: string;
  lastRun?: PipelineBuildScheduleSchedulerRun;
}

export interface PipelineBuildScheduleScheduler {
  start(): void;
  stop(): void;
  runOnce(): Promise<PipelineBuildScheduleSchedulerRun | {
    status: "skipped";
    reason: "already_running" | "lease_unavailable";
    startedAt: string;
  }>;
  status(): PipelineBuildScheduleSchedulerStatus;
}

export interface PipelineBuildScheduleSchedulerOptions extends PipelineSchedulerOptions {
  projects: PlatformProjectService;
  pipeline: Pick<PlatformPipelineService, "schedules" | "deployWorkspace">;
  dataConnection: Pick<PlatformDataConnectionService, "registry">;
  tenant: ResolvedPlatformTenantScope;
  persistRuntime: (
    scope: PipelineScheduleScope,
    expectedScheduleUpdatedAt: string,
    schedule: PipelineBuildScheduleRecord,
    actor: string
  ) => Promise<PipelineBuildScheduleRuntimePersistenceResult>;
  limit?: number;
}

export function createPipelineBuildScheduleScheduler(
  options: PipelineBuildScheduleSchedulerOptions
): PipelineBuildScheduleScheduler {
  const intervalMs = bounded(options.intervalMs, 1_000, 60 * 60_000, DEFAULT_INTERVAL_MS);
  const limit = bounded(options.limit, 1, 100, DEFAULT_LIMIT);
  const now = options.now ?? (() => new Date());
  const logger = options.logger ?? console;

  async function execute(startedAt: string): Promise<PipelineBuildScheduleSchedulerRun> {
    const resources = await listPipelineResources(options.projects, options.tenant);
    const run: PipelineBuildScheduleSchedulerRun = {
      runId: randomUUID(),
      startedAt,
      finishedAt: startedAt,
      resourcesScanned: resources.length,
      schedulesScanned: 0,
      baselinesRecorded: 0,
      due: 0,
      succeeded: 0,
      failed: 0,
      results: []
    };
    const scheduleEntries: Array<{
      resource: (typeof resources)[number];
      schedules: PipelineBuildScheduleRecord[];
    }> = [];
    for (const resource of resources) {
      const scope = scheduleScope(resource, options.tenant);
      try {
        const schedules = (await options.pipeline.schedules(scope)).schedules;
        run.schedulesScanned += schedules.length;
        scheduleEntries.push({ resource, schedules });
      } catch (error) {
        run.failed += 1;
        run.results.push({
          projectId: resource.projectId,
          resourceId: resource.resourceId,
          status: "failed",
          error: errorMessage(error)
        });
      }
    }
    const eventContext: PipelineScheduleEventContext = {
      jobSucceededAtByResourceId: mergeEventTimestamps(resources.flatMap((resource) =>
        Object.entries(resource.jobSucceededAtByResourceId)
      )),
      scheduleSucceededAtById: mergeEventTimestamps(scheduleEntries.flatMap(({ schedules }) => schedules.flatMap((schedule) =>
        schedule.lastRun?.status === "succeeded" && schedule.lastRun.finishedAt
          ? [[schedule.scheduleId, schedule.lastRun.finishedAt] as const]
          : []
      )))
    };
    let remaining = limit;
    for (const { resource, schedules } of scheduleEntries) {
      if (remaining <= 0) break;
      const scope = scheduleScope(resource, options.tenant);
      const scopedEventContext = { ...eventContext, parentUpdatedAtByResourceId: resource.parentUpdatedAtByResourceId };
      // Share a single lookup, including its failure, only within this resource and tick.
      const loadRegistry = async () => options.dataConnection.registry(
        pipelineCatalogAccess(scope, { ...resource, resourceType: "data-pipeline" })
      );
      let registry: ReturnType<typeof loadRegistry> | undefined;
      for (const schedule of schedules) {
        if (!schedule.enabled) continue;
        try {
          const decision = schedule.pendingRun
            ? pipelineScheduleDecisionFromPendingRun(schedule.pendingRun)
            : pipelineScheduleDecision(
              schedule,
              needsRegistry(schedule.trigger) ? await (registry ??= loadRegistry()) : undefined,
              now().toISOString(),
              resource.logicUpdatedAt,
              scopedEventContext
            );
          if (decision.status === "baseline") {
            const observedAt = decision.observedParentUpdateAt
              ?? decision.observedLogicUpdateAt
              ?? decision.observedEventAt;
            if (decision.triggerKind === "compound" && !decision.observedTriggerAtByIndex) {
              throw new Error(`Pipeline schedule ${schedule.scheduleId} compound baseline did not include observed events.`);
            }
            if (decision.triggerKind !== "compound" && !observedAt) {
              throw new Error(`Pipeline schedule ${schedule.scheduleId} baseline did not include an observed event.`);
            }
            await options.persistRuntime(
              scope,
              schedule.updatedAt,
              pipelineScheduleAfterBaseline(
                schedule,
                observedAt,
                now().toISOString(),
                decision.triggerKind,
                decision.observedTriggerAtByIndex
              ),
              ACTOR
            );
            run.baselinesRecorded += 1;
            run.results.push({
              projectId: resource.projectId,
              resourceId: resource.resourceId,
              scheduleId: schedule.scheduleId,
              status: "baseline"
            });
            continue;
          }
          if (decision.status !== "due" || remaining <= 0) continue;
          remaining -= 1;
          run.due += 1;
          let activeSchedule = schedule;
          let pendingRun = schedule.pendingRun;
          let expectedResourceUpdatedAt = resource.updatedAt;
          if (!pendingRun) {
            const scheduleStartedAt = now().toISOString();
            pendingRun = {
              runId: randomUUID(),
              executionId: randomUUID(),
              triggerKind: decision.triggerKind,
              startedAt: scheduleStartedAt,
              ...(decision.scheduledFor ? { scheduledFor: decision.scheduledFor } : {}),
              ...(decision.observedParentUpdateAt
                ? { observedParentUpdateAt: decision.observedParentUpdateAt }
                : {}),
              ...(decision.observedLogicUpdateAt
                ? { observedLogicUpdateAt: decision.observedLogicUpdateAt }
                : {}),
              ...(decision.observedEventAt
                ? { observedEventAt: decision.observedEventAt }
                : {}),
              ...(decision.observedTriggerAtByIndex
                ? { observedTriggerAtByIndex: decision.observedTriggerAtByIndex }
                : {})
            };
            const reserved = await options.persistRuntime(
              scope,
              schedule.updatedAt,
              pipelineScheduleWithPendingRun(schedule, pendingRun),
              ACTOR
            );
            activeSchedule = reserved.schedule;
            expectedResourceUpdatedAt = reserved.resourceUpdatedAt;
          }
          let deployed: Awaited<ReturnType<PlatformPipelineService["deployWorkspace"]>>;
          try {
            deployed = await options.pipeline.deployWorkspace({
              deployedBy: ACTOR,
              expectedResourceUpdatedAt,
              scope: {
                mode: "selectedOutputs",
                outputCount: 1,
                outputIds: [schedule.targetOutputId],
                syncCount: 0,
                syncIds: []
              }
            }, scope, undefined, { executionId: pendingRun.executionId });
          } catch (error) {
            if (error instanceof PipelineResourceQueueWait) {
              run.results.push({
                projectId: resource.projectId,
                resourceId: resource.resourceId,
                scheduleId: schedule.scheduleId,
                status: "queued",
                executionId: pendingRun.executionId
              });
              continue;
            }
            const finishedAt = now().toISOString();
            const message = error instanceof Error ? error.message : String(error);
            try {
              await options.persistRuntime(scope, schedule.updatedAt, pipelineScheduleAfterRun(activeSchedule, {
                runId: pendingRun.runId,
                triggerKind: pendingRun.triggerKind,
                status: "failed",
                startedAt: pendingRun.startedAt,
                finishedAt,
                ...(pendingRun.observedParentUpdateAt
                  ? { observedParentUpdateAt: pendingRun.observedParentUpdateAt }
                  : {}),
                ...(pendingRun.observedLogicUpdateAt
                  ? { observedLogicUpdateAt: pendingRun.observedLogicUpdateAt }
                  : {}),
                ...(pendingRun.observedEventAt
                  ? { observedEventAt: pendingRun.observedEventAt }
                  : {}),
                ...(pendingRun.observedTriggerAtByIndex
                  ? { observedTriggerAtByIndex: pendingRun.observedTriggerAtByIndex }
                  : {}),
                error: message
              }), ACTOR);
            } catch (persistenceError) {
              warnScheduler(logger, `[pipeline-build-scheduler] failed to persist schedule result: ${errorMessage(persistenceError)}`);
            }
            run.failed += 1;
            run.results.push({
              projectId: resource.projectId,
              resourceId: resource.resourceId,
              scheduleId: schedule.scheduleId,
              status: "failed",
              error: message
            });
            continue;
          }
          const finishedAt = now().toISOString();
          const next = pipelineScheduleAfterRun(activeSchedule, {
            runId: pendingRun.runId,
            triggerKind: pendingRun.triggerKind,
            status: "succeeded",
            startedAt: pendingRun.startedAt,
            finishedAt,
            executionId: deployed.deployment.executionId,
            ...(pendingRun.observedParentUpdateAt
              ? { observedParentUpdateAt: pendingRun.observedParentUpdateAt }
              : {}),
            ...(pendingRun.observedLogicUpdateAt
              ? { observedLogicUpdateAt: pendingRun.observedLogicUpdateAt }
              : {}),
            ...(pendingRun.observedEventAt
              ? { observedEventAt: pendingRun.observedEventAt }
              : {}),
            ...(pendingRun.observedTriggerAtByIndex
              ? { observedTriggerAtByIndex: pendingRun.observedTriggerAtByIndex }
              : {})
          });
          try {
            await options.persistRuntime(scope, schedule.updatedAt, next, ACTOR);
            run.succeeded += 1;
            run.results.push({
              projectId: resource.projectId,
              resourceId: resource.resourceId,
              scheduleId: schedule.scheduleId,
              status: "succeeded",
              executionId: deployed.deployment.executionId
            });
          } catch (error) {
            const message = `deployment ${deployed.deployment.executionId} completed but schedule completion was not persisted: ${errorMessage(error)}`;
            warnScheduler(logger, `[pipeline-build-scheduler] ${message}`);
            run.failed += 1;
            run.results.push({
              projectId: resource.projectId,
              resourceId: resource.resourceId,
              scheduleId: schedule.scheduleId,
              status: "failed",
              executionId: deployed.deployment.executionId,
              error: message
            });
          }
        } catch (error) {
          run.failed += 1;
          run.results.push({
            projectId: resource.projectId,
            resourceId: resource.resourceId,
            scheduleId: schedule.scheduleId,
            status: "failed",
            error: errorMessage(error)
          });
        }
      }
    }
    run.finishedAt = now().toISOString();
    return run;
  }

  const loop = createPipelineSchedulerLoop(options, {
    intervalMs, firstRun: "delayed", execute,
    failureLabel: "[pipeline-build-scheduler] run failed",
    classify: run => run.failed > 0 ? "failed" : run.due === 0 ? "empty" : "completed"
  });
  return {
    start: loop.start,
    stop: loop.stop,
    runOnce: loop.runOnce,
    status: () => ({ ...loop.status(), limit, emptyTicks: loop.emptyTicks })
  };
}

async function listPipelineResources(
  projects: PlatformProjectService,
  tenant: ResolvedPlatformTenantScope
): Promise<Array<{
  projectId: string;
  resourceId: string;
  updatedAt: string;
  logicUpdatedAt?: string;
  jobSucceededAtByResourceId: Record<string, string>;
  parentUpdatedAtByResourceId: Record<string, string>;
}>> {
  const resources: Array<{
    projectId: string;
    resourceId: string;
    updatedAt: string;
    logicUpdatedAt?: string;
    jobSucceededAtByResourceId: Record<string, string>;
    parentUpdatedAtByResourceId: Record<string, string>;
  }> = [];
  let projectCursor: string | undefined;
  const projectCursors = new Set<string>();
  do {
    const page = await projects.listProjects({
      limit: PAGE_SIZE,
      ...(projectCursor ? { cursor: projectCursor } : {}),
      ...projectServiceAccessElevation(ACTOR, "discover scheduled pipeline builds"),
      ...tenant
    });
    for (const project of page.items) {
      const projectResources: Awaited<ReturnType<PlatformProjectService["listResources"]>>["items"] = [];
      let resourceCursor: string | undefined;
      const resourceCursors = new Set<string>();
      do {
        const resourcePage = await projects.listResources(project.projectId, {
          limit: PAGE_SIZE,
          readShape: "directory",
          ...(resourceCursor ? { cursor: resourceCursor } : {}),
          ...projectServiceAccessElevation(ACTOR, "discover scheduled pipeline resources", {
            projectId: project.projectId
          }),
          ...tenant
        });
        projectResources.push(...resourcePage.items);
        resourceCursor = advancingCursor(resourcePage.page.nextCursor, resourceCursors, "pipeline resource");
      } while (resourceCursor);
      const parentUpdatedAtByResourceId = Object.fromEntries(projectResources
        .filter(resource => resource.status !== "archived" && isTimestamp(resource.updatedAt)
          && (resource.resourceType === "dataset" || resource.resourceType === "upload-files"))
        .map(resource => [resource.resourceId, resource.updatedAt]));
        resources.push(...projectResources
          .filter((resource) => resource.resourceType === "data-pipeline" && resource.status !== "archived")
          .map((resource) => ({
            projectId: resource.projectId,
            resourceId: resource.resourceId,
            updatedAt: resource.updatedAt,
            parentUpdatedAtByResourceId,
            ...(typeof resource.metadata?.pipelineWorkspaceSavedAt === "string"
              ? { logicUpdatedAt: resource.metadata.pipelineWorkspaceSavedAt }
              : {}),
            jobSucceededAtByResourceId: pipelineJobSuccessTimestamps(
              resource.resourceId,
              resource.metadata?.pipelineDeploymentSchedule ?? resource.metadata?.pipelineDeployment
            )
          })));
    }
    projectCursor = advancingCursor(page.page.nextCursor, projectCursors, "project");
  } while (projectCursor);
  return resources;
}

function pipelineJobSuccessTimestamps(resourceId: string, value: unknown): Record<string, string> {
  if (!isRecord(value) || value.status !== "succeeded" || !isTimestamp(value.deployedAt)) return {};
  const timestamps: Record<string, string> = { [resourceId]: value.deployedAt };
  if (Array.isArray(value.targetIds)) {
    for (const targetId of value.targetIds) {
      if (typeof targetId !== "string" || !targetId.trim()) continue;
      timestamps[targetId] = value.deployedAt;
    }
  }
  if (Array.isArray(value.artifacts)) {
    for (const artifact of value.artifacts) {
      if (!isRecord(artifact) || typeof artifact.targetId !== "string" || !artifact.targetId.trim()) continue;
      timestamps[artifact.targetId] = value.deployedAt;
    }
  }
  return timestamps;
}

function mergeEventTimestamps(entries: Array<readonly [string, string]>): Record<string, string> {
  const merged: Record<string, string> = {};
  for (const [key, value] of entries) {
    if (!key.trim() || !isTimestamp(value)) continue;
    if (!merged[key] || value > merged[key]!) merged[key] = value;
  }
  return merged;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isTimestamp(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && Number.isFinite(Date.parse(value));
}

function scheduleScope(
  resource: { projectId: string; resourceId: string },
  tenant: ResolvedPlatformTenantScope
): PipelineScheduleScope {
  return {
    ...resource,
    resourceType: "data-pipeline",
    ...projectServiceAccessElevation(ACTOR, "execute approved pipeline build schedule", {
      projectId: resource.projectId,
      resourceId: resource.resourceId,
      resourceType: "data-pipeline"
    }),
    ...tenant
  };
}

function advancingCursor(
  cursor: string | null | undefined,
  seen: Set<string>,
  subject: string
): string | undefined {
  if (!cursor) return undefined;
  if (seen.has(cursor)) throw new Error(`${subject} pagination cursor did not advance`);
  seen.add(cursor);
  return cursor;
}

function bounded(value: number | undefined, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(value!)));
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function needsRegistry(trigger: PipelineBuildScheduleRecord["trigger"]): boolean {
  return trigger.kind === "parent_update"
    || (trigger.kind === "compound" && trigger.triggers.some(needsRegistry));
}

function pipelineScheduleDecisionFromPendingRun(
  pendingRun: PipelineBuildSchedulePendingRunRecord
): Extract<PipelineScheduleDecision, { status: "due" }> {
  return {
    status: "due",
    triggerKind: pendingRun.triggerKind,
    ...(pendingRun.scheduledFor ? { scheduledFor: pendingRun.scheduledFor } : {}),
    ...(pendingRun.observedParentUpdateAt
      ? { observedParentUpdateAt: pendingRun.observedParentUpdateAt }
      : {}),
    ...(pendingRun.observedLogicUpdateAt
      ? { observedLogicUpdateAt: pendingRun.observedLogicUpdateAt }
      : {}),
    ...(pendingRun.observedEventAt ? { observedEventAt: pendingRun.observedEventAt } : {}),
    ...(pendingRun.observedTriggerAtByIndex
      ? { observedTriggerAtByIndex: pendingRun.observedTriggerAtByIndex }
      : {})
  };
}
