import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformAgentJobExecutionResponse } from "#shared/agents";
import {
  createPlatformAgentJobScheduler,
  createPlatformAgentPersistenceJobSchedulerFairnessStore,
  platformAgentJobSchedulerDiagnostics,
  platformAgentJobSchedulerPerformance,
  type PlatformAgentJobSchedulerTimer
} from "./platform_agent_job_scheduler.js";
import type {
  PlatformAgentJobClaimFilters,
  PlatformAgentStudioService
} from "./platform_agent_contract.js";
import type {
  PlatformAgentJobSchedulerFairnessStateRecord,
  PlatformAgentPersistence
} from "./platform_agent_persistence.js";

describe("platform agent job scheduler", () => {
  it("classifies empty scheduler drain diagnostics as idle", () => {
    assert.deepEqual(platformAgentJobSchedulerDiagnostics(schedulerSummary({
      idle: true
    })), {
      status: "idle",
      reasons: ["idle"],
      runtimeContinuations: 0,
      dynamicSubplanJobs: 0,
      dynamicSubplanBacklog: false,
      expiredDynamicNodeLeases: 0,
      payloadMissingDynamicNodes: 0,
      claimedDynamicNodeWorkItems: 0
    });
  });

  it("classifies processed jobs without runtime backlog as active", () => {
    assert.deepEqual(platformAgentJobSchedulerDiagnostics(schedulerSummary({
      attempted: 2,
      completed: 2
    })), {
      status: "active",
      reasons: ["processed_jobs"],
      runtimeContinuations: 0,
      dynamicSubplanJobs: 0,
      dynamicSubplanBacklog: false,
      expiredDynamicNodeLeases: 0,
      payloadMissingDynamicNodes: 0,
      claimedDynamicNodeWorkItems: 0
    });
  });

  it("classifies payload-missing dynamic work as warning", () => {
    assert.deepEqual(platformAgentJobSchedulerDiagnostics(schedulerSummary({
      attempted: 1,
      runtimeDynamicSubplans: {
        ...emptyRuntimeDynamicSubplans(),
        jobs: 1,
        queueItems: 2,
        payloadMissingQueueItems: 1
      }
    })), {
      status: "warning",
      reasons: [
        "runtime_dynamic_subplan_backlog",
        "payload_missing_dynamic_nodes"
      ],
      runtimeContinuations: 0,
      dynamicSubplanJobs: 1,
      dynamicSubplanBacklog: true,
      expiredDynamicNodeLeases: 0,
      payloadMissingDynamicNodes: 1,
      claimedDynamicNodeWorkItems: 0
    });
  });

  it("prioritizes expired dynamic-node leases over other scheduler diagnostics", () => {
    assert.deepEqual(platformAgentJobSchedulerDiagnostics(schedulerSummary({
      attempted: 1,
      runtimeContinuations: 1,
      runtimeDynamicSubplans: {
        ...emptyRuntimeDynamicSubplans(),
        jobs: 1,
        queueItems: 3,
        claimedWorkItems: 2,
        expiredRunningQueueItems: 1,
        payloadMissingQueueItems: 1
      }
    })), {
      status: "critical",
      reasons: [
        "runtime_continuations",
        "runtime_dynamic_subplan_backlog",
        "claimed_dynamic_node_work",
        "expired_dynamic_node_leases",
        "payload_missing_dynamic_nodes"
      ],
      runtimeContinuations: 1,
      dynamicSubplanJobs: 1,
      dynamicSubplanBacklog: true,
      expiredDynamicNodeLeases: 1,
      payloadMissingDynamicNodes: 1,
      claimedDynamicNodeWorkItems: 2
    });
  });

  it("derives scheduler drain performance without changing the durable summary", () => {
    assert.deepEqual(platformAgentJobSchedulerPerformance(schedulerSummary({
      attempted: 5,
      runtimeDynamicSubplans: {
        ...emptyRuntimeDynamicSubplans(),
        claimedWorkItems: 12,
        standaloneExecutedWorkItems: 3
      },
      idle: false
    }), 250, 5, 3), {
      durationMs: 250,
      attemptedPerSecond: 20,
      dynamicNodeWorkItemsPerSecond: 60,
      maxJobsPerTick: 5,
      maxConcurrency: 3,
      saturatedTick: true
    });
  });

  it("drains jobs until idle or the per-tick cap is reached", async () => {
    const calls: Array<{ workerId: string; leaseMs: number }> = [];
    const scheduler = createPlatformAgentJobScheduler({
      agents: agentService(async (workerId, leaseMs) => {
        calls.push({ workerId, leaseMs });
        return calls.length === 1
          ? execution("completed", workerId)
          : execution("idle", workerId);
      }),
      workerId: "worker-a",
      leaseMs: 45000,
      maxJobsPerTick: 10
    });

    const result = await scheduler.runOnce();

    assert.equal(result.status, "completed");
    assert.deepEqual(result.summary, {
      attempted: 1,
      completed: 1,
      failed: 0,
      requeued: 0,
      canceled: 0,
      runtimeContinuations: 0,
      runtimeContinuationDispatches: emptyRuntimeContinuationDispatches(),
      runtimeContinuationWorkItems: emptyRuntimeContinuationWorkItems(),
      runtimeDynamicSubplans: emptyRuntimeDynamicSubplans(),
      idle: true
    });
    assert.equal(result.executions.length, 2);
    assert.deepEqual(calls, [
      { workerId: "worker-a", leaseMs: 45000 },
      { workerId: "worker-a", leaseMs: 45000 }
    ]);
  });

  it("records last drain performance in scheduler status", async () => {
    const times = [1000, 1250];
    const scheduler = createPlatformAgentJobScheduler({
      agents: agentService(async (workerId) => execution("completed", workerId)),
      workerId: "worker-a",
      maxJobsPerTick: 2,
      maxConcurrency: 2,
      nowMs: () => times.shift() ?? 1250
    });

    const result = await scheduler.runOnce();

    assert.equal(result.status, "completed");
    assert.deepEqual(result.performance, {
      durationMs: 250,
      attemptedPerSecond: 8,
      dynamicNodeWorkItemsPerSecond: 0,
      maxJobsPerTick: 2,
      maxConcurrency: 2,
      saturatedTick: true
    });
    assert.deepEqual(scheduler.status().lastPerformance, result.performance);
  });

  it("enqueues due harness suite schedules before draining jobs", async () => {
    const calls: string[] = [];
    const scheduler = createPlatformAgentJobScheduler({
      agents: {
        ...agentService(async (workerId, _leaseMs, filters) => {
          calls.push("execute");
          assert.deepEqual(filters, {
            ...schedulerProjectAccessExpectation(),
            organizationId: "org-one",
            spaceId: "space-one",
            projectId: "project-one",
            preferRuntimeContinuations: true,
            preferRuntimeDynamicSubplans: true
          });
          return execution("idle", workerId);
        }),
        enqueueDueHarnessSuiteJobs: async (limit, now, filters, options) => {
          calls.push("schedule");
          assert.equal(limit, 5);
          assert.equal(Number.isFinite(Date.parse(now ?? "")), true);
          assert.deepEqual(filters, {
            ...schedulerProjectAccessExpectation(),
            organizationId: "org-one",
            spaceId: "space-one",
            projectId: "project-one"
          });
          assert.deepEqual(options, { workerId: "worker-a", leaseMs: 30000 });
          return {
            ok: true,
            kind: "agent_harness_suite_schedule_run",
            generatedAt: "2026-06-15T00:00:00.000Z",
            total: 0,
            jobs: []
          };
        }
      },
      workerId: "worker-a",
      filters: {
        organizationId: "org-one",
        spaceId: "space-one",
        projectId: "project-one"
      },
      maxJobsPerTick: 5
    });

    const result = await scheduler.runOnce();

    assert.equal(result.status, "completed");
    assert.equal(result.scheduled?.kind, "agent_harness_suite_schedule_run");
    assert.deepEqual(calls, ["schedule", "execute"]);
  });

  it("requests runtime continuation and dynamic subplan preference from job claims by default", async () => {
    const claimFilters: Array<PlatformAgentJobClaimFilters | undefined> = [];
    const scheduler = createPlatformAgentJobScheduler({
      agents: agentService(async (workerId, _leaseMs, filters) => {
        claimFilters.push(filters);
        return execution("idle", workerId);
      }),
      workerId: "worker-a",
      maxJobsPerTick: 1
    });

    await scheduler.runOnce();

    assert.equal(claimFilters[0]?.preferRuntimeContinuations, true);
    assert.equal(claimFilters[0]?.preferRuntimeDynamicSubplans, true);
    assert.equal(scheduler.status().preferRuntimeContinuations, true);
    assert.equal(scheduler.status().preferRuntimeDynamicSubplans, true);
  });

  it("can disable runtime continuation claim preference", async () => {
    const claimFilters: Array<PlatformAgentJobClaimFilters | undefined> = [];
    const scheduler = createPlatformAgentJobScheduler({
      agents: agentService(async (workerId, _leaseMs, filters) => {
        claimFilters.push(filters);
        return execution("idle", workerId);
      }),
      workerId: "worker-a",
      maxJobsPerTick: 1,
      preferRuntimeContinuations: false
    });

    await scheduler.runOnce();

    assert.deepEqual(claimFilters[0], {
      ...schedulerProjectAccessExpectation(),
      preferRuntimeDynamicSubplans: true
    });
    assert.equal(scheduler.status().preferRuntimeContinuations, false);
    assert.equal(scheduler.status().preferRuntimeDynamicSubplans, true);
  });

  it("can disable runtime dynamic subplan claim preference independently", async () => {
    const claimFilters: Array<PlatformAgentJobClaimFilters | undefined> = [];
    const scheduler = createPlatformAgentJobScheduler({
      agents: agentService(async (workerId, _leaseMs, filters) => {
        claimFilters.push(filters);
        return execution("idle", workerId);
      }),
      workerId: "worker-a",
      maxJobsPerTick: 1,
      preferRuntimeContinuations: false,
      preferRuntimeDynamicSubplans: false,
      filters: { projectId: "project-one" }
    });

    await scheduler.runOnce();

    assert.deepEqual(claimFilters[0], {
      ...schedulerProjectAccessExpectation(),
      projectId: "project-one"
    });
    assert.equal(scheduler.status().preferRuntimeContinuations, false);
    assert.equal(scheduler.status().preferRuntimeDynamicSubplans, false);
  });

  it("summarizes consumed runtime continuations for scheduler diagnostics", async () => {
    const scheduler = createPlatformAgentJobScheduler({
      agents: agentService(async (workerId) => execution("completed", workerId, {
        progress: {
          stage: "completed",
          message: "Continuation completed.",
          updatedAt: "2026-06-15T00:00:01.000Z",
          totalSteps: 1,
          completedSteps: 1,
          failedSteps: 0,
          steps: [],
          events: [{
            eventId: "evt-runtime-continuation-model-turn",
            createdAt: "2026-06-15T00:00:01.000Z",
            stage: "running",
            message: "Selected dynamic runtime continuation dispatch: model_turn turn 2.",
            metadata: {
              kind: "model_turn",
              nodeId: "agent-plan:model:turn:2",
              turn: 2
            }
          }],
          contextCompaction: {
            version: 1,
            status: "consumed",
            updatedAt: "2026-06-15T00:00:01.000Z",
            consumedAt: "2026-06-15T00:00:01.000Z",
            consumedByAttempt: 2,
            consumedWorkItems: [{
              kind: "model_turn",
              nodeId: "agent-plan:model:turn:2",
              turn: 2,
              source: "dispatch"
            }],
            sourceEventCount: 8,
            retainedEventCount: 2,
            budget: {
              maxEvents: 10,
              maxEvidenceRefs: 5
            }
          }
        }
      })),
      workerId: "worker-a",
      maxJobsPerTick: 1
    });

    const result = await scheduler.runOnce();

    assert.equal(result.status, "completed");
    assert.equal(result.summary.runtimeContinuations, 1);
    assert.deepEqual(result.summary.runtimeContinuationDispatches, {
      modelTurn: 1,
      toolBatch: 0,
      toolCall: 0,
      none: 0,
      unknown: 0
    });
    assert.deepEqual(result.summary.runtimeContinuationWorkItems, {
      modelTurn: 1,
      toolBatch: 0,
      toolCall: 0
    });
    assert.equal(scheduler.status().lastSummary?.runtimeContinuations, 1);
    assert.equal(scheduler.status().lastSummary?.runtimeContinuationDispatches.modelTurn, 1);
    assert.equal(scheduler.status().lastSummary?.runtimeContinuationWorkItems.modelTurn, 1);
  });

  it("summarizes durable runtime dynamic subplans for scheduler diagnostics", async () => {
    const scheduler = createPlatformAgentJobScheduler({
      agents: agentService(async (workerId) => execution("completed", workerId, {
        progress: runtimeDynamicSubplanProgress()
      })),
      workerId: "worker-a",
      maxJobsPerTick: 1
    });

    const result = await scheduler.runOnce();

    assert.equal(result.status, "completed");
    assert.deepEqual(result.summary.runtimeDynamicSubplans, {
      jobs: 1,
      dynamicNodes: 3,
      modelTurnNodes: 1,
      toolBatchNodes: 1,
      toolCallNodes: 1,
      executableCandidates: 0,
      executableWorkItems: 0,
      latestClaims: 1,
      claimedNodes: 1,
      claimedWorkItems: 1,
      claimedModelTurnWorkItems: 0,
      claimedToolBatchWorkItems: 1,
      claimedToolCallWorkItems: 0,
      queueItems: 1,
      executableQueueItems: 0,
      standaloneEligibleQueueItems: 0,
      expiredRunningQueueItems: 0,
      payloadMissingQueueItems: 1,
      standaloneExecutedWorkItems: 1,
      standaloneExecutedToolBatchWorkItems: 1,
      standaloneExecutedToolCallWorkItems: 0,
      claimedQueueItems: 0,
      runnableNodes: 1,
      runningNodes: 0,
      completedNodes: 2,
      failedNodes: 0,
      latestMerges: 1
    });
    assert.equal(scheduler.status().lastSummary?.runtimeDynamicSubplans.toolCallNodes, 1);
    assert.equal(scheduler.status().lastSummary?.runtimeDynamicSubplans.latestClaims, 1);
    assert.equal(scheduler.status().lastSummary?.runtimeDynamicSubplans.claimedToolBatchWorkItems, 1);
  });

  it("summarizes expired runtime dynamic node queue leases for scheduler diagnostics", async () => {
    const progress = runtimeDynamicSubplanProgress();
    const expiredProgress = {
      ...progress,
      events: progress.events?.map((event) => event.metadata?.kind === "runtime_dynamic_subplan_claim"
        ? {
            ...event,
            metadata: {
              ...event.metadata,
              leaseUntil: "2000-01-01T00:00:00.000Z"
            }
          }
        : event),
      plan: progress.plan
        ? {
            ...progress.plan,
            nodes: progress.plan.nodes.map((node) => node.nodeId === "agent-plan:tools:turn:1"
              ? {
                  ...node,
                  status: "running" as const,
                  lease: {
                    workerId: "worker-a",
                    leaseToken: "expired-lease",
                    claimedAt: "2000-01-01T00:00:00.000Z",
                    leaseUntil: "2000-01-01T00:00:00.000Z"
                  }
                }
              : node),
            readiness: {
              readyNodeIds: [],
              waitingNodeIds: [],
              blockedNodeIds: [],
              runningNodeIds: ["agent-plan:tools:turn:1"],
              completedNodeIds: ["agent-plan:model:turn:1"],
              failedNodeIds: [],
              canceledNodeIds: []
            },
            scheduling: {
              runnableNodeIds: [],
              deferredReadyNodeIds: [],
              runningNodeIds: ["agent-plan:tools:turn:1"],
              availableSlots: 0,
              maxParallelNodes: 1,
              concurrencySaturated: true
            }
          }
        : progress.plan
    };
    const scheduler = createPlatformAgentJobScheduler({
      agents: agentService(async (workerId) => execution("failed", workerId, {
        progress: expiredProgress
      })),
      workerId: "worker-a",
      maxJobsPerTick: 1
    });

    const result = await scheduler.runOnce();

    assert.equal(result.status, "completed");
    assert.equal(result.summary.runtimeDynamicSubplans.queueItems, 1);
    assert.equal(result.summary.runtimeDynamicSubplans.claimedQueueItems, 1);
    assert.equal(result.summary.runtimeDynamicSubplans.expiredRunningQueueItems, 1);
    assert.equal(result.summary.runtimeDynamicSubplans.runningNodes, 1);
    assert.equal(scheduler.status().lastSummary?.runtimeDynamicSubplans.expiredRunningQueueItems, 1);
    assert.deepEqual(scheduler.status().lastDiagnostics, {
      status: "critical",
      reasons: [
        "runtime_dynamic_subplan_backlog",
        "claimed_dynamic_node_work",
        "expired_dynamic_node_leases"
      ],
      runtimeContinuations: 0,
      dynamicSubplanJobs: 1,
      dynamicSubplanBacklog: true,
      expiredDynamicNodeLeases: 1,
      payloadMissingDynamicNodes: 0,
      claimedDynamicNodeWorkItems: 1
    });
  });


  it("runs bounded concurrent worker slots within one tick", async () => {
    const calls: string[] = [];
    const gates: Array<{ promise: Promise<void>; resolve: (value: void) => void }> = [];
    const scheduler = createPlatformAgentJobScheduler({
      agents: agentService(async (workerId) => {
        calls.push(workerId);
        if (calls.length <= 2) {
          const gate = deferred<void>();
          gates.push(gate);
          await gate.promise;
        }
        return execution("completed", workerId);
      }),
      workerId: "worker-a",
      maxJobsPerTick: 4,
      maxConcurrency: 2
    });

    const resultPromise = scheduler.runOnce();
    await nextTick();

    assert.deepEqual(calls, ["worker-a:1", "worker-a:2"]);
    assert.equal(gates.length, 2);

    gates.forEach((gate) => gate.resolve(undefined));
    const result = await resultPromise;

    assert.equal(result.status, "completed");
    assert.deepEqual(calls, ["worker-a:1", "worker-a:2", "worker-a:1", "worker-a:2"]);
    assert.deepEqual(result.summary, {
      attempted: 4,
      completed: 4,
      failed: 0,
      requeued: 0,
      canceled: 0,
      runtimeContinuations: 0,
      runtimeContinuationDispatches: emptyRuntimeContinuationDispatches(),
      runtimeContinuationWorkItems: emptyRuntimeContinuationWorkItems(),
      runtimeDynamicSubplans: emptyRuntimeDynamicSubplans(),
      idle: false
    });
    assert.equal(scheduler.status().maxConcurrency, 2);
  });

  it("aggregates continuation and dynamic-subplan diagnostics across concurrent worker slots", async () => {
    const calls: string[] = [];
    const scheduler = createPlatformAgentJobScheduler({
      agents: agentService(async (workerId) => {
        calls.push(workerId);
        if (workerId === "worker-a:1") {
          return execution("completed", workerId, {
            progress: runtimeContinuationProgress()
          });
        }
        if (workerId === "worker-a:2") {
          return execution("completed", workerId, {
            progress: runtimeDynamicSubplanProgress()
          });
        }
        return execution("idle", workerId);
      }),
      workerId: "worker-a",
      maxJobsPerTick: 2,
      maxConcurrency: 2
    });

    const result = await scheduler.runOnce();

    assert.equal(result.status, "completed");
    assert.deepEqual(calls, ["worker-a:1", "worker-a:2"]);
    assert.equal(result.summary.attempted, 2);
    assert.equal(result.summary.completed, 2);
    assert.equal(result.summary.runtimeContinuations, 1);
    assert.deepEqual(result.summary.runtimeContinuationDispatches, {
      modelTurn: 1,
      toolBatch: 0,
      toolCall: 0,
      none: 0,
      unknown: 0
    });
    assert.deepEqual(result.summary.runtimeContinuationWorkItems, {
      modelTurn: 1,
      toolBatch: 0,
      toolCall: 0
    });
    assert.equal(result.summary.runtimeDynamicSubplans.jobs, 1);
    assert.equal(result.summary.runtimeDynamicSubplans.dynamicNodes, 3);
    assert.equal(result.summary.runtimeDynamicSubplans.latestClaims, 1);
    assert.equal(result.summary.runtimeDynamicSubplans.claimedToolBatchWorkItems, 1);
    assert.equal(scheduler.status().lastSummary?.runtimeContinuations, 1);
    assert.equal(scheduler.status().lastSummary?.runtimeDynamicSubplans.jobs, 1);
    assert.deepEqual(scheduler.status().lastDiagnostics, {
      status: "warning",
      reasons: [
        "runtime_continuations",
        "runtime_dynamic_subplan_backlog",
        "claimed_dynamic_node_work",
        "payload_missing_dynamic_nodes"
      ],
      runtimeContinuations: 1,
      dynamicSubplanJobs: 1,
      dynamicSubplanBacklog: true,
      expiredDynamicNodeLeases: 0,
      payloadMissingDynamicNodes: 1,
      claimedDynamicNodeWorkItems: 1
    });
  });

  it("prefers unseen projects within a tick and falls back when only seen projects remain", async () => {
    const queuedProjectIds = ["project-a", "project-a", "project-b", "project-a"];
    const excludeFilters: Array<string[] | undefined> = [];
    const scheduler = createPlatformAgentJobScheduler({
      agents: agentService(async (workerId, _leaseMs, filters) => {
        excludeFilters.push(filters?.excludeProjectIds);
        const excluded = new Set(filters?.excludeProjectIds ?? []);
        const index = queuedProjectIds.findIndex((projectId) => !excluded.has(projectId));
        if (index < 0) {
          return execution("idle", workerId);
        }
        const [projectId] = queuedProjectIds.splice(index, 1);
        return executionForProject("completed", workerId, projectId ?? "project-missing");
      }),
      workerId: "worker-a",
      maxJobsPerTick: 3,
      maxConcurrency: 1
    });

    const result = await scheduler.runOnce();

    assert.equal(result.status, "completed");
    assert.deepEqual(result.summary, {
      attempted: 3,
      completed: 3,
      failed: 0,
      requeued: 0,
      canceled: 0,
      runtimeContinuations: 0,
      runtimeContinuationDispatches: emptyRuntimeContinuationDispatches(),
      runtimeContinuationWorkItems: emptyRuntimeContinuationWorkItems(),
      runtimeDynamicSubplans: emptyRuntimeDynamicSubplans(),
      idle: false
    });
    assert.deepEqual(
      result.executions.map((execution) => execution.job?.projectId),
      ["project-a", "project-b", "project-a"]
    );
    assert.deepEqual(excludeFilters, [
      undefined,
      ["project-a"],
      ["project-a", "project-b"],
      undefined
    ]);
    assert.deepEqual(scheduler.status().fairness, {
      strategy: "recent_project_window",
      shared: false,
      historySize: 50,
      recentProjectIds: ["project-b", "project-a"],
      recentProjectCount: 2,
      excludedClaimAttempts: 2,
      fallbackClaimAttempts: 1,
      lastTick: {
        startedWithRecentProjectIds: [],
        finishedWithRecentProjectIds: ["project-b", "project-a"],
        processedProjectIds: ["project-a", "project-b"],
        excludedClaimAttempts: 2,
        fallbackClaimAttempts: 1,
        lastExcludedProjectIds: ["project-a", "project-b"]
      }
    });
  });

  it("remembers recent projects across ticks before falling back", async () => {
    const queuedProjectIds = ["project-a", "project-b", "project-a"];
    const excludeFilters: Array<string[] | undefined> = [];
    const scheduler = createPlatformAgentJobScheduler({
      agents: agentService(async (workerId, _leaseMs, filters) => {
        excludeFilters.push(filters?.excludeProjectIds);
        const excluded = new Set(filters?.excludeProjectIds ?? []);
        const index = queuedProjectIds.findIndex((projectId) => !excluded.has(projectId));
        if (index < 0) {
          return execution("idle", workerId);
        }
        const [projectId] = queuedProjectIds.splice(index, 1);
        return executionForProject("completed", workerId, projectId ?? "project-missing");
      }),
      workerId: "worker-a",
      maxJobsPerTick: 1,
      maxConcurrency: 1
    });

    const first = await scheduler.runOnce();
    const second = await scheduler.runOnce();

    assert.equal(first.status, "completed");
    assert.equal(second.status, "completed");
    assert.deepEqual(
      [...first.executions, ...second.executions].map((execution) => execution.job?.projectId),
      ["project-a", "project-b"]
    );
    assert.deepEqual(excludeFilters, [
      undefined,
      ["project-a"]
    ]);
  });

  it("can share recent project fairness across scheduler instances", async () => {
    const queuedProjectIds = ["project-a", "project-b", "project-a"];
    const excludeFilters: Array<string[] | undefined> = [];
    let sharedRecentProjectIds: string[] = [];
    const fairnessStore = {
      async loadRecentProjectIds() {
        return sharedRecentProjectIds;
      },
      async saveRecentProjectIds(projectIds: string[]) {
        sharedRecentProjectIds = [...projectIds];
      }
    };
    const executeNextJob = async (workerId: string, _leaseMs: number, filters?: PlatformAgentJobClaimFilters) => {
      excludeFilters.push(filters?.excludeProjectIds);
      const excluded = new Set(filters?.excludeProjectIds ?? []);
      const index = queuedProjectIds.findIndex((projectId) => !excluded.has(projectId));
      if (index < 0) {
        return execution("idle", workerId);
      }
      const [projectId] = queuedProjectIds.splice(index, 1);
      return executionForProject("completed", workerId, projectId ?? "project-missing");
    };
    const firstScheduler = createPlatformAgentJobScheduler({
      agents: agentService(executeNextJob),
      workerId: "worker-a",
      maxJobsPerTick: 1,
      maxConcurrency: 1,
      fairnessStore
    });
    const secondScheduler = createPlatformAgentJobScheduler({
      agents: agentService(executeNextJob),
      workerId: "worker-b",
      maxJobsPerTick: 1,
      maxConcurrency: 1,
      fairnessStore
    });

    const first = await firstScheduler.runOnce();
    const second = await secondScheduler.runOnce();

    assert.equal(first.status, "completed");
    assert.equal(second.status, "completed");
    assert.deepEqual(
      [...first.executions, ...second.executions].map((execution) => execution.job?.projectId),
      ["project-a", "project-b"]
    );
    assert.deepEqual(excludeFilters, [
      undefined,
      ["project-a"]
    ]);
    assert.deepEqual(sharedRecentProjectIds, ["project-a", "project-b"]);
    assert.deepEqual(secondScheduler.status().fairness, {
      strategy: "recent_project_window",
      shared: true,
      historySize: 50,
      recentProjectIds: ["project-a", "project-b"],
      recentProjectCount: 2,
      excludedClaimAttempts: 1,
      fallbackClaimAttempts: 0,
      lastTick: {
        startedWithRecentProjectIds: ["project-a"],
        finishedWithRecentProjectIds: ["project-a", "project-b"],
        processedProjectIds: ["project-b"],
        excludedClaimAttempts: 1,
        fallbackClaimAttempts: 0,
        lastExcludedProjectIds: ["project-a"]
      }
    });
  });

  it("stores shared fairness history through dedicated agent persistence", async () => {
    const store = memoryAgentFairnessPersistence();
    const fairnessStore = createPlatformAgentPersistenceJobSchedulerFairnessStore(
      store.persistence,
      "agent-scheduler-fairness-test"
    );

    await fairnessStore.saveRecentProjectIds(["project-a", "project-b", "project-a", " "]);
    const loaded = await fairnessStore.loadRecentProjectIds();

    assert.deepEqual(loaded, ["project-b", "project-a"]);
    assert.equal(store.records.length, 1);
    assert.equal(
      store.records[0]?.key,
      "agent-job-scheduler:recent-projects"
    );
  });

  it("runs one drain at a time and skips overlapping manual runs", async () => {
    const pending = deferred<PlatformAgentJobExecutionResponse>();
    let executions = 0;
    const scheduler = createPlatformAgentJobScheduler({
      agents: agentService(async (workerId) => {
        executions += 1;
        return pending.promise.then(() => execution("idle", workerId));
      }),
      workerId: "worker-a"
    });

    const first = scheduler.runOnce();
    const second = await scheduler.runOnce();

    assert.equal(second.status, "skipped");
    assert.equal(second.reason, "already_running");
    assert.equal(scheduler.status().running, true);
    assert.equal(scheduler.status().ticks, 1);
    assert.equal(scheduler.status().skippedTicks, 1);

    pending.resolve(execution("idle", "worker-a"));
    const firstResult = await first;

    assert.equal(firstResult.status, "completed");
    assert.equal(executions, 1);
    assert.equal(scheduler.status().running, false);
    assert.equal(scheduler.status().lastError, undefined);
  });

  it("starts, unrefs, and stops the scheduled timer", () => {
    const timers: FakeTimer[] = [];
    const cleared: FakeTimer[] = [];
    const scheduler = createPlatformAgentJobScheduler({
      agents: agentService(async (workerId) => execution("idle", workerId)),
      workerId: "worker-a",
      intervalMs: 2500,
      setTimer: (callback, ms) => {
        const timer: FakeTimer = {
          callback,
          ms,
          unrefCalls: 0,
          unref() {
            this.unrefCalls += 1;
          }
        };
        timers.push(timer);
        return timer;
      },
      clearTimer: (timer) => {
        cleared.push(timer as FakeTimer);
      }
    });

    scheduler.start();
    scheduler.start();

    assert.equal(timers.length, 1);
    assert.equal(timers[0]?.ms, 2500);
    assert.equal(timers[0]?.unrefCalls, 1);
    assert.equal(scheduler.status().started, true);

    scheduler.stop();
    scheduler.stop();

    assert.equal(cleared.length, 1);
    assert.equal(cleared[0], timers[0]);
    assert.equal(scheduler.status().started, false);
  });

  it("continues scheduling after a failed background tick", async () => {
    const timers: FakeTimer[] = [];
    const warnings: string[] = [];
    let calls = 0;
    const scheduler = createPlatformAgentJobScheduler({
      agents: agentService(async (workerId) => {
        calls += 1;
        if (calls === 1) {
          throw new Error("job drain failed");
        }
        return execution("idle", workerId);
      }),
      workerId: "worker-a",
      logger: {
        warn: (message) => {
          warnings.push(String(message));
        }
      },
      setTimer: (callback, ms) => {
        const timer: FakeTimer = { callback, ms, unrefCalls: 0 };
        timers.push(timer);
        return timer;
      }
    });

    scheduler.start();
    timers[0]?.callback();
    await nextTick();

    assert.equal(scheduler.status().failures, 1);
    assert.equal(scheduler.status().lastError, "job drain failed");
    assert.match(warnings[0] ?? "", /job drain failed/);
    assert.equal(timers.length, 2);

    timers[1]?.callback();
    await nextTick();

    assert.equal(scheduler.status().failures, 1);
    assert.equal(scheduler.status().lastError, undefined);
    assert.equal(timers.length, 3);
  });
});

