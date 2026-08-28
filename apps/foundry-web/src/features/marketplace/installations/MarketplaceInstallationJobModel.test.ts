import { describe, expect, it } from "vitest";
import {
  marketplaceInstallationCanReconcile,
  marketplaceInstallationJobLabelKey
} from "../MarketplaceModel";
import type { MarketplaceInstallation } from "#shared/marketplace";

describe("Marketplace installation job model", () => {
  it("maps every persisted phase to a visible status label", () => {
    expect([
      "creating_outputs",
      "awaiting_review",
      "completed",
      "failed"
    ].map((phase) => marketplaceInstallationJobLabelKey(
      phase as Parameters<typeof marketplaceInstallationJobLabelKey>[0]
    ))).toEqual([
      "marketplace.jobCreatingOutputs",
      "marketplace.jobAwaitingReview",
      "marketplace.jobCompleted",
      "marketplace.jobFailed"
    ]);
  });

  it("offers reconciliation only for the current project's review gate", () => {
    const installation = {
      installationId: "installation-one",
      productId: "product-one",
      productName: "Product one",
      version: "1.0.0",
      projectId: "project-one",
      projectName: "Project one",
      status: "installing",
      installedAt: "2026-07-30T00:00:00.000Z",
      installedBy: "installer",
      inputValues: {},
      generatedDraftIds: ["draft-one"],
      job: {
        phase: "awaiting_review",
        startedAt: "2026-07-30T00:00:00.000Z",
        updatedAt: "2026-07-30T00:00:00.000Z"
      }
    } satisfies MarketplaceInstallation;

    expect(marketplaceInstallationCanReconcile(
      installation, "project-one"
    )).toBe(true);
    expect(marketplaceInstallationCanReconcile(
      installation, "project-two"
    )).toBe(false);
    expect(marketplaceInstallationCanReconcile(
      { ...installation, status: "installed" }, "project-one"
    )).toBe(false);
  });
});
