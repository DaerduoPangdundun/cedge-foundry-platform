import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import {
  PLATFORM_PERMISSION_PLATFORM_ADMIN,
  type PlatformAuthService
} from "../platform/identity/platform_auth.js";
import type { PlatformAgentJobScheduler } from "../platform/agents/platform_agent_job_scheduler.js";
import type { PlatformAgentStudioService } from "../platform/agents/platform_agent_contract.js";
import { routeErrorBody, routeErrorStatus } from "../http/route_helpers.js";
import { handleAgentJobSchedulerRoutes } from "./agent_job_scheduler.js";

type JsonObject = Record<string, unknown>;

interface ApiResponse {
  status: number;
  body: JsonObject;
}

describe("agent job scheduler routes", () => {
  it("requires platform admin permission for scheduler status", async () => {
    await withAgentJobSchedulerApi(scheduler(), async ({ request }) => {
      const response = await request("/api/runtime/agents/jobs/scheduler");

      assert.equal(response.status, 403);
      assert.equal(response.body.error, "agent job scheduler status requires platform admin permission");
    }, authService("user"));
  });

  it("exposes last scheduler diagnostics for platform admins without running a new drain", async () => {
    const calls: string[] = [];
    await withAgentJobSchedulerApi(scheduler(calls, {
      lastSummary: {
        attempted: 2,
        completed: 2,
        failed: 0,
        requeued: 0,
        canceled: 0,
        runtimeContinuations: 1,
        runtimeContinuationDispatches: {
          modelTurn: 1,
          toolBatch: 0,
          toolCall: 0,
          none: 0,
          unknown: 0
        },
        runtimeContinuationWorkItems: {
          modelTurn: 1,
          toolBatch: 0,
          toolCall: 0
        },
        runtimeDynamicSubplans: {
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
          claimedQueueItems: 1,
          runnableNodes: 1,
          runningNodes: 0,
          completedNodes: 2,
          failedNodes: 0,
          latestMerges: 1
        },
        idle: false
      },
      lastDiagnostics: {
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
      },
      lastPerformance: {
        durationMs: 250,
        attemptedPerSecond: 8,
        dynamicNodeWorkItemsPerSecond: 4,
        maxJobsPerTick: 2,
        maxConcurrency: 2,
        saturatedTick: true
      }
    }), async ({ request }) => {
      const response = await request("/api/runtime/agents/jobs/scheduler");

      assert.equal(response.status, 200);
      assert.equal(response.body.kind, "platform_agent_job_scheduler");
      const lastSummary = ((response.body.scheduler as JsonObject).lastSummary as JsonObject);
      assert.equal(lastSummary.runtimeContinuations, 1);
      assert.equal(((lastSummary.runtimeContinuationDispatches as JsonObject).modelTurn), 1);
      assert.equal(((lastSummary.runtimeDynamicSubplans as JsonObject).jobs), 1);
      assert.equal(((lastSummary.runtimeDynamicSubplans as JsonObject).claimedToolBatchWorkItems), 1);
      const diagnostics = ((response.body.scheduler as JsonObject).lastDiagnostics as JsonObject);
      assert.equal(diagnostics.status, "warning");
      assert.equal(diagnostics.dynamicSubplanBacklog, true);
      assert.equal(diagnostics.payloadMissingDynamicNodes, 1);
      const performance = ((response.body.scheduler as JsonObject).lastPerformance as JsonObject);
      assert.equal(performance.durationMs, 250);
      assert.equal(performance.saturatedTick, true);
      assert.deepEqual(calls, ["status"]);
    }, authService("admin", [PLATFORM_PERMISSION_PLATFORM_ADMIN]));
  });

  it("runs the scheduler manually for platform admins", async () => {
    const calls: string[] = [];
    await withAgentJobSchedulerApi(scheduler(calls), async ({ request }) => {
      const response = await request("/api/runtime/agents/jobs/scheduler/run", { method: "POST" });

      assert.equal(response.status, 200);
      assert.equal(response.body.kind, "platform_agent_job_scheduler_run");
      assert.deepEqual(
        ((response.body.result as JsonObject).summary as JsonObject).runtimeContinuationWorkItems,
        {
          modelTurn: 0,
          toolBatch: 0,
          toolCall: 0
        }
      );
      assert.deepEqual(
        ((response.body.result as JsonObject).summary as JsonObject).runtimeDynamicSubplans,
        {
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
        }
      );
      assert.deepEqual(calls, ["runOnce", "status"]);
    }, authService("admin", [PLATFORM_PERMISSION_PLATFORM_ADMIN]));
  });

  it("requires platform admin permission for runtime dynamic node queue diagnostics", async () => {
    await withAgentJobSchedulerApi(scheduler(), async ({ request }) => {
      const response = await request("/api/runtime/agents/jobs/dynamic-node-queue");

      assert.equal(response.status, 403);
      assert.equal(response.body.error, "agent runtime dynamic node queue requires platform admin permission");
    }, authService("user"), dynamicNodeQueueAgents());
  });

  it("lists scoped runtime dynamic node queue diagnostics for platform admins", async () => {
    const calls: Array<{ limit: number; filters: JsonObject }> = [];
    await withAgentJobSchedulerApi(scheduler(), async ({ request }) => {
      const response = await request(
        "/api/runtime/agents/jobs/dynamic-node-queue?limit=7&projectId=project-one&resourceId=resource-one&resourceType=runtime-agent"
      );

      assert.equal(response.status, 200);
      assert.equal(response.body.kind, "agent_runtime_dynamic_node_queue");
      assert.equal(response.body.total, 1);
      assert.deepEqual(response.body.summary, {
        itemCount: 1,
        queuedItems: 1,
        runningItems: 0,
        terminalItems: 0,
        completedItems: 0,
        failedItems: 0,
        canceledItems: 0,
        expiredRunningItems: 0,
        executableItems: 1,
        claimedItems: 0,
        standaloneEligibleItems: 1,
        modelTurnItems: 0,
        toolBatchItems: 1,
        toolCallItems: 0,
        payloadMissingItems: 0,
        oldestQueuedAt: "2026-06-15T00:00:00.000Z",
        newestQueuedAt: "2026-06-15T00:00:00.000Z",
        highestPriority: 5,
        lowestPriority: 5
      });
      assert.deepEqual(response.body.health, {
        status: "ok",
        reasons: []
      });
      assert.deepEqual(response.body.lifecycleAuthority, {
        kind: "owning_agent_run_job_projection",
        itemLifecycleKind: "owning_agent_run_job",
        storageAuthority: "platform_agent_jobs_payload",
        queueRows: "rebuildable_projection",
        terminalRows: "terminal_evidence_row_storage",
        terminalAuthority: "owning_agent_run_job",
        independentLifecycle: false
      });
      assert.deepEqual(calls, [{
        limit: 7,
        filters: {
          projectId: "project-one",
          resourceId: "resource-one",
          resourceType: "runtime-agent",
          organizationId: "org-active",
          spaceId: "space-active"
        }
      }]);
      assert.deepEqual((response.body.items as JsonObject[]).map((item) => ({
        queueItemId: item.queueItemId,
        nodeId: item.nodeId,
        executable: item.executable
      })), [{
        queueItemId: "agent-run-dynamic-node:job-one:agent-plan:tools:turn:2",
        nodeId: "agent-plan:tools:turn:2",
        executable: true
      }]);
      assert.deepEqual((response.body.terminalEvidence as JsonObject[]).map((item) => ({
        queueItemId: item.queueItemId,
        ownerJobId: item.ownerJobId,
        nodeId: item.nodeId,
        status: item.status
      })), [{
        queueItemId: "agent-run-dynamic-node:job-terminal:agent-plan:tools:turn:2",
        ownerJobId: "job-terminal",
        nodeId: "agent-plan:tools:turn:2",
        status: "completed"
      }]);
      assert.deepEqual(response.body.terminalEvidenceSummary, {
        status: "info",
        reasons: ["completed_terminal_evidence"],
        terminalEvidenceItems: 1,
        ownerJobs: 1,
        completedItems: 1,
        failedItems: 0,
        canceledItems: 0,
        modelTurnItems: 0,
        toolBatchItems: 1,
        toolCallItems: 0,
        newestUpdatedAt: "2026-06-15T00:01:00.000Z"
      });
    }, authService("admin", [PLATFORM_PERMISSION_PLATFORM_ADMIN], {
      organizationId: "org-user-default",
      defaultSpaceId: "space-user-default",
      sessionOrganizationId: "org-active",
      sessionSpaceId: "space-active"
    }), dynamicNodeQueueAgents(calls));
  });
});

