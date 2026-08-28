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
  scope,
  verifiedOperationContext
} from "./platform_agent_resource_binding.test_support.js";

describe("platform agent budgets and worker resilience", () => {
it("persists runtime budget policies and applies them across Agent Studio service instances", async () => {
    const persistence = createMemoryPlatformPersistence();
    const serviceOptions = {
      runtimeId: "foundry-platform",
      defaultModel: "registered-chat-model",
      toolNames: [],
      chatFactory: () => ({
        async completeWithTools() {
          return {
            content: "Persisted policy run completed.",
            finishReason: "stop",
            toolCalls: []
          };
        }
      })
    };
    const service = createPlatformAgentStudioService(
      { namespace: "agent-runtime-budget-policy-service-test" },
      persistence,
      serviceOptions
    );
    const secondService = createPlatformAgentStudioService(
      { namespace: "agent-runtime-budget-policy-service-test" },
      persistence,
      serviceOptions
    );
    const created = await service.create({
      ...scope(),
      name: "Runtime budget policy agent",
      actor: "route-test"
    });
    await service.publish(created.draft.agentId, {
      ...scope(),
      actor: "route-test"
    });

    const savedPolicy = await service.upsertRuntimeBudgetPolicy?.(created.draft.agentId, {
      ...scope(),
      actor: "route-test",
      defaultBudget: {
        maxWallClockMs: 30_000
      },
      maximumBudget: {
        maxProviderCalls: 1,
        maxToolCalls: 2
      }
    });
    const loadedPolicy = await secondService.getRuntimeBudgetPolicy?.(created.draft.agentId, scope());
    const run = await secondService.run(created.draft.agentId, {
      ...scope(),
      actor: "route-test",
      input: "Run with persisted policy.",
      runtimeBudget: {
        maxProviderCalls: 5,
        maxToolCalls: 7
      }
    });

    assert.equal(savedPolicy?.kind, "agent_runtime_budget_policy");
    assert.equal(savedPolicy?.record?.updatedBy, "route-test");
    assert.deepEqual(loadedPolicy?.record?.policy, savedPolicy?.record?.policy);
    assert.deepEqual(run.trace[0]?.metadata?.runtimeBudget, {
      maxModelTurns: 15,
      maxProviderCalls: 1,
      maxToolCalls: 2,
      maxWallClockMs: 30000
    });
  });

it("preserves queued published agent runtime budgets through worker execution", async () => {
    const persistence = createMemoryPlatformPersistence();
    const service = createPlatformAgentStudioService(
      { namespace: "agent-run-job-runtime-budget-test" },
      persistence,
      {
        runtimeId: "foundry-platform",
        defaultModel: "registered-chat-model",
        toolNames: [],
        chatFactory: () => ({
          async completeWithTools() {
            return {
              content: "Budgeted queued run completed.",
              finishReason: "stop",
              toolCalls: [],
              usage: {
                inputTokens: 17,
                outputTokens: 6,
                totalTokens: 23
              }
            };
          }
        })
      }
    );
    const created = await service.create({
      ...scope(),
      name: "Budgeted async run agent",
      actor: "route-test"
    });
    await service.publish(created.draft.agentId, {
      ...scope(),
      actor: "route-test"
    });
    const enqueued = await service.enqueueRunJob(created.draft.agentId, {
      ...scope(),
      actor: "route-test",
      input: "Run async published agent with budget.",
      runtimeBudget: {
        maxModelTurns: 2,
        maxProviderCalls: 2,
        maxToolCalls: 3,
        maxWallClockMs: 45_000,
        maxTotalTokens: 100,
        maxEstimatedCostUsd: 0.05
      }
    });

    const execution = await service.executeNextJob("worker-a", 30_000, scope());
    const runs = await service.listRuns(created.draft.agentId, 10, scope());

    assert.deepEqual(enqueued.job.request.runtimeBudget, {
      maxModelTurns: 2,
      maxProviderCalls: 2,
      maxToolCalls: 3,
      maxWallClockMs: 45_000,
      maxTotalTokens: 100,
      maxEstimatedCostUsd: 0.05
    });
    assert.equal(execution.status, "completed");
    assert.deepEqual(execution.agentRun?.trace[0]?.metadata?.runtimeBudget, {
      maxModelTurns: 2,
      maxProviderCalls: 2,
      maxToolCalls: 3,
      maxWallClockMs: 45_000,
      maxTotalTokens: 100,
      maxEstimatedCostUsd: 0.05
    });
    assert.equal(runs.runs[0]?.llm.providerCalls, 1);
    assert.deepEqual(runs.runs[0]?.llm.usage, {
      inputTokens: 17,
      outputTokens: 6,
      totalTokens: 23
    });
  });

it("records runtime-created tool nodes in queued published agent run plans", async () => {
    const persistence = createMemoryPlatformPersistence();
    let modelCalls = 0;
    const tools = queryObjectsToolService();
    const service = createPlatformAgentStudioService(
      { namespace: "agent-run-job-dynamic-plan-test" },
      persistence,
      {
        runtimeId: "foundry-platform",
        defaultModel: "registered-chat-model",
        toolNames: ["agent.query_objects"],
        chatFactory: () => ({
          async completeWithTools() {
            modelCalls += 1;
            if (modelCalls === 1) {
              return {
                content: "",
                finishReason: "tool_calls",
                toolCalls: [{
                  id: "tool-call-one",
                  name: "agent_query_objects",
                  arguments: {
                    query: "open maintenance work orders"
                  }
                }]
              };
            }
            return {
              content: "Open work orders were found through the ontology object query.",
              finishReason: "stop",
              toolCalls: []
            };
          }
        })
      }
    );
    const created = await service.create({
      ...scope(),
      name: "Tool plan agent",
      actor: "route-test"
    });
    await service.publish(created.draft.agentId, {
      ...scope(),
      actor: "route-test"
    });
    const enqueued = await service.enqueueRunJob(created.draft.agentId, {
      ...scope(),
      actor: "route-test",
      input: "Find open work orders."
    });

    const execution = await service.executeNextJob("worker-a", 30_000, scope(), { tools: tools.service });
    const completed = await service.getJob(created.draft.agentId, enqueued.job.jobId, scope());
    const planNodes = new Map(completed?.progress?.plan?.nodes.map((node) => [node.nodeId, node]));
    const planEdges = completed?.progress?.plan?.edges.map((edge) => `${edge.fromNodeId}->${edge.toNodeId}`) ?? [];
    const runtimeSubplanEvents = completed?.progress?.events?.filter((event) =>
      event.metadata?.kind === "runtime_dynamic_subplan"
    ) ?? [];
    const firstRuntimeSubplanEvent = runtimeSubplanEvents.find((event) => {
      const nodeIds = event.metadata?.runtimeSubplanDynamicNodeIds;
      return Array.isArray(nodeIds) && nodeIds.includes("agent-plan:model:turn:1");
    });

    assert.equal(execution.status, "completed");
    assert.equal(modelCalls, 2);
    assert.equal(tools.calls.length, 1);
    assert.equal(tools.calls[0]?.toolName, "agent.query_objects");
    assert.equal(planNodes.get("agent-plan:model:turn:1")?.kind, "model_turn");
    assert.equal(planNodes.get("agent-plan:model:turn:1")?.status, "completed");
    assert.equal(planNodes.get("agent-plan:model:turn:2")?.kind, "model_turn");
    assert.equal(planNodes.get("agent-plan:model:turn:2")?.status, "completed");
    assert.equal(planNodes.get("agent-plan:tools:turn:1")?.kind, "tool_execution");
    assert.equal(planNodes.get("agent-plan:tools:turn:1")?.status, "completed");
    assert.match(planNodes.get("agent-plan:tools:turn:1")?.message ?? "", /Executed 1 model-requested tool call/);
    assert.equal(planNodes.get("agent-plan:tools:turn:2")?.kind, "tool_execution");
    assert.equal(planNodes.get("agent-plan:tools:turn:2")?.status, "completed");
    assert.match(planNodes.get("agent-plan:tools:turn:2")?.message ?? "", /No model-requested tools were required/);
    assert.equal(planNodes.get("agent-plan:tool:agent.query_objects:tool-call-one")?.kind, "tool_execution");
    assert.equal(planNodes.get("agent-plan:tool:agent.query_objects:tool-call-one")?.status, "completed");
    assert.match(planNodes.get("agent-plan:tool:agent.query_objects:tool-call-one")?.message ?? "", /Queried ontology objects/);
    assert.ok(planEdges.includes("agent-plan:model->agent-plan:model:turn:1"));
    assert.ok(planEdges.includes("agent-plan:model->agent-plan:model:turn:2"));
    assert.ok(planEdges.includes("agent-plan:tools->agent-plan:tools:turn:1"));
    assert.ok(planEdges.includes("agent-plan:tools->agent-plan:tools:turn:2"));
    assert.ok(planEdges.includes("agent-plan:model:turn:1->agent-plan:tools:turn:1"));
    assert.ok(planEdges.includes("agent-plan:model:turn:2->agent-plan:tools:turn:2"));
    assert.ok(planEdges.includes("agent-plan:tools->agent-plan:tool:agent.query_objects:tool-call-one"));
    assert.ok(runtimeSubplanEvents.length >= 2);
    assert.deepEqual(firstRuntimeSubplanEvent?.metadata?.runtimeSubplanDynamicNodeIds, [
      "agent-plan:model:turn:1",
      "agent-plan:tools:turn:1"
    ]);
    const firstRunnableDynamicNodeIds = firstRuntimeSubplanEvent?.metadata?.runnableDynamicNodeIds as unknown[] | undefined;
    const firstRunningDynamicNodeIds = firstRuntimeSubplanEvent?.metadata?.runningDynamicNodeIds as unknown[] | undefined;
    assert.equal(
      Boolean(firstRunnableDynamicNodeIds?.includes("agent-plan:model:turn:1")) ||
        Boolean(firstRunningDynamicNodeIds?.includes("agent-plan:model:turn:1")),
      true
    );
  });

it("fails a queued published agent run job when the runtime exceeds the worker lease", async () => {
    const persistence = createMemoryPlatformPersistence();
    const service = createPlatformAgentStudioService(
      { namespace: "agent-run-job-runtime-timeout-test" },
      persistence,
      {
        runtimeId: "foundry-platform",
        defaultModel: "registered-chat-model",
        toolNames: [],
        chatFactory: () => ({
          async completeWithTools(_messages, options) {
            await new Promise<void>((_resolve, reject) => {
              options?.signal?.addEventListener("abort", () => {
                reject(options?.signal?.reason instanceof Error
                  ? options.signal.reason
                  : new Error("aborted"));
              }, { once: true });
            });
            return {
              content: "This answer should time out.",
              finishReason: "stop",
              toolCalls: []
            };
          }
        })
      }
    );
    const created = await service.create({
      ...scope(),
      name: "Runtime timeout agent",
      actor: "route-test"
    });
    await service.publish(created.draft.agentId, {
      ...scope(),
      actor: "route-test"
    });
    const enqueued = await service.enqueueRunJob(created.draft.agentId, {
      ...scope(),
      actor: "route-test",
      input: "Run timeout async agent.",
      maxAttempts: 1
    });

    const execution = await service.executeNextJob("worker-a", 100, scope());
    const failed = await service.getJob(created.draft.agentId, enqueued.job.jobId, scope());
    const runs = await service.listRuns(created.draft.agentId, 10, scope());

    assert.equal(execution.status, "failed");
    assert.equal(execution.job?.status, "failed");
    assert.match(execution.job?.error ?? "", /lease expired/);
    assert.equal(failed?.attemptHistory?.[0]?.status, "failed");
    assert.match(failed?.attemptHistory?.[0]?.error ?? "", /lease expired/);
    assert.equal(failed?.progress?.stage, "failed");
    assert.equal(failed?.progress?.plan?.resumeHint?.retryable, false);
    assert.equal(failed?.progress?.plan?.resumeHint?.nodeId, "agent-plan:model:turn:1");
    assert.match(failed?.progress?.plan?.resumeHint?.reason ?? "", /lease expired/);
    assert.equal(failed?.progress?.contextCompaction?.status, "compacted");
    assert.equal(failed?.progress?.contextCompaction?.summary?.resumeNodeId, "agent-plan:model:turn:1");
    assert.equal(failed?.progress?.contextCompaction?.summary?.retryable, false);
    const failedPlanNodes = new Map(failed?.progress?.plan?.nodes.map((node) => [node.nodeId, node]));
    assert.equal(failedPlanNodes.get("agent-plan:model:turn:1")?.status, "failed");
    assert.equal(failedPlanNodes.get("agent-plan:model:turn:1")?.failure?.retryable, false);
    assert.equal(failedPlanNodes.get("agent-plan:model")?.failure?.retryable, false);
    assert.equal(failedPlanNodes.get("agent-plan:runtime")?.failure?.retryable, false);
    assert.equal(failedPlanNodes.get("agent-plan:context")?.status, "completed");
    assert.ok(failed?.progress?.plan?.readiness?.blockedNodeIds.includes("agent-plan:persist"));
    assert.equal(failed?.progress?.plan?.readiness?.readyNodeIds.includes("agent-plan:persist"), false);
    assert.equal(failed?.result?.runId, undefined);
    assert.equal(runs.total, 0);
  });

it("records retryable plan resume hints when queued published agent runs are requeued", async () => {
    const persistence = createMemoryPlatformPersistence();
    const service = createPlatformAgentStudioService(
      { namespace: "agent-run-job-runtime-requeue-test" },
      persistence,
      {
        runtimeId: "foundry-platform",
        defaultModel: "registered-chat-model",
        toolNames: [],
        chatFactory: () => ({
          async completeWithTools(_messages, options) {
            await new Promise<void>((_resolve, reject) => {
              options?.signal?.addEventListener("abort", () => {
                reject(options?.signal?.reason instanceof Error
                  ? options.signal.reason
                  : new Error("aborted"));
              }, { once: true });
            });
            return {
              content: "This answer should requeue first.",
              finishReason: "stop",
              toolCalls: []
            };
          }
        })
      }
    );
    const created = await service.create({
      ...scope(),
      name: "Runtime requeue agent",
      actor: "route-test"
    });
    await service.publish(created.draft.agentId, {
      ...scope(),
      actor: "route-test"
    });
    const enqueued = await service.enqueueRunJob(created.draft.agentId, {
      ...scope(),
      actor: "route-test",
      input: "Run requeue async agent.",
      maxAttempts: 2
    });

    const execution = await service.executeNextJob("worker-a", 100, scope());
    const requeued = await service.getJob(created.draft.agentId, enqueued.job.jobId, scope());
    const planNodes = new Map(requeued?.progress?.plan?.nodes.map((node) => [node.nodeId, node]));

    assert.equal(execution.status, "requeued");
    assert.equal(requeued?.status, "queued");
    assert.equal(requeued?.attemptHistory?.[0]?.status, "requeued");
    assert.match(requeued?.attemptHistory?.[0]?.error ?? "", /lease expired/);
    assert.equal(requeued?.progress?.stage, "requeued");
    assert.equal(requeued?.progress?.plan?.resumeHint?.retryable, true);
    assert.equal(requeued?.progress?.plan?.resumeHint?.nodeId, "agent-plan:model:turn:1");
    assert.match(requeued?.progress?.plan?.resumeHint?.reason ?? "", /lease expired/);
    assert.equal(requeued?.progress?.contextCompaction?.status, "compacted");
    assert.equal(requeued?.progress?.contextCompaction?.summary?.resumeNodeId, "agent-plan:model:turn:1");
    assert.equal(requeued?.progress?.contextCompaction?.summary?.retryable, true);
    assert.equal(planNodes.get("agent-plan:model:turn:1")?.status, "pending");
    assert.equal(planNodes.get("agent-plan:model:turn:1")?.failure?.retryable, true);
    assert.equal(planNodes.get("agent-plan:model:turn:1")?.failure?.attempt, 1);
    assert.equal(planNodes.get("agent-plan:model:turn:1")?.failure?.maxAttempts, 2);
    assert.equal(planNodes.get("agent-plan:model")?.failure?.retryable, true);
    assert.equal(planNodes.get("agent-plan:runtime")?.failure?.retryable, true);
    assert.equal(planNodes.get("agent-plan:context")?.status, "completed");
    assert.equal(requeued?.progress?.plan?.readiness?.readyNodeIds.includes("agent-plan:persist"), false);
    assert.equal(
      (requeued?.progress?.plan?.readiness?.waitingNodeIds.includes("agent-plan:persist") ||
        requeued?.progress?.plan?.readiness?.blockedNodeIds.includes("agent-plan:persist")),
      true
    );
  });

it("injects compacted resume context into a retried queued published agent run from a fresh worker service", async () => {
    const persistence = createMemoryPlatformPersistence();
    let modelCalls = 0;
    let resumedMessage = "";
    let savedObjectSetLookups = 0;
    let schemaLookups = 0;
    const checkpointTools = agentCheckpointToolService();
    const serviceOptions: PlatformAgentStudioServiceOptions = {
      runtimeId: "foundry-platform",
      defaultModel: "registered-chat-model",
      toolNames: [],
      contextCompactionPolicy: {
        maxEvents: 3,
        maxEvidenceRefs: 5
      },
      contextCompactionInlineMaxBytes: 1,
      chatFactory: () => ({
        async completeWithTools(messages, options) {
          modelCalls += 1;
          if (modelCalls === 1 || modelCalls === 3) {
            return {
              content: "",
              finishReason: "tool_calls",
              toolCalls: [{
                id: `query-work-orders-${modelCalls}`,
                name: "agent_query_objects",
                arguments: {
                  query: "open work orders"
                }
              }]
            };
          }
          if (modelCalls === 2) {
            await new Promise<void>((_resolve, reject) => {
              options?.signal?.addEventListener("abort", () => {
                reject(options?.signal?.reason instanceof Error
                  ? options.signal.reason
                  : new Error("aborted"));
              }, { once: true });
            });
          }
          resumedMessage = messages.map((message) => message.content).join("\n");
          return {
            content: "Retried run continued from compacted context.",
            finishReason: "stop",
            toolCalls: []
          };
        }
      })
    };
    const service = createPlatformAgentStudioService(
      { namespace: "agent-run-job-resume-context-test" },
      persistence,
      serviceOptions
    );
    const created = await service.create({
      ...scope(),
      name: "Resume context agent",
      actor: "route-test"
    });
    await service.update(created.draft.agentId, {
      ...scope(),
      actor: "route-test",
      variables: [{
        variableId: "selected-work-orders",
        kind: "objectSet",
        name: "Selected work orders",
        objectTypeId: "WorkOrder",
        savedObjectSetId: "saved-work-orders"
      }],
      toolBindings: [{
        toolName: "agent.query_objects",
        config: {
          objectTypeIds: ["WorkOrder"]
        }
      }, {
        toolName: "agent.search_long_turn_memory",
        config: {
          datasetId: "video-frame-groups",
          indexId: "platform_long_turn_memory"
        }
      }]
    });
    await service.publish(created.draft.agentId, {
      ...scope(),
      actor: "route-test"
    });
    const enqueued = await service.enqueueRunJob(created.draft.agentId, {
      ...scope(),
      actor: "route-test",
      input: "Run with retry resume context.",
      maxAttempts: 2
    });

    const objects = {
      async getSavedObjectSet() {
        savedObjectSetLookups += 1;
        return {
          ok: true,
          kind: "saved_object_set",
          generatedAt: new Date().toISOString(),
          objectSet: {
            objectSetId: "saved-work-orders",
            projectId: PROJECT_ID,
            resourceId: RESOURCE_ID,
            resourceType: AGENT_RESOURCE_TYPE,
            objectTypeId: "WorkOrder",
            total: 1,
            savedAt: new Date().toISOString()
          }
        };
      },
      async query() {
        schemaLookups += 1;
        return {
          ok: true,
          kind: "object_query",
          generatedAt: new Date().toISOString(),
          objectTypeId: "WorkOrder",
          total: 1,
          items: [{
            objectTypeId: "WorkOrder",
            objectId: "wo-1",
            properties: {
              status: "open",
              priority: 2
            }
          }], page: { limit: Math.max(1, [{
            objectTypeId: "WorkOrder",
            objectId: "wo-1",
            properties: {
              status: "open",
              priority: 2
            }
          }].length), nextCursor: null }
        };
      },
      async objectSet() {
        throw new Error("not used");
      },
      async traverse() {
        throw new Error("not used");
      },
      async search() {
        throw new Error("not used");
      },
      async get() {
        throw new Error("not used");
      }
    } as unknown as PlatformObjectService;

    const first = await service.executeNextJob("worker-a", 100, scope(), {
      ...verifiedOperationContext("route-test"), objects, tools: checkpointTools.service
    });
    const requeued = await service.getJob(created.draft.agentId, enqueued.job.jobId, scope());
    const requeuedPlanNodes = new Map(requeued?.progress?.plan?.nodes.map((node) => [node.nodeId, node]));
    assert.ok(requeued);
    assert.ok(requeued.progress);
    const storedCompaction = await persistence.agents?.loadAgentContextCompaction?.(
      "agent-run-job-resume-context-test",
      enqueued.job.jobId,
      scope()
    );
    const { contextCompaction: _storedContextCompaction, ...progressWithoutCompaction } = requeued.progress;
    await persistence.writeBatch([{
      ...scope(),
      kind: "agent-job.upsert",
      namespace: "agent-run-job-resume-context-test",
      job: {
        ...requeued,
        progress: progressWithoutCompaction
      }
    }]);
    const restartedService = createPlatformAgentStudioService(
      { namespace: "agent-run-job-resume-context-test" },
      persistence,
      serviceOptions
    );
    const second = await restartedService.executeNextJob("worker-b", 30_000, scope(), {
      ...verifiedOperationContext("route-test"), objects, tools: checkpointTools.service
    });
    const completed = await restartedService.getJob(created.draft.agentId, enqueued.job.jobId, scope());
    const runs = await restartedService.listRuns(created.draft.agentId, 10, scope());
    const resumeTrace = second.agentRun?.trace.find((event) => event.type === "resume_context");
    const runtimeSessionStart = second.agentRun?.runtimeSession?.events[0];
    const completedPlanNodes = new Map(completed?.progress?.plan?.nodes.map((node) => [node.nodeId, node]));
    const dispatchEvent = completed?.progress?.events?.find((event) =>
      event.message === "Selected dynamic runtime continuation dispatch: model_turn turn 2."
    );
    const reusedNodeIds = Array.isArray(resumeTrace?.metadata?.reusedNodeIds)
      ? resumeTrace.metadata.reusedNodeIds
      : [];

    assert.equal(first.status, "requeued");
    assert.equal(requeued.progress?.contextCompaction?.status, "compacted");
    assert.equal(requeuedPlanNodes.get("agent-plan:schema")?.status, "completed");
    assert.equal(requeuedPlanNodes.get("agent-plan:memory")?.status, "completed");
    assert.equal(requeuedPlanNodes.get("agent-plan:model:turn:1")?.status, "completed");
    assert.equal(requeuedPlanNodes.get("agent-plan:model:turn:2")?.status, "pending");
    assert.equal(requeued.progress?.contextCompaction?.summary, undefined);
    assert.equal(requeued.progress?.contextCompaction?.storeRef?.kind, "persistence_value");
    assert.equal(storedCompaction?.summary?.modelToolCallCheckpoints?.[0]?.turn, 1);
    assert.equal(storedCompaction?.summary?.modelToolCallCheckpoints?.[0]?.toolCalls[0]?.id, "query-work-orders-1");
    assert.deepEqual(requeued.progress?.contextCompaction?.budget, {
      maxEvents: 3,
      maxEvidenceRefs: 5
    });
    assert.equal(second.status, "completed");
    assert.equal(completed?.status, "completed");
    assert.equal(completed?.attemptHistory?.length, 2);
    assert.equal(completed?.attemptHistory?.[0]?.status, "requeued");
    assert.equal(completed?.attemptHistory?.[1]?.status, "completed");
    assert.equal(completed?.attemptHistory?.[1]?.workerId, "worker-b");
    assert.equal(completed?.progress?.contextCompaction?.status, "consumed");
    assert.equal(completed?.progress?.contextCompaction?.consumedByAttempt, 2);
    assert.equal(completed?.progress?.contextCompaction?.consumedDispatch?.kind, "model_turn");
    assert.deepEqual(completed?.progress?.contextCompaction?.consumedWorkItems, [{
      kind: "model_turn",
      nodeId: "agent-plan:model:turn:2",
      turn: 2,
      source: "dispatch"
    }]);
    assert.equal(runs.total, 1);
    assert.equal(resumeTrace?.status, "completed");
    assert.equal(resumeTrace?.metadata?.resumeNodeId, "agent-plan:model:turn:2");
    assert.equal(resumeTrace?.metadata?.retryable, true);
    assert.equal(resumeTrace?.metadata?.resumeNodeStatus, "runnable");
    assert.equal(resumeTrace?.metadata?.runtimeContinuationDispatchKind, "model_turn");
    assert.equal(resumeTrace?.metadata?.runtimeContinuationDispatchTurn, 2);
    assert.equal(resumeTrace?.metadata?.runtimeContinuationStartTurn, 2);
    assert.equal(runtimeSessionStart?.type, "session/start");
    assert.equal(
      runtimeSessionStart?.type === "session/start"
        ? runtimeSessionStart.payload.resume?.runtimeProfileId
        : undefined,
      "headless_job"
    );
    assert.equal(
      runtimeSessionStart?.type === "session/start"
        ? runtimeSessionStart.payload.resume?.sourceId
        : undefined,
      enqueued.job.jobId
    );
    assert.deepEqual(
      runtimeSessionStart?.type === "session/start"
        ? runtimeSessionStart.payload.resume?.checkpoint.completedNodeIds
        : undefined,
      storedCompaction?.summary?.completedNodeIds
    );
    assert.deepEqual(resumeTrace?.metadata?.runtimeContinuationWorkItems, [{
      kind: "model_turn",
      nodeId: "agent-plan:model:turn:2",
      turn: 2,
      source: "dispatch"
    }]);
    assert.ok(Array.isArray(resumeTrace?.metadata?.runtimeContinuationRunnableNodeIds));
    assert.ok((resumeTrace?.metadata?.runtimeContinuationRunnableNodeIds as unknown[]).includes("agent-plan:model:turn:2"));
    assert.equal(completedPlanNodes.get("agent-plan:model:turn:2")?.status, "completed");
    assert.equal(savedObjectSetLookups, 1);
    assert.equal(schemaLookups, 1);
    assert.equal(checkpointTools.memoryCalls.length, 1);
    assert.equal(checkpointTools.queryCalls.length, 1);
    assert.equal(completed?.progress?.events?.some((event) => event.message === "Reused published agent validation checkpoint."), true);
    assert.equal(completed?.progress?.events?.some((event) => event.message === "Reused 1 ontology object schema context checkpoint item(s)."), true);
    assert.equal(completed?.progress?.events?.some((event) => event.message.startsWith("Reused 1 long-turn memory checkpoint result(s).")), true);
    assert.equal(completed?.progress?.events?.some((event) => event.message.startsWith("Reused read tool checkpoint for agent.query_objects.")), true);
    assert.equal(completed?.progress?.events?.some((event) =>
      event.message === "Selected dynamic runtime continuation dispatch: model_turn turn 2."
    ), true);
    assert.equal(dispatchEvent?.metadata?.kind, "model_turn");
    assert.equal(dispatchEvent?.metadata?.nodeId, "agent-plan:model:turn:2");
    assert.equal(dispatchEvent?.metadata?.turn, 2);
    assert.deepEqual(dispatchEvent?.metadata?.runnableDispatches, [{
      kind: "model_turn",
      nodeId: "agent-plan:model:turn:2",
      turn: 2
    }]);
    assert.deepEqual(dispatchEvent?.metadata?.workItems, [{
      kind: "model_turn",
      nodeId: "agent-plan:model:turn:2",
      turn: 2,
      source: "dispatch"
    }]);
    assert.equal(completedPlanNodes.get("agent-plan:validate")?.resumeCheckpoint?.status, "reused");
    assert.equal(completedPlanNodes.get("agent-plan:validate")?.resumeCheckpoint?.consumedByAttempt, 2);
    assert.ok(reusedNodeIds.includes("agent-plan:validate"));
    assert.match(resumedMessage, /resumeContext/);
    assert.match(resumedMessage, /agent-plan:model:turn:2/);
  });

it("ignores compacted resume context when the published agent version changes before retry", async () => {
    const persistence = createMemoryPlatformPersistence();
    let modelCalls = 0;
    let retriedModelMessages = "";
    const checkpointTools = agentCheckpointToolService();
    const service = createPlatformAgentStudioService(
      { namespace: "agent-run-job-stale-resume-context-test" },
      persistence,
      {
        runtimeId: "foundry-platform",
        defaultModel: "registered-chat-model",
        toolNames: [],
        chatFactory: () => ({
          async completeWithTools(messages, options) {
            modelCalls += 1;
            if (modelCalls === 1) {
              return {
                content: "",
                finishReason: "tool_calls",
                toolCalls: [{
                  id: "query-work-orders-before-version-change",
                  name: "agent_query_objects",
                  arguments: {
                    query: "open work orders"
                  }
                }]
              };
            }
            if (modelCalls === 2) {
              await new Promise<void>((_resolve, reject) => {
                options?.signal?.addEventListener("abort", () => {
                  reject(options?.signal?.reason instanceof Error
                    ? options.signal.reason
                    : new Error("aborted"));
                }, { once: true });
              });
            }
            retriedModelMessages = messages.map((message) => message.content).join("\n");
            return {
              content: "Retried run ignored stale resume context.",
              finishReason: "stop",
              toolCalls: []
            };
          }
        })
      }
    );
    const created = await service.create({
      ...scope(),
      name: "Stale resume context agent",
      actor: "route-test"
    });
    await service.update(created.draft.agentId, {
      ...scope(),
      actor: "route-test",
      variables: [{
        variableId: "selected-work-orders",
        kind: "objectSet",
        name: "Selected work orders",
        objectTypeId: "WorkOrder",
        savedObjectSetId: "saved-work-orders"
      }],
      toolBindings: [{
        toolName: "agent.query_objects",
        config: {
          objectTypeIds: ["WorkOrder"]
        }
      }, {
        toolName: "agent.search_long_turn_memory",
        config: {
          datasetId: "video-frame-groups",
          indexId: "platform_long_turn_memory"
        }
      }]
    });
    await service.publish(created.draft.agentId, {
      ...scope(),
      actor: "route-test"
    });
    const enqueued = await service.enqueueRunJob(created.draft.agentId, {
      ...scope(),
      actor: "route-test",
      input: "Run with stale retry resume context.",
      maxAttempts: 2
    });
    const objects = {
      async getSavedObjectSet() {
        return {
          ok: true,
          kind: "saved_object_set",
          generatedAt: new Date().toISOString(),
          objectSet: {
            objectSetId: "saved-work-orders",
            projectId: PROJECT_ID,
            resourceId: RESOURCE_ID,
            resourceType: AGENT_RESOURCE_TYPE,
            objectTypeId: "WorkOrder",
            total: 1,
            savedAt: new Date().toISOString()
          }
        };
      },
      async query() {
        return {
          ok: true,
          kind: "object_query",
          generatedAt: new Date().toISOString(),
          objectTypeId: "WorkOrder",
          total: 1,
          items: [{
            objectTypeId: "WorkOrder",
            objectId: "wo-1",
            properties: {
              status: "open"
            }
          }], page: { limit: Math.max(1, [{
            objectTypeId: "WorkOrder",
            objectId: "wo-1",
            properties: {
              status: "open"
            }
          }].length), nextCursor: null }
        };
      },
      async objectSet() {
        throw new Error("not used");
      },
      async traverse() {
        throw new Error("not used");
      },
      async search() {
        throw new Error("not used");
      },
      async get() {
        throw new Error("not used");
      }
    } as unknown as PlatformObjectService;

    const first = await service.executeNextJob("worker-a", 100, scope(), {
      ...verifiedOperationContext("route-test"), objects, tools: checkpointTools.service
    });
    const requeued = await service.getJob(created.draft.agentId, enqueued.job.jobId, scope());
    await service.update(created.draft.agentId, {
      ...scope(),
      actor: "route-test",
      name: "Stale resume context agent v2"
    });
    const republished = await service.publish(created.draft.agentId, {
      ...scope(),
      actor: "route-test"
    });
    const second = await service.executeNextJob("worker-b", 30_000, scope(), {
      ...verifiedOperationContext("route-test"), objects, tools: checkpointTools.service
    });
    const completed = await service.getJob(created.draft.agentId, enqueued.job.jobId, scope());
    const runs = await service.listRuns(created.draft.agentId, 10, scope());
    const events = completed?.progress?.events ?? [];

    assert.equal(first.status, "requeued");
    assert.equal(requeued?.progress?.contextCompaction?.status, "compacted");
    assert.notEqual(requeued?.progress?.contextCompaction?.summary?.draftVersion, republished.draft.version);
    assert.equal(second.status, "completed");
    assert.equal(completed?.status, "completed");
    assert.equal(completed?.progress?.contextCompaction?.status, "not_required");
    assert.equal(completed?.progress?.contextCompaction?.consumedDispatch, undefined);
    assert.equal(runs.total, 1);
    assert.equal(runs.runs[0]?.trace.some((event) => event.type === "resume_context"), false);
    assert.equal(events.some((event) =>
      event.message === "Ignored stale compacted resume context because the published agent version changed."
    ), true);
    assert.equal(events.some((event) => event.message === "Reused published agent validation checkpoint."), false);
    assert.equal(events.some((event) => event.message.startsWith("Reused 1 ontology object schema context checkpoint item")), false);
    assert.equal(events.some((event) => event.message.startsWith("Reused 1 long-turn memory checkpoint result")), false);
    assert.equal(events.some((event) => event.message.startsWith("Reused read tool checkpoint for agent.query_objects.")), false);
    assert.equal(checkpointTools.memoryCalls.length, 2);
    assert.equal(checkpointTools.queryCalls.length, 1);
    assert.doesNotMatch(retriedModelMessages, /resumeContext/);
    assert.doesNotMatch(retriedModelMessages, /query-work-orders-before-version-change/);
    assert.equal(modelCalls, 3);
  });

it("resumes a queued published agent run from a compacted tool-batch continuation", async () => {
    const persistence = createMemoryPlatformPersistence();
    let modelCalls = 0;
    const delayedTools = queryObjectsToolService({ delayMs: 500 });
    const resumedTools = queryObjectsToolService();
    const service = createPlatformAgentStudioService(
      { namespace: "agent-run-job-tool-batch-resume-test" },
      persistence,
      {
        runtimeId: "foundry-platform",
        defaultModel: "registered-chat-model",
        toolNames: ["agent.query_objects"],
        chatFactory: () => ({
          async completeWithTools() {
            modelCalls += 1;
            if (modelCalls === 1) {
              return {
                content: "",
                finishReason: "tool_calls",
                toolCalls: [{
                  id: "query-work-orders-resume",
                  name: "agent_query_objects",
                  arguments: {
                    query: "open work orders"
                  }
                }]
              };
            }
            return {
              content: "Tool batch resumed from compacted model tool-call payload.",
              finishReason: "stop",
              toolCalls: []
            };
          }
        })
      }
    );
    const created = await service.create({
      ...scope(),
      name: "Tool-batch resume agent",
      actor: "route-test"
    });
    await service.publish(created.draft.agentId, {
      ...scope(),
      actor: "route-test"
    });
    const enqueued = await service.enqueueRunJob(created.draft.agentId, {
      ...scope(),
      actor: "route-test",
      input: "Resume a tool batch.",
      maxAttempts: 2
    });

    const first = await service.executeNextJob("worker-a", 100, scope(), { tools: delayedTools.service });
    const requeued = await service.getJob(created.draft.agentId, enqueued.job.jobId, scope());
    const requeuedPlanNodes = new Map(requeued?.progress?.plan?.nodes.map((node) => [node.nodeId, node]));
    const second = await service.executeNextJob("worker-b", 30_000, scope(), { tools: resumedTools.service });
    const completed = await service.getJob(created.draft.agentId, enqueued.job.jobId, scope());
    const runs = await service.listRuns(created.draft.agentId, 10, scope());
    const resumeTrace = second.agentRun?.trace.find((event) => event.type === "resume_context");
    const completedPlanNodes = new Map(completed?.progress?.plan?.nodes.map((node) => [node.nodeId, node]));
    const dispatchEvent = completed?.progress?.events?.find((event) =>
      event.message === "Selected dynamic runtime continuation dispatch: tool_batch turn 1 with 1 tool call(s)."
    );
    const dynamicLeaseEvent = completed?.progress?.events?.find((event) =>
      event.metadata?.kind === "runtime_dynamic_subplan_claim"
    );

    assert.equal(first.status, "requeued");
    assert.equal(requeued?.status, "queued");
    assert.equal(requeued?.progress?.plan?.resumeHint?.nodeId, "agent-plan:tools:turn:1");
    assert.equal(requeued?.progress?.contextCompaction?.summary?.resumeNodeId, "agent-plan:tools:turn:1");
    assert.equal(requeued?.progress?.contextCompaction?.summary?.modelToolCallCheckpoints?.[0]?.turn, 1);
    assert.equal(requeued?.progress?.contextCompaction?.summary?.modelToolCallCheckpoints?.[0]?.toolCalls[0]?.id, "query-work-orders-resume");
    assert.equal(requeuedPlanNodes.get("agent-plan:model:turn:1")?.status, "completed");
    assert.equal(requeuedPlanNodes.get("agent-plan:tools:turn:1")?.status, "pending");
    assert.equal(second.status, "completed");
    assert.equal(completed?.status, "completed");
    assert.equal(completed?.progress?.contextCompaction?.status, "consumed");
    assert.equal(completed?.progress?.contextCompaction?.consumedDispatch?.kind, "tool_batch");
    assert.deepEqual(completed?.progress?.contextCompaction?.consumedWorkItems, [{
      kind: "tool_batch",
      nodeId: "agent-plan:tools:turn:1",
      turn: 1,
      toolCallCount: 1,
      source: "dispatch"
    }]);
    assert.equal(modelCalls, 2);
    assert.equal(runs.total, 1);
    assert.equal(runs.runs[0]?.answer, "Tool batch resumed from compacted model tool-call payload.");
    assert.equal(resumeTrace?.metadata?.resumeNodeId, "agent-plan:tools:turn:1");
    assert.equal(resumeTrace?.metadata?.resumeNodeStatus, "runnable");
    assert.equal(resumeTrace?.metadata?.runtimeContinuationDispatchKind, "tool_batch");
    assert.equal(resumeTrace?.metadata?.runtimeContinuationDispatchStatus, "ready");
    assert.equal(resumeTrace?.metadata?.runtimeContinuationDispatchTurn, 1);
    assert.equal(resumeTrace?.metadata?.runtimeContinuationDispatchToolCallCount, 1);
    assert.deepEqual(resumeTrace?.metadata?.runtimeContinuationWorkItems, [{
      kind: "tool_batch",
      nodeId: "agent-plan:tools:turn:1",
      turn: 1,
      toolCallCount: 1,
      source: "dispatch"
    }]);
    assert.equal(completed?.progress?.events?.some((event) =>
      event.message === "Selected dynamic runtime continuation dispatch: tool_batch turn 1 with 1 tool call(s)."
    ), true);
    assert.equal(dispatchEvent?.metadata?.kind, "tool_batch");
    assert.equal(dispatchEvent?.metadata?.nodeId, "agent-plan:tools:turn:1");
    assert.equal(dispatchEvent?.metadata?.turn, 1);
    assert.equal(dispatchEvent?.metadata?.status, "ready");
    assert.equal(dispatchEvent?.metadata?.toolCallCount, 1);
    assert.deepEqual(dispatchEvent?.metadata?.runnableDispatches, [{
      kind: "tool_batch",
      nodeId: "agent-plan:tools:turn:1",
      turn: 1,
      status: "ready",
      toolCallCount: 1
    }]);
    assert.deepEqual(dispatchEvent?.metadata?.workItems, [{
      kind: "tool_batch",
      nodeId: "agent-plan:tools:turn:1",
      turn: 1,
      toolCallCount: 1,
      source: "dispatch"
    }]);
    assert.equal(delayedTools.calls.length, 0);
    assert.equal(resumedTools.calls.length, 1);
    assert.equal(resumedTools.calls[0]?.toolName, "agent.query_objects");
    assert.equal(completedPlanNodes.get("agent-plan:tools:turn:1")?.status, "completed");
    assert.equal(completedPlanNodes.get("agent-plan:tools:turn:1")?.lease?.workerId, "worker-b");
    assert.equal(dynamicLeaseEvent?.metadata?.workerId, "worker-b");
    assert.deepEqual(dynamicLeaseEvent?.metadata?.nodeIds, ["agent-plan:tools:turn:1"]);
    assert.equal(completedPlanNodes.get("agent-plan:model:turn:2")?.status, "completed");
  });

it("extends queued published agent run leases while runtime progress is still flowing", async () => {
    const persistence = createMemoryPlatformPersistence();
    const tools = queryObjectsToolService({ delayMs: 80 });
    let modelCalls = 0;
    const service = createPlatformAgentStudioService(
      { namespace: "agent-run-job-lease-heartbeat-test" },
      persistence,
      {
        runtimeId: "foundry-platform",
        defaultModel: "registered-chat-model",
        toolNames: ["agent.query_objects"],
        chatFactory: () => ({
          async completeWithTools() {
            modelCalls += 1;
            if (modelCalls === 1) {
              return {
                content: "",
                finishReason: "tool_calls",
                toolCalls: [{
                  id: "tool-call-one",
                  name: "agent_query_objects",
                  arguments: {
                    query: "open work orders"
                  }
                }]
              };
            }
            await new Promise((resolve) => setTimeout(resolve, 30));
            return {
              content: "Lease heartbeat allowed the long run to finish.",
              finishReason: "stop",
              toolCalls: []
            };
          }
        })
      }
    );
    const created = await service.create({
      ...scope(),
      name: "Lease heartbeat agent",
      actor: "route-test"
    });
    await service.publish(created.draft.agentId, {
      ...scope(),
      actor: "route-test"
    });
    const enqueued = await service.enqueueRunJob(created.draft.agentId, {
      ...scope(),
      actor: "route-test",
      input: "Run with lease heartbeat.",
      maxAttempts: 1
    });

    const execution = await service.executeNextJob("worker-a", 100, scope(), { tools: tools.service });
    const completed = await service.getJob(created.draft.agentId, enqueued.job.jobId, scope());

    assert.equal(execution.status, "completed");
    assert.equal(completed?.status, "completed");
    assert.equal(completed?.attemptHistory?.[0]?.status, "completed");
    assert.equal(modelCalls, 2);
    assert.equal(tools.calls.length, 1);
    assert.equal(completed?.error, undefined);
  });

it("stops a queued published agent run job when cancellation is observed inside the runtime loop", async () => {
    const persistence = createMemoryPlatformPersistence();
    let service: ReturnType<typeof createPlatformAgentStudioService>;
    let agentId = "";
    let jobId = "";
    let modelCalls = 0;
    service = createPlatformAgentStudioService(
      { namespace: "agent-run-job-runtime-cancel-test" },
      persistence,
      {
        runtimeId: "foundry-platform",
        defaultModel: "registered-chat-model",
        toolNames: [],
        chatFactory: () => ({
          async completeWithTools() {
            modelCalls += 1;
            await service.cancelJob(agentId, jobId, {
              ...scope(),
              actor: "route-test",
              reason: "runtime stop"
            });
            return {
              content: "This answer should not be persisted.",
              finishReason: "stop",
              toolCalls: []
            };
          }
        })
      }
    );
    const created = await service.create({
      ...scope(),
      name: "Runtime cancel agent",
      actor: "route-test"
    });
    agentId = created.draft.agentId;
    await service.publish(created.draft.agentId, {
      ...scope(),
      actor: "route-test"
    });
    const enqueued = await service.enqueueRunJob(created.draft.agentId, {
      ...scope(),
      actor: "route-test",
      input: "Run cancelable async agent."
    });
    jobId = enqueued.job.jobId;

    const execution = await service.executeNextJob("worker-a", 30_000, scope());
    const canceled = await service.getJob(created.draft.agentId, enqueued.job.jobId, scope());
    const runs = await service.listRuns(created.draft.agentId, 10, scope());

    assert.equal(execution.status, "canceled");
    assert.equal(execution.job?.status, "canceled");
    assert.equal(execution.job?.cancelReason, "runtime stop");
    assert.equal(execution.job?.result?.runId, undefined);
    assert.equal(canceled?.progress?.stage, "canceled");
    assert.equal(canceled?.progress?.steps[0]?.status, "completed");
    assert.equal(canceled?.progress?.steps[1]?.status, "canceled");
    assert.equal(canceled?.progress?.steps[2]?.status, "canceled");
    assert.equal(runs.total, 0);
    assert.equal(modelCalls, 1);
  });

it("preserves a running job cancellation instead of completing from a stale worker claim", async () => {
    const persistence = createMemoryPlatformPersistence();
    let service: ReturnType<typeof createPlatformAgentStudioService>;
    let agentId = "";
    let jobId = "";
    let modelCalls = 0;
    service = createPlatformAgentStudioService(
      { namespace: "agent-job-running-cancel-test" },
      persistence,
      {
        runtimeId: "foundry-platform",
        defaultModel: "registered-chat-model",
        toolNames: [],
        chatFactory: () => ({
          async completeWithTools() {
            modelCalls += 1;
            if (modelCalls === 1) {
              await service.cancelJob(agentId, jobId, {
                ...scope(),
                actor: "route-test",
                reason: "stop running"
              });
            }
            return {
              content: "Cancelable harness answer includes ontology evidence.",
              finishReason: "stop",
              toolCalls: []
            };
          }
        })
      }
    );
    const created = await service.create({
      ...scope(),
      name: "Running cancel harness agent",
      actor: "route-test"
    });
    agentId = created.draft.agentId;
    const suite = await service.upsertHarnessSuite(created.draft.agentId, {
      ...scope(),
      name: "Running cancel suite",
      actor: "route-test",
      cases: [{
        caseId: "cancel-first-case",
        input: "Run first queued suite case.",
        expect: {
          answerIncludes: ["Cancelable harness"]
        }
      }, {
        caseId: "cancel-second-case",
        input: "This case should not run after cancellation.",
        expect: {
          answerIncludes: ["second case"]
        }
      }]
    });
    const enqueued = await service.enqueueHarnessSuiteJob(created.draft.agentId, suite.suite.suiteId, {
      ...scope(),
      actor: "route-test"
    });
    jobId = enqueued.job.jobId;

    const execution = await service.executeNextJob("worker-a", 30_000, scope());
    const canceled = await service.getJob(created.draft.agentId, enqueued.job.jobId, scope());
    const harnessRuns = await service.listHarnessRuns(created.draft.agentId, 10, scope());

    assert.equal(execution.status, "canceled");
    assert.equal(execution.job?.status, "canceled");
    assert.equal(execution.job?.cancelReason, "stop running");
    assert.equal(execution.job?.progress?.stage, "canceled");
    assert.equal(execution.job?.progress?.steps[0]?.status, "canceled");
    assert.equal(execution.job?.progress?.steps[1]?.status, "canceled");
    assert.equal(execution.harnessRun, undefined);
    assert.equal(canceled?.status, "canceled");
    assert.equal(canceled?.harnessRunId, undefined);
    assert.equal(canceled?.progress?.stage, "canceled");
    assert.equal(modelCalls, 1);
    assert.equal(harnessRuns.total, 0);
  });
});
