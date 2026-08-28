import { describe, expect, it } from "vitest";
import type { MarketplaceProduct } from "../../../shared/types";
import { marketplaceProductDraftGroupRequest } from "./MarketplaceProductDraftGroupsPanel";

describe("Marketplace product draft group model", () => {
  it("creates new product versions and carries explicit cross-draft input moves", () => {
    const request = marketplaceProductDraftGroupRequest({
      groupId: "quality-suite",
      storeId: "local",
      title: "  Quality suite  ",
      products: [product("quality-model", "1.2.9"), product("quality-app", "3.0.0")],
      moveTargets: {
        "quality-app\u0000quality-model-input": "quality-model",
        "quality-app\u0000installer-project": "",
        invalid: "quality-model",
      },
    });

    expect(request.title).toBe("Quality suite");
    expect(request.products.map((candidate) => [candidate.productId, candidate.version])).toEqual([
      ["quality-model", "1.2.10"],
      ["quality-app", "3.0.1"],
    ]);
    expect(request.inputMoves).toEqual([{
      downstreamProductId: "quality-app",
      inputId: "quality-model-input",
      upstreamProductId: "quality-model",
    }]);
  });
});

function product(productId: string, version: string): MarketplaceProduct {
  return {
    productId,
    storeId: "local",
    name: productId,
    summary: productId,
    description: productId,
    category: "Test",
    version,
    releaseChannel: "release",
    icon: "cube",
    tags: [],
    updatedAt: "2026-08-14T00:00:00.000Z",
    builder: "test",
    content: {
      ontologyObjects: [],
      actionTypes: [],
      toolboxes: [],
      scenarios: [],
      codeTemplates: [],
      dataSources: [],
    },
    inputs: [],
    changelog: [],
  } as MarketplaceProduct;
}
