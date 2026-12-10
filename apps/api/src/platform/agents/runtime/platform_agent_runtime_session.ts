import { randomUUID } from "node:crypto";
import type { ChatCompletionUsage, ChatMessage, LlmToolCall } from "#agent";
import {
  PLATFORM_AGENT_RUNTIME_SESSION_SCHEMA_VERSION,
  type PlatformAgentRuntimeSessionEvent,
  type PlatformAgentRuntimeSessionEventPayloadMap,
  type PlatformAgentRuntimeSessionEventType,
  type PlatformAgentRuntimeSessionMessage,
  type PlatformAgentRuntimeSessionMessageSource,
  type PlatformAgentRuntimeSessionSnapshot,
  type PlatformAgentRuntimeSessionStatus
} from "#shared/agents";
import type { PlatformAgentRuntimeResumeState } from "./platform_agent_runtime_types.js";

const DEFAULT_RUNTIME_SESSION_MAX_BYTES = 4 * 1024 * 1024;
const RUNTIME_SESSION_EVENT_TYPES = new Set<string>([
  "session/start",
  "turn/start",
  "step/start",
  "message/append",
  "model/request",
  "model/response",
  "model/error",
  "tool/call",
  "tool/result",
  "step/end",
  "turn/end",
  "session/end"
]);

export interface PlatformAgentRuntimeSessionScope {
  agentId: string;
  projectId: string;
  resourceId: string;
  resourceType: "runtime-agent";
  draftVersion: number;
  runtimeProfileId?: string;
  input?: string;
  resume?: PlatformAgentRuntimeResumeState;
}

export interface PlatformAgentRuntimeSession {
  readonly id: string;
  readonly events: readonly PlatformAgentRuntimeSessionEvent[];
  readonly bytes: number;
  append<K extends PlatformAgentRuntimeSessionEventType>(
    type: K,
    payload: PlatformAgentRuntimeSessionEventPayloadMap[K]
  ): PlatformAgentRuntimeSessionEvent;
  synchronizeMessages(
    messages: readonly ChatMessage[],
    source?: PlatformAgentRuntimeSessionMessageSource
  ): void;
  deriveMessages(): ChatMessage[];
  /** Opens a source-driven tool step without recording a model request/response. */
  startToolStep(input: {step:number;messages:readonly ChatMessage[]}): void;
  startModelRequest(input: {
    step: number;
    messages: readonly ChatMessage[];
    configuredToolNames?: readonly string[];
    stagedToolNames?: readonly string[];
  }): void;
  resumeModelResponse(input: {
    step: number;
    messages: readonly ChatMessage[];
    content: string;
    reasoningContent?: string;
    finishReason?: string;
    toolCalls: readonly LlmToolCall[];
  }): void;
  recordModelResponse(input: {
    step: number;
    content: string;
    reasoningContent?: string;
    finishReason?: string;
    toolCalls: readonly LlmToolCall[];
    usage?: ChatCompletionUsage;
    cost?: {
      estimatedUsd: number;
      inputUsd?: number;
      outputUsd?: number;
      currency: "USD";
      pricingUnit: "per_million_tokens";
    };
  }): void;
  recordModelError(step: number, error: unknown): void;
  recordToolCall(input: {
    step: number;
    callId: string;
    toolName: string;
    providerToolName: string;
    arguments: Record<string, unknown>;
  }): void;
  recordToolResult(input: {
    step: number;
    callId: string;
    toolName: string;
    ok: boolean;
    summary: string;
    error?: string;
    resultRef?: { resultId: string; path: string; bytes: number; sha256: string };
    durationMs?: number;
    variableUpdates?: Array<{ variableName: string; value: unknown }>;
    modelMessage: ChatMessage;
  }): void;
  endStep(step: number, status?: "completed" | "failed" | "canceled"): void;
  finish(status: PlatformAgentRuntimeSessionStatus, error?: string, answer?: string): void;
  snapshot(): PlatformAgentRuntimeSessionSnapshot;
}

export interface PlatformAgentRuntimeSessionOptions {
  sessionId?: string;
  now?: () => Date;
  maxBytes?: number;
}

function jsonClone<T>(value: T): T {
  const serialized = JSON.stringify(value);
  if (serialized === undefined) throw new Error("Agent runtime session event must be lossless JSON");
  return JSON.parse(serialized) as T;
}

