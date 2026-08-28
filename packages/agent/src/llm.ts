import type { ProviderConfig } from "./config.js";
import { ensureDirectConnectionForLocalModelEndpoint } from "./model_endpoint_network.js";

export class LlmError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LlmError";
  }
}

export interface LlmToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
  rawArguments?: string;
}

export interface LlmToolDefinition {
  type: "function";
  function: {
    name: string;
    description?: string;
    parameters?: Record<string, unknown>;
  };
}

export type ChatMessageContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string; detail?: "auto" | "low" | "high" } }
  | { type: "input_audio"; input_audio: { data: string; format: string } }
  | { type: "audio_url"; audio_url: { url: string } }
  | { type: "video_url"; video_url: { url: string } };

export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  /** OpenAI-compatible multimodal content. When present it is sent instead of content. */
  contentParts?: ChatMessageContentPart[];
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

export interface ChatCompletionOptions {
  tools?: LlmToolDefinition[];
  toolChoice?: "auto" | "none";
  parallelToolCalls?: boolean;
  signal?: AbortSignal;
  thinkingMode?: "enabled" | "disabled";
  responseFormat?: ChatCompletionResponseFormat;
  modalities?: Array<"text" | "audio">;
  audio?: {
    voice: string;
    format: string;
  };
}

export type ChatCompletionResponseFormat =
  | { type: "json_object" }
  | {
      type: "json_schema";
      json_schema: {
        name: string;
        strict?: boolean;
        schema: Record<string, unknown>;
      };
    };

export interface ChatCompletionUsage {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
}

export interface ChatCompletionResult {
  content: string;
  reasoningContent?: string;
  toolCalls: LlmToolCall[];
  finishReason?: string;
  usage?: ChatCompletionUsage;
  audio?: {
    id?: string;
    data?: string;
    expiresAt?: number;
    transcript?: string;
  };
}

export class OpenAICompatibleChat {
  constructor(private config: ProviderConfig) {}

  async complete(messages: ChatMessage[], options: ChatCompletionOptions = {}): Promise<string> {
    return (await this.completeWithTools(messages, options)).content;
  }

  async completeWithTools(messages: ChatMessage[], options: ChatCompletionOptions = {}): Promise<ChatCompletionResult> {
    switch (this.config.provider) {
      case "azure_openai":
        return this.completeAzureOpenAI(messages, options);
      case "anthropic":
        return this.completeAnthropic(messages, options);
      case "google":
        return this.completeGoogle(messages, options);
      case "openai_mimo":
        return this.completeOpenAIMiMo(messages, options);
      case "openai":
      case "openai_compatible":
      case "local":
      default:
        return this.completeOpenAICompatible(messages, options);
    }
  }

  private async completeOpenAICompatible(messages: ChatMessage[], options: ChatCompletionOptions): Promise<ChatCompletionResult> {
    const endpoint = openAICompatibleEndpoint(this.config.apiBase);
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json"
    };
    if (this.config.apiKey) {
      if (this.config.authMode === "api_key_header") headers["api-key"] = this.config.apiKey;
      else headers.Authorization = `Bearer ${this.config.apiKey}`;
    }
    if (!this.config.apiKey && this.config.provider !== "local" && this.config.authMode !== "none") {
      throw new LlmError(`Missing API key for ${this.config.name || this.config.provider}`);
    }

