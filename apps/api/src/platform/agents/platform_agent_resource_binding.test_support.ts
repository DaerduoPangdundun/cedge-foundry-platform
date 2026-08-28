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
  PlatformAgentOperationContext,
  PlatformAgentStudioServiceOptions
} from "./platform_agent_contract.js";
import {
  AGENT_RESOURCE_TYPE,
  normalizeAgentProjectBinding,
  PlatformAgentError
} from "./platform_agent_model.js";
import { createInMemoryPlatformAgentProviderUsageLedger } from "./platform_agent_provider_usage_ledger.js";

export const PROJECT_ID = "demo-manufacturing-ops";

export const RESOURCE_ID = "runtime-agent-resource-1";

export function dynamicModelTurnProgress(draftVersion?: number): PlatformAgentJobProgress {
  return {
    stage: "running",
    message: "Runtime dynamic subplan is ready.",
    updatedAt: "2026-06-15T00:00:00.000Z",
    totalSteps: 1,
    completedSteps: 0,
    failedSteps: 0,
    steps: [],
    ...(draftVersion !== undefined
      ? {
          contextCompaction: {
            version: 1,
            status: "compacted" as const,
            updatedAt: "2026-06-15T00:00:00.000Z",
            sourceEventCount: 1,
            retainedEventCount: 1,
            budget: {
              maxEvents: 20,
              maxEvidenceRefs: 40
            },
            summary: {
              completedNodeIds: ["agent-plan:validate"],
              pendingNodeIds: ["agent-plan:model:turn:2"],
              failedNodeIds: [],
              runningNodeIds: [],
              retryable: true,
              draftVersion,
              validation: {
                ok: true,
                generatedAt: "2026-06-15T00:00:00.000Z",
                summary: {
                  variables: 0,
                  objectSetVariables: 0,
                  savedObjectSets: 0,
                  errors: 0,
                  warnings: 0
                },
                issues: []
              }
            }
          }
        }
      : {}),
    events: [{
      eventId: "evt-runtime-dynamic-subplan",
      createdAt: "2026-06-15T00:00:00.000Z",
      stage: "running",
      message: "Merged runtime dynamic DAG subplan into durable job plan.",
      metadata: {
        kind: "runtime_dynamic_subplan",
        runtimeSubplanDynamicNodeIds: ["agent-plan:model:turn:2"],
        runnableDynamicNodeIds: ["agent-plan:model:turn:2"],
        readyDynamicNodeIds: ["agent-plan:model:turn:2"],
        waitingDynamicNodeIds: [],
        blockedDynamicNodeIds: [],
        runningDynamicNodeIds: []
      }
    }],
    plan: {
      planId: "agent-run-plan:dynamic-service-claim",
      version: 1,
      updatedAt: "2026-06-15T00:00:00.000Z",
      nodes: [{
        nodeId: "agent-plan:model:turn:2",
        kind: "model_turn",
        status: "pending",
        label: "Model turn 2"
      }],
      edges: [],
      readiness: {
        readyNodeIds: ["agent-plan:model:turn:2"],
        waitingNodeIds: [],
        blockedNodeIds: [],
        runningNodeIds: [],
        completedNodeIds: [],
        failedNodeIds: [],
        canceledNodeIds: []
      },
      scheduling: {
        runnableNodeIds: ["agent-plan:model:turn:2"],
        deferredReadyNodeIds: [],
        runningNodeIds: [],
        availableSlots: 1,
        maxParallelNodes: 1,
        concurrencySaturated: false
      }
    }
  };
}

