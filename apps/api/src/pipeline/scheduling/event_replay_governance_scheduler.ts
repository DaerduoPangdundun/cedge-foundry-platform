import { createPipelineSchedulerLoop, type PipelineSchedulerOptions } from "./pipeline_scheduler_loop.js";
import { randomUUID } from "node:crypto";
import type {
  PipelineEventReplaySourceGovernanceItem,
  PipelineEventReplaySourceGovernanceStatus
} from "#shared/pipeline";
import type { PlatformPipelineService } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import { projectServiceAccessElevation } from "../../platform/projects/access/platform_project_access_elevation.js";
import type {
  PipelineEventReplayGovernancePersistence,
  PipelineEventReplayGovernanceStatusRecord
} from "./event_replay_governance_persistence.js";

const ACTOR = "pipeline-event-replay-governance-scheduler";
const DEFAULT_INTERVAL_MS = 5 * 60_000;
const MIN_INTERVAL_MS = 10_000;
const MAX_INTERVAL_MS = 24 * 60 * 60_000;
const PAGE_SIZE = 500;
const MAX_SCANNED_RESOURCE_EVIDENCE = 1_000;
const MAX_FAILURE_EVIDENCE = 1_000;

export interface PipelineEventReplayGovernanceAlertEvent {
  eventId: string;
  timestamp: string;
  action: "opened" | "changed" | "resolved";
  projectId: string;
  resourceId: string;
  outputId: string;
  previousStatus?: PipelineEventReplaySourceGovernanceStatus;
  status: PipelineEventReplaySourceGovernanceStatus;
  severity: PipelineEventReplaySourceGovernanceItem["severity"];
  blockers: string[];
}

export interface PipelineEventReplayGovernanceSchedulerRunEvidence {
  runId: string;
  startedAt: string;
  finishedAt: string;
  resourcesScanned: number;
  scannedResources: Array<{ projectId: string; resourceId: string }>;
  sourcesScanned: number;
  alertsRecorded: number;
  resourceFailures: number;
  failures: Array<{ projectId: string; resourceId: string; error: string }>;
  summary: Record<PipelineEventReplaySourceGovernanceStatus, number>;
}

export interface PipelineEventReplayGovernanceSchedulerStatus {
  started: boolean;
  running: boolean;
  intervalMs: number;
  ticks: number;
  completedTicks: number;
  skippedTicks: number;
  failedTicks: number;
  lastStartedAt?: string;
  lastFinishedAt?: string;
  lastError?: string;
  lastRun?: PipelineEventReplayGovernanceSchedulerRunEvidence;
}

export interface PipelineEventReplayGovernanceSchedulerSummary {
  scheduler: PipelineEventReplayGovernanceSchedulerStatus;
  recentRuns: PipelineEventReplayGovernanceSchedulerRunEvidence[];
  recentAlerts: PipelineEventReplayGovernanceAlertEvent[];
}

export interface PipelineEventReplayGovernanceScheduler {
  start(): void;
  stop(): void;
  runOnce(): Promise<PipelineEventReplayGovernanceSchedulerRunEvidence | {
    status: "skipped";
    reason: "already_running" | "lease_unavailable";
    startedAt: string;
  }>;
  status(): PipelineEventReplayGovernanceSchedulerStatus;
  summary(): Promise<PipelineEventReplayGovernanceSchedulerSummary>;
}

export interface PipelineEventReplayGovernanceSchedulerOptions extends PipelineSchedulerOptions {
  projects: PlatformProjectService;
  pipeline: Required<Pick<PlatformPipelineService, "eventReplaySourceGovernance">>;
  evidence: PipelineEventReplayGovernancePersistence;
}

