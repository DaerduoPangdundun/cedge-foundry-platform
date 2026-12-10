import type {
  OpenAICompatibleChat,
  ChatMessage,
  ChatCompletionResponseFormat,
  ChatCompletionUsage,
  LlmToolCall,
  LlmToolDefinition
} from "#agent";
import type { RegisteredToolDescriptor } from "#shared";
import type {
  PlatformAgentDraftRecord,
  PlatformAgentJobContextCompaction,
  PlatformAgentJobPlan,
  PlatformAgentJobRuntimeContinuationWorkItem,
  PlatformAgentJobRuntimeDynamicSubplanWorkItem,
  PlatformAgentRunRequest,
  PlatformAgentRunResponse,
  PlatformAgentRuntimeSessionSnapshot,
  PlatformAgentSituationScopeAuditEvidence,
  PlatformAgentTestRunResponse,
  PlatformAgentToolBinding,
  PlatformAgentTraceEvent
} from "#shared/agents";
import type {
  PlatformToolService
} from "../../../core/runtime/platform_runtime_services.js";
import type {
  AgentLlmCost,
  AgentModelRateLimits,
  NormalizedAgentRuntimeBudget
} from "./platform_agent_runtime_limits.js";
import type {
  PlatformAgentPlanDagExecutionSummary,
  PlatformAgentRuntimeContinuationSelection
} from "../tools/platform_agent_plan_dag.js";
import type {
  PlatformAgentRuntimeTaskPlan
} from "../tools/platform_agent_task_planner.js";
import type { PlatformAgentRuntimeKernel } from "./platform_agent_runtime_kernel.js";

export type AgentToolCallPreview = PlatformAgentTestRunResponse["toolCalls"][number];
export type AgentReadToolCheckpoint = NonNullable<NonNullable<PlatformAgentJobContextCompaction["summary"]>["readToolCheckpoints"]>[number];
export type AgentModelToolCallCheckpoint = NonNullable<NonNullable<PlatformAgentJobContextCompaction["summary"]>["modelToolCallCheckpoints"]>[number];

export interface AgentConversationEvidenceCheckpoint {
  bindingHash: string;
  sourceRunId: string;
  sourceInput: string;
  call: AgentToolCallPreview;
}

export interface AgentPreModelRuntimeContext {
  objectSchemas: AgentObjectSchemaContext[];
  configuredLongTurnMemoryToolCalls: AgentToolCallPreview[];
  configuredEvidenceToolCalls: AgentToolCallPreview[];
}

export interface AgentPreModelRuntimeDagResult extends AgentPreModelRuntimeContext {
  dag: PlatformAgentPlanDagExecutionSummary;
}

export interface AgentObjectSchemaRuntimeContext {
  objectSchemas: AgentObjectSchemaContext[];
}

export interface AgentLongTurnMemoryRuntimeContext {
  configuredLongTurnMemoryToolCalls: AgentToolCallPreview[];
}

export interface AgentEvidenceRuntimeContext {
  configuredEvidenceToolCalls: AgentToolCallPreview[];
}

export type AgentLlmResult = PlatformAgentRunResponse["llm"] & { answer: string };
export type AgentChatClient = Pick<OpenAICompatibleChat, "completeWithTools">;
export type AgentToolRuntimeResult = AgentLlmResult & {
  status: PlatformAgentRunResponse["status"];
  mediaOutputs?: PlatformAgentRunResponse["mediaOutputs"];
  toolCalls: AgentToolCallPreview[];
  trace: PlatformAgentTraceEvent[];
  structuredOutput?: PlatformAgentRunResponse["structuredOutput"];
  outputValidation?: PlatformAgentRunResponse["outputValidation"];
  runtimeSession?: PlatformAgentRuntimeSessionSnapshot;
};

export interface AgentModelCompletionTurnResult {
  result: Awaited<ReturnType<OpenAICompatibleChat["completeWithTools"]>>;
  accumulatedUsage: Required<ChatCompletionUsage>;
  observedUsage?: ChatCompletionUsage;
  estimatedCost?: AgentLlmCost;
  providerCalls: number;
}

export interface AgentModelToolCallBatchInput {
  result: { content: string; finishReason?: string; toolCalls: LlmToolCall[] };
  turn: number;
  draft: PlatformAgentDraftRecord;
  input: string;
  variables: Record<string, unknown> | undefined;
  request: Pick<PlatformAgentRunRequest, "actor" | "credentialActor" | "conversationHistory">;
  tools: PlatformToolService | undefined;
  providerNameToToolName: Map<string, string>;
  bindingByToolName: Map<string, PlatformAgentToolBinding>;
  descriptorByToolName: Map<string, RegisteredToolDescriptor>;
  messages: ChatMessage[];
  toolCalls: AgentToolCallPreview[];
  trace: PlatformAgentTraceEvent[];
  runtimeBudget: NormalizedAgentRuntimeBudget;
  hooks?: PlatformAgentRuntimeHooks;
}