function schedulerProjectAccessExpectation() {
  return {
    actor: "platform-agent-job-scheduler",
    unrestricted: true,
    elevation: {
      kind: "service",
      serviceId: "platform-agent-job-scheduler",
      reason: "resolve governed agent project resources for scheduled jobs",
      scope: { kind: "tenant" }
    }
  } as const;
}

interface FakeTimer extends PlatformAgentJobSchedulerTimer {
  callback: () => void;
  ms: number;
  unrefCalls: number;
}

function agentService(
  executeNextJob: (
    workerId: string,
    leaseMs: number,
    filters?: PlatformAgentJobClaimFilters
  ) => Promise<PlatformAgentJobExecutionResponse>
): PlatformAgentStudioService {
  return {
    executeNextJob
  } as unknown as PlatformAgentStudioService;
}

function executionForProject(
  status: PlatformAgentJobExecutionResponse["status"],
  workerId: string,
  projectId: string
): PlatformAgentJobExecutionResponse {
  return {
    ...execution(status, workerId),
    job: {
      projectId
    } as NonNullable<PlatformAgentJobExecutionResponse["job"]>
  };
}

function execution(
  status: PlatformAgentJobExecutionResponse["status"],
  workerId: string,
  job?: Partial<NonNullable<PlatformAgentJobExecutionResponse["job"]>>
): PlatformAgentJobExecutionResponse {
  return {
    ok: true,
    kind: "agent_job_execution",
    generatedAt: "2026-06-15T00:00:00.000Z",
    workerId,
    status,
    job: job ? job as NonNullable<PlatformAgentJobExecutionResponse["job"]> : null
  };
}

