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

describe("platform agent published runs and harnesses", () => {
it("runs published agents with platform awareness and account context search", async () => {
    const projects = awarenessProjectService();
    const persistence = createMemoryPlatformPersistence();
    let observedSearchScope: Record<string, unknown> | undefined;
    const system: PlatformSystemService = {
      health: () => ({ ok: true, runtime: "test", llmConfigured: true }),
      summary: () => ({ ok: true, kind: "platform_system_summary" }),
      search: async (query, limit, _kind, searchScope) => {
        observedSearchScope = searchScope as Record<string, unknown> | undefined;
        return {
          ok: true,
          query,
          limit,
          results: [{
            score: 3,
            kind: "project_resource",
            id: "supply-risk-dashboard",
            title: "Supply risk dashboard",
            context: "Supply Chain Control",
            text: "published run can inspect account-visible dashboard context",
            raw: { projectId: "supply-chain-control" }
          }]
        };
      },
      searchDiagnostics: async () => ({ ok: true, query: "", diagnostics: [] }),
      listSessions: async () => []
    };
    const tools = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "published-agent-awareness-tool-test" },
      persistence,
      { system: () => system }
    );
    let modelCalls = 0;
    let firstModelPayload = "";
    let secondModelPayload = "";
    const service = createPlatformAgentStudioService(
      { namespace: "published-agent-awareness-integration-test" },
      persistence,
      {
        runtimeId: "foundry-platform",
        defaultModel: "registered-chat-model",
        toolNames: [],
        projects,
        tools,
        awareness: createPlatformAgentAwarenessProvider({
          runtimeId: "foundry-platform",
          projects,
          system,
          now: () => new Date("2026-06-19T00:00:00.000Z")
        }),
        chatFactory: () => ({
          async completeWithTools(messages) {
            modelCalls += 1;
            const serialized = JSON.stringify(messages);
            if (modelCalls === 1) {
              firstModelPayload = serialized;
              return {
                content: "",
                finishReason: "tool_calls",
                toolCalls: [{
                  id: "published-search-account-platform-context",
                  name: "agent_search_platform_context",
                  arguments: {
                    query: "published supply risk dashboard",
                    scope: "account",
                    limit: 5
                  }
                }]
              };
            }
            secondModelPayload = serialized;
            return {
              content: "The published agent can see the account-level Supply risk dashboard.",
              finishReason: "stop",
              toolCalls: []
            };
          }
        })
      }
    );
    const created = await service.create({
      ...scope(),
      name: "Published globally aware agent",
      toolBindings: [
        { toolName: PLATFORM_AGENT_LIST_PROJECT_RESOURCES_TOOL_NAME },
        { toolName: PLATFORM_AGENT_SEARCH_CONTEXT_TOOL_NAME }
      ],
      actor: "operator-1"
    });
    await service.publish(created.draft.agentId, {
      ...scope(),
      actor: "operator-1"
    });

    const run = await service.run(created.draft.agentId, {
      ...scope(),
      actor: "operator-1",
      credentialActor: {
        userId: "operator-1",
        username: "operator@example.com",
        displayName: "Operator One",
        organizationId: "org-ops",
        spaceId: "space-ops",
        teamIds: ["ops-team"]
      },
      input: "As a published agent, search my account for supply risk context."
    }, verifiedOperationContext());
    const awarenessTrace = run.trace.find((event) => event.type === "read_instructions")?.metadata?.platformAwareness as Record<string, unknown> | undefined;

    assert.equal(run.status, "completed");
    assert.equal(run.answer, "The published agent can see the account-level Supply risk dashboard.");
    assert.equal(modelCalls, 2);
    assert.match(firstModelPayload, /Scope is limited to the current project by default/);
    assert.match(firstModelPayload, /Lightweight platform catalog signals/);
    assert.match(secondModelPayload, /Supply risk dashboard/);
    assert.equal(run.toolCalls.length, 1);
    assert.equal(run.toolCalls[0]?.name, "agent.search_platform_context");
    assert.equal(run.toolCalls[0]?.ok, true, JSON.stringify(run.toolCalls[0]));
    assert.deepEqual(observedSearchScope, {
      actor: "operator-1",
      organizationId: "org-agent-resource-binding-test",
      spaceId: "space-agent-resource-binding-test",
      actorGroups: ["ops-team"],
      projectId: PROJECT_ID,
      resourceId: RESOURCE_ID,
      resourceType: AGENT_RESOURCE_TYPE
    });
    assert.equal((run.toolCalls[0]?.resultPreview as { scope?: string } | undefined)?.scope, "current_project");
    assert.equal(awarenessTrace?.organizationId, "org-ops");
    assert.equal(awarenessTrace?.spaceId, "space-ops");
    assert.equal(awarenessTrace?.accountProjectCount, 1);
    assert.equal(awarenessTrace?.globalIndexResultCount, 1);
  });

