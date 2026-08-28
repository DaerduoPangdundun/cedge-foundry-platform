import { describe, expect, it } from "vitest";
import type {
  PlatformAgentJobsResponse,
  PlatformAgentJobRecord,
  PlatformAgentProviderUsageAlertsResponse,
  PlatformAgentProviderUsageSnapshotResponse,
  PlatformAgentRuntimeDynamicNodeQueueResponse
} from "#shared/agents";
import {
  agentJobsDiagnosticCard,
  agentStudioOperatorDiagnostics,
  providerUsageDiagnosticCard,
  runtimeDynamicNodeQueueDiagnosticCard
} from "./agentRuntimeDiagnostics";

describe("Agent Studio runtime diagnostics model", () => {
  it("keeps job diagnostics visible without inspecting raw runtime payload maps", () => {
    const card = agentJobsDiagnosticCard({
      ok: true,
      kind: "agent_jobs",
      generatedAt: "2026-06-16T00:00:00.000Z",
      agentId: "agent-1",
      total: 3,
      jobs: [jobFixture],
      diagnostics: {
        status: "warning",
        reasons: ["payload_missing_dynamic_work"],
        totalJobs: 3,
        queuedJobs: 1,
        runningJobs: 1,
        terminalJobs: 1,
        compactionPackets: 2,
        usableCompactionPackets: 1,
        referenceOnlyCompactionPackets: 1,
        nonRenderableCompactionPackets: 0,
        runtimeContinuationJobs: 1,
        consumedRuntimeContinuationJobs: 0,
        dynamicSubplanJobs: 1,
        dynamicQueueItems: 2,
        executableDynamicQueueItems: 1,
        claimedDynamicQueueItems: 1,
        payloadMissingDynamicQueueItems: 1
      },
      runnerHandoffIntegrity: {
        "job-runtime-continuation-1": {
          present: true,
          status: "invalid",
          source: "runner",
          packetSchemas: [
            "agent-studio.progress-action-execution.v1",
            "agent-studio.progress-action-runner-audit.v1",
            "agent-studio.progress-action-runner-result.v1"
          ],
          errors: ["result_audit_mismatch"]
        }
      }
    } satisfies PlatformAgentJobsResponse);

    expect(card.status).toBe("critical");
    expect(card.headline).toBe("1 running, 1 queued");
    expect(card.reasons).toEqual(["payload_missing_dynamic_work", "invalid_runner_handoff"]);
    expect(card.metrics).toContainEqual({ label: "compaction", value: "1/2" });
    expect(card.metrics).toContainEqual({ label: "payload missing", value: "1" });
    expect(card.metrics).toContainEqual({ label: "runner evidence", value: "0/1" });
    expect(card.details[0]).toMatchObject({
      id: "job-runtime-continuation-1",
      selectionType: "agentJob",
      title: "job-runt...tion-1",
      status: "critical",
      meta: "agent_run / running / runner invalid / result_audit_mismatch / worker worker-a",
      payload: {
        jobId: "job-runtime-continuation-1",
        runnerHandoffIntegrity: {
          status: "invalid",
          errors: ["result_audit_mismatch"]
        }
      }
    });
  });

  it("merges provider pressure and alert summaries around the limiting reason", () => {
    const card = providerUsageDiagnosticCard(providerUsageFixture, providerAlertsFixture);

    expect(card.status).toBe("critical");
    expect(card.headline).toBe("tokens_per_minute at 121%");
    expect(card.reasons).toEqual(["tokens_per_minute", "requests_per_minute"]);
    expect(card.metrics).toContainEqual({ label: "max usage", value: "121%" });
    expect(card.metrics).toContainEqual({ label: "alerts", value: "2" });
    expect(card.details).toContainEqual({
      id: "alert-provider-1",
      selectionType: "agentProviderUsageAlert",
      title: "alert-provider-1",
      status: "critical",
      meta: "tokens_per_minute / 121% / openai:gpt-5",
      payload: providerAlertsFixture.alerts[0]
    });
  });

  it("surfaces terminal dynamic-node evidence as operator risk", () => {
    const card = runtimeDynamicNodeQueueDiagnosticCard(dynamicQueueFixture);

    expect(card.status).toBe("critical");
    expect(card.headline).toBe("2 executable, 1 running");
    expect(card.reasons).toEqual(["payload_missing_work", "failed_terminal_evidence"]);
    expect(card.metrics).toContainEqual({ label: "terminal evidence", value: "3" });
    expect(card.metrics).toContainEqual({ label: "failed terminal", value: "1" });
    expect(card.details).toContainEqual({
      id: "queue-active-1",
      selectionType: "agentRuntimeDynamicNodeQueueItem",
      title: "queue-active-1",
      status: "executable",
      meta: "tool_call / worker_consumable / node node-tool-call-1",
      payload: dynamicQueueFixture.items[0]
    });
    expect(card.details).toContainEqual({
      id: "queue-terminal-1",
      selectionType: "agentRuntimeDynamicNodeTerminalEvidence",
      title: "queue-terminal-1",
      status: "failed",
      meta: "tool_batch / worker_consumable / node node-tool-batch-1",
      payload: dynamicQueueFixture.terminalEvidence[0]
    });
  });

  it("rolls cards up to the highest operator status", () => {
    const diagnostics = agentStudioOperatorDiagnostics({
      jobs: { ok: true, kind: "agent_jobs", generatedAt: "now", agentId: "agent-1", total: 0, jobs: [] },
      providerUsage: providerUsageFixture,
      providerAlerts: providerAlertsFixture,
      runtimeDynamicNodeQueue: dynamicQueueFixture
    });

    expect(diagnostics.status).toBe("critical");
    expect(diagnostics.cards.map((card) => card.id)).toEqual(["jobs", "provider-usage", "runtime-dynamic-node-queue"]);
  });
});

