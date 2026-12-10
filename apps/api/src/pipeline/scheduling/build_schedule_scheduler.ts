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

export interface PipelineBuildScheduleSchedulerTimer { unref?: () => void }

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

export interface PipelineBuildScheduleSchedulerOptions {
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
  runExclusive?: <T>(task: () => Promise<T>) => Promise<T>;
  intervalMs?: number;
  limit?: number;
  now?: () => Date;
  logger?: Pick<Console, "warn">;
  setTimer?: (callback: () => void, ms: number) => PipelineBuildScheduleSchedulerTimer;
  clearTimer?: (timer: PipelineBuildScheduleSchedulerTimer) => void;
}

export function createPipelineBuildScheduleScheduler(
  options: PipelineBuildScheduleSchedulerOptions
): PipelineBuildScheduleScheduler {
  const intervalMs = bounded(options.intervalMs, 1_000, 60 * 60_000, DEFAULT_INTERVAL_MS);
  const limit = bounded(options.limit, 1, 100, DEFAULT_LIMIT);
  const now = options.now ?? (() => new Date());
  const logger = options.logger ?? console;
  const runExclusive = options.runExclusive ?? (async (task) => await task());
  const setTimer = options.setTimer ?? ((callback, ms) => setTimeout(callback, ms));
  const clearTimer = options.clearTimer ?? ((timer) => clearTimeout(timer as ReturnType<typeof setTimeout>));
  let started = false;
  let running = false;
  let timer: PipelineBuildScheduleSchedulerTimer | undefined;
  let ticks = 0;
  let completedTicks = 0;
  let emptyTicks = 0;
  let failedTicks = 0;
  let skippedTicks = 0;
  let lastStartedAt: string | undefined;
  let lastFinishedAt: string | undefined;
  let lastError: string | undefined;
  let lastRun: PipelineBuildScheduleSchedulerRun | undefined;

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
      try {
        if (!schedules.some((schedule) => schedule.enabled)) continue;
        const registry = await options.dataConnection.registry(pipelineCatalogAccess(scope, { ...resource, resourceType: "data-pipeline" }));
        const scopedEventContext = { ...eventContext, parentUpdatedAtByResourceId: resource.parentUpdatedAtByResourceId };
        for (const schedule of schedules) {
          const decision = schedule.pendingRun
            ? pipelineScheduleDecisionFromPendingRun(schedule.pendingRun)
            : pipelineScheduleDecision(
              schedule,
              registry,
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
              logger.warn(`[pipeline-build-scheduler] failed to persist schedule result: ${errorMessage(persistenceError)}`);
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
            logger.warn(`[pipeline-build-scheduler] ${message}`);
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
        }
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
    run.finishedAt = now().toISOString();
    return run;
  }

  async function runOnce() {
    const startedAt = now().toISOString();
    if (running) {
      skippedTicks += 1;
      return { status: "skipped" as const, reason: "already_running" as const, startedAt };
    }
    running = true;
    ticks += 1;
    lastStartedAt = startedAt;
    try {
      const run = await runExclusive(() => execute(startedAt));
      lastRun = run;
      lastFinishedAt = run.finishedAt;
      lastError = undefined;
      if (run.due === 0 && run.failed === 0) emptyTicks += 1;
      else if (run.failed > 0) failedTicks += 1;
      else completedTicks += 1;
      return run;
    } catch (error) {
      if (isLeaseUnavailable(error)) {
        skippedTicks += 1;
        return { status: "skipped" as const, reason: "lease_unavailable" as const, startedAt };
      }
      failedTicks += 1;
      lastError = errorMessage(error);
      logger.warn(`[pipeline-build-scheduler] run failed: ${lastError}`);
      throw error;
    } finally {
      running = false;
    }
  }

  function scheduleNext(): void {
    if (!started || timer) return;
    timer = setTimer(() => {
      timer = undefined;
      void runOnce().catch(() => undefined).finally(scheduleNext);
    }, intervalMs);
    timer.unref?.();
  }

  return {
    start: () => {
      if (started) return;
      started = true;
      scheduleNext();
    },
    stop: () => {
      started = false;
      if (timer) {
        clearTimer(timer);
        timer = undefined;
      }
    },
    runOnce,
    status: () => ({
      started,
      running,
      intervalMs,
      limit,
      ticks,
      completedTicks,
      emptyTicks,
      failedTicks,
      skippedTicks,
      ...(lastStartedAt ? { lastStartedAt } : {}),
      ...(lastFinishedAt ? { lastFinishedAt } : {}),
      ...(lastError ? { lastError } : {}),
      ...(lastRun ? { lastRun } : {})
    })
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

function isLeaseUnavailable(error: unknown): boolean {
  return error instanceof Error && /advisory lock|lease unavailable|lock unavailable/i.test(error.message);
}
