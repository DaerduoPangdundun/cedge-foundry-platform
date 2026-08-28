import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PipelineEventReplaySourceGovernanceStatus } from "#shared/pipeline";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import { createPipelineEventReplayGovernanceScheduler } from "./event_replay_governance_scheduler.js";
import type {
  PipelineEventReplayGovernancePersistence,
  PipelineEventReplayGovernanceResourceSweepRecord,
  PipelineEventReplayGovernanceStatusRecord
} from "./event_replay_governance_persistence.js";
import type {
  PipelineEventReplayGovernanceAlertEvent,
  PipelineEventReplayGovernanceSchedulerRunEvidence
} from "./event_replay_governance_scheduler.js";

describe("pipeline event replay governance scheduler", () => {
  it("persists deduplicated source transitions and run evidence", async () => {
    let sourceStatus: PipelineEventReplaySourceGovernanceStatus = "active";
    const evidence = memoryEvidence();
      const scheduler = createPipelineEventReplayGovernanceScheduler({
        projects: projectService(),
        pipeline: {
          eventReplaySourceGovernance: async (filters = {}) => governance(sourceStatus, filters.projectId!, filters.resourceId!)
        },
        evidence,
        now: () => new Date("2026-07-21T12:00:00.000Z")
      });

      const activeRun = await scheduler.runOnce();
      assert.equal("alertsRecorded" in activeRun && activeRun.alertsRecorded, 0);

      sourceStatus = "expired";
      const expiredRun = await scheduler.runOnce();
      assert.equal("alertsRecorded" in expiredRun && expiredRun.alertsRecorded, 1);

      const duplicateRun = await scheduler.runOnce();
      assert.equal("alertsRecorded" in duplicateRun && duplicateRun.alertsRecorded, 0);

      sourceStatus = "active";
      const resolvedRun = await scheduler.runOnce();
      assert.equal("alertsRecorded" in resolvedRun && resolvedRun.alertsRecorded, 1);

      const summary = await scheduler.summary();
      assert.equal(summary.scheduler.completedTicks, 4);
      assert.equal(summary.recentRuns.length, 4);
      assert.deepEqual(summary.recentAlerts.map((event) => [event.action, event.previousStatus, event.status]), [
        ["resolved", "expired", "active"],
        ["changed", "active", "expired"]
      ]);
  });

  it("isolates a failed resource and keeps successful scan evidence", async () => {
    const evidence = memoryEvidence([{
      projectId: "project-one",
      resourceId: "pipeline-two",
      outputId: "events",
      status: "expired"
    }]);
      const scheduler = createPipelineEventReplayGovernanceScheduler({
        projects: projectService(["pipeline-one", "pipeline-two"]),
        pipeline: {
          eventReplaySourceGovernance: async (filters = {}) => {
            if (filters.resourceId === "pipeline-two") throw new Error("workspace unavailable");
            return governance("expiring", filters.projectId!, filters.resourceId!);
          }
        },
        evidence
      });
      const result = await scheduler.runOnce();
      assert.equal("resourcesScanned" in result && result.resourcesScanned, 2);
      assert.deepEqual("scannedResources" in result && result.scannedResources, [
        { projectId: "project-one", resourceId: "pipeline-one" },
        { projectId: "project-one", resourceId: "pipeline-two" }
      ]);
      assert.equal("sourcesScanned" in result && result.sourcesScanned, 1);
      assert.equal("failures" in result && result.failures[0]?.resourceId, "pipeline-two");
      assert.equal(scheduler.status().failedTicks, 0);
      assert.deepEqual((await evidence.loadStatuses([{
        projectId: "project-one",
        resourceId: "pipeline-two",
        outputId: "events",
        status: "active"
      }]))[0], {
        projectId: "project-one",
        resourceId: "pipeline-two",
        outputId: "events",
        status: "expired"
      });
  });

  it("skips the sweep when another instance owns the database lease", async () => {
    const scheduler = createPipelineEventReplayGovernanceScheduler({
      projects: projectService(),
      pipeline: { eventReplaySourceGovernance: async () => { throw new Error("must not scan"); } },
      evidence: memoryEvidence(),
      runExclusive: async () => {
        throw Object.assign(new Error("locked"), { code: "PERSISTENCE_ADVISORY_LOCK_TIMEOUT" });
      }
    });

    assert.deepEqual(await scheduler.runOnce(), {
      status: "skipped",
      reason: "lease_unavailable",
      startedAt: (scheduler.status().lastStartedAt)
    });
    assert.equal(scheduler.status().skippedTicks, 1);
    assert.equal(scheduler.status().failedTicks, 0);
  });

  it("fails closed when project pagination stops advancing", async () => {
    const projects = projectService();
    projects.listProjects = async () => ({
      ...(await projectService().listProjects({} as never)),
      page: { limit: 100, nextCursor: "stalled-project-cursor" }
    });
    const scheduler = createPipelineEventReplayGovernanceScheduler({
      projects,
      pipeline: { eventReplaySourceGovernance: async () => governance("active", "project-one", "pipeline-one") },
      evidence: memoryEvidence()
    });

    await assert.rejects(scheduler.runOnce(), /project pagination cursor did not advance/);
    assert.equal(scheduler.status().failedTicks, 1);
  });

  it("fails closed when resource pagination stops advancing", async () => {
    const projects = projectService();
    projects.listResources = async (...args) => ({
      ...(await projectService().listResources(...args)),
      page: { limit: 100, nextCursor: "stalled-resource-cursor" }
    });
    const scheduler = createPipelineEventReplayGovernanceScheduler({
      projects,
      pipeline: { eventReplaySourceGovernance: async () => governance("active", "project-one", "pipeline-one") },
      evidence: memoryEvidence()
    });

    await assert.rejects(scheduler.runOnce(), /pipeline resource pagination cursor did not advance/);
    assert.equal(scheduler.status().failedTicks, 1);
  });
});