function emptyRuntimeContinuationDispatches() {
  return {
    modelTurn: 0,
    toolBatch: 0,
    toolCall: 0,
    none: 0,
    unknown: 0
  };
}

function emptyRuntimeContinuationWorkItems() {
  return {
    modelTurn: 0,
    toolBatch: 0,
    toolCall: 0
  };
}

function emptyRuntimeDynamicSubplans() {
  return {
    jobs: 0,
    dynamicNodes: 0,
    modelTurnNodes: 0,
    toolBatchNodes: 0,
    toolCallNodes: 0,
    executableCandidates: 0,
    executableWorkItems: 0,
    latestClaims: 0,
    claimedNodes: 0,
    claimedWorkItems: 0,
    claimedModelTurnWorkItems: 0,
    claimedToolBatchWorkItems: 0,
    claimedToolCallWorkItems: 0,
    queueItems: 0,
    executableQueueItems: 0,
    standaloneEligibleQueueItems: 0,
    expiredRunningQueueItems: 0,
    payloadMissingQueueItems: 0,
    standaloneExecutedWorkItems: 0,
    standaloneExecutedToolBatchWorkItems: 0,
    standaloneExecutedToolCallWorkItems: 0,
    claimedQueueItems: 0,
    runnableNodes: 0,
    runningNodes: 0,
    completedNodes: 0,
    failedNodes: 0,
    latestMerges: 0
  };
}

