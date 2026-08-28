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

describe("platform agent DAG orchestration", () => {
it("reuses identical same-run read tool calls without executing the tool again", async () => {
    const { service, calls } = fakeToolService([
      toolDescriptor("agent.call_function", "read")
    ]);
    const draft = agentDraft({
      status: "published",
      toolNames: ["agent.call_function"],
      toolBindings: [{
        toolName: "agent.call_function",
        config: { functionId: "logic.microport-compare" }
      }]
    });
    const messages: ChatMessage[] = [{ role: "user", content: "compare documents" }];
    const toolCalls: AgentToolCallPreview[] = [];
    const trace: PlatformAgentTraceEvent[] = [];
    const request = { actor: "tester" };
    const runtimeBudget = {
      maxModelTurns: 4,
      maxProviderCalls: 5,
      maxToolCalls: 20,
      maxWallClockMs: 120_000
    };
    const batchInput = {
      turn: 1,
      draft,
      input: "compare documents",
      variables: undefined,
      request,
      tools: service,
      providerNameToToolName: new Map([["agent_call_function", "agent.call_function"]]),
      bindingByToolName: new Map([["agent.call_function", draft.toolBindings?.[0] ?? { toolName: "agent.call_function" }]]),
      descriptorByToolName: new Map([["agent.call_function", toolDescriptor("agent.call_function", "read")]]),
      messages,
      toolCalls,
      trace,
      runtimeBudget
    };

    await runAgentModelToolCallBatch({
      ...batchInput,
      result: {
        content: "",
        finishReason: "tool_calls",
        toolCalls: [{
          id: "logic-call-one",
          name: "agent_call_function",
          arguments: { documentBundle: { files: ["invoice.xlsx", "\u62a5\u5173\u5355.pdf"] } }
        }]
      }
    });
    await runAgentModelToolCallBatch({
      ...batchInput,
      turn: 2,
      result: {
        content: "",
        finishReason: "tool_calls",
        toolCalls: [{
          id: "logic-call-two",
          name: "agent_call_function",
          arguments: { documentBundle: { files: ["invoice.xlsx", "\u62a5\u5173\u5355.pdf"] } }
        }]
      }
    });

    assert.equal(calls.length, 1);
    assert.equal(toolCalls.length, 2);
    assert.match(toolCalls[1]?.resultSummary ?? "", /Reused previous agent\.call_function result/);
    assert.deepEqual(toolCalls[1]?.resultPreview, {
      reused: true,
      reason: "identical_tool_input",
      originalResultSummary: "Ran agent.call_function"
    });
    assert.equal(trace.some((event) =>
      event.type === "tool_result" &&
      event.status === "skipped" &&
      event.metadata?.sameRunDuplicateReuse === true
    ), true);
    assert.equal(messages.some((message) =>
      message.role === "tool" &&
      message.tool_call_id === "logic-call-two" &&
      message.content.includes("identical_tool_input")
    ), true);
  });

it("advances model-order multi-tool sequencing past completed same-run read inputs", async () => {
    const { service, calls } = fakeToolService([
      toolDescriptor("agent.inspect_session_excel", "read")
    ]);
    const draft = agentDraft({
      status: "published",
      toolNames: ["agent.inspect_session_excel"]
    });
    const messages: ChatMessage[] = [{ role: "user", content: "compare invoice and declaration" }];
    const toolCalls: AgentToolCallPreview[] = [];
    const trace: PlatformAgentTraceEvent[] = [];
    const request = { actor: "tester" };
    const runtimeBudget = {
      maxModelTurns: 4,
      maxProviderCalls: 5,
      maxToolCalls: 20,
      maxWallClockMs: 120_000
    };
    const batchInput = {
      draft,
      input: "compare invoice and declaration",
      variables: undefined,
      request,
      tools: service,
      providerNameToToolName: new Map([["agent_inspect_session_excel", "agent.inspect_session_excel"]]),
      bindingByToolName: new Map([["agent.inspect_session_excel", { toolName: "agent.inspect_session_excel" }]]),
      descriptorByToolName: new Map([["agent.inspect_session_excel", toolDescriptor("agent.inspect_session_excel", "read")]]),
      messages,
      toolCalls,
      trace,
      runtimeBudget
    };

    await runAgentModelToolCallBatch({
      ...batchInput,
      turn: 1,
      result: {
        content: "",
        finishReason: "tool_calls",
        toolCalls: [{
          id: "inspect-invoice-one",
          name: "agent_inspect_session_excel",
          arguments: { fileName: "invoice.xlsx" }
        }, {
          id: "inspect-declaration-one",
          name: "agent_inspect_session_excel",
          arguments: { fileName: "出口报关单-菲律宾.xlsx" }
        }]
      }
    });
    await runAgentModelToolCallBatch({
      ...batchInput,
      turn: 2,
      result: {
        content: "",
        finishReason: "tool_calls",
        toolCalls: [{
          id: "inspect-invoice-two",
          name: "agent_inspect_session_excel",
          arguments: { fileName: "invoice.xlsx" }
        }, {
          id: "inspect-declaration-two",
          name: "agent_inspect_session_excel",
          arguments: { fileName: "出口报关单-菲律宾.xlsx" }
        }]
      }
    });

    assert.equal(calls.length, 2);
    assert.equal((calls[0]?.input as { fileName?: string }).fileName, "invoice.xlsx");
    assert.equal((calls[1]?.input as { fileName?: string }).fileName, "出口报关单-菲律宾.xlsx");
    assert.equal(toolCalls.length, 2);
    assert.equal(toolCalls[0]?.resultSummary, "Ran agent.inspect_session_excel");
    assert.equal(toolCalls[1]?.resultSummary, "Ran agent.inspect_session_excel");
    assert.deepEqual(
      trace
        .filter((event) => event.title === "Sequenced a multi-tool model response into one runtime tool call.")
        .map((event) => event.metadata?.selectedToolCallIndex),
      [0, 1]
    );
  });

it("does not reuse governed write proposal results as read checkpoints during resume", async () => {
    const { service, calls } = fakeToolService([
      toolDescriptor("agent.apply_action", "write")
    ]);
    const draft = agentDraft({
      status: "published",
      toolNames: ["agent.apply_action"],
      toolBindings: [{
        toolName: "agent.apply_action",
        config: {
          actionTypeId: "action.update-order",
          objectTypeId: "Order"
        }
      }]
    });
    const request = {
      actor: "tester"
    };
    const toolArguments = {
      objectId: "order-1",
      parameters: {
        status: "approved"
      }
    };
    const binding = draft.toolBindings?.[0] ?? { toolName: "agent.apply_action" };
    const matchingToolInput = agentToolRunInput(
      draft,
      "prepare update proposal",
      undefined,
      "agent_studio_run",
      binding,
      toolArguments
    );
    const checkpointCalls: AgentToolCallPreview[] = [];
    const messages: ChatMessage[] = [{ role: "user", content: "prepare update proposal" }];
    const toolCalls: AgentToolCallPreview[] = [];
    const trace: PlatformAgentTraceEvent[] = [];

    await runAgentModelToolCallBatch({
      result: {
        content: "",
        finishReason: "tool_calls",
        toolCalls: [{
          id: "tool-call-proposal",
          name: "agent_apply_action",
          arguments: toolArguments
        }]
      },
      turn: 1,
      draft,
      input: "prepare update proposal",
      variables: undefined,
      request,
      tools: service,
      providerNameToToolName: new Map([["agent_apply_action", "agent.apply_action"]]),
      bindingByToolName: new Map([["agent.apply_action", binding]]),
      descriptorByToolName: new Map([["agent.apply_action", toolDescriptor("agent.apply_action", "write")]]),
      messages,
      toolCalls,
      trace,
      runtimeBudget: {
        maxModelTurns: 4,
        maxProviderCalls: 5,
        maxToolCalls: 20,
        maxWallClockMs: 120_000
      },
      hooks: {
        resumeReadToolCheckpoints: [{
          toolName: "agent.apply_action",
          inputHash: testCheckpointHash(matchingToolInput),
          scope: {
            projectId: PROJECT_ID,
            resourceId: RESOURCE_ID,
            resourceType: RESOURCE_TYPE
          },
          call: {
            name: "agent.apply_action",
            permission: "write",
            ok: true,
            resultSummary: "Reused proposal that must not be trusted.",
            resultPreview: {
              proposal: {
                proposalId: "stale-proposal"
              }
            }
          }
        }],
        readToolCheckpoint: async (checkpoint) => {
          checkpointCalls.push(checkpoint.call);
        }
      }
    });

    assert.equal(calls.length, 1);
    assert.equal(calls[0]?.toolName, "agent.apply_action");
    assert.equal(toolCalls[0]?.resultSummary, "Ran agent.apply_action");
    assert.equal(checkpointCalls.length, 0);
    assert.equal(trace.some((event) => event.title.includes("Reused read tool checkpoint")), false);
  });

it("does not checkpoint failed read tool results for later retries", async () => {
    const { service, calls } = fakeFailingReadToolService("temporary connector failure");
    const draft = agentDraft({
      status: "published",
      toolNames: ["agent.query_objects"]
    });
    const checkpointCalls: AgentToolCallPreview[] = [];
    const messages: ChatMessage[] = [{ role: "user", content: "query work orders" }];
    const toolCalls: AgentToolCallPreview[] = [];
    const trace: PlatformAgentTraceEvent[] = [];

    const batch = await runAgentModelToolCallBatch({
      result: {
        content: "",
        finishReason: "tool_calls",
        toolCalls: [{
          id: "failed-query-call",
          name: "agent_query_objects",
          arguments: {
            query: "open work orders"
          }
        }]
      },
      turn: 1,
      draft,
      input: "query work orders",
      variables: undefined,
      request: {
        actor: "tester"
      },
      tools: service,
      providerNameToToolName: new Map([["agent_query_objects", "agent.query_objects"]]),
      bindingByToolName: new Map([["agent.query_objects", { toolName: "agent.query_objects" }]]),
      descriptorByToolName: new Map([["agent.query_objects", toolDescriptor("agent.query_objects", "read")]]),
      messages,
      toolCalls,
      trace,
      runtimeBudget: {
        maxModelTurns: 4,
        maxProviderCalls: 5,
        maxToolCalls: 20,
        maxWallClockMs: 120_000
      },
      hooks: {
        readToolCheckpoint: async (checkpoint) => {
          checkpointCalls.push(checkpoint.call);
        }
      }
    });

    assert.equal(batch.executedToolCalls.length, 1);
    assert.equal(calls.length, 1);
    assert.equal(toolCalls[0]?.ok, false);
    assert.equal(toolCalls[0]?.error, "temporary connector failure");
    assert.equal(checkpointCalls.length, 0);
    assert.equal(trace.some((event) =>
      event.type === "tool_result" &&
      event.status === "failed" &&
      event.error === "temporary connector failure"
    ), true);
  });

it("exposes a single model tool-loop turn as a reusable runtime unit", async () => {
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
    const messages: ChatMessage[] = [{ role: "user", content: "query sales" }];
    const toolCalls: AgentToolCallPreview[] = [];
    const trace: PlatformAgentTraceEvent[] = [];
    let reserved = 0;

    const turn = await runAgentModelToolLoopTurn({
      client: {
        async completeWithTools() {
          return {
            content: "",
            finishReason: "tool_calls",
            toolCalls: [{
              id: "tool-call-loop",
              name: "agent_query_objects",
              arguments: { query: "sales" }
            }],
            usage: {
              inputTokens: 6,
              outputTokens: 4,
              totalTokens: 10
            }
          };
        }
      },
      messages,
      definitions: [{
        type: "function",
        function: {
          name: "agent_query_objects",
          description: "Query objects",
          parameters: { type: "object", properties: {} }
        }
      }],
      toolChoice: "auto",
      turn: 1,
      progressMessage: "Running loop turn.",
      accumulatedUsage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
      providerCalls: 0,
      runtimeBudget: {
        maxModelTurns: 4,
        maxProviderCalls: 5,
        maxToolCalls: 20,
        maxWallClockMs: 120_000
      },
      reserveProviderCall: async () => {
        reserved += 1;
        return reserved;
      },
      releaseProviderCall: async () => undefined,
      recordProviderUsage: async () => undefined,
      draft,
      userInput: "query sales",
      variables: undefined,
      request: {
        actor: "tester"
      },
      tools: service,
      providerNameToToolName: new Map([["agent_query_objects", "agent.query_objects"]]),
      bindingByToolName: new Map([["agent.query_objects", draft.toolBindings?.[0] ?? { toolName: "agent.query_objects" }]]),
      descriptorByToolName: new Map([["agent.query_objects", toolDescriptor("agent.query_objects", "read")]]),
      toolCalls,
      trace
    });

    assert.equal(turn.hasToolCalls, true);
    assert.equal(turn.providerCalls, 1);
    assert.equal(turn.toolBatch?.executedToolCalls.length, 1);
    assert.equal(calls.length, 1);
    assert.equal(toolCalls[0]?.name, "agent.query_objects");
    assert.equal(messages.some((message) => message.role === "assistant"), true);
    assert.equal(messages.some((message) => message.role === "tool" && message.tool_call_id === "tool-call-loop"), true);
  });

it("executes a model turn and tool batch through the DAG harness", async () => {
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
    const messages: ChatMessage[] = [{ role: "user", content: "query sales" }];
    const toolCalls: AgentToolCallPreview[] = [];
    const trace: PlatformAgentTraceEvent[] = [];
    let reserved = 0;

    const turn = await runAgentModelToolLoopTurnDag({
      client: {
        async completeWithTools() {
          return {
            content: "",
            finishReason: "tool_calls",
            toolCalls: [{
              id: "tool-call-dag",
              name: "agent_query_objects",
              arguments: { query: "sales" }
            }],
            usage: {
              inputTokens: 6,
              outputTokens: 4,
              totalTokens: 10
            }
          };
        }
      },
      messages,
      definitions: [{
        type: "function",
        function: {
          name: "agent_query_objects",
          description: "Query objects",
          parameters: { type: "object", properties: {} }
        }
      }],
      toolChoice: "auto",
      turn: 1,
      progressMessage: "Running loop turn.",
      accumulatedUsage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
      providerCalls: 0,
      runtimeBudget: {
        maxModelTurns: 4,
        maxProviderCalls: 5,
        maxToolCalls: 20,
        maxWallClockMs: 120_000
      },
      reserveProviderCall: async () => {
        reserved += 1;
        return reserved;
      },
      releaseProviderCall: async () => undefined,
      recordProviderUsage: async () => undefined,
      draft,
      userInput: "query sales",
      variables: undefined,
      request: {
        actor: "tester"
      },
      tools: service,
      providerNameToToolName: new Map([["agent_query_objects", "agent.query_objects"]]),
      bindingByToolName: new Map([["agent.query_objects", draft.toolBindings?.[0] ?? { toolName: "agent.query_objects" }]]),
      descriptorByToolName: new Map([["agent.query_objects", toolDescriptor("agent.query_objects", "read")]]),
      toolCalls,
      trace,
      now: (() => {
        let tick = 0;
        return () => `2026-06-15T00:00:0${tick++}.000Z`;
      })()
    });

    assert.equal(turn.hasToolCalls, true);
    assert.equal(turn.providerCalls, 1);
    assert.equal(turn.toolBatch?.executedToolCalls.length, 1);
    assert.equal(calls.length, 1);
    assert.deepEqual(turn.dag.waves.map((wave) => wave.nodeIds), [
      ["agent-plan:model:turn:1"],
      ["agent-plan:tools:turn:1"]
    ]);
    assert.equal(toolCalls[0]?.name, "agent.query_objects");
    assert.equal(messages.some((message) => message.role === "assistant"), true);
    assert.equal(messages.some((message) => message.role === "tool" && message.tool_call_id === "tool-call-dag"), true);
  });

it("keeps final-answer model turns separate from tool batch side effects", async () => {
    const messages: ChatMessage[] = [{ role: "user", content: "answer directly" }];
    let reserved = 0;

    const turn = await runAgentModelToolLoopTurn({
      client: {
        async completeWithTools() {
          return {
            content: "Direct answer.",
            finishReason: "stop",
            toolCalls: [],
            usage: {
              inputTokens: 3,
              outputTokens: 2,
              totalTokens: 5
            }
          };
        }
      },
      messages,
      definitions: [],
      toolChoice: "none",
      turn: 1,
      progressMessage: "Running direct-answer turn.",
      accumulatedUsage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
      providerCalls: 0,
      runtimeBudget: {
        maxModelTurns: 4,
        maxProviderCalls: 5,
        maxToolCalls: 20,
        maxWallClockMs: 120_000
      },
      reserveProviderCall: async () => {
        reserved += 1;
        return reserved;
      },
      releaseProviderCall: async () => undefined,
      recordProviderUsage: async () => undefined,
      draft: agentDraft({ status: "published" }),
      userInput: "answer directly",
      variables: undefined,
      request: {
        actor: "tester"
      },
      tools: undefined,
      providerNameToToolName: new Map(),
      bindingByToolName: new Map(),
      descriptorByToolName: new Map(),
      toolCalls: [],
      trace: []
    });

    assert.equal(turn.hasToolCalls, false);
    assert.equal(turn.toolBatch, undefined);
    assert.equal(turn.result.content, "Direct answer.");
    assert.equal(turn.providerCalls, 1);
    assert.deepEqual(messages, [{ role: "user", content: "answer directly" }]);
  });

it("exposes final-answer synthesis as a reusable runtime unit", async () => {
    const progress: string[] = [];
    const trace: PlatformAgentTraceEvent[] = [];
    const result = await runAgentFinalAnswerSynthesis({
      draft: agentDraft({ status: "published" }),
      userInput: "answer with evidence",
      toolCalls: [{
        name: "agent.query_objects",
        permission: "read",
        ok: true,
        resultSummary: "Found 3 open work orders."
      }],
      trace,
      content: "There are 3 open work orders.",
      finishReason: "stop",
      turn: 2,
      providerCalls: 2,
      observedUsage: {
        inputTokens: 20,
        outputTokens: 8,
        totalTokens: 28
      },
      estimatedCost: {
        currency: "USD",
        pricingUnit: "per_million_tokens",
        estimatedUsd: 0.00012
      },
      progressMessage: "Model returned final answer.",
      traceMessage: "Model returned final answer",
      hooks: {
        progress: async (event) => {
          progress.push(`${event.phase}:${event.status}:${event.turn}:${event.message}`);
        }
      }
    });

    assert.match(result.answer, /3 open work orders/);
    assert.deepEqual(progress, ["final_answer:completed:2:Model returned final answer."]);
    assert.equal(trace[0]?.type, "model_answer");
    assert.equal(trace[0]?.metadata?.providerCalls, 2);
    assert.deepEqual(trace[0]?.metadata?.usage, {
      inputTokens: 20,
      outputTokens: 8,
      totalTokens: 28
    });
  });

it("exposes runtime error synthesis as a reusable runtime unit", async () => {
    const progress: string[] = [];
    const trace: PlatformAgentTraceEvent[] = [];
    const result = await runAgentRuntimeErrorSynthesis({
      draft: agentDraft({ status: "published" }),
      userInput: "answer after failure",
      toolCalls: [{
        name: "agent.query_objects",
        permission: "read",
        ok: true,
        resultSummary: "Found prior tool evidence."
      }],
      trace,
      message: "provider unavailable",
      progressMessage: "LLM tool loop failed.",
      traceMessage: "LLM tool loop failed",
      hooks: {
        progress: async (event) => {
          progress.push(`${event.phase}:${event.status}:${event.message}:${event.error}`);
        }
      }
    });

    assert.match(result.answer, /provider unavailable/);
    assert.match(result.answer, /Agent run failed before producing a final model answer/);
    assert.deepEqual(progress, ["runtime_error:failed:LLM tool loop failed.:provider unavailable"]);
    assert.equal(trace[0]?.type, "runtime_error");
    assert.equal(trace[0]?.error, "provider unavailable");
    assert.equal(trace[0]?.metadata?.toolCallCount, 1);
  });

it("exposes the successful model/tool-loop runtime as a reusable orchestration unit", async () => {
    const progress: string[] = [];
    let reserved = 0;
    const toolCalls: AgentToolCallPreview[] = [];
    const trace: PlatformAgentTraceEvent[] = [];
    const runtime = await runAgentModelToolLoopRuntime({
      client: {
        async completeWithTools() {
          return {
            content: "Direct orchestration answer.",
            finishReason: "stop",
            toolCalls: [],
            usage: {
              inputTokens: 9,
              outputTokens: 5,
              totalTokens: 14
            }
          };
        }
      },
      messages: [{ role: "user", content: "answer" }],
      definitions: [],
      draft: agentDraft({ status: "published" }),
      userInput: "answer",
      variables: undefined,
      request: { actor: "tester" },
      tools: undefined,
      bindings: [],
      providerNameToToolName: new Map(),
      bindingByToolName: new Map(),
      descriptorByToolName: new Map(),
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
      reserveProviderCall: async () => {
        reserved += 1;
        return reserved;
      },
      releaseProviderCall: async () => undefined,
      recordProviderUsage: async () => undefined,
      hooks: {
        progress: async (event) => {
          progress.push(`${event.phase}:${event.status}:${event.turn ?? ""}`);
        }
      }
    });

    assert.equal(runtime.answer, "Direct orchestration answer.");
    assert.equal(runtime.providerCalls, 1);
    assert.deepEqual(runtime.observedUsage, {
      inputTokens: 9,
      outputTokens: 5,
      totalTokens: 14
    });
    assert.deepEqual(progress, [
      "model_turn:running:1",
      "model_turn:completed:1",
      "final_answer:completed:1"
    ]);
    assert.equal(trace.some((event) => event.type === "model_answer"), true);
  });

it("normalizes reasoning-only final turns into standard assistant content", async () => {
    const progress: string[] = [];
    const requests: Array<{ toolChoice?: "auto" | "none"; toolCount: number; messageCount: number }> = [];
    let reserved = 0;
    const toolCalls: AgentToolCallPreview[] = [];
    const trace: PlatformAgentTraceEvent[] = [];

    const runtime = await runAgentModelToolLoopRuntime({
      client: {
        async completeWithTools(messages, options) {
          requests.push({
            toolChoice: options?.toolChoice,
            toolCount: options?.tools?.length ?? 0,
            messageCount: messages.length
          });
          return requests.length === 1
            ? {
                content: "",
                reasoningContent: "The user asked for a direct acknowledgement.\n\nDirect orchestration answer.",
                finishReason: "stop",
                toolCalls: [],
                usage: {
                  inputTokens: 9,
                  outputTokens: 8,
                  totalTokens: 17
                }
              }
            : {
                content: "Direct orchestration answer.",
                finishReason: "stop",
                toolCalls: [],
                usage: {
                  inputTokens: 11,
                  outputTokens: 5,
                  totalTokens: 16
                }
              };
        }
      },
      messages: [{ role: "user", content: "answer directly" }],
      definitions: [{
        type: "function",
        function: {
          name: "agent_query_objects",
          parameters: { type: "object", properties: {} }
        }
      }],
      draft: agentDraft({ status: "published", toolNames: ["agent.query_objects"] }),
      userInput: "answer directly",
      variables: undefined,
      request: { actor: "tester" },
      tools: undefined,
      bindings: [{ toolName: "agent.query_objects" }],
      providerNameToToolName: new Map([["agent_query_objects", "agent.query_objects"]]),
      bindingByToolName: new Map([["agent.query_objects", { toolName: "agent.query_objects" }]]),
      descriptorByToolName: new Map(),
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
      reserveProviderCall: async () => {
        reserved += 1;
        return reserved;
      },
      releaseProviderCall: async () => undefined,
      recordProviderUsage: async () => undefined,
      hooks: {
        progress: async (event) => {
          progress.push(`${event.phase}:${event.status}:${event.turn ?? ""}`);
        }
      }
    });

    assert.equal(runtime.status, "completed");
    assert.equal(runtime.answer, "Direct orchestration answer.");
    assert.equal(runtime.providerCalls, 2);
    assert.deepEqual(requests, [
      { toolChoice: "auto", toolCount: 1, messageCount: 1 },
      { toolChoice: "none", toolCount: 0, messageCount: 2 }
    ]);
    assert.deepEqual(progress, [
      "model_turn:running:1",
      "model_turn:completed:1",
      "model_turn:running:2",
      "model_turn:completed:2",
      "final_answer:completed:2"
    ]);
    assert.equal(trace.filter((event) => event.type === "model_turn").length, 2);
    assert.equal(trace.some((event) => event.type === "model_answer"), true);
  });

it("executes model, post-query, and final answer stages through the DAG harness", async () => {
    const progress: string[] = [];
    let reserved = 0;
    const toolCalls: AgentToolCallPreview[] = [];
    const trace: PlatformAgentTraceEvent[] = [];
    const runtime = await runAgentModelToolLoopRuntimeDag({
      plan: {
        planId: "model-loop-dag-test",
        version: 1,
        updatedAt: "2026-06-15T00:00:00.000Z",
        nodes: [
          { nodeId: "agent-plan:model", kind: "model_turn", status: "pending", label: "Model" },
          { nodeId: "agent-plan:post-query", kind: "post_query_command", status: "pending", label: "Post-query" },
          { nodeId: "agent-plan:final", kind: "final_answer", status: "pending", label: "Final" }
        ],
        edges: [
          { fromNodeId: "agent-plan:model", toNodeId: "agent-plan:post-query" },
          { fromNodeId: "agent-plan:post-query", toNodeId: "agent-plan:final" }
        ]
      },
      client: {
        async completeWithTools() {
          return {
            content: "DAG orchestration answer.",
            finishReason: "stop",
            toolCalls: [],
            usage: {
              inputTokens: 7,
              outputTokens: 6,
              totalTokens: 13
            }
          };
        }
      },
      messages: [{ role: "user", content: "answer" }],
      definitions: [],
      draft: agentDraft({ status: "published" }),
      userInput: "answer",
      variables: undefined,
      request: { actor: "tester" },
      tools: undefined,
      bindings: [],
      providerNameToToolName: new Map(),
      bindingByToolName: new Map(),
      descriptorByToolName: new Map(),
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
      reserveProviderCall: async () => {
        reserved += 1;
        return reserved;
      },
      releaseProviderCall: async () => undefined,
      recordProviderUsage: async () => undefined,
      hooks: {
        progress: async (event) => {
          progress.push(`${event.phase}:${event.status}:${event.turn ?? ""}`);
        }
      },
      now: (() => {
        let tick = 0;
        return () => `2026-06-15T00:00:0${tick++}.000Z`;
      })()
    });

    assert.equal(runtime.answer, "DAG orchestration answer.");
    assert.equal(runtime.providerCalls, 1);
    assert.deepEqual(runtime.dag.waves.map((wave) => wave.nodeIds), [
      ["agent-plan:model"],
      ["agent-plan:post-query"],
      ["agent-plan:final"]
    ]);
    assert.deepEqual(progress, [
      "model_turn:running:1",
      "model_turn:completed:1",
      "final_answer:completed:1"
    ]);
    assert.equal(runtime.dag.plan.nodes.find((node) => node.nodeId === "agent-plan:final")?.status, "completed");
    assert.equal(trace.some((event) => event.type === "model_answer"), true);
  });

it("can run model-loop turns through local DAGs inside the DAG-backed runtime path", async () => {
    const progress: string[] = [];
    const turnPlanUpdates: string[] = [];
    let reserved = 0;
    const toolCalls: AgentToolCallPreview[] = [];
    const trace: PlatformAgentTraceEvent[] = [];
    const runtime = await runAgentModelToolLoopRuntimeDag({
      plan: {
        planId: "model-loop-dag-test",
        version: 1,
        updatedAt: "2026-06-15T00:00:00.000Z",
        nodes: [
          { nodeId: "agent-plan:model", kind: "model_turn", status: "pending", label: "Model" },
          { nodeId: "agent-plan:post-query", kind: "post_query_command", status: "pending", label: "Post-query" },
          { nodeId: "agent-plan:final", kind: "final_answer", status: "pending", label: "Final" }
        ],
        edges: [
          { fromNodeId: "agent-plan:model", toNodeId: "agent-plan:post-query" },
          { fromNodeId: "agent-plan:post-query", toNodeId: "agent-plan:final" }
        ]
      },
      client: {
        async completeWithTools() {
          return {
            content: "Nested DAG answer.",
            finishReason: "stop",
            toolCalls: [],
            usage: {
              inputTokens: 4,
              outputTokens: 4,
              totalTokens: 8
            }
          };
        }
      },
      messages: [{ role: "user", content: "answer" }],
      definitions: [],
      draft: agentDraft({ status: "published" }),
      userInput: "answer",
      variables: undefined,
      request: { actor: "tester" },
      tools: undefined,
      bindings: [],
      providerNameToToolName: new Map(),
      bindingByToolName: new Map(),
      descriptorByToolName: new Map(),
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
      reserveProviderCall: async () => {
        reserved += 1;
        return reserved;
      },
      releaseProviderCall: async () => undefined,
      recordProviderUsage: async () => undefined,
      hooks: {
        modelToolLoopTurnDag: true,
        modelToolLoopTurnDagPlanUpdate: async (plan) => {
          turnPlanUpdates.push(plan.nodes.map((node) => `${node.nodeId}:${node.status}`).join("|"));
        },
        progress: async (event) => {
          progress.push(`${event.phase}:${event.status}:${event.turn ?? ""}`);
        }
      }
    });

    assert.equal(runtime.answer, "Nested DAG answer.");
    assert.equal(runtime.providerCalls, 1);
    assert.equal(turnPlanUpdates.some((update) =>
      update.includes("agent-plan:model:turn:1:running")
    ), true);
    assert.equal(turnPlanUpdates.at(-1)?.includes("agent-plan:tools:turn:1:completed"), true);
    assert.deepEqual(progress, [
      "model_turn:running:1",
      "model_turn:completed:1",
      "final_answer:completed:1"
    ]);
  });

it("executes continuation work items as a reusable runtime unit", async () => {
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
    const messages: ChatMessage[] = [{ role: "user", content: "resume tool batch" }];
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
        pendingNodeIds: ["agent-plan:tools:turn:2"],
        failedNodeIds: [],
        runningNodeIds: [],
        resumeNodeId: "agent-plan:tools:turn:2",
        retryable: true,
        modelToolCallCheckpoints: [{
          turn: 2,
          finishReason: "tool_calls",
          toolCalls: [{
            id: "tool-call-work-item",
            name: "agent_query_objects",
            arguments: { query: "sales" }
          }]
        }]
      }
    };

    const result = await runAgentModelToolLoopContinuationWorkItems({
      client: {
        async completeWithTools() {
          throw new Error("model turn should not run from continuation work-item execution");
        }
      },
      messages,
      definitions: [],
      draft,
      userInput: "resume tool batch",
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
        kind: "tool_batch",
        nodeId: "agent-plan:tools:turn:2",
        turn: 2,
        toolCallCount: 1,
        source: "dispatch"
      }]
    });

    assert.equal(result.startTurn, 3);
    assert.equal(result.toolBatch?.executedToolCalls.length, 1);
    assert.deepEqual(result.executedWorkItems, [{
      kind: "tool_batch",
      nodeId: "agent-plan:tools:turn:2",
      turn: 2,
      toolCallCount: 1,
      source: "dispatch"
    }]);
    assert.equal(calls.length, 1);
    assert.equal(toolCalls[0]?.name, "agent.query_objects");
    assert.equal(messages.some((message) => message.role === "tool" && message.tool_call_id === "tool-call-work-item"), true);
  });

