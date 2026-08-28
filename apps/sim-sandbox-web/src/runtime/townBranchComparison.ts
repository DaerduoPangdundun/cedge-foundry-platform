import { previewTownRecommendation } from "./townRecommendationPreview";
import type {
  TownBranchComparisonRow,
  TownRecommendation,
  TownRecommendationPreview,
  TownSimulationSnapshot
} from "./townSimulationTypes";

export function compareTownRecommendationBranches(
  snapshot: TownSimulationSnapshot,
  previews: Readonly<Record<string, TownRecommendationPreview>>
): readonly TownBranchComparisonRow[] {
  return snapshot.recommendations
    .map((recommendation) => comparisonRow(snapshot, recommendation, previews[recommendation.id]))
    .sort(compareRows)
    .map((row, index) => ({
      ...row,
      rank: index + 1
    }));
}

export function bestTownRecommendationBranch(
  rows: readonly TownBranchComparisonRow[]
): TownBranchComparisonRow | undefined {
  return rows[0];
}

function comparisonRow(
  snapshot: TownSimulationSnapshot,
  recommendation: TownRecommendation,
  preview: TownRecommendationPreview | undefined
): TownBranchComparisonRow {
  const effectivePreview = preview ?? previewTownRecommendation(snapshot, recommendation);
  return {
    actionId: recommendation.id,
    label: recommendation.title,
    rank: 0,
    score: effectivePreview.score,
    strategy: recommendation.strategy,
    source: effectivePreview.source ?? "local",
    stressDelta: effectivePreview.stressDelta,
    verdict: effectivePreview.verdict
  };
}

function compareRows(left: TownBranchComparisonRow, right: TownBranchComparisonRow): number {
  const scoreDelta = right.score - left.score;
  if (Math.abs(scoreDelta) > 0.001) return scoreDelta;
  return sourceWeight(right.source) - sourceWeight(left.source);
}

function sourceWeight(source: TownBranchComparisonRow["source"]): number {
  if (source === "backend_preview") return 4;
  if (source === "backend_evidence") return 3;
  if (source === "dry_run") return 2;
  if (source === "client_projection") return 1;
  return 0;
}
