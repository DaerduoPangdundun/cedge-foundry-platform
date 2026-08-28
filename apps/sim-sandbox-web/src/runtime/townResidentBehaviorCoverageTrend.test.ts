import { describe, expect, it } from "vitest";

import { summarizeTownResidentBehaviorCoverageTrend, townResidentBehaviorCoverageTrendSignal } from "./townResidentBehaviorCoverageTrend";
import type { TownResidentBehaviorIntent } from "./townResidentBehaviorIntent";

describe("summarizeTownResidentBehaviorCoverageTrend", () => {
  it("stays idle without history", () => {
    const trend = summarizeTownResidentBehaviorCoverageTrend([intent("resident-a")], []);

    expect(trend).toMatchObject({
      consecutiveMissedHigh: 0,
      entries: [],
      state: "idle"
    });
    expect(townResidentBehaviorCoverageTrendSignal(trend)).toMatchObject({
      label: "Behavior coverage trend",
      tone: "neutral"
    });
  });

  it("marks consecutive high-priority misses as stuck", () => {
    const trend = summarizeTownResidentBehaviorCoverageTrend([intent("resident-a")], [
      historyEntry("h2", 2, ["resident-b"]),
      historyEntry("h1", 1, ["resident-c"])
    ]);

    expect(trend).toMatchObject({
      consecutiveMissedHigh: 2,
      highCoverageRate: 0,
      state: "stuck",
      totalHighCovered: 0,
      totalHighIntents: 2
    });
    expect(townResidentBehaviorCoverageTrendSignal(trend)).toMatchObject({
      tone: "warn",
      value: expect.stringContaining("2 missed streak")
    });
  });

  it("marks a single latest miss as recovering", () => {
    const trend = summarizeTownResidentBehaviorCoverageTrend([intent("resident-a")], [
      historyEntry("h2", 2, ["resident-b"]),
      historyEntry("h1", 1, ["resident-a"])
    ]);

    expect(trend).toMatchObject({
      consecutiveMissedHigh: 1,
      highCoverageRate: 0.5,
      state: "recovering"
    });
  });

  it("marks recent high-priority coverage as covered", () => {
    const trend = summarizeTownResidentBehaviorCoverageTrend([intent("resident-a")], [
      historyEntry("h2", 2, ["resident-a"]),
      historyEntry("h1", 1, ["resident-b"])
    ]);

    expect(trend).toMatchObject({
      consecutiveMissedHigh: 0,
      highCoverageRate: 0.5,
      state: "covered"
    });
    expect(townResidentBehaviorCoverageTrendSignal(trend).tone).toBe("good");
  });
});

function intent(residentId: string): TownResidentBehaviorIntent {
  return {
    confidence: 0.84,
    detail: "needs care",
    id: `${residentId}:seek_care`,
    priority: "high",
    residentId,
    residentLabel: residentId,
    targetObjectIds: [residentId, `household-${residentId}`],
    type: "seek_care"
  };
}

function historyEntry(id: string, tickTo: number, targetObjectIds: readonly string[]): {
  readonly id: string;
  readonly targetObjectIds: readonly string[];
  readonly tickTo: number;
} {
  return {
    id,
    targetObjectIds,
    tickTo
  };
}
