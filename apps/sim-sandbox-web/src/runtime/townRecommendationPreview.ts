import type { TownRecommendation, TownRecommendationPreview, TownSimulationSnapshot } from "./townSimulationTypes";

export function previewTownRecommendation(
  snapshot: TownSimulationSnapshot,
  recommendation: TownRecommendation
): TownRecommendationPreview {
  const projectedRelief = nonNegative(recommendation.expectedUnmetDemandReduction);
  const cost = nonNegative(recommendation.estimatedCost);
  const pressure = recommendationPressure(snapshot, recommendation);
  const reliefScore = pressure > 0 ? Math.min(1, projectedRelief / pressure) : Math.min(1, projectedRelief);
  const costPenalty = cost > 0 ? Math.min(0.5, cost / Math.max(1, totalResources(snapshot)) / 2) : 0;
  const score = recommendation.priorityScore !== undefined
    ? round(clamp(recommendation.priorityScore, 0, 1))
    : round(clamp(recommendation.confidence * 0.55 + reliefScore * 0.55 - costPenalty, 0, 1));

  const source = recommendation.evidenceSource ? "backend_evidence" : "local";
  return {
    confidence: round(recommendation.confidence),
    cost: round(cost),
    label: `${recommendation.strategy ?? "candidate"} preview`,
    projectedRelief: round(projectedRelief),
    score,
    source,
    verdict: previewVerdict(score)
  };
}

function previewVerdict(score: number): TownRecommendationPreview["verdict"] {
  if (score >= 0.72) return "strong";
  if (score >= 0.42) return "balanced";
  return "weak";
}

function townPressure(snapshot: TownSimulationSnapshot): number {
  return snapshot.districts.reduce((sum, district) => sum + district.stress, 0);
}

function residentPressure(snapshot: TownSimulationSnapshot): number {
  return snapshot.residentSamples.reduce((sum, resident) => sum + resident.stress * 0.58 + resident.serviceNeed * 0.42, 0);
}

function recommendationPressure(snapshot: TownSimulationSnapshot, recommendation: TownRecommendation): number {
  if (recommendation.actionTypeId === "town.policy.resident_relief") return residentPressure(snapshot);
  return townPressure(snapshot);
}

function totalResources(snapshot: TownSimulationSnapshot): number {
  return snapshot.resources.reduce((sum, resource) => sum + resource.current, 0);
}

function nonNegative(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}
