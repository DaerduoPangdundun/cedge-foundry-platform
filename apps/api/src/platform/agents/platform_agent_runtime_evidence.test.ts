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

describe("platform agent evidence and bound tools", () => {
it("executes evidence bindings deterministically and seals an evidence pack", async () => {
    const { service, calls } = fakeToolService([
      toolDescriptor("agent.query_objects", "read")
    ]);
    let persistedScope: NonNullable<Parameters<PlatformToolService["runAndStore"]>[2]>["scope"];
    const runAndStore = service.runAndStore.bind(service);
    service.runAndStore = async (toolName, input, options) => {
      persistedScope = options?.scope;
      return runAndStore(toolName, input, options);
    };
    const trace: PlatformAgentTraceEvent[] = [];
    const bindings = [{
      toolName: "agent.query_objects",
      mode: "sql" as const,
      phase: "evidence" as const,
      required: true,
      config: { objectTypeIds: ["EngineeringQuantityCandidate"], maxRows: 10 }
    }];

    const results = await runConfiguredEvidenceTools(
      agentDraft({ executionMode: "evidence_first", toolNames: ["agent.query_objects"], toolBindings: bindings }),
      "Review the drawing quantities",
      undefined,
      service,
      bindings,
      [],
      trace,
      undefined,
      {
        actor: "tester",
        organizationId: "org-cad",
        spaceId: "space-cad"
      }
    );

    assert.equal(results.length, 1);
    assert.equal(results[0]?.ok, true);
    assert.equal(calls.length, 1);
    assert.deepEqual((calls[0]?.input as Record<string, unknown>).objectTypeIds, ["EngineeringQuantityCandidate"]);
    assert.equal((calls[0]?.input as Record<string, unknown>).limit, 10);
    assert.equal(persistedScope?.organizationId, "org-cad");
    assert.equal(persistedScope?.spaceId, "space-cad");
    assert.equal(trace.filter((event) => event.type === "evidence_pack").length, 1);
    assert.equal(trace.find((event) => event.type === "evidence_pack")?.status, "completed");
  });

it("physically gates reasoning behind evidence and hides evidence tools from the model", async () => {
    const { service, calls } = fakeToolService([
      toolDescriptor("agent.query_objects", "read")
    ]);
    let modelCalls = 0;
    let visibleDefinitions = -1;
    let modelPayload = "";
    const binding = {
      toolName: "agent.query_objects",
      phase: "evidence" as const,
      required: true,
      config: { objectTypeIds: ["EngineeringQuantityCandidate"], maxRows: 10 }
    };

    const execution = await runAgentWithToolRuntime(
      agentDraft({
        status: "published",
        executionMode: "evidence_first",
        toolNames: [binding.toolName],
        toolBindings: [binding]
      }),
      "Summarize the quantities",
      undefined,
      {
        input: "Summarize the quantities",
        actor: "tester",
        dryRun: false,
        projectId: PROJECT_ID,
        resourceId: RESOURCE_ID,
        resourceType: RESOURCE_TYPE,
        projectBinding: { projectId: PROJECT_ID, resourceId: RESOURCE_ID, resourceType: RESOURCE_TYPE }
      },
      {
        runtimeId: "platform-agent-evidence-first-test",
        appRoot: process.cwd(),
        chatFactory: () => ({
          async completeWithTools(messages, options) {
            modelCalls += 1;
            visibleDefinitions = options?.tools?.length ?? 0;
            modelPayload = messages.map((message) => message.content).join("\n");
            return { content: "Reasoned from the sealed evidence.", finishReason: "stop", toolCalls: [] };
          }
        })
      },
      { namespace: "platform-agent-evidence-first-test" },
      undefined,
      service,
      undefined
    );

    assert.equal(execution.status, "completed");
    assert.equal(calls.length, 1);
    assert.equal(modelCalls, 1);
    assert.equal(execution.providerCalls, 1);
    assert.equal(visibleDefinitions, 0);
    assert.match(modelPayload, /configuredToolResults/);
    assert.equal(execution.trace.some((event) => event.type === "evidence_pack" && event.status === "completed"), true);
  });

it("repairs an incomplete structured answer once without reopening evidence tools", async () => {
    const { service, calls } = fakeToolService([toolDescriptor("agent.query_objects", "read")]);
    const binding = {
      toolName: "agent.query_objects",
      phase: "evidence" as const,
      required: true,
      config: { objectTypeIds: ["EngineeringQuantityCandidate"], maxRows: 10 }
    };
    let modelCalls = 0;
    const execution = await runAgentWithToolRuntime(
      agentDraft({
        status: "published",
        executionMode: "evidence_first",
        outputContract: {
          mode: "structured",
          answerField: "answer",
          displayFields: ["reviewStatus", "boqMappingStatus"],
          maxRepairAttempts: 1,
          failureMode: "incomplete",
          fields: [
            { name: "answer", type: "string", required: true },
            { name: "reviewStatus", type: "string", required: true, enum: ["review_required", "approved"] },
            { name: "boqMappingStatus", type: "string", required: true, enum: ["candidate_required", "mapped"] }
          ]
        },
        toolNames: [binding.toolName],
        toolBindings: [binding]
      }),
      "Review the drawing quantities",
      undefined,
      {
        input: "Review the drawing quantities",
        actor: "tester",
        dryRun: false,
        projectId: PROJECT_ID,
        resourceId: RESOURCE_ID,
        resourceType: RESOURCE_TYPE,
        projectBinding: { projectId: PROJECT_ID, resourceId: RESOURCE_ID, resourceType: RESOURCE_TYPE }
      },
      {
        runtimeId: "platform-agent-output-contract-test",
        appRoot: process.cwd(),
        chatFactory: () => ({
          async completeWithTools(_messages, options) {
            modelCalls += 1;
            assert.equal(options?.tools?.length ?? 0, 0);
            return modelCalls === 1
              ? { content: JSON.stringify({ answer: "BOQ mapping requires review.", boqMappingStatus: "candidate_required" }), finishReason: "stop", toolCalls: [] }
              : { content: JSON.stringify({ answer: "BOQ mapping requires review.", reviewStatus: "review_required", boqMappingStatus: "candidate_required" }), finishReason: "stop", toolCalls: [] };
          }
        })
      },
      { namespace: "platform-agent-output-contract-test" },
      undefined,
      service,
      undefined
    );

    assert.equal(execution.status, "completed");
    assert.equal(calls.length, 1);
    assert.equal(modelCalls, 2);
    assert.equal(execution.providerCalls, 2);
    assert.equal(execution.outputValidation?.status, "valid");
    assert.equal(execution.outputValidation?.repaired, true);
    assert.equal(execution.outputValidation?.attempts, 2);
    assert.equal(execution.structuredOutput?.reviewStatus, "review_required");
    assert.match(execution.answer, /review_required/);
    assert.equal(execution.trace.filter((event) => event.type === "output_validation").length, 2);
  });

it("marks a structurally incomplete answer incomplete instead of exposing it as completed", async () => {
    const { service, calls } = fakeToolService([toolDescriptor("agent.query_objects", "read")]);
    const binding = {
      toolName: "agent.query_objects",
      phase: "evidence" as const,
      required: true,
      config: { objectTypeIds: ["EngineeringQuantityCandidate"], maxRows: 10 }
    };
    const execution = await runAgentWithToolRuntime(
      agentDraft({
        status: "published",
        executionMode: "evidence_first",
        outputContract: {
          mode: "structured",
          answerField: "answer",
          maxRepairAttempts: 0,
          failureMode: "incomplete",
          fields: [
            { name: "answer", type: "string", required: true },
            { name: "reviewStatus", type: "string", required: true }
          ]
        },
        toolNames: [binding.toolName],
        toolBindings: [binding]
      }),
      "Review the drawing quantities",
      undefined,
      {
        input: "Review the drawing quantities",
        actor: "tester",
        dryRun: false,
        projectId: PROJECT_ID,
        resourceId: RESOURCE_ID,
        resourceType: RESOURCE_TYPE,
        projectBinding: { projectId: PROJECT_ID, resourceId: RESOURCE_ID, resourceType: RESOURCE_TYPE }
      },
      {
        runtimeId: "platform-agent-output-contract-incomplete-test",
        appRoot: process.cwd(),
        chatFactory: () => ({
          async completeWithTools() {
            return { content: JSON.stringify({ answer: "Review required." }), finishReason: "stop", toolCalls: [] };
          }
        })
      },
      { namespace: "platform-agent-output-contract-incomplete-test" },
      undefined,
      service,
      undefined
    );

    assert.equal(calls.length, 1);
    assert.equal(execution.providerCalls, 1);
    assert.equal(execution.status, "incomplete");
    assert.equal(execution.outputValidation?.status, "invalid");
    assert.match(execution.error ?? "", /Missing required field 'reviewStatus'/);
    assert.equal(execution.structuredOutput, undefined);
  });

it("allows Agent Studio governed proposal write tools to run through the shared runtime", async () => {
    const { service, calls } = fakeToolService([
      toolDescriptor("agent.update_application_variable", "write"),
      toolDescriptor("agent.apply_action", "write")
    ]);

    const toolCalls = await runBoundAgentTools(
      agentDraft({ toolNames: ["agent.update_application_variable", "agent.apply_action"] }),
      "remember the selected account",
      undefined,
      service
    );

    assert.equal(toolCalls.length, 2);
    assert.equal(toolCalls[0]?.name, "agent.update_application_variable");
    assert.equal(toolCalls[0]?.permission, "write");
    assert.equal(toolCalls[0]?.ok, true);
    assert.equal(toolCalls[1]?.name, "agent.apply_action");
    assert.equal(toolCalls[1]?.permission, "write");
    assert.equal(toolCalls[1]?.ok, true);
    assert.match(toolCalls[0]?.resultSummary ?? "", /Ran agent\.update_application_variable/);
    assert.match(toolCalls[1]?.resultSummary ?? "", /Ran agent\.apply_action/);
    assert.deepEqual(calls.map((call) => call.toolName), [
      "agent.update_application_variable",
      "agent.apply_action"
    ]);
  });

it("keeps arbitrary write tools blocked unless they are governed proposal tools", async () => {
    const { service, calls } = fakeToolService([
      toolDescriptor("custom.mutate_object", "write")
    ]);

    const toolCalls = await runBoundAgentTools(
      agentDraft({ toolNames: ["custom.mutate_object"] }),
      "mutate the object",
      undefined,
      service
    );

    assert.equal(toolCalls.length, 1);
    assert.equal(toolCalls[0]?.name, "custom.mutate_object");
    assert.equal(toolCalls[0]?.permission, "write");
    assert.equal(toolCalls[0]?.ok, false);
    assert.equal(toolCalls[0]?.error, "write tool requires approval");
    assert.deepEqual(calls, []);
  });

it("passes abort signals into configured bound tool execution", async () => {
    const descriptor = toolDescriptor("agent.query_objects", "read");
    let observedSignal: AbortSignal | undefined;
    const service: PlatformToolService = {
      listToolboxes: () => [],
      listByToolbox: () => null,
      describe: () => descriptor,
      getResult: async () => null,
      run: async (): Promise<PlatformToolRun> => ({
        tool: descriptor,
        call: {
          name: descriptor.name,
          permission: descriptor.permission,
          input: {},
          resultSummary: "ok"
        },
        result: { ok: true }
      }),
      runAndStore: async (_toolName, _input, options): Promise<ToolRunResponse> => {
        observedSignal = options?.signal;
        return {
          ok: true,
          compact: true,
          tool: descriptor,
          toolCall: {
            name: descriptor.name,
            permission: descriptor.permission,
            input: {},
            resultSummary: "Queried objects."
          },
          resultPreview: { ok: true }
        };
      }
    };
    const controller = new AbortController();

    const toolCalls = await runBoundAgentTools(
      agentDraft({ toolNames: ["agent.query_objects"] }),
      "query objects",
      undefined,
      service,
      "agent_studio_run",
      { signal: controller.signal }
    );

    assert.equal(toolCalls[0]?.ok, true);
    assert.equal(observedSignal, controller.signal);
  });

it("rethrows aborted configured bound tool execution", async () => {
    const descriptor = toolDescriptor("agent.query_objects", "read");
    const controller = new AbortController();
    controller.abort(new Error("configured tool aborted"));
    const service: PlatformToolService = {
      listToolboxes: () => [],
      listByToolbox: () => null,
      describe: () => descriptor,
      getResult: async () => null,
      run: async (): Promise<PlatformToolRun> => ({
        tool: descriptor,
        call: {
          name: descriptor.name,
          permission: descriptor.permission,
          input: {},
          resultSummary: "unused"
        },
        result: { ok: true }
      }),
      runAndStore: async (): Promise<ToolRunResponse> => {
        throw new Error("should not run");
      }
    };

    await assert.rejects(
      () => runBoundAgentTools(
        agentDraft({ toolNames: ["agent.query_objects"] }),
        "query objects",
        undefined,
        service,
        "agent_studio_run",
        { signal: controller.signal }
      ),
      /configured tool aborted/
    );
  });

it("passes configured platform resource bindings into tool inputs", async () => {
    const { service, calls } = fakeToolService([
      toolDescriptor("agent.query_objects", "read"),
      toolDescriptor("agent.call_function", "read"),
      toolDescriptor("agent.apply_action", "write"),
      toolDescriptor("agent.update_application_variable", "write")
    ]);

    await runBoundAgentTools(
      agentDraft({
        toolNames: ["agent.query_objects", "agent.call_function", "agent.apply_action", "agent.update_application_variable"],
        toolBindings: [
          {
            toolName: "agent.query_objects",
            config: {
              objectTypeIds: ["Sales"],
              objectProjectId: PROJECT_ID,
              objectResourceId: "sales-dataset-resource",
              objectResourceType: "dataset"
            }
          },
          {
            toolName: "agent.call_function",
            config: {
              functionId: "logic.order-summary",
              functionResourceId: "logic-resource-one",
              functionResourceType: "runtime-logic"
            }
          },
          { toolName: "agent.apply_action", config: { actionTypeId: "action.update-order", objectTypeId: "Order" } },
          { toolName: "agent.update_application_variable", config: { variableId: "agent-var-order", name: "Selected order" } }
        ]
      }),
      "summarize order",
      undefined,
      service
    );

    const queryInput = calls.find((call) => call.toolName === "agent.query_objects")?.input as Record<string, unknown>;
    const functionInput = calls.find((call) => call.toolName === "agent.call_function")?.input as Record<string, unknown>;
    const actionInput = calls.find((call) => call.toolName === "agent.apply_action")?.input as Record<string, unknown>;
    const variableInput = calls.find((call) => call.toolName === "agent.update_application_variable")?.input as Record<string, unknown>;

    assert.equal(queryInput.projectId, PROJECT_ID);
    assert.equal(queryInput.resourceId, RESOURCE_ID);
    assert.equal(queryInput.resourceType, RESOURCE_TYPE);
    assert.equal(queryInput.objectTypeId, "Sales");
    assert.equal(queryInput.objectProjectId, PROJECT_ID);
    assert.equal(queryInput.objectResourceId, "sales-dataset-resource");
    assert.equal(queryInput.dataResourceId, "sales-dataset-resource");
    assert.equal(queryInput.datasetResourceId, "sales-dataset-resource");
    assert.equal(queryInput.objectResourceType, "dataset");
    assert.equal(functionInput.functionId, "logic.order-summary");
    assert.equal(functionInput.projectId, PROJECT_ID);
    assert.equal(functionInput.resourceId, RESOURCE_ID);
    assert.equal(functionInput.resourceType, RESOURCE_TYPE);
    assert.deepEqual(functionInput.projectBinding, {
      projectId: PROJECT_ID,
      resourceId: RESOURCE_ID,
      resourceType: RESOURCE_TYPE
    });
    assert.equal(functionInput.functionResourceId, "logic-resource-one");
    assert.equal(functionInput.logicResourceId, "logic-resource-one");
    assert.equal(functionInput.functionResourceType, "runtime-logic");
    assert.equal(actionInput.actionTypeId, "action.update-order");
    assert.equal(actionInput.objectTypeId, "Order");
    assert.equal(variableInput.variableId, "agent-var-order");
    assert.equal(variableInput.name, "Selected order");
  });

it("does not let model tool arguments override the trusted agent resource scope", () => {
    const input = agentToolRunInput(
      agentDraft(),
      "summarize order",
      undefined,
      "agent_studio_run",
      { toolName: "agent.query_objects" },
      {
        projectId: "other-project",
        resourceId: "other-resource",
        resourceType: "runtime-workshop",
        projectBinding: {
          projectId: "other-project",
          resourceId: "other-resource",
          resourceType: "runtime-workshop"
        },
        query: "override"
      }
    );

    assert.equal(input.projectId, PROJECT_ID);
    assert.equal(input.resourceId, RESOURCE_ID);
    assert.equal(input.resourceType, RESOURCE_TYPE);
    assert.deepEqual(input.projectBinding, {
      projectId: PROJECT_ID,
      resourceId: RESOURCE_ID,
      resourceType: RESOURCE_TYPE
    });
    assert.equal(input.query, "override");
  });

it("does not inject the full user request into structured object query arguments", () => {
    const input = agentToolRunInput(
      agentDraft(),
      "请先查 PortCall，再用 SQL 排序并总结最近到港情况",
      undefined,
      "agent_studio_run",
      {
        toolName: "agent.query_objects",
        config: {
          objectTypeIds: ["PortCall", "Vessel"]
        }
      },
      {
        objectTypeId: "PortCall",
        searchText: "JOLLY ROVER"
      }
    );

    assert.equal(input.objectTypeId, "PortCall");
    assert.equal(input.searchText, "JOLLY ROVER");
    assert.equal(input.query, undefined);
    assert.equal(input.message, undefined);
  });

it("preserves explicit model Logic variables while keeping runtime application variables authoritative", () => {
    const input = agentToolRunInput(
      agentDraft(),
      "answer policy question",
      { audienceRole: "staff", trustedRuntimeValue: "runtime" },
      "agent_studio_run",
      { toolName: "agent.call_function" },
      {
        variables: {
          audienceRole: "model-override",
          retrievedPolicyClauses: "bound evidence"
        }
      }
    );

    assert.deepEqual(input.variables, {
      audienceRole: "staff",
      retrievedPolicyClauses: "bound evidence",
      trustedRuntimeValue: "runtime"
    });
  });

it("lets project resource file reads target visible upload resources", () => {
    const input = agentToolRunInput(
      agentDraft(),
      "read invoice",
      undefined,
      "agent_studio_run",
      { toolName: "agent.read_resource_file" },
      {
        projectId: "official-demo-project",
        resourceId: "official-demo-project-upload-files-47caee1b",
        resourceType: "upload-files",
        fileId: "file-invoice-xlsx-fe5768e7"
      }
    );

    assert.equal(input.projectId, "official-demo-project");
    assert.equal(input.resourceId, "official-demo-project-upload-files-47caee1b");
    assert.equal(input.resourceType, "upload-files");
    assert.equal(input.fileId, "file-invoice-xlsx-fe5768e7");
    assert.deepEqual(input.projectBinding, {
      projectId: PROJECT_ID,
      resourceId: RESOURCE_ID,
      resourceType: RESOURCE_TYPE
    });
  });

it("passes configured long-turn memory scope into Agent Studio tool inputs", async () => {
    const { service, calls } = fakeToolService([
      toolDescriptor("agent.search_long_turn_memory", "read")
    ]);

    await runBoundAgentTools(
      agentDraft({
        toolNames: ["agent.search_long_turn_memory"],
        toolBindings: [{
          toolName: "agent.search_long_turn_memory",
          config: {
            datasetId: "video-frame-groups",
            indexId: "platform_long_turn_memory",
            organizationId: "platform",
            spaceId: "platform-default",
            limit: 7
          }
        }]
      }),
      "find the saved agent testing frames",
      undefined,
      service
    );

    const input = calls[0]?.input as Record<string, unknown>;
    assert.equal(input.projectId, PROJECT_ID);
    assert.equal(input.resourceId, RESOURCE_ID);
    assert.equal(input.resourceType, RESOURCE_TYPE);
    assert.equal(input.query, "find the saved agent testing frames");
    assert.equal(input.datasetId, "video-frame-groups");
    assert.equal(input.memoryDatasetId, "video-frame-groups");
    assert.equal(input.indexId, "platform_long_turn_memory");
    assert.equal(input.memoryIndexId, "platform_long_turn_memory");
    assert.equal(input.organizationId, "platform");
    assert.equal(input.spaceId, "platform-default");
    assert.equal(input.limit, 7);
  });

it("does not let model tool arguments override configured long-turn memory scope", () => {
    const input = agentToolRunInput(
      agentDraft({
        toolNames: ["agent.search_long_turn_memory"],
        toolBindings: [{
          toolName: "agent.search_long_turn_memory",
          config: {
            datasetId: "video-frame-groups",
            indexId: "platform_long_turn_memory",
            limit: 5
          }
        }]
      }),
      "use tutorial memory",
      undefined,
      "agent_studio_run",
      {
        toolName: "agent.search_long_turn_memory",
        config: {
          datasetId: "video-frame-groups",
          indexId: "platform_long_turn_memory",
          limit: 5
        }
      },
      {
        datasetId: "untrusted-dataset",
        indexId: "untrusted-index",
        limit: 2,
        query: "override query"
      }
    );

    assert.equal(input.query, "override query");
    assert.equal(input.datasetId, "video-frame-groups");
    assert.equal(input.memoryDatasetId, "video-frame-groups");
    assert.equal(input.indexId, "platform_long_turn_memory");
    assert.equal(input.memoryIndexId, "platform_long_turn_memory");
    assert.equal(input.limit, 5);
  });

it("passes application variable object context into Agent Studio tool inputs", async () => {
    const { service, calls } = fakeToolService([
      toolDescriptor("agent.query_objects", "read")
    ]);

    await runBoundAgentTools(
      agentDraft({
        toolNames: ["agent.query_objects"],
        variables: [
          {
            variableId: "agent-var-sales",
            kind: "objectSet",
            name: "Selected sales",
            objectTypeId: "Sales",
            savedObjectSetId: "set-sales",
            llmVisible: true,
            accessMode: "READ_ONLY"
          }
        ]
      }),
      "summarize selected sales",
      undefined,
      service
    );

    const input = calls[0]?.input as Record<string, unknown>;
    assert.deepEqual(input.applicationVariables, [
      {
        variableId: "agent-var-sales",
        kind: "objectSet",
        name: "Selected sales",
        llmVisible: true,
        accessMode: "READ_ONLY",
        objectTypeId: "Sales",
        savedObjectSetId: "set-sales"
      }
    ]);
  });

it("passes previous tool results to later Agent Studio command tools", async () => {
    const { service, calls } = fakeToolService([
      toolDescriptor("agent.query_objects", "read"),
      toolDescriptor("agent.commands", "read")
    ]);

    await runBoundAgentTools(
      agentDraft({ toolNames: ["agent.query_objects", "agent.commands"] }),
      "chart sales",
      undefined,
      service
    );

    const commandInput = calls.find((call) => call.toolName === "agent.commands")?.input as {
      previousToolCalls?: Array<{ name?: string; resultPreview?: unknown }>;
    };
    assert.equal(commandInput.previousToolCalls?.[0]?.name, "agent.query_objects");
    assert.deepEqual(commandInput.previousToolCalls?.[0]?.resultPreview, { ok: true });
  });
});