function schedulerSummary(
  patch: Partial<ReturnType<typeof baseSchedulerSummary>> = {}
): ReturnType<typeof baseSchedulerSummary> {
  return {
    ...baseSchedulerSummary(),
    ...patch,
    runtimeContinuationDispatches: {
      ...emptyRuntimeContinuationDispatches(),
      ...patch.runtimeContinuationDispatches
    },
    runtimeContinuationWorkItems: {
      ...emptyRuntimeContinuationWorkItems(),
      ...patch.runtimeContinuationWorkItems
    },
    runtimeDynamicSubplans: {
      ...emptyRuntimeDynamicSubplans(),
      ...patch.runtimeDynamicSubplans
    }
  };
}

function baseSchedulerSummary() {
  return {
    attempted: 0,
    completed: 0,
    failed: 0,
    requeued: 0,
    canceled: 0,
    runtimeContinuations: 0,
    runtimeContinuationDispatches: emptyRuntimeContinuationDispatches(),
    runtimeContinuationWorkItems: emptyRuntimeContinuationWorkItems(),
    runtimeDynamicSubplans: emptyRuntimeDynamicSubplans(),
    idle: false
  };
}

function runtimeContinuationProgress(): NonNullable<NonNullable<PlatformAgentJobExecutionResponse["job"]>["progress"]> {
  return {
    stage: "completed",
    message: "Continuation completed.",
    updatedAt: "2026-06-15T00:00:01.000Z",
    totalSteps: 1,
    completedSteps: 1,
    failedSteps: 0,
    steps: [],
    events: [{
      eventId: "evt-runtime-continuation-model-turn",
      createdAt: "2026-06-15T00:00:01.000Z",
      stage: "running",
      message: "Selected dynamic runtime continuation dispatch: model_turn turn 2.",
      metadata: {
        kind: "model_turn",
        nodeId: "agent-plan:model:turn:2",
        turn: 2
      }
    }],
    contextCompaction: {
      version: 1,
      status: "consumed",
      updatedAt: "2026-06-15T00:00:01.000Z",
      consumedAt: "2026-06-15T00:00:01.000Z",
      consumedByAttempt: 2,
      consumedWorkItems: [{
        kind: "model_turn",
        nodeId: "agent-plan:model:turn:2",
        turn: 2,
        source: "dispatch"
      }],
      sourceEventCount: 8,
      retainedEventCount: 2,
      budget: {
        maxEvents: 10,
        maxEvidenceRefs: 5
      }
    }
  };
}

