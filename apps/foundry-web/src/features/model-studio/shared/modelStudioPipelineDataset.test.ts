import { describe, expect, it } from "vitest";
import type { ModelStudioDatasetReference } from "#shared";
import {
  normalizeModelStudioDatasetReference,
  pipelineDatasetReferenceFromModelStudio
} from "./modelStudioPipelineDataset";

describe("pipelineDatasetReferenceFromModelStudio", () => {
  it("requires project-owned Model Studio dataset references", () => {
    const input = {
      datasetId: "crop-yield-training",
      name: "Crop Yield Training",
      path: "/Manufacturing Operations Demo/model-studio/crop_yield_training",
      schema: [
        { id: "field_id", label: "field_id", type: "string", required: true }
      ]
    } satisfies ModelStudioDatasetReference;

    expect(normalizeModelStudioDatasetReference(input)).toBeNull();
    expect(pipelineDatasetReferenceFromModelStudio(input)).toBeUndefined();
  });

  it("converts complete Model Studio datasets into pipeline references", () => {
    const input = {
      datasetId: "crop-yield-training",
      name: "Crop Yield Training",
      path: "/Manufacturing Operations Demo/model-studio/crop_yield_training",
      sourceId: "crop-yield-training",
      projectId: "demo-manufacturing-ops",
      resourceId: "crop-yield-training",
      resourceType: "upload-files",
      schema: [
        { id: "field_id", label: "field_id", type: "string", required: true }
      ]
    } satisfies ModelStudioDatasetReference;

    expect(normalizeModelStudioDatasetReference(input)).toMatchObject({
      datasetId: "crop-yield-training",
      sourceId: "crop-yield-training",
      projectId: "demo-manufacturing-ops",
      resourceId: "crop-yield-training",
      resourceType: "upload-files"
    });
    expect(pipelineDatasetReferenceFromModelStudio(input)).toEqual({
      datasetId: "crop-yield-training",
      name: "Crop Yield Training",
      path: "/Manufacturing Operations Demo/model-studio/crop_yield_training",
      sourceId: "crop-yield-training",
      projectId: "demo-manufacturing-ops",
      resourceId: "crop-yield-training",
      resourceType: "upload-files",
      schema: [
        { id: "field_id", label: "field_id", type: "string", required: true }
      ]
    });
  });
});
