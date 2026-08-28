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

describe("platform agent budgets and dynamic scope", () => {
it("records provider token usage from model tool-loop turns", async () => {
    const { service } = fakeToolService([
      toolDescriptor("agent.query_objects", "read")
    ]);
    let modelCalls = 0;

    const execution = await runAgentWithToolRuntime(
      agentDraft({
        status: "published",
        toolNames: ["agent.query_objects"]
      }),
      "query with usage",
      undefined,
      {
        input: "query with usage",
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
        modelPricing: {
          "registered-chat-model": {
            currency: "USD",
            inputUsdPerMillionTokens: 2,
            outputUsdPerMillionTokens: 10
          }
        },
        chatFactory: () => ({
          async completeWithTools(messages) {
            modelCalls += 1;
            const hasToolResult = messages.some((message) => message.role === "tool");
            if (hasToolResult) {
              return {
                content: "Final answer with usage.",
                finishReason: "stop",
                toolCalls: [],
                usage: {
                  inputTokens: 11,
                  outputTokens: 7,
                  totalTokens: 18
                }
              };
            }
            return {
              content: "",
              finishReason: "tool_calls",
              toolCalls: [{
                id: "tool-call-one",
                name: "agent_query_objects",
                arguments: { query: "usage query" }
              }],
              usage: {
                inputTokens: 13,
                outputTokens: 5,
                totalTokens: 18
              }
            };
          }
        })
      },
      { namespace: "platform-agent-runtime-test" },
      undefined,
      service,
      undefined
    );

    assert.equal(modelCalls, 2);
    assert.equal(execution.providerCalls, 2);
    assert.deepEqual(execution.usage, {
      inputTokens: 24,
      outputTokens: 12,
      totalTokens: 36
    });
    assert.deepEqual(execution.cost, {
      estimatedUsd: 0.000168,
      inputUsd: 0.000048,
      outputUsd: 0.00012,
      currency: "USD",
      pricingUnit: "per_million_tokens"
    });
    assert.equal(execution.trace.find((event) => event.type === "model_answer")?.metadata?.providerCalls, 2);
    assert.deepEqual(execution.trace.find((event) => event.type === "model_answer")?.metadata?.usage, execution.usage);
    assert.deepEqual(execution.trace.find((event) => event.type === "model_answer")?.metadata?.cost, execution.cost);
  });

it("fails when provider token usage exceeds explicit runtime token budgets", async () => {
    const { service } = fakeToolService([
      toolDescriptor("agent.query_objects", "read")
    ]);

    await assert.rejects(
      () => runAgentWithToolRuntime(
        agentDraft({
          status: "published",
          toolNames: ["agent.query_objects"]
        }),
        "query with too many tokens",
        undefined,
        {
          input: "query with too many tokens",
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
            maxToolCalls: 1,
            maxTotalTokens: 10
          }
        },
        {
          runtimeId: "platform-agent-runtime-test",
          appRoot: process.cwd(),
          chatFactory: () => ({
            async completeWithTools() {
              return {
                content: "Should exceed budget.",
                finishReason: "stop",
                toolCalls: [],
                usage: {
                  inputTokens: 9,
                  outputTokens: 5,
                  totalTokens: 14
                }
              };
            }
          })
        },
        { namespace: "platform-agent-runtime-test" },
        undefined,
        service,
        undefined
      ),
      /total token budget exceeded/
    );
  });

it("fails when estimated provider cost exceeds explicit runtime cost budgets", async () => {
    const { service } = fakeToolService([
      toolDescriptor("agent.query_objects", "read")
    ]);

    await assert.rejects(
      () => runAgentWithToolRuntime(
        agentDraft({
          status: "published",
          toolNames: ["agent.query_objects"]
        }),
        "query with too much estimated cost",
        undefined,
        {
          input: "query with too much estimated cost",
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
            maxToolCalls: 1,
            maxEstimatedCostUsd: 0.0001
          }
        },
        {
          runtimeId: "platform-agent-runtime-test",
          appRoot: process.cwd(),
          modelPricing: {
            "registered-chat-model": {
              currency: "USD",
              inputUsdPerMillionTokens: 2,
              outputUsdPerMillionTokens: 10
            }
          },
          chatFactory: () => ({
            async completeWithTools() {
              return {
                content: "Should exceed estimated cost budget.",
                finishReason: "stop",
                toolCalls: [],
                usage: {
                  inputTokens: 24,
                  outputTokens: 12,
                  totalTokens: 36
                }
              };
            }
          })
        },
        { namespace: "platform-agent-runtime-test" },
        undefined,
        service,
        undefined
      ),
      /estimated cost budget exceeded/
    );
  });

