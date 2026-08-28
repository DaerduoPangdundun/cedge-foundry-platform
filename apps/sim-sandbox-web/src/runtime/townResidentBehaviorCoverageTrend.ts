import type { TownBranchHistoryEntry, TownDecisionSignal } from "./townSimulationTypes";
import type { TownResidentBehaviorIntent } from "./townResidentBehaviorIntent";
import { summarizeTownResidentBehaviorCoverage, type TownResidentBehaviorCoverageSummary } from "./townResidentBehaviorCoverage";

export interface TownResidentBehaviorCoverageTrendEntry {
  readonly coveredCount: number;
  readonly highCoveredCount: number;
  readonly highIntentCount: number;
  readonly historyId: string;
  readonly missedHighCount: number;
  readonly state: TownResidentBehaviorCoverageSummary["state"];
  readonly targetCount: number;
  readonly tickTo: number;
}

export interface TownResidentBehaviorCoverageTrend {
  readonly consecutiveMissedHigh: number;
  readonly coverageRate: number;
  readonly entries: readonly TownResidentBehaviorCoverageTrendEntry[];
  readonly highCoverageRate: number;
  readonly state: "idle" | "covered" | "recovering" | "stuck";
  readonly totalCovered: number;
  readonly totalHighCovered: number;
  readonly totalHighIntents: number;
  readonly totalIntents: number;
}

export function summarizeTownResidentBehaviorCoverageTrend(
  intents: readonly TownResidentBehaviorIntent[],
  history: readonly Pick<TownBranchHistoryEntry, "id" | "targetObjectIds" | "tickTo">[],
  limit = 3
): TownResidentBehaviorCoverageTrend {
  const entries = history.slice(0, limit).map((entry): TownResidentBehaviorCoverageTrendEntry => {
    const coverage = summarizeTownResidentBehaviorCoverage(intents, entry);
    return {
      coveredCount: coverage.coveredCount,
      highCoveredCount: coverage.highCoveredCount,
      highIntentCount: coverage.highIntentCount,
      historyId: entry.id,
      missedHighCount: coverage.missedHighCount,
      state: coverage.state,
      targetCount: coverage.targetCount,
      tickTo: entry.tickTo
    };
  });
  const totalIntentSlots = entries.length * intents.slice(0, 8).length;
  const totalCovered = entries.reduce((sum, entry) => sum + entry.coveredCount, 0);
  const totalHighIntents = entries.reduce((sum, entry) => sum + entry.highIntentCount, 0);
  const totalHighCovered = entries.reduce((sum, entry) => sum + entry.highCoveredCount, 0);

  return {
    consecutiveMissedHigh: consecutiveMissedHigh(entries),
    coverageRate: rate(totalCovered, entries.length * Math.max(intents.slice(0, 8).length, 1)),
    entries,
    highCoverageRate: rate(totalHighCovered, totalHighIntents),
    state: trendState(entries),
    totalCovered,
    totalHighCovered,
    totalHighIntents,
    totalIntents: totalIntentSlots
  };
}

export function townResidentBehaviorCoverageTrendSignal(summary: TownResidentBehaviorCoverageTrend): TownDecisionSignal {
  return {
    label: "Behavior coverage trend",
    tone: summary.state === "stuck" ? "warn" : summary.state === "recovering" || summary.state === "idle" ? "neutral" : "good",
    value: `${summary.state}:${summary.consecutiveMissedHigh} missed streak / ${Math.round(summary.highCoverageRate * 100)}% high / ${summary.entries.length} runs`
  };
}

function consecutiveMissedHigh(entries: readonly TownResidentBehaviorCoverageTrendEntry[]): number {
  let count = 0;
  for (const entry of entries) {
    if (entry.missedHighCount <= 0) break;
    count += 1;
  }
  return count;
}

function trendState(entries: readonly TownResidentBehaviorCoverageTrendEntry[]): TownResidentBehaviorCoverageTrend["state"] {
  if (!entries.length) return "idle";
  const streak = consecutiveMissedHigh(entries);
  if (streak >= 2) return "stuck";
  if (streak === 1) return "recovering";
  return entries.some((entry) => entry.state === "covered" || entry.highCoveredCount > 0) ? "covered" : "idle";
}

function rate(numerator: number, denominator: number): number {
  if (denominator <= 0) return 0;
  return Math.round((numerator / denominator) * 100) / 100;
}
