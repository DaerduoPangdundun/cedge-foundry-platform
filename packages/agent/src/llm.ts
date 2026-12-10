import type { ProviderConfig } from "./config.js";
import { ensureDirectConnectionForLocalModelEndpoint } from "./model_endpoint_network.js";
import { separateLeadingReasoning } from "./reasoning.js";
import { googleFunctionJsonSchema } from "./google_json_schema.js";
import { beforeLlmHttpRequest, recordLlmProviderAttempt, runWithLlmExecutionBudget } from "./llm_execution_budget.js";
import { fetchLlmProviderWithEvidence } from "./llm_provider_attempt.js";

export class LlmError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LlmError";
  }
}

class LlmHttpResponseError extends LlmError {
  constructor(readonly status: number, readonly responseFormatUnsupported: boolean) {
    super(`HTTP ${status}: Model provider request failed`);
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
  /** Per-request output allowance. May lower, never raise, the configured limit. */
  maxOutputTokens?: number;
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

/** Opaque host adapters consume one conservative dispatch allowance, plus any
 * nested SDK requests. Stock SDK clients already meter themselves. */
export async function completeChatWithExecutionBudget(client:Pick<OpenAICompatibleChat,"completeWithTools">,messages:ChatMessage[],options:ChatCompletionOptions,outputLimit:number):Promise<ChatCompletionResult>{
  if(client instanceof OpenAICompatibleChat&&client.completeWithTools===OpenAICompatibleChat.prototype.completeWithTools)return client.completeWithTools(messages,options);
  return runWithLlmExecutionBudget(messages,options,outputLimit,async bounded=>{
    await beforeLlmHttpRequest(bounded.signal);return client.completeWithTools(messages,bounded);
  });
}

export class OpenAICompatibleChat {
  constructor(private config: ProviderConfig) {}

  private outputTokenLimit(options: ChatCompletionOptions): number {
    if (options.maxOutputTokens === undefined) return this.config.maxTokens;
    if (!Number.isSafeInteger(options.maxOutputTokens) || options.maxOutputTokens <= 0) {
      throw new LlmError("maxOutputTokens must be a positive integer");
    }
    return Math.min(this.config.maxTokens, options.maxOutputTokens);
  }

  async complete(messages: ChatMessage[], options: ChatCompletionOptions = {}): Promise<string> {
    return (await this.completeWithTools(messages, options)).content;
  }

  async completeWithTools(messages: ChatMessage[], options: ChatCompletionOptions = {}): Promise<ChatCompletionResult> {
    return runWithLlmExecutionBudget(messages, options, this.config.maxTokens, (budgetedOptions) => this.completeProvider(messages, budgetedOptions));
  }

  private async completeProvider(messages: ChatMessage[], options: ChatCompletionOptions): Promise<ChatCompletionResult> {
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
    // Radeon Cloud rejects the vendor-specific `thinking` field on its
    // OpenAI route. Keep this translation scoped to that endpoint.
    const apiUrl = new URL(this.config.apiBase);
    const radeonThinking = apiUrl.hostname === "developer.amd.com.cn"
      && /^\/radeon\/api\/v1(?:\/|$)/u.test(apiUrl.pathname);
    const parsed = await this.postOpenAIChatJson(endpoint, headers, {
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
      max_tokens: this.outputTokenLimit(options),
      ...(thinkingMode
        ? radeonThinking
          // Radeon routes expose low/medium/high; `none` is rejected by some
          // upstream models. Low is the minimum effort, not a no-reasoning guarantee.
          ? { reasoning_effort: thinkingMode === "enabled" ? "medium" : "low" }
          : { thinking: { type: thinkingMode } }
        : {}),
      ...(!radeonThinking && this.config.chatTemplateThinkingControl && thinkingMode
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
    const parsed = await this.postOpenAIChatJson(openAICompatibleEndpoint(this.config.apiBase), {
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
      max_completion_tokens: this.outputTokenLimit(options),
      ...(thinkingMode ? { thinking: { type: thinkingMode } } : {}),
      ...(options.responseFormat ? { response_format: options.responseFormat } : {}),
      stream: false
    }, options.signal);
    return parseOpenAIChatCompletion(parsed);
  }

  private async completeAzureOpenAI(messages: ChatMessage[], options: ChatCompletionOptions): Promise<ChatCompletionResult> {
    if (!this.config.apiKey) throw new LlmError("Missing API key for azure_openai");
    const endpoint = azureOpenAIEndpoint(this.config);
    const parsed = await this.postOpenAIChatJson(endpoint, {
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
      max_tokens: this.outputTokenLimit(options),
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
      max_tokens: this.outputTokenLimit(options)
    }, options.signal);
    return parseAnthropicMessagesResponse(parsed);
  }

  private async completeGoogle(messages: ChatMessage[], options: ChatCompletionOptions = {}): Promise<ChatCompletionResult> {
    if (!this.config.apiKey) throw new LlmError("Missing API key for google");
    messages = googleTextMessages(messages);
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
        maxOutputTokens: this.outputTokenLimit(options)
      },
      ...(options.tools?.length && options.toolChoice !== "none"
        ? {
            tools: [{
              functionDeclarations: options.tools.map((tool) => ({
                name: tool.function.name,
                ...(tool.function.description ? { description: tool.function.description } : {}),
                parametersJsonSchema: googleFunctionJsonSchema(tool.function.parameters ?? { type: "object" })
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
    const serializedBody = JSON.stringify(body);
    let lastError: unknown;
    let authorityFailed = false;
    const authorize = async () => {
      try { await this.config.authorizeRequest?.(); }
      catch (error) { authorityFailed = true; throw error; }
    };
    const attemptLimit=Math.max(1,this.config.maxRetries);
    for (let attempt = 1; attempt <= attemptLimit; attempt += 1) {
      const controller = new AbortController();
      const abortFromCaller = () => controller.abort(signal?.reason);
      if (signal?.aborted) controller.abort(signal.reason);
      signal?.addEventListener("abort", abortFromCaller, { once: true });
      const timer = setTimeout(() => controller.abort(), this.config.timeoutMs);
      try {
        await authorize();
        await beforeLlmHttpRequest(controller.signal);
        const response = await fetchLlmProviderWithEvidence(this.config, endpoint, {
          method: "POST",
          headers,
          body: serializedBody,
          signal: controller.signal
        }, recordLlmProviderAttempt);
        const text = await response.text();
        if (!response.ok) {
          throw new LlmHttpResponseError(response.status, responseFormatUnavailable(text.slice(0, 500)));
        }
        await authorize();
        try { return JSON.parse(text) as T; }
        catch { throw new LlmError("Model provider returned invalid JSON"); }
      } catch (error) {
        if (authorityFailed) throw error;
        // Keep the first provider failure visible when a local guard refuses a
        // retry. Store status only: response bodies can contain sensitive data.
        if (error instanceof Error && lastError instanceof LlmHttpResponseError
          && ["AgentRuntimeProviderBudgetExceededError", "AgentRuntimeTokenBudgetExceededError", "AgentRuntimeBudgetExceededError"].includes(error.name)) {
          const details = (error as { details?: Record<string, unknown> }).details;
          Object.assign(error, { details: { ...details, previousProviderFailure: {
            httpStatus: lastError.status, completedHttpAttempts: attempt - 1, retryRequestSent: false
          } } });
          // Job errors persist message text; keep the safe upstream cause there too.
          error.message += ` (previous provider HTTP ${lastError.status}; retry not sent)`;
        }
        lastError = error;
        if (signal?.aborted) break;
        // A timeout/network loss or invalid successful response may already
        // have consumed inference. Never resend that prompt automatically.
        if (!(error instanceof LlmHttpResponseError) || ![408,429,500,502,503,504].includes(error.status)) break;
        if (attempt >= attemptLimit) break;
        await new Promise((resolve) => setTimeout(resolve, Math.min(2000 * attempt, 8000)));
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener("abort", abortFromCaller);
      }
    }
    if (lastError instanceof LlmError || lastError instanceof Error
      && ["AgentRuntimeProviderBudgetExceededError", "AgentRuntimeTokenBudgetExceededError", "AgentRuntimeBudgetExceededError"].includes(lastError.name)) throw lastError;
    throw new LlmError(lastError instanceof Error ? lastError.message : String(lastError));
  }

  private async postOpenAIChatJson(
    endpoint: string,
    headers: Record<string, string>,
    body: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<OpenAIChatCompletionResponse> {
    try {
      return await this.postJson<OpenAIChatCompletionResponse>(endpoint, headers, body, signal);
    } catch (error) {
      if (!("response_format" in body) || !(error instanceof LlmHttpResponseError && error.responseFormatUnsupported)) throw error;
      const { response_format: _unsupportedResponseFormat, ...fallbackBody } = body;
      return this.postJson<OpenAIChatCompletionResponse>(endpoint, headers, fallbackBody, signal);
    }
  }
}

function responseFormatUnavailable(message: string): boolean {
  return /response[_ ]format/iu.test(message)
    && /(unavailable|unsupported|not supported|does not support|invalid_request_error)/iu.test(message);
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
  const { content, reasoningContent } = separateLeadingReasoning(
    typeof message?.content === "string" ? message.content : "",
    typeof message?.reasoning_content === "string" ? message.reasoning_content : undefined
  );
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

function googleTextMessages(messages: ChatMessage[]): ChatMessage[] {
  return messages.map((message) => {
    if (!message.contentParts?.length) return message;
    const text: string[] = [];
    for (const part of message.contentParts) {
      if (part.type !== "text") {
        // This adapter currently serializes text and function calls only.
        // Reject before transport instead of paying for a request with omitted evidence.
        throw new LlmError(`Google native transport cannot serialize content part ${part.type}; no provider request was sent. Use a media-capable transport.`);
      }
      text.push(part.text);
    }
    return { ...message, content: text.join("\n") };
  });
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
