import type { TownBranchHistoryEntry, TownDecisionSignal, TownResidentBehaviorCoverageBackendSummary } from "./townSimulationTypes";
import type { TownResidentBehaviorIntent } from "./townResidentBehaviorIntent";

export interface TownResidentBehaviorCoverageItem {
  readonly covered: boolean;
  readonly intentId: string;
  readonly priority: TownResidentBehaviorIntent["priority"];
  readonly residentId: string;
  readonly residentLabel: string;
  readonly type: TownResidentBehaviorIntent["type"];
}

export interface TownResidentBehaviorCoverageSummary {
  readonly coveredCount: number;
  readonly highCoveredCount: number;
  readonly highIntentCount: number;
  readonly items: readonly TownResidentBehaviorCoverageItem[];
  readonly missedHighCount: number;
  readonly state: "idle" | "covered" | "partial" | "missed";
  readonly targetCount: number;
  readonly totalIntentCount: number;
}

export function summarizeTownResidentBehaviorCoverage(
  intents: readonly TownResidentBehaviorIntent[],
  latestEntry?: Pick<TownBranchHistoryEntry, "targetObjectIds">,
  backendSummary?: TownResidentBehaviorCoverageBackendSummary
): TownResidentBehaviorCoverageSummary {
  const targetIds = new Set(latestEntry?.targetObjectIds ?? []);
  const items = intents.slice(0, 8).map((intent): TownResidentBehaviorCoverageItem => ({
    covered: intentCovered(intent, targetIds),
    intentId: intent.id,
    priority: intent.priority,
    residentId: intent.residentId,
    residentLabel: intent.residentLabel,
    type: intent.type
  }));
  const coveredCount = items.filter((item) => item.covered).length;
  const highIntentCount = items.filter((item) => item.priority === "high").length;
  const highCoveredCount = items.filter((item) => item.priority === "high" && item.covered).length;
  const missedHighCount = highIntentCount - highCoveredCount;

  return {
    coveredCount: backendSummary?.coveredCount ?? coveredCount,
    highCoveredCount: backendSummary?.highCoveredCount ?? highCoveredCount,
    highIntentCount: backendSummary?.highIntentCount ?? highIntentCount,
    items,
    missedHighCount: backendSummary?.missedHighCount ?? missedHighCount,
    state: backendSummary?.state ?? coverageState(items.length, coveredCount, highIntentCount, highCoveredCount, targetIds.size),
    targetCount: targetIds.size,
    totalIntentCount: backendSummary?.totalIntentCount ?? items.length
  };
}

export function townResidentBehaviorCoverageSignal(summary: TownResidentBehaviorCoverageSummary): TownDecisionSignal {
  return {
    label: "Behavior coverage",
    tone: summary.state === "missed" ? "warn" : summary.state === "partial" || summary.state === "idle" ? "neutral" : "good",
    value: `${summary.state}:${summary.coveredCount}/${summary.totalIntentCount} covered / ${summary.highCoveredCount}/${summary.highIntentCount} high / ${summary.targetCount} targets`
  };
}

function intentCovered(intent: TownResidentBehaviorIntent, targetIds: ReadonlySet<string>): boolean {
  if (!targetIds.size) return false;
  if (targetIds.has(intent.residentId)) return true;
  return intent.targetObjectIds.some((targetId) => targetIds.has(targetId));
}

function coverageState(
  totalIntentCount: number,
  coveredCount: number,
  highIntentCount: number,
  highCoveredCount: number,
  targetCount: number
): TownResidentBehaviorCoverageSummary["state"] {
  if (!totalIntentCount || !targetCount) return "idle";
  if (highIntentCount > 0 && highCoveredCount === 0) return "missed";
  if (coveredCount === totalIntentCount || (highIntentCount > 0 && highCoveredCount === highIntentCount)) return "covered";
  if (coveredCount > 0) return "partial";
  return "missed";
}