it("fails when shared provider estimated cost windows are exhausted", async () => {
    const { service } = fakeToolService([
      toolDescriptor("agent.query_objects", "read")
    ]);

    await assert.rejects(
      () => runAgentWithToolRuntime(
        agentDraft({
          status: "published",
          toolNames: ["agent.query_objects"]
        }),
        "query with shared cost window",
        undefined,
        {
          input: "query with shared cost window",
          actor: "tester",
          ...TEST_PROVIDER_TENANT,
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
          modelPricing: {
            "registered-chat-model": {
              currency: "USD",
              inputUsdPerMillionTokens: 2,
              outputUsdPerMillionTokens: 10
            }
          },
          modelRateLimits: {
            "registered-chat-model": {
              estimatedCostUsdPerHour: 0.0001
            }
          },
          providerUsageLedger: createInMemoryPlatformAgentProviderUsageLedger(),
          chatFactory: () => ({
            async completeWithTools() {
              return {
                content: "Should exceed shared estimated cost budget.",
                finishReason: "stop",
                toolCalls: [],
                usage: {
                  inputTokens: 24,
                  outputTokens: 12,
                  totalTokens: 36
                }
              };
            }
          })
        },
        { namespace: "platform-agent-runtime-test" },
        undefined,
        service,
        undefined
      ),
      /estimated cost budget exceeded/
    );
  });

it("fails when shared provider daily estimated cost windows are exhausted", async () => {
    const { service } = fakeToolService([
      toolDescriptor("agent.query_objects", "read")
    ]);

    await assert.rejects(
      () => runAgentWithToolRuntime(
        agentDraft({
          status: "published",
          toolNames: ["agent.query_objects"]
        }),
        "query with shared daily cost window",
        undefined,
        {
          input: "query with shared daily cost window",
          actor: "tester",
          ...TEST_PROVIDER_TENANT,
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
          modelPricing: {
            "registered-chat-model": {
              currency: "USD",
              inputUsdPerMillionTokens: 2,
              outputUsdPerMillionTokens: 10
            }
          },
          modelRateLimits: {
            "registered-chat-model": {
              estimatedCostUsdPerDay: 0.0001
            }
          },
          providerUsageLedger: createInMemoryPlatformAgentProviderUsageLedger(),
          chatFactory: () => ({
            async completeWithTools() {
              return {
                content: "Should exceed shared daily estimated cost budget.",
                finishReason: "stop",
                toolCalls: [],
                usage: {
                  inputTokens: 24,
                  outputTokens: 12,
                  totalTokens: 36
                }
              };
            }
          })
        },
        { namespace: "platform-agent-runtime-test" },
        undefined,
        service,
        undefined
      ),
      /estimated cost budget exceeded/
    );
  });

