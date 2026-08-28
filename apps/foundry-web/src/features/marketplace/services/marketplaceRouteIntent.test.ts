import { describe, expect, it } from "vitest";
import { marketplaceRouteIntent } from "./marketplaceRouteIntent";

describe("marketplaceRouteIntent", () => {
  it("parses an AIP Now install deep link", () => {
    expect(marketplaceRouteIntent("?section=marketplace&marketplaceProductId=school-kit&marketplaceAction=install"))
      .toEqual({ action: "install", productId: "school-kit" });
  });

  it("defaults a product deep link to viewing details", () => {
    expect(marketplaceRouteIntent("?marketplaceProductId=maritime-kit"))
      .toEqual({ action: "view", productId: "maritime-kit" });
  });

  it("ignores links without a product id", () => {
    expect(marketplaceRouteIntent("?marketplaceAction=install")).toBeNull();
  });
});