export function expiredDynamicModelTurnProgress(
  draftVersion?: number,
  baseProgress?: PlatformAgentJobProgress
): PlatformAgentJobProgress {
  const base = dynamicModelTurnProgress(draftVersion);
  const basePlan = baseProgress?.plan;
  const dynamicNode = {
    nodeId: "agent-plan:model:turn:2",
    kind: "model_turn" as const,
    status: "running" as const,
    label: "Model turn 2",
    startedAt: "2026-06-15T00:00:00.000Z"
  };
  const expiredLease = {
    workerId: "worker-a",
    leaseToken: "expired-dynamic-node-lease",
    claimedAt: "2026-06-15T00:00:00.000Z",
    leaseUntil: "2026-06-15T00:00:01.000Z"
  };
  return {
    ...base,
    ...(baseProgress
      ? {
          steps: baseProgress.steps,
          totalSteps: baseProgress.totalSteps,
          completedSteps: baseProgress.completedSteps,
          failedSteps: baseProgress.failedSteps
        }
      : {}),
    events: [{
      eventId: "evt-runtime-dynamic-subplan-claim-expired",
      createdAt: "2026-06-15T00:00:00.000Z",
      stage: "running",
      message: "Leased runtime dynamic subplan work item(s).",
      metadata: {
        kind: "runtime_dynamic_subplan_claim",
        workerId: expiredLease.workerId,
        leaseToken: expiredLease.leaseToken,
        leaseUntil: expiredLease.leaseUntil,
        claimedAt: expiredLease.claimedAt,
        nodeIds: ["agent-plan:model:turn:2"],
        workItems: [{
          kind: "model_turn",
          nodeId: "agent-plan:model:turn:2",
          source: "durable_dynamic_subplan"
        }]
      }
    }, ...(base.events ?? [])],
    plan: basePlan
      ? {
          ...basePlan,
          updatedAt: "2026-06-15T00:00:00.000Z",
          currentNodeId: "agent-plan:model:turn:2",
          nodes: [
            ...basePlan.nodes.map((node) => node.nodeId === "agent-plan:validate"
              ? {
                  ...node,
                  status: "completed" as const,
                  completedAt: node.completedAt ?? "2026-06-15T00:00:00.000Z"
                }
              : node.nodeId === "agent-plan:model:turn:2"
            ? {
                ...node,
                status: "running" as const,
                startedAt: "2026-06-15T00:00:00.000Z",
                lease: expiredLease
              }
              : node),
            ...(basePlan.nodes.some((node) => node.nodeId === "agent-plan:model:turn:2")
              ? []
              : [{ ...dynamicNode, lease: expiredLease }])
          ],
          edges: [
            ...basePlan.edges,
            ...(basePlan.edges.some((edge) =>
              edge.fromNodeId === "agent-plan:model" && edge.toNodeId === "agent-plan:model:turn:2"
            )
              ? []
              : [{
                  fromNodeId: "agent-plan:model",
                  toNodeId: "agent-plan:model:turn:2"
                }])
          ],
          readiness: {
            readyNodeIds: ["agent-plan:runtime"],
            waitingNodeIds: [],
            blockedNodeIds: [],
            runningNodeIds: ["agent-plan:model:turn:2"],
            completedNodeIds: ["agent-plan:validate"],
            failedNodeIds: [],
            canceledNodeIds: []
          },
          scheduling: {
            runnableNodeIds: ["agent-plan:runtime"],
            deferredReadyNodeIds: [],
            runningNodeIds: ["agent-plan:model:turn:2"],
            availableSlots: 1,
            maxParallelNodes: 2,
            concurrencySaturated: false
          }
        }
      : base.plan
        ? {
            ...base.plan,
            nodes: base.plan.nodes.map((node) => node.nodeId === "agent-plan:model:turn:2"
              ? {
                  ...node,
                  status: "running" as const,
                  startedAt: "2026-06-15T00:00:00.000Z",
                  lease: expiredLease
                }
              : node),
            readiness: {
              readyNodeIds: [],
              waitingNodeIds: [],
              blockedNodeIds: [],
              runningNodeIds: ["agent-plan:model:turn:2"],
              completedNodeIds: [],
              failedNodeIds: [],
              canceledNodeIds: []
            },
            scheduling: {
              runnableNodeIds: [],
              deferredReadyNodeIds: [],
              runningNodeIds: ["agent-plan:model:turn:2"],
              availableSlots: 0,
              maxParallelNodes: 1,
              concurrencySaturated: true
            }
          }
        : base.plan
  };
}

export function agentJobRecord(jobId: string, patch: Partial<PlatformAgentJobRecord> = {}): PlatformAgentJobRecord {
  return {
    jobId,
    agentId: "agent-one",
    jobType: "agent_run",
    status: "running",
    projectId: PROJECT_ID,
    resourceId: RESOURCE_ID,
    resourceType: AGENT_RESOURCE_TYPE,
    projectBinding: scope().projectBinding,
    createdAt: "2026-06-15T00:00:00.000Z",
    updatedAt: "2026-06-15T00:00:00.000Z",
    queuedAt: "2026-06-15T00:00:00.000Z",
    startedAt: "2026-06-15T00:00:00.000Z",
    createdBy: "tester",
    updatedBy: "tester",
    priority: 0,
    attempts: 1,
    maxAttempts: 3,
    workerId: "worker-a",
    leaseUntil: "2999-01-01T00:00:00.000Z",
    request: {
      actor: "tester",
      input: "continue"
    },
    ...patch
  };
}

