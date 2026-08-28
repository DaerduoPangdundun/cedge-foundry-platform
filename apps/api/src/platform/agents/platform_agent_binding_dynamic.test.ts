import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { RegisteredToolDescriptor, ToolboxDescriptor, ToolRunResponse } from "#shared";
import type {
  PlatformAgentJobRecord,
  PlatformAgentJobProgress,
  PlatformAgentProjectBinding,
  PlatformAgentRuntimeDynamicNodeQueueResponse,
  PlatformAgentRuntimeDynamicNodeQueueSummary,
  PlatformAgentRunResponse,
  PlatformAgentTestRunResponse
} from "#shared/agents";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../core/persistence/platform_persistence_service.js";
import type {
  PlatformMemoryService,
  PlatformObjectService,
  PlatformSystemService,
  PlatformToolRun,
  PlatformToolService,
  PlatformToolboxTools,
  PlatformWorkflowLineageService
} from "../../core/runtime/platform_runtime_services.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectRecord,
  PlatformProjectResourceRecord,
  PlatformProjectService
} from "../projects/platform_project_contract.js";
import {
  createPlatformAgentStudioService,
  evaluateAgentHarnessCase
} from "./platform_agents.js";
import { DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS } from "../../presets/core/platform_core_runtime_model.js";
import { createPlatformCoreToolService } from "../../presets/core/platform_core_runtime_tools.js";
import { createPlatformAgentAwarenessProvider } from "./platform_agent_awareness_context.js";
import {
  PLATFORM_AGENT_LIST_PROJECT_RESOURCES_TOOL_NAME,
  PLATFORM_AGENT_SEARCH_CONTEXT_TOOL_NAME
} from "./platform_agent_awareness_tool_names.js";
import {
  platformAgentJobProgressChanged
} from "./platform_agent_job_store.js";
import type {
  PlatformAgentJobProgressPublication,
  PlatformAgentStudioServiceOptions
} from "./platform_agent_contract.js";
import {
  AGENT_RESOURCE_TYPE,
  normalizeAgentProjectBinding,
  PlatformAgentError
} from "./platform_agent_model.js";
import { createInMemoryPlatformAgentProviderUsageLedger } from "./platform_agent_provider_usage_ledger.js";
import {
  PROJECT_ID,
  RESOURCE_ID,
  dynamicModelTurnProgress,
  expiredDynamicModelTurnProgress,
  agentJobRecord,
  agentJobProgress,
  agentTestRunResponse,
  dynamicToolBatchProgress,
  queryObjectsToolService,
  agentCheckpointToolService,
  longTurnMemoryToolService,
  delayWithSignal,
  awarenessProjectService,
  projectRecord,
  projectResource,
  emptyRuntimeDynamicNodeQueueSummary,
  runnerHandoffPackets,
  scope
} from "./platform_agent_resource_binding.test_support.js";