it("executes queued published agent jobs with platform awareness and account context search", async () => {
    const projects = awarenessProjectService();
    const persistence = createMemoryPlatformPersistence();
    let observedSearchScope: Record<string, unknown> | undefined;
    const system: PlatformSystemService = {
      health: () => ({ ok: true, runtime: "test", llmConfigured: true }),
      summary: () => ({ ok: true, kind: "platform_system_summary" }),
      search: async (query, limit, _kind, searchScope) => {
        observedSearchScope = searchScope as Record<string, unknown> | undefined;
        return {
          ok: true,
          query,
          limit,
          results: [{
            score: 4,
            kind: "project_resource",
            id: "supply-risk-dashboard",
            title: "Supply risk dashboard",
            context: "Supply Chain Control",
            text: "queued published worker can inspect account-visible dashboard context",
            raw: { projectId: "supply-chain-control" }
          }]
        };
      },
      searchDiagnostics: async () => ({ ok: true, query: "", diagnostics: [] }),
      listSessions: async () => []
    };
    const tools = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "queued-published-agent-awareness-tool-test" },
      persistence,
      { system: () => system }
    );
    let modelCalls = 0;
    let firstModelPayload = "";
    let secondModelPayload = "";
    const service = createPlatformAgentStudioService(
      { namespace: "queued-published-agent-awareness-integration-test" },
      persistence,
      {
        runtimeId: "foundry-platform",
        defaultModel: "registered-chat-model",
        toolNames: [],
        projects,
        tools,
        awareness: createPlatformAgentAwarenessProvider({
          runtimeId: "foundry-platform",
          projects,
          system,
          now: () => new Date("2026-06-19T00:00:00.000Z")
        }),
        resolveObjectSecurityPrincipal: async (actor) => ({
          id: actor,
          groups: ["ops-team"],
          source: "verified_session"
        }),
        chatFactory: () => ({
          async completeWithTools(messages) {
            modelCalls += 1;
            const serialized = JSON.stringify(messages);
            if (modelCalls === 1) {
              firstModelPayload = serialized;
              return {
                content: "",
                finishReason: "tool_calls",
                toolCalls: [{
                  id: "queued-search-account-platform-context",
                  name: "agent_search_platform_context",
                  arguments: {
                    query: "queued supply risk dashboard",
                    scope: "account",
                    limit: 5
                  }
                }]
              };
            }
            secondModelPayload = serialized;
            return {
              content: "The queued published agent can see the account-level Supply risk dashboard.",
              finishReason: "stop",
              toolCalls: []
            };
          }
        })
      }
    );
    const created = await service.create({
      ...scope(),
      name: "Queued globally aware agent",
      toolBindings: [
        { toolName: PLATFORM_AGENT_LIST_PROJECT_RESOURCES_TOOL_NAME },
        { toolName: PLATFORM_AGENT_SEARCH_CONTEXT_TOOL_NAME }
      ],
      actor: "operator-1"
    });
    await service.publish(created.draft.agentId, {
      ...scope(),
      actor: "operator-1"
    });
    const enqueued = await service.enqueueRunJob(created.draft.agentId, {
      ...scope(),
      actor: "operator-1",
      credentialActor: {
        userId: "operator-1",
        username: "operator@example.com",
        displayName: "Operator One",
        organizationId: "org-ops",
        spaceId: "space-ops",
        teamIds: ["ops-team"]
      },
      input: "As a queued published agent, search my account for supply risk context.",
      priority: 80
    });
    assert.deepEqual(enqueued.job.request.credentialActor, {
      userId: "operator-1",
      username: "operator@example.com",
      displayName: "Operator One",
      organizationId: "org-ops",
      spaceId: "space-ops",
      teamIds: ["ops-team"]
    });

    const execution = await service.executeNextJob("worker-a", 30_000, scope());
    const runs = await service.listRuns(created.draft.agentId, 10, scope());
    const completed = await service.getJob(created.draft.agentId, enqueued.job.jobId, scope());
    const run = execution.agentRun;
    const awarenessTrace = run?.trace.find((event) => event.type === "read_instructions")?.metadata?.platformAwareness as Record<string, unknown> | undefined;

    assert.equal(execution.status, "completed");
    assert.equal(completed?.status, "completed");
    assert.equal(run?.answer, "The queued published agent can see the account-level Supply risk dashboard.");
    assert.equal(modelCalls, 2);
    assert.match(firstModelPayload, /Scope is limited to the current project by default/);
    assert.match(firstModelPayload, /Lightweight platform catalog signals/);
    assert.match(secondModelPayload, /Supply risk dashboard/);
    assert.equal(run?.toolCalls.length, 1);
    assert.equal(run?.toolCalls[0]?.name, "agent.search_platform_context");
    assert.equal(run?.toolCalls[0]?.ok, true, JSON.stringify(run?.toolCalls[0]));
    assert.equal(
      run?.sessionLogEvents?.find((event) => event.content.event_name === "session_metadata")
        ?.content.payload.runtime_profile_id,
      "headless_job"
    );
    const runtimeLineageEvent = completed?.progress?.events?.find((event) =>
      typeof event.metadata?.runtimeSessionId === "string"
    );
    assert.equal(runtimeLineageEvent?.metadata?.runtimeProfileId, "headless_job");
    assert.equal(
      runtimeLineageEvent?.metadata?.runtimeSessionId,
      run?.sessionLogEvents?.find((event) => event.content.event_name === "session_metadata")
        ?.content.payload.runtime_session_id
    );
    assert.equal(runs.runs[0]?.toolCalls.length, 1);
    assert.equal(runs.runs[0]?.toolCalls[0]?.name, "agent.search_platform_context");
    assert.equal(runs.runs[0]?.toolCalls[0]?.ok, true);
    assert.equal(runs.runs[0]?.toolCalls[0]?.resultPreview, undefined);
    assert.deepEqual(observedSearchScope, {
      actor: "operator-1",
      organizationId: "org-agent-resource-binding-test",
      spaceId: "space-agent-resource-binding-test",
      actorGroups: ["ops-team"],
      projectId: PROJECT_ID,
      resourceId: RESOURCE_ID,
      resourceType: AGENT_RESOURCE_TYPE
    });
    assert.equal((run?.toolCalls[0]?.resultPreview as { scope?: string } | undefined)?.scope, "current_project");
    assert.equal(awarenessTrace?.organizationId, "org-ops");
    assert.equal(awarenessTrace?.spaceId, "space-ops");
    assert.equal(awarenessTrace?.accountProjectCount, 1);
    assert.equal(awarenessTrace?.globalIndexResultCount, 1);
  });

