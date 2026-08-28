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

export const PROJECT_ID = "demo-manufacturing-ops";

export const RESOURCE_ID = "resource-agent-1";

export const RESOURCE_TYPE = "runtime-agent";

export const TEST_PROVIDER_TENANT = {
  organizationId: "org-agent-runtime-test",
  spaceId: "space-agent-runtime-test"
} as const;

export function verifiedAgentObjectAccess(): PlatformObjectSetAccessRequest {
  return {
    ...TEST_PROVIDER_TENANT,
    projectId: PROJECT_ID,
    mode: "read",
    principal: {
      id: "tester",
      roles: ["operations"],
      groups: ["group-sales-readers"],
      permissions: ["ontology:objects:read"],
      source: "verified_session"
    }
  };
}

export function agentDraft(overrides: Partial<PlatformAgentDraftRecord> = {}): PlatformAgentDraftRecord {
  const timestamp = "2026-05-24T00:00:00.000Z";
  const base: PlatformAgentDraftRecord = {
    agentId: "agent-1",
    name: "Agent 1",
    description: "Test agent",
    agentType: "standard",
    status: "draft",
    projectId: PROJECT_ID,
    resourceId: RESOURCE_ID,
    resourceType: RESOURCE_TYPE,
    projectBinding: {
      projectId: PROJECT_ID,
      resourceId: RESOURCE_ID,
      resourceType: RESOURCE_TYPE
    },
    locationPath: "/Foundry Platform/Agents",
    createdAt: timestamp,
    updatedAt: timestamp,
    createdBy: "tester",
    updatedBy: "tester",
    version: 1,
    model: "registered-chat-model",
    temperature: 0,
    instructions: "Use configured runtime context only.",
    variables: [],
    toolNames: [],
    objectSetIds: [],
    governance: {
      citationsRequired: true,
      approvalRequiredForWrites: true,
      feedbackEnabled: true
    }
  };
  return { ...base, ...overrides };
}

export function toolDescriptor(name: string, permission: "read" | "write"): RegisteredToolDescriptor {
  return {
    name,
    description: `${name} test tool`,
    permission,
    category: "agent-studio",
    toolboxId: "agent-studio",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string" }
      }
    },
    outputHint: "Test output"
  };
}

