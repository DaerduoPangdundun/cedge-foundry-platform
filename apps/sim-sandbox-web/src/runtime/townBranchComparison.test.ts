import { describe, expect, it } from "vitest";

import { createDraftTownSnapshot } from "./draftTownScenario";
import { bestTownRecommendationBranch, compareTownRecommendationBranches } from "./townBranchComparison";
import type { TownRecommendation, TownRecommendationPreview, TownSimulationSnapshot } from "./townSimulationTypes";

describe("compareTownRecommendationBranches", () => {
  it("ranks recommendation branches by preview score", () => {
    const snapshot = snapshotWithRecommendations([
      recommendation("rec-buffer", "Buffer", "buffer"),
      recommendation("rec-surge", "Surge", "aggressive"),
      recommendation("rec-conservative", "Lift", "conservative")
    ]);
    const previews: Record<string, TownRecommendationPreview> = {
      "rec-buffer": preview(0.51, "balanced", "dry_run"),
      "rec-surge": preview(0.82, "strong", "dry_run"),
      "rec-conservative": preview(0.62, "balanced", "local")
    };

    const rows = compareTownRecommendationBranches(snapshot, previews);

    expect(rows.map((row) => row.actionId)).toEqual(["rec-surge", "rec-conservative", "rec-buffer"]);
    expect(rows.map((row) => row.rank)).toEqual([1, 2, 3]);
    expect(bestTownRecommendationBranch(rows)?.label).toBe("Surge");
  });

  it("prefers dry-run evidence when scores tie", () => {
    const snapshot = snapshotWithRecommendations([
      recommendation("rec-local", "Local", "buffer"),
      recommendation("rec-dry", "Dry run", "aggressive")
    ]);

    const rows = compareTownRecommendationBranches(snapshot, {
      "rec-local": preview(0.7, "balanced", "local"),
      "rec-dry": preview(0.7, "balanced", "dry_run")
    });

    expect(rows[0]?.actionId).toBe("rec-dry");
  });

  it("prefers backend preview over client projection when scores tie", () => {
    const snapshot = snapshotWithRecommendations([
      recommendation("rec-client", "Client", "buffer"),
      recommendation("rec-backend-preview", "Backend preview", "aggressive")
    ]);

    const rows = compareTownRecommendationBranches(snapshot, {
      "rec-client": preview(0.72, "balanced", "client_projection"),
      "rec-backend-preview": preview(0.72, "balanced", "backend_preview")
    });

    expect(rows[0]).toMatchObject({
      actionId: "rec-backend-preview",
      source: "backend_preview"
    });
  });

  it("prefers backend evidence over local previews when scores tie", () => {
    const snapshot = snapshotWithRecommendations([
      recommendation("rec-local", "Local", "buffer"),
      {
        ...recommendation("rec-backend", "Backend", "aggressive"),
        evidenceEventId: "event-backend",
        evidenceSource: "proposal_evidence"
      }
    ]);

    const rows = compareTownRecommendationBranches(snapshot, {});

    expect(rows[0]).toMatchObject({
      actionId: "rec-backend",
      source: "backend_evidence"
    });
  });
});

function snapshotWithRecommendations(recommendations: readonly TownRecommendation[]): TownSimulationSnapshot {
  return {
    ...createDraftTownSnapshot(0),
    recommendations
  };
}

function recommendation(
  id: string,
  title: string,
  strategy: TownRecommendation["strategy"]
): TownRecommendation {
  return {
    actionTypeId: "town.policy.adjust_services",
    confidence: 0.7,
    estimatedCost: 4,
    expectedUnmetDemandAfter: 0,
    expectedUnmetDemandReduction: 2,
    id,
    parameters: {},
    rationale: title,
    strategy,
    targetObjectIds: ["utility"],
    title
  };
}

function preview(
  score: number,
  verdict: TownRecommendationPreview["verdict"],
  source: TownRecommendationPreview["source"]
): TownRecommendationPreview {
  return {
    confidence: score,
    cost: 4,
    label: "preview",
    projectedRelief: 2,
    score,
    source,
    verdict
  };
}
