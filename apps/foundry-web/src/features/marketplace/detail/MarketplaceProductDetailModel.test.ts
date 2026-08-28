import { describe, expect, it } from "vitest";
import type { MarketplaceInstallation, MarketplaceProduct } from "../../../shared/types";
import {
  latestInstallationForProduct,
  marketplaceContentLabels,
  marketplaceInstallationLineageDistance,
  marketplaceProductContentCount,
  marketplaceReleaseChannelAccepts,
  productDetailTabs,
  productInstallState
} from "../MarketplaceModel";

describe("Marketplace product detail model", () => {
  it("follows the official product-detail tab order", () => {
    expect(productDetailTabs.slice(0, 5).map((tab) => tab.value)).toEqual([
      "versions",
      "overview",
      "changelogs",
      "content",
      "inputs"
    ]);
  });

  it("uses the newest installation when deriving product status", () => {
    const product = marketplaceProduct("2.0.0");
    const installations = [
      marketplaceInstallation("new", "2.0.0", "2026-07-30T00:00:00.000Z"),
      marketplaceInstallation("old", "1.0.0", "2026-07-01T00:00:00.000Z")
    ];

    expect(latestInstallationForProduct(product, installations)?.installationId).toBe("new");
    expect(productInstallState(product, installations)).toBe("installed");
  });

  it("surfaces manual upgrade versions through the installation's hierarchical channel", () => {
    expect(marketplaceReleaseChannelAccepts("release", "stable")).toBe(true);
    expect(marketplaceReleaseChannelAccepts("pre-stable", "release")).toBe(false);
    expect(marketplaceReleaseChannelAccepts("stable", "pre-stable")).toBe(false);
  });

  it("inherits installation settings along the supersession lineage", () => {
    const first = {
      ...marketplaceInstallation("first", "1.0.0", "2026-07-01T00:00:00.000Z"),
      status: "superseded" as const,
      supersededByInstallationId: "second",
    };
    const second = marketplaceInstallation("second", "2.0.0", "2026-07-02T00:00:00.000Z");

    expect(marketplaceInstallationLineageDistance([first, second], "first", "second")).toBe(1);
    expect(marketplaceInstallationLineageDistance([first, second], "second", "first")).toBeUndefined();
  });

  it("surfaces packaged media and documents in the product content summary", () => {
    const product = marketplaceProduct("1.0.0");
    product.content.mediaPackages = [{
      mediaId: "media-one",
      name: "Port diagram",
      fileName: "port.png",
      mimeType: "image/png",
      contentBase64: "aGVsbG8=",
      mediaKind: "image"
    }];
    product.content.documentPackages = [{
      documentId: "document-one",
      name: "Port notes",
      fileName: "port.txt",
      mimeType: "text/plain",
      contentBase64: "aGVsbG8="
    }];
    product.resourceManifest = {
      schemaVersion: 1,
      resources: [
        {
          kind: "media",
          resourceId: "media-one",
          label: "Port diagram",
          required: true,
          strategy: "project_resource_file_registry",
          dependencies: []
        },
        {
          kind: "document",
          resourceId: "document-one",
          label: "Port notes",
          required: true,
          strategy: "project_resource_file_registry",
          dependencies: []
        }
      ]
    };

    expect(marketplaceProductContentCount(product, "media")).toBe(1);
    expect(marketplaceProductContentCount(product, "documents")).toBe(1);
    expect(marketplaceContentLabels(product, "media")).toEqual(["Port diagram"]);
    expect(marketplaceContentLabels(product, "documents")).toEqual(["Port notes"]);
  });
});

function marketplaceProduct(version: string): MarketplaceProduct {
  return {
    productId: "starter",
    storeId: "foundry",
    name: "Starter",
    summary: "Starter",
    description: "Starter",
    category: "Platform",
    version,
    releaseChannel: "stable",
    icon: "cube",
    tags: [],
    updatedAt: "2026-07-30T00:00:00.000Z",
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

function marketplaceInstallation(
  installationId: string,
  version: string,
  installedAt: string
): MarketplaceInstallation {
  return {
    installationId,
    productId: "starter",
    productName: "Starter",
    version,
    projectId: "project-one",
    projectName: "Project one",
    status: "installed",
    installedAt,
    installedBy: "tester",
    inputValues: {},
    generatedDraftIds: []
  };
}
