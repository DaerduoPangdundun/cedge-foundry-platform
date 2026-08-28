import type { PolicyLever, TownDecisionSignal, TownSimulationSnapshot } from "./townSimulationTypes";

export interface TownPolicyLifecycleSummary {
  readonly activeEffectCount: number;
  readonly activeLeverCount: number;
  readonly averagePriorityScore?: number;
  readonly evidenceBackedEffectCount: number;
  readonly missingEvidenceEffectCount: number;
  readonly maxRemainingTicks: number;
  readonly priorityScoredEffectCount: number;
  readonly state: "clear" | "active" | "expiring";
  readonly topLevers: readonly PolicyLever[];
}

export function summarizeTownPolicyLifecycle(
  snapshot: Pick<TownSimulationSnapshot, "policyEffectEvidence" | "policyLifecycle" | "policyLevers">
): TownPolicyLifecycleSummary {
  const activeLevers = snapshot.policyLevers
    .filter((lever) => lever.effectStatus === "active" || (lever.activeEffectCount ?? 0) > 0)
    .sort((left, right) => (right.remainingTicks ?? 0) - (left.remainingTicks ?? 0));
  const activeEffectCount = snapshot.policyLifecycle?.activeEffectCount
    ?? activeLevers.reduce((sum, lever) => sum + (lever.activeEffectCount ?? 0), 0);
  const evidenceBackedEffectCount = snapshot.policyEffectEvidence?.evidenceBackedEffectCount
    ?? activeLevers.reduce((sum, lever) => sum + Math.min(lever.activeEffectCount ?? 0, lever.activeEffectEvidenceEventIds?.length ?? 0), 0);
  const missingEvidenceEffectCount = snapshot.policyEffectEvidence?.missingEvidenceEffectCount
    ?? Math.max(0, activeEffectCount - evidenceBackedEffectCount);
  const maxRemainingTicks = snapshot.policyLifecycle?.maxRemainingTicks
    ?? activeLevers.reduce((max, lever) => Math.max(max, lever.remainingTicks ?? 0), 0);
  const priorityScores = activeLevers.flatMap((lever) => lever.activeEffectPriorityScores ?? []);
  const priorityScoredEffectCount = snapshot.policyLifecycle?.priorityScoredEffectCount ?? priorityScores.length;
  const averagePriorityScore = snapshot.policyLifecycle?.averagePriorityScore ?? (priorityScores.length
    ? round(priorityScores.reduce((sum, score) => sum + score, 0) / priorityScores.length)
    : undefined);

  return {
    activeEffectCount,
    activeLeverCount: activeLevers.length,
    averagePriorityScore,
    evidenceBackedEffectCount,
    missingEvidenceEffectCount,
    maxRemainingTicks,
    priorityScoredEffectCount,
    state: snapshot.policyLifecycle?.state ?? (activeEffectCount === 0 ? "clear" : maxRemainingTicks <= 1 ? "expiring" : "active"),
    topLevers: activeLevers.slice(0, 3)
  };
}

export function townPolicyLifecycleSignal(summary: TownPolicyLifecycleSummary): TownDecisionSignal {
  const missingEvidence = summary.missingEvidenceEffectCount > 0;
  return {
    label: "Policy lifecycle",
    tone: summary.state === "clear" ? "good" : summary.state === "active" && !missingEvidence ? "neutral" : "warn",
    value: summary.state === "clear"
      ? "clear:0 active"
      : `${summary.state}:${summary.activeEffectCount} active / ${summary.maxRemainingTicks} ticks left / evidence ${summary.evidenceBackedEffectCount}/${summary.activeEffectCount}${summary.priorityScoredEffectCount > 0 ? ` / priority ${Math.round((summary.averagePriorityScore ?? 0) * 100)}` : ""}`
  };
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}