it("passes actor user and team scope into shared provider usage ledgers", async () => {
    const observedScopes: PlatformAgentProviderUsageScope[] = [];

    await runAgentWithToolRuntime(
      agentDraft({
        status: "published",
        toolNames: []
      }),
      "answer with scoped provider usage",
      undefined,
      {
        input: "answer with scoped provider usage",
        actor: "scoped-user",
        ...TEST_PROVIDER_TENANT,
        credentialActor: {
          userId: "user-alice",
          username: "alice",
          organizationId: "org-acme",
          teamId: "team-blue"
        },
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
          maxModelTurns: 1
        }
      },
      {
        runtimeId: "platform-agent-runtime-test",
        appRoot: process.cwd(),
        modelPricing: {
          "registered-chat-model": {
            currency: "USD",
            inputUsdPerMillionTokens: 2,
            outputUsdPerMillionTokens: 10
          }
        },
        modelRateLimits: {
          "registered-chat-model": {
            userEstimatedCostUsdPerDay: 1,
            teamEstimatedCostUsdPerDay: 2
          }
        },
        providerUsageLedger: {
          async reserveProviderCall(scope) {
            observedScopes.push(scope);
            return { allowed: true };
          },
          async recordProviderUsage(scope) {
            observedScopes.push(scope);
            return { allowed: true };
          }
        },
        chatFactory: () => ({
          async completeWithTools() {
            return {
              content: "Scoped usage recorded.",
              finishReason: "stop",
              toolCalls: [],
              usage: {
                inputTokens: 12,
                outputTokens: 6,
                totalTokens: 18
              }
            };
          }
        })
      },
      { namespace: "platform-agent-runtime-test" },
      undefined,
      undefined,
      undefined
    );

    assert.equal(observedScopes.length, 2);
    assert.deepEqual(observedScopes.map((scope) => ({
      organizationId: scope.organizationId,
      spaceId: scope.spaceId,
      userId: scope.userId,
      teamId: scope.teamId,
      projectId: scope.projectId,
      resourceId: scope.resourceId
    })), [
      {
        ...TEST_PROVIDER_TENANT,
        userId: "user-alice",
        teamId: "team-blue",
        projectId: PROJECT_ID,
        resourceId: RESOURCE_ID
      },
      {
        ...TEST_PROVIDER_TENANT,
        userId: "user-alice",
        teamId: "team-blue",
        projectId: PROJECT_ID,
        resourceId: RESOURCE_ID
      }
    ]);
  });

it("applies service-level runtime budget defaults before model execution", async () => {
    const execution = await runAgentWithToolRuntime(
      agentDraft({
        status: "published",
        toolNames: []
      }),
      "answer with default policy budget",
      undefined,
      {
        input: "answer with default policy budget",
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
        runtimeBudgetPolicy: {
          defaultBudget: {
            maxProviderCalls: 2,
            maxToolCalls: 3,
            maxEstimatedCostUsd: 0.25
          }
        },
        chatFactory: () => ({
          async completeWithTools() {
            return {
              content: "Default policy budget applied.",
              finishReason: "stop",
              toolCalls: [],
              usage: {
                inputTokens: 1,
                outputTokens: 1,
                totalTokens: 2
              }
            };
          }
        })
      },
      { namespace: "platform-agent-runtime-test" },
      undefined,
      undefined,
      undefined
    );

    const runtimeBudget = execution.trace[0]?.metadata?.runtimeBudget as {
      maxProviderCalls?: number;
      maxToolCalls?: number;
      maxEstimatedCostUsd?: number;
    } | undefined;
    assert.equal(runtimeBudget?.maxProviderCalls, 2);
    assert.equal(runtimeBudget?.maxToolCalls, 3);
    assert.equal(runtimeBudget?.maxEstimatedCostUsd, 0.25);
  });

