import type { PlatformAgentRunRecord } from "#shared/agents";

export type AgentUsageMetrics = {
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  providerCalls: number | null;
  toolCalls: number;
  estimatedCostUsd: number | null;
  models: string[];
};

export function summarizeAgentUsage(runs: PlatformAgentRunRecord[]): AgentUsageMetrics {
  let inputTokens = 0;
  let outputTokens = 0;
  let totalTokens = 0;
  let providerCalls = 0;
  let estimatedCostUsd = 0;
  let hasTokenUsage = false;
  let hasProviderCalls = false;
  let hasCost = false;
  const models = new Set<string>();

  runs.forEach((run) => {
    const llm = run.llm;
    if (!llm) return;
    if (llm.model.trim()) models.add(llm.model.trim());
    if (typeof llm.usage?.inputTokens === "number") {
      inputTokens += llm.usage.inputTokens;
      hasTokenUsage = true;
    }
    if (typeof llm.usage?.outputTokens === "number") {
      outputTokens += llm.usage.outputTokens;
      hasTokenUsage = true;
    }
    if (typeof llm.usage?.totalTokens === "number") {
      totalTokens += llm.usage.totalTokens;
      hasTokenUsage = true;
    }
    if (typeof llm.providerCalls === "number") {
      providerCalls += llm.providerCalls;
      hasProviderCalls = true;
    }
    if (typeof llm.cost?.estimatedUsd === "number") {
      estimatedCostUsd += llm.cost.estimatedUsd;
      hasCost = true;
    }
  });

  return {
    inputTokens: hasTokenUsage ? inputTokens : null,
    outputTokens: hasTokenUsage ? outputTokens : null,
    totalTokens: hasTokenUsage ? totalTokens : null,
    providerCalls: hasProviderCalls ? providerCalls : null,
    toolCalls: runs.reduce((count, run) => count + run.toolCalls.length, 0),
    estimatedCostUsd: hasCost ? estimatedCostUsd : null,
    models: [...models]
  };
}

export function formatUsd(value: number | null): string {
  return value === null ? "-" : `$${value.toFixed(4)}`;
}
