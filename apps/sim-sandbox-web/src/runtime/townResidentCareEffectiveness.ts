import { summarizeTownResidentCareOutcome } from "./townResidentCareOutcome";
import type { TownBranchHistoryEntry, TownDecisionSignal, TownResidentCareEffectivenessBackendSummary } from "./townSimulationTypes";

export interface TownResidentCareEffectivenessSummary {
  readonly affectedTargets: number;
  readonly improvedTargets: number;
  readonly label: string;
  readonly runsWithOutcome: number;
  readonly serviceNeedDelta: number;
  readonly state: "empty" | "effective" | "mixed" | "worsening";
  readonly stressDelta: number;
  readonly worsenedTargets: number;
}

export function summarizeTownResidentCareEffectiveness(
  history: readonly TownBranchHistoryEntry[],
  backendSummary?: TownResidentCareEffectivenessBackendSummary
): TownResidentCareEffectivenessSummary {
  if (backendSummary) return careEffectivenessFromBackend(backendSummary);
  const outcomes = history
    .map((entry) => summarizeTownResidentCareOutcome(entry))
    .filter((outcome): outcome is NonNullable<typeof outcome> => Boolean(outcome));
  if (!outcomes.length) {
    return {
      affectedTargets: 0,
      improvedTargets: 0,
      label: "No care outcomes",
      runsWithOutcome: 0,
      serviceNeedDelta: 0,
      state: "empty",
      stressDelta: 0,
      worsenedTargets: 0
    };
  }
  const affectedTargets = sum(outcomes.map((outcome) => outcome.affectedTargets));
  const improvedTargets = sum(outcomes.map((outcome) => outcome.improvedTargets));
  const worsenedTargets = sum(outcomes.map((outcome) => outcome.worsenedTargets));
  const stressDelta = round(sum(outcomes.map((outcome) => outcome.stressDelta)));
  const serviceNeedDelta = round(sum(outcomes.map((outcome) => outcome.serviceNeedDelta)));
  const state: TownResidentCareEffectivenessSummary["state"] = worsenedTargets > 0
    ? "worsening"
    : improvedTargets > 0
      ? improvedTargets === affectedTargets ? "effective" : "mixed"
      : "mixed";

  return {
    affectedTargets,
    improvedTargets,
    label: `${improvedTargets}/${affectedTargets} care targets improved`,
    runsWithOutcome: outcomes.length,
    serviceNeedDelta,
    state,
    stressDelta,
    worsenedTargets
  };
}

function careEffectivenessFromBackend(
  backend: TownResidentCareEffectivenessBackendSummary
): TownResidentCareEffectivenessSummary {
  return {
    affectedTargets: backend.affectedTargets,
    improvedTargets: backend.improvedTargets,
    label: backend.state === "empty" ? "No care outcomes" : `${backend.improvedTargets}/${backend.affectedTargets} care targets improved`,
    runsWithOutcome: backend.runsWithOutcome,
    serviceNeedDelta: backend.serviceNeedDelta,
    state: backend.state,
    stressDelta: backend.stressDelta,
    worsenedTargets: backend.worsenedTargets
  };
}

export function townResidentCareEffectivenessSignal(summary: TownResidentCareEffectivenessSummary): TownDecisionSignal {
  return {
    label: "Care effectiveness",
    tone: summary.state === "empty" ? "neutral" : summary.state === "worsening" ? "warn" : "good",
    value: summary.state === "empty"
      ? "empty:0 outcomes"
      : `${summary.state}:${summary.improvedTargets}/${summary.affectedTargets} targets / stress ${formatSigned(summary.stressDelta)} / need ${formatSigned(summary.serviceNeedDelta)}`
  };
}

function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

function formatSigned(value: number): string {
  if (Math.abs(value) < 0.001) return "0";
  return value > 0 ? `+${value}` : String(value);
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}