describe("platform agent dynamic nodes", () => {
it("lists runtime dynamic node queue items across scoped agent jobs", async () => {
    const persistence = createMemoryPlatformPersistence();
    const service = createPlatformAgentStudioService(
      { namespace: "agent-runtime-dynamic-queue-list-test" },
      persistence,
      {
        runtimeId: "foundry-platform",
        defaultModel: "registered-chat-model",
        toolNames: []
      }
    );
    const created = await service.create({
      ...scope(),
      name: "Dynamic queue list service agent",
      actor: "route-test"
    });
    await service.publish(created.draft.agentId, {
      ...scope(),
      actor: "route-test"
    });
    const enqueued = await service.enqueueRunJob(created.draft.agentId, {
      ...scope(),
      actor: "route-test",
      input: "Expose dynamic node queue item."
    });
    await persistence.writeBatch([{
      ...scope(),
      kind: "agent-job.upsert",
      namespace: "agent-runtime-dynamic-queue-list-test",
      job: {
        ...enqueued.job,
        status: "running",
        priority: 80,
        startedAt: "2026-06-15T00:00:00.000Z",
        updatedAt: "2026-06-15T00:00:00.000Z",
        updatedBy: "worker-a",
        workerId: "worker-a",
        leaseUntil: "2999-01-01T00:00:00.000Z",
        attempts: 1,
        progress: dynamicModelTurnProgress()
      }
    }]);

    const queue = await service.listRuntimeDynamicNodeQueueItems?.(10, {
      organizationId: scope().organizationId,
      spaceId: scope().spaceId,
      projectId: scope().projectId,
      resourceType: scope().resourceType
    });

    assert.equal(queue?.kind, "agent_runtime_dynamic_node_queue");
    assert.equal(queue?.total, 1);
    assert.deepEqual(queue?.summary, {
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
      standaloneEligibleItems: 0,
      modelTurnItems: 1,
      toolBatchItems: 0,
      toolCallItems: 0,
      payloadMissingItems: 0,
      oldestQueuedAt: enqueued.job.queuedAt,
      newestQueuedAt: enqueued.job.queuedAt,
      highestPriority: 80,
      lowestPriority: 80
    });
    assert.deepEqual(queue?.backlogSummary, queue?.summary);
    assert.deepEqual(queue?.health, {
      status: "ok",
      reasons: []
    });
    assert.deepEqual(queue?.lifecycleAuthority, {
      kind: "owning_agent_run_job_projection",
      itemLifecycleKind: "owning_agent_run_job",
      storageAuthority: "platform_agent_jobs_payload",
      queueRows: "rebuildable_projection",
      terminalRows: "not_available",
      terminalAuthority: "owning_agent_run_job",
      independentLifecycle: false
    });
    assert.deepEqual(queue?.items.map((item) => ({
      jobId: item.jobId,
      agentId: item.agentId,
      nodeId: item.nodeId,
      kind: item.kind,
      reason: item.reason,
      executable: item.executable,
      claimed: item.claimed,
      priority: item.priority
    })), [{
      jobId: enqueued.job.jobId,
      agentId: created.draft.agentId,
      nodeId: "agent-plan:model:turn:2",
      kind: "model_turn",
      reason: "worker_consumable",
      executable: true,
      claimed: false,
      priority: 80
    }]);
  });

it("lets harness assertions flag expired runtime dynamic node leases as critical", () => {
    const job = {
      ...agentJobRecord("agent-harness-expired-dynamic-node-job"),
      progress: expiredDynamicModelTurnProgress()
    };
    const assertions = evaluateAgentHarnessCase({
      caseId: "expired-dynamic-node-case",
      input: "Inspect expired dynamic node health.",
      expect: {
        runtimeDynamicNodeQueue: {
          itemCount: 1,
          terminalItems: 0,
          completedItems: 0,
          failedItems: 0,
          canceledItems: 0,
          lifecycleAuthorityKind: "owning_agent_run_job_projection",
          lifecycleAuthorityQueueRows: "rebuildable_projection",
          lifecycleAuthorityTerminalRows: "not_available",
          lifecycleAuthorityTerminalAuthority: "owning_agent_run_job",
          lifecycleAuthorityIndependent: false,
          claimedNodeIds: ["agent-plan:model:turn:2"],
          healthStatus: "critical",
          healthReasons: [
            "running_work",
            "expired_running_leases"
          ]
        }
      }
    }, agentTestRunResponse(job.agentId), job.progress, job);
    const countAssertion = assertions.find((assertion) =>
      assertion.id === "runtime_dynamic_node_queue.item_count"
    );
    const claimedAssertion = assertions.find((assertion) =>
      assertion.id === "runtime_dynamic_node_queue.claimed_node_ids"
    );
    const terminalAssertion = assertions.find((assertion) =>
      assertion.id === "runtime_dynamic_node_queue.terminal_items"
    );
    const completedAssertion = assertions.find((assertion) =>
      assertion.id === "runtime_dynamic_node_queue.completed_items"
    );
    const failedAssertion = assertions.find((assertion) =>
      assertion.id === "runtime_dynamic_node_queue.failed_items"
    );
    const canceledAssertion = assertions.find((assertion) =>
      assertion.id === "runtime_dynamic_node_queue.canceled_items"
    );
    const healthAssertion = assertions.find((assertion) =>
      assertion.id === "runtime_dynamic_node_queue.health_status"
    );
    const authorityAssertion = assertions.find((assertion) =>
      assertion.id === "runtime_dynamic_node_queue.lifecycle_authority_independent"
    );
    const reasonsAssertion = assertions.find((assertion) =>
      assertion.id === "runtime_dynamic_node_queue.health_reasons"
    );

    assert.equal(countAssertion?.passed, true);
    assert.equal(claimedAssertion?.passed, true);
    assert.equal(terminalAssertion?.passed, true);
    assert.equal(terminalAssertion?.actual, 0);
    assert.equal(completedAssertion?.passed, true);
    assert.equal(completedAssertion?.actual, 0);
    assert.equal(failedAssertion?.passed, true);
    assert.equal(failedAssertion?.actual, 0);
    assert.equal(canceledAssertion?.passed, true);
    assert.equal(canceledAssertion?.actual, 0);
    assert.equal(healthAssertion?.passed, true);
    assert.equal(healthAssertion?.actual, "critical");
    assert.equal(authorityAssertion?.passed, true);
    assert.equal(authorityAssertion?.actual, false);
    assert.equal(reasonsAssertion?.passed, true);
    assert.deepEqual(reasonsAssertion?.actual, [
      "running_work",
      "expired_running_leases"
    ]);
  });

it("lets harness assertions inspect context compaction resume readiness", () => {
    const updatedAt = "2026-06-15T00:00:01.000Z";
    const job = {
      ...agentJobRecord("agent-harness-reference-only-compaction-job"),
      progress: {
        stage: "queued" as const,
        message: "Queued retryable continuation.",
        updatedAt,
        totalSteps: 1,
        completedSteps: 0,
        failedSteps: 0,
        steps: [],
        contextCompaction: {
          version: 1,
          status: "compacted" as const,
          updatedAt,
          storeRef: {
            kind: "persistence_value" as const,
            key: "context-compaction:job-one",
            updatedAt
          },
          sourceEventCount: 32,
          retainedEventCount: 5,
          budget: {
            maxEvents: 20,
            maxEvidenceRefs: 40
          }
        }
      }
    };
    const assertions = evaluateAgentHarnessCase({
      caseId: "context-compaction-readiness-case",
      input: "Inspect compaction readiness.",
      expect: {
        contextCompaction: {
          status: "compacted",
          usable: false,
          modelRenderable: false,
          storeBacked: true,
          referenceOnly: true,
          readinessReason: "reference_only_store",
          storeRefKind: "persistence_value",
          sourceEventCount: 32,
          retainedEventCount: 5
        },
        resumeRecovery: {
          status: "warning",
          recommendedAction: "refresh_snapshot",
          reasons: [
            "compaction_unusable",
            "compaction_not_model_renderable",
            "compaction_reference_only",
            "compaction_reference_only_store",
            "cursor_missing"
          ]
        }
      }
    }, agentTestRunResponse(job.agentId), job.progress, job);
    for (const id of [
      "context_compaction.usable",
      "context_compaction.model_renderable",
      "context_compaction.store_backed",
      "context_compaction.reference_only",
      "context_compaction.readiness_reason",
      "context_compaction.store_ref_kind",
      "resume_recovery.status",
      "resume_recovery.recommended_action",
      "resume_recovery.reasons"
    ]) {
      assert.equal(assertions.find((assertion) => assertion.id === id)?.passed, true, id);
    }
  });

it("attempts worker-owned runtime dynamic nodes before claiming a new job", async () => {
    const persistence = createMemoryPlatformPersistence();
    const service = createPlatformAgentStudioService(
      { namespace: "agent-runtime-dynamic-execute-next-test" },
      persistence,
      {
        runtimeId: "foundry-platform",
        defaultModel: "registered-chat-model",
        toolNames: [],
        chatFactory: () => ({
          async completeWithTools() {
            return {
              content: "Dynamic subplan execution completed.",
              finishReason: "stop",
              usage: {
                inputTokens: 6,
                outputTokens: 4,
                totalTokens: 10
              },
              toolCalls: []
            };
          }
        })
      }
    );
    const created = await service.create({
      ...scope(),
      name: "Dynamic execute service agent",
      actor: "route-test"
    });
    const published = await service.publish(created.draft.agentId, {
      ...scope(),
      actor: "route-test"
    });
    const running = await service.enqueueRunJob(created.draft.agentId, {
      ...scope(),
      actor: "route-test",
      input: "Continue dynamic node."
    });
    const queued = await service.enqueueRunJob(created.draft.agentId, {
      ...scope(),
      actor: "route-test",
      input: "Ordinary queued job."
    });
    await persistence.writeBatch([{
      ...scope(),
      kind: "agent-job.upsert",
      namespace: "agent-runtime-dynamic-execute-next-test",
      job: {
        ...running.job,
        status: "running",
        startedAt: "2026-06-15T00:00:00.000Z",
        updatedAt: "2026-06-15T00:00:00.000Z",
        updatedBy: "worker-a",
        workerId: "worker-a",
        leaseUntil: "2999-01-01T00:00:00.000Z",
        attempts: 1,
        attemptHistory: [{
          attempt: 1,
          workerId: "worker-a",
          status: "running",
          startedAt: "2026-06-15T00:00:00.000Z",
          leaseUntil: "2999-01-01T00:00:00.000Z"
        }],
        progress: dynamicModelTurnProgress(published.draft.version)
      }
    }]);

    const execution = await service.executeNextJob("worker-a", 30_000, scope());
    const savedRunning = await service.getJob(created.draft.agentId, running.job.jobId, scope());
    const savedQueued = await service.getJob(created.draft.agentId, queued.job.jobId, scope());

    assert.equal(execution.job?.jobId, running.job.jobId);
    assert.equal(execution.status, "failed");
    assert.equal(execution.job?.error, "agent run runtime did not execute");
    assert.equal(savedRunning?.attempts, 1);
    assert.equal(savedRunning?.attemptHistory?.length, 1);
    assert.equal(savedRunning?.progress?.events?.some((event) => event.metadata?.kind === "runtime_dynamic_subplan_claim"), true);
    assert.equal(savedQueued?.status, "queued");
  });

it("reclaims expired worker-owned runtime dynamic nodes before claiming a new job", async () => {
    const persistence = createMemoryPlatformPersistence();
    const service = createPlatformAgentStudioService(
      { namespace: "agent-runtime-dynamic-expired-execute-next-test" },
      persistence,
      {
        runtimeId: "foundry-platform",
        defaultModel: "registered-chat-model",
        toolNames: [],
        chatFactory: () => ({
          async completeWithTools() {
            return {
              content: "Expired dynamic subplan execution completed.",
              finishReason: "stop",
              usage: {
                inputTokens: 6,
                outputTokens: 4,
                totalTokens: 10
              },
              toolCalls: []
            };
          }
        })
      }
    );
    const created = await service.create({
      ...scope(),
      name: "Expired dynamic execute service agent",
      actor: "route-test"
    });
    const published = await service.publish(created.draft.agentId, {
      ...scope(),
      actor: "route-test"
    });
    const running = await service.enqueueRunJob(created.draft.agentId, {
      ...scope(),
      actor: "route-test",
      input: "Recover expired dynamic node."
    });
    const queued = await service.enqueueRunJob(created.draft.agentId, {
      ...scope(),
      actor: "route-test",
      input: "Ordinary queued job."
    });
    await persistence.writeBatch([{
      ...scope(),
      kind: "agent-job.upsert",
      namespace: "agent-runtime-dynamic-expired-execute-next-test",
      job: {
        ...running.job,
        status: "running",
        startedAt: "2026-06-15T00:00:00.000Z",
        updatedAt: "2026-06-15T00:00:00.000Z",
        updatedBy: "worker-a",
        workerId: "worker-a",
        leaseUntil: "2999-01-01T00:00:00.000Z",
        attempts: 1,
        attemptHistory: [{
          attempt: 1,
          workerId: "worker-a",
          status: "running",
          startedAt: "2026-06-15T00:00:00.000Z",
          leaseUntil: "2999-01-01T00:00:00.000Z"
        }],
        progress: expiredDynamicModelTurnProgress(published.draft.version)
      }
    }]);

    const execution = await service.executeNextJob("worker-a", 30_000, scope());
    const savedRunning = await service.getJob(created.draft.agentId, running.job.jobId, scope());
    const savedQueued = await service.getJob(created.draft.agentId, queued.job.jobId, scope());

    assert.equal(execution.job?.jobId, running.job.jobId);
    assert.equal(savedRunning?.attempts, 1);
    const claimEvents = savedRunning?.progress?.events?.filter((event) =>
      event.metadata?.kind === "runtime_dynamic_subplan_claim"
    ) ?? [];
    assert.equal(claimEvents.length, 2);
    assert.equal(claimEvents[0]?.metadata?.leaseToken, "expired-dynamic-node-lease");
    assert.equal(claimEvents.at(-1)?.metadata?.workerId, "worker-a");
    assert.notEqual(claimEvents.at(-1)?.metadata?.leaseToken, "expired-dynamic-node-lease");
    assert.equal(savedQueued?.status, "queued");
  });

it("releases expired runtime dynamic nodes after another worker reclaims the owning job", async () => {
    const persistence = createMemoryPlatformPersistence();
    const service = createPlatformAgentStudioService(
      { namespace: "agent-runtime-dynamic-cross-worker-expired-test" },
      persistence,
      {
        runtimeId: "foundry-platform",
        defaultModel: "registered-chat-model",
        toolNames: [],
        chatFactory: () => ({
          async completeWithTools() {
            return {
              content: "Cross-worker expired dynamic subplan execution completed.",
              finishReason: "stop",
              usage: {
                inputTokens: 6,
                outputTokens: 4,
                totalTokens: 10
              },
              toolCalls: []
            };
          }
        })
      }
    );
    const created = await service.create({
      ...scope(),
      name: "Cross-worker expired dynamic service agent",
      actor: "route-test"
    });
    const published = await service.publish(created.draft.agentId, {
      ...scope(),
      actor: "route-test"
    });
    const running = await service.enqueueRunJob(created.draft.agentId, {
      ...scope(),
      actor: "route-test",
      input: "Recover expired dynamic node from another worker."
    });
    const queued = await service.enqueueRunJob(created.draft.agentId, {
      ...scope(),
      actor: "route-test",
      input: "Older ordinary queued job."
    });
    await persistence.writeBatch([{
      ...scope(),
      kind: "agent-job.upsert",
      namespace: "agent-runtime-dynamic-cross-worker-expired-test",
      job: {
        ...running.job,
        status: "running",
        queuedAt: "2026-06-15T00:00:02.000Z",
        startedAt: "2026-06-15T00:00:00.000Z",
        updatedAt: "2026-06-15T00:00:00.000Z",
        updatedBy: "worker-a",
        workerId: "worker-a",
        leaseUntil: "2026-06-15T00:00:01.000Z",
        attempts: 1,
        attemptHistory: [{
          attempt: 1,
          workerId: "worker-a",
          status: "running",
          startedAt: "2026-06-15T00:00:00.000Z",
          leaseUntil: "2026-06-15T00:00:01.000Z"
        }],
        progress: expiredDynamicModelTurnProgress(published.draft.version)
      }
    }, {
      ...scope(),
      kind: "agent-job.upsert",
      namespace: "agent-runtime-dynamic-cross-worker-expired-test",
      job: {
        ...queued.job,
        queuedAt: "2026-06-15T00:00:01.000Z"
      }
    }]);

    const execution = await service.executeNextJob("worker-b", 30_000, {
      ...scope(),
      preferRuntimeDynamicSubplans: true
    });
    const savedRunning = await service.getJob(created.draft.agentId, running.job.jobId, scope());
    const savedQueued = await service.getJob(created.draft.agentId, queued.job.jobId, scope());
    const claimEvents = savedRunning?.progress?.events?.filter((event) =>
      event.metadata?.kind === "runtime_dynamic_subplan_claim"
    ) ?? [];

    assert.equal(execution.job?.jobId, running.job.jobId);
    assert.equal(savedRunning?.attempts, 2);
    assert.equal(claimEvents.length, 2);
    assert.equal(claimEvents[0]?.metadata?.workerId, "worker-a");
    assert.equal(claimEvents.at(-1)?.metadata?.workerId, "worker-b");
    assert.notEqual(claimEvents.at(-1)?.metadata?.leaseToken, "expired-dynamic-node-lease");
    assert.equal(savedQueued?.status, "queued");
  });

it("executes a reclaimed expired dynamic model turn when the owning job keeps the full runtime plan", async () => {
    const persistence = createMemoryPlatformPersistence();
    let modelCalls = 0;
    const service = createPlatformAgentStudioService(
      { namespace: "agent-runtime-dynamic-cross-worker-success-test" },
      persistence,
      {
        runtimeId: "foundry-platform",
        defaultModel: "registered-chat-model",
        toolNames: [],
        chatFactory: () => ({
          async completeWithTools() {
            modelCalls += 1;
            return {
              content: "Cross-worker dynamic model turn recovered.",
              finishReason: "stop",
              usage: {
                inputTokens: 6,
                outputTokens: 5,
                totalTokens: 11
              },
              toolCalls: []
            };
          }
        })
      }
    );
    const created = await service.create({
      ...scope(),
      name: "Cross-worker dynamic success agent",
      actor: "route-test"
    });
    const published = await service.publish(created.draft.agentId, {
      ...scope(),
      actor: "route-test"
    });
    const running = await service.enqueueRunJob(created.draft.agentId, {
      ...scope(),
      actor: "route-test",
      input: "Recover and execute expired dynamic model turn."
    });
    const queued = await service.enqueueRunJob(created.draft.agentId, {
      ...scope(),
      actor: "route-test",
      input: "Ordinary queued job."
    });
    await persistence.writeBatch([{
      ...scope(),
      kind: "agent-job.upsert",
      namespace: "agent-runtime-dynamic-cross-worker-success-test",
      job: {
        ...running.job,
        status: "running",
        queuedAt: "2026-06-15T00:00:02.000Z",
        startedAt: "2026-06-15T00:00:00.000Z",
        updatedAt: "2026-06-15T00:00:00.000Z",
        updatedBy: "worker-a",
        workerId: "worker-a",
        leaseUntil: "2026-06-15T00:00:01.000Z",
        attempts: 1,
        attemptHistory: [{
          attempt: 1,
          workerId: "worker-a",
          status: "running",
          startedAt: "2026-06-15T00:00:00.000Z",
          leaseUntil: "2026-06-15T00:00:01.000Z"
        }],
        progress: expiredDynamicModelTurnProgress(published.draft.version, running.job.progress)
      }
    }, {
      ...scope(),
      kind: "agent-job.upsert",
      namespace: "agent-runtime-dynamic-cross-worker-success-test",
      job: {
        ...queued.job,
        queuedAt: "2026-06-15T00:00:01.000Z"
      }
    }]);

    const execution = await service.executeNextJob("worker-b", 30_000, {
      ...scope(),
      preferRuntimeDynamicSubplans: true
    });
    const savedRunning = await service.getJob(created.draft.agentId, running.job.jobId, scope());
    const savedQueued = await service.getJob(created.draft.agentId, queued.job.jobId, scope());
    const runs = await service.listRuns(created.draft.agentId, 10, scope());
    const claimEvents = savedRunning?.progress?.events?.filter((event) =>
      event.metadata?.kind === "runtime_dynamic_subplan_claim"
    ) ?? [];

    assert.equal(execution.job?.jobId, running.job.jobId);
    assert.equal(execution.status, "completed");
    assert.equal(execution.job?.status, "completed");
    assert.equal(runs.runs[0]?.answer, "Cross-worker dynamic model turn recovered.");
    assert.equal(modelCalls, 1);
    assert.equal(savedRunning?.attempts, 2);
    assert.equal(claimEvents.at(-1)?.metadata?.workerId, "worker-b");
    assert.equal(savedRunning?.progress?.plan?.nodes.find((node) => node.nodeId === "agent-plan:model:turn:2")?.status, "completed");
    assert.equal(savedRunning?.progress?.plan?.nodes.find((node) => node.nodeId === "agent-plan:persist")?.status, "completed");
    assert.equal(savedQueued?.status, "queued");
  });

it("executes worker-owned standalone runtime dynamic tool batches before claiming a new job", async () => {
    const persistence = createMemoryPlatformPersistence();
    const tools = queryObjectsToolService();
    let modelCalls = 0;
    const service = createPlatformAgentStudioService(
      { namespace: "agent-runtime-dynamic-standalone-execute-next-test" },
      persistence,
      {
        runtimeId: "foundry-platform",
        defaultModel: "registered-chat-model",
        toolNames: ["agent.query_objects"],
        chatFactory: () => ({
          async completeWithTools() {
            modelCalls += 1;
            return {
              content: "Standalone dynamic tool node completed.",
              finishReason: "stop",
              usage: {
                inputTokens: 6,
                outputTokens: 4,
                totalTokens: 10
              },
              toolCalls: []
            };
          }
        })
      }
    );
    const created = await service.create({
      ...scope(),
      name: "Standalone dynamic execute service agent",
      actor: "route-test"
    });
    await service.update(created.draft.agentId, {
      ...scope(),
      actor: "route-test",
      toolBindings: [{
        toolName: "agent.query_objects"
      }]
    });
    const published = await service.publish(created.draft.agentId, {
      ...scope(),
      actor: "route-test"
    });
    const running = await service.enqueueRunJob(created.draft.agentId, {
      ...scope(),
      actor: "route-test",
      input: "Continue standalone dynamic tool node."
    });
    const queued = await service.enqueueRunJob(created.draft.agentId, {
      ...scope(),
      actor: "route-test",
      input: "Ordinary queued job."
    });
    await persistence.writeBatch([{
      ...scope(),
      kind: "agent-job.upsert",
      namespace: "agent-runtime-dynamic-standalone-execute-next-test",
      job: {
        ...running.job,
        status: "running",
        startedAt: "2026-06-15T00:00:00.000Z",
        updatedAt: "2026-06-15T00:00:00.000Z",
        updatedBy: "worker-a",
        workerId: "worker-a",
        leaseUntil: "2999-01-01T00:00:00.000Z",
        attempts: 1,
        attemptHistory: [{
          attempt: 1,
          workerId: "worker-a",
          status: "running",
          startedAt: "2026-06-15T00:00:00.000Z",
          leaseUntil: "2999-01-01T00:00:00.000Z"
        }],
        progress: dynamicToolBatchProgress(published.draft.version, running.job.progress)
      }
    }]);

    const execution = await service.executeNextJob("worker-a", 30_000, scope(), { tools: tools.service });
    const savedRunning = await service.getJob(created.draft.agentId, running.job.jobId, scope());
    const savedQueued = await service.getJob(created.draft.agentId, queued.job.jobId, scope());

    assert.equal(execution.job?.jobId, running.job.jobId);
    assert.equal(execution.status, "completed");
    assert.equal(savedRunning?.status, "completed");
    assert.equal(modelCalls, 1);
    assert.equal(tools.calls.length, 1);
    assert.equal(savedRunning?.progress?.events?.some((event) => event.metadata?.kind === "runtime_dynamic_subplan_claim"), true);
    assert.equal(savedRunning?.progress?.events?.some((event) =>
      event.message === "Executed standalone dynamic subplan tool work items."
    ), true);
    const standaloneEvent = savedRunning?.progress?.events?.find((event) =>
      event.metadata?.kind === "standalone_dynamic_subplan_execution"
    );
    assert.deepEqual(standaloneEvent?.metadata?.workItems, [{
      kind: "tool_batch",
      nodeId: "agent-plan:tools:turn:2",
      source: "durable_dynamic_subplan"
    }]);
    assert.equal(savedQueued?.status, "queued");
  });

it("exposes scoped provider usage snapshots through the Agent Studio service", async () => {
    let now = 1_000;
    const providerUsageLedger = createInMemoryPlatformAgentProviderUsageLedger(() => now);
    const service = createPlatformAgentStudioService(
      { namespace: "agent-provider-usage-snapshot-service-test" },
      undefined,
      {
        runtimeId: "foundry-platform",
        defaultModel: "registered-chat-model",
        toolNames: [],
        providerUsageLedger,
        modelRateLimits: {
          "registered-chat-model": {
            estimatedCostUsdPerDay: 0.1,
            userEstimatedCostUsdPerDay: 0.2,
            organizationEstimatedCostUsdPerDay: 0.4
          }
        }
      }
    );
    const created = await service.create({
      ...scope(),
      name: "Provider usage snapshot agent",
      actor: "route-test"
    });
    await providerUsageLedger.recordProviderUsage({
      namespace: "agent-provider-usage-snapshot-service-test",
      projectId: PROJECT_ID,
      resourceId: RESOURCE_ID,
      resourceType: "runtime-agent",
      organizationId: scope().organizationId,
      spaceId: scope().spaceId,
      userId: "user-alice",
      agentId: created.draft.agentId,
      provider: "openai-compatible",
      model: "registered-chat-model",
      rateLimits: {
        estimatedCostUsdPerDay: 0.1,
        userEstimatedCostUsdPerDay: 0.2,
        organizationEstimatedCostUsdPerDay: 0.4
      },
      cost: {
        estimatedUsd: 0.08,
        currency: "USD",
        pricingUnit: "per_million_tokens"
      }
    });

    const snapshot = await service.getProviderUsageSnapshot?.(created.draft.agentId, scope(), {
      userId: "user-alice"
    });
    const windows = new Map(snapshot?.windows.map((window) => [window.reason, window]));

    assert.equal(snapshot?.kind, "agent_provider_usage_snapshot");
    assert.equal(snapshot?.agentId, created.draft.agentId);
    assert.equal(snapshot?.projectId, PROJECT_ID);
    assert.equal(snapshot?.resourceId, RESOURCE_ID);
    assert.equal(snapshot?.provider, "openai-compatible");
    assert.equal(windows.get("estimated_cost_per_day")?.used, 0.08);
    assert.ok(Math.abs((windows.get("user_estimated_cost_per_day")?.usageRatio ?? 0) - 0.4) < 1e-9);
    assert.ok(Math.abs((windows.get("organization_estimated_cost_per_day")?.usageRatio ?? 0) - 0.2) < 1e-9);
    assert.equal(snapshot?.pressure?.status, "warning");
    assert.deepEqual(snapshot?.pressure?.reasons, ["estimated_cost_per_day"]);
    assert.equal(snapshot?.pressure?.limitingReason, "estimated_cost_per_day");
    assert.ok(Math.abs((snapshot?.pressure?.maxUsageRatio ?? 0) - 0.8) < 1e-9);

    now += 86_401_000;
    const resetSnapshot = await service.getProviderUsageSnapshot?.(created.draft.agentId, scope(), {
      userId: "user-alice"
    });
    const resetWindows = new Map(resetSnapshot?.windows.map((window) => [window.reason, window]));
    assert.equal(resetWindows.get("estimated_cost_per_day")?.used, 0);
    assert.equal(resetSnapshot?.pressure?.status, "ok");
    assert.equal(resetSnapshot?.pressure?.maxUsageRatio, 0);
  });

it("persists provider usage alerts from default Agent Studio ledger publishing", async () => {
    const persistence = createMemoryPlatformPersistence();
    const serviceOptions: PlatformAgentStudioServiceOptions = {
      runtimeId: "foundry-platform",
      defaultModel: "registered-chat-model",
      toolNames: [],
      modelPricing: {
        "registered-chat-model": {
          currency: "USD" as const,
          inputUsdPerMillionTokens: 2,
          outputUsdPerMillionTokens: 10
        }
      },
      modelRateLimits: {
        "registered-chat-model": {
          estimatedCostUsdPerDay: 0.0001
        }
      },
      chatFactory: () => ({
        async completeWithTools() {
          return {
            content: "Provider usage alert run completed.",
            finishReason: "stop",
            toolCalls: [],
            usage: {
              inputTokens: 20,
              outputTokens: 4,
              totalTokens: 24
            }
          };
        }
      })
    };
    const service = createPlatformAgentStudioService(
      { namespace: "agent-provider-usage-alert-service-test" },
      persistence,
      serviceOptions
    );
    const secondService = createPlatformAgentStudioService(
      { namespace: "agent-provider-usage-alert-service-test" },
      persistence,
      serviceOptions
    );
    const alertTenant = {
      organizationId: "org-provider-alert",
      spaceId: "space-provider-alert"
    };
    const created = await service.create({
      ...scope(),
      ...alertTenant,
      name: "Provider usage alert agent",
      actor: "route-test"
    });
    await service.publish(created.draft.agentId, {
      ...scope(),
      ...alertTenant,
      actor: "route-test"
    });

    const run = await service.run(created.draft.agentId, {
      ...scope(),
      ...alertTenant,
      actor: "route-test",
      input: "Run near daily budget."
    });
    const alerts = await secondService.listProviderUsageAlerts?.(created.draft.agentId, 10, {
      ...scope(),
      ...alertTenant
    });

    assert.equal(run.llm?.cost?.estimatedUsd, 0.00008);
    assert.equal(alerts?.kind, "agent_provider_usage_alerts");
    assert.equal(alerts?.total, 1);
    assert.equal(alerts?.alerts[0]?.reason, "estimated_cost_per_day");
    assert.equal(alerts?.alerts[0]?.agentId, created.draft.agentId);
    assert.equal(alerts?.alerts[0]?.projectId, PROJECT_ID);
    assert.equal(alerts?.alerts[0]?.resourceId, RESOURCE_ID);
    assert.equal(alerts?.alerts[0]?.organizationId, alertTenant.organizationId);
    assert.equal(alerts?.alerts[0]?.spaceId, alertTenant.spaceId);
    assert.equal(alerts?.alerts[0]?.used, 0.00008);
    assert.equal(alerts?.alerts[0]?.limit, 0.0001);
    assert.ok(Math.abs((alerts?.alerts[0]?.usageRatio ?? 0) - 0.8) < 1e-9);
    assert.equal(alerts?.summary?.status, "warning");
    assert.deepEqual(alerts?.summary?.reasons, ["estimated_cost_per_day"]);
    assert.equal(alerts?.summary?.limitingReason, "estimated_cost_per_day");
    assert.equal(alerts?.summary?.warningAlerts, 1);
    assert.equal(alerts?.summary?.criticalAlerts, 0);
  });
});
