import { describe, expect, it } from "vitest";

import { townResidentBehaviorCoverageIntensity, townResidentBehaviorCoverageIntensitySignal } from "./townResidentBehaviorCoverageIntensity";

describe("townResidentBehaviorCoverageIntensity", () => {
  it("keeps baseline strength when behavior coverage is stable", () => {
    const intensity = townResidentBehaviorCoverageIntensity({
      consecutiveMissedHigh: 0,
      highCoverageRate: 1,
      state: "covered"
    });

    expect(intensity).toMatchObject({
      dossierReviewMultiplier: 1.08,
      reliefMultiplierFloor: 1.2,
      state: "baseline"
    });
    expect(townResidentBehaviorCoverageIntensitySignal(intensity)).toMatchObject({
      label: "Behavior intensity",
      tone: "good"
    });
  });

  it("boosts resident action strength while behavior coverage is recovering", () => {
    const intensity = townResidentBehaviorCoverageIntensity({
      consecutiveMissedHigh: 1,
      highCoverageRate: 0.5,
      state: "recovering"
    });

    expect(intensity).toMatchObject({
      dossierReviewMultiplier: 1.18,
      reliefMultiplierFloor: 1.35,
      state: "boosted"
    });
    expect(townResidentBehaviorCoverageIntensitySignal(intensity).tone).toBe("neutral");
  });

  it("intensifies resident actions when behavior coverage is stuck", () => {
    const intensity = townResidentBehaviorCoverageIntensity({
      consecutiveMissedHigh: 2,
      highCoverageRate: 0,
      state: "stuck"
    });

    expect(intensity).toMatchObject({
      dossierReviewMultiplier: 1.24,
      reliefMultiplierFloor: 1.55,
      state: "intensified"
    });
    expect(townResidentBehaviorCoverageIntensitySignal(intensity)).toMatchObject({
      tone: "warn",
      value: expect.stringContaining("relief floor x1.55")
    });
  });
});
