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

describe("platform agent model runtime units", () => {
it("keeps every bounded ontology row visible to the model", () => {
    const rows = Array.from({ length: 10 }, (_, index) => ({
      number: `SGMAR-TEST-${String(index + 1).padStart(3, "0")}`,
      name: `Maritime part ${index + 1}`,
      version: "A.1",
      state: "In Work"
    }));
    const payload = toolCallResultForModel({
      name: "agent.query_objects",
      permission: "read",
      ok: true,
      resultSummary: "SQL query returned 10 matching ontology objects.",
      resultPreview: {
        rows,
        total: rows.length,
        columns: ["number", "name", "version", "state"]
      }
    });

    assert.deepEqual((payload.resultPreview as { rows?: unknown[] }).rows, rows);
    assert.doesNotMatch(JSON.stringify(payload), /more item\(s\) omitted/);
  });

it("keeps bounded Data Connection rows visible instead of dropping the entire preview", () => {
    const rows = Array.from({ length: 12 }, (_, index) => ({
      rowId: `school-${index + 1}`,
      sourcePrimaryKey: `school-no-${index + 1}`,
      payload: {
        "ENGLISH NAME": `Hong Kong International School ${index + 1}`,
        DISTRICT: index % 2 === 0 ? "CENTRAL AND WESTERN" : "SOUTHERN",
        TELEPHONE: `2525${String(index).padStart(4, "0")}`,
        WEBSITE: `https://school-${index + 1}.example.edu.hk`,
        "SCHOOL LEVEL": index % 2 === 0 ? "PRIMARY" : "SECONDARY"
      },
      updatedAt: "2026-08-10T00:00:00.000Z"
    }));
    const rendered = toolResultMessagePayload({
      name: PLATFORM_AGENT_QUERY_DATA_CONNECTION_RECORDS_TOOL_NAME,
      permission: "read",
      ok: true,
      resultSummary: "受治理连接 [schools]：已找到 12 条匹配记录。",
      resultPreview: {
        ok: true,
        kind: "agent_governed_data_connection_records",
        connectionId: "schools",
        mode: "search",
        matched: 12,
        returnedRows: 12,
        omittedRows: 0,
        previewFields: ["ENGLISH NAME", "DISTRICT", "TELEPHONE", "WEBSITE", "SCHOOL LEVEL"],
        rows,
        agentFacingPreview: true,
        rawResultStored: true,
        modelContextTruncated: false,
        guidance: "The complete governed result rows are present in this preview. Use them directly and do not repeat the identical query."
      }
    });

    assert.ok(rendered.length < 24_000);
    assert.match(rendered, /Hong Kong International School 1/);
    assert.match(rendered, /school-12\.example\.edu\.hk/);
    assert.doesNotMatch(rendered, /tool result preview omitted/);
  });

it("compacts raw Logic function outputs before model synthesis", () => {
    const rawReport = "raw customs declaration row with price 93.2900 and model TFSNO8537\n".repeat(600);
    const payload = toolCallResultForModel({
      name: "agent.call_function",
      permission: "read",
      ok: true,
      resultSummary: "Previewed Logic function logic.microport-compare.",
      resultPreview: {
        ok: true,
        functionId: "logic.microport-compare",
        preview: {
          kind: "logic_preview",
          generatedAt: "2026-05-31T00:00:00.000Z",
          status: "completed",
          output: {
            report: rawReport
          },
          trace: [],
          problems: [],
          metrics: { durationMs: 25, tokens: { prompt: 120, completion: 80, total: 200 } }
        },
        function: {
          id: "logic.microport-compare",
          title: "Microport compare",
          status: "published",
          inputCount: 5,
          outputCount: 1
        }
      }
    });

    const rendered = JSON.stringify(payload);
    assert.equal(rendered.includes(rawReport), false);
    assert.match(rendered, /Bounded Logic output preview/);
    assert.match(rendered, /raw Logic result is stored/);
  assert.ok(rendered.length < 6_000);
  });

it("surfaces small scalar Logic outputs directly to model synthesis", () => {
  const payload = toolCallResultForModel({
    name: "agent.call_function",
    permission: "read",
    ok: true,
    resultSummary: "Previewed a bound Logic function.",
    resultPreview: {
      ok: true,
      functionId: "logic.speed-advisory",
      preview: {
        run: { status: "completed", outputs: { variableResult: 9.6 } }
      },
      function: { id: "logic.speed-advisory", title: "Speed advisory" }
    }
  });

  assert.deepEqual(
    (payload.resultPreview as { preview?: { outputValues?: Record<string, unknown> } }).preview?.outputValues,
    { variableResult: 9.6 }
  );
});

it("marks truncated file evidence explicitly in compact model tool results", () => {
    const shortPreview = "[Sheet: Invoice]\nInvoice No.\t3202026043002";
    const payload = toolCallResultForModel({
      name: "agent.read_resource_file",
      permission: "read",
      ok: true,
      resultSummary: "Read invoice.xlsx (50272 byte(s)) from resource official-demo-project-upload-files-47caee1b.",
      resultPreview: {
        file: {
          fileName: "invoice.xlsx",
          mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        },
        sizeBytes: 50272,
        previewBytes: 11998,
        truncated: true,
        textPreview: shortPreview
      }
    });

    assert.deepEqual(payload.evidenceCompleteness, {
      fileName: "invoice.xlsx",
      sizeBytes: 50272,
      previewBytes: 11998,
      rawTextPreviewChars: shortPreview.length,
      textPreviewChars: shortPreview.length,
      truncated: true,
      guidance: "Only a bounded file evidence preview was supplied to the model. Do not claim omitted file values were inspected."
    });
  });

it("bounds large read resource file text previews before model synthesis", () => {
    const longText = "Invoice line item evidence\n".repeat(2_000);
    const payload = toolCallResultForModel({
      name: "agent.read_resource_file",
      permission: "read",
      ok: true,
      resultSummary: "Read invoice.xlsx (50272 byte(s)) from resource official-demo-project-upload-files-47caee1b.",
      resultPreview: {
        file: {
          fileName: "invoice.xlsx",
          mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        },
        sizeBytes: 50272,
        previewBytes: Buffer.byteLength(longText, "utf8"),
        truncated: false,
        textPreview: longText
      }
    });

    const resultPreview = payload.resultPreview as {
      textPreview?: string;
      rawTextPreviewChars?: number;
      textPreviewChars?: number;
      modelContextTruncated?: boolean;
      guidance?: string;
    };
    assert.equal(resultPreview.textPreview?.includes(longText), false);
    assert.match(resultPreview.textPreview ?? "", /truncated/);
    assert.equal(resultPreview.rawTextPreviewChars, longText.length);
    assert.ok((resultPreview.textPreviewChars ?? 0) < longText.length);
    assert.equal(resultPreview.modelContextTruncated, true);
    assert.match(resultPreview.guidance ?? "", /Bounded file evidence preview/);
    assert.ok(JSON.stringify(payload).length < 8_000);
    assert.deepEqual(payload.evidenceCompleteness, {
      fileName: "invoice.xlsx",
      sizeBytes: 50272,
      previewBytes: Buffer.byteLength(longText, "utf8"),
      rawTextPreviewChars: longText.length,
      textPreviewChars: resultPreview.textPreviewChars,
      truncated: true,
      guidance: "Only a bounded file evidence preview was supplied to the model. Do not claim omitted file values were inspected."
    });
  });

it("keeps a larger model budget for Lite session document inspections", () => {
    const evidence = "session evidence ".repeat(300);
    const payload = toolResultMessagePayload({
      name: PLATFORM_AGENT_INSPECT_SESSION_PDF_TOOL_NAME,
      permission: "read",
      ok: true,
      resultSummary: "Inspected session PDF file 货代校验单.pdf.",
      resultPreview: {
        kind: "agent_session_pdf_inspection",
        file: {
          fileName: "货代校验单.pdf",
          sizeBytes: 218_577
        },
        inspection: {
          pages: [{
            pageNumber: 1,
            excerpt: evidence
          }]
        },
        queryMatches: Array.from({ length: 2 }, (_value, index) => ({
          query: `field-${index + 1}`,
          found: true,
          excerpts: [{
            excerpt: `${index + 1}: ${evidence}`
          }]
        }))
      }
    });

    const parsed = JSON.parse(payload) as { resultPreview?: Record<string, unknown> };
    assert.ok(payload.length > 10_000);
    assert.ok(payload.length <= 30_000);
    assert.equal(payload.includes("model context budget cap"), false);
    assert.equal(parsed.resultPreview?.inspection, undefined);
    assert.ok(String(payload).includes("structuredEvidence"));
  });

it("does not expose document inspection tools unless the agent explicitly enables them", async () => {
    const { service } = fakeToolService([
      toolDescriptor(PLATFORM_AGENT_INSPECT_EXCEL_TOOL_NAME, "read"),
      toolDescriptor(PLATFORM_AGENT_INSPECT_PDF_TOOL_NAME, "read")
    ]);
    let observedToolNames: string[] = [];

    const execution = await runAgentWithToolRuntime(
      agentDraft({
        status: "published",
        toolNames: [],
        toolBindings: []
      }),
      "Check the pasted invoice table.",
      undefined,
      {
        input: "Check the pasted invoice table.",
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
          async completeWithTools(_messages, options) {
            observedToolNames = (options?.tools ?? []).map((tool) => tool.function.name);
            return {
              content: "Ready to inspect pasted document snippets.",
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
    assert.deepEqual(observedToolNames, []);
    assert.equal(execution.trace[0]?.metadata?.residentToolBindings, undefined);
    assert.equal(execution.trace[0]?.metadata?.runtimeToolBindings, undefined);
  });

it("exposes an explicitly enabled document inspection tool to the model", async () => {
    const { service } = fakeToolService([
      toolDescriptor(PLATFORM_AGENT_INSPECT_EXCEL_TOOL_NAME, "read"),
      toolDescriptor(PLATFORM_AGENT_INSPECT_PDF_TOOL_NAME, "read")
    ]);
    let observedToolNames: string[] = [];

    const execution = await runAgentWithToolRuntime(
      agentDraft({
        status: "published",
        toolNames: [PLATFORM_AGENT_INSPECT_EXCEL_TOOL_NAME],
        toolBindings: [{ toolName: PLATFORM_AGENT_INSPECT_EXCEL_TOOL_NAME }]
      }),
      "Check the pasted invoice table.",
      undefined,
      {
        input: "Check the pasted invoice table.",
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
          async completeWithTools(_messages, options) {
            observedToolNames = (options?.tools ?? []).map((tool) => tool.function.name);
            return {
              content: "Ready to inspect the configured document input.",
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
    assert.deepEqual(observedToolNames, ["agent_inspect_excel"]);
  });

it("keeps voice runs on the shared instructions and explicit tools while skipping enrichment", async () => {
    const { service } = fakeToolService([
      toolDescriptor(PLATFORM_AGENT_LIST_PROJECT_RESOURCES_TOOL_NAME, "read"),
      toolDescriptor(PLATFORM_AGENT_INSPECT_EXCEL_TOOL_NAME, "read")
    ]);
    let awarenessCalls = 0;
    let systemMessage = "";
    let userMessage = "";
    let observedToolNames: string[] = [];

    const execution = await runAgentWithToolRuntime(
      agentDraft({
        status: "published",
        instructions: "Use the single instruction configured in Agent Studio.",
        toolNames: [
          PLATFORM_AGENT_LIST_PROJECT_RESOURCES_TOOL_NAME,
          PLATFORM_AGENT_INSPECT_EXCEL_TOOL_NAME
        ],
        toolBindings: [{
          toolName: PLATFORM_AGENT_LIST_PROJECT_RESOURCES_TOOL_NAME
        }, {
          toolName: PLATFORM_AGENT_INSPECT_EXCEL_TOOL_NAME
        }],
        publishSettings: {
          function: { enabled: false },
          knowledgeSources: [{
            sourceType: "notepad",
            sourceId: "notepad:voice-hidden",
            title: "Voice-hidden reference",
            content: "This published knowledge must not enter a streamlined voice run."
          }],
          retrievalContexts: [{
            contextId: "voice-hidden-retrieval",
            sourceType: "long_turn_memory",
            title: "Voice-hidden retrieval",
            resourceId: RESOURCE_ID,
            resourceType: RESOURCE_TYPE,
            datasetId: "voice-hidden-dataset"
          }]
        }
      }),
      "",
      undefined,
      {
        interactionMode: "voice",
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
        awareness: {
          async collect() {
            awarenessCalls += 1;
            throw new Error("voice runtime must not collect platform awareness");
          }
        },
        chatFactory: () => ({
          async completeWithTools(messages, options) {
            systemMessage = messages.find((message) => message.role === "system")?.content ?? "";
            userMessage = messages.find((message) => message.role === "user")?.content ?? "";
            observedToolNames = (options?.tools ?? []).map((tool) => tool.function.name);
            return {
              content: "Voice answer.",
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
    assert.equal(awarenessCalls, 0);
    assert.match(systemMessage, /Use the single instruction configured in Agent Studio\./);
    assert.equal(systemMessage.includes("This published knowledge must not enter"), false);
    assert.equal(userMessage, "");
    assert.deepEqual(observedToolNames, ["agent_list_project_resources", "agent_inspect_excel"]);
    assert.equal(execution.trace[0]?.metadata?.interactionMode, "voice");
    assert.equal(execution.trace[0]?.metadata?.streamlinedVoiceRuntime, true);
    assert.equal(execution.trace.some((event) => event.type === "task_plan"), false);
    assert.equal(execution.trace.some((event) => /schema|memory/i.test(event.title)), false);
  });

it("does not expose Lite session tools on standard Agent Studio runs", async () => {
    const { service } = fakeToolService([
      toolDescriptor(PLATFORM_AGENT_LIST_SESSION_FILES_TOOL_NAME, "read"),
      toolDescriptor(PLATFORM_AGENT_READ_SESSION_FILE_TOOL_NAME, "read"),
      toolDescriptor(PLATFORM_AGENT_INSPECT_SESSION_EXCEL_TOOL_NAME, "read"),
      toolDescriptor(PLATFORM_AGENT_INSPECT_SESSION_PDF_TOOL_NAME, "read"),
      toolDescriptor(PLATFORM_AGENT_SEARCH_SESSION_KNOWLEDGE_TOOL_NAME, "read"),
      toolDescriptor(PLATFORM_AGENT_INSPECT_EXCEL_TOOL_NAME, "read"),
      toolDescriptor(PLATFORM_AGENT_INSPECT_PDF_TOOL_NAME, "read")
    ]);
    let observedToolNames: string[] = [];

    const execution = await runAgentWithToolRuntime(
      agentDraft({
        status: "published",
        toolNames: [
          PLATFORM_AGENT_LIST_SESSION_FILES_TOOL_NAME,
          PLATFORM_AGENT_READ_SESSION_FILE_TOOL_NAME,
          PLATFORM_AGENT_INSPECT_SESSION_EXCEL_TOOL_NAME,
          PLATFORM_AGENT_INSPECT_SESSION_PDF_TOOL_NAME,
          PLATFORM_AGENT_SEARCH_SESSION_KNOWLEDGE_TOOL_NAME
        ]
      }),
      "Check the Studio file tools.",
      undefined,
      {
        input: "Check the Studio file tools.",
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
          async completeWithTools(_messages, options) {
            observedToolNames = (options?.tools ?? []).map((tool) => tool.function.name);
            return {
              content: "Studio tools are isolated.",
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
    assert.deepEqual(observedToolNames, []);
  });

it("returns a failed runtime result with the provider error instead of a deterministic answer", async () => {
    const execution = await runAgentWithToolRuntime(
      agentDraft({
        status: "published",
        toolNames: []
      }),
      "Compare the customs documents.",
      undefined,
      {
        input: "Compare the customs documents.",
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
            throw new Error("Missing choices[0].message.content");
          }
        })
      },
      { namespace: "platform-agent-runtime-test" },
      undefined,
      undefined,
      undefined
    );

    assert.equal(execution.status, "failed");
    assert.equal(execution.used, false);
    assert.equal(execution.error, "Missing choices[0].message.content");
    assert.match(execution.answer, /Agent run failed before producing a final model answer/);
    assert.match(execution.answer, /Missing choices\[0\]\.message\.content/);
    assert.doesNotMatch(execution.answer, /received:/);
    assert.equal(execution.trace.at(-1)?.type, "runtime_error");
    assert.equal(execution.trace.at(-1)?.status, "failed");
    assert.equal(execution.trace.at(-1)?.error, "Missing choices[0].message.content");
  });

it("runs schema context and configured long-turn memory retrieval concurrently before model synthesis", async () => {
    const events: string[] = [];
    const { service } = fakeToolService([
      toolDescriptor("agent.query_objects", "read"),
      toolDescriptor("agent.search_long_turn_memory", "read")
    ]);
    const objects = {
      async query() {
        events.push("schema:start");
        await new Promise((resolve) => setTimeout(resolve, 25));
        events.push("schema:end");
        return {
          ok: true,
          kind: "object_query",
          generatedAt: "2026-05-24T00:00:00.000Z",
          objectTypeId: "Sales",
          total: 1,
          items: [{
            objectId: "sale-1",
            objectTypeId: "Sales",
            title: "Sale 1",
            properties: { amount: 42 }
          }], page: { limit: Math.max(1, [{
            objectId: "sale-1",
            objectTypeId: "Sales",
            title: "Sale 1",
            properties: { amount: 42 }
          }].length), nextCursor: null }
        };
      }
    } as Partial<PlatformObjectService> as PlatformObjectService;
    const instrumentedTools: PlatformToolService = {
      ...service,
      async runAndStore(toolName, input, options) {
        if (toolName === "agent.search_long_turn_memory") {
          events.push("memory:start");
        }
        return service.runAndStore(toolName, input, options);
      }
    };

    await runAgentWithToolRuntime(
      agentDraft({
        status: "published",
        toolNames: ["agent.query_objects", "agent.search_long_turn_memory"],
        toolBindings: [
          {
            toolName: "agent.query_objects",
            config: { objectTypeId: "Sales" }
          },
          {
            toolName: "agent.search_long_turn_memory",
            config: { datasetId: "video-frame-groups", indexId: "platform_long_turn_memory" }
          }
        ]
      }),
      "Summarize the recent sales memory.",
      undefined,
      {
        input: "Summarize the recent sales memory.",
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
            events.push("model:start");
            return {
              content: "Schema and long-turn memory are ready.",
              finishReason: "stop",
              toolCalls: []
            };
          }
        })
      },
      { namespace: "platform-agent-runtime-test" },
      undefined,
      instrumentedTools,
      objects,
      undefined,
      verifiedAgentObjectAccess()
    );

    assert.deepEqual(events, ["schema:start", "memory:start", "schema:end", "model:start"]);
  });

it("exposes pre-model schema and memory retrieval as a reusable concurrent runtime unit", async () => {
    const events: string[] = [];
    const { service } = fakeToolService([
      toolDescriptor("agent.query_objects", "read"),
      toolDescriptor("agent.search_long_turn_memory", "read")
    ]);
    const objects = {
      async query() {
        events.push("schema:start");
        await new Promise((resolve) => setTimeout(resolve, 25));
        events.push("schema:end");
        return {
          ok: true,
          kind: "object_query",
          generatedAt: "2026-05-24T00:00:00.000Z",
          objectTypeId: "Sales",
          total: 1,
          items: [{
            objectId: "sale-1",
            objectTypeId: "Sales",
            title: "Sale 1",
            properties: { amount: 42 }
          }], page: { limit: Math.max(1, [{
            objectId: "sale-1",
            objectTypeId: "Sales",
            title: "Sale 1",
            properties: { amount: 42 }
          }].length), nextCursor: null }
        };
      }
    } as Partial<PlatformObjectService> as PlatformObjectService;
    const instrumentedTools: PlatformToolService = {
      ...service,
      async runAndStore(toolName, input, options) {
        if (toolName === "agent.search_long_turn_memory") {
          events.push("memory:start");
        }
        return service.runAndStore(toolName, input, options);
      }
    };
    const draft = agentDraft({
      status: "published",
      toolNames: ["agent.query_objects", "agent.search_long_turn_memory"],
      toolBindings: [
        {
          toolName: "agent.query_objects",
          config: { objectTypeId: "Sales" }
        },
        {
          toolName: "agent.search_long_turn_memory",
          config: { datasetId: "video-frame-groups", indexId: "platform_long_turn_memory" }
        }
      ]
    });

    const context = await runAgentPreModelRuntimeContext(
      draft,
      "Summarize the recent sales memory.",
      undefined,
      {
        input: "Summarize the recent sales memory.",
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
      instrumentedTools,
      objects,
      draft.toolBindings ?? [],
      [],
      [],
      undefined,
      verifiedAgentObjectAccess()
    );

    assert.deepEqual(events, ["schema:start", "memory:start", "schema:end"]);
    assert.equal(context.objectSchemas[0]?.objectTypeId, "Sales");
    assert.equal(context.configuredLongTurnMemoryToolCalls[0]?.name, "agent.search_long_turn_memory");
  });

it("executes pre-model schema and memory branches through the DAG harness", async () => {
    const events: string[] = [];
    const { service } = fakeToolService([
      toolDescriptor("agent.search_long_turn_memory", "read")
    ]);
    const objects = {
      async query() {
        events.push("schema:start");
        await new Promise((resolve) => setTimeout(resolve, 25));
        events.push("schema:end");
        return {
          ok: true,
          kind: "object_query",
          generatedAt: "2026-05-24T00:00:00.000Z",
          objectTypeId: "Sales",
          total: 1,
          items: [{
            objectId: "sale-1",
            objectTypeId: "Sales",
            title: "Sale 1",
            properties: { amount: 42 }
          }], page: { limit: Math.max(1, [{
            objectId: "sale-1",
            objectTypeId: "Sales",
            title: "Sale 1",
            properties: { amount: 42 }
          }].length), nextCursor: null }
        };
      }
    } as Partial<PlatformObjectService> as PlatformObjectService;
    const instrumentedTools: PlatformToolService = {
      ...service,
      async runAndStore(toolName, input, options) {
        if (toolName === "agent.search_long_turn_memory") {
          events.push("memory:start");
        }
        return service.runAndStore(toolName, input, options);
      }
    };
    const draft = agentDraft({
      status: "published",
      toolNames: ["agent.query_objects", "agent.search_long_turn_memory"],
      toolBindings: [
        {
          toolName: "agent.query_objects",
          config: { objectTypeId: "Sales" }
        },
        {
          toolName: "agent.search_long_turn_memory",
          config: { datasetId: "video-frame-groups", indexId: "platform_long_turn_memory" }
        }
      ]
    });
    const dagResult = await runAgentPreModelRuntimeDag({
      plan: {
        planId: "pre-model-test",
        version: 1,
        updatedAt: "2026-06-15T00:00:00.000Z",
        nodes: [
          { nodeId: "agent-plan:runtime", kind: "runtime_aggregation", status: "completed", label: "Runtime" },
          { nodeId: "agent-plan:schema", kind: "schema_context", status: "pending", label: "Schema" },
          { nodeId: "agent-plan:memory", kind: "memory_retrieval", status: "pending", label: "Memory" },
          { nodeId: "agent-plan:model", kind: "model_turn", status: "pending", label: "Model" }
        ],
        edges: [
          { fromNodeId: "agent-plan:runtime", toNodeId: "agent-plan:schema" },
          { fromNodeId: "agent-plan:runtime", toNodeId: "agent-plan:memory" },
          { fromNodeId: "agent-plan:schema", toNodeId: "agent-plan:model" },
          { fromNodeId: "agent-plan:memory", toNodeId: "agent-plan:model" }
        ]
      },
      draft,
      userInput: "Summarize the recent sales memory.",
      variables: undefined,
      request: {
        input: "Summarize the recent sales memory.",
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
      tools: instrumentedTools,
      objects,
      bindings: draft.toolBindings ?? [],
      previousToolCalls: [],
      trace: [],
      objectAccess: verifiedAgentObjectAccess(),
      now: (() => {
        let tick = 0;
        return () => `2026-06-15T00:00:0${tick++}.000Z`;
      })()
    });

    assert.deepEqual(dagResult.dag.waves.map((wave) => wave.nodeIds), [[
      "agent-plan:schema",
      "agent-plan:memory"
    ]]);
    assert.deepEqual(events, ["schema:start", "memory:start", "schema:end"]);
    assert.equal(dagResult.objectSchemas[0]?.objectTypeId, "Sales");
    assert.equal(dagResult.configuredLongTurnMemoryToolCalls[0]?.name, "agent.search_long_turn_memory");
    assert.equal(dagResult.dag.plan.readiness?.waitingNodeIds.includes("agent-plan:model"), false);
    assert.equal(dagResult.dag.plan.readiness?.readyNodeIds.includes("agent-plan:model"), true);
  });

it("exposes ontology schema collection as an independent runtime unit", async () => {
    const progress: string[] = [];
    const schemaContext = await runAgentObjectSchemaRuntimeContext(
      agentDraft({ status: "published" }),
      {
        input: "reuse schema",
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
      undefined,
      [],
      {
        resumeSchemaContext: [{
          objectTypeId: "Sales",
          fields: [{ name: "amount", type: "number" }]
        }],
        progress: async (event) => {
          progress.push(`${event.phase}:${event.status}:${event.message}`);
        }
      }
    );

    assert.equal(schemaContext.objectSchemas[0]?.objectTypeId, "Sales");
    assert.deepEqual(progress, [
      "schema_context:running:Reusing ontology object schema context checkpoint.",
      "schema_context:skipped:Reused 1 ontology object schema context checkpoint item(s)."
    ]);
  });

it("exposes long-turn memory retrieval as an independent runtime unit", async () => {
    const { service } = fakeToolService([
      toolDescriptor("agent.search_long_turn_memory", "read")
    ]);
    const trace: PlatformAgentTraceEvent[] = [];
    const calls = await runAgentLongTurnMemoryRuntimeContext(
      agentDraft({
        status: "published",
        toolNames: ["agent.search_long_turn_memory"],
        toolBindings: [{
          toolName: "agent.search_long_turn_memory",
          config: { datasetId: "video-frame-groups", indexId: "platform_long_turn_memory" }
        }]
      }),
      "find frame memory",
      undefined,
      service,
      [{
        toolName: "agent.search_long_turn_memory",
        config: { datasetId: "video-frame-groups", indexId: "platform_long_turn_memory" }
      }],
      [],
      trace
    );

    assert.equal(calls.configuredLongTurnMemoryToolCalls.length, 1);
    assert.equal(calls.configuredLongTurnMemoryToolCalls[0]?.name, "agent.search_long_turn_memory");
    assert.equal(trace.some((event) => event.type === "tool_execution"), true);
  });

it("exposes model completion turns as a reusable runtime unit with usage accounting", async () => {
    const progress: string[] = [];
    const released: string[] = [];
    const trace: PlatformAgentTraceEvent[] = [];
    const responseFormat = {
      type: "json_schema" as const,
      json_schema: {
        name: "platform_agent_output",
        strict: true,
        schema: {
          type: "object",
          properties: { answer: { type: "string" } },
          required: ["answer"],
          additionalProperties: false
        }
      }
    };
    let forwardedResponseFormat: unknown;
    let reserved = 0;
    const completion = await runAgentModelCompletionTurn({
      client: {
        async completeWithTools(_messages, options) {
          forwardedResponseFormat = options?.responseFormat;
          return {
            content: "Model turn answer.",
            finishReason: "stop",
            toolCalls: [],
            usage: {
              inputTokens: 10,
              outputTokens: 5,
              totalTokens: 15
            }
          };
        }
      },
      messages: [{ role: "user", content: "hello" }],
      definitions: [],
      toolChoice: "none",
      responseFormat,
      turn: 1,
      progressMessage: "Running test model turn.",
      accumulatedUsage: { inputTokens: 1, outputTokens: 2, totalTokens: 3 },
      providerCalls: 0,
      runtimeBudget: {
        maxModelTurns: 4,
        maxProviderCalls: 5,
        maxToolCalls: 20,
        maxWallClockMs: 120_000,
        maxTotalTokens: 100,
        maxEstimatedCostUsd: 1
      },
      pricing: {
        currency: "USD",
        inputUsdPerMillionTokens: 2,
        outputUsdPerMillionTokens: 10
      },
      stagedToolNames: ["agent.query_objects"],
      configuredToolNames: ["agent.list_object_providers", "agent.query_objects"],
      trace,
      hooks: {
        progress: async (event) => {
          progress.push(`${event.phase}:${event.status}:${event.turn}:${event.message}`);
        }
      },
      reserveProviderCall: async () => {
        reserved += 1;
        return reserved;
      },
      releaseProviderCall: async () => {
        released.push("released");
      },
      recordProviderUsage: async (usage, cost) => {
        assert.deepEqual(usage, {
          inputTokens: 10,
          outputTokens: 5,
          totalTokens: 15
        });
        assert.equal(cost?.currency, "USD");
      }
    });

    assert.equal(completion.providerCalls, 1);
    assert.deepEqual(forwardedResponseFormat, responseFormat);
    assert.deepEqual(completion.accumulatedUsage, {
      inputTokens: 11,
      outputTokens: 7,
      totalTokens: 18
    });
    assert.deepEqual(completion.observedUsage, completion.accumulatedUsage);
    assert.equal(completion.estimatedCost?.estimatedUsd, 0.000092);
    assert.deepEqual(progress, [
      "model_turn:running:1:Running test model turn.",
      "model_turn:completed:1:Model turn 1 returned an answer."
    ]);
    assert.equal(trace[0]?.type, "model_turn");
    assert.equal(trace[0]?.title, "Model turn 1 returned an answer.");
    assert.deepEqual(trace[0]?.output, {
      content: "Model turn answer.",
      finishReason: "stop",
      toolCalls: []
    });
    assert.equal(trace[0]?.metadata?.turn, 1);
    assert.equal(trace[0]?.metadata?.providerCalls, 1);
    assert.deepEqual(trace[0]?.metadata?.toolNames, []);
    assert.equal(trace[0]?.metadata?.configuredToolCount, 2);
    assert.deepEqual(trace[0]?.metadata?.configuredToolNames, ["agent.list_object_providers", "agent.query_objects"]);
    assert.equal(trace[0]?.metadata?.stagedToolCount, 1);
    assert.deepEqual(trace[0]?.metadata?.stagedToolNames, ["agent.query_objects"]);
    assert.deepEqual(released, ["released"]);
  });

it("exposes model tool-call batches as a reusable runtime unit", async () => {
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

    const batch = await runAgentModelToolCallBatch({
      result: {
        content: "",
        toolCalls: [{
          id: "tool-call-one",
          name: "agent_query_objects",
          arguments: { query: "sales" }
        }]
      },
      turn: 1,
      draft,
      input: "query sales",
      variables: undefined,
      request: {
        actor: "tester"
      },
      tools: service,
      providerNameToToolName: new Map([["agent_query_objects", "agent.query_objects"]]),
      bindingByToolName: new Map([["agent.query_objects", draft.toolBindings?.[0] ?? { toolName: "agent.query_objects" }]]),
      descriptorByToolName: new Map([["agent.query_objects", toolDescriptor("agent.query_objects", "read")]]),
      messages,
      toolCalls,
      trace,
      runtimeBudget: {
        maxModelTurns: 4,
        maxProviderCalls: 5,
        maxToolCalls: 20,
        maxWallClockMs: 120_000
      }
    });

    assert.equal(batch.executedToolCalls.length, 1);
    assert.equal(batch.skippedToolCallCount, 0);
    assert.equal(calls.length, 1);
    assert.equal(toolCalls[0]?.name, "agent.query_objects");
    assert.equal(messages.some((message) => message.role === "assistant"), true);
    assert.equal(messages.some((message) => message.role === "tool" && message.tool_call_id === "tool-call-one"), true);
  });
});