export interface AgentModelToolCallBatchResult {
  executedToolCalls: AgentToolCallPreview[];
  skippedToolCallCount: number;
}

export interface AgentModelToolCallWorkItemResult {
  executedToolCall?: AgentToolCallPreview;
  skipped: boolean;
}

export interface AgentModelToolLoopTurnResult extends AgentModelCompletionTurnResult {
  hasToolCalls: boolean;
  toolBatch?: AgentModelToolCallBatchResult;
}

export interface AgentModelToolLoopTurnDagResult extends AgentModelToolLoopTurnResult {
  dag: PlatformAgentPlanDagExecutionSummary;
}

export interface AgentFinalAnswerSynthesisResult {
  status: "completed" | "incomplete";
  answer: string;
  error?: string;
}

export interface AgentPostQueryCommandResult {
  toolCalls: AgentToolCallPreview[];
}

export interface AgentModelToolLoopRuntimeState {
  accumulatedUsage: Required<ChatCompletionUsage>;
  providerCalls: number;
}

export interface AgentModelToolLoopFinalCandidate extends AgentModelToolLoopRuntimeState {
  content: string;
  finishReason?: string;
  turn: number;
  observedUsage?: ChatCompletionUsage;
  estimatedCost?: AgentLlmCost;
  toolLoopLimitReached?: boolean;
}

export interface AgentModelToolLoopRuntimeResult extends AgentModelToolLoopRuntimeState {
  status: PlatformAgentRunResponse["status"];
  answer: string;
  error?: string;
  observedUsage?: ChatCompletionUsage;
  estimatedCost?: AgentLlmCost;
}

export interface AgentModelToolLoopContinuationWorkItemsResult {
  startTurn?: number;
  executedWorkItems: PlatformAgentJobRuntimeContinuationWorkItem[];
  toolBatch?: AgentModelToolCallBatchResult;
  toolCall?: AgentModelToolCallWorkItemResult;
}

export interface AgentModelToolLoopDurableDynamicSubplanWorkItemsResult {
  startTurn?: number;
  executedWorkItems: PlatformAgentJobRuntimeDynamicSubplanWorkItem[];
  toolBatch?: AgentModelToolCallBatchResult;
  toolCall?: AgentModelToolCallWorkItemResult;
}

export interface AgentStandaloneDynamicSubplanWorkItemsResult extends AgentModelToolLoopDurableDynamicSubplanWorkItemsResult {
  status: "executed" | "not_standalone";
  reason?:
    | "no_work_items"
    | "requires_model_loop_context"
    | "requires_model_tool_call_payload";
}

export interface AgentModelToolLoopRuntimeDagResult extends AgentModelToolLoopRuntimeResult {
  dag: PlatformAgentPlanDagExecutionSummary;
}

export interface AgentRuntimeErrorSynthesisResult {
  answer: string;
}

export type PlatformAgentRuntimeProgressPhase =
  | "schema_context"
  | "retrieval_context"
  | "long_turn_memory"
  | "evidence"
  | "model_turn"
  | "output_validation"
  | "tool_call"
  | "post_query_command"
  | "final_answer"
  | "runtime_error";

export interface PlatformAgentRuntimeProgressEvent {
  phase: PlatformAgentRuntimeProgressPhase;
  status: "running" | "completed" | "failed" | "skipped";
  message: string;
  turn?: number;
  toolName?: string;
  toolCallId?: string;
  error?: string;
  metadata?: Record<string, unknown>;
}

export interface PlatformAgentRuntimeResumeState {
  kind: "job_checkpoint";
  runtimeProfileId: string;
  sourceId: string;
  resumedAt: string;
  checkpoint: {
    version: number;
    updatedAt: string;
    sourceEventCount: number;
    retainedEventCount: number;
    completedNodeIds: string[];
  };
}