it("clamps requested runtime budgets to service-level maximums", async () => {
    const { service } = fakeToolService([
      toolDescriptor("agent.query_objects", "read")
    ]);
    let callCount = 0;

    await assert.rejects(
      () => runAgentWithToolRuntime(
        agentDraft({
          status: "published",
          toolNames: ["agent.query_objects"]
        }),
        "query with central maximum budget",
        undefined,
        {
          input: "query with central maximum budget",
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
            maxProviderCalls: 5,
            maxModelTurns: 3,
            maxToolCalls: 3
          }
        },
        {
          runtimeId: "platform-agent-runtime-test",
          appRoot: process.cwd(),
          runtimeBudgetPolicy: {
            maximumBudget: {
              maxProviderCalls: 1
            }
          },
          chatFactory: () => ({
            async completeWithTools() {
              callCount += 1;
              return callCount === 1
                ? {
                    content: "",
                    finishReason: "tool_calls",
                    toolCalls: [{
                      id: "central-budget-tool-call",
                      name: "agent.query_objects",
                      arguments: { query: "central budget" }
                    }],
                    usage: {
                      inputTokens: 1,
                      outputTokens: 1,
                      totalTokens: 2
                    }
                  }
                : {
                    content: "Should not get a second provider call.",
                    finishReason: "stop",
                    toolCalls: [],
                    usage: {
                      inputTokens: 1,
                      outputTokens: 1,
                      totalTokens: 2
                    }
                  };
            }
          })
        },
        { namespace: "platform-agent-runtime-test" },
        undefined,
        service,
        undefined
      ),
      /provider call budget exceeded/
    );
  });

it("fails when organization provider estimated cost windows are exhausted", async () => {
    const { service } = fakeToolService([
      toolDescriptor("agent.query_objects", "read")
    ]);

    await assert.rejects(
      () => runAgentWithToolRuntime(
        agentDraft({
          status: "published",
          toolNames: ["agent.query_objects"]
        }),
        "query with organization cost window",
        undefined,
        {
          input: "query with organization cost window",
          actor: "tester",
          ...TEST_PROVIDER_TENANT,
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
          modelPricing: {
            "registered-chat-model": {
              currency: "USD",
              inputUsdPerMillionTokens: 2,
              outputUsdPerMillionTokens: 10
            }
          },
          modelRateLimits: {
            "registered-chat-model": {
              organizationEstimatedCostUsdPerDay: 0.0001
            }
          },
          providerUsageLedger: createInMemoryPlatformAgentProviderUsageLedger(),
          chatFactory: () => ({
            async completeWithTools() {
              return {
                content: "Should exceed organization estimated cost budget.",
                finishReason: "stop",
                toolCalls: [],
                usage: {
                  inputTokens: 24,
                  outputTokens: 12,
                  totalTokens: 36
                }
              };
            }
          })
        },
        { namespace: "platform-agent-runtime-test" },
        undefined,
        service,
        undefined
      ),
      /estimated cost budget exceeded/
    );
  });

it("fails before an extra model request when provider request rate limit is exhausted", async () => {
    const { service } = fakeToolService([
      toolDescriptor("agent.query_objects", "read")
    ]);
    let modelCalls = 0;

    await assert.rejects(
      () => runAgentWithToolRuntime(
        agentDraft({
          status: "published",
          toolNames: ["agent.query_objects"]
        }),
        "query with provider request rate limit",
        undefined,
        {
          input: "query with provider request rate limit",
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
            maxProviderCalls: 5,
            maxToolCalls: 1
          }
        },
        {
          runtimeId: "platform-agent-runtime-test",
          appRoot: process.cwd(),
          modelRateLimits: {
            "registered-chat-model": {
              requestsPerMinute: 1
            }
          },
          chatFactory: () => ({
            async completeWithTools() {
              modelCalls += 1;
              return {
                content: "",
                finishReason: "tool_calls",
                toolCalls: [{
                  id: "tool-call-one",
                  name: "agent_query_objects",
                  arguments: { query: "rate limited request query" }
                }]
              };
            }
          })
        },
        { namespace: "platform-agent-runtime-test" },
        undefined,
        service,
        undefined
      ),
      /provider requests per minute rate limit exceeded/
    );

    assert.equal(modelCalls, 1);
  });

