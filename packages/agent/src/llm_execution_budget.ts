import { AsyncLocalStorage } from "node:async_hooks";
import {currentLlmExecutionAccounting, type LlmExecutionAccounting} from "./llm_execution_accounting.js";
import type { ChatCompletionOptions, ChatCompletionUsage, ChatMessage } from "./llm.js";
import type { LlmProviderAttemptEvidence } from "./llm_provider_attempt.js";

type Usage = Required<ChatCompletionUsage>;
type TokenKind = "input" | "output" | "total";
export interface LlmExecutionBudgetLimits {
  maxProviderCalls: number;
  maxInputTokens?: number;
  maxOutputTokens?: number;
  maxTotalTokens?: number;
  maxWallClockMs?: number;
  signal?: AbortSignal;
}
export interface LlmExecutionBudgetSnapshot {
  coverage: "shared_sdk_clients";
  logicalCalls: number;
  httpAttempts: number;
  responsesWithUsage: number;
  responsesWithoutUsage: number;
  usage: Usage;
  pendingAllowance: Usage;
  unconfirmedAllowance: Usage;
  mediaTextEstimateOnly: boolean;
}
interface Ledger {
  limits: LlmExecutionBudgetLimits;
  signal: AbortSignal;
  closed: boolean;
  state: LlmExecutionBudgetSnapshot;
}
const scopes = new AsyncLocalStorage<Ledger[]>();
const requests = new AsyncLocalStorage<Reservation>();
const zero = (): Usage => ({ inputTokens: 0, outputTokens: 0, totalTokens: 0 });
const keys = ["inputTokens", "outputTokens", "totalTokens"] as const;
const limitKey = { input: "maxInputTokens", output: "maxOutputTokens", total: "maxTotalTokens" } as const;
const usageKey = { input: "inputTokens", output: "outputTokens", total: "totalTokens" } as const;
/** Standalone SDK consumers receive a root guard even without an Agent host.
 * This is per invocation, not a durable user quota or a model tokenizer. */