export interface PlatformAgentRuntimeHooks {
  /** Optional provider grammar for a trusted native report; host validation still applies. */
  modelFinalResponseFormat?:ChatCompletionResponseFormat;
  /** Populated only by the claimed server-side job executor, never request JSON. */
  modelExecution?: {jobId:string;meterAdapters?:boolean;notAfter?:string|null};
  kernel?: PlatformAgentRuntimeKernel;
  governanceBudgetFailureMode?: "throw" | "result";
  auditEvidence?: {
    situationScope?: PlatformAgentSituationScopeAuditEvidence;
  };
  checkpoint?: () => Promise<void>;
  progress?: (event: PlatformAgentRuntimeProgressEvent) => Promise<void>;
  isCancellationError?: (error: unknown) => boolean;
  signal?: AbortSignal;
  resumeState?: PlatformAgentRuntimeResumeState;
  resumeContext?: PlatformAgentJobContextCompaction;
  resumeContinuation?: PlatformAgentRuntimeContinuationSelection;
  resumeContinuationWorkItems?: PlatformAgentJobRuntimeContinuationWorkItem[];
  durableDynamicSubplanWorkItems?: PlatformAgentJobRuntimeDynamicSubplanWorkItem[];
  resumeSchemaContext?: AgentObjectSchemaContext[];
  schemaContext?: (schemas: AgentObjectSchemaContext[]) => Promise<void>;
  resumeLongTurnMemoryToolCalls?: AgentToolCallPreview[];
  longTurnMemoryToolCalls?: (calls: AgentToolCallPreview[]) => Promise<void>;
  conversationEvidenceCheckpoints?: AgentConversationEvidenceCheckpoint[];
  modelToolCallCheckpoint?: (checkpoint: AgentModelToolCallCheckpoint) => Promise<void>;
  resumeReadToolCheckpoints?: AgentReadToolCheckpoint[];
  readToolCheckpoint?: (checkpoint: AgentReadToolCheckpoint) => Promise<void>;
  preModelDagPlan?: PlatformAgentJobPlan;
  preModelDagMaxParallelNodes?: number;
  preModelDagPlanUpdate?: (plan: PlatformAgentJobPlan) => Promise<void> | void;
  modelToolLoopDagPlan?: PlatformAgentJobPlan;
  modelToolLoopDagMaxParallelNodes?: number;
  modelToolLoopDagPlanUpdate?: (plan: PlatformAgentJobPlan) => Promise<void> | void;
  modelToolLoopStartTurn?: number;
  modelToolLoopTurnDag?: boolean;
  modelToolLoopTurnDagMaxParallelNodes?: number;
  modelToolLoopTurnDagPlanUpdate?: (plan: PlatformAgentJobPlan) => Promise<void> | void;
}

export type AgentObjectSchemaField = {
  name: string;
  type: string;
  sample?: unknown;
};

export type AgentObjectSchemaContext = {
  objectTypeId: string;
  fields: AgentObjectSchemaField[];
};

export interface AgentModelToolLoopTurnInput {
  client: AgentChatClient;
  messages: ChatMessage[];
  definitions: LlmToolDefinition[];
  configuredToolNames?: string[];
  toolChoice: "auto" | "none";
  turn: number;
  progressMessage: string;
  accumulatedUsage: Required<ChatCompletionUsage>;
  providerCalls: number;
  runtimeBudget: NormalizedAgentRuntimeBudget;
  rateLimits?: AgentModelRateLimits;
  pricing?: {
    currency?: string;
    inputUsdPerMillionTokens?: number;
    outputUsdPerMillionTokens?: number;
  };
  hooks?: PlatformAgentRuntimeHooks;
  reserveProviderCall: () => Promise<number>;
  releaseProviderCall: () => Promise<void>;
  recordProviderUsage: (usage: ChatCompletionUsage | undefined, cost: AgentLlmCost | undefined) => Promise<void>;
  draft: PlatformAgentDraftRecord;
  userInput: string;
  variables: Record<string, unknown> | undefined;
  request: Pick<PlatformAgentRunRequest, "actor" | "credentialActor" | "conversationHistory">;
  tools: PlatformToolService | undefined;
  providerNameToToolName: Map<string, string>;
  bindingByToolName: Map<string, PlatformAgentToolBinding>;
  descriptorByToolName: Map<string, RegisteredToolDescriptor>;
  toolCalls: AgentToolCallPreview[];
  trace: PlatformAgentTraceEvent[];
}

export interface AgentModelToolLoopRuntimeInput {
  client: AgentChatClient;
  messages: ChatMessage[];
  definitions: LlmToolDefinition[];
  draft: PlatformAgentDraftRecord;
  userInput: string;
  variables: Record<string, unknown> | undefined;
  request: Pick<PlatformAgentRunRequest, "actor" | "credentialActor" | "requiredToolResults" | "reusableRequiredToolResults" | "conversationHistory">;
  tools: PlatformToolService | undefined;
  bindings: PlatformAgentToolBinding[];
  providerNameToToolName: Map<string, string>;
  bindingByToolName: Map<string, PlatformAgentToolBinding>;
  descriptorByToolName: Map<string, RegisteredToolDescriptor>;
  toolCalls: AgentToolCallPreview[];
  trace: PlatformAgentTraceEvent[];
  accumulatedUsage: Required<ChatCompletionUsage>;
  providerCalls: number;
  runtimeBudget: NormalizedAgentRuntimeBudget;
  taskPlan?: PlatformAgentRuntimeTaskPlan;
  rateLimits?: AgentModelRateLimits;
  pricing?: {
    currency?: string;
    inputUsdPerMillionTokens?: number;
    outputUsdPerMillionTokens?: number;
  };
  hooks?: PlatformAgentRuntimeHooks;
  reserveProviderCall: () => Promise<number>;
  releaseProviderCall: () => Promise<void>;
  recordProviderUsage: (usage: ChatCompletionUsage | undefined, cost: AgentLlmCost | undefined) => Promise<void>;
  stateChanged?: (state: AgentModelToolLoopRuntimeState) => void;
}
