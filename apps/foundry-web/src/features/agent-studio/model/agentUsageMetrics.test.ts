import { describe, expect, it } from "vitest";
import type { PlatformAgentRunRecord } from "#shared/agents";
import { formatUsd, summarizeAgentUsage } from "./agentUsageMetrics";

function run(overrides: Record<string, unknown>): PlatformAgentRunRecord {
  return overrides as unknown as PlatformAgentRunRecord;
}

describe("agent usage metrics", () => {
  it("aggregates only usage evidence present on persisted runs", () => {
    const metrics = summarizeAgentUsage([
      run({
        toolCalls: [{}, {}],
        llm: {
          model: "model-a",
          usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
          providerCalls: 1,
          cost: { estimatedUsd: 0.25 }
        }
      }),
      run({
        toolCalls: [{}],
        llm: {
          model: "model-a",
          usage: { totalTokens: 4 },
          providerCalls: 2,
          cost: { estimatedUsd: 0.1 }
        }
      })
    ]);

    expect(metrics).toEqual({
      inputTokens: 10,
      outputTokens: 5,
      totalTokens: 19,
      providerCalls: 3,
      toolCalls: 3,
      estimatedCostUsd: 0.35,
      models: ["model-a"]
    });
    expect(formatUsd(metrics.estimatedCostUsd)).toBe("$0.3500");
  });

  it("keeps absent usage evidence unavailable", () => {
    expect(summarizeAgentUsage([run({ toolCalls: [], llm: undefined })])).toMatchObject({
      inputTokens: null,
      outputTokens: null,
      totalTokens: null,
      providerCalls: null,
      estimatedCostUsd: null,
      models: []
    });
  });
});
