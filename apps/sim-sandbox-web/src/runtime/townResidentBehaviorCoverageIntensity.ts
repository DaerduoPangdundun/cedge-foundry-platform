import type { TownDecisionSignal } from "./townSimulationTypes";
import type { TownResidentBehaviorCoverageTrend } from "./townResidentBehaviorCoverageTrend";

export interface TownResidentBehaviorCoverageIntensity {
  readonly detail: string;
  readonly dossierReviewMultiplier: number;
  readonly label: string;
  readonly reliefMultiplierFloor: number;
  readonly state: "baseline" | "boosted" | "intensified";
}

export function townResidentBehaviorCoverageIntensity(
  trend: Pick<TownResidentBehaviorCoverageTrend, "consecutiveMissedHigh" | "highCoverageRate" | "state">
): TownResidentBehaviorCoverageIntensity {
  if (trend.state === "stuck" || trend.consecutiveMissedHigh >= 2) {
    return {
      detail: `${trend.consecutiveMissedHigh} consecutive high-priority misses; intensify resident actions until coverage recovers.`,
      dossierReviewMultiplier: 1.24,
      label: "Behavior coverage intensified",
      reliefMultiplierFloor: 1.55,
      state: "intensified"
    };
  }
  if (trend.state === "recovering" || trend.consecutiveMissedHigh === 1 || trend.highCoverageRate < 0.5) {
    return {
      detail: `${trend.consecutiveMissedHigh} recent high-priority miss; boost resident actions while coverage stabilizes.`,
      dossierReviewMultiplier: 1.18,
      label: "Behavior coverage boosted",
      reliefMultiplierFloor: 1.35,
      state: "boosted"
    };
  }
  return {
    detail: "Resident behavior coverage is stable; keep baseline action strength.",
    dossierReviewMultiplier: 1.08,
    label: "Behavior coverage baseline",
    reliefMultiplierFloor: 1.2,
    state: "baseline"
  };
}

export function townResidentBehaviorCoverageIntensitySignal(
  intensity: TownResidentBehaviorCoverageIntensity
): TownDecisionSignal {
  return {
    label: "Behavior intensity",
    tone: intensity.state === "intensified" ? "warn" : intensity.state === "boosted" ? "neutral" : "good",
    value: `${intensity.state}:relief floor x${intensity.reliefMultiplierFloor} / review x${intensity.dossierReviewMultiplier}`
  };
}
