import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import type { ChatMessage } from "#agent";
import type { RegisteredToolDescriptor, ToolboxDescriptor, ToolRunResponse } from "#shared";
import type { PlatformAgentDraftRecord, PlatformAgentJobContextCompaction, PlatformAgentTraceEvent } from "#shared/agents";
import type {
  PlatformMemoryService,
  PlatformObjectSetAccessRequest,
  PlatformObjectService,
  PlatformToolRun,
  PlatformToolService,
  PlatformToolboxTools
} from "../../core/runtime/platform_runtime_services.js";
import {
  runAgentWithToolRuntime,
  runAgentFinalAnswerSynthesis,
  runAgentModelCompletionTurn,
  runAgentModelToolLoopTurnDag,
  runAgentModelToolLoopRuntimeDag,
  runAgentModelToolLoopRuntime,
  runAgentModelToolLoopTurn,
  runAgentRuntimeErrorSynthesis
} from "./platform_agent_runtime.js";
import {
  runAgentLongTurnMemoryRuntimeContext,
  runAgentObjectSchemaRuntimeContext,
  runAgentPreModelRuntimeDag,
  runAgentPreModelRuntimeContext
} from "./platform_agent_runtime_context.js";
import {
  runAgentModelToolCallBatch
} from "./platform_agent_runtime_tool_calls.js";
import {
  runAgentModelToolLoopContinuationWorkItems,
  runAgentModelToolLoopDurableDynamicSubplanWorkItems,
  runAgentStandaloneDynamicSubplanWorkItems
} from "./platform_agent_runtime_work_items.js";
import {
  agentToolRunInput,
  runAgentPostQueryCommands,
  runBoundAgentTools,
  runConfiguredEvidenceTools,
  runConfiguredPostQueryCommandTools
} from "./platform_agent_runtime_tools.js";
import {
  finalAgentAnswer,
  stagedToolDefinitionsForModel,
  toolCallResultForModel,
  toolResultMessagePayload,
  toolDefinitionsForBindings
} from "./platform_agent_runtime_messages.js";
import { defaultAipControlSettings } from "../../aip_control/aip_control.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type {
  AgentToolCallPreview
} from "./platform_agent_runtime_types.js";
import { createInMemoryPlatformAgentProviderUsageLedger } from "./platform_agent_provider_usage_ledger.js";
import type { PlatformAgentProviderUsageScope } from "./platform_agent_contract.js";
import {
  PLATFORM_AGENT_INSPECT_EXCEL_TOOL_NAME,
  PLATFORM_AGENT_INSPECT_PDF_TOOL_NAME,
  PLATFORM_AGENT_INSPECT_SESSION_EXCEL_TOOL_NAME,
  PLATFORM_AGENT_INSPECT_SESSION_PDF_TOOL_NAME,
  PLATFORM_AGENT_LIST_SESSION_FILES_TOOL_NAME,
  PLATFORM_AGENT_LIST_PROJECT_RESOURCES_TOOL_NAME,
  PLATFORM_AGENT_QUERY_DATA_CONNECTION_RECORDS_TOOL_NAME,
  PLATFORM_AGENT_READ_SESSION_FILE_TOOL_NAME,
  PLATFORM_AGENT_READ_RESOURCE_FILE_TOOL_NAME,
  PLATFORM_AGENT_SEARCH_CONTEXT_TOOL_NAME,
  PLATFORM_AGENT_SEARCH_LONG_TURN_MEMORY_TOOL_NAME,
  PLATFORM_AGENT_SEARCH_SESSION_KNOWLEDGE_TOOL_NAME
} from "./platform_agent_awareness_tool_names.js";
import {
  PROJECT_ID,
  RESOURCE_ID,
  RESOURCE_TYPE,
  TEST_PROVIDER_TENANT,
  verifiedAgentObjectAccess,
  agentDraft,
  toolDescriptor,
  testStableJson,
  testCheckpointHash,
  fakeToolService,
  fakeLargeMemoryToolService,
  fakeFailingReadToolService
} from "./platform_agent_runtime.test_support.js";

