import { describe, expect, it } from "vitest";
import type { MarketplaceInstallation, MarketplaceProduct } from "../../../shared/types";
import {
  latestInstalledMarketplaceVersion,
  marketplaceInstallRequest
} from "../MarketplaceModel";

describe("Marketplace product version transitions", () => {
  it("builds an upgrade request from the latest installed project version", () => {
    const source = installation("1.0.0");
    const selected = latestInstalledMarketplaceVersion(
      "starter",
      "project-one",
      [installation("0.9.0", "project-one", "2026-01-01"), source]
    );

    expect(marketplaceInstallRequest(
      product("2.0.0"),
      "project-one",
      "Project one",
      {},
      selected
    )).toMatchObject({
      installationMode: "production",
      operation: "upgrade",
      sourceInstallationId: source.installationId,
      version: "2.0.0"
    });
  });

  it("builds a downgrade request when an older immutable version is selected", () => {
    const source = installation("2.0.0");
    expect(marketplaceInstallRequest(
      product("1.0.0"),
      "project-one",
      "Project one",
      {},
      source
    )).toMatchObject({
      operation: "downgrade",
      sourceInstallationId: source.installationId,
      version: "1.0.0"
    });
  });

  it("carries the per-installation mode override into preflight and install requests", () => {
    expect(marketplaceInstallRequest(
      product("1.0.0"),
      "project-one",
      "Project one",
      {},
      undefined,
      "bootstrap"
    )).toMatchObject({
      installationMode: "bootstrap"
    });
  });
});

function installation(
  version: string,
  projectId = "project-one",
  installedAt = "2026-02-01"
): MarketplaceInstallation {
  return {
    installationId: `installation-${version}`,
    productId: "starter",
    productName: "Starter",
    version,
    projectId,
    projectName: projectId,
    status: "installed",
    installedAt,
    installedBy: "installer",
    inputValues: {},
    generatedDraftIds: []
  };
}

function product(version: string): MarketplaceProduct {
  return {
    productId: "starter",
    storeId: "local",
    name: "Starter",
    summary: "Starter",
    description: "Starter",
    category: "Platform",
    version,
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
