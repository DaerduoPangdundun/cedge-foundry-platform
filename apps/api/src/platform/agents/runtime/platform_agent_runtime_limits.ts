import type {
  ChatCompletionUsage
} from "#agent";
import type {
  PlatformAgentRunResponse,
  PlatformAgentRuntimeBudget
} from "#shared/agents";
import type {
  PlatformAgentProviderUsageDecision,
  PlatformAgentStudioServiceOptions
} from "../platform_agent_contract.js";

export type AgentLlmCost = NonNullable<PlatformAgentRunResponse["llm"]["cost"]>;
export type AgentModelRateLimits = {
  requestsPerMinute?: number;
  tokensPerMinute?: number;
  concurrentRequests?: number;
};
export type NormalizedAgentRuntimeBudget =
  Required<Pick<PlatformAgentRuntimeBudget, "maxModelTurns" | "maxProviderCalls" | "maxToolCalls" | "maxWallClockMs">>
  & Pick<PlatformAgentRuntimeBudget, "maxInputTokens" | "maxOutputTokens" | "maxTotalTokens" | "maxEstimatedCostUsd">;

export function primaryModelMaxTokens(
  configuredMaxTokens: number,
  runtimeBudget: NormalizedAgentRuntimeBudget,
  repairAttempts: number
): number {
  const aggregateOutputLimit = runtimeBudget.maxOutputTokens;
  if (aggregateOutputLimit === undefined) return configuredMaxTokens;
  const primaryShare = repairAttempts >= 2 ? 0.6 : repairAttempts === 1 ? 0.5 : 1;
  return Math.min(configuredMaxTokens, Math.max(1, Math.floor(aggregateOutputLimit * primaryShare)));
}

export interface AgentRuntimeGovernanceBudgetEvidence {
  usage?: ChatCompletionUsage;
  cost?: AgentLlmCost;
  providerCalls: number;
}

const governanceBudgetEvidence = new WeakMap<object, AgentRuntimeGovernanceBudgetEvidence>();
const GOVERNANCE_BUDGET_ERROR_NAMES = new Set([
  "AgentRuntimeProviderBudgetExceededError",
  "AgentRuntimeProviderRateLimitExceededError",
  "AgentRuntimeTokenBudgetExceededError",
  "AgentRuntimeCostBudgetExceededError"
]);

export function isAgentRuntimeGovernanceBudgetError(error: unknown): error is Error {
  return error instanceof Error && GOVERNANCE_BUDGET_ERROR_NAMES.has(error.name);
}

export function annotateAgentRuntimeGovernanceBudgetError<T>(
  error: T,
  evidence: AgentRuntimeGovernanceBudgetEvidence
): T {
  if (error && typeof error === "object" && isAgentRuntimeGovernanceBudgetError(error)) {
    governanceBudgetEvidence.set(error, evidence);
  }
  return error;
}

export function agentRuntimeGovernanceBudgetEvidence(
  error: unknown
): AgentRuntimeGovernanceBudgetEvidence | undefined {
  return error && typeof error === "object" ? governanceBudgetEvidence.get(error) : undefined;
}

const DEFAULT_AGENT_RUNTIME_BUDGET: Required<Pick<PlatformAgentRuntimeBudget, "maxModelTurns" | "maxProviderCalls" | "maxToolCalls" | "maxWallClockMs">> = {
  maxModelTurns: 15,
  maxProviderCalls: 16,
  maxToolCalls: 20,
  // Connector calls may legitimately consume their own 120s hard limit. The
  // Agent budget must leave a separate window for the final model turn and
  // structured-output validation after deterministic evidence is sealed.
  maxWallClockMs: 180_000
};

const RUNTIME_BUDGET_KEYS: Array<keyof PlatformAgentRuntimeBudget> = [
  "maxModelTurns",
  "maxProviderCalls",
  "maxToolCalls",
  "maxWallClockMs",
  "maxInputTokens",
  "maxOutputTokens",
  "maxTotalTokens",
  "maxEstimatedCostUsd"
];