it("runs deterministic harness cases against a scoped agent draft", async () => {
    const service = createPlatformAgentStudioService(
      { namespace: "agent-harness-test" },
      undefined,
      {
        runtimeId: "foundry-platform",
        defaultModel: "registered-chat-model",
        toolNames: [],
        chatFactory: () => ({
          async completeWithTools() {
            return {
              content: "Harness answer cites torque drift and maintenance evidence.",
              finishReason: "stop",
              usage: {
                inputTokens: 8,
                outputTokens: 4,
                totalTokens: 12
              },
              toolCalls: []
            };
          }
        })
      }
    );
    const created = await service.create({
      ...scope(),
      name: "Harnessed agent",
      actor: "route-test"
    });

    const harness = await service.runHarness(created.draft.agentId, {
      ...scope(),
      actor: "route-test",
      runtimeBudget: {
        maxProviderCalls: 4,
        maxTotalTokens: 20
      },
      aggregateExpect: {
        maxProviderCalls: 3,
        maxTotalTokens: 80
      },
      cases: [
        {
          caseId: "answer-evidence",
          input: "Summarize torque drift.",
          runtimeBudget: {
            maxProviderCalls: 2,
            maxTotalTokens: 20
          },
          expect: {
            answerIncludes: ["torque drift"],
            traceEventTypes: ["model_answer"],
            traceMetadata: [{
              eventType: "read_instructions",
              path: "runtimeBudget.maxProviderCalls",
              equals: 2
            }, {
              eventType: "model_answer",
              path: "finishReason",
              contains: "sto"
            }],
            maxToolCalls: 0,
            noToolErrors: true
          }
        },
        {
          caseId: "missing-tool",
          input: "Force a missing tool assertion.",
          expect: {
            toolNames: ["agent.query_objects"]
          }
        },
        {
          caseId: "missing-resume-context",
          input: "Force a missing resume context assertion.",
          expect: {
            traceEventTypes: ["resume_context"]
          }
        },
        {
          caseId: "invalid-trace-metadata",
          input: "Force an invalid trace metadata assertion.",
          expect: {
            traceMetadata: [{
              eventType: "read_instructions",
              path: "runtimeBudget.maxProviderCalls"
            }] as never
          }
        },
        {
          caseId: "runtime-budget-observed",
          input: "Check harness runtime consumption.",
          expect: {
            traceMetadata: [{
              eventType: "read_instructions",
              path: "runtimeBudget.maxProviderCalls",
              equals: 4
            }],
            maxProviderCalls: 1,
            maxTotalTokens: 20
          }
        },
        {
          caseId: "missing-context-compaction",
          input: "Force a missing context compaction assertion.",
          expect: {
            contextCompaction: {
              status: "consumed",
              resumeNodeId: "agent-plan:model:turn:2",
              reusedCheckpointNodeIds: ["agent-plan:validate"]
            }
          }
        }
      ]
    });

    assert.equal(harness.kind, "agent_harness_run");
    assert.equal(harness.status, "failed");
    assert.equal(harness.total, 6);
    assert.equal(harness.passed, 2);
    assert.equal(harness.failed, 4);
    assert.equal(harness.aggregate?.providerCalls, 6);
    assert.equal(harness.aggregate?.totalTokens, 72);
    assert.equal(harness.assertions?.[0]?.id, "harness.max_provider_calls");
    assert.equal(harness.assertions?.[0]?.passed, false);
    assert.equal(harness.assertions?.[1]?.id, "harness.max_total_tokens");
    assert.equal(harness.assertions?.[1]?.passed, true);
    assert.equal(harness.cases[0]?.passed, true);
    assert.equal(harness.cases[0]?.runtimeBudget.source, "case");
    assert.deepEqual(harness.cases[0]?.runtimeBudget.budget, {
      maxProviderCalls: 2,
      maxTotalTokens: 20
    });
    assert.equal(harness.cases[0]?.assertions[1]?.id, "trace.event");
    assert.equal(harness.cases[0]?.assertions[2]?.id, "trace.metadata.equals");
    assert.deepEqual(harness.cases[0]?.assertions[2]?.actual, [2]);
    assert.equal(harness.cases[0]?.assertions[3]?.id, "trace.metadata.contains");
    assert.deepEqual(harness.cases[0]?.assertions[3]?.actual, ["stop"]);
    assert.equal(harness.cases[1]?.passed, false);
    assert.equal(harness.cases[1]?.assertions[0]?.id, "tool.called");
    assert.equal(harness.cases[2]?.passed, false);
    assert.equal(harness.cases[2]?.assertions[0]?.id, "trace.event");
    assert.equal(harness.cases[2]?.assertions[0]?.expected, "resume_context");
    assert.equal(harness.cases[3]?.passed, false);
    assert.equal(harness.cases[3]?.assertions[0]?.id, "trace.metadata.expectation");
    assert.equal(harness.cases[4]?.passed, true);
    assert.equal(harness.cases[4]?.runtimeBudget.source, "run");
    assert.deepEqual(harness.cases[4]?.runtimeBudget.budget, {
      maxProviderCalls: 4,
      maxTotalTokens: 20
    });
    assert.equal(harness.cases[4]?.assertions[0]?.id, "trace.metadata.equals");
    assert.deepEqual(harness.cases[4]?.assertions[0]?.actual, [4]);
    assert.equal(harness.cases[4]?.assertions[1]?.id, "llm.max_provider_calls");
    assert.equal(harness.cases[4]?.assertions[2]?.id, "llm.max_total_tokens");
    assert.equal(harness.cases[5]?.passed, false);
    assert.equal(harness.cases[5]?.assertions[0]?.id, "context_compaction.exists");
  });