function memoryEvidence(initialStatuses: PipelineEventReplayGovernanceStatusRecord[] = []): PipelineEventReplayGovernancePersistence {
  let statuses = initialStatuses.map((status) => ({ ...status }));
  const alerts: PipelineEventReplayGovernanceAlertEvent[] = [];
  const runs: PipelineEventReplayGovernanceSchedulerRunEvidence[] = [];
  const stages = new Map<string, Map<string, PipelineEventReplayGovernanceResourceSweepRecord>>();
  const resourceKey = (projectId: string, resourceId: string) => `${projectId}\u0000${resourceId}`;
  const statusKey = (status: PipelineEventReplayGovernanceStatusRecord) =>
    `${status.projectId}\u0000${status.resourceId}\u0000${status.outputId}`;
  return {
    beginSweep: async (runId) => { stages.set(runId, new Map()); },
    loadStatuses: async (records) => {
      const requested = new Set(records.map(statusKey));
      return statuses.filter((status) => requested.has(statusKey(status))).map((status) => ({ ...status }));
    },
    stageResourceSweep: async (record) => {
      const stage = stages.get(record.runId);
      if (!stage) throw new Error("sweep not staged");
      stage.set(resourceKey(record.projectId, record.resourceId), record);
    },
    completeSweep: async (run) => {
      const stage = stages.get(run.runId);
      if (!stage) throw new Error("sweep not staged");
      statuses = statuses.filter((status) =>
        stage.get(resourceKey(status.projectId, status.resourceId))?.scanStatus === "failed");
      for (const resource of stage.values()) {
        if (resource.scanStatus === "completed") statuses.push(...resource.statuses.map((status) => ({ ...status })));
        alerts.unshift(...resource.alerts.slice().reverse());
      }
      runs.unshift(run);
      stages.delete(run.runId);
    },
    abortSweep: async (runId) => { stages.delete(runId); },
    listAlerts: async (limit = 50) => alerts.slice(0, limit),
    listRuns: async (limit = 20) => runs.slice(0, limit)
  };
}

function projectService(resourceIds = ["pipeline-one"]): PlatformProjectService {
  return {
    listProjects: async () => ({
      ok: true,
      kind: "platform_projects",
      generatedAt: "2026-07-21T12:00:00.000Z",
      total: 1,
      items: [{
        projectId: "project-one",
        name: "Project One",
        description: "",
        status: "active" as const,
        createdAt: "2026-07-21T00:00:00.000Z",
        createdBy: "test",
        updatedAt: "2026-07-21T00:00:00.000Z",
        updatedBy: "test",
        tags: [],
        members: []
      }],
      page: { limit: 100, nextCursor: null }}),
    listResources: async () => ({
      ok: true,
      kind: "platform_project_resources",
      generatedAt: "2026-07-21T12:00:00.000Z",
      total: resourceIds.length,
      items: resourceIds.map((resourceId) => ({
        resourceId,
        projectId: "project-one",
        name: resourceId,
        kind: "data" as const,
        resourceType: "data-pipeline",
        status: "active" as const,
        icon: "diagram-tree",
        createdAt: "2026-07-21T00:00:00.000Z",
        createdBy: "test",
        updatedAt: "2026-07-21T00:00:00.000Z",
        updatedBy: "test",
        tags: []
      })),
      page: { limit: 100, nextCursor: null }})
  } as unknown as PlatformProjectService;
}

function governance(status: PipelineEventReplaySourceGovernanceStatus, projectId: string, resourceId: string) {
  return {
    ok: true as const,
    kind: "pipeline_event_replay_source_governance" as const,
    generatedAt: "2026-07-21T12:00:00.000Z",
    projectBinding: { projectId, resourceId, resourceType: "data-pipeline" as const },
    items: [{
      outputId: "events",
      outputName: "Events",
      status,
      severity: status === "active" ? "info" as const : status === "expiring" ? "warning" as const : "critical" as const,
      evaluatedAt: "2026-07-21T12:00:00.000Z",
      licenceValidUntil: "2026-07-22T12:00:00.000Z",
      approvalConsumption: "consumed" as const,
      blockers: status === "active" ? [] : [`licence_${status}`]
    }],
    summary: {
      total: 1,
      active: status === "active" ? 1 : 0,
      expiring: status === "expiring" ? 1 : 0,
      expired: status === "expired" ? 1 : 0,
      revoked: status === "revoked" ? 1 : 0,
      invalid: status === "invalid" ? 1 : 0,
      unconsumedApprovals: 0
    }
  };
}
