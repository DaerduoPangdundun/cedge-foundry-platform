import { describe, expect, it } from "vitest";
import {
  automaticInputMappings,
  columnMatchesParameter,
  modelBatchInferencePath,
  modelInputParametersForStep,
  modelOutputParameterIdsForStep,
  previewColumnsForBatchInference,
  sortColumnsForBatchInferenceParameter
} from "./modelBatchInferenceModel";
import type { PipelineLocalFilePreview, PipelineTransformStep } from "../core/pipelineTypes";

describe("modelBatchInferenceModel", () => {
  it("derives model schema parameters, outputs, and model path from transform steps", () => {
    const step: PipelineTransformStep = {
      id: "batch-inference",
      kind: "batchInference",
      columnKey: "input_df",
      modelId: "crop-yield",
      modelName: "Crop Yield Prediction Model",
      modelVersionId: "v2",
      modelInputSchema: [
        { id: "field_id", label: "field_id", type: "string", required: true },
        { id: "soil_nitrogen_ppm", label: "soil_nitrogen_ppm", type: "double", required: true },
        { id: "created_at", label: "created_at", type: "timestamp", required: false }
      ],
      modelOutputSchema: [
        { id: "yield_bu_per_acre", label: "yield_bu_per_acre", type: "double", required: true }
      ]
    };

    expect(modelInputParametersForStep(step)).toEqual([
      { id: "field_id", type: "String" },
      { id: "soil_nitrogen_ppm", type: "Double" },
      { id: "created_at", type: "Timestamp" }
    ]);
    expect(modelOutputParameterIdsForStep(step)).toEqual(["yield_bu_per_acre"]);
    expect(modelBatchInferencePath(step)).toBe("/Ontologize Public-33fd9b/[Gena] Model Training");
  });

  it("maps compatible columns automatically and sorts compatible matches first", () => {
    const preview: PipelineLocalFilePreview = {
      kind: "tabular",
      fileName: "crop.csv",
      sizeBytes: 64,
      columns: [
        { key: "soil_nitrogen_ppm", label: "soil_nitrogen_ppm", type: "Double" },
        { key: "field_id", label: "field_id", type: "String" },
        { key: "soil_notes", label: "soil_notes", type: "String" }
      ],
      rows: [["27.6", "FLD-01001", "ready"]],
      rowCount: 1,
      datasetName: "Crop"
    };
    const columns = previewColumnsForBatchInference(preview);
    const parameters = [
      { id: "field_id", type: "String" as const },
      { id: "soil_nitrogen_ppm", type: "Double" as const }
    ];

    expect(automaticInputMappings(parameters, columns)).toEqual({
      field_id: "field_id",
      soil_nitrogen_ppm: "soil_nitrogen_ppm"
    });
    expect(sortColumnsForBatchInferenceParameter(columns, parameters[1], "soil").map((column) => column.key)).toEqual([
      "soil_nitrogen_ppm",
      "soil_notes"
    ]);
    expect(columnMatchesParameter("decimal", "Double")).toBe(true);
  });
});
