import { describe, expect, it } from "vitest";
import type { ModelStudioModelVersionRecord } from "#shared";
import { pythonTransformSnippet } from "./modelStudioPython";

describe("modelStudioPython", () => {
  it("generates a Foundry Python transform snippet for model batch inference", () => {
    const code = pythonTransformSnippet(modelVersion());

    expect(code).toContain("from transforms.api import (");
    expect(code).toContain("LightweightInput");
    expect(code).toContain("LightweightOutput");
    expect(code).toContain("from palantir_models.models import ModelAdapter");
    expect(code).toContain("from palantir_models.transforms import ModelInput");
    expect(code).toContain("NUM_CPUS = 1");
    expect(code).toContain("MEMORY_GB = 8");
    expect(code).toContain("model_input=ModelInput(");
    expect(code).toContain("\"ri.models.main.model.e2376f98-7d92-4714-9ab5-4e67ff65d88f\"");
    expect(code).toContain("use_sidecar=True");
    expect(code).toContain("sidecar_resources={\"cpus\": NUM_CPUS, \"memory_gb\": MEMORY_GB, \"gpus\": NUM_GPUS}");
    expect(code).toContain("def my_transform(");
    expect(code).toContain("input_df_dataset_input: LightweightInput");
    expect(code).toContain("output_df_dataset_output: LightweightOutput");
    expect(code).toContain("model_input: ModelAdapter");
    expect(code).toContain("input_df = input_df_dataset_input.pandas([");
    expect(code).toContain("\"field_id\"");
    expect(code).toContain("\"soil_nitrogen_ppm\"");
    expect(code).toContain("predictions = model_input.transform(input_df)");
    expect(code).toContain("output_df_dataset_output.write_pandas(predictions)");
  });
});

function modelVersion(): ModelStudioModelVersionRecord {
  return {
    versionId: "version-crop-yield",
    modelId: "model-crop-yield-prediction",
    status: "published",
    framework: "sklearn",
    createdAt: "2026-04-29T11:04:48.000Z",
    createdBy: "Gena Coblentz",
    artifactUri: "model://crop-yield/version-crop-yield",
    adapter: {
      kind: "sklearn",
      entrypoint: "predict"
    },
    inputSchema: [
      { id: "field_id", label: "Field ID", type: "string", required: true },
      { id: "soil_nitrogen_ppm", label: "Soil nitrogen", type: "double", required: true }
    ],
    outputSchema: [
      { id: "yield_bu_per_acre", label: "Yield", type: "double", required: true }
    ],
    metrics: [],
    trainingJobId: "job-crop-yield"
  };
}
