import type {
  PlatformAgentRuntimeBudget,
  PlatformAgentRuntimeBudgetPolicy
} from "#shared/agents";

const AGENT_RUNTIME_BUDGET_POLICY_KEYS: Array<keyof PlatformAgentRuntimeBudget> = [
  "maxModelTurns",
  "maxProviderCalls",
  "maxToolCalls",
  "maxWallClockMs",
  "maxInputTokens",
  "maxOutputTokens",
  "maxTotalTokens",
  "maxEstimatedCostUsd"
];

function positiveRuntimeBudgetValue(value: unknown): number | undefined {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : undefined;
}

function normalizeRuntimeBudgetPolicyBudget(value: PlatformAgentRuntimeBudget | undefined): PlatformAgentRuntimeBudget | undefined {
  if (!value) return undefined;
  const budget: PlatformAgentRuntimeBudget = {};
  for (const key of AGENT_RUNTIME_BUDGET_POLICY_KEYS) {
    const normalized = positiveRuntimeBudgetValue(value[key]);
    if (normalized !== undefined) {
      budget[key] = normalized;
    }
  }
  return Object.keys(budget).length ? budget : undefined;
}

export function normalizeRuntimeBudgetPolicy(
  value: PlatformAgentRuntimeBudgetPolicy | undefined
): PlatformAgentRuntimeBudgetPolicy | undefined {
  const defaultBudget = normalizeRuntimeBudgetPolicyBudget(value?.defaultBudget);
  const maximumBudget = normalizeRuntimeBudgetPolicyBudget(value?.maximumBudget);
  return defaultBudget || maximumBudget
    ? {
        ...(defaultBudget ? { defaultBudget } : {}),
        ...(maximumBudget ? { maximumBudget } : {})
      }
    : undefined;
}

export function mergeRuntimeBudgetPolicies(
  base: PlatformAgentRuntimeBudgetPolicy | undefined,
  override: PlatformAgentRuntimeBudgetPolicy | undefined
): PlatformAgentRuntimeBudgetPolicy | undefined {
  const defaultBudget = normalizeRuntimeBudgetPolicyBudget({
    ...(base?.defaultBudget ?? {}),
    ...(override?.defaultBudget ?? {})
  });
  const maximumBudget = normalizeRuntimeBudgetPolicyBudget({
    ...(base?.maximumBudget ?? {}),
    ...(override?.maximumBudget ?? {})
  });
  return normalizeRuntimeBudgetPolicy({ defaultBudget, maximumBudget });
}
