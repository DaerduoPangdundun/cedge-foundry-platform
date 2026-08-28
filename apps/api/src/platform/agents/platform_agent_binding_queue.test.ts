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

describe("platform agent job queues", () => {
it("claims and executes queued harness suite jobs through a worker lease", async () => {
    const persistence = createMemoryPlatformPersistence();
    const service = createPlatformAgentStudioService(
      { namespace: "agent-job-worker-test" },
      persistence,
      {
        runtimeId: "foundry-platform",
        defaultModel: "registered-chat-model",
        toolNames: [],
        chatFactory: () => ({
          async completeWithTools() {
            return {
              content: "Worker harness answer includes ontology evidence.",
              finishReason: "stop",
              usage: {
                inputTokens: 6,
                outputTokens: 3,
                totalTokens: 9
              },
              toolCalls: []
            };
          }
        })
      }
    );
    const created = await service.create({
      ...scope(),
      name: "Worker harness agent",
      actor: "route-test"
    });
    const suite = await service.upsertHarnessSuite(created.draft.agentId, {
      ...scope(),
      name: "Worker suite",
      actor: "route-test",
      aggregateExpect: {
        maxProviderCalls: 2,
        maxTotalTokens: 20
      },
      cases: [{
        caseId: "worker-case",
        input: "Run queued suite.",
        runtimeBudget: {
          maxProviderCalls: 2,
          maxTotalTokens: 10
        },
        expect: {
          answerIncludes: ["Worker harness"],
          traceMetadata: [{
            eventType: "read_instructions",
            path: "runtimeBudget.maxProviderCalls",
            equals: 2
          }],
          progressMetadata: [{
            message: "Running harness case worker-case.",
            stage: "case_running",
            path: "caseId",
            equals: "worker-case"
          }],
          runtimeContinuation: {
            consumed: false
          }
        }
      }, {
        caseId: "worker-run-budget-case",
        input: "Run queued suite with job budget.",
        expect: {
          answerIncludes: ["Worker harness"],
          traceMetadata: [{
            eventType: "read_instructions",
            path: "runtimeBudget.maxProviderCalls",
            equals: 3
          }]
        }
      }]
    });
    assert.deepEqual(suite.suite.cases[0]?.runtimeBudget, {
      maxProviderCalls: 2,
      maxTotalTokens: 10
    });
    const enqueued = await service.enqueueHarnessSuiteJob(created.draft.agentId, suite.suite.suiteId, {
      ...scope(),
      actor: "route-test",
      runtimeBudget: {
        maxProviderCalls: 3,
        maxTotalTokens: 10
      }
    });

    const execution = await service.executeNextJob("worker-a", 30_000, scope());
    const completed = await service.getJob(created.draft.agentId, enqueued.job.jobId, scope());
    const idle = await service.executeNextJob("worker-a", 30_000, scope());

    assert.equal(execution.status, "completed");
    assert.equal(execution.job?.jobId, enqueued.job.jobId);
    assert.equal(execution.job?.workerId, undefined);
    assert.equal(execution.job?.status, "completed");
    assert.equal(execution.job?.progress?.stage, "completed");
    assert.equal(execution.job?.progress?.completedSteps, 2);
    assert.equal(execution.job?.progress?.steps[0]?.status, "completed");
    assert.equal(execution.job?.attemptHistory?.[0]?.status, "completed");
    assert.equal(execution.job?.attemptHistory?.[0]?.result?.harnessRunId, execution.harnessRun?.harnessRunId);
    assert.equal(execution.harnessRun?.status, "passed");
    assert.equal(execution.harnessRun?.aggregate?.providerCalls, 2);
    assert.equal(execution.harnessRun?.aggregate?.totalTokens, 18);
    assert.equal(execution.harnessRun?.assertions?.[0]?.id, "harness.max_provider_calls");
    assert.equal(execution.harnessRun?.assertions?.[1]?.id, "harness.max_total_tokens");
    assert.equal(execution.harnessRun?.cases[0]?.assertions.some((assertion) =>
      assertion.id === "progress.metadata.equals" && assertion.passed
    ), true);
    assert.equal(execution.harnessRun?.cases[0]?.assertions.some((assertion) =>
      assertion.id === "runtime_continuation.consumed" && assertion.passed
    ), true);
    assert.equal(execution.harnessRun?.cases[0]?.runtimeBudget.source, "case");
    assert.deepEqual(execution.harnessRun?.cases[0]?.runtimeBudget.budget, {
      maxProviderCalls: 2,
      maxTotalTokens: 10
    });
    assert.equal(execution.harnessRun?.cases[1]?.runtimeBudget.source, "run");
    assert.deepEqual(execution.harnessRun?.cases[1]?.runtimeBudget.budget, {
      maxProviderCalls: 3,
      maxTotalTokens: 10
    });
    assert.deepEqual(enqueued.job.request.runtimeBudget, {
      maxProviderCalls: 3,
      maxTotalTokens: 10
    });
    assert.equal(completed?.harnessRunId, execution.harnessRun?.harnessRunId);
    assert.equal(completed?.attempts, 1);
    assert.equal(completed?.progress?.stage, "completed");
    assert.equal(completed?.progress?.events?.some((event) =>
      event.message === "Running harness case worker-case." &&
      event.metadata?.caseId === "worker-case" &&
      event.metadata?.status === "running"
    ), true);
    assert.equal(idle.status, "idle");
    assert.equal(idle.job, null);
  });

it("sequences high-volume queued agent run tool batches instead of executing every requested tool at once", async () => {
    const checkpointTools = agentCheckpointToolService();
    const service = createPlatformAgentStudioService(
      { namespace: "agent-progress-event-cap-test" },
      createMemoryPlatformPersistence(),
      {
        runtimeId: "foundry-platform",
        defaultModel: "registered-chat-model",
        toolNames: [],
        tools: checkpointTools.service,
        chatFactory: () => ({
          async completeWithTools(_messages, options) {
            if (options?.toolChoice === "none") {
              return {
                content: "Stress run completed after bounded tool execution.",
                finishReason: "stop",
                usage: {
                  inputTokens: 1,
                  outputTokens: 1,
                  totalTokens: 2
                },
                toolCalls: []
              };
            }
            return {
              content: "",
              finishReason: "tool_calls",
              usage: {
                inputTokens: 1,
                outputTokens: 1,
                totalTokens: 2
              },
              toolCalls: Array.from({ length: 110 }, (_value, index) => ({
                id: `tool-call-${index + 1}`,
                name: "agent_query_objects",
                arguments: {
                  query: `stress query ${index + 1}`
                }
              }))
            };
          }
        })
      }
    );
    const created = await service.create({
      ...scope(),
      name: "Progress cap agent",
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
    const enqueued = await service.enqueueRunJob(created.draft.agentId, {
      ...scope(),
      actor: "route-test",
      input: "Run high-volume tool stress.",
      runtimeBudget: {
        maxModelTurns: 1,
        maxToolCalls: 100,
        maxProviderCalls: 5
      }
    });

    const execution = await service.executeNextJob("worker-a", 30_000, scope(), { tools: checkpointTools.service });
    const completed = await service.getJob(created.draft.agentId, enqueued.job.jobId, scope());
    const events = completed?.progress?.events ?? [];

    assert.equal(execution.status, "completed");
    assert.equal(checkpointTools.queryCalls.length, 1);
    assert.ok(events.length <= 100);
    assert.equal(events.some((event) => event.message === "Queued published agent run job."), true);
    assert.equal(events.some((event) => event.message.includes("Queried ontology objects for open maintenance work orders.")), true);
    assert.equal(events.some((event) => event.message.includes("tool-call budget was exhausted")), false);
  });

it("fails queued harness assertions when job progress metadata does not match", async () => {
    const persistence = createMemoryPlatformPersistence();
    const service = createPlatformAgentStudioService(
      { namespace: "agent-job-progress-metadata-failure-test" },
      persistence,
      {
        runtimeId: "foundry-platform",
        defaultModel: "registered-chat-model",
        toolNames: [],
        chatFactory: () => ({
          async completeWithTools() {
            return {
              content: "Progress metadata harness answer.",
              finishReason: "stop",
              toolCalls: []
            };
          }
        })
      }
    );
    const created = await service.create({
      ...scope(),
      name: "Progress metadata harness agent",
      actor: "route-test"
    });
    const suite = await service.upsertHarnessSuite(created.draft.agentId, {
      ...scope(),
      name: "Progress metadata suite",
      actor: "route-test",
      cases: [{
        caseId: "progress-case",
        input: "Run progress metadata assertion.",
        expect: {
          answerIncludes: ["Progress metadata"],
          progressMetadata: [{
            message: "Running harness case progress-case.",
            stage: "case_running",
            path: "caseId",
            equals: "different-case"
          }],
          runtimeContinuation: {
            workItems: [{
              kind: "model_turn",
              nodeId: "agent-plan:model:turn:2",
              turn: 2,
              source: "dispatch"
            }]
          },
          runtimeDynamicSubplan: {
            dynamicNodeIds: ["agent-plan:model:turn:2"]
          },
          runtimeDynamicNodeQueue: {
            itemCount: 1,
            lifecycleKinds: ["owning_agent_run_job"],
            nodeIds: ["agent-plan:model:turn:2"],
            executableNodeIds: ["agent-plan:model:turn:2"],
            standaloneEligibleNodeIds: [],
            kinds: ["model_turn"],
            reasons: ["worker_consumable"],
            standaloneReasons: ["requires_model_loop_context"],
            healthStatus: "info",
            healthReasons: ["running_work"]
          }
        }
      }]
    });
    const enqueued = await service.enqueueHarnessSuiteJob(created.draft.agentId, suite.suite.suiteId, {
      ...scope(),
      actor: "route-test"
    });

    const execution = await service.executeNextJob("worker-a", 30_000, scope());
    const completed = await service.getJob(created.draft.agentId, enqueued.job.jobId, scope());
    const progressAssertion = execution.harnessRun?.cases[0]?.assertions.find((assertion) =>
      assertion.id === "progress.metadata.equals"
    );
    const continuationWorkItemAssertion = execution.harnessRun?.cases[0]?.assertions.find((assertion) =>
      assertion.id === "runtime_continuation.work_items"
    );
    const dynamicSubplanAssertion = execution.harnessRun?.cases[0]?.assertions.find((assertion) =>
      assertion.id === "runtime_dynamic_subplan.exists"
    );
    const dynamicNodeQueueCountAssertion = execution.harnessRun?.cases[0]?.assertions.find((assertion) =>
      assertion.id === "runtime_dynamic_node_queue.item_count"
    );
    const dynamicNodeQueueNodesAssertion = execution.harnessRun?.cases[0]?.assertions.find((assertion) =>
      assertion.id === "runtime_dynamic_node_queue.node_ids"
    );
    const dynamicNodeQueueHealthAssertion = execution.harnessRun?.cases[0]?.assertions.find((assertion) =>
      assertion.id === "runtime_dynamic_node_queue.health_status"
    );
    const dynamicNodeQueueHealthReasonsAssertion = execution.harnessRun?.cases[0]?.assertions.find((assertion) =>
      assertion.id === "runtime_dynamic_node_queue.health_reasons"
    );

    assert.equal(execution.status, "completed");
    assert.equal(execution.job?.status, "completed");
    assert.equal(execution.harnessRun?.status, "failed");
    assert.equal(execution.harnessRun?.failed, 1);
    assert.equal(progressAssertion?.passed, false);
    assert.equal(progressAssertion?.expected, "different-case");
    assert.deepEqual(progressAssertion?.actual, ["progress-case"]);
    assert.equal(continuationWorkItemAssertion?.passed, false);
    assert.deepEqual(continuationWorkItemAssertion?.expected, [{
      kind: "model_turn",
      nodeId: "agent-plan:model:turn:2",
      turn: 2,
      source: "dispatch"
    }]);
    assert.deepEqual(continuationWorkItemAssertion?.actual, []);
    assert.equal(dynamicSubplanAssertion?.passed, false);
    assert.deepEqual(dynamicSubplanAssertion?.expected, {
      dynamicNodeIds: ["agent-plan:model:turn:2"]
    });
    assert.equal(dynamicSubplanAssertion?.actual, undefined);
    assert.equal(dynamicNodeQueueCountAssertion?.passed, false);
    assert.equal(dynamicNodeQueueCountAssertion?.expected, 1);
    assert.equal(dynamicNodeQueueCountAssertion?.actual, 0);
    assert.equal(dynamicNodeQueueNodesAssertion?.passed, false);
    assert.deepEqual(dynamicNodeQueueNodesAssertion?.expected, ["agent-plan:model:turn:2"]);
    assert.deepEqual(dynamicNodeQueueNodesAssertion?.actual, []);
    assert.equal(dynamicNodeQueueHealthAssertion?.passed, false);
    assert.equal(dynamicNodeQueueHealthAssertion?.expected, "info");
    assert.equal(dynamicNodeQueueHealthAssertion?.actual, "ok");
    assert.equal(dynamicNodeQueueHealthReasonsAssertion?.passed, false);
    assert.deepEqual(dynamicNodeQueueHealthReasonsAssertion?.expected, ["running_work"]);
    assert.deepEqual(dynamicNodeQueueHealthReasonsAssertion?.actual, []);
    assert.equal(completed?.progress?.message, "Harness suite job completed with failed assertions.");
    assert.equal(completed?.progress?.steps[0]?.status, "failed");
  });

it("claims and executes queued published agent run jobs through the worker lease", async () => {
    const persistence = createMemoryPlatformPersistence();
    const progressPublications: PlatformAgentJobProgressPublication[] = [];
    let modelCalls = 0;
    let receivedSignal = false;
    const service = createPlatformAgentStudioService(
      { namespace: "agent-run-job-worker-test" },
      persistence,
      {
        runtimeId: "foundry-platform",
        defaultModel: "registered-chat-model",
        toolNames: [],
        jobProgressPublisher: {
          publish(publication) {
            progressPublications.push(publication);
          }
        },
        chatFactory: () => ({
          async completeWithTools(_messages, options) {
            modelCalls += 1;
            receivedSignal = options?.signal instanceof AbortSignal;
            return {
              content: "Async published agent run includes ontology evidence.",
              finishReason: "stop",
              toolCalls: []
            };
          }
        })
      }
    );
    const created = await service.create({
      ...scope(),
      name: "Async run agent",
      actor: "route-test"
    });
    const published = await service.publish(created.draft.agentId, {
      ...scope(),
      actor: "route-test"
    });
    const enqueued = await service.enqueueRunJob(created.draft.agentId, {
      ...scope(),
      actor: "route-test",
      input: "Run async published agent.",
      priority: 65,
      maxAttempts: 2
    });
    const subscribedPublications: PlatformAgentJobProgressPublication[] = [];
    const subscription = await service.subscribeJobProgress?.(
      created.draft.agentId,
      enqueued.job.jobId,
      scope(),
      (publication) => {
        subscribedPublications.push(publication);
      }
    );
    const projectScopedPublications: PlatformAgentJobProgressPublication[] = [];
    const projectSubscription = await service.subscribeJobProgressScope?.(
      {
        organizationId: scope().organizationId,
        spaceId: scope().spaceId,
        projectId: scope().projectId,
        resourceType: "runtime-agent"
      },
      (publication) => {
        projectScopedPublications.push(publication);
      }
    );
    const unrelatedProjectPublications: PlatformAgentJobProgressPublication[] = [];
    const unrelatedProjectSubscription = await service.subscribeJobProgressScope?.(
      {
        organizationId: scope().organizationId,
        spaceId: scope().spaceId,
        projectId: "project-unrelated",
        resourceType: "runtime-agent"
      },
      (publication) => {
        unrelatedProjectPublications.push(publication);
      }
    );

    const execution = await service.executeNextJob("worker-a", 30_000, scope());
    subscription?.unsubscribe();
    projectSubscription?.unsubscribe();
    unrelatedProjectSubscription?.unsubscribe();
    const completed = await service.getJob(created.draft.agentId, enqueued.job.jobId, scope());
    const runs = await service.listRuns(created.draft.agentId, 10, scope());

    assert.equal(enqueued.job.jobType, "agent_run");
    assert.equal(enqueued.job.progress?.stage, "queued");
    assert.equal(enqueued.job.progress?.totalSteps, 3);
    assert.equal(enqueued.job.progress?.events?.length, 1);
    assert.equal(enqueued.job.progress?.events?.[0]?.stage, "queued");
    assert.equal(enqueued.job.progress?.steps[0]?.kind, "agent_run_validation");
    assert.equal(enqueued.job.progress?.steps[1]?.kind, "agent_run_runtime");
    assert.equal(enqueued.job.progress?.steps[2]?.kind, "agent_run_persist");
    assert.equal(enqueued.job.progress?.plan?.planId, "agent-run-plan:v1");
    assert.equal(enqueued.job.progress?.plan?.nodes.length, 10);
    assert.deepEqual(enqueued.job.progress?.plan?.readiness?.readyNodeIds, ["agent-plan:validate"]);
    assert.deepEqual(enqueued.job.progress?.plan?.scheduling?.runnableNodeIds, ["agent-plan:validate"]);
    assert.deepEqual(enqueued.job.progress?.plan?.scheduling?.deferredReadyNodeIds, []);
    assert.equal(enqueued.job.progress?.plan?.scheduling?.maxParallelNodes, 2);
    assert.deepEqual(enqueued.job.progress?.plan?.readiness?.waitingNodeIds, [
      "agent-plan:runtime",
      "agent-plan:schema",
      "agent-plan:memory",
      "agent-plan:model",
      "agent-plan:tools",
      "agent-plan:post-query",
      "agent-plan:final",
      "agent-plan:context",
      "agent-plan:persist"
    ]);
    assert.deepEqual(
      enqueued.job.progress?.plan?.edges.map((edge) => `${edge.fromNodeId}->${edge.toNodeId}`),
      [
        "agent-plan:validate->agent-plan:runtime",
        "agent-plan:runtime->agent-plan:schema",
        "agent-plan:runtime->agent-plan:memory",
        "agent-plan:memory->agent-plan:model",
        "agent-plan:schema->agent-plan:model",
        "agent-plan:model->agent-plan:tools",
        "agent-plan:tools->agent-plan:post-query",
        "agent-plan:post-query->agent-plan:final",
        "agent-plan:final->agent-plan:context",
        "agent-plan:context->agent-plan:persist"
      ]
    );
    assert.equal(execution.status, "completed");
    assert.equal(execution.job?.jobType, "agent_run");
    assert.equal(execution.job?.result?.runId, runs.runs[0]?.runId);
    assert.equal(execution.job?.progress?.stage, "completed");
    assert.equal(execution.job?.progress?.completedSteps, 3);
    assert.equal(execution.job?.progress?.steps[0]?.status, "completed");
    assert.equal(execution.job?.progress?.steps[1]?.status, "completed");
    assert.equal(execution.job?.progress?.steps[2]?.status, "completed");
    assert.equal(execution.job?.attemptHistory?.length, 1);
    assert.equal(execution.job?.attemptHistory?.[0]?.workerId, "worker-a");
    assert.equal(execution.job?.attemptHistory?.[0]?.status, "completed");
    assert.equal(execution.job?.attemptHistory?.[0]?.attempt, 1);
    assert.equal(execution.job?.attemptHistory?.[0]?.result?.runId, runs.runs[0]?.runId);
    assert.ok((execution.job?.progress?.events?.length ?? 0) >= 7);
    assert.equal(execution.job?.progress?.events?.at(-1)?.stage, "completed");
    assert.equal(completed?.progress?.events?.at(-1)?.stage, "completed");
    const progressEvents = execution.job?.progress?.events ?? [];
    const validationRunningIndex = progressEvents.findIndex((event) =>
      event.stepId === "agent-run:validate" &&
      event.stepStatus === "running" &&
      event.message === "Validating published agent scope and ontology bindings."
    );
    const validationCompletedIndex = progressEvents.findIndex((event) =>
      event.stepId === "agent-run:validate" &&
      event.stepStatus === "completed" &&
      event.message === "Published agent validation completed."
    );
    const persistRunningIndex = progressEvents.findIndex((event) =>
      event.stepId === "agent-run:persist" &&
      event.stepStatus === "running" &&
      event.message === "Persisting published agent run result."
    );
    const runtimeRunningIndex = progressEvents.findIndex((event) =>
      event.stepId === "agent-run:runtime" &&
      event.stepStatus === "running" &&
      event.message === "Executing model and configured tools."
    );
    const runtimeCompletedIndex = progressEvents.findIndex((event) =>
      event.stepId === "agent-run:runtime" &&
      event.stepStatus === "completed" &&
      event.message === "Model and tool execution completed."
    );
    const persistCompletedIndex = progressEvents.findIndex((event) =>
      event.stepId === "agent-run:persist" &&
      event.stepStatus === "completed" &&
      event.message === "Published agent run result persisted."
    );
    assert.ok(validationRunningIndex >= 0);
    assert.ok(validationCompletedIndex > validationRunningIndex);
    assert.ok(runtimeRunningIndex > validationCompletedIndex);
    assert.ok(runtimeCompletedIndex > runtimeRunningIndex);
    assert.ok(persistRunningIndex >= 0);
    assert.ok(persistRunningIndex > runtimeCompletedIndex);
    assert.ok(persistCompletedIndex > persistRunningIndex);
    const completedPlanNodes = new Map(execution.job?.progress?.plan?.nodes.map((node) => [node.nodeId, node]));
    assert.equal(completedPlanNodes.get("agent-plan:validate")?.status, "completed");
    assert.equal(completedPlanNodes.get("agent-plan:runtime")?.status, "completed");
    assert.equal(completedPlanNodes.get("agent-plan:schema")?.status, "completed");
    assert.match(completedPlanNodes.get("agent-plan:schema")?.message ?? "", /^(No ontology schema context collection was required before model execution\.|Collected 0 ontology object schema context item\(s\)\.)$/);
    assert.equal(completedPlanNodes.get("agent-plan:memory")?.message, "No long-turn memory retrieval was required before model execution.");
    assert.equal(completedPlanNodes.get("agent-plan:model")?.status, "completed");
    assert.equal(completedPlanNodes.get("agent-plan:tools")?.message, "No model-requested tools were required before persistence.");
    assert.equal(completedPlanNodes.get("agent-plan:post-query")?.message, "No post-query commands were required before persistence.");
    assert.equal(completedPlanNodes.get("agent-plan:final")?.status, "completed");
    assert.equal(completedPlanNodes.get("agent-plan:context")?.message, "Context compaction was not required before persistence.");
    assert.equal(completedPlanNodes.get("agent-plan:persist")?.status, "completed");
    assert.deepEqual(execution.job?.progress?.plan?.readiness?.readyNodeIds, []);
    assert.deepEqual(execution.job?.progress?.plan?.readiness?.waitingNodeIds, []);
    assert.deepEqual(execution.job?.progress?.plan?.readiness?.blockedNodeIds, []);
    assert.deepEqual(execution.job?.progress?.plan?.readiness?.failedNodeIds, []);
    assert.ok(execution.job?.progress?.plan?.readiness?.completedNodeIds.includes("agent-plan:persist"));
    assert.deepEqual(execution.job?.progress?.plan?.scheduling?.runnableNodeIds, []);
    assert.deepEqual(execution.job?.progress?.plan?.scheduling?.deferredReadyNodeIds, []);
    assert.equal(execution.job?.progress?.plan?.scheduling?.concurrencySaturated, false);
    assert.equal(execution.job?.progress?.contextCompaction?.status, "not_required");
    assert.equal(completed?.result?.runId, runs.runs[0]?.runId);
    assert.equal(runs.total, 1);
    assert.equal(runs.runs[0]?.input, "Run async published agent.");
    assert.equal(modelCalls, 1);
    assert.equal(receivedSignal, true);
    assert.equal(progressPublications[0]?.job.jobId, enqueued.job.jobId);
    assert.equal(progressPublications[0]?.progress.stage, "queued");
    assert.equal(progressPublications[0]?.latestEvent?.stage, "queued");
    assert.equal(progressPublications.some((publication) =>
      publication.progress.stage === "running" &&
      publication.latestEvent?.message === "Executing model and configured tools."
    ), true);
    assert.equal(progressPublications.at(-1)?.progress.stage, "completed");
    assert.equal(progressPublications.at(-1)?.terminal, true);
    assert.equal(progressPublications.at(-1)?.latestEvent?.stage, "completed");
    assert.equal(subscribedPublications.length > 0, true);
    assert.equal(subscribedPublications.some((publication) =>
      publication.progress.stage === "running" &&
      publication.latestEvent?.message === "Executing model and configured tools."
    ), true);
    assert.equal(subscribedPublications.at(-1)?.progress.stage, "completed");
    assert.equal(projectScopedPublications.some((publication) =>
      publication.job.jobId === enqueued.job.jobId &&
      publication.progress.stage === "running" &&
      publication.latestEvent?.message === "Executing model and configured tools."
    ), true);
    assert.equal(projectScopedPublications.at(-1)?.progress.stage, "completed");
    assert.equal(unrelatedProjectPublications.length, 0);
  });

it("dedupes progress fanout unless timestamp, stage, or latest event changes", () => {
    const progress = agentJobProgress({
      stage: "running",
      updatedAt: "2026-06-15T00:00:01.000Z",
      events: [{
        eventId: "event-one",
        stage: "running",
        message: "Runtime started.",
        createdAt: "2026-06-15T00:00:01.000Z"
      }]
    });
    const previous = agentJobRecord("agent-progress-fanout-job", { progress });

    assert.equal(platformAgentJobProgressChanged(previous, {
      ...previous,
      progress: { ...progress }
    }), false);
    assert.equal(platformAgentJobProgressChanged(undefined, previous), true);
    assert.equal(platformAgentJobProgressChanged(previous, {
      ...previous,
      progress: undefined
    }), false);
    assert.equal(platformAgentJobProgressChanged(previous, {
      ...previous,
      progress: {
        ...progress,
        updatedAt: "2026-06-15T00:00:02.000Z"
      }
    }), true);
    assert.equal(platformAgentJobProgressChanged(previous, {
      ...previous,
      progress: {
        ...progress,
        stage: "completed"
      }
    }), true);
    assert.equal(platformAgentJobProgressChanged(previous, {
      ...previous,
      progress: {
        ...progress,
        events: [
          ...(progress.events ?? []),
          {
            eventId: "event-two",
            stage: "running",
            message: "Runtime advanced.",
            createdAt: "2026-06-15T00:00:02.000Z"
          }
        ]
      }
    }), true);
  });

it("keeps rapid queued agent jobs in stable newest-first history and FIFO claim order", async () => {
    const service = createPlatformAgentStudioService(
      { namespace: "agent-run-job-stable-order-test" },
      undefined,
      {
        runtimeId: "foundry-platform",
        defaultModel: "registered-chat-model",
        toolNames: [],
        chatFactory: () => ({
          async completeWithTools() {
            return {
              content: "Stable queued run completed.",
              finishReason: "stop",
              toolCalls: []
            };
          }
        })
      }
    );
    const created = await service.create({
      ...scope(),
      name: "Stable queue order agent",
      actor: "route-test"
    });
    const published = await service.publish(created.draft.agentId, {
      ...scope(),
      actor: "route-test"
    });

    const enqueued: Awaited<ReturnType<typeof service.enqueueRunJob>>[] = [];
    for (let index = 0; index < 20; index += 1) {
      enqueued.push(await service.enqueueRunJob(created.draft.agentId, {
        ...scope(),
        actor: "route-test",
        input: `Stable queue run ${index + 1}.`,
        priority: 50,
        maxAttempts: 1
      }));
    }

    const listed = await service.listJobs(created.draft.agentId, 20, scope());
    const execution = await service.executeNextJob("worker-a", 30_000, scope());

    assert.deepEqual(
      listed.jobs.map((job) => job.jobId),
      enqueued.map((item) => item.job.jobId).reverse()
    );
    for (let index = 1; index < enqueued.length; index += 1) {
      assert.ok(enqueued[index - 1].job.queuedAt < enqueued[index].job.queuedAt);
      assert.ok(enqueued[index - 1].job.updatedAt < enqueued[index].job.updatedAt);
    }
    assert.equal(execution.status, "completed");
    assert.equal(execution.job?.jobId, enqueued[0]?.job.jobId);
  });

it("preserves configured plan scheduling parallelism on queued published agent run jobs", async () => {
    const service = createPlatformAgentStudioService(
      { namespace: "agent-run-plan-scheduling-test" },
      undefined,
      {
        runtimeId: "foundry-platform",
        defaultModel: "registered-chat-model",
        toolNames: [],
        agentPlanMaxParallelNodes: 3,
        chatFactory: () => ({
          async completeWithTools() {
            return {
              content: "Plan scheduling configuration is preserved.",
              finishReason: "stop",
              toolCalls: []
            };
          }
        })
      }
    );
    const created = await service.create({
      ...scope(),
      name: "Plan scheduling agent",
      actor: "route-test"
    });
    await service.publish(created.draft.agentId, {
      ...scope(),
      actor: "route-test"
    });
    const enqueued = await service.enqueueRunJob(created.draft.agentId, {
      ...scope(),
      actor: "route-test",
      input: "Check plan scheduling.",
      maxAttempts: 1
    });

    assert.equal(enqueued.job.progress?.plan?.scheduling?.maxParallelNodes, 3);
    assert.deepEqual(enqueued.job.progress?.plan?.scheduling?.runnableNodeIds, ["agent-plan:validate"]);
    assert.deepEqual(enqueued.job.progress?.plan?.scheduling?.deferredReadyNodeIds, []);
  });

it("shares provider request rate limits across queued published agent runs through persistence", async () => {
    const persistence = createMemoryPlatformPersistence();
    let modelCalls = 0;
    const serviceOptions: PlatformAgentStudioServiceOptions = {
      runtimeId: "foundry-platform",
      defaultModel: "registered-chat-model",
      toolNames: [],
      modelRateLimits: {
        "registered-chat-model": {
          requestsPerMinute: 1
        }
      },
      chatFactory: () => ({
        async completeWithTools() {
          modelCalls += 1;
          return {
            content: "Ledger-limited queued run completed.",
            finishReason: "stop",
            toolCalls: []
          };
        }
      })
    };
    const service = createPlatformAgentStudioService(
      { namespace: "agent-run-job-provider-ledger-test" },
      persistence,
      serviceOptions
    );
    const secondService = createPlatformAgentStudioService(
      { namespace: "agent-run-job-provider-ledger-test" },
      persistence,
      serviceOptions
    );
    const created = await service.create({
      ...scope(),
      name: "Provider ledger run agent",
      actor: "route-test"
    });
    await service.publish(created.draft.agentId, {
      ...scope(),
      actor: "route-test"
    });
    const firstJob = await service.enqueueRunJob(created.draft.agentId, {
      ...scope(),
      actor: "route-test",
      input: "First provider ledger run.",
      priority: 90,
      maxAttempts: 1
    });
    const secondJob = await service.enqueueRunJob(created.draft.agentId, {
      ...scope(),
      actor: "route-test",
      input: "Second provider ledger run.",
      priority: 10,
      maxAttempts: 1
    });

    const first = await service.executeNextJob("worker-a", 30_000, scope());
    const second = await secondService.executeNextJob("worker-b", 30_000, scope());
    const savedSecond = await service.getJob(created.draft.agentId, secondJob.job.jobId, scope());
    const runs = await service.listRuns(created.draft.agentId, 10, scope());

    assert.equal(first.status, "completed");
    assert.equal(first.job?.jobId, firstJob.job.jobId);
    assert.equal(second.status, "failed");
    assert.equal(second.job?.jobId, secondJob.job.jobId);
    assert.match(second.job?.error ?? "", /provider requests per minute rate limit exceeded/);
    assert.match(savedSecond?.error ?? "", /provider requests per minute rate limit exceeded/);
    assert.equal(modelCalls, 1);
    assert.equal(runs.total, 1);
    assert.equal(runs.runs[0]?.input, "First provider ledger run.");
  });

it("prefers retryable runtime continuation jobs when claim preference is enabled", async () => {
    const persistence = createMemoryPlatformPersistence();
    const service = createPlatformAgentStudioService(
      { namespace: "agent-runtime-continuation-claim-preference-test" },
      persistence,
      {
        runtimeId: "foundry-platform",
        defaultModel: "registered-chat-model",
        toolNames: [],
        chatFactory: () => ({
          async completeWithTools() {
            return {
              content: "Continuation resumed.",
              finishReason: "stop",
              usage: {
                inputTokens: 1,
                outputTokens: 1,
                totalTokens: 2
              },
              toolCalls: []
            };
          }
        })
      }
    );
    const created = await service.create({
      ...scope(),
      name: "Runtime continuation claim agent",
      actor: "route-test"
    });
    await service.publish(created.draft.agentId, {
      ...scope(),
      actor: "route-test"
    });
    const ordinary = await service.enqueueRunJob(created.draft.agentId, {
      ...scope(),
      actor: "route-test",
      input: "Ordinary job.",
      priority: 50,
      maxAttempts: 1
    });
    const continuation = await service.enqueueRunJob(created.draft.agentId, {
      ...scope(),
      actor: "route-test",
      input: "Continuation job.",
      priority: 50,
      maxAttempts: 2
    });
    const updatedAt = "2026-06-15T00:00:00.000Z";
    const continuationProgress: PlatformAgentJobProgress = {
      ...(continuation.job.progress ?? {
        stage: "queued",
        message: "Queued published agent run job.",
        totalSteps: 0,
        completedSteps: 0,
        failedSteps: 0,
        steps: []
      }),
      updatedAt,
      plan: {
        planId: "agent-run-runtime-continuation-claim-test",
        version: 1,
        updatedAt,
        resumeHint: {
          nodeId: "agent-plan:model:turn:2",
          retryable: true,
          reason: "test retryable continuation",
          attempt: 1,
          maxAttempts: 2,
          updatedAt
        },
        nodes: [{
          nodeId: "agent-plan:model:turn:2",
          kind: "model_turn",
          status: "pending",
          label: "Model turn 2"
        }],
        edges: []
      },
      contextCompaction: {
        version: 1,
        status: "compacted",
        updatedAt,
        reason: "test retryable continuation",
        sourceEventCount: 8,
        retainedEventCount: 2,
        budget: {
          maxEvents: 10,
          maxEvidenceRefs: 5
        },
        summary: {
          objective: "Resume continuation job before ordinary queued work.",
          completedNodeIds: [],
          pendingNodeIds: ["agent-plan:model:turn:2"],
          failedNodeIds: [],
          runningNodeIds: [],
          resumeNodeId: "agent-plan:model:turn:2",
          retryable: true,
          draftVersion: created.draft.version
        }
      }
    };
    await persistence.writeBatch([{
      ...scope(),
      kind: "agent-job.upsert",
      namespace: "agent-runtime-continuation-claim-preference-test",
      job: {
        ...continuation.job,
        progress: continuationProgress
      }
    }]);

    const execution = await service.executeNextJob("worker-a", 30_000, {
      ...scope(),
      preferRuntimeContinuations: true
    });
    const remainingOrdinary = await service.getJob(created.draft.agentId, ordinary.job.jobId, scope());

    assert.notEqual(execution.status, "idle");
    assert.equal(execution.job?.jobId, continuation.job.jobId);
    assert.equal(remainingOrdinary?.status, "queued");
  });

it("claims worker-owned runtime dynamic nodes through the Agent Studio service", async () => {
    const persistence = createMemoryPlatformPersistence();
    const service = createPlatformAgentStudioService(
      { namespace: "agent-runtime-dynamic-service-claim-test" },
      persistence,
      {
        runtimeId: "foundry-platform",
        defaultModel: "registered-chat-model",
        toolNames: []
      }
    );
    const created = await service.create({
      ...scope(),
      name: "Dynamic claim service agent",
      actor: "route-test"
    });
    await service.publish(created.draft.agentId, {
      ...scope(),
      actor: "route-test"
    });
    const enqueued = await service.enqueueRunJob(created.draft.agentId, {
      ...scope(),
      actor: "route-test",
      input: "Continue dynamic node."
    });
    const runningJob = {
      ...enqueued.job,
      status: "running" as const,
      startedAt: "2026-06-15T00:00:00.000Z",
      updatedAt: "2026-06-15T00:00:00.000Z",
      updatedBy: "worker-a",
      workerId: "worker-a",
      leaseUntil: "2999-01-01T00:00:00.000Z",
      attempts: 1,
      progress: dynamicModelTurnProgress()
    };
    await persistence.writeBatch([{
      ...scope(),
      kind: "agent-job.upsert",
      namespace: "agent-runtime-dynamic-service-claim-test",
      job: runningJob
    }]);

    const claim = await service.claimNextRuntimeDynamicNodes?.("worker-a", 30_000, scope());
    const saved = await service.getJob(created.draft.agentId, enqueued.job.jobId, scope());

    assert.equal(claim?.job.jobId, enqueued.job.jobId);
    assert.deepEqual(claim?.claimedWorkItems, [{
      kind: "model_turn",
      nodeId: "agent-plan:model:turn:2",
      source: "durable_dynamic_subplan"
    }]);
    assert.equal(saved?.progress?.plan?.nodes.find((node) => node.nodeId === "agent-plan:model:turn:2")?.status, "running");
    assert.equal(saved?.progress?.events?.some((event) => event.metadata?.kind === "runtime_dynamic_subplan_claim"), true);
  });
});