const jobFixture = {
  jobId: "job-runtime-continuation-1",
  agentId: "agent-1",
  jobType: "agent_run",
  status: "running",
  projectId: "project-1",
  resourceId: "runtime-agent:agent-1",
  resourceType: "runtime-agent",
  projectBinding: {
    projectId: "project-1",
    resourceId: "runtime-agent:agent-1",
    resourceType: "runtime-agent"
  },
  createdAt: "2026-06-16T00:00:00.000Z",
  updatedAt: "2026-06-16T00:00:01.000Z",
  queuedAt: "2026-06-16T00:00:00.000Z",
  startedAt: "2026-06-16T00:00:01.000Z",
  createdBy: "tester",
  updatedBy: "tester",
  priority: 10,
  attempts: 1,
  maxAttempts: 3,
  workerId: "worker-a",
  request: {
    actor: "tester"
  },
  progress: {
    stage: "running",
    updatedAt: "2026-06-16T00:00:01.000Z",
    message: "running",
    totalSteps: 1,
    completedSteps: 0,
    failedSteps: 0,
    steps: []
  }
} satisfies PlatformAgentJobRecord;

const providerUsageFixture = {
  ok: true,
  kind: "agent_provider_usage_snapshot",
  generatedAt: "2026-06-16T00:00:00.000Z",
  agentId: "agent-1",
  projectId: "project-1",
  resourceId: "runtime-agent:agent-1",
  resourceType: "runtime-agent",
  model: "gpt-5",
  provider: "openai",
  windows: [],
  pressure: {
    status: "warning",
    reasons: ["tokens_per_minute"],
    windowCount: 2,
    maxUsageRatio: 0.94,
    warningWindows: 1,
    criticalWindows: 0,
    overLimitWindows: 0,
    limitingReason: "tokens_per_minute"
  }
} satisfies PlatformAgentProviderUsageSnapshotResponse;

