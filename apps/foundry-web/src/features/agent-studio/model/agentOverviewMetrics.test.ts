import { describe, expect, it } from "vitest";
import type { PlatformAgentRunRecord } from "#shared/agents";
import { overviewDecimal, overviewPercent, summarizeAgentRuns } from "./agentOverviewMetrics";

function run(overrides: Record<string, unknown>): PlatformAgentRunRecord {
  return overrides as unknown as PlatformAgentRunRecord;
}

describe("agent overview metrics", () => {
  it("derives sessions, users, feedback, and run counts from persisted evidence", () => {
    const metrics = summarizeAgentRuns([
      run({
        conversationId: "session-1",
        feedback: { rating: "helpful" },
        sessionLogEvents: [{ uid: "user-1", content: { payload: { session_rid: "session-1" } } }]
      }),
      run({
        conversationId: "session-2",
        feedback: { rating: "unhelpful" },
        sessionLogEvents: [{ uid: "user-1", content: { payload: { session_rid: "session-2" } } }]
      })
    ]);

    expect(metrics).toEqual({
      sessions: 2,
      users: 1,
      helpfulPercent: 50,
      unhelpfulPercent: 50,
      averageSessionsPerUser: 2,
      recordedRuns: 2
    });
    expect(overviewPercent(metrics.helpfulPercent)).toBe("50%");
    expect(overviewDecimal(metrics.averageSessionsPerUser)).toBe("2.0");
  });

  it("keeps unsupported user and feedback metrics unavailable", () => {
    expect(summarizeAgentRuns([run({})])).toMatchObject({
      sessions: 0,
      users: null,
      helpfulPercent: null,
      unhelpfulPercent: null,
      averageSessionsPerUser: null,
      recordedRuns: 1
    });
    expect(overviewPercent(null)).toBe("-");
    expect(overviewDecimal(null)).toBe("-");
  });
});
