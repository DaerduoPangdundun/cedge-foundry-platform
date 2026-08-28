import type { TownBranchHistoryEntry, TownDecisionSignal, TownResidentCareEffectivenessBackendSummary } from "./townSimulationTypes";

export function townResidentImpactSignal(
  entry: Pick<TownBranchHistoryEntry, "residentCareEffectiveness" | "residentImpactTraces" | "residentServiceNeedDelta" | "residentStressDelta" | "strainedResidentDelta">
): TownDecisionSignal | undefined {
  if (entry.residentCareEffectiveness) return residentImpactSignalFromBackend(entry.residentCareEffectiveness);
  const traces = entry.residentImpactTraces ?? [];
  if (!traces.length && entry.residentStressDelta === undefined && entry.residentServiceNeedDelta === undefined && entry.strainedResidentDelta === undefined) {
    return undefined;
  }
  const affected = traces.length ? `${traces.length} resident${traces.length === 1 ? "" : "s"}` : "aggregate";
  return {
    label: "Resident impact",
    tone: residentImpactTone(entry),
    value: `${residentImpactState(entry)}:${affected} / stress ${formatSigned(entry.residentStressDelta ?? 0)} / need ${formatSigned(entry.residentServiceNeedDelta ?? 0)} / watch ${formatSigned(entry.strainedResidentDelta ?? 0)}`
  };
}

function residentImpactSignalFromBackend(summary: TownResidentCareEffectivenessBackendSummary): TownDecisionSignal | undefined {
  if (summary.state === "empty" && summary.affectedTargets === 0 && summary.stressDelta === 0 && summary.serviceNeedDelta === 0) {
    return undefined;
  }
  return {
    label: "Resident impact",
    tone: summary.state === "worsening" ? "warn" : summary.state === "empty" ? "neutral" : "good",
    value: `${residentImpactBackendState(summary)}:${summary.affectedTargets} care target${summary.affectedTargets === 1 ? "" : "s"} / stress ${formatSigned(summary.stressDelta)} / need ${formatSigned(summary.serviceNeedDelta)} / improved ${summary.improvedTargets}/${summary.affectedTargets}`
  };
}

function residentImpactBackendState(summary: TownResidentCareEffectivenessBackendSummary): "improved" | "mixed" | "neutral" | "worse" {
  if (summary.state === "effective") return "improved";
  if (summary.state === "worsening") return "worse";
  if (summary.state === "mixed") return "mixed";
  return "neutral";
}

function residentImpactTone(
  entry: Pick<TownBranchHistoryEntry, "residentServiceNeedDelta" | "residentStressDelta" | "strainedResidentDelta">
): TownDecisionSignal["tone"] {
  const stressDelta = entry.residentStressDelta ?? 0;
  const needDelta = entry.residentServiceNeedDelta ?? 0;
  const watchDelta = entry.strainedResidentDelta ?? 0;
  if (stressDelta <= 0 && needDelta <= 0 && watchDelta <= 0 && (stressDelta < 0 || needDelta < 0 || watchDelta < 0)) return "good";
  if (stressDelta > 0 || needDelta > 0 || watchDelta > 0) return "warn";
  return "neutral";
}

function residentImpactState(
  entry: Pick<TownBranchHistoryEntry, "residentServiceNeedDelta" | "residentStressDelta" | "strainedResidentDelta">
): "improved" | "mixed" | "neutral" | "worse" {
  const stressDelta = entry.residentStressDelta ?? 0;
  const needDelta = entry.residentServiceNeedDelta ?? 0;
  const watchDelta = entry.strainedResidentDelta ?? 0;
  const improved = stressDelta < 0 || needDelta < 0 || watchDelta < 0;
  const worse = stressDelta > 0 || needDelta > 0 || watchDelta > 0;
  if (improved && !worse) return "improved";
  if (worse && !improved) return "worse";
  if (improved || worse) return "mixed";
  return "neutral";
}

function formatSigned(value: number): string {
  if (Math.abs(value) < 0.001) return "0";
  return value > 0 ? `+${value}` : String(value);
}