function scheduler(
  calls: string[] = [],
  options: { lastSummary?: JsonObject; lastDiagnostics?: JsonObject; lastPerformance?: JsonObject } = {}
): PlatformAgentJobScheduler {
  return {
    start: () => {
      calls.push("start");
    },
    stop: () => {
      calls.push("stop");
    },
    runOnce: async () => {
      calls.push("runOnce");
      return {
        ok: true,
        status: "completed",
        startedAt: "2026-06-15T00:00:00.000Z",
        finishedAt: "2026-06-15T00:00:01.000Z",
        summary: {
          attempted: 0,
          completed: 0,
          failed: 0,
          requeued: 0,
          canceled: 0,
          runtimeContinuations: 0,
          runtimeContinuationDispatches: {
            modelTurn: 0,
            toolBatch: 0,
            toolCall: 0,
            none: 0,
            unknown: 0
          },
          runtimeContinuationWorkItems: {
            modelTurn: 0,
            toolBatch: 0,
            toolCall: 0
          },
          runtimeDynamicSubplans: {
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
          },
          idle: true
        },
        performance: {
          durationMs: 0,
          attemptedPerSecond: 0,
          dynamicNodeWorkItemsPerSecond: 0,
          maxJobsPerTick: 5,
          maxConcurrency: 1,
          saturatedTick: false
        },
        executions: []
      };
    },
    status: () => {
      calls.push("status");
      return {
        running: false,
        started: false,
        workerId: "worker-a",
        intervalMs: 5000,
        leaseMs: 30000,
        maxJobsPerTick: 5,
        maxConcurrency: 1,
        preferRuntimeContinuations: true,
        preferRuntimeDynamicSubplans: true,
        ticks: 1,
        skippedTicks: 0,
        failures: 0,
        ...(options.lastSummary ? { lastSummary: options.lastSummary as never } : {}),
        ...(options.lastDiagnostics ? { lastDiagnostics: options.lastDiagnostics as never } : {}),
        ...(options.lastPerformance ? { lastPerformance: options.lastPerformance as never } : {}),
        fairness: {
          strategy: "recent_project_window",
          shared: false,
          historySize: 50,
          recentProjectIds: [],
          recentProjectCount: 0,
          excludedClaimAttempts: 0,
          fallbackClaimAttempts: 0
        }
      };
    }
  };
}