const providerAlertsFixture = {
  ok: true,
  kind: "agent_provider_usage_alerts",
  generatedAt: "2026-06-16T00:00:00.000Z",
  agentId: "agent-1",
  projectId: "project-1",
  resourceId: "runtime-agent:agent-1",
  resourceType: "runtime-agent",
  total: 2,
  alerts: [{
    alertId: "alert-provider-1",
    generatedAt: "2026-06-16T00:00:00.000Z",
    reason: "tokens_per_minute",
    used: 121,
    limit: 100,
    usageRatio: 1.21,
    windowSeconds: 60,
    namespace: "agent",
    projectId: "project-1",
    resourceId: "runtime-agent:agent-1",
    resourceType: "runtime-agent",
    agentId: "agent-1",
    provider: "openai",
    model: "gpt-5"
  }],
  summary: {
    status: "critical",
    reasons: ["tokens_per_minute", "requests_per_minute"],
    alertCount: 2,
    maxUsageRatio: 1.21,
    warningAlerts: 1,
    criticalAlerts: 1,
    overLimitAlerts: 1,
    limitingReason: "tokens_per_minute",
    limitingAlertId: "alert-1"
  }
} satisfies PlatformAgentProviderUsageAlertsResponse;

const dynamicQueueFixture = {
  ok: true,
  kind: "agent_runtime_dynamic_node_queue",
  generatedAt: "2026-06-16T00:00:00.000Z",
  total: 3,
  summary: {
    itemCount: 3,
    queuedItems: 2,
    runningItems: 1,
    terminalItems: 0,
    completedItems: 0,
    failedItems: 0,
    canceledItems: 0,
    expiredRunningItems: 0,
    payloadMissingItems: 1,
    executableItems: 2,
    claimedItems: 1,
    standaloneEligibleItems: 1,
    modelTurnItems: 1,
    toolBatchItems: 1,
    toolCallItems: 1
  },
  health: {
    status: "warning",
    reasons: ["payload_missing_work"]
  },
  lifecycleAuthority: {
    kind: "active_runtime_dynamic_node_rows",
    itemLifecycleKind: "active_runtime_dynamic_node_row",
    storageAuthority: "platform_agent_runtime_dynamic_nodes",
    queueRows: "active_row_storage",
    terminalRows: "terminal_evidence_row_storage",
    terminalAuthority: "owning_agent_run_job",
    independentLifecycle: false
  },
  items: [{
    queueItemId: "queue-active-1",
    lifecycle: {
      kind: "active_runtime_dynamic_node_row",
      ownerJobId: "job-runtime-continuation-1",
      storage: "platform_agent_runtime_dynamic_nodes",
      terminalAuthority: "owning_agent_run_job"
    },
    jobId: "job-runtime-continuation-1",
    agentId: "agent-1",
    projectId: "project-1",
    resourceId: "runtime-agent:agent-1",
    resourceType: "runtime-agent",
    priority: 10,
    queuedAt: "2026-06-16T00:00:00.000Z",
    nodeId: "node-tool-call-1",
    kind: "tool_call",
    reason: "worker_consumable",
    executable: true,
    claimed: false,
    standaloneExecution: {
      eligible: true,
      reason: "single_tool_call_checkpoint_ready"
    },
    workItem: {
      kind: "tool_call",
      nodeId: "node-tool-call-1",
      source: "durable_dynamic_subplan"
    }
  }],
  terminalEvidenceSummary: {
    status: "critical",
    reasons: ["failed_terminal_evidence"],
    terminalEvidenceItems: 3,
    ownerJobs: 2,
    completedItems: 2,
    failedItems: 1,
    canceledItems: 0,
    modelTurnItems: 1,
    toolBatchItems: 1,
    toolCallItems: 1,
    newestUpdatedAt: "2026-06-16T00:00:00.000Z"
  },
  terminalEvidence: [{
    queueItemId: "queue-terminal-1",
    ownerJobId: "job-runtime-continuation-1",
    agentId: "agent-1",
    projectId: "project-1",
    resourceId: "runtime-agent:agent-1",
    resourceType: "runtime-agent",
    nodeId: "node-tool-batch-1",
    kind: "tool_batch",
    status: "failed",
    reason: "worker_consumable",
    priority: 10,
    queuedAt: "2026-06-16T00:00:00.000Z",
    updatedAt: "2026-06-16T00:00:02.000Z",
    storage: "platform_agent_runtime_dynamic_nodes",
    terminalAuthority: "owning_agent_run_job"
  }]
} satisfies PlatformAgentRuntimeDynamicNodeQueueResponse;
