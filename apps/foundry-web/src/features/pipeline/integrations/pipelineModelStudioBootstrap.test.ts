import { describe, expect, it } from "vitest";
import { modelStudioPipelineBootstrapState, modelStudioPipelineWorkspaceState } from "./pipelineModelStudioBootstrap";

describe("modelStudioPipelineBootstrap", () => {
  it("carries published model resource, artifact, and schema into the pipeline transform", () => {
    const state = modelStudioPipelineBootstrapState({
      source: "model-studio",
      modelId: "model-yield",
      modelName: "Yield model",
      modelVersionId: "v2",
      modelResource: {
        projectId: "project-1",
        resourceId: "model-yield",
        resourceType: "model",
        resourceName: "Yield model"
      },
      modelArtifactUri: "model-artifacts://model-yield/v2",
      modelInputSchema: [
        { id: "field_id", label: "field_id", type: "string", required: true },
        { id: "soil_nitrogen_ppm", label: "soil_nitrogen_ppm", type: "double", required: true }
      ],
      modelOutputSchema: [
        { id: "field_id", label: "field_id", type: "string", required: true },
        { id: "yield_bu_per_acre", label: "yield_bu_per_acre", type: "double", required: true }
      ],
      inputDataset: {
        datasetId: "crop-yield-training",
        name: "Crop yield training",
        path: "/Manufacturing/Crop yield training",
        sourceId: "crop-yield-training",
        projectId: "project-1",
        resourceId: "crop-yield-training",
        resourceType: "upload-files"
      },
      pipelineName: "Yield scoring",
      inputDatasetName: "Crop yield training",
      outputDatasetName: "output_df",
      createdAt: "2026-06-03T00:00:00.000Z",
      projectId: "project-1",
      resourceId: "pipeline-yield",
      resourceType: "data-pipeline",
      resourceName: "Yield scoring"
    });

    const step = state.localTransforms[0]?.steps[0];
    expect(step).toMatchObject({
      kind: "batchInference",
      modelId: "model-yield",
      modelVersionId: "v2",
      modelResource: {
        projectId: "project-1",
        resourceId: "model-yield",
        resourceType: "model"
      },
      modelArtifactUri: "model-artifacts://model-yield/v2"
    });
    expect(step?.inputDataset).toMatchObject({
      sourceId: "crop-yield-training",
      projectId: "project-1",
      resourceId: "crop-yield-training",
      resourceType: "upload-files"
    });
    expect(step?.inputDatasetName).toBe("Crop yield training");
    expect(step?.missingParameterIds).toBeUndefined();
    expect(state.localUploads[0]?.sourceDataset).toMatchObject({
      sourceId: "crop-yield-training",
      projectId: "project-1",
      resourceId: "crop-yield-training"
    });
    expect(state.localUploads[0]?.files[0]?.datasetReference).toMatchObject({
      sourceId: "crop-yield-training",
      projectId: "project-1",
      resourceId: "crop-yield-training"
    });
    expect(state.localUploads[0]?.files[0]?.columns.map((column) => column.key)).toEqual([
      "field_id",
      "soil_nitrogen_ppm"
    ]);
    expect(state.localUploads[0]?.files[0]?.rows[0]).toEqual(["FLD-01001", "27.6"]);
    expect(state.localUploads[0]?.files[0]?.rowCount).toBe(100);
    expect(state.localTransforms[0]?.preview.columns.map((column) => column.key)).toEqual([
      "field_id",
      "yield_bu_per_acre"
    ]);
  });

  it("marks only model inputs missing from the selected dataset schema", () => {
    const state = modelStudioPipelineBootstrapState({
      source: "model-studio",
      modelId: "model-yield",
      modelName: "Yield model",
      modelVersionId: "v2",
      modelInputSchema: [
        { id: "field_id", label: "field_id", type: "string", required: true },
        { id: "soil_nitrogen_ppm", label: "soil_nitrogen_ppm", type: "double", required: true }
      ],
      inputDataset: {
        datasetId: "crop-yield-incomplete",
        name: "Incomplete scoring data",
        sourceId: "crop-yield-incomplete",
        projectId: "project-1",
        resourceId: "crop-yield-incomplete",
        resourceType: "upload-files",
        schema: [
          { id: "field_id", label: "field_id", type: "string", required: true }
        ]
      },
      pipelineName: "Yield scoring",
      inputDatasetName: "Incomplete scoring data",
      outputDatasetName: "output_df",
      createdAt: "2026-06-03T00:00:00.000Z"
    });

    const step = state.localTransforms[0]?.steps[0];
    expect(state.localUploads[0]?.files[0]?.columns.map((column) => column.key)).toEqual(["field_id"]);
    expect(step?.missingParameterIds).toEqual(["soil_nitrogen_ppm"]);
  });

  it("builds a platform workspace for the created pipeline resource", () => {
    const workspace = modelStudioPipelineWorkspaceState({
      source: "model-studio",
      modelId: "model-yield",
      modelName: "Yield model",
      modelVersionId: "v2",
      pipelineName: "Yield scoring",
      inputDatasetName: "input_df",
      inputDataset: {
        datasetId: "crop-yield-training",
        name: "Crop yield training",
        sourceId: "crop-yield-training",
        projectId: "project-1",
        resourceId: "crop-yield-training",
        resourceType: "upload-files"
      },
      outputDatasetName: "output_df",
      createdAt: "2026-06-03T00:00:00.000Z",
      projectId: "project-1",
      resourceId: "pipeline-yield",
      resourceType: "data-pipeline",
      resourceName: "Yield scoring"
    });

    expect(workspace).toMatchObject({
      projectBinding: {
        projectId: "project-1",
        resourceId: "pipeline-yield",
        resourceType: "data-pipeline",
        resourceName: "Yield scoring"
      },
      layout: {
        pipelineStarted: true,
        activeNodeId: expect.stringContaining("local-transform:")
      },
      localUploads: [{
        sourceDataset: {
          sourceId: "crop-yield-training",
          projectId: "project-1",
          resourceId: "crop-yield-training",
          resourceType: "upload-files"
        }
      }],
      localTransforms: [{
        steps: [{
          kind: "batchInference",
          inputDataset: {
            sourceId: "crop-yield-training",
            projectId: "project-1",
            resourceId: "crop-yield-training",
            resourceType: "upload-files"
          }
        }]
      }],
      localJoins: [],
      localOutputs: [],
      deployment: {
        status: "idle"
      }
    });
  });

  it("requires a created pipeline resource before building a platform workspace", () => {
    expect(modelStudioPipelineWorkspaceState({
      source: "model-studio",
      modelId: "model-yield",
      modelName: "Yield model",
      modelVersionId: "v2",
      pipelineName: "Yield scoring",
      inputDatasetName: "input_df",
      outputDatasetName: "output_df",
      createdAt: "2026-06-03T00:00:00.000Z"
    })).toBeNull();
  });
});
