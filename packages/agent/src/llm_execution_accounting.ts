import {AsyncLocalStorage} from "node:async_hooks";
import type {ChatCompletionUsage} from "./llm.js";
import type { LlmProviderAttemptEvidence } from "./llm_provider_attempt.js";

/** Host-owned accounting; it receives counters, never prompt or credential data. */
export interface LlmExecutionAccounting {
  open(input: {inputTokens: number; maxOutputTokens: number; signal?: AbortSignal}): Promise<{
    maxOutputTokens: number;
    beforeHttp(signal?: AbortSignal): Promise<void>;
    settle(outcome: {httpAttempts: number; maxOutputTokens: number; usage?: ChatCompletionUsage;
      providerAttempts?: readonly (LlmProviderAttemptEvidence | undefined)[]}): Promise<void>;
  }>;
}

const accounting = new AsyncLocalStorage<LlmExecutionAccounting>();

export function withLlmExecutionAccounting<T>(host: LlmExecutionAccounting, run: () => Promise<T>): Promise<T> {
  return accounting.run(host, run);
}

export function currentLlmExecutionAccounting(): LlmExecutionAccounting | undefined {
  return accounting.getStore();
}