function dynamicNodeQueueAgents(
  calls: Array<{ limit: number; filters: JsonObject }> = []
): PlatformAgentStudioService {
  const agents: Required<Pick<PlatformAgentStudioService, "listRuntimeDynamicNodeQueueItems">> = {
    listRuntimeDynamicNodeQueueItems: async (limit, filters = {}) => {
      calls.push({ limit, filters: { ...filters } });
      return {
        ok: true,
        kind: "agent_runtime_dynamic_node_queue",
        generatedAt: "2026-06-15T00:00:00.000Z",
        total: 1,
        projectId: filters.projectId,
        resourceId: filters.resourceId,
        resourceType: filters.resourceType === "runtime-agent" ? filters.resourceType : undefined,
        summary: {
          itemCount: 1,
          queuedItems: 1,
          runningItems: 0,
          terminalItems: 0,
          completedItems: 0,
          failedItems: 0,
          canceledItems: 0,
          expiredRunningItems: 0,
          executableItems: 1,
          claimedItems: 0,
          standaloneEligibleItems: 1,
          modelTurnItems: 0,
          toolBatchItems: 1,
          toolCallItems: 0,
          payloadMissingItems: 0,
          oldestQueuedAt: "2026-06-15T00:00:00.000Z",
          newestQueuedAt: "2026-06-15T00:00:00.000Z",
          highestPriority: 5,
          lowestPriority: 5
        },
        health: {
          status: "ok",
          reasons: []
        },
        lifecycleAuthority: {
          kind: "owning_agent_run_job_projection",
          itemLifecycleKind: "owning_agent_run_job",
          storageAuthority: "platform_agent_jobs_payload",
          queueRows: "rebuildable_projection",
          terminalRows: "terminal_evidence_row_storage",
          terminalAuthority: "owning_agent_run_job",
          independentLifecycle: false
        },
        items: [{
          queueItemId: "agent-run-dynamic-node:job-one:agent-plan:tools:turn:2",
          lifecycle: {
            kind: "owning_agent_run_job",
            ownerJobId: "job-one",
            storage: "platform_agent_jobs_payload"
          },
          jobId: "job-one",
          agentId: "agent-one",
          projectId: "project-one",
          resourceId: "resource-one",
          resourceType: "runtime-agent",
          priority: 5,
          queuedAt: "2026-06-15T00:00:00.000Z",
          nodeId: "agent-plan:tools:turn:2",
          kind: "tool_batch",
          reason: "worker_consumable",
          executable: true,
          claimed: false,
          standaloneExecution: {
            eligible: true,
            reason: "tool_batch_checkpoint_ready"
          },
          workItem: {
            kind: "tool_batch",
            nodeId: "agent-plan:tools:turn:2",
            source: "durable_dynamic_subplan"
          }
        }],
        terminalEvidence: [{
          queueItemId: "agent-run-dynamic-node:job-terminal:agent-plan:tools:turn:2",
          ownerJobId: "job-terminal",
          agentId: "agent-one",
          projectId: "project-one",
          resourceId: "resource-one",
          resourceType: "runtime-agent",
          nodeId: "agent-plan:tools:turn:2",
          kind: "tool_batch",
          status: "completed",
          reason: "no_runnable_dynamic_nodes",
          priority: 5,
          queuedAt: "2026-06-15T00:00:00.000Z",
          updatedAt: "2026-06-15T00:01:00.000Z",
          storage: "platform_agent_runtime_dynamic_nodes",
          terminalAuthority: "owning_agent_run_job"
        }]
      };
    }
  };
  return agents as unknown as PlatformAgentStudioService;
}

