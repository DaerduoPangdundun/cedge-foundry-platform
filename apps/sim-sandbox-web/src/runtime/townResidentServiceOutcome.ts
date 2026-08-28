import type { TownDecisionSignal, TownResidentServiceOutcomeBackendSummary } from "./townSimulationTypes";

export function townResidentServiceOutcomeSignal(
  summary: TownResidentServiceOutcomeBackendSummary
): TownDecisionSignal {
  const evidence = summary.demandCount > 0 ? ` / evidence ${summary.evidenceEventCount}/${summary.demandCount}` : "";
  const value = `service ${summary.state}: ${summary.servedCount}/${summary.demandCount} served / wait ${summary.waitingCount} / cap ${summary.capacity} / load ${Math.round(summary.utilization * 100)}%${evidence}`;
  return {
    label: "Service outcome",
    tone: summary.evidenceState === "missing" || summary.state === "overloaded" || summary.state === "queued" ? "warn" : summary.state === "served" ? "good" : "neutral",
    value
  };
}