it("executes a ready tool-batch continuation from compacted model tool-call payload", async () => {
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
    const messages: ChatMessage[] = [{ role: "user", content: "resume tool batch" }];
    const toolCalls: AgentToolCallPreview[] = [];
    const trace: PlatformAgentTraceEvent[] = [];
    let modelCalls = 0;
    let reservedCalls = 0;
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
            id: "tool-call-resume",
            name: "agent_query_objects",
            arguments: { query: "sales" }
          }]
        }]
      }
    };

    const runtime = await runAgentModelToolLoopRuntime({
      client: {
        async completeWithTools() {
          modelCalls += 1;
          return {
            content: "Answer after resumed tool batch.",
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
      draft,
      userInput: "resume tool batch",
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
      reserveProviderCall: async () => {
        reservedCalls += 1;
        return reservedCalls;
      },
      releaseProviderCall: async () => undefined,
      recordProviderUsage: async () => undefined,
      hooks: {
        resumeContext,
        resumeContinuationWorkItems: [{
          kind: "tool_batch",
          nodeId: "agent-plan:tools:turn:2",
          turn: 2,
          toolCallCount: 1,
          source: "dispatch"
        }]
      }
    });

    assert.equal(runtime.answer, "Answer after resumed tool batch.");
    assert.equal(modelCalls, 1);
    assert.equal(runtime.providerCalls, 1);
    assert.equal(calls.length, 1);
    assert.equal(toolCalls[0]?.name, "agent.query_objects");
    assert.equal(messages.some((message) => message.role === "tool" && message.tool_call_id === "tool-call-resume"), true);
    const answerTrace = trace.find((event) => event.type === "model_answer");
    assert.equal(answerTrace?.metadata?.turns, 3);
  });

it("projects durable dynamic model-turn work items into a reusable runtime start turn", async () => {
    const result = await runAgentModelToolLoopDurableDynamicSubplanWorkItems({
      client: {
        async completeWithTools() {
          throw new Error("model turn should not run from durable dynamic work-item projection");
        }
      },
      messages: [{ role: "user", content: "resume model turn" }],
      definitions: [],
      draft: agentDraft({ status: "published" }),
      userInput: "resume model turn",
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
        maxModelTurns: 3,
        maxProviderCalls: 5,
        maxToolCalls: 20,
        maxWallClockMs: 120_000
      },
      reserveProviderCall: async () => 1,
      releaseProviderCall: async () => undefined,
      recordProviderUsage: async () => undefined,
      workItems: [{
        kind: "model_turn",
        nodeId: "agent-plan:model:turn:2",
        source: "durable_dynamic_subplan"
      }, {
        kind: "tool_batch",
        nodeId: "agent-plan:tools:turn:2",
        source: "durable_dynamic_subplan"
      }]
    });

    assert.equal(result.startTurn, 2);
    assert.deepEqual(result.executedWorkItems, [{
      kind: "model_turn",
      nodeId: "agent-plan:model:turn:2",
      source: "durable_dynamic_subplan"
    }]);
  });