export function testStableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(testStableJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => `${JSON.stringify(key)}:${testStableJson(entry)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

export function testCheckpointHash(value: unknown): string {
  return createHash("sha256").update(testStableJson(value)).digest("hex");
}

export function fakeToolService(descriptors: RegisteredToolDescriptor[]): {
  service: PlatformToolService;
  calls: Array<{ toolName: string; input: unknown }>;
} {
  const byName = new Map(descriptors.map((descriptor) => [descriptor.name, descriptor]));
  const toolbox: ToolboxDescriptor = {
    id: "agent-studio",
    title: "Agent Studio",
    summary: "Agent Studio test tools",
    permission: "read",
    categories: ["agent-studio"],
    toolCount: descriptors.length,
    toolNames: descriptors.map((descriptor) => descriptor.name),
    keywords: []
  };
  const calls: Array<{ toolName: string; input: unknown }> = [];

  const service: PlatformToolService = {
    listToolboxes(): ToolboxDescriptor[] {
      return [toolbox];
    },
    listByToolbox(toolboxId: string): PlatformToolboxTools | null {
      return toolboxId === toolbox.id ? { toolbox, tools: descriptors } : null;
    },
    describe(toolName: string): RegisteredToolDescriptor | null {
      return byName.get(toolName) ?? null;
    },
    async getResult() {
      return null;
    },
    async run(toolName: string, input: unknown): Promise<PlatformToolRun | null> {
      const descriptor = byName.get(toolName);
      if (!descriptor) return null;
      const result = toolName === "agent.search_long_turn_memory"
        ? {
            ok: true,
            retrieval: "vector",
            rows: [{
              rank: 1,
              score: 0.91,
              datasetId: "video-frame-groups",
              documentId: "video-frame-groups:1200-1209",
              title: "Long-turn memory tutorial frame group 20:00-20:09",
              sourceUri: "movie/howtoaddlongturnmemory_frame_sheets/howtoaddlongturnmemory_group_120_1200-1209s.jpg",
              text: "Agent Studio saved test run evidence."
            }]
          }
        : { ok: true };
      return {
        tool: descriptor,
        result,
        call: {
          name: toolName,
          permission: descriptor.permission,
          input,
          resultSummary: `Ran ${toolName}`
        }
      };
    },
    async runAndStore(toolName: string, input: unknown): Promise<ToolRunResponse> {
      const run = await this.run(toolName, input);
      if (!run) {
        return {
          ok: false,
          compact: true,
          error: "unknown tool"
        };
      }
      calls.push({ toolName, input });
      return {
        ok: true,
        compact: true,
        tool: run.tool,
        toolCall: run.call,
        resultPreview: run.result
      };
    }
  };

  return { service, calls };
}

export function fakeLargeMemoryToolService(text: string): {
  service: PlatformToolService;
  calls: Array<{ toolName: string; input: unknown }>;
} {
  const descriptor = toolDescriptor("agent.search_long_turn_memory", "read");
  const toolbox: ToolboxDescriptor = {
    id: "agent-studio",
    title: "Agent Studio",
    summary: "Agent Studio test tools",
    permission: "read",
    categories: ["agent-studio"],
    toolCount: 1,
    toolNames: [descriptor.name],
    keywords: []
  };
  const calls: Array<{ toolName: string; input: unknown }> = [];
  const service: PlatformToolService = {
    listToolboxes(): ToolboxDescriptor[] {
      return [toolbox];
    },
    listByToolbox(toolboxId: string): PlatformToolboxTools | null {
      return toolboxId === toolbox.id ? { toolbox, tools: [descriptor] } : null;
    },
    describe(toolName: string): RegisteredToolDescriptor | null {
      return toolName === descriptor.name ? descriptor : null;
    },
    async getResult() {
      return null;
    },
    async run(toolName: string, input: unknown): Promise<PlatformToolRun | null> {
      if (toolName !== descriptor.name) return null;
      return {
        tool: descriptor,
        result: {
          ok: true,
          retrieval: "vector",
          rows: [{
            rank: 1,
            score: 0.91,
            datasetId: "video-frame-groups",
            documentId: "video-frame-groups:large",
            title: "Large memory result",
            text
          }]
        },
        call: {
          name: toolName,
          permission: descriptor.permission,
          input,
          resultSummary: "Ran large long-turn memory search."
        }
      };
    },
    async runAndStore(toolName: string, input: unknown): Promise<ToolRunResponse> {
      const run = await this.run(toolName, input);
      if (!run) {
        return {
          ok: false,
          compact: true,
          error: "unknown tool"
        };
      }
      calls.push({ toolName, input });
      return {
        ok: true,
        compact: true,
        tool: run.tool,
        toolCall: run.call,
        resultPreview: run.result
      };
    }
  };
  return { service, calls };
}

export function fakeFailingReadToolService(error: string): {
  service: PlatformToolService;
  calls: Array<{ toolName: string; input: unknown }>;
} {
  const descriptor = toolDescriptor("agent.query_objects", "read");
  const toolbox: ToolboxDescriptor = {
    id: "agent-studio",
    title: "Agent Studio",
    summary: "Agent Studio test tools",
    permission: "read",
    categories: ["agent-studio"],
    toolCount: 1,
    toolNames: [descriptor.name],
    keywords: []
  };
  const calls: Array<{ toolName: string; input: unknown }> = [];
  const service: PlatformToolService = {
    listToolboxes(): ToolboxDescriptor[] {
      return [toolbox];
    },
    listByToolbox(toolboxId: string): PlatformToolboxTools | null {
      return toolboxId === toolbox.id ? { toolbox, tools: [descriptor] } : null;
    },
    describe(toolName: string): RegisteredToolDescriptor | null {
      return toolName === descriptor.name ? descriptor : null;
    },
    async getResult() {
      return null;
    },
    async run(toolName: string, input: unknown): Promise<PlatformToolRun | null> {
      if (toolName !== descriptor.name) return null;
      calls.push({ toolName, input });
      return {
        tool: descriptor,
        result: {
          ok: false,
          error
        },
        call: {
          name: toolName,
          permission: descriptor.permission,
          input,
          resultSummary: error
        }
      };
    },
    async runAndStore(toolName: string, input: unknown): Promise<ToolRunResponse> {
      const run = await this.run(toolName, input);
      if (!run) {
        return {
          ok: false,
          compact: true,
          error: "unknown tool"
        };
      }
      return {
        ok: false,
        compact: true,
        tool: run.tool,
        toolCall: run.call,
        resultPreview: run.result,
        error
      };
    }
  };
  return { service, calls };
}
