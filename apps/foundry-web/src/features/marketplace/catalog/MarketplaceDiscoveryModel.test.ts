import { describe, expect, it } from "vitest";
import type { MarketplaceInstallation, MarketplaceProduct } from "../../../shared/types";
import {
  featuredMarketplaceProducts,
  marketplaceInstallationSelectionStoreId,
  marketplaceInstallationSupportsProjectLock,
  marketplaceProductCanJoinInstallationSelection,
  marketplaceProductOutputCount,
  toggleMarketplaceProductSelection
} from "../MarketplaceModel";

describe("Marketplace discovery model", () => {
  it("counts the outputs previewed on product cards", () => {
    const product = marketplaceProduct("pack", "1.0.0", "2026-07-01T00:00:00.000Z");
    product.content.toolboxes = ["quality-toolbox"];
    product.content.dataSources = ["quality-source", "audit-source"];

    expect(marketplaceProductOutputCount(product)).toBe(3);
  });

  it("features updates and available products before already-installed products", () => {
    const available = marketplaceProduct("available", "1.0.0", "2026-07-02T00:00:00.000Z");
    const update = marketplaceProduct("update", "2.0.0", "2026-06-01T00:00:00.000Z");
    const installed = marketplaceProduct("installed", "1.0.0", "2026-07-03T00:00:00.000Z");
    const installations = [
      marketplaceInstallation("update", "1.0.0"),
      marketplaceInstallation("installed", "1.0.0")
    ];

    expect(featuredMarketplaceProducts(
      [installed, available, update],
      installations
    ).map((product) => product.productId)).toEqual(["update", "available", "installed"]);
  });

  it("preserves the governed Store featured-product order", () => {
    const first = marketplaceProduct("first", "1.0.0", "2026-07-03T00:00:00.000Z");
    const second = marketplaceProduct("second", "1.0.0", "2026-07-01T00:00:00.000Z");

    expect(featuredMarketplaceProducts(
      [first, second],
      [],
      3,
      [second.productId, first.productId]
    ).map((product) => product.productId)).toEqual(["second", "first"]);
  });

  it("maintains immutable product selection for installation jobs", () => {
    const selected = new Set(["product-one"]);
    const added = toggleMarketplaceProductSelection(selected, "product-two");
    const removed = toggleMarketplaceProductSelection(added, "product-one");

    expect([...selected]).toEqual(["product-one"]);
    expect([...added]).toEqual(["product-one", "product-two"]);
    expect([...removed]).toEqual(["product-two"]);
  });

  it("locks one installation job selection to the first selected store", () => {
    const localOne = marketplaceProduct("local-one", "1.0.0", "2026-07-01T00:00:00.000Z");
    const localTwo = marketplaceProduct("local-two", "1.0.0", "2026-07-01T00:00:00.000Z");
    const remote = {
      ...marketplaceProduct("remote", "1.0.0", "2026-07-01T00:00:00.000Z"),
      storeId: "remote-store",
    };
    const products = [localOne, localTwo, remote];
    const selected = new Set([localOne.productId]);

    expect(marketplaceInstallationSelectionStoreId(selected, products)).toBe("foundry-store");
    expect(marketplaceProductCanJoinInstallationSelection(selected, localTwo, products)).toBe(true);
    expect(marketplaceProductCanJoinInstallationSelection(selected, remote, products)).toBe(false);
    expect(marketplaceProductCanJoinInstallationSelection(new Set([remote.productId]), localOne, products)).toBe(false);
  });

  it("offers governed project locking to Production and Singleton installations", () => {
    expect(marketplaceInstallationSupportsProjectLock("production")).toBe(true);
    expect(marketplaceInstallationSupportsProjectLock("singleton")).toBe(true);
    expect(marketplaceInstallationSupportsProjectLock("bootstrap")).toBe(false);
  });
});

function marketplaceProduct(
  productId: string,
  version: string,
  updatedAt: string
): MarketplaceProduct {
  return {
    productId,
    storeId: "foundry-store",
    name: productId,
    summary: `${productId} summary`,
    description: `${productId} description`,
    category: "Applications",
    version,
    releaseChannel: "stable",
    icon: "applications",
    tags: [],
    updatedAt,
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

function marketplaceInstallation(productId: string, version: string): MarketplaceInstallation {
  return {
    installationId: `installation-${productId}`,
    productId,
    productName: productId,
    version,
    projectId: "project-one",
    projectName: "Project one",
    status: "installed",
    installedAt: "2026-07-01T00:00:00.000Z",
    installedBy: "tester",
    inputValues: {},
    generatedDraftIds: []
  };
}
