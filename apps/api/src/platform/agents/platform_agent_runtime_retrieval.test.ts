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
  agentLlmCredentialMissing,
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
  appendMissingLogicScalarOutputs,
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

describe("platform agent retrieval and compaction", () => {
it("runs configured Vega commands after SQL query results", async () => {
    const { service, calls } = fakeToolService([
      toolDescriptor("agent.commands", "read")
    ]);
    const previousToolCalls: AgentToolCallPreview[] = [{
      name: "agent.query_objects",
      permission: "read",
      ok: true,
      resultSummary: "Queried Sales",
      resultPreview: {
        columns: ["order_date", "units_sold"],
        rows: [
          { order_date: "2023-12-01", units_sold: 12 }
        ]
      }
    }];

    const toolCalls = await runConfiguredPostQueryCommandTools(
      agentDraft(),
      "鎬婚攢鍞鏄灏戯紵",
      undefined,
      service,
      [{
        toolName: "agent.commands",
        config: {
          commands: [
            { commandId: "visualize_with_vega", title: "Visualize with Vega" }
          ]
        }
      }],
      previousToolCalls
    );

    assert.equal(toolCalls.length, 1);
    assert.equal(toolCalls[0]?.name, "agent.commands");
    const commandInput = calls[0]?.input as {
      commandId?: string;
      previousToolCalls?: Array<{ name?: string; resultPreview?: unknown }>;
    };
    assert.equal(commandInput.commandId, "visualize_with_vega");
    assert.equal(commandInput.previousToolCalls?.[0]?.name, "agent.query_objects");
    assert.deepEqual(commandInput.previousToolCalls?.[0]?.resultPreview, previousToolCalls[0]?.resultPreview);
  });

it("runs configured Vega commands after Excel inspection results", async () => {
    const { service, calls } = fakeToolService([
      toolDescriptor("agent.commands", "read")
    ]);
    const previousToolCalls: AgentToolCallPreview[] = [{
      name: "agent.inspect_excel",
      permission: "read",
      ok: true,
      resultSummary: "Inspected spreadsheet",
      resultPreview: {
        sheets: [{
          rowWindow: {
            rows: [
              { category: "Implant", amount: "3200" },
              { category: "Intervention", amount: "2850" }
            ]
          }
        }]
      }
    }];

    const toolCalls = await runConfiguredPostQueryCommandTools(
      agentDraft(),
      "Create a Vega chart from the spreadsheet.",
      undefined,
      service,
      [{
        toolName: "agent.commands",
        config: {
          commands: [
            { commandId: "visualize_with_vega", title: "Visualize with Vega" }
          ]
        }
      }],
      previousToolCalls
    );

    assert.equal(toolCalls.length, 1);
    assert.equal(toolCalls[0]?.name, "agent.commands");
    assert.equal(calls[0]?.toolName, "agent.commands");
  });

it("does not run configured Vega commands for a single metric SQL result", async () => {
    const { service, calls } = fakeToolService([
      toolDescriptor("agent.commands", "read")
    ]);
    const previousToolCalls: AgentToolCallPreview[] = [{
      name: "agent.query_objects",
      permission: "read",
      ok: true,
      resultSummary: "Queried Sales",
      resultPreview: {
        columns: ["total_orders"],
        rows: [
          { total_orders: 108 }
        ]
      }
    }];

    const toolCalls = await runConfiguredPostQueryCommandTools(
      agentDraft(),
      "\u8fd9\u4e2a\u9500\u552e\u6570\u636e\u91cc\u4e00\u5171\u6709\u591a\u5c11\u6761\u8ba2\u5355\uff1f",
      undefined,
      service,
      [{
        toolName: "agent.commands",
        config: {
          commands: [
            { commandId: "visualize_with_vega", title: "Visualize with Vega" }
          ]
        }
      }],
      previousToolCalls
    );

    assert.equal(toolCalls.length, 0);
    assert.deepEqual(calls, []);
  });

it("runs configured Vega commands for a single SQL row with multiple metrics", async () => {
    const { service, calls } = fakeToolService([
      toolDescriptor("agent.commands", "read")
    ]);
    const previousToolCalls: AgentToolCallPreview[] = [{
      name: "agent.query_objects",
      permission: "read",
      ok: true,
      resultSummary: "Queried Sales",
      resultPreview: {
        columns: ["total_units_sold", "order_count"],
        rows: [
          { total_units_sold: 279, order_count: 13 }
        ]
      }
    }];

    const toolCalls = await runConfiguredPostQueryCommandTools(
      agentDraft(),
      "How many items did the United States sell?",
      undefined,
      service,
      [{
        toolName: "agent.commands",
        config: {
          commands: [
            { commandId: "visualize_with_vega", title: "Visualize with Vega" }
          ]
        }
      }],
      previousToolCalls
    );

    assert.equal(toolCalls.length, 1);
    assert.equal(toolCalls[0]?.name, "agent.commands");
    const commandInput = calls[0]?.input as {
      commandId?: string;
      previousToolCalls?: Array<{ resultPreview?: unknown }>;
    };
    assert.equal(commandInput.commandId, "visualize_with_vega");
    assert.deepEqual(commandInput.previousToolCalls?.[0]?.resultPreview, previousToolCalls[0]?.resultPreview);
  });

it("exposes post-query commands as a reusable runtime unit", async () => {
    const { service } = fakeToolService([
      toolDescriptor("agent.commands", "read")
    ]);
    const toolCalls: AgentToolCallPreview[] = [{
      name: "agent.query_objects",
      permission: "read",
      ok: true,
      resultSummary: "Queried Sales",
      resultPreview: {
        columns: ["region", "total_sales"],
        rows: [
          { region: "North", total_sales: 120 },
          { region: "South", total_sales: 90 }
        ]
      }
    }];
    const trace: PlatformAgentTraceEvent[] = [];

    const result = await runAgentPostQueryCommands({
      draft: agentDraft(),
      userInput: "Create a chart for sales by region.",
      variables: undefined,
      tools: service,
      bindings: [{
        toolName: "agent.commands",
        config: {
          commands: [
            { commandId: "visualize_with_vega", title: "Visualize with Vega" }
          ]
        }
      }],
      toolCalls,
      trace
    });

    assert.equal(result.toolCalls.length, 1);
    assert.equal(result.toolCalls[0]?.name, "agent.commands");
    assert.equal(toolCalls.length, 2);
    assert.equal(toolCalls[1], result.toolCalls[0]);
    assert.equal(trace.some((event) => event.type === "tool_execution"), true);
    assert.equal(trace.some((event) => event.type === "tool_result"), true);
  });

it("marks the run incomplete when the model returns an empty tool-loop answer", () => {
    const result = finalAgentAnswer(
      agentDraft(),
      "\u5e2e\u6211\u770b\u770b\u6211\u4eec\u548c\u51e0\u5bb6\u533b\u9662\u5408\u4f5c\uff1f",
      [
        {
          name: "agent.query_objects",
          permission: "read",
          ok: true,
          resultSummary: "SQL query returned hospital_name=Ruijin Hospital, order_count=4 from 60 matching ontology object(s).",
          resultPreview: {
            columns: ["hospital_name", "order_count"],
            rows: [
              { hospital_name: "Ruijin Hospital", order_count: 4 },
              { hospital_name: "Zhongshan Hospital", order_count: 4 }
            ]
          }
        },
        {
          name: "agent.commands",
          permission: "read",
          ok: true,
          resultSummary: "Generated Vega chart.",
          resultPreview: {
            commandId: "visualize_with_vega",
            artifact: { kind: "vega_chart" }
          }
        }
      ],
      "   "
    );

    assert.equal(result.status, "incomplete");
    assert.match(result.answer, /Agent \u8fd0\u884c\u672a\u5b8c\u6210/);
    assert.match(result.error ?? "", /Model did not produce a final answer after tool execution/);
    assert.doesNotMatch(result.answer, /Ruijin Hospital/);
    assert.doesNotMatch(result.answer, /\u56fe\u8868/);
  });

it("uses the Vega artifact data for the final chart conclusion instead of model-copied values", () => {
    const result = finalAgentAnswer(
      agentDraft(),
      "按产品类别汇总月度销量并生成真实 Vega 图表，不输出 JSON。",
      [{
        name: "agent.commands",
        permission: "read",
        ok: true,
        resultSummary: "Created Vega chart from 4 rows.",
        resultPreview: {
          artifact: {
            kind: "vega_chart",
            xField: "产品类别",
            yField: "月度销量（件）",
            data: [
              { 产品类别: "微创手术器械", "月度销量（件）": "1280" },
              { 产品类别: "微创手术器械", "月度销量（件）": "860" },
              { 产品类别: "介入器械", "月度销量（件）": "1520" },
              { 产品类别: "能量治疗器械", "月度销量（件）": "540" }
            ]
          }
        }
      }],
      "介入器械最高（3,940件）。\n```json\n{\"$schema\":\"https://vega.github.io/schema/vega-lite/v5.json\"}\n```"
    );

    assert.equal(result.status, "completed");
    assert.match(result.answer, /微创手术器械最高（2,140）/);
    assert.match(result.answer, /能量治疗器械最低（540）/);
    assert.doesNotMatch(result.answer, /3,940/);
    assert.doesNotMatch(result.answer, /vega-lite/);
  });

it("marks tool-call markup as incomplete instead of summarizing evidence", () => {
    const result = finalAgentAnswer(
      agentDraft(),
      "Which hospitals have the most orders?",
      [{
        name: "agent.query_objects",
        permission: "read",
        ok: true,
        resultSummary: "SQL query returned hospital_name=Ruijin Hospital, order_count=4 from 60 matching ontology object(s).",
        resultPreview: {
          columns: ["hospital_name", "order_count"],
          rows: [
            { hospital_name: "Ruijin Hospital", order_count: 4 }
          ]
        }
      }],
      "<|tool_calls|>"
    );

    assert.equal(result.status, "incomplete");
    assert.match(result.answer, /Agent run did not complete/);
    assert.match(result.error ?? "", /Model did not produce a final answer after tool execution/);
    assert.doesNotMatch(result.answer, /Based on the tool results/);
    assert.doesNotMatch(result.answer, /Ruijin Hospital/);
  });

it("does not summarize file evidence or Logic calls when the model returns empty final content", () => {
    const result = finalAgentAnswer(
      agentDraft(),
      "\u8bf7\u8bfb\u53d6 invoice.xlsx \u548c \u62a5\u5173\u5355.pdf \u540e\u8c03\u7528\u5fae\u521b\u62a5\u5173\u5355\u636e\u6bd4\u5bf9\uff0c\u8bf4\u660e PDF \u662f\u5426\u8db3\u591f\u5b57\u6bb5\u7ea7\u6bd4\u5bf9\u3002",
      [
        {
          name: "agent.read_resource_file",
          permission: "read",
          ok: true,
          resultSummary: "Read invoice.xlsx.",
          resultPreview: {
            file: { fileName: "invoice.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
            extraction: { format: "xlsx" },
            textPreview: "[Sheet: Invoice]\nNo.\tDescription\tQTY(PCS)\tN.W.(KGS)\tAmount (USD)",
            truncated: true
          }
        },
        {
          name: "agent.read_resource_file",
          permission: "read",
          ok: true,
          resultSummary: "Read \u62a5\u5173\u5355.pdf.",
          resultPreview: {
            file: { fileName: "\u62a5\u5173\u5355.pdf", mimeType: "application/pdf" },
            extraction: { format: "pdf" },
            textPreview: "9018908000\nEXW\n77930/77930",
            truncated: true
          }
        },
        {
          name: "agent.call_function",
          permission: "read",
          ok: true,
          resultSummary: "Previewed Logic function.",
          resultPreview: {
            functionId: "logic.microport-compare",
            function: { title: "\u5fae\u521b\u62a5\u5173\u5355\u636e\u6bd4\u5bf9" },
            preview: {}
          }
        },
        {
          name: "agent.call_function",
          permission: "read",
          ok: true,
          resultSummary: "Previewed Logic function again.",
          resultPreview: {
            functionId: "logic.microport-compare",
            function: { title: "\u5fae\u521b\u62a5\u5173\u5355\u636e\u6bd4\u5bf9" },
            preview: {}
          }
        }
      ],
      "   "
    );

    assert.equal(result.status, "incomplete");
    assert.match(result.answer, /Agent \u8fd0\u884c\u672a\u5b8c\u6210/);
    assert.match(result.error ?? "", /Model did not produce a final answer after tool execution/);
    assert.doesNotMatch(result.answer, /invoice\.xlsx/);
    assert.doesNotMatch(result.answer, /Sheet Invoice/);
    assert.doesNotMatch(result.answer, /\u62a5\u5173\u5355\.pdf/);
  });

it("does not summarize file evidence when a configured Logic function has not run", () => {
    const result = finalAgentAnswer(
      agentDraft({
        toolNames: ["agent.read_resource_file", "agent.call_function"],
        toolBindings: [
          { toolName: "agent.read_resource_file" },
          {
            toolName: "agent.call_function",
            config: { functionId: "logic.microport-compare" }
          }
        ]
      }),
      "Compare the uploaded customs documents after reading files and calling Logic.",
      [{
        name: "agent.read_resource_file",
        permission: "read",
        ok: true,
        resultSummary: "Read invoice.xlsx.",
        resultPreview: {
          file: { fileName: "invoice.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
          extraction: { format: "xlsx" },
          textPreview: "[Sheet: Invoice]\nQTY(PCS)\tAmount (USD)",
          truncated: true
        }
      }],
      "   "
    );

    assert.equal(result.status, "incomplete");
    assert.match(result.error ?? "", /Configured AIP Logic function was not called/);
    assert.match(result.answer, /Reason: Configured AIP Logic function was not called/);
    assert.doesNotMatch(result.answer, /invoice\.xlsx/);
    assert.doesNotMatch(result.answer, /QTY\(PCS\)/);
  });

it("executes configured long-turn memory search before the Agent Studio model answer", async () => {
    const { service, calls } = fakeToolService([
      toolDescriptor("agent.search_long_turn_memory", "read")
    ]);

    const execution = await runAgentWithToolRuntime(
      agentDraft({
        status: "published",
        toolNames: ["agent.search_long_turn_memory"],
        toolBindings: [{
          toolName: "agent.search_long_turn_memory",
          config: {
            datasetId: "video-frame-groups",
            indexId: "platform_long_turn_memory",
            organizationId: "platform",
            spaceId: "platform-default",
            limit: 4
          }
        }]
      }),
      "Which tutorial frames show the saved agent test run?",
      undefined,
      {
        input: "Which tutorial frames show the saved agent test run?",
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
          async completeWithTools() {
            return {
              content: "The saved agent test run appears in the retrieved frame-memory evidence.",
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

    assert.equal(execution.error, undefined, execution.error ?? "");
    assert.equal(execution.used, true);
    assert.equal(execution.toolCalls.length, 1);
    assert.equal(execution.toolCalls[0]?.name, "agent.search_long_turn_memory");
    assert.equal(execution.toolCalls[0]?.ok, true);
    assert.equal((execution.toolCalls[0]?.resultPreview as { retrieval?: string })?.retrieval, "vector");
    assert.match(execution.answer, /saved agent test run/);
    const input = calls[0]?.input as Record<string, unknown>;
    assert.equal(input.datasetId, "video-frame-groups");
    assert.equal(input.indexId, "platform_long_turn_memory");
    assert.equal(input.projectId, PROJECT_ID);
    assert.equal(input.query, "Which tutorial frames show the saved agent test run?");
  });

it("injects automatic retrieval context from long-turn memory before the model call", async () => {
    let observedSearch: {
      query: string;
      datasetId: string | undefined;
      limit: number | undefined;
      scope: Parameters<PlatformMemoryService["searchLongTurn"]>[3];
      options: Parameters<PlatformMemoryService["searchLongTurn"]>[4];
    } | undefined;
    let modelPayload = "";
    const memory = {
      searchLongTurn: async (
        query: string,
        datasetId: string | undefined,
        limit: number | undefined,
        scope: Parameters<PlatformMemoryService["searchLongTurn"]>[3],
        options: Parameters<PlatformMemoryService["searchLongTurn"]>[4]
      ) => {
        observedSearch = { query, datasetId, limit, scope, options };
        return {
          ok: true,
          query,
          datasetId,
          organizationId: scope.organizationId,
          spaceId: scope.spaceId,
          projectId: scope.projectId,
          indexId: scope.indexId,
          retrieval: "vector",
          embedding: {
            status: "embedded",
            endpointSource: "aip_control",
            model: "local-school-embedding",
            modelId: "local-school-embedding",
            provider: "local",
            dim: 3
          },
          results: [{
            chunkId: "school-policy:1",
            datasetId: "school-policy",
            organizationId: scope.organizationId,
            spaceId: scope.spaceId,
            projectId: scope.projectId,
            indexId: scope.indexId,
            documentId: "school-policy-doc",
            documentTitle: "School policy memory",
            chunkIndex: 0,
            title: "School policy memory #1",
            text: "Admissions policy requires bilingual family communication and EAL support evidence.",
            tags: ["school"],
            embedding: { status: "embedded" },
            memoryId: "memory-school-policy-1",
            updatedAt: "2026-07-04T00:00:00.000Z",
            score: 0.91
          }, {
            chunkId: "school-policy:2",
            datasetId: "school-policy",
            organizationId: scope.organizationId,
            spaceId: scope.spaceId,
            projectId: scope.projectId,
            indexId: scope.indexId,
            documentId: "school-policy-doc",
            documentTitle: "School policy memory",
            chunkIndex: 1,
            title: "School policy memory #2",
            text: "This low-scoring chunk should not reach the model.",
            tags: ["school"],
            embedding: { status: "embedded" },
            memoryId: "memory-school-policy-2",
            updatedAt: "2026-07-04T00:00:00.000Z",
            score: 0.05
          }]
        };
      }
    } as Partial<PlatformMemoryService> as PlatformMemoryService;

    const execution = await runAgentWithToolRuntime(
      agentDraft({
        model: "deepseek-v4-pro",
        status: "published",
        publishSettings: {
          function: { enabled: false },
          retrievalContexts: [{
            contextId: "school-policy",
            sourceType: "long_turn_memory",
            title: "School policy memory",
            projectId: "legacy-project",
            resourceId: "legacy-agent-resource",
            resourceType: "runtime-agent",
            datasetId: "school-policy",
            collectionName: "school_policy_kb",
            vectorNamespace: "school_policy_kb",
            indexId: "platform_long_turn_memory",
            limit: 3,
            scoreThreshold: 0.1,
            maxContextChars: 2000
          }]
        }
      }),
      "How should the agent answer an admissions policy question?",
      undefined,
      {
        input: "How should the agent answer an admissions policy question?",
        actor: "tester",
        organizationId: "org-agent-runtime-test",
        spaceId: "space-agent-runtime-test",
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
        memory,
        chatFactory: () => ({
          async completeWithTools(messages) {
            modelPayload = JSON.stringify(messages);
            return {
              content: "Use the retrieved school policy memory.",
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

    assert.equal(execution.error, undefined, execution.error ?? "");
    assert.equal(observedSearch?.query, "How should the agent answer an admissions policy question?");
    assert.equal(observedSearch?.datasetId, "school-policy");
    assert.equal(observedSearch?.limit, 3);
    assert.equal(observedSearch?.scope.projectId, PROJECT_ID);
    assert.equal(observedSearch?.scope.resourceId, RESOURCE_ID);
    assert.equal(observedSearch?.scope.resourceType, RESOURCE_TYPE);
    assert.equal(observedSearch?.scope.indexId, "platform_long_turn_memory");
    assert.equal(observedSearch?.options?.collectionName, "school_policy_kb");
    assert.equal(observedSearch?.options?.vectorNamespace, "school_policy_kb");
    assert.match(modelPayload, /Automatic retrieval context/);
    assert.match(modelPayload, /Admissions policy requires bilingual family communication/);
    assert.doesNotMatch(modelPayload, /low-scoring chunk/);
    const instructionMetadata = execution.trace[0]?.metadata as Record<string, unknown> | undefined;
    assert.equal(instructionMetadata?.automaticRetrievalResultCount, 1);
    assert.equal(instructionMetadata?.automaticRetrievalErrorCount, 0);
    const configuredContexts = instructionMetadata?.automaticRetrievalContextsConfigured as Array<Record<string, unknown>> | undefined;
    assert.equal(configuredContexts?.[0]?.projectId, PROJECT_ID);
    assert.equal(configuredContexts?.[0]?.resourceId, RESOURCE_ID);
    assert.equal(configuredContexts?.[0]?.resourceType, RESOURCE_TYPE);
    assert.equal(configuredContexts?.[0]?.collectionName, "school_policy_kb");
    assert.equal(configuredContexts?.[0]?.vectorNamespace, "school_policy_kb");
    const automaticContexts = instructionMetadata?.automaticRetrievalContexts as Array<Record<string, unknown>> | undefined;
    assert.equal(automaticContexts?.[0]?.embeddingEndpointSource, "aip_control");
    assert.equal(automaticContexts?.[0]?.embeddingModelId, "local-school-embedding");
    assert.equal(automaticContexts?.[0]?.embeddingProvider, "local");
    assert.equal(automaticContexts?.[0]?.resourceId, RESOURCE_ID);
    assert.equal(automaticContexts?.[0]?.resourceType, RESOURCE_TYPE);
  });

it("injects full document text in document and chunk order without semantic search", async () => {
    let observedRead: {
      datasetId: string;
      scope: Parameters<PlatformMemoryService["readLongTurnDataset"]>[1];
    } | undefined;
    let searchCalled = false;
    let modelPayload = "";
    const memory = {
      readLongTurnDataset: async (
        datasetId: string,
        scope: Parameters<PlatformMemoryService["readLongTurnDataset"]>[1]
      ) => {
        observedRead = { datasetId, scope };
        return {
          ok: true as const,
          datasetId,
          ...scope,
          chunks: [{
            chunkId: "policy:2",
            datasetId,
            ...scope,
            documentId: "policy-doc",
            documentTitle: "Port policy",
            chunkIndex: 1,
            title: "Port policy #2",
            text: "shared overlap and submit the declaration.",
            tags: [],
            memoryId: "memory-policy-2",
            updatedAt: "2026-07-30T00:00:00.000Z"
          }, {
            chunkId: "policy:1",
            datasetId,
            ...scope,
            documentId: "policy-doc",
            documentTitle: "Port policy",
            chunkIndex: 0,
            title: "Port policy #1",
            text: "Confirm berth readiness with shared overlap",
            tags: [],
            memoryId: "memory-policy-1",
            updatedAt: "2026-07-30T00:00:00.000Z"
          }]
        };
      },
      searchLongTurn: async () => {
        searchCalled = true;
        throw new Error("semantic search must not run in full text mode");
      }
    } as Partial<PlatformMemoryService> as PlatformMemoryService;

    const execution = await runAgentWithToolRuntime(
      agentDraft({
        model: "deepseek-v4-pro",
        status: "published",
        publishSettings: {
          function: { enabled: false },
          retrievalContexts: [{
            contextId: "port-policy",
            sourceType: "long_turn_memory",
            title: "Port policy",
            mode: "full_text",
            datasetId: "port-policy",
            maxContextChars: 4000
          }]
        }
      }),
      "What does the port policy require?",
      undefined,
      {
        input: "What does the port policy require?",
        actor: "tester",
        organizationId: "org-agent-runtime-test",
        spaceId: "space-agent-runtime-test",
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
        memory,
        chatFactory: () => ({
          async completeWithTools(messages) {
            modelPayload = JSON.stringify(messages);
            return {
              content: "The declaration is required.",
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

    assert.equal(execution.error, undefined, execution.error ?? "");
    assert.equal(searchCalled, false);
    assert.equal(observedRead?.datasetId, "port-policy");
    assert.equal(observedRead?.scope.projectId, PROJECT_ID);
    assert.match(modelPayload, /Document context mode: full document text/);
    assert.match(modelPayload, /Confirm berth readiness with shared overlap and submit the declaration/);
    assert.doesNotMatch(modelPayload, /shared overlapshared overlap/);
    const instructionMetadata = execution.trace[0]?.metadata as Record<string, unknown> | undefined;
    const automaticContexts = instructionMetadata?.automaticRetrievalContexts as Array<Record<string, unknown>> | undefined;
    assert.equal(automaticContexts?.[0]?.mode, "full_text");
    assert.equal(automaticContexts?.[0]?.documentCount, 1);
    assert.equal(automaticContexts?.[0]?.truncated, false);
  });

it("merges request-scoped automatic retrieval contexts for session knowledge", async () => {
    const observedSearches: Array<{
      query: string;
      datasetId: string | undefined;
      limit: number | undefined;
      scope: Parameters<PlatformMemoryService["searchLongTurn"]>[3];
      options: Parameters<PlatformMemoryService["searchLongTurn"]>[4];
    }> = [];
    let modelPayload = "";
    const memory = {
      searchLongTurn: async (
        query: string,
        datasetId: string | undefined,
        limit: number | undefined,
        scope: Parameters<PlatformMemoryService["searchLongTurn"]>[3],
        options: Parameters<PlatformMemoryService["searchLongTurn"]>[4]
      ) => {
        observedSearches.push({ query, datasetId, limit, scope, options });
        const resolvedDatasetId = datasetId ?? "agent-default";
        const sessionContext = resolvedDatasetId === "agent-session:demo:session-1";
        return {
          ok: true,
          query,
          datasetId,
          organizationId: scope.organizationId,
          spaceId: scope.spaceId,
          projectId: scope.projectId,
          indexId: scope.indexId,
          retrieval: "vector",
          results: [{
            chunkId: `${resolvedDatasetId}:1`,
            datasetId: resolvedDatasetId,
            organizationId: scope.organizationId,
            spaceId: scope.spaceId,
            projectId: scope.projectId,
            resourceId: scope.resourceId,
            resourceType: scope.resourceType,
            indexId: scope.indexId,
            documentId: `${resolvedDatasetId}:doc`,
            documentTitle: sessionContext ? "Session upload" : "Published guide",
            chunkIndex: 0,
            title: sessionContext ? "Session upload #1" : "Published guide #1",
            text: sessionContext
              ? "Session upload says this invoice requires a temporary reference lookup."
              : "Published guide says customs declarations require governed evidence.",
            tags: sessionContext ? ["session"] : ["published"],
            embedding: { status: "embedded" },
            memoryId: `${resolvedDatasetId}:memory:1`,
            updatedAt: "2026-07-04T00:00:00.000Z",
            score: 0.92
          }]
        };
      }
    } as Partial<PlatformMemoryService> as PlatformMemoryService;

    const execution = await runAgentWithToolRuntime(
      agentDraft({
        model: "deepseek-v4-pro",
        status: "published",
        publishSettings: {
          function: { enabled: false },
          retrievalContexts: [{
            contextId: "published-guide",
            sourceType: "long_turn_memory",
            title: "Published customs guide",
            resourceId: "legacy-agent-resource",
            resourceType: RESOURCE_TYPE,
            datasetId: "published-customs-guide",
            collectionName: "published_customs_kb",
            indexId: "platform_long_turn_memory",
            limit: 2,
            scoreThreshold: 0.1
          }]
        }
      }),
      "How should I compare this invoice with the customs declaration?",
      undefined,
      {
        input: "How should I compare this invoice with the customs declaration?",
        actor: "tester",
        dryRun: false,
        projectId: PROJECT_ID,
        resourceId: RESOURCE_ID,
        resourceType: RESOURCE_TYPE,
        sessionId: "session-1",
        runtimeRetrievalContexts: [{
          contextId: "agent-session:session-1",
          sourceType: "long_turn_memory",
          title: "Current conversation knowledge base",
          projectId: PROJECT_ID,
          resourceId: "agent-session-resource-session-1",
          resourceType: "runtime-agent-session",
          datasetId: "agent-session:demo:session-1",
          collectionName: "agent_ephemeral_kb",
          vectorNamespace: "agent_ephemeral_kb",
          indexId: "platform_long_turn_memory",
          limit: 4,
          scoreThreshold: 0.1,
          maxContextChars: 2000
        }],
        projectBinding: {
          projectId: PROJECT_ID,
          resourceId: RESOURCE_ID,
          resourceType: RESOURCE_TYPE
        }
      },
      {
        runtimeId: "platform-agent-runtime-test",
        appRoot: process.cwd(),
        memory,
        chatFactory: () => ({
          async completeWithTools(messages) {
            modelPayload = JSON.stringify(messages);
            return {
              content: "Use published guidance and the current session upload.",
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

    assert.equal(execution.error, undefined, execution.error ?? "");
    assert.deepEqual(
      observedSearches.map((search) => ({ datasetId: search.datasetId, limit: search.limit })),
      [
        { datasetId: "published-customs-guide", limit: 2 },
        { datasetId: "agent-session:demo:session-1", limit: 4 }
      ]
    );
    const publishedSearch = observedSearches[0];
    const sessionSearch = observedSearches[1];
    assert.equal(publishedSearch?.scope.resourceId, RESOURCE_ID);
    assert.equal(publishedSearch?.scope.resourceType, RESOURCE_TYPE);
    assert.equal(publishedSearch?.options?.collectionName, "published_customs_kb");
    assert.equal(sessionSearch?.scope.resourceId, "agent-session-resource-session-1");
    assert.equal(sessionSearch?.scope.resourceType, "runtime-agent-session");
    assert.equal(sessionSearch?.options?.collectionName, "agent_ephemeral_kb");
    assert.equal(sessionSearch?.options?.vectorNamespace, "agent_ephemeral_kb");
    assert.match(modelPayload, /Published guide says customs declarations/);
    assert.match(modelPayload, /Session upload says this invoice/);
    const instructionMetadata = execution.trace[0]?.metadata as Record<string, unknown> | undefined;
    assert.equal(instructionMetadata?.automaticRetrievalContextCount, 2);
    assert.equal(instructionMetadata?.automaticRetrievalResultCount, 2);
    const configuredContexts = instructionMetadata?.automaticRetrievalContextsConfigured as Array<Record<string, unknown>> | undefined;
    assert.deepEqual(
      configuredContexts?.map((context) => ({
        contextId: context.contextId,
        datasetId: context.datasetId,
        collectionName: context.collectionName,
        vectorNamespace: context.vectorNamespace,
        resourceId: context.resourceId,
        resourceType: context.resourceType
      })),
      [{
        contextId: "published-guide",
        datasetId: "published-customs-guide",
        collectionName: "published_customs_kb",
        vectorNamespace: undefined,
        resourceId: RESOURCE_ID,
        resourceType: RESOURCE_TYPE
      }, {
        contextId: "agent-session:session-1",
        datasetId: "agent-session:demo:session-1",
        collectionName: "agent_ephemeral_kb",
        vectorNamespace: "agent_ephemeral_kb",
        resourceId: "agent-session-resource-session-1",
        resourceType: "runtime-agent-session"
      }]
    );
  });

it("keeps Agent Lite session runs on temporary retrieval and off project file tools", async () => {
    const observedSearches: Array<{
      datasetId: string | undefined;
      scope: Parameters<PlatformMemoryService["searchLongTurn"]>[3];
      options: Parameters<PlatformMemoryService["searchLongTurn"]>[4];
    }> = [];
    let modelPayload = "";
    let visibleToolNames: string[] = [];
    const memory = {
      searchLongTurn: async (
        query: string,
        datasetId: string | undefined,
        limit: number | undefined,
        scope: Parameters<PlatformMemoryService["searchLongTurn"]>[3],
        options: Parameters<PlatformMemoryService["searchLongTurn"]>[4]
      ) => {
        observedSearches.push({ datasetId, scope, options });
        const sessionContext = datasetId === "agent-session:demo:session-1";
        return {
          ok: true,
          query,
          datasetId,
          organizationId: scope.organizationId,
          spaceId: scope.spaceId,
          projectId: scope.projectId,
          resourceId: scope.resourceId,
          resourceType: scope.resourceType,
          indexId: scope.indexId,
          retrieval: "keyword",
          results: [{
            chunkId: `${datasetId}:chunk-1`,
            datasetId: datasetId ?? "missing",
            organizationId: scope.organizationId,
            spaceId: scope.spaceId,
            projectId: scope.projectId,
            resourceId: scope.resourceId,
            resourceType: scope.resourceType,
            indexId: scope.indexId,
            documentId: `${datasetId}:doc`,
            documentTitle: sessionContext ? "Session upload" : "Published guide",
            chunkIndex: 0,
            title: sessionContext ? "Session upload #1" : "Published guide #1",
            text: sessionContext
              ? "Session upload says the current invoice is the only available evidence."
              : "Published guide says a fixed project file should be used.",
            tags: sessionContext ? ["session"] : ["published"],
            embedding: { status: "embedded" },
            memoryId: `${datasetId}:memory:1`,
            updatedAt: "2026-07-04T00:00:00.000Z",
            score: 0.92
          }],
          ...(limit ? { limit } : {})
        };
      }
    } as Partial<PlatformMemoryService> as PlatformMemoryService;
    const { service } = fakeToolService([
      toolDescriptor(PLATFORM_AGENT_LIST_PROJECT_RESOURCES_TOOL_NAME, "read"),
      toolDescriptor(PLATFORM_AGENT_READ_RESOURCE_FILE_TOOL_NAME, "read"),
      toolDescriptor(PLATFORM_AGENT_SEARCH_CONTEXT_TOOL_NAME, "read"),
      toolDescriptor(PLATFORM_AGENT_SEARCH_LONG_TURN_MEMORY_TOOL_NAME, "read"),
      toolDescriptor("agent.list_logic_functions", "read"),
      toolDescriptor("agent.call_function", "read")
    ]);

    const execution = await runAgentWithToolRuntime(
      agentDraft({
        model: "deepseek-v4-pro",
        status: "published",
        instructions: "Only answer from current project authorized files: invoice.xlsx and declaration.pdf.",
        toolNames: [
          PLATFORM_AGENT_LIST_PROJECT_RESOURCES_TOOL_NAME,
          PLATFORM_AGENT_READ_RESOURCE_FILE_TOOL_NAME,
          PLATFORM_AGENT_SEARCH_CONTEXT_TOOL_NAME,
          PLATFORM_AGENT_SEARCH_LONG_TURN_MEMORY_TOOL_NAME,
          "agent.list_logic_functions",
          "agent.call_function"
        ],
        publishSettings: {
          function: { enabled: false },
          knowledgeSources: [{
            sourceType: "notepad",
            sourceId: "notepad:project:published",
            title: "Published fixed project note",
            content: "Published fixed knowledge says to use the project authorized files."
          }],
          retrievalContexts: [{
            contextId: "published-guide",
            sourceType: "long_turn_memory",
            title: "Published customs guide",
            resourceId: "legacy-agent-resource",
            resourceType: RESOURCE_TYPE,
            datasetId: "published-customs-guide",
            indexId: "platform_long_turn_memory",
            limit: 2
          }]
        }
      }),
      "Which evidence can you use?",
      undefined,
      {
        input: "Which evidence can you use?",
        actor: "tester",
        dryRun: false,
        projectId: PROJECT_ID,
        resourceId: RESOURCE_ID,
        resourceType: RESOURCE_TYPE,
        sessionId: "session-1",
        runtimeRetrievalMode: "replace",
        runtimeInstructionMode: "session_ephemeral",
        ignorePublishedKnowledgeSources: true,
        disabledRuntimeToolNames: [
          PLATFORM_AGENT_LIST_PROJECT_RESOURCES_TOOL_NAME,
          PLATFORM_AGENT_READ_RESOURCE_FILE_TOOL_NAME,
          PLATFORM_AGENT_SEARCH_CONTEXT_TOOL_NAME,
          PLATFORM_AGENT_SEARCH_LONG_TURN_MEMORY_TOOL_NAME
        ],
        runtimeRetrievalContexts: [{
          contextId: "agent-session:session-1",
          sourceType: "long_turn_memory",
          title: "Current conversation knowledge base",
          projectId: PROJECT_ID,
          resourceId: "agent-session-resource-session-1",
          resourceType: "runtime-agent-session",
          datasetId: "agent-session:demo:session-1",
          collectionName: "agent_ephemeral_kb",
          vectorNamespace: "agent_ephemeral_kb",
          indexId: "platform_long_turn_memory",
          limit: 4,
          scoreThreshold: 0.1,
          maxContextChars: 2000
        }],
        projectBinding: {
          projectId: PROJECT_ID,
          resourceId: RESOURCE_ID,
          resourceType: RESOURCE_TYPE
        }
      },
      {
        runtimeId: "platform-agent-runtime-test",
        appRoot: process.cwd(),
        memory,
        chatFactory: () => ({
          async completeWithTools(messages, options) {
            modelPayload = messages.map((message) => message.content).join("\n");
            visibleToolNames = (options?.tools ?? []).map((definition) => definition.function.name);
            return {
              content: "Use only the session upload.",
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

    assert.equal(execution.error, undefined, execution.error ?? "");
    assert.deepEqual(observedSearches.map((search) => search.datasetId), ["agent-session:demo:session-1"]);
    assert.equal(observedSearches[0]?.scope.resourceId, "agent-session-resource-session-1");
    assert.equal(observedSearches[0]?.scope.resourceType, "runtime-agent-session");
    assert.equal(observedSearches[0]?.options?.collectionName, "agent_ephemeral_kb");
    assert.match(modelPayload, /Runtime scope override for this external Agent Lite session/);
    assert.match(modelPayload, /Session upload says the current invoice/);
    assert.doesNotMatch(modelPayload, /Published guide says/);
    assert.doesNotMatch(modelPayload, /Published fixed knowledge/);
    assert.doesNotMatch(visibleToolNames.join(","), /list_project_resources|read_resource_file|search_platform_context|search_long_turn_memory/);
    const instructionMetadata = execution.trace[0]?.metadata as Record<string, unknown> | undefined;
    assert.equal(instructionMetadata?.automaticRetrievalContextCount, 1);
    assert.equal(instructionMetadata?.automaticRetrievalResultCount, 1);
    assert.deepEqual(instructionMetadata?.disabledRuntimeToolNames, [
      PLATFORM_AGENT_LIST_PROJECT_RESOURCES_TOOL_NAME,
      PLATFORM_AGENT_READ_RESOURCE_FILE_TOOL_NAME,
      PLATFORM_AGENT_SEARCH_CONTEXT_TOOL_NAME,
      PLATFORM_AGENT_SEARCH_LONG_TURN_MEMORY_TOOL_NAME
    ]);
  });

it("records automatic retrieval diagnostics before missing LLM credential failure", async () => {
    let observedSearch: {
      query: string;
      datasetId: string | undefined;
      limit: number | undefined;
      scope: Parameters<PlatformMemoryService["searchLongTurn"]>[3];
    } | undefined;
    const memory = {
      searchLongTurn: async (
        query: string,
        datasetId: string | undefined,
        limit: number | undefined,
        scope: Parameters<PlatformMemoryService["searchLongTurn"]>[3]
      ) => {
        observedSearch = { query, datasetId, limit, scope };
        return {
          ok: true,
          query,
          datasetId,
          organizationId: scope.organizationId,
          spaceId: scope.spaceId,
          projectId: scope.projectId,
          indexId: scope.indexId,
          retrieval: "vector",
          embedding: {
            status: "embedded",
            endpointSource: "aip_control",
            model: "local-school-embedding",
            modelId: "local-school-embedding",
            provider: "local",
            dim: 3
          },
          results: [{
            chunkId: "admissions-policy:1",
            datasetId: "school-policy",
            organizationId: scope.organizationId,
            spaceId: scope.spaceId,
            projectId: scope.projectId,
            indexId: scope.indexId,
            documentId: "admissions-policy",
            documentTitle: "Admissions policy",
            chunkIndex: 0,
            title: "Admissions policy #1",
            text: "Admissions responses should include bilingual family communication.",
            tags: ["school"],
            embedding: { status: "embedded" },
            memoryId: "memory-admissions-policy-1",
            updatedAt: "2026-07-04T00:00:00.000Z",
            score: 0.86
          }]
        };
      }
    } as Partial<PlatformMemoryService> as PlatformMemoryService;
    const persistence = {
      aipControl: {
        getSettings: async () => ({
          ...defaultAipControlSettings(),
          defaultChatModelId: "deepseek-v4-pro",
          providerConnections: [{
            id: "deepseek",
            kind: "chat",
            provider: "deepseek",
            displayName: "DeepSeek",
            status: "enabled",
            apiBase: "https://api.deepseek.example/v1",
            updatedAt: new Date(0).toISOString()
          }],
          registeredModels: [{
            id: "deepseek-v4-pro",
            kind: "chat",
            displayName: "DeepSeek V4 Pro",
            provider: "deepseek",
            providerConnectionId: "deepseek",
            model: "deepseek-v4-pro",
            status: "enabled",
            capabilities: ["chat"],
            updatedAt: new Date(0).toISOString()
          }]
        })
      }
    } as Partial<PlatformPersistenceService> as PlatformPersistenceService;

    const execution = await runAgentWithToolRuntime(
      agentDraft({
        model: "deepseek-v4-pro",
        status: "published",
        publishSettings: {
          function: { enabled: false },
          retrievalContexts: [{
            contextId: "school-policy",
            sourceType: "long_turn_memory",
            title: "School policy memory",
            datasetId: "school-policy",
            indexId: "platform_long_turn_memory",
            limit: 2,
            scoreThreshold: 0.1
          }]
        }
      }),
      "How should the agent answer an admissions policy question?",
      undefined,
      {
        input: "How should the agent answer an admissions policy question?",
        actor: "tester",
        organizationId: "org-agent-runtime-test",
        spaceId: "space-agent-runtime-test",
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
        memory
      },
      { namespace: "platform-agent-runtime-test" },
      persistence,
      undefined,
      undefined
    );

    assert.equal(execution.status, "failed");
    assert.match(execution.error ?? "", /Missing AIP Control credential/);
    assert.equal(observedSearch?.datasetId, "school-policy");
    assert.equal(observedSearch?.limit, 2);
    assert.equal(observedSearch?.scope.projectId, PROJECT_ID);
    assert.equal(observedSearch?.scope.resourceId, RESOURCE_ID);
    assert.equal(observedSearch?.scope.resourceType, RESOURCE_TYPE);
    const instructionMetadata = execution.trace[0]?.metadata as Record<string, unknown> | undefined;
    assert.equal(instructionMetadata?.automaticRetrievalResultCount, 1);
    assert.equal(instructionMetadata?.automaticRetrievalErrorCount, 0);
    assert.deepEqual(
      (instructionMetadata?.automaticRetrievalContexts as Array<Record<string, unknown>> | undefined)?.map((context) => ({
        status: context.status,
        retrieval: context.retrieval,
        embeddingModelId: context.embeddingModelId,
        embeddingEndpointSource: context.embeddingEndpointSource,
        resultCount: context.resultCount,
        datasetId: context.datasetId,
        resourceId: context.resourceId,
        resourceType: context.resourceType
      })),
      [{
        status: "completed",
        retrieval: "vector",
        embeddingModelId: "local-school-embedding",
        embeddingEndpointSource: "aip_control",
        resultCount: 1,
        datasetId: "school-policy",
        resourceId: RESOURCE_ID,
        resourceType: RESOURCE_TYPE
      }]
    );
    assert.equal(execution.trace.at(-1)?.type, "runtime_error");
  });

it("does not require a credential for a governed authMode none endpoint", () => {
  assert.equal(agentLlmCredentialMissing({ apiKey: "", authMode: "none" }), false);
  assert.equal(agentLlmCredentialMissing({ apiKey: "", authMode: "api_key" }), true);
  assert.equal(agentLlmCredentialMissing({ apiKey: "configured", authMode: "api_key" }), false);
});

it("appends a missing scalar output from a successful Logic call", () => {
  const answer = appendMissingLogicScalarOutputs("The advisory calculation completed.", [{
    name: "agent.call_function",
    permission: "read",
    ok: true,
    resultSummary: "Previewed Logic.",
    resultPreview: {
      preview: {
        run: { status: "completed", outputs: { variableResult: 9.6 } }
      }
    }
  }]);

  assert.match(answer, /variableResult=9\.6/);
});

it("caps large configured long-turn memory payloads before model synthesis", async () => {
    const { service } = fakeLargeMemoryToolService("A".repeat(60_000));
    let configuredToolResultMessage = "";

    const execution = await runAgentWithToolRuntime(
      agentDraft({
        status: "published",
        toolNames: ["agent.search_long_turn_memory"],
        toolBindings: [{
          toolName: "agent.search_long_turn_memory",
          config: {
            datasetId: "video-frame-groups",
            indexId: "platform_long_turn_memory"
          }
        }]
      }),
      "Use large memory evidence.",
      undefined,
      {
        input: "Use large memory evidence.",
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
            configuredToolResultMessage = messages.find((message) =>
              message.role === "user" && message.content.includes("configuredToolResults")
            )?.content ?? "";
            return {
              content: "Large memory evidence was summarized.",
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

    assert.equal(execution.error, undefined, execution.error ?? "");
    assert.equal(execution.toolCalls.length, 1);
    assert.ok(configuredToolResultMessage.length <= 10_000);
    assert.match(configuredToolResultMessage, /configuredToolResults/);
    assert.match(configuredToolResultMessage, /truncated/);
    assert.equal(configuredToolResultMessage.includes("A".repeat(25_000)), false);
  });

it("keeps project resource file identifiers in compact model tool results", () => {
    const payload = toolCallResultForModel({
      name: "agent.list_project_resources",
      permission: "read",
      ok: true,
      resultSummary: "Listed 8 visible resource(s) across 1 project(s).",
      resultPreview: {
        ok: true,
        scope: "current_project",
        projectId: PROJECT_ID,
        projectCount: 1,
        resourceCount: 8,
        filePreviewCount: 8,
        projects: [{
          projectId: PROJECT_ID,
          name: "official demo project",
          resourceCount: 8,
          resources: [{
            projectId: PROJECT_ID,
            resourceId: "official-demo-project-upload-files-47caee1b",
            name: "invoice.xlsx",
            resourceType: "upload-files",
            status: "active",
            section: "files",
            kind: "workspace",
            tags: ["microport", "invoice"],
            updatedAt: "2026-07-02T00:00:00.000Z",
            fileTotal: 1,
            files: [{
              projectId: PROJECT_ID,
              resourceId: "official-demo-project-upload-files-47caee1b",
              fileId: "file-invoice-xlsx-fe5768e7",
              fileName: "invoice.xlsx",
              mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
              sizeBytes: 50272,
              sha256: "6864e4403be1",
              createdBy: "admin"
            }]
          }]
        }]
      }
    });

    const rendered = JSON.stringify(payload);
    assert.match(rendered, /invoice\.xlsx/);
    assert.match(rendered, /file-invoice-xlsx-fe5768e7/);
    assert.match(rendered, /official-demo-project-upload-files-47caee1b/);
    assert.doesNotMatch(rendered, /6864e4403be1/);
    assert.doesNotMatch(rendered, /createdBy/);
  });
});