export function agentJobProgress(patch: Partial<PlatformAgentJobProgress> = {}): PlatformAgentJobProgress {
  return {
    stage: "running",
    message: "Runtime running.",
    updatedAt: "2026-06-15T00:00:01.000Z",
    totalSteps: 1,
    completedSteps: 0,
    failedSteps: 0,
    currentStepId: "agent-run:runtime",
    steps: [{
      stepId: "agent-run:runtime",
      label: "Runtime",
      kind: "agent_run_runtime",
      status: "running",
      index: 0,
      total: 1,
      startedAt: "2026-06-15T00:00:01.000Z"
    }],
    events: [],
    ...patch
  };
}

export function agentTestRunResponse(agentId = "agent-one"): PlatformAgentTestRunResponse {
  return {
    ok: true,
    kind: "agent_test_run",
    generatedAt: "2026-06-15T00:00:00.000Z",
    runId: "test-run-one",
    agentId,
    projectId: PROJECT_ID,
    resourceId: RESOURCE_ID,
    resourceType: AGENT_RESOURCE_TYPE,
    projectBinding: scope().projectBinding,
    status: "completed",
    input: "Inspect runtime dynamic node queue.",
    answer: "Runtime dynamic node queue inspected.",
    toolCalls: [],
    trace: [],
    validation: {
      ok: true,
      generatedAt: "2026-06-15T00:00:00.000Z",
      summary: {
        variables: 0,
        objectSetVariables: 0,
        savedObjectSets: 0,
        errors: 0,
        warnings: 0
      },
      issues: []
    },
    audit: {
      actor: "tester",
      persisted: false,
      variables: 0,
      objectSets: 0
    }
  };
}

export function dynamicToolBatchProgress(
  draftVersion: number,
  baseProgress?: PlatformAgentJobProgress
): PlatformAgentJobProgress {
  const updatedAt = "2026-06-15T00:00:00.000Z";
  const basePlan = baseProgress?.plan;
  const baseNodes = basePlan?.nodes ?? [];
  const baseEdges = basePlan?.edges ?? [];
  return {
    ...(baseProgress ?? {}),
    stage: "running",
    message: "Runtime dynamic tool batch is ready.",
    updatedAt,
    totalSteps: baseProgress?.totalSteps ?? 1,
    completedSteps: baseProgress?.completedSteps ?? 0,
    failedSteps: baseProgress?.failedSteps ?? 0,
    steps: baseProgress?.steps ?? [],
    contextCompaction: {
      version: 1,
      status: "compacted",
      updatedAt,
      sourceEventCount: 1,
      retainedEventCount: 1,
      budget: {
        maxEvents: 20,
        maxEvidenceRefs: 40
      },
      summary: {
        completedNodeIds: ["agent-plan:validate", "agent-plan:model:turn:2"],
        pendingNodeIds: ["agent-plan:tools:turn:2"],
        failedNodeIds: [],
        runningNodeIds: [],
        resumeNodeId: "agent-plan:tools:turn:2",
        retryable: true,
        draftVersion,
        validation: {
          ok: true,
          generatedAt: "2026-06-15T00:00:00.000Z",
          summary: {
            variables: 0,
            objectSetVariables: 0,
            savedObjectSets: 0,
            errors: 0,
            warnings: 0
          },
          issues: []
        },
        modelToolCallCheckpoints: [{
          turn: 2,
          finishReason: "tool_calls",
          toolCalls: [{
            id: "tool-call-standalone-worker",
            name: "agent_query_objects",
            arguments: { query: "standalone worker sales" }
          }]
        }]
      }
    },
    events: [{
      eventId: "evt-runtime-dynamic-tool-batch",
      createdAt: updatedAt,
      stage: "running",
      message: "Merged runtime dynamic DAG subplan into durable job plan.",
      metadata: {
        kind: "runtime_dynamic_subplan",
        runtimeSubplanDynamicNodeIds: ["agent-plan:model:turn:2", "agent-plan:tools:turn:2"],
        runnableDynamicNodeIds: ["agent-plan:tools:turn:2"],
        readyDynamicNodeIds: ["agent-plan:tools:turn:2"],
        waitingDynamicNodeIds: [],
        blockedDynamicNodeIds: [],
        runningDynamicNodeIds: []
      }
    }],
    plan: {
      planId: basePlan?.planId ?? "agent-run-plan:dynamic-standalone-tool-batch",
      version: basePlan?.version ?? 1,
      updatedAt,
      resumeHint: {
        nodeId: "agent-plan:tools:turn:2",
        retryable: true,
        reason: "standalone dynamic tool batch ready",
        attempt: 1,
        maxAttempts: 2,
        updatedAt
      },
      nodes: [
        ...baseNodes.map((node) => node.nodeId === "agent-plan:validate"
          ? {
              ...node,
              status: "completed" as const,
              completedAt: node.completedAt ?? updatedAt
            }
          : node),
        {
        nodeId: "agent-plan:model:turn:2",
        kind: "model_turn",
        status: "completed",
        label: "Model turn 2"
      }, {
        nodeId: "agent-plan:tools:turn:2",
        kind: "tool_execution",
        status: "pending",
        label: "Tool batch turn 2"
      }],
      edges: [...baseEdges, {
        fromNodeId: "agent-plan:model:turn:2",
        toNodeId: "agent-plan:tools:turn:2"
      }],
      readiness: {
        readyNodeIds: ["agent-plan:runtime", "agent-plan:tools:turn:2"],
        waitingNodeIds: [],
        blockedNodeIds: [],
        runningNodeIds: [],
        completedNodeIds: ["agent-plan:validate", "agent-plan:model:turn:2"],
        failedNodeIds: [],
        canceledNodeIds: []
      },
      scheduling: {
        runnableNodeIds: ["agent-plan:runtime", "agent-plan:tools:turn:2"],
        deferredReadyNodeIds: [],
        runningNodeIds: [],
        availableSlots: 2,
        maxParallelNodes: 2,
        concurrencySaturated: false
      }
    }
  };
}

