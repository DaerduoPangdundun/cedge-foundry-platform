import { describe, expect, it } from "vitest";
import type { MarketplaceProduct, MarketplaceProductVersion } from "../../../shared/types";
import {
  marketplaceInstallRequest,
  marketplaceProductForVersion,
  marketplaceVersionsForProduct
} from "../MarketplaceModel";

describe("Marketplace product version model", () => {
  it("orders and selects immutable versions for one product", () => {
    const latest = product("2.0.0");
    const versions: MarketplaceProductVersion[] = [
      version(product("1.0.0"), "2026-01-01T00:00:00.000Z"),
      version(latest, "2026-02-01T00:00:00.000Z")
    ];

    expect(marketplaceVersionsForProduct("starter", versions).map((item) => item.version))
      .toEqual(["2.0.0", "1.0.0"]);
    expect(marketplaceProductForVersion(latest, versions, "1.0.0").version).toBe("1.0.0");
  });

  it("locks installation preflight and execution to the selected version", () => {
    const request = marketplaceInstallRequest(
      product("1.0.0"),
      "project-one",
      "Project one",
      {}
    );

    expect(request).toMatchObject({
      productId: "starter",
      version: "1.0.0",
      projectId: "project-one"
    });
  });
});

function version(
  marketplaceProduct: MarketplaceProduct,
  publishedAt: string
): MarketplaceProductVersion {
  return {
    productId: marketplaceProduct.productId,
    version: marketplaceProduct.version,
    releaseChannel: marketplaceProduct.releaseChannel,
    status: "available",
    publishedAt,
    product: marketplaceProduct
  };
}

function product(versionValue: string): MarketplaceProduct {
  return {
    productId: "starter",
    storeId: "foundry",
    name: "Starter",
    summary: "Starter",
    description: "Starter",
    category: "Platform",
    version: versionValue,
    releaseChannel: "stable",
    icon: "cube",
    tags: [],
    updatedAt: "2026-02-01T00:00:00.000Z",
    builder: "Foundry",
    content: {
      ontologyObjects: [],
      actionTypes: [],
      toolboxes: [],
      scenarios: [],
      codeTemplates: [],
      dataSources: []
    },
    inputs: [],
    changelog: []
  };
}
