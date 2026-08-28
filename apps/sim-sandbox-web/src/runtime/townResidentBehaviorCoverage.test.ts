import { describe, expect, it } from "vitest";

import { summarizeTownResidentBehaviorCoverage, townResidentBehaviorCoverageSignal } from "./townResidentBehaviorCoverage";
import type { TownResidentBehaviorIntent } from "./townResidentBehaviorIntent";

describe("summarizeTownResidentBehaviorCoverage", () => {
  it("stays idle without an action target", () => {
    const summary = summarizeTownResidentBehaviorCoverage([
      intent({ priority: "high", residentId: "resident-a" })
    ]);

    expect(summary).toMatchObject({
      coveredCount: 0,
      highIntentCount: 1,
      state: "idle",
      targetCount: 0
    });
    expect(townResidentBehaviorCoverageSignal(summary)).toMatchObject({
      label: "Behavior coverage",
      tone: "neutral"
    });
  });

  it("warns when the latest action misses high-priority resident intents", () => {
    const summary = summarizeTownResidentBehaviorCoverage([
      intent({ priority: "high", residentId: "resident-a" })
    ], {
      targetObjectIds: ["resident-b"]
    });

    expect(summary).toMatchObject({
      coveredCount: 0,
      highCoveredCount: 0,
      highIntentCount: 1,
      missedHighCount: 1,
      state: "missed"
    });
    expect(townResidentBehaviorCoverageSignal(summary)).toMatchObject({
      tone: "warn",
      value: expect.stringContaining("0/1 high")
    });
  });

  it("marks high-priority behavior intents as covered by resident target", () => {
    const summary = summarizeTownResidentBehaviorCoverage([
      intent({ priority: "high", residentId: "resident-a" }),
      intent({ priority: "medium", residentId: "resident-b" })
    ], {
      targetObjectIds: ["resident-a"]
    });

    expect(summary).toMatchObject({
      coveredCount: 1,
      highCoveredCount: 1,
      highIntentCount: 1,
      state: "covered"
    });
    expect(summary.items[0]).toMatchObject({
      covered: true,
      residentId: "resident-a"
    });
  });

  it("covers intents through any resident intent target object", () => {
    const summary = summarizeTownResidentBehaviorCoverage([
      intent({ priority: "medium", residentId: "resident-a", targetObjectIds: ["resident-a", "household-a", "district-a"] }),
      intent({ priority: "medium", residentId: "resident-b" })
    ], {
      targetObjectIds: ["household-a"]
    });

    expect(summary).toMatchObject({
      coveredCount: 1,
      state: "partial"
    });
    expect(summary.items[0]).toMatchObject({
      covered: true,
      residentId: "resident-a"
    });
  });

  it("prefers backend coverage counts while keeping local coverage items", () => {
    const summary = summarizeTownResidentBehaviorCoverage([
      intent({ priority: "medium", residentId: "resident-a", targetObjectIds: ["resident-a", "household-a"] })
    ], {
      targetObjectIds: ["household-a"]
    }, {
      coveredCount: 4,
      highCoveredCount: 2,
      highIntentCount: 3,
      missedHighCount: 1,
      state: "partial",
      totalIntentCount: 6
    });

    expect(summary).toMatchObject({
      coveredCount: 4,
      highCoveredCount: 2,
      highIntentCount: 3,
      missedHighCount: 1,
      state: "partial",
      targetCount: 1,
      totalIntentCount: 6
    });
    expect(summary.items[0]).toMatchObject({
      covered: true,
      residentId: "resident-a"
    });
  });
});

function intent(overrides: Partial<TownResidentBehaviorIntent> = {}): TownResidentBehaviorIntent {
  return {
    confidence: 0.8,
    detail: "test intent",
    id: `${overrides.residentId ?? "resident-a"}:${overrides.type ?? "seek_care"}`,
    priority: "medium",
    residentId: "resident-a",
    residentLabel: "Resident A",
    targetObjectIds: [overrides.residentId ?? "resident-a"],
    type: "seek_care",
    ...overrides
  };
}
