import { describe, expect, it } from "vitest";
import type { MarketplaceProduct, PlatformProjectResourceRecord } from "../../../shared/types";
import {
  marketplaceAutoSelectDatasetInputs,
  marketplaceInputDownstreamResources
} from "../MarketplaceModel";

describe("Marketplace installation input workbench", () => {
  it("auto-selects only a unique schema-compatible Dataset in the chosen folder", () => {
    const result = marketplaceAutoSelectDatasetInputs(product(), [
      dataset("compatible", "Source Dataset", "folder-one", [
        { key: "assetId", type: "string" },
        { key: "observedAt", type: "timestamp" }
      ]),
      dataset("wrong-folder", "Source Dataset", "folder-two", [
        { key: "assetId", type: "string" },
        { key: "observedAt", type: "timestamp" }
      ]),
      dataset("wrong-schema", "Source Dataset", "folder-one", [{ key: "assetId", type: "integer" }])
    ], "folder-one");
    expect(result.values).toEqual({ sourceDataset: "compatible" });
    expect(result.matchedInputIds).toEqual(["sourceDataset"]);
    expect(result.ambiguousInputIds).toEqual([]);
  });

  it("reports the packaged pipeline as a downstream consumer", () => {
    expect(marketplaceInputDownstreamResources(product(), "sourceDataset")).toEqual([{
      resourceKey: "data_pipeline:pipeline-one",
      label: "Pipeline one",
      kind: "data_pipeline"
    }]);
  });
});

function product(): MarketplaceProduct {
  return {
    productId: "product-one",
    storeId: "local",
    name: "Product one",
    summary: "Product one",
    description: "Product one",
    category: "Data",
    version: "1.0.0",
    releaseChannel: "stable",
    icon: "data-lineage",
    tags: [],
    updatedAt: "2026-08-13T00:00:00.000Z",
    builder: "builder",
    content: {
      ontologyObjects: [], actionTypes: [], toolboxes: [], scenarios: [], codeTemplates: [], dataSources: [], media: [], documents: [],
      pipelinePackages: [{
        pipelineId: "pipeline-one",
        name: "Pipeline one",
        datasetInputs: [{
          inputId: "sourceDataset",
          nodeId: "marketplace-dataset-input:sourceDataset",
          label: "Source Dataset",
          columns: [
            { key: "assetId", label: "Asset ID", type: "string" },
            { key: "observedAt", label: "Observed at", type: "timestamp" }
          ]
        }],
        workspace: { version: 1, layout: {}, localUploads: [], localTransforms: [], localJoins: [], localOutputs: [] }
      }]
    },
    resourceManifest: {
      schemaVersion: 1,
      resources: [{
        kind: "data_pipeline",
        resourceId: "pipeline-one",
        label: "Pipeline one",
        required: true,
        strategy: "pipeline_project_resource_registry",
        dependencies: []
      }]
    },
    inputs: [{ id: "sourceDataset", label: "Source Dataset", type: "project_dataset", required: true }],
    changelog: []
  };
}

function dataset(
  resourceId: string,
  name: string,
  folderId: string,
  columns: Array<{ key: string; type: string }>
): PlatformProjectResourceRecord {
  return {
    projectId: "project-one",
    resourceId,
    name,
    kind: "file",
    resourceType: "dataset",
    status: "active",
    icon: "database",
    section: "files",
    createdAt: "2026-08-13T00:00:00.000Z",
    createdBy: "owner",
    updatedAt: "2026-08-13T00:00:00.000Z",
    updatedBy: "owner",
    tags: [],
    placement: "files",
    metadata: { parentFolderId: folderId, columns }
  };
}