async function withAgentJobSchedulerApi(
  schedulerService: PlatformAgentJobScheduler,
  callback: (client: { request: (path: string, options?: { method?: string; body?: unknown }) => Promise<ApiResponse> }) => Promise<void>,
  auth: PlatformAuthService,
  agents?: PlatformAgentStudioService
): Promise<void> {
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    void handleAgentJobSchedulerRoutes(request, response, url, {
      scheduler: schedulerService,
      agents,
      auth
    }).catch((error: unknown) => {
      response.statusCode = routeErrorStatus(error);
      response.setHeader("Content-Type", "application/json");
      response.end(JSON.stringify(routeErrorBody(error)));
    });
  });

  await listen(server);
  const port = (server.address() as AddressInfo).port;
  try {
    await callback({
      request: async (path, options = {}) => {
        const hasBody = options.body !== undefined;
        const response = await fetch(`http://127.0.0.1:${port}${path}`, {
          method: options.method ?? "GET",
          headers: hasBody ? { "Content-Type": "application/json" } : undefined,
          body: hasBody ? JSON.stringify(options.body) : undefined
        });
        return {
          status: response.status,
          body: await response.json() as JsonObject
        };
      }
    });
  } finally {
    await close(server);
  }
}

function authService(
  userId: string,
  permissions: string[] = [],
  options: {
    organizationId?: string;
    defaultSpaceId?: string;
    sessionOrganizationId?: string;
    sessionSpaceId?: string;
  } = {}
): PlatformAuthService {
  return {
    currentSession: async () => ({
      ok: true,
      authenticated: true,
      user: {
        userId,
        username: userId,
        displayName: userId,
        status: "active",
        roles: [],
        groups: [],
        permissions,
        ...(options.organizationId ? { organizationId: options.organizationId } : {}),
        ...(options.defaultSpaceId ? { defaultSpaceId: options.defaultSpaceId } : {}),
        createdAt: "2026-06-15T00:00:00.000Z",
        updatedAt: "2026-06-15T00:00:00.000Z"
      },
      principal: {
        id: userId,
        displayName: userId,
        roles: [],
        groups: [],
        permissions,
        source: "verified_session"
      },
      auth: {
        ok: true
      },
      session: {
        sessionId: "session-active",
        userId,
        issuedAt: "2026-06-15T00:00:00.000Z",
        expiresAt: "2026-06-15T01:00:00.000Z",
        lastSeenAt: "2026-06-15T00:00:00.000Z",
        credentialSource: "cookie",
        authenticationMethods: ["password", "totp"],
        assurance: "multi_factor",
        ...(options.sessionOrganizationId ? { organizationId: options.sessionOrganizationId } : {}),
        ...(options.sessionSpaceId ? { spaceId: options.sessionSpaceId } : {})
      }
    })
  } as unknown as PlatformAuthService;
}

function listen(server: Server): Promise<void> {
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
}

function close(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => {
      if (error) reject(error);
      else resolve();
    });
  });
}