const DEFAULT_ROOT_MAX_INPUT_TOKENS = 65_536;
const DEFAULT_ROOT_MAX_HTTP_ATTEMPTS = 3;
function adjust(target: Usage, value: Usage, multiplier = 1): void {
  for (const key of keys) target[key] += value[key] * multiplier;
}
function snapshot(ledger: Ledger): LlmExecutionBudgetSnapshot {
  return structuredClone(ledger.state);
}
function budgetError(ledger: Ledger, kind: TokenKind | "provider_calls", used: number, limit: number, requestSent: boolean): Error {
  const error = new Error(`shared model execution ${kind} budget exceeded: ${used}/${limit}`);
  error.name = kind === "provider_calls" ? "AgentRuntimeProviderBudgetExceededError" : "AgentRuntimeTokenBudgetExceededError";
  return Object.assign(error, { status: 422, details: {
    code: "AGENT_SHARED_MODEL_BUDGET_EXCEEDED", budgetKind: kind, used, limit, requestSent,
    sharedModelBudget: snapshot(ledger)
  } });
}
function active(ledger: Ledger): void {
  ledger.signal.throwIfAborted();
  if (ledger.closed) throw new Error("Shared model execution scope is closed");
}
function committed(ledger: Ledger, kind: TokenKind): number {
  const key = usageKey[kind];
  return ledger.state.usage[key] + ledger.state.pendingAllowance[key] + ledger.state.unconfirmedAllowance[key];
}
function assertTokens(ledger: Ledger, extra: Usage, requestSent: boolean): void {
  for (const kind of ["input", "output", "total"] as const) {
    const limit = ledger.limits[limitKey[kind]];
    const used = committed(ledger, kind) + extra[usageKey[kind]];
    if (limit !== undefined && used > limit) throw budgetError(ledger, kind, used, limit, requestSent);
  }
}
export function sharedLlmExecutionBudgetSnapshot(): LlmExecutionBudgetSnapshot | undefined {
  const ledger = scopes.getStore()?.at(-1);
  return ledger ? snapshot(ledger) : undefined;
}
/** Scopes inherit their parent's limits; parallel children reserve synchronously. */
export async function withLlmExecutionBudget<T>(limits: LlmExecutionBudgetLimits, run: () => Promise<T>): Promise<{ result: T; budget: LlmExecutionBudgetSnapshot }> {
  for (const key of ["maxProviderCalls", "maxInputTokens", "maxOutputTokens", "maxTotalTokens", "maxWallClockMs"] as const) {
    if (limits[key] !== undefined && (!Number.isSafeInteger(limits[key]) || limits[key]! <= 0)) throw new Error(`${key} must be a positive integer`);
  }
  const controller = new AbortController();
  const signal = limits.signal ? AbortSignal.any([limits.signal, controller.signal]) : controller.signal;
  const ledger: Ledger = { limits: { ...limits }, signal, closed: false, state: {
    coverage: "shared_sdk_clients", logicalCalls: 0, httpAttempts: 0, responsesWithUsage: 0, responsesWithoutUsage: 0,
    usage: zero(), pendingAllowance: zero(), unconfirmedAllowance: zero(), mediaTextEstimateOnly: false
  } };
  const timeout = limits.maxWallClockMs === undefined ? undefined : setTimeout(() => {
    const error = new Error("shared model execution wall-clock budget exceeded");
    error.name = "AgentRuntimeBudgetExceededError";
    controller.abort(error);
  }, limits.maxWallClockMs);
  timeout?.unref();
  try {
    active(ledger);
    const result = await scopes.run([...(scopes.getStore() ?? []), ledger], run);
    return { result, budget: snapshot(ledger) };
  } catch (error) {
    if (error instanceof Error) {
      const details = (error as { details?: Record<string, unknown> }).details;
      if (ledger.state.logicalCalls || details?.code === "AGENT_SHARED_MODEL_BUDGET_EXCEEDED")
        Object.assign(error, { details: { ...details, sharedModelBudget: snapshot(ledger) } });
    }
    throw error;
  } finally {
    if (timeout) clearTimeout(timeout);
    ledger.closed = true;
    controller.abort(new Error("Shared model execution scope finished"));
  }
}
export function estimateLlmExecutionInput(messages: ChatMessage[], options: ChatCompletionOptions): { inputTokens: number; media: boolean } {
  let media = false;
  const textMessages = messages.map(message => ({
    role: message.role,
    content: message.contentParts?.length ? message.contentParts.flatMap(part => {
      if (part.type === "text") return [part.text];
      media = true;
      return [];
    }).join("\n") : message.content,
    tool_calls: message.tool_calls,
    tool_call_id: message.tool_call_id
  }));
  const text = JSON.stringify({ messages: textMessages, tools: options.toolChoice === "none" ? [] : options.tools,
    responseFormat: options.responseFormat });
  return { inputTokens: Math.ceil(Buffer.byteLength(text, "utf8") / 3) + messages.length * 24 + 64, media };
}
function knownUsage(usage?: ChatCompletionUsage): usage is Usage {
  if (!usage || !keys.every(key => Number.isSafeInteger(usage[key]) && usage[key]! >= 0)) return false;
  // Cache/reasoning subcounts do not reduce the three aggregate counters. An
  // inconsistent provider report is unknown usage and retains its allowance.
  const components = usage.inputTokens! + usage.outputTokens!;
  return Number.isSafeInteger(components) && usage.totalTokens! >= components;
}
class Reservation {
  readonly allowance: Usage;
  readonly providerAttempts: (LlmProviderAttemptEvidence | undefined)[] = [];
  attempts = 0;
  done = false;
  constructor(readonly ledgers: Ledger[], inputTokens: number, readonly maxOutputTokens: number,
    readonly host?: Awaited<ReturnType<LlmExecutionAccounting["open"]>>) {
    this.allowance = { inputTokens, outputTokens: maxOutputTokens, totalTokens: inputTokens + maxOutputTokens };
    for (const ledger of ledgers) adjust(ledger.state.pendingAllowance, this.allowance);
  }
  async beforeHttp(signal?: AbortSignal): Promise<void> {
    signal?.throwIfAborted();
    for (const ledger of this.ledgers) {
      active(ledger);
      if (ledger.state.httpAttempts >= ledger.limits.maxProviderCalls)
        throw budgetError(ledger, "provider_calls", ledger.state.httpAttempts + 1, ledger.limits.maxProviderCalls, false);
      if (this.attempts) assertTokens(ledger, this.allowance, false);
    }
    await this.host?.beforeHttp(signal);
    // Another asynchronous request may have consumed the local allowance while
    // the host was committing its durable reservation.
    signal?.throwIfAborted();
    for (const ledger of this.ledgers) {
      active(ledger);
      if (ledger.state.httpAttempts >= ledger.limits.maxProviderCalls)
        throw budgetError(ledger, "provider_calls", ledger.state.httpAttempts + 1, ledger.limits.maxProviderCalls, false);
      if (this.attempts) assertTokens(ledger, this.allowance, false);
    }
    for (const ledger of this.ledgers) {
      ledger.state.httpAttempts++;
      if (this.attempts) adjust(ledger.state.pendingAllowance, this.allowance);
    }
    this.attempts++;
  }
  settle(usage?: ChatCompletionUsage): void {
    if (this.done) return;
    this.done = true;
    const reserved = Math.max(1, this.attempts);
    for (const ledger of this.ledgers) {
      adjust(ledger.state.pendingAllowance, this.allowance, -reserved);
      const observed = this.attempts > 0 && knownUsage(usage);
      if (observed) {
        adjust(ledger.state.usage, usage);
        ledger.state.responsesWithUsage++;
      } else if (this.attempts) ledger.state.responsesWithoutUsage++;
      // A failed HTTP attempt may have consumed inference. Keep its allowance
      // separate from provider-reported usage; do not invent billed tokens.
      adjust(ledger.state.unconfirmedAllowance, this.allowance, this.attempts - (observed ? 1 : 0));
    }
    for (const ledger of this.ledgers) assertTokens(ledger, zero(), this.attempts > 0);
  }
}
export async function beforeLlmHttpRequest(signal?: AbortSignal): Promise<void> {
  await requests.getStore()?.beforeHttp(signal);
}