export function queryObjectsToolService(options: { delayMs?: number } = {}): {
  service: PlatformToolService;
  calls: Array<{ toolName: string; input: unknown }>;
} {
  const descriptor: RegisteredToolDescriptor = {
    name: "agent.query_objects",
    description: "Query ontology objects for the agent.",
    permission: "read",
    category: "agent-studio",
    toolboxId: "agent-studio",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string" }
      }
    },
    outputHint: "Ontology object rows."
  };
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
    listToolboxes: () => [toolbox],
    listByToolbox: (toolboxId): PlatformToolboxTools | null =>
      toolboxId === toolbox.id ? { toolbox, tools: [descriptor] } : null,
    describe: (toolName) => toolName === descriptor.name ? descriptor : null,
    getResult: async () => null,
    run: async (toolName, input): Promise<PlatformToolRun | null> => {
      if (toolName !== descriptor.name) return null;
      return {
        tool: descriptor,
        call: {
          name: toolName,
          permission: descriptor.permission,
          input,
          resultSummary: "Queried ontology objects for open maintenance work orders."
        },
        result: {
          ok: true,
          rows: [{
            objectId: "work-order-1",
            status: "open"
          }]
        }
      };
    },
    runAndStore: async (toolName, input, runOptions): Promise<ToolRunResponse> => {
      const run = await service.run(toolName, input);
      if (!run) return { ok: false, compact: true, error: "unknown tool" };
      if (options.delayMs) {
        await delayWithSignal(options.delayMs, runOptions?.signal);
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

export function agentCheckpointToolService(): {
  service: PlatformToolService;
  memoryCalls: Array<{ toolName: string; input: unknown }>;
  queryCalls: Array<{ toolName: string; input: unknown }>;
} {
  const queryDescriptor: RegisteredToolDescriptor = {
    name: "agent.query_objects",
    description: "Query ontology objects for the agent.",
    permission: "read",
    category: "agent-studio",
    toolboxId: "agent-studio",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string" }
      }
    },
    outputHint: "Ontology object rows."
  };
  const memoryDescriptor: RegisteredToolDescriptor = {
    name: "agent.search_long_turn_memory",
    description: "Search configured long-turn memory for the agent.",
    permission: "read",
    category: "agent-studio",
    toolboxId: "agent-studio",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string" }
      }
    },
    outputHint: "Relevant memory excerpts."
  };
  const descriptors = [queryDescriptor, memoryDescriptor];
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
  const memoryCalls: Array<{ toolName: string; input: unknown }> = [];
  const queryCalls: Array<{ toolName: string; input: unknown }> = [];
  const service: PlatformToolService = {
    listToolboxes: () => [toolbox],
    listByToolbox: (toolboxId): PlatformToolboxTools | null =>
      toolboxId === toolbox.id ? { toolbox, tools: descriptors } : null,
    describe: (toolName) => descriptors.find((descriptor) => descriptor.name === toolName) ?? null,
    getResult: async () => null,
    run: async (toolName, input): Promise<PlatformToolRun | null> => {
      const descriptor = descriptors.find((item) => item.name === toolName);
      if (!descriptor) return null;
      if (toolName === memoryDescriptor.name) {
        return {
          tool: descriptor,
          call: {
            name: toolName,
            permission: descriptor.permission,
            input,
            resultSummary: "Found long-turn memory evidence for open work orders."
          },
          result: {
            ok: true,
            matches: [{
              id: "memory-hit-1",
              text: "Prior frame group mentions an open work order."
            }]
          }
        };
      }
      return {
        tool: descriptor,
        call: {
          name: toolName,
          permission: descriptor.permission,
          input,
          resultSummary: "Queried ontology objects for open maintenance work orders."
        },
        result: {
          ok: true,
          rows: [{
            objectId: "work-order-1",
            status: "open"
          }]
        }
      };
    },
    runAndStore: async (toolName, input): Promise<ToolRunResponse> => {
      const run = await service.run(toolName, input);
      if (!run) return { ok: false, compact: true, error: "unknown tool" };
      if (toolName === memoryDescriptor.name) {
        memoryCalls.push({ toolName, input });
      } else {
        queryCalls.push({ toolName, input });
      }
      return {
        ok: true,
        compact: true,
        tool: run.tool,
        toolCall: run.call,
        resultPreview: run.result,
        resultRef: {
          resultId: `${toolName}-result-1`,
          path: `agent-results/${toolName}-result-1.json`,
          bytes: 128,
          sha256: `${toolName}-result-sha256`
        }
      };
    }
  };
  return { service, memoryCalls, queryCalls };
}

