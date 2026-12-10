export type PlatformAgentSessionLogEventName =
  | "session_metadata"
  | "user_request"
  | "tool_call"
  | "tool_call_result"
  | "final_response"
  | "execution_error";

export type PlatformAgentSessionLogSchemaFormat = "palantir_internal" | "otel_protobuf";

export interface PlatformAgentSessionLogDestination {
  kind: "data_connection_stream";
  streamId: string;
  projectId: string;
  resourceId: string;
  name: string;
}

export interface PlatformAgentSessionLogConfiguration {
  schemaVersion: 1;
  enabled: boolean;
  schemaFormat: PlatformAgentSessionLogSchemaFormat;
  redactUserIds: boolean;
  markingIds: string[];
  sourceExecutorProjectIds: string[];
  destination?: PlatformAgentSessionLogDestination;
  status: "disabled" | "configured";
  updatedAt: string;
  updatedBy: string;
}

export interface PlatformAgentSessionLogConfigurationUpdateRequest {
  enabled: boolean;
  schemaFormat?: PlatformAgentSessionLogSchemaFormat;
  redactUserIds?: boolean;
  markingIds?: unknown;
  sourceExecutorProjectIds?: unknown;
  destination?: {
    streamId?: unknown;
  } | null;
}

export interface PlatformAgentSessionLogConfigurationResponse {
  ok: true;
  kind: "agent_session_log_configuration";
  generatedAt: string;
  agentId: string;
  projectId: string;
  resourceId: string;
  resourceType: "runtime-agent";
  configuration: PlatformAgentSessionLogConfiguration | null;
  availableDestinations: PlatformAgentSessionLogDestination[];
  capability: {
    sink: "data_connection_stream";
    officialStreamingDataset: false;
    streamSinkAvailable: boolean;
    note: string;
  };
}

export interface PlatformAgentSessionLogEvent {
  time: string;
  uid: string;
  traceId: string;
  owning_rid: string;
  content: {
    event_name: PlatformAgentSessionLogEventName;
    payload: Record<string, unknown> & { session_rid: string };
  };
}

export interface PlatformAgentSessionLogExportResponse {
  ok: true;
  kind: "agent_session_log_export";
  generatedAt: string;
  agentId: string;
  projectId: string;
  resourceId: string;
  resourceType: "runtime-agent";
  sessionRid?: string;
  total: number;
  events: PlatformAgentSessionLogEvent[];
}

export const PLATFORM_AGENT_RUNTIME_SESSION_SCHEMA_VERSION = "platform.agent-runtime-session/v1" as const;

export type PlatformAgentRuntimeSessionStatus = "completed" | "failed" | "incomplete" | "canceled";
export type PlatformAgentRuntimeSessionMessageSource =
  | "initial"
  | "resume"
  | "assistant"
  | "tool"
  | "repair"
  | "injected";

export type PlatformAgentRuntimeSessionContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string; detail?: "auto" | "low" | "high" } }
  | { type: "input_audio"; input_audio: { data: string; format: string } }
  | { type: "audio_url"; audio_url: { url: string } }
  | { type: "video_url"; video_url: { url: string } };

export interface PlatformAgentRuntimeSessionMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  contentParts?: PlatformAgentRuntimeSessionContentPart[];
  reasoningContent?: string;
  tool_call_id?: string;
  tool_calls?: Array<{
    id: string;
    type: "function";
    function: {
      name: string;
      arguments: string;
    };
  }>;
}

export interface PlatformAgentRuntimeSessionEventPayloadMap {
  "session/start": {
    agentId: string;
    projectId: string;
    resourceId: string;
    resourceType: "runtime-agent";
    draftVersion: number;
    runtimeProfileId?: string;
    input?: string;
    resume?: {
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
    };
  };
  "turn/start": { turn: number };
  "step/start": { turn: number; step: number };
  "message/append": {
    turn: number;
    step?: number;
    source: PlatformAgentRuntimeSessionMessageSource;
    message: PlatformAgentRuntimeSessionMessage;
  };
  "model/request": {
    turn: number;
    step: number;
    messageCount: number;
    configuredToolNames: string[];
    stagedToolNames: string[];
  };
  "model/response": {
    turn: number;
    step: number;
    content: string;
    reasoningContent?: string;
    finishReason?: string;
    toolCallCount: number;
    toolCalls: Array<{
      id: string;
      name: string;
      arguments: Record<string, unknown>;
      rawArguments?: string;
    }>;
    resumed?: boolean;
    usage?: { inputTokens?: number; outputTokens?: number; totalTokens?: number };
    cost?: {
      estimatedUsd: number;
      inputUsd?: number;
      outputUsd?: number;
      currency: "USD";
      pricingUnit: "per_million_tokens";
    };
  };
  "model/error": { turn: number; step: number; error: string };
  "tool/call": {
    turn: number;
    step: number;
    callId: string;
    toolName: string;
    providerToolName: string;
    arguments: Record<string, unknown>;
  };
  "tool/result": {
    turn: number;
    step: number;
    callId: string;
    toolName: string;
    ok: boolean;
    summary: string;
    error?: string;
    resultRef?: { resultId: string; path: string; bytes: number; sha256: string };
    durationMs?: number;
    variableUpdates?: Array<{ variableName: string; value: unknown }>;
  };
  "step/end": { turn: number; step: number; status: "completed" | "failed" | "canceled" };
  "turn/end": { turn: number; status: PlatformAgentRuntimeSessionStatus };
  "session/end": { status: PlatformAgentRuntimeSessionStatus; error?: string; answer?: string };
}

export type PlatformAgentRuntimeSessionEventType = keyof PlatformAgentRuntimeSessionEventPayloadMap;
export type PlatformAgentRuntimeSessionEvent = {
  [K in PlatformAgentRuntimeSessionEventType]: {
    schemaVersion: typeof PLATFORM_AGENT_RUNTIME_SESSION_SCHEMA_VERSION;
    seq: number;
    time: string;
    type: K;
    payload: PlatformAgentRuntimeSessionEventPayloadMap[K];
  }
}[PlatformAgentRuntimeSessionEventType];

export interface PlatformAgentRuntimeSessionSnapshot {
  schemaVersion: typeof PLATFORM_AGENT_RUNTIME_SESSION_SCHEMA_VERSION;
  sessionId: string;
  events: PlatformAgentRuntimeSessionEvent[];
}

export interface PlatformAgentRuntimeSessionResponse {
  ok: true;
  kind: "agent_runtime_session";
  generatedAt: string;
  agentId: string;
  runId: string;
  conversationId?: string;
  projectId: string;
  resourceId: string;
  resourceType: "runtime-agent";
  status: PlatformAgentRuntimeSessionStatus;
  session: PlatformAgentRuntimeSessionSnapshot;
  transcript: PlatformAgentSessionLogEvent[];
}
