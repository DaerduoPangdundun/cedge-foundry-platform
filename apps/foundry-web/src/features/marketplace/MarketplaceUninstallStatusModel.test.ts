import { describe, expect, it } from "vitest";
import {
  marketplaceUninstallStatusLabelKey,
  productInstallState
} from "./MarketplaceModel";
import type {
  MarketplaceInstallation,
  MarketplaceProduct
} from "../../shared/types";

describe("Marketplace uninstall status labels", () => {
  it.each([
    ["awaiting_authorization", "marketplace.uninstallAwaitingAuthorization"],
    ["creating_cleanup_drafts", "marketplace.uninstallCreatingCleanup"],
    ["awaiting_cleanup_review", "marketplace.uninstallAwaitingCleanupReview"],
    ["completed", "marketplace.uninstallCompleted"],
    ["failed", "marketplace.uninstallFailed"]
  ] as const)("maps %s to a user-visible label", (status, expected) => {
    expect(marketplaceUninstallStatusLabelKey(status)).toBe(expected);
  });

  it("makes a product available again after its latest installation is uninstalled", () => {
    expect(productInstallState(
      { productId: "starter" } as MarketplaceProduct,
      [{
        installationId: "installation-one",
        productId: "starter",
        status: "uninstalled",
        installedAt: "2026-07-30T00:00:00.000Z"
      } as MarketplaceInstallation]
    )).toBe("available");
  });
});
