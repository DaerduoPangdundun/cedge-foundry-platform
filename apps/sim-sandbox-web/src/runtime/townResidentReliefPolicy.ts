import type { TownResidentCareEffectivenessSummary } from "./townResidentCareEffectiveness";

export interface TownResidentReliefPolicy {
  readonly detail: string;
  readonly label: string;
  readonly reliefMultiplier: number;
  readonly state: "baseline" | "boosted" | "intensified";
}

export function townResidentReliefPolicy(
  effectiveness: Pick<TownResidentCareEffectivenessSummary, "label" | "serviceNeedDelta" | "state" | "stressDelta">
): TownResidentReliefPolicy {
  if (effectiveness.state === "worsening") {
    return {
      detail: `${effectiveness.label}; increase relief because care targets are worsening.`,
      label: "Relief intensified",
      reliefMultiplier: 1.45,
      state: "intensified"
    };
  }
  if (effectiveness.state === "mixed") {
    return {
      detail: `${effectiveness.label}; apply a moderate relief boost.`,
      label: "Relief boosted",
      reliefMultiplier: 1.3,
      state: "boosted"
    };
  }
  return {
    detail: `${effectiveness.label}; keep baseline resident relief.`,
    label: "Relief baseline",
    reliefMultiplier: 1.2,
    state: "baseline"
  };
}