it("fails when provider token rate limit is exceeded by reported usage", async () => {
    const { service } = fakeToolService([
      toolDescriptor("agent.query_objects", "read")
    ]);

    await assert.rejects(
      () => runAgentWithToolRuntime(
        agentDraft({
          status: "published",
          toolNames: ["agent.query_objects"]
        }),
        "query with provider token rate limit",
        undefined,
        {
          input: "query with provider token rate limit",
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
          modelRateLimits: {
            "registered-chat-model": {
              tokensPerMinute: 10
            }
          },
          chatFactory: () => ({
            async completeWithTools() {
              return {
                content: "Should exceed token rate limit.",
                finishReason: "stop",
                toolCalls: [],
                usage: {
                  inputTokens: 9,
                  outputTokens: 5,
                  totalTokens: 14
                }
              };
            }
          })
        },
        { namespace: "platform-agent-runtime-test" },
        undefined,
        service,
        undefined
      ),
      /provider tokens per minute rate limit exceeded/
    );
  });

it("fails before an extra model request when provider call budget is exhausted", async () => {
    const { service } = fakeToolService([
      toolDescriptor("agent.query_objects", "read")
    ]);
    let modelCalls = 0;

    await assert.rejects(
      () => runAgentWithToolRuntime(
        agentDraft({
          status: "published",
          toolNames: ["agent.query_objects"]
        }),
        "query with one provider call",
        undefined,
        {
          input: "query with one provider call",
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
            maxProviderCalls: 1,
            maxToolCalls: 1
          }
        },
        {
          runtimeId: "platform-agent-runtime-test",
          appRoot: process.cwd(),
          chatFactory: () => ({
            async completeWithTools() {
              modelCalls += 1;
              return {
                content: "",
                finishReason: "tool_calls",
                toolCalls: [{
                  id: "tool-call-one",
                  name: "agent_query_objects",
                  arguments: { query: "budgeted provider call query" }
                }]
              };
            }
          })
        },
        { namespace: "platform-agent-runtime-test" },
        undefined,
        service,
        undefined
      ),
      /provider call budget exceeded/
    );

    assert.equal(modelCalls, 1);
  });

