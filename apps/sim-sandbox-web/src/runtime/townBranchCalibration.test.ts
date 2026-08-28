import { describe, expect, it } from "vitest";

import { calibratedPreviewScore, calibratedPreviewVerdict, summarizeTownBranchCalibration } from "./townBranchCalibration";
import type { TownBranchHistoryEntry, TownRecommendationPreview } from "./townSimulationTypes";

describe("summarizeTownBranchCalibration", () => {
  it("summarizes forecast error across preview-backed history", () => {
    expect(summarizeTownBranchCalibration([
      historyEntry("one", -0.2, -0.18),
      historyEntry("two", -0.1, -0.14),
      historyEntry("three", 0.05)
    ])).toEqual({
      averageError: 0.01,
      bias: "balanced",
      explanation: "2 preview samples stayed within stress tolerance.",
      maxAbsError: 0.04,
      nextAction: "Continue comparing dry-runs against executed actions.",
      sampleCount: 2,
      verdict: "calibrated",
      worstEntryId: "two",
      worstEntryTitle: "two",
      worstError: 0.04
    });
  });

  it("marks large forecast misses as drifting", () => {
    expect(summarizeTownBranchCalibration([
      historyEntry("one", 0.16, -0.02)
    ])).toMatchObject({
      bias: "optimistic",
      explanation: "Dry-run stress relief is optimistic across 1 sample.",
      maxAbsError: 0.18,
      nextAction: "Discount dry-run relief before executing another high-impact branch.",
      verdict: "drifting",
      worstEntryId: "one",
      worstEntryTitle: "one",
      worstError: 0.18
    });
  });

  it("returns unknown when history has no preview stress samples", () => {
    expect(summarizeTownBranchCalibration([
      historyEntry("one", -0.2)
    ])).toEqual({
      averageError: 0,
      bias: "unknown",
      explanation: "No dry-run stress samples yet.",
      maxAbsError: 0,
      nextAction: "Run a preview-backed action before trusting calibration.",
      sampleCount: 0,
      verdict: "unknown",
      worstError: 0
    });
  });

  it("marks conservative forecast bias when actual stress is lower than preview", () => {
    expect(summarizeTownBranchCalibration([
      historyEntry("one", -0.24, -0.12),
      historyEntry("two", -0.16, -0.1)
    ])).toMatchObject({
      averageError: -0.09,
      bias: "conservative",
      explanation: "Dry-run stress relief is conservative across 2 samples.",
      nextAction: "Dry-runs may be underselling relief; keep comparing before raising intensity."
    });
  });
});

describe("calibratedPreviewScore", () => {
  it("discounts preview score when calibration is optimistic", () => {
    const calibration = summarizeTownBranchCalibration([
      historyEntry("one", 0.16, -0.02)
    ]);

    expect(calibratedPreviewScore(preview(0.8), calibration)).toBe(0.62);
  });

  it("raises preview score slightly when calibration is conservative", () => {
    const calibration = summarizeTownBranchCalibration([
      historyEntry("one", -0.24, -0.12),
      historyEntry("two", -0.16, -0.1)
    ]);

    expect(calibratedPreviewScore(preview(0.55), calibration)).toBe(0.61);
  });
});

describe("calibratedPreviewVerdict", () => {
  it("uses calibrated score thresholds", () => {
    const optimistic = summarizeTownBranchCalibration([
      historyEntry("one", 0.16, -0.02)
    ]);
    const conservative = summarizeTownBranchCalibration([
      historyEntry("one", -0.24, -0.12)
    ]);

    expect(calibratedPreviewVerdict(preview(0.8), optimistic)).toBe("balanced");
    expect(calibratedPreviewVerdict(preview(0.66), conservative)).toBe("strong");
  });
});

function historyEntry(id: string, stressDelta: number, previewStressDelta?: number): TownBranchHistoryEntry {
  return {
    actionTitle: id,
    id,
    previewStressDelta,
    resourceDelta: 0,
    stressDelta,
    strainedDistrictDelta: 0,
    targetObjectIds: [],
    tickFrom: 1,
    tickTo: 2,
    verdict: "neutral"
  };
}

function preview(score: number): TownRecommendationPreview {
  return {
    confidence: 0.7,
    cost: 0,
    label: "preview",
    projectedRelief: 0,
    score,
    verdict: "balanced"
  };
}