it("executes durable dynamic tool-batch work items from compacted checkpoint payloads", async () => {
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
    const messages: ChatMessage[] = [{ role: "user", content: "resume durable tool batch" }];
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
        pendingNodeIds: ["agent-plan:tools:turn:2"],
        failedNodeIds: [],
        runningNodeIds: [],
        resumeNodeId: "agent-plan:tools:turn:2",
        retryable: true,
        modelToolCallCheckpoints: [{
          turn: 2,
          finishReason: "tool_calls",
          toolCalls: [{
            id: "tool-call-durable-dynamic",
            name: "agent_query_objects",
            arguments: { query: "sales" }
          }]
        }]
      }
    };

    const result = await runAgentModelToolLoopDurableDynamicSubplanWorkItems({
      client: {
        async completeWithTools() {
          throw new Error("model turn should not run from durable dynamic tool-batch execution");
        }
      },
      messages,
      definitions: [],
      draft,
      userInput: "resume durable tool batch",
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
        kind: "tool_batch",
        nodeId: "agent-plan:tools:turn:2",
        source: "durable_dynamic_subplan"
      }]
    });

    assert.equal(result.startTurn, 3);
    assert.equal(result.toolBatch?.executedToolCalls.length, 1);
    assert.deepEqual(result.executedWorkItems, [{
      kind: "tool_batch",
      nodeId: "agent-plan:tools:turn:2",
      source: "durable_dynamic_subplan"
    }]);
    assert.equal(calls.length, 1);
    assert.equal(toolCalls[0]?.name, "agent.query_objects");
    assert.equal(messages.some((message) => message.role === "tool" && message.tool_call_id === "tool-call-durable-dynamic"), true);
  });
});
