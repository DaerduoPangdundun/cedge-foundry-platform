import { describe, expect, it } from "vitest";
import type { PlatformAgentRunRecord } from "#shared/agents";
import { monitoringPercent, summarizeAgentMonitoring } from "./agentMonitoringMetrics";

function run(overrides: Record<string, unknown>): PlatformAgentRunRecord {
  return overrides as unknown as PlatformAgentRunRecord;
}

describe("agent monitoring metrics", () => {
  it("counts scoped run outcomes, errors, sessions, and tools", () => {
    const metrics = summarizeAgentMonitoring([
      run({
        status: "completed",
        feedback: { rating: "helpful" },
        toolCalls: [{}, {}],
        trace: [{ type: "runtime_error" }],
        sessionLogEvents: [{}, {}]
      }),
      run({ status: "failed", feedback: { rating: "unhelpful" }, toolCalls: [{}], trace: [], sessionLogEvents: [] }),
      run({ status: "incomplete", toolCalls: [], trace: [], sessionLogEvents: [] })
    ]);

    expect(metrics).toMatchObject({
      totalRuns: 3,
      completedRuns: 1,
      failedRuns: 1,
      incompleteRuns: 1,
      runtimeErrors: 1,
      sessionEvents: 2,
      toolCalls: 3,
      feedbackResponses: 2,
      helpfulFeedback: 1,
      unhelpfulFeedback: 1,
      helpfulPercent: 50,
      unhelpfulPercent: 50
    });
    expect(metrics.completionPercent).toBeCloseTo(100 / 3);
    expect(monitoringPercent(metrics.completionPercent)).toBe("33%");
  });

  it("does not invent a completion rate for an empty history", () => {
    expect(summarizeAgentMonitoring([]).completionPercent).toBeNull();
    expect(monitoringPercent(null)).toBe("-");
  });
});
