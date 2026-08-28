import { describe, expect, it } from "vitest";
import type { MarketplaceProduct, MarketplaceProductAuthoringRequest } from "../../../shared/types";
import {
  marketplaceIgnoredSourceFolderOptions,
  marketplaceNextPatchVersion,
  marketplaceProductBuilderStepCanContinue,
  marketplaceProductIdFromTitle,
  marketplaceProductNewVersionRequest,
  marketplaceProductTagsFromInput
} from "./MarketplaceProductBuilderModel";

describe("Marketplace Product builder model", () => {
  it("requires real outputs and documentation before review", () => {
    const request = productRequest();
    expect(marketplaceProductBuilderStepCanContinue("details", request)).toBe(true);
    expect(marketplaceProductBuilderStepCanContinue("outputs", request)).toBe(false);
    expect(marketplaceProductBuilderStepCanContinue("documentation", request)).toBe(false);

    request.workshopAppIds = ["workshop-one"];
    request.summary = "Short summary";
    request.description = "Long description";
    expect(marketplaceProductBuilderStepCanContinue("outputs", request)).toBe(true);
    expect(marketplaceProductBuilderStepCanContinue("documentation", request)).toBe(true);
  });

  it("accepts a manually selected portable resource as the product output", () => {
    const request = productRequest();
    request.manualActionTypeIds = ["inspect_port"];
    expect(marketplaceProductBuilderStepCanContinue("outputs", request)).toBe(true);

    request.manualActionTypeIds = [];
    request.ontologyObjectTypeIds = ["Port"];
    expect(marketplaceProductBuilderStepCanContinue("outputs", request)).toBe(true);

    request.ontologyObjectTypeIds = [];
    request.scenarios = ["scenario-one"];
    expect(marketplaceProductBuilderStepCanContinue("outputs", request)).toBe(true);

    request.scenarios = [];
    request.codeTemplates = ["function-typescript"];
    expect(marketplaceProductBuilderStepCanContinue("outputs", request)).toBe(true);

    request.codeTemplates = [];
    request.media = ["media-one"];
    expect(marketplaceProductBuilderStepCanContinue("outputs", request)).toBe(true);

    request.media = [];
    request.documents = ["document-one"];
    expect(marketplaceProductBuilderStepCanContinue("outputs", request)).toBe(true);
  });

  it("accepts a governed model resource as the product output", () => {
    const request = productRequest();
    request.resourceManifest = {
      schemaVersion: 1,
      resources: [{
        kind: "model",
        resourceId: "model-one",
        label: "Model one",
        required: true,
        strategy: "model_resource_registry",
        dependencies: [],
        model: {
          id: "model-one",
          kind: "chat",
          displayName: "Model one",
          provider: "openai_compatible",
          model: "model-one-v1",
          capabilities: ["chat"]
        }
      }]
    };
    expect(marketplaceProductBuilderStepCanContinue("outputs", request)).toBe(true);
  });

  it("derives stable product IDs and deduplicated tags", () => {
    expect(marketplaceProductIdFromTitle(" Port Readiness / 2026 ")).toBe("port-readiness-2026");
    expect(marketplaceProductTagsFromInput("maritime, operations\nmaritime")).toEqual([
      "maritime",
      "operations"
    ]);
  });

  it("starts a new version from the current product and preserves folder refresh provenance", () => {
    const product = marketplaceProduct();
    const request = marketplaceProductNewVersionRequest(product);
    expect(request.version).toBe("1.4.10");
    expect(request.sourceFolderTracking).toEqual({
      mode: "tracked",
      folderId: "source",
      ignoredFolderIds: ["experiments"],
    });
    expect(request.devops?.sourceFolder?.discoveredResourceIds).toEqual(["app-one"]);
    expect(request.inputs).toEqual(product.inputs);
    expect(request.inputs).not.toBe(product.inputs);
    expect(request.changelog).toEqual([]);
    expect(marketplaceNextPatchVersion("2.0.0-beta.2")).toBe("2.0.1");
    expect(marketplaceNextPatchVersion("custom")).toBe("custom");
  });

  it("accepts only official product release channels in settings", () => {
    const request = productRequest();
    request.releaseChannel = "release";
    expect(marketplaceProductBuilderStepCanContinue("settings", request)).toBe(true);
    request.releaseChannel = "pre-stable";
    expect(marketplaceProductBuilderStepCanContinue("settings", request)).toBe(true);
    request.releaseChannel = "stable";
    expect(marketplaceProductBuilderStepCanContinue("settings", request)).toBe(true);
    request.releaseChannel = "beta";
    expect(marketplaceProductBuilderStepCanContinue("settings", request)).toBe(false);
  });

  it("allows strict source tracking without manual outputs and scopes ignored folders", () => {
    const request = productRequest();
    request.sourceFolderTracking = { mode: "strict", folderId: "source" };
    expect(marketplaceProductBuilderStepCanContinue("outputs", request)).toBe(true);
    request.sourceFolderTracking = { mode: "tracked", folderId: "source" };
    expect(marketplaceProductBuilderStepCanContinue("outputs", request)).toBe(true);
    expect(marketplaceIgnoredSourceFolderOptions([
      { name: "Entire project", path: "Entire project", depth: 0 },
      { folderId: "source", name: "Source", path: "Source", depth: 0 },
      { folderId: "child", parentFolderId: "source", name: "Child", path: "Source / Child", depth: 1 },
      { folderId: "nested", parentFolderId: "child", name: "Nested", path: "Source / Child / Nested", depth: 2 },
      { folderId: "outside", name: "Outside", path: "Outside", depth: 0 },
    ], "source").map((folder) => folder.folderId)).toEqual(["child", "nested"]);
  });
});

function productRequest(): MarketplaceProductAuthoringRequest {
  return {
    productId: "product-one",
    storeId: "store-one",
    name: "Product one",
    summary: "",
    description: "",
    category: "Applications",
    version: "1.0.0",
    releaseChannel: "stable",
    installationMode: "production",
    icon: "applications",
    tags: [],
    builder: "Foundry DevOps",
    workshopAppIds: [],
    manualActionTypeIds: [],
    ontologyObjectTypeIds: [],
    actionTypeIds: []
  };
}

function marketplaceProduct(): MarketplaceProduct {
  return {
    productId: "product-one",
    storeId: "store-one",
    name: "Product one",
    summary: "Summary",
    description: "Description",
    category: "Applications",
    version: "1.4.9",
    releaseChannel: "pre-stable",
    installationMode: "production",
    devops: {
      folderTracking: "loose",
      sourceFolder: {
        projectId: "project-one",
        folderId: "source",
        ignoredFolderIds: ["experiments"],
        discoveredResourceIds: ["app-one"],
        snapshotDigest: "a".repeat(64),
        capturedAt: "2026-08-14T00:00:00.000Z",
      },
    },
    icon: "applications",
    tags: ["operations"],
    updatedAt: "2026-08-14T00:00:00.000Z",
    builder: "Foundry DevOps",
    content: {
      ontologyObjects: [],
      actionTypes: [],
      workshopModules: ["app-one"],
      toolboxes: [],
      scenarios: [],
      codeTemplates: [],
      dataSources: [],
    },
    inputs: [{ id: "region", label: "Region", type: "string", required: true }],
    changelog: ["Previous release"],
  };
}