export function longTurnMemoryToolService(): {
  service: PlatformToolService;
  calls: Array<{ toolName: string; input: unknown }>;
} {
  const descriptor: RegisteredToolDescriptor = {
    name: "agent.search_long_turn_memory",
    description: "Search configured long-turn memory for the agent.",
    permission: "read",
    category: "agent-studio",
    toolboxId: "agent-studio",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string" }
      }
    },
    outputHint: "Relevant memory excerpts."
  };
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
    listToolboxes: () => [toolbox],
    listByToolbox: (toolboxId): PlatformToolboxTools | null =>
      toolboxId === toolbox.id ? { toolbox, tools: [descriptor] } : null,
    describe: (toolName) => toolName === descriptor.name ? descriptor : null,
    getResult: async () => null,
    run: async (toolName, input): Promise<PlatformToolRun | null> => {
      if (toolName !== descriptor.name) return null;
      return {
        tool: descriptor,
        call: {
          name: toolName,
          permission: descriptor.permission,
          input,
          resultSummary: "Found long-turn memory evidence for open work orders."
        },
        result: {
          ok: true,
          matches: [{
            id: "memory-hit-1",
            text: "Prior frame group mentions an open work order."
          }]
        }
      };
    },
    runAndStore: async (toolName, input): Promise<ToolRunResponse> => {
      const run = await service.run(toolName, input);
      if (!run) return { ok: false, compact: true, error: "unknown tool" };
      calls.push({ toolName, input });
      return {
        ok: true,
        compact: true,
        tool: run.tool,
        toolCall: run.call,
        resultPreview: run.result,
        resultRef: {
          resultId: "memory-result-1",
          path: "agent-results/memory-result-1.json",
          bytes: 128,
          sha256: "memory-result-sha256"
        }
      };
    }
  };
  return { service, calls };
}