export function recordLlmProviderAttempt(evidence: LlmProviderAttemptEvidence): void {
  const reservation = requests.getStore();
  if (reservation?.host && reservation.attempts) {
    reservation.providerAttempts[reservation.attempts - 1] = evidence;
  }
}
/** Applied to every SDK model client, including clients constructed by nested Logic. */
export async function runWithLlmExecutionBudget<T extends { usage?: ChatCompletionUsage }>(
  messages: ChatMessage[], options: ChatCompletionOptions, configuredOutputLimit: number,
  run: (options: ChatCompletionOptions) => Promise<T>
): Promise<T> {
  const ledgers = scopes.getStore() ?? [];
  if (!ledgers.length) {
    const output = Math.min(configuredOutputLimit, options.maxOutputTokens ?? configuredOutputLimit);
    const { result } = await withLlmExecutionBudget({
      maxProviderCalls: DEFAULT_ROOT_MAX_HTTP_ATTEMPTS,
      maxInputTokens: DEFAULT_ROOT_MAX_INPUT_TOKENS,
      maxOutputTokens: output * DEFAULT_ROOT_MAX_HTTP_ATTEMPTS,
      maxTotalTokens: DEFAULT_ROOT_MAX_INPUT_TOKENS + output * DEFAULT_ROOT_MAX_HTTP_ATTEMPTS,
      ...(options.signal ? { signal: options.signal } : {})
    }, () => runWithLlmExecutionBudget(messages, options, configuredOutputLimit, run));
    return result;
  }
  for (const [name, value] of [["configured output limit", configuredOutputLimit], ["maxOutputTokens", options.maxOutputTokens]] as const) {
    if (value !== undefined && (!Number.isSafeInteger(value) || value <= 0)) throw new Error(`${name} must be a positive integer`);
  }
  options.signal?.throwIfAborted();
  const estimated = estimateLlmExecutionInput(messages, options);
  let output = Math.min(configuredOutputLimit, options.maxOutputTokens ?? configuredOutputLimit);
  for (const ledger of ledgers) {
    active(ledger);
    if (ledger.state.logicalCalls >= ledger.limits.maxProviderCalls)
      throw budgetError(ledger, "provider_calls", ledger.state.logicalCalls + 1, ledger.limits.maxProviderCalls, false);
    if (ledger.limits.maxOutputTokens !== undefined) output = Math.min(output, ledger.limits.maxOutputTokens - committed(ledger, "output"));
    if (ledger.limits.maxTotalTokens !== undefined) output = Math.min(output, ledger.limits.maxTotalTokens - committed(ledger, "total") - estimated.inputTokens);
  }
  output = Math.floor(output);
  const extra = { inputTokens: estimated.inputTokens, outputTokens: Math.max(1, output), totalTokens: estimated.inputTokens + Math.max(1, output) };
  for (const ledger of ledgers) assertTokens(ledger, extra, false);
  if (output < 1) throw new Error("Shared model output allowance is exhausted");
  let host: Awaited<ReturnType<LlmExecutionAccounting["open"]>> | undefined;
  let reservation: Reservation | undefined;
  let result: T | undefined;
  try {
    if (estimated.media && currentLlmExecutionAccounting()) throw new Error("Durable model accounting requires text inputs; media measurement is unavailable");
    host = await currentLlmExecutionAccounting()?.open({inputTokens:estimated.inputTokens,maxOutputTokens:output,...(options.signal?{signal:options.signal}:{})});
    if (host) {
      if (!Number.isSafeInteger(host.maxOutputTokens) || host.maxOutputTokens < 1 || host.maxOutputTokens > output)
        throw new Error("Host model accounting returned an invalid output allowance");
      output = host.maxOutputTokens;
    }
    for (const ledger of ledgers) {
      active(ledger);
      if (ledger.state.logicalCalls >= ledger.limits.maxProviderCalls)
        throw budgetError(ledger,"provider_calls",ledger.state.logicalCalls+1,ledger.limits.maxProviderCalls,false);
      if (ledger.limits.maxOutputTokens !== undefined) output=Math.min(output,ledger.limits.maxOutputTokens-committed(ledger,"output"));
      if (ledger.limits.maxTotalTokens !== undefined) output=Math.min(output,ledger.limits.maxTotalTokens-committed(ledger,"total")-estimated.inputTokens);
    }
    const allowance={inputTokens:estimated.inputTokens,outputTokens:Math.max(1,output),totalTokens:estimated.inputTokens+Math.max(1,output)};
    for(const ledger of ledgers)assertTokens(ledger,allowance,false);
    if(output<1)throw new Error("Shared model output allowance is exhausted");
    for(const ledger of ledgers){ledger.state.logicalCalls++;ledger.state.mediaTextEstimateOnly ||= estimated.media;}
    reservation = new Reservation(ledgers,estimated.inputTokens,output,host);
    const signals = [...ledgers.map(ledger => ledger.signal), ...(options.signal ? [options.signal] : [])];
    result = await requests.run(reservation, () => run({ ...options, maxOutputTokens: output, signal: AbortSignal.any(signals) }));
    reservation.settle(result.usage);
    return result;
  } finally {
    try { reservation?.settle(); }
    finally {
      const providerAttempts = reservation?.providerAttempts;
      await host?.settle({ httpAttempts: reservation?.attempts ?? 0, maxOutputTokens: Math.max(1, output),
        ...(result?.usage ? { usage: result.usage } : {}), ...(providerAttempts?.length ? { providerAttempts } : {}) });
    }
  }
}