function runtimeDynamicSubplanProgress(): NonNullable<NonNullable<PlatformAgentJobExecutionResponse["job"]>["progress"]> {
  return {
    stage: "completed",
    message: "Dynamic runtime plan completed.",
    updatedAt: "2026-06-15T00:00:01.000Z",
    totalSteps: 1,
    completedSteps: 1,
    failedSteps: 0,
    steps: [],
    events: [{
      eventId: "evt-runtime-subplan",
      createdAt: "2026-06-15T00:00:01.000Z",
      stage: "running",
      message: "Merged runtime dynamic DAG subplan into durable job plan.",
      metadata: {
        kind: "runtime_dynamic_subplan",
        currentNodeId: "agent-plan:tools:turn:1",
        runtimeSubplanDynamicNodeIds: [
          "agent-plan:model:turn:1",
          "agent-plan:tools:turn:1"
        ],
        runnableDynamicNodeIds: ["agent-plan:tools:turn:1"],
        readyDynamicNodeIds: ["agent-plan:tools:turn:1"],
        waitingDynamicNodeIds: [],
        blockedDynamicNodeIds: [],
        runningDynamicNodeIds: []
      }
    }, {
      eventId: "evt-runtime-subplan-claim",
      createdAt: "2026-06-15T00:00:02.000Z",
      stage: "running",
      message: "Leased runtime dynamic subplan work item(s).",
      metadata: {
        kind: "runtime_dynamic_subplan_claim",
        workerId: "worker-a",
        leaseToken: "lease-one",
        leaseUntil: "2999-01-01T00:00:00.000Z",
        claimedAt: "2026-06-15T00:00:02.000Z",
        nodeIds: ["agent-plan:tools:turn:1"],
        workItems: [{
          kind: "tool_batch",
          nodeId: "agent-plan:tools:turn:1",
          source: "durable_dynamic_subplan"
        }]
      }
    }, {
      eventId: "evt-runtime-subplan-standalone",
      createdAt: "2026-06-15T00:00:03.000Z",
      stage: "running",
      message: "Executed standalone dynamic subplan tool work items.",
      metadata: {
        kind: "standalone_dynamic_subplan_execution",
        workItems: [{
          kind: "tool_batch",
          nodeId: "agent-plan:tools:turn:1",
          source: "durable_dynamic_subplan"
        }],
        toolBatchWorkItems: 1,
        toolCallWorkItems: 0
      }
    }],
    plan: {
      planId: "agent-run-plan:runtime-dynamic-summary",
      version: 1,
      updatedAt: "2026-06-15T00:00:01.000Z",
      nodes: [{
        nodeId: "agent-plan:model:turn:1",
        kind: "model_turn",
        status: "completed",
        label: "Model turn 1"
      }, {
        nodeId: "agent-plan:tools:turn:1",
        kind: "tool_execution",
        status: "pending",
        label: "Tool batch 1"
      }, {
        nodeId: "agent-plan:tool:agent.query_objects:tool-call-one",
        kind: "tool_execution",
        status: "completed",
        label: "Tool call"
      }],
      edges: [{
        fromNodeId: "agent-plan:model:turn:1",
        toNodeId: "agent-plan:tools:turn:1"
      }],
      readiness: {
        readyNodeIds: ["agent-plan:tools:turn:1"],
        waitingNodeIds: [],
        blockedNodeIds: [],
        runningNodeIds: [],
        completedNodeIds: [
          "agent-plan:model:turn:1",
          "agent-plan:tool:agent.query_objects:tool-call-one"
        ],
        failedNodeIds: [],
        canceledNodeIds: []
      },
      scheduling: {
        runnableNodeIds: ["agent-plan:tools:turn:1"],
        deferredReadyNodeIds: [],
        runningNodeIds: [],
        availableSlots: 1,
        maxParallelNodes: 1,
        concurrencySaturated: false
      }
    }
  };
}

function deferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
} {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((innerResolve) => {
    resolve = innerResolve;
  });
  return { promise, resolve };
}

function nextTick(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

function memoryAgentFairnessPersistence() {
  const values = new Map<string, PlatformAgentJobSchedulerFairnessStateRecord>();
  const records: PlatformAgentJobSchedulerFairnessStateRecord[] = [];
  const keyString = (namespace: string, key: string): string => `${namespace}:${key}`;
  return {
    values,
    records,
    persistence: {
      async loadAgentJobSchedulerFairnessState(namespace, key) {
        const record = values.get(keyString(namespace, key));
        return record
          ? {
              recentProjectIds: record.recentProjectIds,
              updatedAt: record.updatedAt
            }
          : null;
      },
      async saveAgentJobSchedulerFairnessState(record) {
        records.push(record);
        values.set(keyString(record.namespace, record.key), record);
      }
    } satisfies Pick<PlatformAgentPersistence, "loadAgentJobSchedulerFairnessState" | "saveAgentJobSchedulerFairnessState">
  };
}