it("rejects model-selected query object types outside the dynamic allowlist before tool execution", async () => {
    const { service, calls } = fakeToolService([
      toolDescriptor("agent.query_objects", "read")
    ]);

    const execution = await runAgentWithToolRuntime(
      agentDraft({
        status: "published",
        toolNames: ["agent.query_objects"],
        toolBindings: [{
          toolName: "agent.query_objects",
          config: {
            allowedObjectTypeIds: ["Order"]
          }
        }]
      }),
      "query invoices",
      undefined,
      {
        input: "query invoices",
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
          async completeWithTools(messages, options) {
            const hasToolResult = messages.some((message) => message.role === "tool");
            if (options?.toolChoice === "none" || hasToolResult) {
              return {
                content: "Final answer after rejected tool call.",
                finishReason: "stop",
                toolCalls: []
              };
            }
            return {
              content: "",
              finishReason: "tool_calls",
              toolCalls: [{
                id: "tool-call-invoice",
                name: "agent_query_objects",
                arguments: {
                  query: "find invoices",
                  objectTypeId: "Invoice"
                }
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

    assert.equal(calls.length, 0);
    assert.equal(execution.toolCalls.length, 1);
    assert.equal(execution.toolCalls[0]?.ok, false);
    assert.match(execution.toolCalls[0]?.error ?? "", /outside allowedObjectTypeIds/);
    assert.equal(execution.trace.some((event) =>
      event.type === "tool_result" &&
      event.status === "failed" &&
      event.error?.includes("outside allowedObjectTypeIds")
    ), true);
  });

it("passes model-selected query object types inside the dynamic allowlist into tool execution", async () => {
    const { service, calls } = fakeToolService([
      toolDescriptor("agent.query_objects", "read")
    ]);

    const execution = await runAgentWithToolRuntime(
      agentDraft({
        status: "published",
        toolNames: ["agent.query_objects"],
        toolBindings: [{
          toolName: "agent.query_objects",
          config: {
            allowedObjectTypeIds: ["Order", "Invoice"]
          }
        }]
      }),
      "query invoices",
      undefined,
      {
        input: "query invoices",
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
          async completeWithTools(messages, _options) {
            const hasToolResult = messages.some((message) => message.role === "tool");
            if (hasToolResult) {
              return {
                content: "Final answer after invoice query.",
                finishReason: "stop",
                toolCalls: []
              };
            }
            return {
              content: "",
              finishReason: "tool_calls",
              toolCalls: [{
                id: "tool-call-invoice",
                name: "agent_query_objects",
                arguments: {
                  query: "find invoices",
                  objectTypeId: "Invoice"
                }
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

    assert.equal(execution.toolCalls.length, 1);
    assert.equal(execution.toolCalls[0]?.ok, true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0]?.toolName, "agent.query_objects");
    const input = calls[0]?.input as Record<string, unknown>;
    assert.equal(input.objectTypeId, "Invoice");
    assert.deepEqual(input.allowedObjectTypeIds, ["Order", "Invoice"]);
  });

it("narrows model-visible platform context tool scope to the current project", () => {
    const descriptor = toolDescriptor("agent.search_platform_context", "read");
    descriptor.inputSchema = {
      type: "object",
      properties: {
        query: { type: "string" },
        scope: {
          type: "string",
          enum: ["current_project", "account", "cross_project"]
        }
      }
    };
    const { service } = fakeToolService([descriptor]);
    const { definitions } = toolDefinitionsForBindings([{
      toolName: "agent.search_platform_context",
      mode: "native"
    }], service);
    const parameters = definitions[0]?.function.parameters as {
      properties?: {
        scope?: {
          enum?: string[];
          description?: string;
        };
      };
    };
    assert.deepEqual(parameters.properties?.scope?.enum, ["current_project"]);
    assert.match(parameters.properties?.scope?.description ?? "", /Current project only/);
  });

it("stages model-visible platform tools across discovery turns", () => {
    const toolNames = [
      "agent.search_platform_context",
      "agent.search_long_turn_memory",
      "agent.list_project_resources",
      "agent.read_resource_file",
      PLATFORM_AGENT_INSPECT_EXCEL_TOOL_NAME,
      PLATFORM_AGENT_INSPECT_PDF_TOOL_NAME,
      "agent.list_logic_functions",
      "agent.list_sql_studio",
      "agent.list_object_providers",
      "agent.query_objects",
      "agent.call_function"
    ];
    const { service } = fakeToolService(toolNames.map((toolName) => toolDescriptor(toolName, "read")));
    const { definitions, providerNameToToolName } = toolDefinitionsForBindings(
      toolNames.map((toolName) => ({ toolName })),
      service
    );
    const visibleToolNames = (previousToolCalls: AgentToolCallPreview[]) =>
      stagedToolDefinitionsForModel(definitions, providerNameToToolName, previousToolCalls)
        .map((definition) => providerNameToToolName.get(definition.function.name) ?? definition.function.name);

    assert.deepEqual(
      definitions.map((definition) => providerNameToToolName.get(definition.function.name) ?? definition.function.name),
      toolNames
    );
    assert.deepEqual(visibleToolNames([]), [
      "agent.search_platform_context",
      "agent.search_long_turn_memory",
      "agent.list_project_resources",
      PLATFORM_AGENT_INSPECT_EXCEL_TOOL_NAME,
      PLATFORM_AGENT_INSPECT_PDF_TOOL_NAME,
      "agent.list_logic_functions"
    ]);
    assert.deepEqual(visibleToolNames([{ name: "agent.list_project_resources", permission: "read", ok: true, resultSummary: "listed" }]), [
      "agent.search_platform_context",
      "agent.search_long_turn_memory",
      "agent.list_project_resources",
      "agent.read_resource_file",
      PLATFORM_AGENT_INSPECT_EXCEL_TOOL_NAME,
      PLATFORM_AGENT_INSPECT_PDF_TOOL_NAME,
      "agent.list_logic_functions"
    ]);
    assert.deepEqual(visibleToolNames([{ name: "agent.search_platform_context", permission: "read", ok: true, resultSummary: "searched" }]), [
      "agent.search_platform_context",
      "agent.search_long_turn_memory",
      "agent.list_project_resources",
      PLATFORM_AGENT_INSPECT_EXCEL_TOOL_NAME,
      PLATFORM_AGENT_INSPECT_PDF_TOOL_NAME,
      "agent.list_logic_functions",
      "agent.list_sql_studio",
      "agent.list_object_providers"
    ]);
    assert.deepEqual(visibleToolNames([{ name: "agent.list_logic_functions", permission: "read", ok: true, resultSummary: "listed" }]), [
      "agent.search_platform_context",
      "agent.search_long_turn_memory",
      "agent.list_project_resources",
      PLATFORM_AGENT_INSPECT_EXCEL_TOOL_NAME,
      PLATFORM_AGENT_INSPECT_PDF_TOOL_NAME,
      "agent.list_logic_functions",
      "agent.call_function"
    ]);
    assert.deepEqual(visibleToolNames([
      { name: "agent.search_platform_context", permission: "read", ok: true, resultSummary: "searched" },
      { name: "agent.list_object_providers", permission: "read", ok: true, resultSummary: "listed" }
    ]).includes("agent.query_objects"), true);
  });

it("keeps a configured detail tool reachable when its discovery tool is absent", () => {
    const toolNames = [
      "agent.list_project_resources",
      "agent.list_logic_functions",
      "agent.call_function",
      "agent.query_objects"
    ];
    const { service } = fakeToolService(toolNames.map((toolName) => toolDescriptor(toolName, "read")));
    const { definitions, providerNameToToolName } = toolDefinitionsForBindings(
      toolNames.map((toolName) => ({ toolName })),
      service
    );

    const visibleToolNames = stagedToolDefinitionsForModel(definitions, providerNameToToolName, [])
      .map((definition) => providerNameToToolName.get(definition.function.name) ?? definition.function.name);

  assert.deepEqual(visibleToolNames, [
      "agent.list_project_resources",
      "agent.list_logic_functions",
      "agent.query_objects"
  ]);
});

it("removes a successful bound Logic function from later model turns", () => {
  const toolNames = ["agent.call_function"];
  const { service } = fakeToolService(toolNames.map((toolName) => toolDescriptor(toolName, "read")));
  const bindings = [{ toolName: "agent.call_function", config: { functionId: "logic.bound" } }];
  const { definitions, providerNameToToolName, bindingByToolName } = toolDefinitionsForBindings(bindings, service);

  const visible = stagedToolDefinitionsForModel(definitions, providerNameToToolName, [{
    name: "agent.call_function",
    permission: "read",
    ok: true,
    resultSummary: "Previewed the bound Logic function."
  }], bindingByToolName);

  assert.deepEqual(visible, []);
});

it("hides function discovery arguments when a Logic function is already bound", () => {
  const { service } = fakeToolService([toolDescriptor("agent.call_function", "read")]);
  const { definitions } = toolDefinitionsForBindings([{
    toolName: "agent.call_function",
    config: { functionId: "logic.bound" }
  }], service);
  const parameters = definitions[0]?.function.parameters as { properties?: Record<string, unknown> };

  assert.deepEqual(Object.keys(parameters.properties ?? {}), ["variables"]);
});

it("uses a bound model input schema for a configured Logic function", () => {
  const { service } = fakeToolService([toolDescriptor("agent.call_function", "read")]);
  const modelInputSchema = {
    type: "object",
    required: ["variables"],
    properties: {
      variables: {
        type: "object",
        required: ["basespeedknots"],
        properties: { basespeedknots: { type: "number" } }
      }
    }
  };
  const { definitions } = toolDefinitionsForBindings([{
    toolName: "agent.call_function",
    config: { modelInputSchema }
  }], service);

  assert.deepEqual(definitions[0]?.function.parameters, modelInputSchema);
});
});