it("asserts terminal dynamic-node evidence without treating it as active backlog", () => {
    const run = {
      ok: true,
      kind: "agent_test_run",
      generatedAt: "2026-06-16T00:00:00.000Z",
      runId: "test-run-terminal-evidence",
      agentId: "agent-terminal-evidence",
      projectId: PROJECT_ID,
      resourceId: RESOURCE_ID,
      resourceType: AGENT_RESOURCE_TYPE,
      projectBinding: scope().projectBinding,
      status: "completed",
      input: "Check terminal dynamic-node evidence.",
      answer: "Terminal dynamic-node evidence is inspectable.",
      toolCalls: [],
      trace: [],
      validation: {
        ok: true,
        generatedAt: "2026-06-16T00:00:00.000Z",
        summary: {
          variables: 0,
          objectSetVariables: 0,
          savedObjectSets: 0,
          errors: 0,
          warnings: 0
        },
        issues: []
      },
      llm: {
        used: false,
        dryRun: true,
        model: "registered-chat-model"
      },
      audit: {
        actor: "route-test",
        persisted: false,
        variables: 0,
        objectSets: 0
      }
    } satisfies PlatformAgentTestRunResponse;
    const queue = {
      ok: true,
      kind: "agent_runtime_dynamic_node_queue",
      generatedAt: "2026-06-16T00:00:00.000Z",
      total: 0,
      projectId: PROJECT_ID,
      resourceId: RESOURCE_ID,
      resourceType: AGENT_RESOURCE_TYPE,
      summary: emptyRuntimeDynamicNodeQueueSummary(),
      health: {
        status: "ok",
        reasons: []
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
      items: [],
      terminalEvidence: [{
        queueItemId: "runtime-dynamic-node:owner-job-1:agent-plan:tool:inspect-bearing:call-1",
        ownerJobId: "owner-job-1",
        agentId: "agent-terminal-evidence",
        projectId: PROJECT_ID,
        resourceId: RESOURCE_ID,
        resourceType: AGENT_RESOURCE_TYPE,
        nodeId: "agent-plan:tool:inspect-bearing:call-1",
        kind: "tool_call",
        status: "completed",
        reason: "worker_consumable",
        priority: 80,
        queuedAt: "2026-06-16T00:00:00.000Z",
        updatedAt: "2026-06-16T00:00:05.000Z",
        storage: "platform_agent_runtime_dynamic_nodes",
        terminalAuthority: "owning_agent_run_job"
      }, {
        queueItemId: "runtime-dynamic-node:owner-job-2:agent-plan:model:turn:2",
        ownerJobId: "owner-job-2",
        agentId: "agent-terminal-evidence",
        projectId: PROJECT_ID,
        resourceId: RESOURCE_ID,
        resourceType: AGENT_RESOURCE_TYPE,
        nodeId: "agent-plan:model:turn:2",
        kind: "model_turn",
        status: "failed",
        reason: "worker_consumable",
        priority: 70,
        queuedAt: "2026-06-16T00:00:01.000Z",
        updatedAt: "2026-06-16T00:00:06.000Z",
        storage: "platform_agent_runtime_dynamic_nodes",
        terminalAuthority: "owning_agent_run_job"
      }]
    } satisfies PlatformAgentRuntimeDynamicNodeQueueResponse;

    const assertions = evaluateAgentHarnessCase({
      caseId: "terminal-evidence",
      input: "Check terminal dynamic-node evidence.",
      expect: {
        runtimeDynamicNodeQueue: {
          itemCount: 0,
          terminalItems: 0,
          terminalEvidenceNodeIds: [
            "agent-plan:tool:inspect-bearing:call-1",
            "agent-plan:model:turn:2"
          ],
          terminalEvidenceOwnerJobIds: ["owner-job-1", "owner-job-2"],
          terminalEvidenceKinds: ["tool_call", "model_turn"],
          terminalEvidenceStatuses: ["completed", "failed"],
          terminalEvidenceSummaryStatus: "critical",
          terminalEvidenceSummaryReasons: ["completed_terminal_evidence", "failed_terminal_evidence"],
          terminalEvidenceItems: 2,
          terminalEvidenceOwnerJobs: 2,
          terminalEvidenceCompletedItems: 1,
          terminalEvidenceFailedItems: 1,
          terminalEvidenceCanceledItems: 0
        }
      }
    }, run, undefined, undefined, queue);

    assert.deepEqual(assertions.map((assertion) => assertion.id), [
      "runtime_dynamic_node_queue.item_count",
      "runtime_dynamic_node_queue.terminal_items",
      "runtime_dynamic_node_queue.terminal_evidence_summary_status",
      "runtime_dynamic_node_queue.terminal_evidence_items",
      "runtime_dynamic_node_queue.terminal_evidence_owner_jobs",
      "runtime_dynamic_node_queue.terminal_evidence_completed_items",
      "runtime_dynamic_node_queue.terminal_evidence_failed_items",
      "runtime_dynamic_node_queue.terminal_evidence_canceled_items",
      "runtime_dynamic_node_queue.terminal_evidence_node_ids",
      "runtime_dynamic_node_queue.terminal_evidence_owner_job_ids",
      "runtime_dynamic_node_queue.terminal_evidence_kinds",
      "runtime_dynamic_node_queue.terminal_evidence_statuses",
      "runtime_dynamic_node_queue.terminal_evidence_summary_reasons"
    ]);
    assert.deepEqual(assertions.map((assertion) => assertion.passed), [
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true
    ]);
  });

it("persists scoped harness runs for later list and detail reads", async () => {
    const memoryPersistence = createMemoryPlatformPersistence();
    const batches: PlatformPersistenceWriteOperation[][] = [];
    const persistence: PlatformPersistenceService = {
      ...memoryPersistence,
      writeBatch: async (operations) => {
        batches.push(operations);
        await memoryPersistence.writeBatch(operations);
      }
    };
    const service = createPlatformAgentStudioService(
      { namespace: "agent-harness-history-test" },
      persistence,
      {
        runtimeId: "foundry-platform",
        defaultModel: "registered-chat-model",
        toolNames: [],
        chatFactory: () => ({
          async completeWithTools() {
            return {
              content: "Durable harness answer includes ontology evidence.",
              finishReason: "stop",
              toolCalls: []
            };
          }
        })
      }
    );
    const harnessTenant = { organizationId: "org-harness", spaceId: "space-harness" };
    const created = await service.create({
      ...scope(),
      ...harnessTenant,
      name: "Harness history agent",
      actor: "route-test"
    });

    const harness = await service.runHarness(created.draft.agentId, {
      ...scope(),
      ...harnessTenant,
      actor: "route-test",
      cases: [{
        caseId: "durable-answer",
        input: "Run durable harness case.",
        expect: {
          answerIncludes: ["Durable harness"]
        }
      }]
    });
    const listed = await service.listHarnessRuns(created.draft.agentId, 10, { ...scope(), ...harnessTenant });
    const detail = await service.getHarnessRun(created.draft.agentId, harness.harnessRunId, { ...scope(), ...harnessTenant });
    await assert.rejects(
      service.listHarnessRuns(created.draft.agentId, 10, {
        ...scope(),
        organizationId: "org-other",
        spaceId: "space-other"
      }),
      /agent draft not found/
    );

    assert.equal(harness.status, "passed");
    assert.equal(harness.cases[0]?.runtimeBudget.source, "default");
    assert.equal(harness.cases[0]?.runtimeBudget.budget, undefined);
    assert.equal(listed.total, 1);
    assert.equal(listed.runs[0]?.harnessRunId, harness.harnessRunId);
    assert.equal(listed.runs[0]?.projectId, PROJECT_ID);
    assert.equal(listed.runs[0]?.organizationId, harnessTenant.organizationId);
    assert.equal(listed.runs[0]?.spaceId, harnessTenant.spaceId);
    assert.equal(listed.runs[0]?.cases[0]?.runtimeBudget.source, "default");
    assert.equal(detail?.harnessRunId, harness.harnessRunId);
    assert.equal(detail?.actor, "route-test");
    assert.equal(detail?.cases[0]?.runtimeBudget.source, "default");
    const harnessBatch = batches.find((batch) =>
      batch.some((operation) => operation.kind === "agent-harness-run.upsert")
    );
    assert.deepEqual(harnessBatch?.map((operation) => operation.kind), [
      "agent-harness-run.upsert",
      "event.append"
    ]);
  });

it("keeps repeated published run storage scoped, ordered, and bounded", async () => {
    const persistence = createMemoryPlatformPersistence();
    let modelCalls = 0;
    const service = createPlatformAgentStudioService(
      { namespace: "agent-repeated-run-storage-test" },
      persistence,
      {
        runtimeId: "foundry-platform",
        defaultModel: "registered-chat-model",
        toolNames: [],
        chatFactory: () => ({
          async completeWithTools() {
            modelCalls += 1;
            return {
              content: `Repeated run answer ${modelCalls}.`,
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
      name: "Repeated run agent",
      actor: "route-test"
    });
    const published = await service.publish(created.draft.agentId, {
      ...scope(),
      actor: "route-test"
    });
    const createdRuns: PlatformAgentRunResponse[] = [];
    for (let index = 0; index < 30; index += 1) {
      const run = await service.run(created.draft.agentId, {
        ...scope(),
        actor: "route-test",
        input: `Run repeated storage case ${index + 1}.`
      });
      createdRuns.push(run);
    }

    const listed = await service.listRuns(created.draft.agentId, 10, scope());
    const allRuns = await service.listRuns(created.draft.agentId, 30, scope());
    const latestExpected = createdRuns.slice(-10).reverse().map((run) => run.runId);

    assert.equal(modelCalls, 30);
    assert.equal(listed.total, 10);
    assert.deepEqual(listed.runs.map((run) => run.runId), latestExpected);
    assert.equal(createdRuns.every((run, index) =>
      index === 0 || run.generatedAt > createdRuns[index - 1].generatedAt
    ), true);
    assert.equal(listed.runs.every((run) => run.projectId === PROJECT_ID && run.resourceId === RESOURCE_ID), true);
    await assert.rejects(
      () => service.listRuns(created.draft.agentId, 10, scope({ resourceId: "other-resource" })),
      /agent draft not found/
    );
    assert.equal(allRuns.total, 30);
    assert.equal(allRuns.runs.at(-1)?.runId, createdRuns[0]?.runId);
    assert.equal(allRuns.runs.at(-1)?.answer, "Repeated run answer 1.");
  });

it("persists named harness suites and runs them against the scoped draft", async () => {
    const persistence = createMemoryPlatformPersistence();
    const service = createPlatformAgentStudioService(
      { namespace: "agent-harness-suite-test" },
      persistence,
      {
        runtimeId: "foundry-platform",
        defaultModel: "registered-chat-model",
        toolNames: [],
        chatFactory: () => ({
          async completeWithTools() {
            return {
              content: "Suite harness answer includes ontology evidence.",
              finishReason: "stop",
              toolCalls: []
            };
          }
        })
      }
    );
    const created = await service.create({
      ...scope(),
      name: "Harness suite agent",
      actor: "route-test"
    });

    const saved = await service.upsertHarnessSuite(created.draft.agentId, {
      ...scope(),
      name: "Ontology regression suite",
      actor: "route-test",
      aggregateExpect: {
        maxProviderCalls: 1
      },
      cases: [{
        caseId: "ontology-answer",
        input: "Run suite case.",
        expect: {
          answerIncludes: ["Suite harness"]
        }
      }]
    });
    const listed = await service.listHarnessSuites(created.draft.agentId, 10, scope());
    const detail = await service.getHarnessSuite(created.draft.agentId, saved.suite.suiteId, scope());
    const run = await service.runHarnessSuite(created.draft.agentId, saved.suite.suiteId, {
      ...scope(),
      actor: "route-test"
    });

    assert.equal(saved.suite.name, "Ontology regression suite");
    assert.equal(listed.total, 1);
    assert.equal(listed.suites[0]?.suiteId, saved.suite.suiteId);
    assert.equal(detail?.cases[0]?.caseId, "ontology-answer");
    assert.equal(saved.suite.aggregateExpect?.maxProviderCalls, 1);
    assert.equal(run.status, "passed");
    assert.equal(run.assertions?.[0]?.id, "harness.max_provider_calls");
    assert.equal(run.assertions?.[0]?.passed, true);
    assert.equal(run.total, 1);
  });

it("persists queued harness suite jobs and supports scoped cancellation", async () => {
    const persistence = createMemoryPlatformPersistence();
    const service = createPlatformAgentStudioService(
      { namespace: "agent-job-queue-test" },
      persistence,
      {
        runtimeId: "foundry-platform",
        defaultModel: "registered-chat-model",
        toolNames: [],
        chatFactory: () => ({
          async completeWithTools() {
            return {
              content: "Scheduled harness answer includes ontology evidence.",
              finishReason: "stop",
              toolCalls: []
            };
          }
        })
      }
    );
    const created = await service.create({
      ...scope(),
      name: "Queued harness agent",
      actor: "route-test"
    });
    const suite = await service.upsertHarnessSuite(created.draft.agentId, {
      ...scope(),
      name: "Queued suite",
      actor: "route-test",
      cases: [{
        caseId: "queued-case",
        input: "Run later"
      }]
    });

    const enqueued = await service.enqueueHarnessSuiteJob(created.draft.agentId, suite.suite.suiteId, {
      ...scope(),
      actor: "route-test",
      priority: 80,
      maxAttempts: 2
    });
    const listed = await service.listJobs(created.draft.agentId, 10, scope());
    const detail = await service.getJob(created.draft.agentId, enqueued.job.jobId, scope());
    const canceled = await service.cancelJob(created.draft.agentId, enqueued.job.jobId, {
      ...scope(),
      actor: "route-test",
      reason: "operator canceled"
    });

    assert.equal(enqueued.job.status, "queued");
    assert.equal(enqueued.job.jobType, "harness_suite_run");
    assert.equal(enqueued.job.suiteId, suite.suite.suiteId);
    assert.equal(enqueued.job.priority, 80);
    assert.equal(enqueued.job.maxAttempts, 2);
    assert.equal(enqueued.job.progress?.stage, "queued");
    assert.equal(enqueued.job.progress?.totalSteps, 1);
    assert.equal(enqueued.job.progress?.steps[0]?.status, "pending");
    assert.equal(listed.total, 1);
    assert.equal(detail?.jobId, enqueued.job.jobId);
    assert.equal(canceled.job.status, "canceled");
    assert.equal(canceled.job.cancelReason, "operator canceled");
    assert.equal(canceled.job.progress?.stage, "canceled");
    assert.equal(canceled.job.progress?.steps[0]?.status, "canceled");
  });

it("enqueues due scheduled harness suites and advances the schedule", async () => {
    const persistence = createMemoryPlatformPersistence();
    const scheduledScope = {
      ...scope(),
      organizationId: "org-scheduled-a",
      spaceId: "space-scheduled-a"
    };
    const otherTenantScope = {
      ...scope(),
      organizationId: "org-scheduled-b",
      spaceId: "space-scheduled-b"
    };
    const service = createPlatformAgentStudioService(
      { namespace: "agent-scheduled-suite-test" },
      persistence,
      {
        runtimeId: "foundry-platform",
        defaultModel: "registered-chat-model",
        toolNames: []
      }
    );
    const created = await service.create({
      ...scheduledScope,
      name: "Scheduled harness agent",
      actor: "route-test"
    });
    const suite = await service.upsertHarnessSuite(created.draft.agentId, {
      ...scheduledScope,
      name: "Scheduled suite",
      actor: "route-test",
      schedule: {
        enabled: true,
        intervalSeconds: 3600,
        nextRunAt: "2026-06-15T00:00:00.000Z",
        priority: 70,
        maxAttempts: 2,
        variables: {
          mode: "scheduled"
        },
        runtimeBudget: {
          maxProviderCalls: 3
        }
      },
      cases: [{
        caseId: "scheduled-case",
        input: "Run on schedule"
      }]
    });

    const beforeDue = await service.enqueueDueHarnessSuiteJobs!(
      10,
      "2026-06-14T23:59:59.000Z",
      scheduledScope
    );
    const otherTenantDue = await service.enqueueDueHarnessSuiteJobs!(
      10,
      "2026-06-15T00:00:01.000Z",
      otherTenantScope
    );
    const due = await service.enqueueDueHarnessSuiteJobs!(
      10,
      "2026-06-15T00:00:01.000Z",
      scheduledScope
    );
    const updated = await service.getHarnessSuite(created.draft.agentId, suite.suite.suiteId, scheduledScope);
    const jobs = await service.listJobs(created.draft.agentId, 10, scheduledScope);
    const execution = await service.executeNextJob("worker-a", 30_000, scheduledScope);
    const completed = await service.getHarnessSuite(created.draft.agentId, suite.suite.suiteId, scheduledScope);

    assert.equal(beforeDue.total, 0);
    assert.equal(otherTenantDue.total, 0);
    assert.equal(due.total, 1);
    assert.equal(due.jobs[0]?.suiteId, suite.suite.suiteId);
    assert.equal(due.jobs[0]?.trigger, "scheduled");
    assert.equal(due.jobs[0]?.priority, 70);
    assert.equal(due.jobs[0]?.maxAttempts, 2);
    assert.deepEqual(due.jobs[0]?.request.variables, { mode: "scheduled" });
    assert.deepEqual(due.jobs[0]?.request.runtimeBudget, {
      maxProviderCalls: 3
    });
    assert.equal(due.jobs[0]?.progress?.stage, "queued");
    assert.equal(due.jobs[0]?.progress?.totalSteps, 1);
    assert.deepEqual(updated?.schedule?.runtimeBudget, {
      maxProviderCalls: 3
    });
    assert.equal(updated?.schedule?.lastJobId, due.jobs[0]?.jobId);
    assert.equal(updated?.schedule?.lastQueuedAt, due.jobs[0]?.queuedAt);
    assert.equal(updated?.schedule?.nextRunAt, "2026-06-15T01:00:00.000Z");
    assert.equal(jobs.total, 1);
    assert.equal(execution.status, "completed");
    assert.equal(execution.harnessRun?.organizationId, scheduledScope.organizationId);
    assert.equal(execution.harnessRun?.spaceId, scheduledScope.spaceId);
    assert.equal(execution.harnessRun?.cases[0]?.runtimeBudget.source, "run");
    assert.deepEqual(execution.harnessRun?.cases[0]?.runtimeBudget.budget, {
      maxProviderCalls: 3
    });
    assert.equal(completed?.schedule?.lastResult?.jobId, due.jobs[0]?.jobId);
    assert.equal(completed?.schedule?.lastResult?.jobStatus, "completed");
    assert.equal(completed?.schedule?.lastResult?.harnessStatus, "passed");
    assert.equal(completed?.schedule?.lastResult?.total, 1);
    assert.equal(completed?.schedule?.lastResult?.passed, 1);
    assert.equal(completed?.schedule?.lastResult?.failed, 0);
  });

it("leases due scheduled harness suites before enqueue to avoid duplicate scheduler claims", async () => {
    const persistence = createMemoryPlatformPersistence();
    const namespace = "agent-scheduled-suite-claim-test";
    const service = createPlatformAgentStudioService(
      { namespace },
      persistence,
      {
        runtimeId: "foundry-platform",
        defaultModel: "registered-chat-model",
        toolNames: []
      }
    );
    const created = await service.create({
      ...scope(),
      name: "Scheduled claim agent",
      actor: "route-test"
    });
    await service.upsertHarnessSuite(created.draft.agentId, {
      ...scope(),
      name: "Scheduled claim suite",
      actor: "route-test",
      schedule: {
        enabled: true,
        intervalSeconds: 3600,
        nextRunAt: "2026-06-15T00:00:00.000Z"
      },
      cases: [{
        caseId: "scheduled-claim-case",
        input: "Run on schedule"
      }]
    });

    const first = await persistence.agents!.claimDueAgentHarnessSuites(namespace, {
      ...scope(),
      now: "2026-06-15T00:00:01.000Z",
      workerId: "scheduler-a",
      leaseMs: 60000,
      limit: 10
    });
    const duplicate = await persistence.agents!.claimDueAgentHarnessSuites(namespace, {
      ...scope(),
      now: "2026-06-15T00:00:02.000Z",
      workerId: "scheduler-b",
      leaseMs: 60000,
      limit: 10
    });
    const expired = await persistence.agents!.claimDueAgentHarnessSuites(namespace, {
      ...scope(),
      now: "2026-06-15T00:01:02.000Z",
      workerId: "scheduler-b",
      leaseMs: 60000,
      limit: 10
    });

    assert.equal(first.length, 1);
    assert.equal(first[0]?.schedule?.leaseWorkerId, "scheduler-a");
    assert.equal(duplicate.length, 0);
    assert.equal(expired.length, 1);
    assert.equal(expired[0]?.schedule?.leaseWorkerId, "scheduler-b");
  });
});