    const thinkingMode = options.thinkingMode ?? this.config.thinkingMode;
    const parsed = await this.postJson<OpenAIChatCompletionResponse>(endpoint, headers, {
      model: this.config.model,
      messages: normalizeOpenAiMessages(messages),
      ...(options.tools?.length
        ? {
            tools: options.tools,
            tool_choice: options.toolChoice ?? "auto",
            ...(options.parallelToolCalls === false ? { parallel_tool_calls: false } : {})
          }
        : {}),
      temperature: this.config.temperature,
      max_tokens: this.config.maxTokens,
      ...(thinkingMode ? { thinking: { type: thinkingMode } } : {}),
      ...(this.config.chatTemplateThinkingControl && thinkingMode
        ? { chat_template_kwargs: { enable_thinking: thinkingMode === "enabled" } }
        : {}),
      ...(options.responseFormat ? { response_format: options.responseFormat } : {}),
      ...(options.modalities?.length ? { modalities: options.modalities } : {}),
      ...(options.audio ? { audio: options.audio } : {}),
      stream: false
    }, options.signal);
    return parseOpenAIChatCompletion(parsed);
  }

  private async completeOpenAIMiMo(messages: ChatMessage[], options: ChatCompletionOptions): Promise<ChatCompletionResult> {
    if (!this.config.apiKey) throw new LlmError("Missing API key for openai_mimo");
    const thinkingMode = options.thinkingMode ?? this.config.thinkingMode;
    const parsed = await this.postJson<OpenAIChatCompletionResponse>(openAICompatibleEndpoint(this.config.apiBase), {
      "api-key": this.config.apiKey,
      "Content-Type": "application/json",
      Accept: "application/json"
    }, {
      model: this.config.model,
      messages: normalizeMiMoMessages(messages),
      ...(options.tools?.length
        ? {
            tools: options.tools,
            tool_choice: options.toolChoice ?? "auto",
            ...(options.parallelToolCalls === false ? { parallel_tool_calls: false } : {})
          }
        : {}),
      temperature: this.config.temperature,
      max_completion_tokens: this.config.maxTokens,
      ...(thinkingMode ? { thinking: { type: thinkingMode } } : {}),
      ...(options.responseFormat ? { response_format: options.responseFormat } : {}),
      stream: false
    }, options.signal);
    return parseOpenAIChatCompletion(parsed);
  }

  private async completeAzureOpenAI(messages: ChatMessage[], options: ChatCompletionOptions): Promise<ChatCompletionResult> {
    if (!this.config.apiKey) throw new LlmError("Missing API key for azure_openai");
    const endpoint = azureOpenAIEndpoint(this.config);
    const parsed = await this.postJson<OpenAIChatCompletionResponse>(endpoint, {
      "api-key": this.config.apiKey,
      "Content-Type": "application/json",
      Accept: "application/json"
    }, {
      messages: normalizeOpenAiMessages(messages),
      ...(options.tools?.length
        ? {
            tools: options.tools,
            tool_choice: options.toolChoice ?? "auto",
            ...(options.parallelToolCalls === false ? { parallel_tool_calls: false } : {})
          }
        : {}),
      temperature: this.config.temperature,
      max_tokens: this.config.maxTokens,
      ...(options.responseFormat ? { response_format: options.responseFormat } : {}),
      stream: false
    }, options.signal);
    return parseOpenAIChatCompletion(parsed);
  }

  private async completeAnthropic(messages: ChatMessage[], options: ChatCompletionOptions = {}): Promise<ChatCompletionResult> {
    if (!this.config.apiKey) throw new LlmError("Missing API key for anthropic");
    const system = messages.filter((message) => message.role === "system").map((message) => message.content).join("\n\n");
    const anthropicMessages = messages
      .filter((message) => message.role !== "system")
      .map((message) => anthropicMessageFromChatMessage(message));
    if (!anthropicMessages.length) {
      anthropicMessages.push({ role: "user", content: system || "Reply with a concise response." });
    }
    const parsed = await this.postJson<AnthropicMessagesResponse>(anthropicEndpoint(this.config.apiBase), {
      "x-api-key": this.config.apiKey,
      "anthropic-version": this.config.apiVersion || process.env.ANTHROPIC_VERSION || "2023-06-01",
      "Content-Type": "application/json",
      Accept: "application/json"
    }, {
      model: this.config.model,
      system: system || undefined,
      messages: anthropicMessages,
      ...(options.tools?.length && options.toolChoice !== "none"
        ? {
            tools: options.tools.map((tool) => ({
              name: tool.function.name,
              description: tool.function.description,
              input_schema: tool.function.parameters ?? { type: "object" }
            })),
            tool_choice: { type: "auto" }
          }
        : {}),
      temperature: this.config.temperature,
      max_tokens: this.config.maxTokens
    }, options.signal);
    return parseAnthropicMessagesResponse(parsed);
  }

  private async completeGoogle(messages: ChatMessage[], options: ChatCompletionOptions = {}): Promise<ChatCompletionResult> {
    if (!this.config.apiKey) throw new LlmError("Missing API key for google");
    const endpoint = googleGenerateContentEndpoint(this.config);
    const system = messages.filter((message) => message.role === "system").map((message) => message.content).join("\n\n");
    const contents = googleContentsFromChatMessages(messages);
    if (!contents.length) {
      contents.push({ role: "user", parts: [{ text: system || "Reply with a concise response." }] });
    }
    const parsed = await this.postJson<GoogleGenerateContentResponse>(endpoint, {
      "x-goog-api-key": this.config.apiKey,
      "Content-Type": "application/json",
      Accept: "application/json"
    }, {
      contents,
      systemInstruction: system ? { parts: [{ text: system }] } : undefined,
      generationConfig: {
        temperature: this.config.temperature,
        maxOutputTokens: this.config.maxTokens
      },
      ...(options.tools?.length && options.toolChoice !== "none"
        ? {
            tools: [{
              functionDeclarations: options.tools.map((tool) => ({
                name: tool.function.name,
                ...(tool.function.description ? { description: tool.function.description } : {}),
                parameters: tool.function.parameters ?? { type: "object" }
              }))
            }],
            toolConfig: { functionCallingConfig: { mode: "AUTO" } }
          }
        : {})
    }, options.signal);
    const candidate = parsed.candidates?.[0];
    const parts = candidate?.content?.parts ?? [];
    const content = parts.flatMap((part) => typeof part.text === "string" ? [part.text] : []).join("\n").trim();
    const toolCalls = parts.flatMap((part, index): LlmToolCall[] => {
      const call = part.functionCall;
      if (!call || typeof call.name !== "string") return [];
      const args = call.args && typeof call.args === "object" && !Array.isArray(call.args)
        ? call.args
        : {};
      return [{
        id: call.id || `google-tool-call-${index + 1}`,
        name: call.name,
        arguments: args,
        rawArguments: JSON.stringify(args)
      }];
    });
    if (!content && !toolCalls.length) throw new Error("Missing candidates[0].content parts");
    return {
      content,
      toolCalls,
      ...(candidate?.finishReason ? { finishReason: candidate.finishReason } : {}),
      usage: normalizeTokenUsage({
        inputTokens: parsed.usageMetadata?.promptTokenCount,
        outputTokens: parsed.usageMetadata?.candidatesTokenCount,
        totalTokens: parsed.usageMetadata?.totalTokenCount
      })
    };
  }

  private async postJson<T>(
    endpoint: string,
    headers: Record<string, string>,
    body: unknown,
    signal?: AbortSignal
  ): Promise<T> {
    ensureDirectConnectionForLocalModelEndpoint(endpoint);
    let lastError: unknown;
    for (let attempt = 1; attempt <= this.config.maxRetries; attempt += 1) {
      const controller = new AbortController();
      const abortFromCaller = () => controller.abort(signal?.reason);
      if (signal?.aborted) controller.abort(signal.reason);
      signal?.addEventListener("abort", abortFromCaller, { once: true });
      const timer = setTimeout(() => controller.abort(), this.config.timeoutMs);
      try {
        const response = await fetch(endpoint, {
          method: "POST",
          headers,
          body: JSON.stringify(body),
          signal: controller.signal
        });
        const text = await response.text();
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}: ${text.slice(0, 500)}`);
        }
        return JSON.parse(text) as T;
      } catch (error) {
        lastError = error;
        if (signal?.aborted) break;
        if (attempt >= this.config.maxRetries) break;
        await new Promise((resolve) => setTimeout(resolve, Math.min(2000 * attempt, 8000)));
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener("abort", abortFromCaller);
      }
    }
    throw new LlmError(lastError instanceof Error ? lastError.message : String(lastError));
  }
}

function openAICompatibleEndpoint(apiBase: string): string {
  const base = apiBase.replace(/\/$/, "");
  return base.endsWith("/chat/completions") ? base : `${base}/chat/completions`;
}

interface OpenAIChatCompletionResponse {
  choices?: Array<{
    finish_reason?: string;
      message?: {
      content?: string | null;
      reasoning_content?: string | null;
      audio?: {
        id?: string;
        data?: string;
        expires_at?: number;
        transcript?: string;
      } | null;
      tool_calls?: Array<{
        id?: string;
        type?: string;
        function?: {
          name?: string;
          arguments?: string;
        };
      }>;
    };
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
}

function finiteTokenCount(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.trunc(value)
    : undefined;
}

function normalizeTokenUsage(usage: ChatCompletionUsage | undefined): ChatCompletionUsage | undefined {
  const inputTokens = finiteTokenCount(usage?.inputTokens);
  const outputTokens = finiteTokenCount(usage?.outputTokens);
  const totalTokens = finiteTokenCount(usage?.totalTokens)
    ?? (inputTokens !== undefined || outputTokens !== undefined
      ? (inputTokens ?? 0) + (outputTokens ?? 0)
      : undefined);
  return inputTokens !== undefined || outputTokens !== undefined || totalTokens !== undefined
    ? {
        ...(inputTokens !== undefined ? { inputTokens } : {}),
        ...(outputTokens !== undefined ? { outputTokens } : {}),
        ...(totalTokens !== undefined ? { totalTokens } : {})
      }
    : undefined;
}

function normalizeOpenAiMessages(messages: ChatMessage[]): Array<Record<string, unknown>> {
  return messages.map((message) => ({
    role: message.role,
    content: message.contentParts?.length ? message.contentParts : message.content,
    ...(message.reasoningContent ? { reasoning_content: message.reasoningContent } : {}),
    ...(message.tool_call_id ? { tool_call_id: message.tool_call_id } : {}),
    ...(message.tool_calls?.length ? { tool_calls: message.tool_calls } : {})
  }));
}

function normalizeMiMoMessages(messages: ChatMessage[]): Array<Record<string, unknown>> {
  return messages.map((message) => ({
    role: message.role,
    content: message.contentParts?.length
      ? message.contentParts.map((part) => {
          if (part.type !== "input_audio") return part;
          const data = part.input_audio.data.startsWith("data:")
            ? part.input_audio.data
            : `data:${audioMimeType(part.input_audio.format)};base64,${part.input_audio.data}`;
          return { type: "input_audio", input_audio: { data } };
        })
      : message.content,
    ...(message.reasoningContent ? { reasoning_content: message.reasoningContent } : {}),
    ...(message.tool_call_id ? { tool_call_id: message.tool_call_id } : {}),
    ...(message.tool_calls ? { tool_calls: message.tool_calls } : {})
  }));
}

function audioMimeType(format: string): string {
  const normalized = format.trim().toLowerCase();
  if (normalized === "mp3") return "audio/mpeg";
  if (normalized === "m4a") return "audio/mp4";
  if (normalized === "aac") return "audio/aac";
  if (normalized === "webm") return "audio/webm";
  if (normalized === "opus") return "audio/ogg; codecs=opus";
  if (normalized === "ogg") return "audio/ogg";
  if (normalized === "flac") return "audio/flac";
  return "audio/wav";
}

function parseToolArguments(raw: string | undefined): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("tool arguments must be a JSON object");
    }
    return parsed as Record<string, unknown>;
  } catch (error) {
    throw new LlmError(`Model returned invalid tool arguments: ${error instanceof Error ? error.message : "invalid JSON"}`);
  }
}

function parseOpenAIChatCompletion(parsed: OpenAIChatCompletionResponse): ChatCompletionResult {
  const choice = parsed.choices?.[0];
  const message = choice?.message;
  const toolCalls = (message?.tool_calls ?? []).flatMap((call, index): LlmToolCall[] => {
    if (call.type && call.type !== "function") return [];
    const name = call.function?.name;
    if (!name) return [];
    const rawArguments = call.function?.arguments ?? "{}";
    return [{
      id: call.id || `tool-call-${index + 1}`,
      name,
      arguments: parseToolArguments(rawArguments),
      rawArguments
    }];
  });
  const content = typeof message?.content === "string" ? message.content : "";
  const reasoningContent = typeof message?.reasoning_content === "string" ? message.reasoning_content : "";
  const audio = message?.audio && typeof message.audio === "object"
    ? {
        ...(typeof message.audio.id === "string" ? { id: message.audio.id } : {}),
        ...(typeof message.audio.data === "string" ? { data: message.audio.data } : {}),
        ...(typeof message.audio.expires_at === "number" ? { expiresAt: message.audio.expires_at } : {}),
        ...(typeof message.audio.transcript === "string" ? { transcript: message.audio.transcript } : {})
      }
    : undefined;
  if (!content && !toolCalls.length && !audio && !message) throw new Error("Missing choices[0].message");
  const usage = normalizeTokenUsage({
    inputTokens: parsed.usage?.prompt_tokens,
    outputTokens: parsed.usage?.completion_tokens,
    totalTokens: parsed.usage?.total_tokens
  });
  return {
    content,
    ...(reasoningContent ? { reasoningContent } : {}),
    toolCalls,
    ...(audio ? { audio } : {}),
    ...(choice?.finish_reason ? { finishReason: choice.finish_reason } : {}),
    ...(usage ? { usage } : {})
  };
}

type AnthropicMessageContent =
  | string
  | Array<
    | { type: "text"; text: string }
    | { type: "tool_use"; id: string; name: string; input: Record<string, unknown> }
    | { type: "tool_result"; tool_use_id: string; content: string }
  >;

interface AnthropicMessage {
  role: "user" | "assistant";
  content: AnthropicMessageContent;
}

interface AnthropicMessagesResponse {
  stop_reason?: string;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
  };
  content?: Array<{
    type?: string;
    text?: string;
    id?: string;
    name?: string;
    input?: unknown;
  }>;
}

function anthropicMessageFromChatMessage(message: ChatMessage): AnthropicMessage {
  if (message.role === "tool") {
    return {
      role: "user",
      content: [{
        type: "tool_result",
        tool_use_id: message.tool_call_id ?? "tool-call",
        content: message.content
      }]
    };
  }
  if (message.tool_calls?.length) {
    return {
      role: "assistant",
      content: [
        ...(message.content ? [{ type: "text" as const, text: message.content }] : []),
        ...message.tool_calls.map((call) => ({
          type: "tool_use" as const,
          id: call.id,
          name: call.function.name,
          input: parseToolArguments(call.function.arguments)
        }))
      ]
    };
  }
  return {
    role: message.role === "assistant" ? "assistant" : "user",
    content: message.content
  };
}

function parseAnthropicMessagesResponse(parsed: AnthropicMessagesResponse): ChatCompletionResult {
  const content = parsed.content ?? [];
  const text = content
    .filter((part) => part.type === "text" && typeof part.text === "string")
    .map((part) => part.text)
    .join("\n")
    .trim();
  const toolCalls = content.flatMap((part, index): LlmToolCall[] => {
    if (part.type !== "tool_use" || typeof part.name !== "string") return [];
    const input = part.input && typeof part.input === "object" && !Array.isArray(part.input)
      ? part.input as Record<string, unknown>
      : {};
    return [{
      id: part.id || `tool-call-${index + 1}`,
      name: part.name,
      arguments: input,
      rawArguments: JSON.stringify(input)
    }];
  });
  if (!text && !toolCalls.length) throw new Error("Missing content[0].text");
  const usage = normalizeTokenUsage({
    inputTokens: parsed.usage?.input_tokens,
    outputTokens: parsed.usage?.output_tokens
  });
  return {
    content: text,
    toolCalls,
    ...(parsed.stop_reason ? { finishReason: parsed.stop_reason } : {}),
    ...(usage ? { usage } : {})
  };
}

interface GoogleContentPart {
  text?: string;
  functionCall?: {
    id?: string;
    name?: string;
    args?: Record<string, unknown>;
  };
  functionResponse?: {
    id?: string;
    name: string;
    response: Record<string, unknown>;
  };
}

interface GoogleGenerateContentResponse {
  candidates?: Array<{
    content?: { parts?: GoogleContentPart[] };
    finishReason?: string;
  }>;
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    totalTokenCount?: number;
  };
}

function googleContentsFromChatMessages(messages: ChatMessage[]): Array<{ role: "user" | "model"; parts: GoogleContentPart[] }> {
  const toolNamesByCallId = new Map<string, string>();
  for (const message of messages) {
    for (const call of message.tool_calls ?? []) toolNamesByCallId.set(call.id, call.function.name);
  }

  const contents: Array<{ role: "user" | "model"; parts: GoogleContentPart[] }> = [];
  for (const message of messages) {
    if (message.role === "system") continue;
    if (message.role === "tool") {
      const callId = message.tool_call_id;
      const name = callId ? toolNamesByCallId.get(callId) : undefined;
      if (!callId || !name) {
        throw new LlmError("Google tool responses require a matching assistant tool call id and name");
      }
      contents.push({
        role: "user",
        parts: [{
          functionResponse: {
            id: callId,
            name,
            response: googleFunctionResponse(message.content)
          }
        }]
      });
      continue;
    }
    if (message.tool_calls?.length) {
      contents.push({
        role: "model",
        parts: [
          ...(message.content ? [{ text: message.content }] : []),
          ...message.tool_calls.map((call) => ({
            functionCall: {
              id: call.id,
              name: call.function.name,
              args: parseToolArguments(call.function.arguments)
            }
          }))
        ]
      });
      continue;
    }
    contents.push({
      role: message.role === "assistant" ? "model" : "user",
      parts: [{ text: message.content }]
    });
  }
  return contents;
}

function googleFunctionResponse(content: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(content);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
  } catch {
    // Non-JSON tool results remain explicit structured output for Gemini.
  }
  return { result: content };
}

function azureOpenAIEndpoint(config: ProviderConfig): string {
  const base = config.apiBase.replace(/\/$/, "");
  const apiVersion = config.apiVersion || process.env.AZURE_OPENAI_API_VERSION || "2024-10-21";
  const separator = base.includes("?") ? "&" : "?";
  if (base.endsWith("/chat/completions")) {
    return base.includes("api-version=") ? base : `${base}${separator}api-version=${encodeURIComponent(apiVersion)}`;
  }
  const deployment = encodeURIComponent(config.model);
  return `${base}/openai/deployments/${deployment}/chat/completions?api-version=${encodeURIComponent(apiVersion)}`;
}

function anthropicEndpoint(apiBase: string): string {
  const base = apiBase.replace(/\/$/, "");
  return base.endsWith("/v1/messages") ? base : `${base}/v1/messages`;
}

function googleGenerateContentEndpoint(config: ProviderConfig): string {
  const base = config.apiBase.replace(/\/$/, "");
  if (base.includes(":generateContent")) {
    return base;
  }
  const modelPath = config.model.startsWith("models/") ? config.model : `models/${config.model}`;
  const encodedModelPath = modelPath.split("/").map((part) => encodeURIComponent(part)).join("/");
  return `${base}/${encodedModelPath}:generateContent`;
}