export function delayWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(signal.reason instanceof Error ? signal.reason : new Error("aborted"));
  }
  return new Promise((resolve, reject) => {
    const cleanup = () => signal?.removeEventListener("abort", abort);
    const timeout = setTimeout(() => {
      cleanup();
      resolve();
    }, ms);
    const abort = () => {
      clearTimeout(timeout);
      cleanup();
      reject(signal?.reason instanceof Error ? signal.reason : new Error("aborted"));
    };
    signal?.addEventListener("abort", abort, { once: true });
  });
}

export function awarenessProjectService(): PlatformProjectService {
  const projects = [
    projectRecord(PROJECT_ID, "Manufacturing Ops"),
    projectRecord("supply-chain-control", "Supply Chain Control")
  ];
  const resources = new Map<string, PlatformProjectResourceRecord[]>([
    [PROJECT_ID, [
      projectResource(PROJECT_ID, RESOURCE_ID, "Globally aware agent", AGENT_RESOURCE_TYPE, "agentStudio"),
      projectResource(PROJECT_ID, "production-dataset", "Production dataset", "upload-files", "analysis")
    ]],
    ["supply-chain-control", [
      projectResource("supply-chain-control", "supply-risk-dashboard", "Supply risk dashboard", "runtime-workshop", "workshop")
    ]]
  ]);
  return {
    listProjects: async () => ({ projects }),
    getProject: async (projectId: string) => {
      const project = projects.find((item) => item.projectId === projectId);
      if (!project) throw new Error(`unknown project ${projectId}`);
      return { project };
    },
    getResource: async (projectId: string, resourceId: string) => {
      const resource = resources.get(projectId)?.find((item) => item.resourceId === resourceId);
      if (!resource) throw Object.assign(new Error(`unknown resource ${projectId}/${resourceId}`), { status: 404 });
      return { resource };
    },
    listResourceTypes: async () => ({
      resourceTypes: [{
        id: AGENT_RESOURCE_TYPE,
        category: "application",
        icon: "robot",
        titleKey: "agent",
        descriptionKey: "agent description",
        createMode: "navigate",
        resourceKind: "workspace",
        section: "agentStudio",
        keywords: ["agent", "studio"],
        actions: { create: true, rename: true, archive: true, delete: false }
      }, {
        id: "runtime-workshop",
        category: "application",
        icon: "layout",
        titleKey: "workshop",
        descriptionKey: "workshop description",
        createMode: "navigate",
        resourceKind: "workspace",
        section: "workshop",
        keywords: ["workshop", "dashboard"],
        actions: { create: true, rename: true, archive: true, delete: false }
      }]
    }),
    listResources: async (projectId: string) => ({ resources: resources.get(projectId) ?? [] }),
    createProject: async () => {
      throw new Error("not used");
    },
    createResource: async () => {
      throw new Error("not used");
    },
    updateResource: async () => {
      throw new Error("not used");
    },
    updateProjectMember: async () => {
      throw new Error("not used");
    },
    removeProjectMember: async () => {
      throw new Error("not used");
    },
    listProjectMembers: async () => ({ members: [] }),
    listResourceFiles: async () => ({ files: [] }),
    readResourceFile: async () => {
      throw new Error("not used");
    }
  } as unknown as PlatformProjectService;
}

export function projectRecord(projectId: string, name: string): PlatformProjectRecord {
  return {
    projectId,
    name,
    description: `${name} description`,
    portfolio: "Operations",
    role: "owner",
    status: "active",
    icon: "projects",
    createdAt: "2026-06-19T00:00:00.000Z",
    createdBy: "operator-1",
    updatedAt: "2026-06-19T00:00:00.000Z",
    updatedBy: "operator-1",
    tags: ["ops"],
    members: []
  };
}

export function projectResource(
  projectId: string,
  resourceId: string,
  name: string,
  resourceType: string,
  section: string
): PlatformProjectResourceRecord {
  return {
    projectId,
    resourceId,
    name,
    resourceType,
    section,
    kind: "workspace",
    status: "active",
    icon: "document",
    createdAt: "2026-06-19T00:00:00.000Z",
    createdBy: "operator-1",
    updatedAt: "2026-06-19T00:00:00.000Z",
    updatedBy: "operator-1",
    tags: [resourceType]
  };
}