export function numberValue(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function optionalBudgetLimit(value: unknown, maximum: number): number | undefined {
  const numeric = Math.trunc(Number(value));
  return Number.isFinite(numeric) && numeric > 0 ? Math.min(numeric, maximum) : undefined;
}

function optionalCostBudgetLimit(value: unknown, maximum: number): number | undefined {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? Math.min(numeric, maximum) : undefined;
}

function positiveBudgetNumber(value: unknown): number | undefined {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : undefined;
}

export function applyRuntimeBudgetPolicy(
  requested: PlatformAgentRuntimeBudget | undefined,
  policy: PlatformAgentStudioServiceOptions["runtimeBudgetPolicy"] | undefined
): PlatformAgentRuntimeBudget | undefined {
  if (!policy?.defaultBudget && !policy?.maximumBudget) return requested;
  const merged: PlatformAgentRuntimeBudget = {
    ...(policy.defaultBudget ?? {}),
    ...(requested ?? {})
  };
  for (const key of RUNTIME_BUDGET_KEYS) {
    const maximum = positiveBudgetNumber(policy.maximumBudget?.[key]);
    const current = positiveBudgetNumber(merged[key]);
    if (maximum !== undefined && (current === undefined || current > maximum)) {
      merged[key] = maximum;
    }
  }
  return Object.keys(merged).length ? merged : undefined;
}

export function boundedRuntimeBudget(value: PlatformAgentRuntimeBudget | undefined): NormalizedAgentRuntimeBudget {
  const maxModelTurns = Math.trunc(Number(value?.maxModelTurns ?? DEFAULT_AGENT_RUNTIME_BUDGET.maxModelTurns));
  const maxProviderCalls = Math.trunc(Number(value?.maxProviderCalls ?? DEFAULT_AGENT_RUNTIME_BUDGET.maxProviderCalls));
  const maxToolCalls = Math.trunc(Number(value?.maxToolCalls ?? DEFAULT_AGENT_RUNTIME_BUDGET.maxToolCalls));
  const maxWallClockMs = Math.trunc(Number(value?.maxWallClockMs ?? DEFAULT_AGENT_RUNTIME_BUDGET.maxWallClockMs));
  return {
    maxModelTurns: Math.max(
      1,
      Math.min(Number.isFinite(maxModelTurns) ? maxModelTurns : DEFAULT_AGENT_RUNTIME_BUDGET.maxModelTurns, 25)
    ),
    maxProviderCalls: Math.max(
      1,
      Math.min(Number.isFinite(maxProviderCalls) ? maxProviderCalls : DEFAULT_AGENT_RUNTIME_BUDGET.maxProviderCalls, 25)
    ),
    maxToolCalls: Math.max(
      0,
      Math.min(Number.isFinite(maxToolCalls) ? maxToolCalls : DEFAULT_AGENT_RUNTIME_BUDGET.maxToolCalls, 100)
    ),
    maxWallClockMs: Math.max(
      1,
      Math.min(Number.isFinite(maxWallClockMs) ? maxWallClockMs : DEFAULT_AGENT_RUNTIME_BUDGET.maxWallClockMs, 600_000)
    ),
    ...(optionalBudgetLimit(value?.maxInputTokens, 5_000_000) !== undefined
      ? { maxInputTokens: optionalBudgetLimit(value?.maxInputTokens, 5_000_000) }
      : {}),
    ...(optionalBudgetLimit(value?.maxOutputTokens, 5_000_000) !== undefined
      ? { maxOutputTokens: optionalBudgetLimit(value?.maxOutputTokens, 5_000_000) }
      : {}),
    ...(optionalBudgetLimit(value?.maxTotalTokens, 10_000_000) !== undefined
      ? { maxTotalTokens: optionalBudgetLimit(value?.maxTotalTokens, 10_000_000) }
      : {}),
    ...(optionalCostBudgetLimit(value?.maxEstimatedCostUsd, 10_000) !== undefined
      ? { maxEstimatedCostUsd: optionalCostBudgetLimit(value?.maxEstimatedCostUsd, 10_000) }
      : {})
  };
}

function agentRuntimeBudgetExceededError(runtimeBudget: NormalizedAgentRuntimeBudget): Error {
  const error = new Error(`agent runtime wall-clock budget exceeded after ${runtimeBudget.maxWallClockMs}ms`);
  error.name = "AgentRuntimeBudgetExceededError";
  return error;
}

function tokenBudgetExceededError(kind: "input" | "output" | "total", used: number, limit: number): Error {
  const error = new Error(`agent runtime ${kind} token budget exceeded: ${used}/${limit}`);
  error.name = "AgentRuntimeTokenBudgetExceededError";
  return error;
}

export function providerCallBudgetExceededError(used: number, limit: number): Error {
  const error = new Error(`agent runtime provider call budget exceeded: ${used}/${limit}`);
  error.name = "AgentRuntimeProviderBudgetExceededError";
  return error;
}

function costBudgetExceededError(used: number, limit: number): Error {
  const error = new Error(`agent runtime estimated cost budget exceeded: ${used}/${limit} USD`);
  error.name = "AgentRuntimeCostBudgetExceededError";
  return error;
}

function providerRateLimitExceededError(kind: "requests" | "tokens", used: number, limit: number): Error {
  const label = kind === "requests" ? "requests per minute" : "tokens per minute";
  const error = new Error(`agent runtime provider ${label} rate limit exceeded: ${used}/${limit}`);
  error.name = "AgentRuntimeProviderRateLimitExceededError";
  return error;
}

export function providerLedgerRateLimitExceededError(decision: PlatformAgentProviderUsageDecision): Error {
  const reason = decision.reason ?? "requests_per_minute";
  if (reason === "user_scope_required" || reason === "team_scope_required") {
    const scope = reason === "user_scope_required" ? "userId" : "teamId";
    const error = new Error(`agent runtime provider usage budget requires ${scope}`);
    error.name = "AgentRuntimeProviderUsageScopeError";
    return error;
  }
  if (reason === "tokens_per_minute") {
    return providerRateLimitExceededError("tokens", decision.used ?? 0, decision.limit ?? 0);
  }
  if (reason === "concurrent_requests") {
    const error = new Error(`agent runtime provider concurrent request rate limit exceeded: ${decision.used ?? 0}/${decision.limit ?? 0}`);
    error.name = "AgentRuntimeProviderRateLimitExceededError";
    return error;
  }
  if (
    reason === "estimated_cost_per_hour" ||
    reason === "estimated_cost_per_day" ||
    reason === "estimated_cost_per_month" ||
    reason === "user_estimated_cost_per_day" ||
    reason === "user_estimated_cost_per_month" ||
    reason === "team_estimated_cost_per_day" ||
    reason === "team_estimated_cost_per_month" ||
    reason === "organization_estimated_cost_per_day" ||
    reason === "organization_estimated_cost_per_month"
  ) {
    return costBudgetExceededError(decision.used ?? 0, decision.limit ?? 0);
  }
  return providerRateLimitExceededError("requests", decision.used ?? 0, decision.limit ?? 0);
}

export function emptyUsage(): Required<ChatCompletionUsage> {
  return { inputTokens: 0, outputTokens: 0, totalTokens: 0 };
}

export function addUsage(
  total: Required<ChatCompletionUsage>,
  usage: ChatCompletionUsage | undefined
): Required<ChatCompletionUsage> {
  const inputTokens = Math.max(0, Math.trunc(Number(usage?.inputTokens ?? 0)));
  const outputTokens = Math.max(0, Math.trunc(Number(usage?.outputTokens ?? 0)));
  const totalTokens = Math.max(0, Math.trunc(Number(usage?.totalTokens ?? inputTokens + outputTokens)));
  return {
    inputTokens: total.inputTokens + inputTokens,
    outputTokens: total.outputTokens + outputTokens,
    totalTokens: total.totalTokens + totalTokens
  };
}

export function usageIfObserved(usage: Required<ChatCompletionUsage>): ChatCompletionUsage | undefined {
  return usage.inputTokens || usage.outputTokens || usage.totalTokens
    ? usage
    : undefined;
}

function roundedUsd(value: number): number {
  return Math.round(value * 100_000_000) / 100_000_000;
}

export function estimateLlmCost(
  usage: ChatCompletionUsage | undefined,
  pricing: {
    currency?: string;
    inputUsdPerMillionTokens?: number;
    outputUsdPerMillionTokens?: number;
  } | undefined
): AgentLlmCost | undefined {
  if (!usage || !pricing || pricing.currency !== "USD") return undefined;
  const inputRate = Number(pricing.inputUsdPerMillionTokens);
  const outputRate = Number(pricing.outputUsdPerMillionTokens);
  const inputTokens = Math.max(0, Math.trunc(Number(usage.inputTokens ?? 0)));
  const outputTokens = Math.max(0, Math.trunc(Number(usage.outputTokens ?? 0)));
  const inputUsd = Number.isFinite(inputRate) && inputRate > 0
    ? roundedUsd((inputTokens / 1_000_000) * inputRate)
    : undefined;
  const outputUsd = Number.isFinite(outputRate) && outputRate > 0
    ? roundedUsd((outputTokens / 1_000_000) * outputRate)
    : undefined;
  if (inputUsd === undefined && outputUsd === undefined) return undefined;
  return {
    estimatedUsd: roundedUsd((inputUsd ?? 0) + (outputUsd ?? 0)),
    ...(inputUsd !== undefined ? { inputUsd } : {}),
    ...(outputUsd !== undefined ? { outputUsd } : {}),
    currency: "USD",
    pricingUnit: "per_million_tokens"
  };
}

export function assertTokenBudget(
  usage: Required<ChatCompletionUsage>,
  runtimeBudget: NormalizedAgentRuntimeBudget
): void {
  if (runtimeBudget.maxInputTokens !== undefined && usage.inputTokens > runtimeBudget.maxInputTokens) {
    throw tokenBudgetExceededError("input", usage.inputTokens, runtimeBudget.maxInputTokens);
  }
  if (runtimeBudget.maxOutputTokens !== undefined && usage.outputTokens > runtimeBudget.maxOutputTokens) {
    throw tokenBudgetExceededError("output", usage.outputTokens, runtimeBudget.maxOutputTokens);
  }
  if (runtimeBudget.maxTotalTokens !== undefined && usage.totalTokens > runtimeBudget.maxTotalTokens) {
    throw tokenBudgetExceededError("total", usage.totalTokens, runtimeBudget.maxTotalTokens);
  }
}

/** Reject estimated prompt overruns before paying for a request, and reserve
 * the next prompt when calculating the remaining total output allowance.
 * Estimates cover text only; provider receipts remain authoritative usage. */
export function remainingAgentModelOutputTokens(
  usage: Required<ChatCompletionUsage>,
  runtimeBudget: NormalizedAgentRuntimeBudget,
  estimatedNextInputTokens = 0
): number | undefined {
  for (const [kind, used, limit] of [
    ["input", usage.inputTokens, runtimeBudget.maxInputTokens],
    ["output", usage.outputTokens, runtimeBudget.maxOutputTokens],
    ["total", usage.totalTokens, runtimeBudget.maxTotalTokens]
  ] as const) {
    if (limit !== undefined && used >= limit) {
      throw tokenBudgetExceededError(kind, used + 1, limit);
    }
  }
  const nextInput = Number.isSafeInteger(estimatedNextInputTokens) && estimatedNextInputTokens > 0
    ? estimatedNextInputTokens : 0;
  for (const [kind, projected, limit] of [
    ["input", usage.inputTokens + nextInput, runtimeBudget.maxInputTokens],
    ["total", usage.totalTokens + nextInput + 1, runtimeBudget.maxTotalTokens]
  ] as const) {
    if (nextInput && limit !== undefined && projected > limit) {
      const error = tokenBudgetExceededError(kind, projected, limit);
      error.message += " (preflight text estimate; request was not sent)";
      throw Object.assign(error, { status: 422, details: {
        code: "AGENT_PROMPT_BUDGET_EXCEEDED", budgetKind: kind,
        measurement: "text_token_estimate", estimatedNextInputTokens: nextInput,
        projectedTokens: projected, tokenBudget: limit, requestSent: false
      } });
    }
  }
  const allowances = [
    runtimeBudget.maxOutputTokens === undefined ? undefined : runtimeBudget.maxOutputTokens - usage.outputTokens,
    runtimeBudget.maxTotalTokens === undefined ? undefined : runtimeBudget.maxTotalTokens - usage.totalTokens - nextInput
  ].filter((value): value is number => value !== undefined);
  return allowances.length ? Math.max(1, Math.floor(Math.min(...allowances))) : undefined;
}

export function assertEstimatedCostBudget(
  cost: AgentLlmCost | undefined,
  runtimeBudget: NormalizedAgentRuntimeBudget
): void {
  if (cost && runtimeBudget.maxEstimatedCostUsd !== undefined && cost.estimatedUsd > runtimeBudget.maxEstimatedCostUsd) {
    throw costBudgetExceededError(cost.estimatedUsd, runtimeBudget.maxEstimatedCostUsd);
  }
}

function positiveRateLimit(value: unknown): number | undefined {
  const numeric = Math.trunc(Number(value));
  return Number.isFinite(numeric) && numeric > 0 ? numeric : undefined;
}

export function assertProviderRequestRateLimit(
  providerCalls: number,
  rateLimits: AgentModelRateLimits | undefined
): void {
  const requestsPerMinute = positiveRateLimit(rateLimits?.requestsPerMinute);
  if (requestsPerMinute !== undefined && providerCalls >= requestsPerMinute) {
    throw providerRateLimitExceededError("requests", providerCalls, requestsPerMinute);
  }
}

export function assertProviderTokenRateLimit(
  usage: Required<ChatCompletionUsage>,
  rateLimits: AgentModelRateLimits | undefined
): void {
  const tokensPerMinute = positiveRateLimit(rateLimits?.tokensPerMinute);
  if (tokensPerMinute !== undefined && usage.totalTokens > tokensPerMinute) {
    throw providerRateLimitExceededError("tokens", usage.totalTokens, tokensPerMinute);
  }
}

export function combinedRuntimeSignal<T extends { signal?: AbortSignal }>(
  hooks: T | undefined,
  runtimeBudget: NormalizedAgentRuntimeBudget
): { hooks?: T; cleanup: () => void } {
  const controller = new AbortController();
  let cleaned = false;
  const abortFromParent = () => {
    const reason = hooks?.signal?.reason;
    controller.abort(reason instanceof Error ? reason : new Error("agent runtime aborted"));
  };
  const timeout = setTimeout(() => {
    controller.abort(agentRuntimeBudgetExceededError(runtimeBudget));
  }, runtimeBudget.maxWallClockMs);
  if (hooks?.signal?.aborted) {
    abortFromParent();
  } else {
    hooks?.signal?.addEventListener("abort", abortFromParent, { once: true });
  }
  return {
    hooks: {
      ...(hooks ?? {}),
      signal: controller.signal
    } as T,
    cleanup: () => {
      if (cleaned) return;
      cleaned = true;
      clearTimeout(timeout);
      hooks?.signal?.removeEventListener("abort", abortFromParent);
    }
  };
}