function deepFreeze<T>(value: T): T {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const nested of Object.values(value as Record<string, unknown>)) deepFreeze(nested);
  return value;
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, nested]) => `${JSON.stringify(key)}:${stableJson(nested)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

function runtimeMessage(message: ChatMessage): PlatformAgentRuntimeSessionMessage {
  return jsonClone(message);
}

function chatMessage(message: PlatformAgentRuntimeSessionMessage): ChatMessage {
  return jsonClone(message) as ChatMessage;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function createSessionState(
  sessionId: string,
  seed: readonly PlatformAgentRuntimeSessionEvent[],
  options: PlatformAgentRuntimeSessionOptions
): PlatformAgentRuntimeSession {
  const events: PlatformAgentRuntimeSessionEvent[] = seed.map((event) => deepFreeze(jsonClone(event)));
  const messages: PlatformAgentRuntimeSessionMessage[] = events
    .filter((event): event is Extract<PlatformAgentRuntimeSessionEvent, { type: "message/append" }> =>
      event.type === "message/append"
    )
    .map((event) => event.payload.message);
  let bytes = events.reduce((total, event) => total + Buffer.byteLength(JSON.stringify(event), "utf8"), 0);
  let openStep = events.reduce<number | undefined>((current, event) => {
    if (event.type === "step/start") return event.payload.step;
    if (event.type === "step/end" && current === event.payload.step) return undefined;
    return current;
  }, undefined);
  let finished = events.some((event) => event.type === "session/end");
  const maxBytes = Math.max(1, Math.trunc(options.maxBytes ?? DEFAULT_RUNTIME_SESSION_MAX_BYTES));
  const now = options.now ?? (() => new Date());

  const append = <K extends PlatformAgentRuntimeSessionEventType>(
    type: K,
    payload: PlatformAgentRuntimeSessionEventPayloadMap[K]
  ): PlatformAgentRuntimeSessionEvent => {
    if (finished) throw new Error("Agent runtime session is finished");
    const event = deepFreeze(jsonClone({
      schemaVersion: PLATFORM_AGENT_RUNTIME_SESSION_SCHEMA_VERSION,
      seq: events.length + 1,
      time: now().toISOString(),
      type,
      payload
    })) as PlatformAgentRuntimeSessionEvent;
    const eventBytes = Buffer.byteLength(JSON.stringify(event), "utf8");
    if (bytes + eventBytes > maxBytes) {
      throw new Error(`Agent runtime session exceeds ${maxBytes} durable bytes`);
    }
    events.push(event);
    bytes += eventBytes;
    if (type === "message/append") {
      messages.push((event as Extract<PlatformAgentRuntimeSessionEvent, { type: "message/append" }>).payload.message);
    }
    if (type === "session/end") finished = true;
    return event;
  };

  const endStep = (step: number, status: "completed" | "failed" | "canceled" = "completed"): void => {
    if (openStep === undefined) return;
    if (openStep !== step) throw new Error(`Agent runtime session step ${openStep} is open, not ${step}`);
    append("step/end", { turn: 1, step, status });
    openStep = undefined;
  };

  return {
    id: sessionId,
    get events() {
      return Object.freeze([...events]);
    },
    get bytes() {
      return bytes;
    },
    append,
    synchronizeMessages: (nextMessages, source = "initial") => {
      if (messages.length > nextMessages.length) {
        throw new Error("Agent runtime model history removed a durable message");
      }
      for (let index = 0; index < messages.length; index += 1) {
        if (stableJson(messages[index]) !== stableJson(runtimeMessage(nextMessages[index]!))) {
          throw new Error(`Agent runtime model history diverged at message ${index}`);
        }
      }
      for (const message of nextMessages.slice(messages.length)) {
        append("message/append", {
          turn: 1,
          ...(openStep !== undefined ? { step: openStep } : {}),
          source,
          message: runtimeMessage(message)
        });
      }
    },
    deriveMessages: () => messages.map(chatMessage),
    startToolStep: (input) => {
      if(openStep!==undefined)throw new Error(`Agent runtime session step ${openStep} is still open`);
      const step=Math.max(1,Math.trunc(input.step));
      append("step/start",{turn:1,step});openStep=step;
      try{
        if(messages.length>input.messages.length)throw new Error("Agent runtime model history removed a durable message");
        for(let index=0;index<messages.length;index++)if(stableJson(messages[index])!==stableJson(runtimeMessage(input.messages[index]!)))
          throw new Error(`Agent runtime model history diverged at message ${index}`);
        for(const message of input.messages.slice(messages.length))append("message/append",{turn:1,step,source:"injected",message:runtimeMessage(message)});
      }catch(error){endStep(step,"failed");throw error;}
    },
    startModelRequest: (input) => {
      if (openStep !== undefined) {
        throw new Error(`Agent runtime session step ${openStep} is still open`);
      }
      const step = Math.max(1, Math.trunc(input.step));
      append("step/start", { turn: 1, step });
      openStep = step;
      try {
        const source: PlatformAgentRuntimeSessionMessageSource = step === 1 ? "initial" : "injected";
        const session = messages.length;
        // Synchronization is intentionally performed after step/start so newly
        // admitted messages are attributed to the request that consumes them.
        if (messages.length > input.messages.length) {
          throw new Error("Agent runtime model history removed a durable message");
        }
        for (let index = 0; index < session; index += 1) {
          if (stableJson(messages[index]) !== stableJson(runtimeMessage(input.messages[index]!))) {
            throw new Error(`Agent runtime model history diverged at message ${index}`);
          }
        }
        for (const message of input.messages.slice(messages.length)) {
          append("message/append", { turn: 1, step, source, message: runtimeMessage(message) });
        }
        if (messages.length !== input.messages.length) {
          throw new Error("Agent runtime model-visible history is not reconstructable from session events");
        }
        append("model/request", {
          turn: 1,
          step,
          messageCount: messages.length,
          configuredToolNames: [...(input.configuredToolNames ?? [])],
          stagedToolNames: [...(input.stagedToolNames ?? [])]
        });
      } catch (error) {
        endStep(step, "failed");
        throw error;
      }
    },
    resumeModelResponse: (input) => {
      if (openStep !== undefined) {
        throw new Error(`Agent runtime session step ${openStep} is still open`);
      }
      if (!input.toolCalls.length) {
        throw new Error("Agent runtime resumed model response must contain a tool call");
      }
      const step = Math.max(1, Math.trunc(input.step));
      append("step/start", { turn: 1, step });
      openStep = step;
      try {
        if (messages.length > input.messages.length) {
          throw new Error("Agent runtime model history removed a durable message");
        }
        for (let index = 0; index < messages.length; index += 1) {
          if (stableJson(messages[index]) !== stableJson(runtimeMessage(input.messages[index]!))) {
            throw new Error(`Agent runtime model history diverged at message ${index}`);
          }
        }
        for (const message of input.messages.slice(messages.length)) {
          append("message/append", {
            turn: 1,
            step,
            source: "resume",
            message: runtimeMessage(message)
          });
        }
        append("model/response", {
          turn: 1,
          step,
          content: input.content,
          ...(input.reasoningContent ? { reasoningContent: input.reasoningContent } : {}),
          ...(input.finishReason ? { finishReason: input.finishReason } : {}),
          toolCallCount: input.toolCalls.length,
          toolCalls: input.toolCalls.map((call) => ({
            id: call.id,
            name: call.name,
            arguments: jsonClone(call.arguments),
            ...(call.rawArguments ? { rawArguments: call.rawArguments } : {})
          })),
          resumed: true
        });
      } catch (error) {
        endStep(step, "failed");
        throw error;
      }
    },
    recordModelResponse: (input) => {
      if (openStep !== input.step) throw new Error(`Agent runtime session step ${input.step} is not open`);
      append("model/response", {
        turn: 1,
        step: input.step,
        content: input.content,
        ...(input.reasoningContent ? { reasoningContent: input.reasoningContent } : {}),
        ...(input.finishReason ? { finishReason: input.finishReason } : {}),
        toolCallCount: input.toolCalls.length,
        toolCalls: input.toolCalls.map((call) => ({
          id: call.id,
          name: call.name,
          arguments: jsonClone(call.arguments),
          ...(call.rawArguments ? { rawArguments: call.rawArguments } : {})
        })),
        ...(input.usage ? { usage: jsonClone(input.usage) } : {}),
        ...(input.cost ? { cost: jsonClone(input.cost) } : {})
      });
      if (!input.toolCalls.length) endStep(input.step);
    },
    recordModelError: (step, error) => {
      if (openStep !== step) return;
      append("model/error", { turn: 1, step, error: errorMessage(error) });
      endStep(step, "failed");
    },
    recordToolCall: (input) => {
      if (openStep !== input.step) throw new Error(`Agent runtime session step ${input.step} is not open`);
      append("tool/call", {
        turn: 1,
        step: input.step,
        callId: input.callId,
        toolName: input.toolName,
        providerToolName: input.providerToolName,
        arguments: jsonClone(input.arguments)
      });
    },
    recordToolResult: (input) => {
      if (openStep !== input.step) throw new Error(`Agent runtime session step ${input.step} is not open`);
      append("tool/result", {
        turn: 1,
        step: input.step,
        callId: input.callId,
        toolName: input.toolName,
        ok: input.ok,
        summary: input.summary,
        ...(input.error ? { error: input.error } : {}),
        ...(input.resultRef ? { resultRef: jsonClone(input.resultRef) } : {}),
        ...(input.durationMs !== undefined ? { durationMs: input.durationMs } : {}),
        ...(input.variableUpdates?.length ? { variableUpdates: jsonClone(input.variableUpdates) } : {})
      });
      append("message/append", {
        turn: 1,
        step: input.step,
        source: "tool",
        message: runtimeMessage(input.modelMessage)
      });
    },
    endStep,
    finish: (status, error, answer) => {
      if (finished) return;
      if (openStep !== undefined) endStep(openStep, status === "canceled" ? "canceled" : status === "failed" ? "failed" : "completed");
      append("turn/end", { turn: 1, status });
      append("session/end", {
        status,
        ...(error ? { error } : {}),
        ...(answer ? { answer } : {})
      });
    },
    snapshot: () => ({
      schemaVersion: PLATFORM_AGENT_RUNTIME_SESSION_SCHEMA_VERSION,
      sessionId,
      events: events.map((event) => jsonClone(event))
    })
  };
}

export function createPlatformAgentRuntimeSession(
  scope: PlatformAgentRuntimeSessionScope,
  options: PlatformAgentRuntimeSessionOptions = {}
): PlatformAgentRuntimeSession {
  const session = createSessionState(options.sessionId ?? randomUUID(), [], options);
  session.append("session/start", scope);
  session.append("turn/start", { turn: 1 });
  return session;
}

export function restorePlatformAgentRuntimeSession(
  snapshot: PlatformAgentRuntimeSessionSnapshot,
  options: Omit<PlatformAgentRuntimeSessionOptions, "sessionId"> = {}
): PlatformAgentRuntimeSession {
  if (snapshot.schemaVersion !== PLATFORM_AGENT_RUNTIME_SESSION_SCHEMA_VERSION) {
    throw new Error(`Unsupported Agent runtime session schema: ${snapshot.schemaVersion}`);
  }
  if (!snapshot.sessionId.trim()) throw new Error("Agent runtime session id is required");
  if (!snapshot.events.length) throw new Error("Agent runtime session must contain session/start");
  let openStep: number | undefined;
  let turnStarted = false;
  let turnEnded = false;
  snapshot.events.forEach((event, index) => {
    if (event.schemaVersion !== PLATFORM_AGENT_RUNTIME_SESSION_SCHEMA_VERSION) {
      throw new Error(`Unsupported Agent runtime session event schema at sequence ${index + 1}`);
    }
    if (event.seq !== index + 1) {
      throw new Error(`Agent runtime session sequence must be contiguous at ${index + 1}`);
    }
    if (!Number.isFinite(Date.parse(event.time))) {
      throw new Error(`Agent runtime session event time is invalid at sequence ${index + 1}`);
    }
    if (!RUNTIME_SESSION_EVENT_TYPES.has(event.type) || !event.payload || typeof event.payload !== "object") {
      throw new Error(`Agent runtime session event is malformed at sequence ${index + 1}`);
    }
    if (index === 0 && event.type !== "session/start") {
      throw new Error("Agent runtime session must start with session/start");
    }
    if (index > 0 && event.type === "session/start") {
      throw new Error("Agent runtime session contains multiple session/start events");
    }
    if (event.type === "turn/start") {
      if (turnStarted || turnEnded) throw new Error("Agent runtime session contains an invalid turn/start event");
      turnStarted = true;
    } else if (index > 0 && !turnStarted) {
      throw new Error("Agent runtime session must start turn 1 before recording runtime events");
    }
    if (event.type === "step/start") {
      if (openStep !== undefined || turnEnded) throw new Error("Agent runtime session contains overlapping model steps");
      openStep = event.payload.step;
    } else if (event.type === "step/end") {
      if (openStep !== event.payload.step) throw new Error("Agent runtime session closes a model step that is not open");
      openStep = undefined;
    } else if (
      event.type === "model/request" ||
      event.type === "model/response" ||
      event.type === "model/error" ||
      event.type === "tool/call" ||
      event.type === "tool/result"
    ) {
      if (openStep !== event.payload.step) throw new Error("Agent runtime session event is outside its model step");
    }
    if (event.type === "turn/end") {
      if (openStep !== undefined || turnEnded) throw new Error("Agent runtime session turn ended with invalid step state");
      turnEnded = true;
    }
    if (event.type === "session/end") {
      if (!turnEnded || index !== snapshot.events.length - 1) {
        throw new Error("Agent runtime session/end must be the final event after turn/end");
      }
    } else if (turnEnded && event.type !== "turn/end") {
      throw new Error("Agent runtime session contains events after turn/end");
    }
  });
  return createSessionState(snapshot.sessionId, snapshot.events, options);
}
