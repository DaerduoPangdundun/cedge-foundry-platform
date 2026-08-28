import type { TownBranchHistoryEntry, TownDecisionSignal, TownResidentImpactTrace } from "./townSimulationTypes";

export interface TownResidentCareOutcomeSummary {
  readonly affectedTargets: number;
  readonly improvedTargets: number;
  readonly serviceNeedDelta: number;
  readonly stressDelta: number;
  readonly targetCount: number;
  readonly tone: TownDecisionSignal["tone"];
  readonly worsenedTargets: number;
}

export function summarizeTownResidentCareOutcome(
  entry: Pick<TownBranchHistoryEntry, "residentImpactTraces" | "targetObjectIds">
): TownResidentCareOutcomeSummary | undefined {
  const targetIds = new Set(entry.targetObjectIds);
  const targetTraces = (entry.residentImpactTraces ?? []).filter((trace) => targetIds.has(trace.id));
  if (!targetIds.size || !targetTraces.length) return undefined;
  const stressDelta = round(sum(targetTraces.map((trace) => trace.stressDelta)));
  const serviceNeedDelta = round(sum(targetTraces.map((trace) => trace.serviceNeedDelta)));
  const improvedTargets = targetTraces.filter(isImprovedTrace).length;
  const worsenedTargets = targetTraces.filter(isWorsenedTrace).length;
  return {
    affectedTargets: targetTraces.length,
    improvedTargets,
    serviceNeedDelta,
    stressDelta,
    targetCount: targetIds.size,
    tone: worsenedTargets > 0 ? "warn" : improvedTargets > 0 ? "good" : "neutral",
    worsenedTargets
  };
}

export function townResidentCareOutcomeSignal(
  entry: Pick<TownBranchHistoryEntry, "residentImpactTraces" | "targetObjectIds">
): TownDecisionSignal | undefined {
  const summary = summarizeTownResidentCareOutcome(entry);
  if (!summary) return undefined;
  return {
    label: "Care outcome",
    tone: summary.tone,
    value: `${summary.improvedTargets}/${summary.affectedTargets} improved targets / stress ${formatSigned(summary.stressDelta)} / need ${formatSigned(summary.serviceNeedDelta)}`
  };
}

function isImprovedTrace(trace: TownResidentImpactTrace): boolean {
  return trace.stressDelta <= 0 && trace.serviceNeedDelta <= 0 && (trace.stressDelta < 0 || trace.serviceNeedDelta < 0);
}

function isWorsenedTrace(trace: TownResidentImpactTrace): boolean {
  return trace.stressDelta > 0 || trace.serviceNeedDelta > 0;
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