export function createPipelineEventReplayGovernanceScheduler(options: PipelineEventReplayGovernanceSchedulerOptions): PipelineEventReplayGovernanceScheduler {
  const intervalMs = boundedInterval(options.intervalMs);
  const now = options.now ?? (() => new Date());

  async function executeSweep(startedAt: string): Promise<PipelineEventReplayGovernanceSchedulerRunEvidence> {
    const runId = randomUUID();
    const failures: PipelineEventReplayGovernanceSchedulerRunEvidence["failures"] = [];
    const scannedResources: PipelineEventReplayGovernanceSchedulerRunEvidence["scannedResources"] = [];
    const counts = emptyStatusCounts();
    let resourcesScanned = 0;
    let sourcesScanned = 0;
    let alertsRecorded = 0;
    let resourceFailures = 0;
    await options.evidence.beginSweep(runId, startedAt);
    try {
      for await (const resource of iteratePipelineResources(options.projects)) {
        resourcesScanned += 1;
        if (scannedResources.length < MAX_SCANNED_RESOURCE_EVIDENCE) scannedResources.push(resource);
        let result: Awaited<ReturnType<NonNullable<PlatformPipelineService["eventReplaySourceGovernance"]>>>;
        try {
          result = await options.pipeline.eventReplaySourceGovernance({
            projectId: resource.projectId,
            resourceId: resource.resourceId,
            resourceType: "data-pipeline",
            ...projectServiceAccessElevation(ACTOR, "evaluate pipeline event replay governance", {
              projectId: resource.projectId,
              resourceId: resource.resourceId,
              resourceType: "data-pipeline"
            })
          });
        } catch (error) {
          resourceFailures += 1;
          if (failures.length < MAX_FAILURE_EVIDENCE) {
            failures.push({
              projectId: resource.projectId,
              resourceId: resource.resourceId,
              error: error instanceof Error ? error.message : String(error)
            });
          }
          await options.evidence.stageResourceSweep({
            runId,
            projectId: resource.projectId,
            resourceId: resource.resourceId,
            scanStatus: "failed",
            alerts: [],
            statuses: []
          });
          continue;
        }

        sourcesScanned += result.items.length;
        const statuses = result.items.map((item) => ({
          projectId: resource.projectId,
          resourceId: resource.resourceId,
          outputId: item.outputId,
          status: item.status
        }));
        const previousStatuses = statusMap(await options.evidence.loadStatuses(statuses));
        const alerts: PipelineEventReplayGovernanceAlertEvent[] = [];
        for (const item of result.items) {
          const previousStatus = previousStatuses.get(sourceKey(resource.projectId, resource.resourceId, item.outputId));
          counts[item.status] += 1;
          if (previousStatus === item.status || (!previousStatus && item.status === "active")) continue;
          alerts.push({
            eventId: randomUUID(),
            timestamp: now().toISOString(),
            action: item.status === "active" ? "resolved" : previousStatus ? "changed" : "opened",
            projectId: resource.projectId,
            resourceId: resource.resourceId,
            outputId: item.outputId,
            ...(previousStatus ? { previousStatus } : {}),
            status: item.status,
            severity: item.severity,
            blockers: [...item.blockers]
          });
        }
        await options.evidence.stageResourceSweep({
          runId,
          projectId: resource.projectId,
          resourceId: resource.resourceId,
          scanStatus: "completed",
          alerts,
          statuses
        });
        alertsRecorded += alerts.length;
      }
      const run: PipelineEventReplayGovernanceSchedulerRunEvidence = {
        runId,
        startedAt,
        finishedAt: now().toISOString(),
        resourcesScanned,
        scannedResources,
        sourcesScanned,
        alertsRecorded,
        resourceFailures,
        failures,
        summary: counts
      };
      await options.evidence.completeSweep(run);
      return run;
    } catch (error) {
      await options.evidence.abortSweep(runId).catch(() => undefined);
      throw error;
    }
  }

  const loop = createPipelineSchedulerLoop(options, {
    intervalMs, firstRun: "immediate", execute: executeSweep,
    failureLabel: "[pipeline-event-replay-governance-scheduler] sweep failed"
  });
  return {
    start: loop.start,
    stop: loop.stop,
    runOnce: loop.runOnce,
    status: loop.status,
    summary: async () => ({
      scheduler: loop.status(),
      recentRuns: await options.evidence.listRuns(),
      recentAlerts: await options.evidence.listAlerts()
    })
  };
}

async function* iteratePipelineResources(
  projects: PlatformProjectService
): AsyncGenerator<{ projectId: string; resourceId: string }> {
  const projectCursors = new Set<string>();
  let projectCursor: string | null | undefined;
  do {
    const page = await projects.listProjects({
      limit: PAGE_SIZE,
      cursor: projectCursor,
      ...projectServiceAccessElevation(ACTOR, "scan pipeline event replay projects")
    });
    for (const project of page.items) {
      const resourceCursors = new Set<string>();
      let resourceCursor: string | null | undefined;
      do {
        const resourcePage = await projects.listResources(project.projectId, {
          limit: PAGE_SIZE,
          cursor: resourceCursor,
          ...projectServiceAccessElevation(ACTOR, "scan pipeline event replay resources", {
            projectId: project.projectId
          })
        });
        for (const resource of resourcePage.items) {
          if (resource.resourceType === "data-pipeline" && resource.status !== "archived") {
            yield { projectId: resource.projectId, resourceId: resource.resourceId };
          }
        }
        resourceCursor = nextPaginationCursor(resourcePage.page.nextCursor, resourceCursors, "pipeline resource");
      } while (resourceCursor);
    }
    projectCursor = nextPaginationCursor(page.page.nextCursor, projectCursors, "project");
  } while (projectCursor);
}

function nextPaginationCursor(
  nextCursor: string | null | undefined,
  seen: Set<string>,
  subject: string
): string | undefined {
  if (!nextCursor) return undefined;
  if (seen.has(nextCursor)) throw new Error(`${subject} pagination cursor did not advance`);
  seen.add(nextCursor);
  return nextCursor;
}

function emptyStatusCounts(): Record<PipelineEventReplaySourceGovernanceStatus, number> {
  return { active: 0, expiring: 0, expired: 0, revoked: 0, invalid: 0 };
}

function sourceKey(projectId: string, resourceId: string, outputId: string): string {
  return `${projectId}\u0000${resourceId}\u0000${outputId}`;
}

function statusMap(records: PipelineEventReplayGovernanceStatusRecord[]): Map<string, PipelineEventReplaySourceGovernanceStatus> {
  return new Map(records.map((record) => [sourceKey(record.projectId, record.resourceId, record.outputId), record.status]));
}


function boundedInterval(value: unknown): number {
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return DEFAULT_INTERVAL_MS;
  return Math.max(MIN_INTERVAL_MS, Math.min(Math.floor(numeric), MAX_INTERVAL_MS));
}