export function emptyRuntimeDynamicNodeQueueSummary(): PlatformAgentRuntimeDynamicNodeQueueSummary {
  return {
    itemCount: 0,
    queuedItems: 0,
    runningItems: 0,
    terminalItems: 0,
    completedItems: 0,
    failedItems: 0,
    canceledItems: 0,
    expiredRunningItems: 0,
    executableItems: 0,
    claimedItems: 0,
    standaloneEligibleItems: 0,
    modelTurnItems: 0,
    toolBatchItems: 0,
    toolCallItems: 0,
    payloadMissingItems: 0,
    oldestQueuedAt: undefined,
    newestQueuedAt: undefined,
    oldestLeaseUntil: undefined,
    newestLeaseUntil: undefined,
    highestPriority: undefined,
    lowestPriority: undefined
  };
}

export function runnerHandoffPackets(
  agentId: string,
  jobId: string,
  targetPath: string,
  outcome: { eventId?: string; routeAnchor?: string; statusCode?: number } = {},
  transport: "http_get" | "sse_subscribe" | "route" = "http_get"
) {
  const isSse = transport === "sse_subscribe";
  const isRoute = transport === "route";
  const executionPacket = {
    schema: "agent-studio.progress-action-execution.v1",
    focus: {
      id: jobId,
      mode: "progress",
      source: "operator",
      title: `Progress ${jobId}`
    },
    jobId,
    eventWindow: {},
    intent: {
      actionId: isRoute ? "open_route" : isSse ? "continue_stream" : "refresh_snapshot",
      focusId: jobId,
      jobId,
      reasons: [isRoute ? "route_available" : isSse ? "stream_available" : "refresh_available"],
      runnable: true,
      targetPath,
      transport
    },
    preflight: {
      ok: true,
      reasons: []
    }
  };
  const auditPacket = {
    schema: "agent-studio.progress-action-runner-audit.v1",
    executionPacket,
    plan: isRoute
      ? { kind: "route_navigation", routeAnchor: targetPath }
      : {
          kind: isSse ? "sse_subscribe" : "http_request",
          ...(transport === "http_get" ? { method: "GET" } : {}),
          targetPath
        },
    runnable: true
  };
  const resultPacket = {
    schema: "agent-studio.progress-action-runner-result.v1",
    auditPacket,
    outcome: {
      status: "completed",
      planKind: isRoute ? "route_navigation" : isSse ? "sse_subscribe" : "http_request",
      ...outcome
    }
  };
  const followUpTargetPath = isSse && outcome.eventId
    ? targetPath.replace(/([?&])afterEventId=[^&]*/, `$1afterEventId=${outcome.eventId}`)
    : targetPath;
  const followUpPacket = {
    schema: "agent-studio.progress-action-runner-follow-up.v1",
    resultPacket,
    followUp: {
      action: isRoute ? "open_route" : isSse ? "continue_stream" : "refresh_snapshot",
      ...(isSse ? { cursor: outcome.eventId } : {}),
      ...(isRoute ? { routeAnchor: outcome.routeAnchor ?? targetPath } : {}),
      reason: isRoute ? "completed_route" : isSse ? "completed_stream" : "completed_http_request",
      targetPath: followUpTargetPath,
      transport
    }
  };
  return { auditPacket, executionPacket, followUpPacket, resultPacket };
}

export function scope(patch: Partial<PlatformAgentProjectBinding> = {}) {
  const projectBinding: PlatformAgentProjectBinding = {
    projectId: patch.projectId ?? PROJECT_ID,
    resourceId: patch.resourceId ?? RESOURCE_ID,
    resourceType: patch.resourceType ?? AGENT_RESOURCE_TYPE
  };
  return {
    organizationId: "org-agent-resource-binding-test",
    spaceId: "space-agent-resource-binding-test",
    ...projectBinding,
    projectBinding
  };
}

export function verifiedOperationContext(
  actor = "operator-1",
  groups = ["ops-team"]
): PlatformAgentOperationContext {
  const tenant = scope();
  const principal = { id: actor, groups, source: "verified_session" as const };
  return {
    principal,
    objectAccess: {
      organizationId: tenant.organizationId,
      spaceId: tenant.spaceId,
      mode: "read",
      principal,
      projectId: tenant.projectId,
      resourceId: tenant.resourceId,
      resourceType: tenant.resourceType,
      scope: "project",
      datasourceAccess: { source: "project_acl", projectIds: [tenant.projectId] }
    },
    projectAccess: {
      organizationId: tenant.organizationId,
      spaceId: tenant.spaceId,
      actor,
      actorGroups: groups
    }
  };
}