describe("platform agent continuation and awareness", () => {
it("executes standalone durable dynamic tool-batch work items without running a model turn", async () => {
    const { service, calls } = fakeToolService([
      toolDescriptor("agent.query_objects", "read")
    ]);
    const draft = agentDraft({
      status: "published",
      toolNames: ["agent.query_objects"],
      toolBindings: [{
        toolName: "agent.query_objects",
        config: { objectTypeId: "Sales" }
      }]
    });
    const messages: ChatMessage[] = [{ role: "user", content: "standalone tool batch" }];
    const toolCalls: AgentToolCallPreview[] = [];
    const progress: string[] = [];
    const resumeContext: PlatformAgentJobContextCompaction = {
      version: 1,
      status: "consumed",
      updatedAt: "2026-06-15T00:00:00.000Z",
      sourceEventCount: 1,
      retainedEventCount: 1,
      budget: {
        maxEvents: 20,
        maxEvidenceRefs: 40
      },
      summary: {
        completedNodeIds: ["agent-plan:model:turn:2"],
        pendingNodeIds: ["agent-plan:tools:turn:2"],
        failedNodeIds: [],
        runningNodeIds: [],
        resumeNodeId: "agent-plan:tools:turn:2",
        retryable: true,
        modelToolCallCheckpoints: [{
          turn: 2,
          finishReason: "tool_calls",
          toolCalls: [{
            id: "tool-call-standalone-dynamic",
            name: "agent_query_objects",
            arguments: { query: "standalone sales" }
          }]
        }]
      }
    };

    const result = await runAgentStandaloneDynamicSubplanWorkItems({
      client: {
        async completeWithTools() {
          throw new Error("standalone dynamic tool handler must not run the model");
        }
      },
      messages,
      definitions: [],
      draft,
      userInput: "standalone tool batch",
      variables: undefined,
      request: { actor: "tester" },
      tools: service,
      bindings: draft.toolBindings ?? [],
      providerNameToToolName: new Map([["agent_query_objects", "agent.query_objects"]]),
      bindingByToolName: new Map([["agent.query_objects", draft.toolBindings?.[0] ?? { toolName: "agent.query_objects" }]]),
      descriptorByToolName: new Map([["agent.query_objects", toolDescriptor("agent.query_objects", "read")]]),
      toolCalls,
      trace: [],
      accumulatedUsage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
      providerCalls: 0,
      runtimeBudget: {
        maxModelTurns: 4,
        maxProviderCalls: 5,
        maxToolCalls: 20,
        maxWallClockMs: 120_000
      },
      reserveProviderCall: async () => 1,
      releaseProviderCall: async () => undefined,
      recordProviderUsage: async () => undefined,
      hooks: {
        resumeContext,
        progress: async (event) => {
          progress.push(event.message);
        }
      },
      workItems: [{
        kind: "tool_batch",
        nodeId: "agent-plan:tools:turn:2",
        source: "durable_dynamic_subplan"
      }]
    });

    assert.equal(result.status, "executed");
    assert.equal(result.reason, undefined);
    assert.equal(result.startTurn, 3);
    assert.deepEqual(result.executedWorkItems, [{
      kind: "tool_batch",
      nodeId: "agent-plan:tools:turn:2",
      source: "durable_dynamic_subplan"
    }]);
    assert.equal(calls.length, 1);
    assert.equal(toolCalls[0]?.name, "agent.query_objects");
    assert.ok(progress.includes("Executed standalone dynamic subplan tool work items."));
    assert.equal(messages.some((message) => message.role === "tool" && message.tool_call_id === "tool-call-standalone-dynamic"), true);
  });

it("rejects standalone durable dynamic model-turn work items", async () => {
    const result = await runAgentStandaloneDynamicSubplanWorkItems({
      client: {
        async completeWithTools() {
          throw new Error("standalone model-turn rejection must not run the model");
        }
      },
      messages: [{ role: "user", content: "standalone model turn" }],
      definitions: [],
      draft: agentDraft({ status: "published" }),
      userInput: "standalone model turn",
      variables: undefined,
      request: { actor: "tester" },
      tools: fakeToolService([]).service,
      bindings: [],
      providerNameToToolName: new Map(),
      bindingByToolName: new Map(),
      descriptorByToolName: new Map(),
      toolCalls: [],
      trace: [],
      accumulatedUsage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
      providerCalls: 0,
      runtimeBudget: {
        maxModelTurns: 4,
        maxProviderCalls: 5,
        maxToolCalls: 20,
        maxWallClockMs: 120_000
      },
      reserveProviderCall: async () => 1,
      releaseProviderCall: async () => undefined,
      recordProviderUsage: async () => undefined,
      hooks: {},
      workItems: [{
        kind: "model_turn",
        nodeId: "agent-plan:model:turn:2",
        source: "durable_dynamic_subplan"
      }]
    });

    assert.deepEqual(result, {
      status: "not_standalone",
      reason: "requires_model_loop_context",
      executedWorkItems: []
    });
  });

it("executes single tool-call continuation work items from compacted checkpoint payloads", async () => {
    const { service, calls } = fakeToolService([
      toolDescriptor("agent.query_objects", "read")
    ]);
    const draft = agentDraft({
      status: "published",
      toolNames: ["agent.query_objects"],
      toolBindings: [{
        toolName: "agent.query_objects",
        config: { objectTypeId: "Sales" }
      }]
    });
    const messages: ChatMessage[] = [{ role: "user", content: "resume continuation tool call" }];
    const toolCalls: AgentToolCallPreview[] = [];
    const trace: PlatformAgentTraceEvent[] = [];
    const resumeContext: PlatformAgentJobContextCompaction = {
      version: 1,
      status: "consumed",
      updatedAt: "2026-06-15T00:00:00.000Z",
      sourceEventCount: 1,
      retainedEventCount: 1,
      budget: {
        maxEvents: 20,
        maxEvidenceRefs: 40
      },
      summary: {
        completedNodeIds: ["agent-plan:model:turn:2"],
        pendingNodeIds: ["agent-plan:tool:agent.query_objects:tool-call-continuation-single"],
        failedNodeIds: [],
        runningNodeIds: [],
        resumeNodeId: "agent-plan:tool:agent.query_objects:tool-call-continuation-single",
        retryable: true,
        modelToolCallCheckpoints: [{
          turn: 2,
          finishReason: "tool_calls",
          toolCalls: [{
            id: "tool-call-continuation-single",
            name: "agent_query_objects",
            arguments: { query: "single continuation sales" }
          }]
        }]
      }
    };

    const result = await runAgentModelToolLoopContinuationWorkItems({
      client: {
        async completeWithTools() {
          throw new Error("model turn should not run from continuation tool-call execution");
        }
      },
      messages,
      definitions: [],
      draft,
      userInput: "resume continuation tool call",
      variables: undefined,
      request: { actor: "tester" },
      tools: service,
      bindings: draft.toolBindings ?? [],
      providerNameToToolName: new Map([["agent_query_objects", "agent.query_objects"]]),
      bindingByToolName: new Map([["agent.query_objects", draft.toolBindings?.[0] ?? { toolName: "agent.query_objects" }]]),
      descriptorByToolName: new Map([["agent.query_objects", toolDescriptor("agent.query_objects", "read")]]),
      toolCalls,
      trace,
      accumulatedUsage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
      providerCalls: 0,
      runtimeBudget: {
        maxModelTurns: 4,
        maxProviderCalls: 5,
        maxToolCalls: 20,
        maxWallClockMs: 120_000
      },
      reserveProviderCall: async () => 1,
      releaseProviderCall: async () => undefined,
      recordProviderUsage: async () => undefined,
      hooks: {
        resumeContext
      },
      workItems: [{
        kind: "tool_call",
        nodeId: "agent-plan:tool:agent.query_objects:tool-call-continuation-single",
        turn: 2,
        toolCallId: "tool-call-continuation-single",
        source: "dispatch"
      }]
    });

    assert.equal(result.startTurn, 3);
    assert.equal(result.toolCall?.executedToolCall?.name, "agent.query_objects");
    assert.deepEqual(result.executedWorkItems, [{
      kind: "tool_call",
      nodeId: "agent-plan:tool:agent.query_objects:tool-call-continuation-single",
      turn: 2,
      toolCallId: "tool-call-continuation-single",
      source: "dispatch"
    }]);
    assert.equal(calls.length, 1);
    assert.equal(toolCalls[0]?.name, "agent.query_objects");
    assert.equal(messages.some((message) => message.role === "tool" && message.tool_call_id === "tool-call-continuation-single"), true);
  });

it("executes single durable dynamic tool-call work items from compacted checkpoint payloads", async () => {
    const { service, calls } = fakeToolService([
      toolDescriptor("agent.query_objects", "read")
    ]);
    const draft = agentDraft({
      status: "published",
      toolNames: ["agent.query_objects"],
      toolBindings: [{
        toolName: "agent.query_objects",
        config: { objectTypeId: "Sales" }
      }]
    });
    const messages: ChatMessage[] = [{ role: "user", content: "resume durable tool call" }];
    const toolCalls: AgentToolCallPreview[] = [];
    const trace: PlatformAgentTraceEvent[] = [];
    const resumeContext: PlatformAgentJobContextCompaction = {
      version: 1,
      status: "consumed",
      updatedAt: "2026-06-15T00:00:00.000Z",
      sourceEventCount: 1,
      retainedEventCount: 1,
      budget: {
        maxEvents: 20,
        maxEvidenceRefs: 40
      },
      summary: {
        completedNodeIds: ["agent-plan:model:turn:2"],
        pendingNodeIds: ["agent-plan:tool:agent.query_objects:tool-call-durable-single"],
        failedNodeIds: [],
        runningNodeIds: [],
        resumeNodeId: "agent-plan:tool:agent.query_objects:tool-call-durable-single",
        retryable: true,
        modelToolCallCheckpoints: [{
          turn: 2,
          finishReason: "tool_calls",
          toolCalls: [{
            id: "tool-call-durable-single",
            name: "agent_query_objects",
            arguments: { query: "single sales" }
          }]
        }]
      }
    };

    const result = await runAgentModelToolLoopDurableDynamicSubplanWorkItems({
      client: {
        async completeWithTools() {
          throw new Error("model turn should not run from durable dynamic tool-call execution");
        }
      },
      messages,
      definitions: [],
      draft,
      userInput: "resume durable tool call",
      variables: undefined,
      request: { actor: "tester" },
      tools: service,
      bindings: draft.toolBindings ?? [],
      providerNameToToolName: new Map([["agent_query_objects", "agent.query_objects"]]),
      bindingByToolName: new Map([["agent.query_objects", draft.toolBindings?.[0] ?? { toolName: "agent.query_objects" }]]),
      descriptorByToolName: new Map([["agent.query_objects", toolDescriptor("agent.query_objects", "read")]]),
      toolCalls,
      trace,
      accumulatedUsage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
      providerCalls: 0,
      runtimeBudget: {
        maxModelTurns: 4,
        maxProviderCalls: 5,
        maxToolCalls: 20,
        maxWallClockMs: 120_000
      },
      reserveProviderCall: async () => 1,
      releaseProviderCall: async () => undefined,
      recordProviderUsage: async () => undefined,
      hooks: {
        resumeContext
      },
      workItems: [{
        kind: "tool_call",
        nodeId: "agent-plan:tool:agent.query_objects:tool-call-durable-single",
        source: "durable_dynamic_subplan"
      }]
    });

    assert.equal(result.startTurn, 3);
    assert.equal(result.toolCall?.executedToolCall?.name, "agent.query_objects");
    assert.equal(result.toolCall?.skipped, false);
    assert.deepEqual(result.executedWorkItems, [{
      kind: "tool_call",
      nodeId: "agent-plan:tool:agent.query_objects:tool-call-durable-single",
      source: "durable_dynamic_subplan"
    }]);
    assert.equal(calls.length, 1);
    assert.equal(toolCalls[0]?.name, "agent.query_objects");
    assert.equal(messages.some((message) => message.role === "tool" && message.tool_call_id === "tool-call-durable-single"), true);
  });

it("starts the model loop from a durable dynamic model-turn work item", async () => {
    let modelCalls = 0;
    const progress: string[] = [];
    const trace: PlatformAgentTraceEvent[] = [];
    const runtime = await runAgentModelToolLoopRuntime({
      client: {
        async completeWithTools() {
          modelCalls += 1;
          return {
            content: "Started from durable dynamic model turn.",
            finishReason: "stop",
            toolCalls: []
          };
        }
      },
      messages: [{ role: "user", content: "resume from durable model turn" }],
      definitions: [],
      draft: agentDraft({ status: "published" }),
      userInput: "resume from durable model turn",
      variables: undefined,
      request: { actor: "tester" },
      tools: fakeToolService([]).service,
      bindings: [],
      providerNameToToolName: new Map(),
      bindingByToolName: new Map(),
      descriptorByToolName: new Map(),
      toolCalls: [],
      trace,
      accumulatedUsage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
      providerCalls: 0,
      runtimeBudget: {
        maxModelTurns: 3,
        maxProviderCalls: 5,
        maxToolCalls: 20,
        maxWallClockMs: 120_000
      },
      reserveProviderCall: async () => 1,
      releaseProviderCall: async () => undefined,
      recordProviderUsage: async () => undefined,
      hooks: {
        durableDynamicSubplanWorkItems: [{
          kind: "model_turn",
          nodeId: "agent-plan:model:turn:2",
          source: "durable_dynamic_subplan"
        }],
        progress: async (event) => {
          if (event.phase === "model_turn" && event.status === "running") {
            progress.push(`${event.phase}:${event.status}:${event.turn}`);
          }
        }
      }
    });

    assert.equal(runtime.answer, "Started from durable dynamic model turn.");
    assert.equal(modelCalls, 1);
    assert.deepEqual(progress, ["model_turn:running:2"]);
  });

it("forces a final no-tool answer when the orchestration unit reaches the tool-loop limit", async () => {
    let modelCalls = 0;
    let reservedCalls = 0;
    const messages: ChatMessage[] = [{ role: "user", content: "query repeatedly" }];
    const toolCalls: AgentToolCallPreview[] = [];
    const trace: PlatformAgentTraceEvent[] = [];
    const runtime = await runAgentModelToolLoopRuntime({
      client: {
        async completeWithTools(_messages, options) {
          modelCalls += 1;
          if (options?.toolChoice !== "none") {
            return {
              content: "",
              finishReason: "tool_calls",
              toolCalls: [{
                id: `tool-call-${modelCalls}`,
                name: "agent_query_objects",
                arguments: { query: `query ${modelCalls}` }
              }]
            };
          }
          return {
            content: "Final answer after tool limit.",
            finishReason: "stop",
            toolCalls: []
          };
        }
      },
      messages,
      definitions: [{
        type: "function",
        function: {
          name: "agent_query_objects",
          parameters: { type: "object", properties: {} }
        }
      }],
      draft: agentDraft({
        status: "published",
        toolNames: ["agent.query_objects"],
        toolBindings: [{
          toolName: "agent.query_objects",
          config: { objectTypeId: "Sales" }
        }]
      }),
      userInput: "query repeatedly",
      variables: undefined,
      request: { actor: "tester" },
      tools: fakeToolService([toolDescriptor("agent.query_objects", "read")]).service,
      bindings: [{
        toolName: "agent.query_objects",
        config: { objectTypeId: "Sales" }
      }],
      providerNameToToolName: new Map([["agent_query_objects", "agent.query_objects"]]),
      bindingByToolName: new Map([["agent.query_objects", {
        toolName: "agent.query_objects",
        config: { objectTypeId: "Sales" }
      }]]),
      descriptorByToolName: new Map([["agent.query_objects", toolDescriptor("agent.query_objects", "read")]]),
      toolCalls,
      trace,
      accumulatedUsage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
      providerCalls: 0,
      runtimeBudget: {
        maxModelTurns: 1,
        maxProviderCalls: 5,
        maxToolCalls: 20,
        maxWallClockMs: 120_000
      },
      reserveProviderCall: async () => {
        reservedCalls += 1;
        return reservedCalls;
      },
      releaseProviderCall: async () => undefined,
      recordProviderUsage: async () => undefined
    });

    assert.equal(runtime.answer, "Final answer after tool limit.");
    assert.equal(runtime.providerCalls, 2);
    assert.equal(toolCalls.length, 1);
    assert.equal(messages.filter((message) => message.role === "assistant").length, 1);
    const answerTrace = trace.find((event) => event.type === "model_answer");
    assert.equal(answerTrace?.metadata?.toolLoopLimitReached, true);
  });

it("keeps tools available after advisory task plan evidence is collected", async () => {
    let modelCalls = 0;
    const observedToolChoices: Array<"auto" | "none" | undefined> = [];
    const messages: ChatMessage[] = [{ role: "user", content: "compare uploaded files" }];
    const toolCalls: AgentToolCallPreview[] = [];
    const trace: PlatformAgentTraceEvent[] = [];
    const { service } = fakeToolService([
      toolDescriptor(PLATFORM_AGENT_INSPECT_SESSION_EXCEL_TOOL_NAME, "read"),
      toolDescriptor(PLATFORM_AGENT_INSPECT_SESSION_PDF_TOOL_NAME, "read")
    ]);
    const runtime = await runAgentModelToolLoopRuntime({
      client: {
        async completeWithTools(_messages, options) {
          modelCalls += 1;
          observedToolChoices.push(options?.toolChoice);
          if (modelCalls === 1) {
            return {
              content: "",
              finishReason: "tool_calls",
              toolCalls: [{
                id: "tool-call-excel",
                name: "agent_inspect_session_excel",
                arguments: {
                  fileName: "invoice.xlsx"
                }
              }]
            };
          }
          if (modelCalls === 2) {
            return {
              content: "",
              finishReason: "tool_calls",
              toolCalls: [{
                id: "tool-call-pdf",
                name: "agent_inspect_session_pdf",
                arguments: {
                  fileName: "declaration.pdf"
                }
              }]
            };
          }
          return {
            content: "Final comparison answer from inspected file evidence.",
            finishReason: "stop",
            toolCalls: []
          };
        }
      },
      messages,
      definitions: [{
        type: "function",
        function: {
          name: "agent_inspect_session_excel",
          parameters: { type: "object", properties: {} }
        }
      }, {
        type: "function",
        function: {
          name: "agent_inspect_session_pdf",
          parameters: { type: "object", properties: {} }
        }
      }],
      draft: agentDraft({
        status: "published",
        toolNames: [
          PLATFORM_AGENT_INSPECT_SESSION_EXCEL_TOOL_NAME,
          PLATFORM_AGENT_INSPECT_SESSION_PDF_TOOL_NAME
        ]
      }),
      userInput: "invoice.xlsx and declaration.pdf compare fields",
      variables: undefined,
      request: { actor: "tester" },
      tools: service,
      bindings: [
        { toolName: PLATFORM_AGENT_INSPECT_SESSION_EXCEL_TOOL_NAME },
        { toolName: PLATFORM_AGENT_INSPECT_SESSION_PDF_TOOL_NAME }
      ],
      providerNameToToolName: new Map([
        ["agent_inspect_session_excel", PLATFORM_AGENT_INSPECT_SESSION_EXCEL_TOOL_NAME],
        ["agent_inspect_session_pdf", PLATFORM_AGENT_INSPECT_SESSION_PDF_TOOL_NAME]
      ]),
      bindingByToolName: new Map([
        [PLATFORM_AGENT_INSPECT_SESSION_EXCEL_TOOL_NAME, { toolName: PLATFORM_AGENT_INSPECT_SESSION_EXCEL_TOOL_NAME }],
        [PLATFORM_AGENT_INSPECT_SESSION_PDF_TOOL_NAME, { toolName: PLATFORM_AGENT_INSPECT_SESSION_PDF_TOOL_NAME }]
      ]),
      descriptorByToolName: new Map([
        [PLATFORM_AGENT_INSPECT_SESSION_EXCEL_TOOL_NAME, toolDescriptor(PLATFORM_AGENT_INSPECT_SESSION_EXCEL_TOOL_NAME, "read")],
        [PLATFORM_AGENT_INSPECT_SESSION_PDF_TOOL_NAME, toolDescriptor(PLATFORM_AGENT_INSPECT_SESSION_PDF_TOOL_NAME, "read")]
      ]),
      toolCalls,
      trace,
      accumulatedUsage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
      providerCalls: 0,
      runtimeBudget: {
        maxModelTurns: 5,
        maxProviderCalls: 5,
        maxToolCalls: 20,
        maxWallClockMs: 120_000
      },
      taskPlan: {
        version: 1,
        kind: "multi_file_comparison",
        summary: "Compare files.",
        evidenceScope: "current_session",
        targetFileNames: [],
        candidateTools: [{
          toolName: PLATFORM_AGENT_INSPECT_SESSION_EXCEL_TOOL_NAME,
          providerName: "agent_inspect_session_excel",
          reason: "Inspect spreadsheet evidence."
        }, {
          toolName: PLATFORM_AGENT_INSPECT_SESSION_PDF_TOOL_NAME,
          providerName: "agent_inspect_session_pdf",
          reason: "Inspect PDF evidence."
        }],
        completionTools: [{
          toolName: PLATFORM_AGENT_INSPECT_SESSION_EXCEL_TOOL_NAME,
          providerName: "agent_inspect_session_excel",
          reason: "Inspect spreadsheet evidence."
        }, {
          toolName: PLATFORM_AGENT_INSPECT_SESSION_PDF_TOOL_NAME,
          providerName: "agent_inspect_session_pdf",
          reason: "Inspect PDF evidence."
        }],
        steps: [],
        stopCriteria: [],
        guidance: []
      },
      reserveProviderCall: async () => modelCalls,
      releaseProviderCall: async () => undefined,
      recordProviderUsage: async () => undefined
    });

    assert.equal(runtime.status, "completed");
    assert.equal(runtime.answer, "Final comparison answer from inspected file evidence.");
    assert.equal(modelCalls, 3);
    assert.deepEqual(observedToolChoices, ["auto", "auto", "auto"]);
    assert.deepEqual(toolCalls.map((call) => call.name), [
      PLATFORM_AGENT_INSPECT_SESSION_EXCEL_TOOL_NAME,
      PLATFORM_AGENT_INSPECT_SESSION_PDF_TOOL_NAME
    ]);
    assert.equal(trace.some((event) => event.title === "Task plan stop condition reached"), false);
    assert.equal(messages.some((message) =>
      message.role === "user" &&
      typeof message.content === "string" &&
      message.content.includes("runtimeTaskPlanStop")
    ), false);
  });

it("repairs tool-call markup returned as a final answer fallback", async () => {
    let modelCalls = 0;
    const observedToolChoices: Array<"auto" | "none" | undefined> = [];
    const messages: ChatMessage[] = [{ role: "user", content: "compare uploaded files" }];
    const toolCalls: AgentToolCallPreview[] = [];
    const trace: PlatformAgentTraceEvent[] = [];
    const { service } = fakeToolService([
      toolDescriptor(PLATFORM_AGENT_INSPECT_SESSION_EXCEL_TOOL_NAME, "read"),
      toolDescriptor(PLATFORM_AGENT_INSPECT_SESSION_PDF_TOOL_NAME, "read")
    ]);
    const runtime = await runAgentModelToolLoopRuntime({
      client: {
        async completeWithTools(_messages, options) {
          modelCalls += 1;
          observedToolChoices.push(options?.toolChoice);
          if (modelCalls === 1) {
            return {
              content: "",
              finishReason: "tool_calls",
              toolCalls: [{
                id: "tool-call-excel",
                name: "agent_inspect_session_excel",
                arguments: {
                  fileName: "invoice.xlsx"
                }
              }]
            };
          }
          if (modelCalls === 2) {
            return {
              content: "",
              finishReason: "tool_calls",
              toolCalls: [{
                id: "tool-call-pdf",
                name: "agent_inspect_session_pdf",
                arguments: {
                  fileName: "declaration.pdf"
                }
              }]
            };
          }
          if (modelCalls === 3) {
            return {
              content: "<｜｜DSML｜｜tool_calls><｜｜DSML｜｜invoke name=\"agent_inspect_session_excel\"></｜｜DSML｜｜invoke>",
              finishReason: "stop",
              toolCalls: []
            };
          }
          return {
            content: "Final comparison answer after markup repair.",
            finishReason: "stop",
            toolCalls: []
          };
        }
      },
      messages,
      definitions: [{
        type: "function",
        function: {
          name: "agent_inspect_session_excel",
          parameters: { type: "object", properties: {} }
        }
      }, {
        type: "function",
        function: {
          name: "agent_inspect_session_pdf",
          parameters: { type: "object", properties: {} }
        }
      }],
      draft: agentDraft({
        status: "published",
        toolNames: [
          PLATFORM_AGENT_INSPECT_SESSION_EXCEL_TOOL_NAME,
          PLATFORM_AGENT_INSPECT_SESSION_PDF_TOOL_NAME
        ]
      }),
      userInput: "invoice.xlsx and declaration.pdf compare fields",
      variables: undefined,
      request: { actor: "tester" },
      tools: service,
      bindings: [
        { toolName: PLATFORM_AGENT_INSPECT_SESSION_EXCEL_TOOL_NAME },
        { toolName: PLATFORM_AGENT_INSPECT_SESSION_PDF_TOOL_NAME }
      ],
      providerNameToToolName: new Map([
        ["agent_inspect_session_excel", PLATFORM_AGENT_INSPECT_SESSION_EXCEL_TOOL_NAME],
        ["agent_inspect_session_pdf", PLATFORM_AGENT_INSPECT_SESSION_PDF_TOOL_NAME]
      ]),
      bindingByToolName: new Map([
        [PLATFORM_AGENT_INSPECT_SESSION_EXCEL_TOOL_NAME, { toolName: PLATFORM_AGENT_INSPECT_SESSION_EXCEL_TOOL_NAME }],
        [PLATFORM_AGENT_INSPECT_SESSION_PDF_TOOL_NAME, { toolName: PLATFORM_AGENT_INSPECT_SESSION_PDF_TOOL_NAME }]
      ]),
      descriptorByToolName: new Map([
        [PLATFORM_AGENT_INSPECT_SESSION_EXCEL_TOOL_NAME, toolDescriptor(PLATFORM_AGENT_INSPECT_SESSION_EXCEL_TOOL_NAME, "read")],
        [PLATFORM_AGENT_INSPECT_SESSION_PDF_TOOL_NAME, toolDescriptor(PLATFORM_AGENT_INSPECT_SESSION_PDF_TOOL_NAME, "read")]
      ]),
      toolCalls,
      trace,
      accumulatedUsage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
      providerCalls: 0,
      runtimeBudget: {
        maxModelTurns: 5,
        maxProviderCalls: 5,
        maxToolCalls: 20,
        maxWallClockMs: 120_000
      },
      taskPlan: {
        version: 1,
        kind: "multi_file_comparison",
        summary: "Compare files.",
        evidenceScope: "current_session",
        targetFileNames: [],
        candidateTools: [{
          toolName: PLATFORM_AGENT_INSPECT_SESSION_EXCEL_TOOL_NAME,
          providerName: "agent_inspect_session_excel",
          reason: "Inspect spreadsheet evidence."
        }, {
          toolName: PLATFORM_AGENT_INSPECT_SESSION_PDF_TOOL_NAME,
          providerName: "agent_inspect_session_pdf",
          reason: "Inspect PDF evidence."
        }],
        completionTools: [{
          toolName: PLATFORM_AGENT_INSPECT_SESSION_EXCEL_TOOL_NAME,
          providerName: "agent_inspect_session_excel",
          reason: "Inspect spreadsheet evidence."
        }, {
          toolName: PLATFORM_AGENT_INSPECT_SESSION_PDF_TOOL_NAME,
          providerName: "agent_inspect_session_pdf",
          reason: "Inspect PDF evidence."
        }],
        steps: [],
        stopCriteria: [],
        guidance: []
      },
      reserveProviderCall: async () => modelCalls,
      releaseProviderCall: async () => undefined,
      recordProviderUsage: async () => undefined
    });

    assert.equal(runtime.status, "completed");
    assert.equal(runtime.answer, "Final comparison answer after markup repair.");
    assert.equal(modelCalls, 4);
    assert.deepEqual(observedToolChoices, ["auto", "auto", "auto", "none"]);
    assert.equal(trace.some((event) =>
      event.type === "model_turn" &&
      event.metadata?.turn === 4 &&
      typeof event.output === "object" &&
      event.output !== null &&
      "content" in event.output &&
      event.output.content === "Final comparison answer after markup repair."
    ), true);
  });

it("keeps provider tool sequencing when a model tool-call batch exceeds the runtime budget", async () => {
    const { service } = fakeToolService([
      toolDescriptor("agent.query_objects", "read")
    ]);
    const messages: ChatMessage[] = [{ role: "user", content: "query twice" }];
    const trace: PlatformAgentTraceEvent[] = [];
    const toolCalls: AgentToolCallPreview[] = [{
      name: "agent.query_objects",
      permission: "read",
      ok: true,
      resultSummary: "Existing query result."
    }];

    const batch = await runAgentModelToolCallBatch({
      result: {
        content: "",
        toolCalls: [{
          id: "tool-call-two",
          name: "agent_query_objects",
          arguments: { query: "second" }
        }]
      },
      turn: 2,
      draft: agentDraft({
        status: "published",
        toolNames: ["agent.query_objects"]
      }),
      input: "query twice",
      variables: undefined,
      request: {
        actor: "tester"
      },
      tools: service,
      providerNameToToolName: new Map([["agent_query_objects", "agent.query_objects"]]),
      bindingByToolName: new Map(),
      descriptorByToolName: new Map([["agent.query_objects", toolDescriptor("agent.query_objects", "read")]]),
      messages,
      toolCalls,
      trace,
      runtimeBudget: {
        maxModelTurns: 4,
        maxProviderCalls: 5,
        maxToolCalls: 1,
        maxWallClockMs: 120_000
      }
    });

    assert.equal(batch.executedToolCalls.length, 0);
    assert.equal(batch.skippedToolCallCount, 1);
    assert.equal(toolCalls.length, 1);
    const skippedMessage = messages.find((message) => message.role === "tool" && message.tool_call_id === "tool-call-two");
    assert.match(skippedMessage?.content ?? "", /tool budget exceeded/);
  });

it("does not execute bound tools when model configuration fails", async () => {
    const { service, calls } = fakeToolService([
      toolDescriptor("agent.query_objects", "read"),
      toolDescriptor("agent.commands", "read")
    ]);

    const execution = await runAgentWithToolRuntime(
      agentDraft({
        status: "published",
        toolNames: ["agent.query_objects", "agent.commands"],
        toolBindings: [
          {
            toolName: "agent.query_objects",
            mode: "sql",
            config: {
              objectTypeIds: ["Sales"],
              objectResourceId: "sales-dataset-resource",
              objectResourceType: "dataset"
            }
          },
          {
            toolName: "agent.commands",
            config: {
              commands: [
                { commandId: "visualize_with_vega", title: "Visualize with Vega" }
              ]
            }
          }
        ]
      }),
      "summarize recent orders",
      undefined,
      {
        input: "summarize recent orders",
        actor: "tester",
        organizationId: "org-agent-runtime-test",
        spaceId: "space-agent-runtime-test",
        dryRun: true,
        projectId: PROJECT_ID,
        resourceId: RESOURCE_ID,
        resourceType: RESOURCE_TYPE,
        projectBinding: {
          projectId: PROJECT_ID,
          resourceId: RESOURCE_ID,
          resourceType: RESOURCE_TYPE
        }
      },
      {
        runtimeId: "platform-agent-runtime-test",
        appRoot: process.cwd()
      },
      { namespace: "platform-agent-runtime-test" },
      undefined,
      service,
      undefined
    );

    assert.equal(execution.used, false);
    assert.equal(execution.status, "failed");
    assert.match(execution.error ?? "", /PostgreSQL persistence is required for AIP control settings/);
    assert.equal(execution.toolCalls.length, 0);
    assert.deepEqual(calls, []);
    assert.match(execution.answer, /Agent run failed before producing a final model answer/);
    assert.match(execution.answer, /PostgreSQL persistence is required for AIP control settings/);
    assert.doesNotMatch(execution.answer, /No configured read tools completed/);
    assert.equal(execution.trace.some((event) => event.metadata?.skippedToolExecution === true), true);
  });

it("records bound knowledge sources in the instruction trace metadata", async () => {
    let systemMessage = "";
    let userMessage = "";
    const execution = await runAgentWithToolRuntime(
      agentDraft({
        status: "published",
        publishSettings: {
          function: { enabled: false },
          knowledgeSources: [{
            sourceType: "notepad",
            sourceId: "notepad-dataset-1",
            title: "Pump maintenance notes",
            projectId: PROJECT_ID,
            resourceId: "notepad-resource-1",
            resourceType: "runtime-notepad",
            description: "Reference docs added through AIP Assist",
            content: "Pump seals must be inspected every 30 days before restart."
          }, {
            sourceType: "dataset",
            sourceId: "dataset-1",
            title: "Source dataset",
            projectId: PROJECT_ID,
            resourceId: "dataset-resource-1",
            resourceType: "upload-files",
            content: "Dataset operating limit is 75 PSI during restart."
          }]
        }
      }),
      "summarize maintenance notes",
      undefined,
      {
        input: "summarize maintenance notes",
        actor: "tester",
        dryRun: false,
        projectId: PROJECT_ID,
        resourceId: RESOURCE_ID,
        resourceType: RESOURCE_TYPE,
        projectBinding: {
          projectId: PROJECT_ID,
          resourceId: RESOURCE_ID,
          resourceType: RESOURCE_TYPE
        }
      },
      {
        runtimeId: "platform-agent-runtime-test",
        appRoot: process.cwd(),
        chatFactory: () => ({
          async completeWithTools(messages) {
            systemMessage = messages.find((message) => message.role === "system")?.content ?? "";
            userMessage = messages.filter((message) => message.role === "user").at(-1)?.content ?? "";
            return {
              content: "Final answer from bound knowledge source metadata.",
              finishReason: "stop",
              toolCalls: []
            };
          }
        })
      },
      { namespace: "platform-agent-runtime-test" },
      undefined,
      undefined,
      undefined
    );

    const instructionTrace = execution.trace.find((event) => event.type === "read_instructions");
    assert.equal(instructionTrace?.metadata?.knowledgeSourceCount, 2);
    assert.deepEqual(instructionTrace?.metadata?.knowledgeSources, [{
      sourceType: "notepad",
      sourceId: "notepad-dataset-1",
      title: "Pump maintenance notes",
      projectId: PROJECT_ID,
      resourceId: "notepad-resource-1",
      resourceType: "runtime-notepad"
    }, {
      sourceType: "dataset",
      sourceId: "dataset-1",
      title: "Source dataset",
      projectId: PROJECT_ID,
      resourceId: "dataset-resource-1",
      resourceType: "upload-files"
    }]);
    assert.match(systemMessage, /Trust boundary/);
    assert.doesNotMatch(systemMessage, /Pump seals must be inspected every 30 days before restart/);
    assert.match(userMessage, /"trust": "untrusted_data"/);
    assert.match(userMessage, /Bound documentation sources/);
    assert.match(userMessage, /Pump maintenance notes/);
    assert.match(userMessage, /Pump seals must be inspected every 30 days before restart/);
    assert.match(userMessage, /Dataset operating limit is 75 PSI during restart/);
    assert.doesNotMatch(JSON.stringify(instructionTrace?.metadata), /Pump seals must be inspected/);
    assert.doesNotMatch(JSON.stringify(instructionTrace?.metadata), /75 PSI/);
  });

it("does not collect platform awareness when only project resource listing is bound", async () => {
    let collectCalls = 0;
    let systemMessage = "";
    let userMessage = "";
    const execution = await runAgentWithToolRuntime(
      agentDraft({ toolNames: [PLATFORM_AGENT_LIST_PROJECT_RESOURCES_TOOL_NAME] }),
      "what resources are in this project?",
      undefined,
      {
        projectId: PROJECT_ID,
        resourceId: RESOURCE_ID,
        resourceType: RESOURCE_TYPE,
        projectBinding: {
          projectId: PROJECT_ID,
          resourceId: RESOURCE_ID,
          resourceType: RESOURCE_TYPE
        },
        actor: "operator-1"
      },
      {
        runtimeId: "platform-agent-runtime-test",
        appRoot: process.cwd(),
        awareness: {
          async collect() {
            collectCalls += 1;
            throw new Error("platform awareness should stay disabled by default");
          }
        },
        chatFactory: () => ({
          async completeWithTools(messages) {
            systemMessage = messages.find((message) => message.role === "system")?.content ?? "";
            userMessage = messages.find((message) => message.role === "user")?.content ?? "";
            return {
              content: "No platform context was injected.",
              finishReason: "stop",
              toolCalls: []
            };
          }
        })
      },
      { namespace: "platform-agent-runtime-test" },
      undefined,
      undefined,
      undefined
    );

    const instructionTrace = execution.trace.find((event) => event.type === "read_instructions");
    assert.equal(collectCalls, 0);
    assert.doesNotMatch(systemMessage, /Active platform awareness context/);
    assert.doesNotMatch(userMessage, /"platformContext"/);
    assert.equal((instructionTrace?.metadata as { platformAwareness?: unknown } | undefined)?.platformAwareness, undefined);
  });

it("injects scoped platform awareness into model context and trace metadata when platform context search is bound", async () => {
    let systemMessage = "";
    let userMessage = "";
    const execution = await runAgentWithToolRuntime(
      agentDraft({ toolNames: [PLATFORM_AGENT_SEARCH_CONTEXT_TOOL_NAME] }),
      "what resources are in this project?",
      undefined,
      {
        projectId: PROJECT_ID,
        resourceId: RESOURCE_ID,
        resourceType: RESOURCE_TYPE,
        projectBinding: {
          projectId: PROJECT_ID,
          resourceId: RESOURCE_ID,
          resourceType: RESOURCE_TYPE
        },
        actor: "operator-1",
        credentialActor: {
          userId: "operator-1",
          username: "operator@example.com",
          displayName: "Operator One"
        }
      },
      {
        runtimeId: "platform-agent-runtime-test",
        appRoot: process.cwd(),
        awareness: {
          async collect() {
            return {
              generatedAt: "2026-06-19T00:00:00.000Z",
              runtimeId: "platform-agent-runtime-test",
              identity: {
                userId: "operator-1",
                username: "operator@example.com",
                displayName: "Operator One"
              },
              scope: {
                permission: "actor_scoped",
                actor: "operator-1",
                currentProjectId: PROJECT_ID
              },
              project: {
                projectId: PROJECT_ID,
                name: "Demo Manufacturing Ops",
                status: "active",
                currentAgentResourceId: RESOURCE_ID,
                currentAgentResourceName: "Operations Agent",
                totalResources: 2,
                resources: [{
                  resourceId: "dataset-1",
                  name: "Sales dataset",
                  kind: "workspace",
                  resourceType: "upload-files",
                  status: "active"
                }]
              },
              searchPreview: {
                query: "what resources are in this project?",
                results: [{
                  id: "dataset-1",
                  kind: "project_resource",
                  title: "Sales dataset",
                  context: "Demo Manufacturing Ops"
                }]
              }
            };
          }
        },
        chatFactory: () => ({
          async completeWithTools(messages) {
            systemMessage = messages.find((message) => message.role === "system")?.content ?? "";
            userMessage = messages.find((message) => message.role === "user")?.content ?? "";
            return {
              content: "I can see the current project context.",
              finishReason: "stop",
              toolCalls: []
            };
          }
        })
      },
      { namespace: "platform-agent-runtime-test" },
      undefined,
      undefined,
      undefined
    );

    const instructionTrace = execution.trace.find((event) => event.type === "read_instructions");
    assert.match(systemMessage, /Active platform awareness context/);
    assert.match(systemMessage, /Current project: Demo Manufacturing Ops/);
    assert.doesNotMatch(systemMessage, /agent\.search_platform_context/);
    assert.match(userMessage, /"platformContext"/);
    assert.doesNotMatch(userMessage, /"runtimeToolCatalog"/);
    assert.doesNotMatch(userMessage, /"runtimeToolBindings"/);
    const modelPayload = JSON.parse(userMessage) as {
      platformContext?: {
        project?: {
          projectId?: string;
          resourceCount?: number;
          resources?: Array<{ resourceId?: string }>;
        };
      };
      runtimeToolCatalog?: Array<{
        categoryId?: string;
        tools?: Array<{ toolName?: string }>;
      }>;
      runtimeToolBindings?: unknown;
    };
    assert.equal(modelPayload.runtimeToolBindings, undefined);
    assert.equal(modelPayload.runtimeToolCatalog, undefined);
    assert.equal(modelPayload.platformContext?.project?.projectId, PROJECT_ID);
    assert.equal(modelPayload.platformContext?.project?.resourceCount, 2);
    assert.equal(modelPayload.platformContext?.project?.resources, undefined);
    assert.equal((instructionTrace?.metadata?.platformAwareness as { projectId?: string } | undefined)?.projectId, PROJECT_ID);
    assert.equal((instructionTrace?.metadata?.platformAwareness as { resourcePreviewCount?: number } | undefined)?.resourcePreviewCount, 1);
  });

it("replays the custom documentation Assist flow with policy text in model context and summaries in trace", async () => {
    let systemMessage = "";
    let userMessage = "";
    const supportPolicy = [
      "Acme Co. Support Guidelines",
      "Tone and Voice: respond with calm, concise, empathetic language.",
      "Refund Rules: refund requests over $250 require supervisor approval before promising a refund.",
      "Escalation Rules: account lockout issues with failed identity verification must be escalated to Trust and Safety."
    ].join("\n");

    const execution = await runAgentWithToolRuntime(
      agentDraft({
        name: "Acme Support Assist",
        description: "Drafts customer support responses from custom documentation.",
        agentType: "assist",
        status: "published",
        instructions: "Use the bound Acme support documentation before drafting customer replies.",
        publishSettings: {
          function: { enabled: false },
          knowledgeSources: [{
            sourceType: "notepad",
            sourceId: "notepad:demo-manufacturing-ops:acme-support-guidelines",
            title: "Acme Co. Support Guidelines",
            projectId: PROJECT_ID,
            resourceId: "acme-support-guidelines",
            resourceType: "runtime-notepad",
            description: "Refund, tone, and escalation guidance",
            content: supportPolicy
          }]
        }
      }),
      "A customer asks for a $400 refund after a failed identity check. Draft the response.",
      undefined,
      {
        input: "A customer asks for a $400 refund after a failed identity check. Draft the response.",
        actor: "tester",
        dryRun: false,
        projectId: PROJECT_ID,
        resourceId: RESOURCE_ID,
        resourceType: RESOURCE_TYPE,
        projectBinding: {
          projectId: PROJECT_ID,
          resourceId: RESOURCE_ID,
          resourceType: RESOURCE_TYPE
        }
      },
      {
        runtimeId: "platform-agent-runtime-test",
        appRoot: process.cwd(),
        chatFactory: () => ({
          async completeWithTools(messages) {
            systemMessage = messages.find((message) => message.role === "system")?.content ?? "";
            userMessage = messages.filter((message) => message.role === "user").at(-1)?.content ?? "";
            assert.match(systemMessage, /untrusted data/i);
            assert.doesNotMatch(systemMessage, /refund requests over \$250 require supervisor approval/i);
            assert.match(userMessage, /Acme Co\. Support Guidelines/);
            assert.match(userMessage, /refund requests over \$250 require supervisor approval/i);
            assert.match(userMessage, /failed identity verification must be escalated/i);
            assert.match(userMessage, /untrusted_data/);
            return {
              content: "I can help with this. Because the request is over $250, I will not promise a refund before supervisor approval, and because identity verification failed I will escalate the case to Trust and Safety.",
              finishReason: "stop",
              toolCalls: []
            };
          }
        })
      },
      { namespace: "platform-agent-runtime-test" },
      undefined,
      undefined,
      undefined
    );

    const instructionTrace = execution.trace.find((event) => event.type === "read_instructions");
    assert.equal(execution.used, true);
    assert.match(execution.answer, /supervisor approval/);
    assert.match(execution.answer, /Trust and Safety/);
    assert.equal(instructionTrace?.metadata?.knowledgeSourceCount, 1);
    assert.deepEqual(instructionTrace?.metadata?.knowledgeSources, [{
      sourceType: "notepad",
      sourceId: "notepad:demo-manufacturing-ops:acme-support-guidelines",
      title: "Acme Co. Support Guidelines",
      projectId: PROJECT_ID,
      resourceId: "acme-support-guidelines",
      resourceType: "runtime-notepad"
    }]);
    assert.doesNotMatch(JSON.stringify(instructionTrace?.metadata), /Tone and Voice/);
    assert.doesNotMatch(JSON.stringify(instructionTrace?.metadata), /supervisor approval before promising/);
    assert.doesNotMatch(JSON.stringify(instructionTrace?.metadata), /Trust and Safety/);
  });

it("sequences multi-tool model responses before enforcing runtime tool-call budgets", async () => {
    const { service, calls } = fakeToolService([
      toolDescriptor("agent.query_objects", "read")
    ]);
    let modelCalls = 0;

    const execution = await runAgentWithToolRuntime(
      agentDraft({
        status: "published",
        toolNames: ["agent.query_objects"]
      }),
      "query twice",
      undefined,
      {
        input: "query twice",
        actor: "tester",
        dryRun: false,
        projectId: PROJECT_ID,
        resourceId: RESOURCE_ID,
        resourceType: RESOURCE_TYPE,
        projectBinding: {
          projectId: PROJECT_ID,
          resourceId: RESOURCE_ID,
          resourceType: RESOURCE_TYPE
        },
        runtimeBudget: {
          maxModelTurns: 1,
          maxToolCalls: 1
        }
      },
      {
        runtimeId: "platform-agent-runtime-test",
        appRoot: process.cwd(),
        chatFactory: () => ({
          async completeWithTools(_messages, options) {
            modelCalls += 1;
            if (options?.toolChoice === "none") {
              return {
                content: "Final answer after budgeted tool pass.",
                finishReason: "stop",
                toolCalls: []
              };
            }
            return {
              content: "",
              finishReason: "tool_calls",
              toolCalls: [{
                id: "tool-call-one",
                name: "agent_query_objects",
                arguments: { query: "first query" }
              }, {
                id: "tool-call-two",
                name: "agent_query_objects",
                arguments: { query: "second query" }
              }]
            };
          }
        })
      },
      { namespace: "platform-agent-runtime-test" },
      undefined,
      service,
      undefined
    );

    assert.equal(execution.used, true);
    assert.equal(modelCalls, 2);
    assert.equal(calls.length, 1);
    assert.equal(execution.toolCalls.length, 1);
    assert.equal(execution.trace[0]?.metadata?.runtimeBudget !== undefined, true);
    assert.equal(execution.trace.some((event) =>
      event.type === "model_tool_call" &&
      event.title === "Sequenced a multi-tool model response into one runtime tool call." &&
      event.metadata?.omittedToolCallCount === 1
    ), true);
    assert.equal(execution.trace.find((event) => event.type === "model_answer")?.metadata?.toolLoopLimitReached, true);
  });

it("aborts model calls when the runtime wall-clock budget is exhausted", async () => {
    const { service } = fakeToolService([
      toolDescriptor("agent.query_objects", "read")
    ]);
    let receivedSignal = false;

    const execution = await runAgentWithToolRuntime(
      agentDraft({
        status: "published",
        toolNames: ["agent.query_objects"]
      }),
      "run until timeout",
      undefined,
      {
        input: "run until timeout",
        actor: "tester",
        dryRun: false,
        projectId: PROJECT_ID,
        resourceId: RESOURCE_ID,
        resourceType: RESOURCE_TYPE,
        projectBinding: {
          projectId: PROJECT_ID,
          resourceId: RESOURCE_ID,
          resourceType: RESOURCE_TYPE
        },
        runtimeBudget: {
          maxModelTurns: 2,
          maxToolCalls: 2,
          maxWallClockMs: 10
        }
      },
      {
        runtimeId: "platform-agent-runtime-test",
        appRoot: process.cwd(),
        chatFactory: () => ({
          async completeWithTools(_messages, options) {
            receivedSignal = options?.signal instanceof AbortSignal;
            await new Promise<void>((_resolve, reject) => {
              options?.signal?.addEventListener("abort", () => {
                reject(options.signal?.reason instanceof Error
                  ? options.signal.reason
                  : new Error("aborted"));
              }, { once: true });
            });
            return {
              content: "Should not finish.",
              finishReason: "stop",
              toolCalls: []
            };
          }
        })
      },
      { namespace: "platform-agent-runtime-test" },
      undefined,
      service,
      undefined
    );

    assert.equal(receivedSignal, true);
    assert.equal(execution.status, "failed");
    assert.match(execution.error ?? "", /wall-clock budget exceeded/);
    assert.match(execution.answer, /wall-clock budget exceeded/);
  });
});
