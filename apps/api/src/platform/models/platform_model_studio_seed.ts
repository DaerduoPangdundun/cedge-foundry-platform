import type {
  ModelStudioDatasetReference,
  ModelStudioModelRecord,
  ModelStudioSchemaField,
  ModelStudioTrainingJobRecord
} from "#shared";
import {
  MODEL_RESOURCE_TYPE,
  MODEL_TRAINING_JOB_RESOURCE_TYPE,
  OFFICIAL_DEMO_PROJECT_ID,
  OFFICIAL_DEMO_PROJECT_NAME
} from "#shared";

export const DEFAULT_MODEL_STUDIO_PROJECT_ID = OFFICIAL_DEMO_PROJECT_ID;
export const DEFAULT_MODEL_RESOURCE_ID = "model-crop-yield-prediction";
export const DEFAULT_TRAINING_RESOURCE_ID = "model-training-crop-yield";

export function seedDataset(): ModelStudioDatasetReference {
  return {
    datasetId: "crop-yield-training",
    sourceId: "crop-yield-training",
    projectId: DEFAULT_MODEL_STUDIO_PROJECT_ID,
    resourceId: "crop-yield-training",
    resourceType: "upload-files",
    name: "Crop Yield Training",
    path: `/${OFFICIAL_DEMO_PROJECT_NAME}/model-studio/crop_yield_training`,
    rowCount: 8420,
    schema: cropYieldTrainingSchema()
  };
}

export function seedEvaluationDataset(): ModelStudioDatasetReference {
  return {
    ...seedDataset(),
    datasetId: "crop-yield-test",
    sourceId: "crop-yield-test",
    resourceId: "crop-yield-test",
    name: "test",
    path: `/${OFFICIAL_DEMO_PROJECT_NAME}/model-studio/crop_yield_test`,
    rowCount: 2105
  };
}

export function seedTrainingJob(): ModelStudioTrainingJobRecord {
  const metrics = [
    { id: "r2", label: "R2", value: 0.86, direction: "higher_is_better" as const },
    { id: "rmse", label: "RMSE", value: 7.4, direction: "lower_is_better" as const }
  ];
  return {
    jobId: "train-crop-yield-v0",
    name: "Crop Yield Model Training",
    status: "succeeded",
    taskType: "regression",
    framework: "sklearn",
    createdAt: "2026-04-29T10:48:00.000Z",
    updatedAt: "2026-04-29T11:04:48.000Z",
    createdBy: "Gena Coblentz",
    projectBinding: {
      projectId: DEFAULT_MODEL_STUDIO_PROJECT_ID,
      resourceId: DEFAULT_TRAINING_RESOURCE_ID,
      resourceType: MODEL_TRAINING_JOB_RESOURCE_TYPE,
      resourceName: "Crop Yield Model Training"
    },
    inputDataset: seedDataset(),
    evaluationDataset: seedEvaluationDataset(),
    targetColumn: "yield_bu_per_acre",
    featureColumns: [
      "field_id",
      "soil_nitrogen_ppm",
      "seed_variety_yield_score",
      "fertilizer_rate_lbs_per_acre",
      "total_precip_inches",
      "irrigation_hours",
      "growing_degree_days",
      "soil_organic_matter_pct"
    ],
    trainSplit: 0.8,
    validationSplit: 0.2,
    metrics,
    outputModelId: "model-crop-yield-prediction",
    outputVersionId: "v0",
    runtimeJobRef: "runtime-job-crop-yield-v0",
    diagnostics: ["Training completed by the isolated model-runtime boundary."]
  };
}

export function seedModel(): ModelStudioModelRecord {
  const inputSchema = seedDataset().schema.filter((field) => field.id !== "yield_bu_per_acre");
  const outputSchema = cropYieldInferenceOutputSchema();
  return {
    modelId: "model-crop-yield-prediction",
    name: "Crop Yield Prediction Model",
    description: "Predicts crop yield from weather, soil, and seed-variety features.",
    status: "published",
    taskType: "regression",
    createdAt: "2026-04-29T11:04:48.000Z",
    updatedAt: "2026-04-29T11:04:48.000Z",
    createdBy: "Gena Coblentz",
    projectBinding: {
      projectId: DEFAULT_MODEL_STUDIO_PROJECT_ID,
      resourceId: DEFAULT_MODEL_RESOURCE_ID,
      resourceType: MODEL_RESOURCE_TYPE,
      resourceName: "Crop Yield Prediction Model"
    },
    latestVersionId: "v0",
    versions: [
      {
        versionId: "v0",
        modelId: "model-crop-yield-prediction",
        status: "published",
        framework: "sklearn",
        createdAt: "2026-04-29T11:04:48.000Z",
        createdBy: "Gena Coblentz",
        artifactUri: "model-artifacts://model-crop-yield-prediction/v0",
        adapter: {
          kind: "sklearn",
          entrypoint: "model/predict.py"
        },
        inputSchema,
        outputSchema,
        metrics: [
          { id: "r2", label: "R2", value: 0.86, direction: "higher_is_better" },
          { id: "rmse", label: "RMSE", value: 7.4, direction: "lower_is_better" }
        ],
        trainingJobId: "train-crop-yield-v0"
      }
    ],
    consumers: [
      {
        kind: "pipeline-builder",
        name: "Crop Yield Inference",
        resourceId: "pipeline-crop-yield-inference"
      }
    ]
  };
}

function cropYieldTrainingSchema(): ModelStudioSchemaField[] {
  return [
    { id: "field_id", label: "field_id", type: "string", required: true },
    { id: "soil_nitrogen_ppm", label: "soil_nitrogen_ppm", type: "double", required: true },
    { id: "seed_variety_yield_score", label: "seed_variety_yield_score", type: "integer", required: true },
    { id: "fertilizer_rate_lbs_per_acre", label: "fertilizer_rate_lbs_per_acre", type: "integer", required: true },
    { id: "total_precip_inches", label: "total_precip_inches", type: "double", required: true },
    { id: "irrigation_hours", label: "irrigation_hours", type: "integer", required: true },
    { id: "growing_degree_days", label: "growing_degree_days", type: "integer", required: true },
    { id: "soil_organic_matter_pct", label: "soil_organic_matter_pct", type: "double", required: true },
    { id: "yield_bu_per_acre", label: "yield_bu_per_acre", type: "double", required: true }
  ];
}

function cropYieldInferenceOutputSchema(): ModelStudioSchemaField[] {
  return [
    { id: "field_id", label: "field_id", type: "string", required: true },
    { id: "soil_nitrogen_ppm", label: "soil_nitrogen_ppm", type: "double", required: true },
    { id: "irrigation_hours", label: "irrigation_hours", type: "integer", required: true },
    { id: "fertilizer_rate_lbs_per_acre", label: "fertilizer_rate_lbs_per_acre", type: "integer", required: true },
    { id: "seed_variety_yield_score", label: "seed_variety_yield_score", type: "integer", required: true },
    { id: "total_precip_inches", label: "total_precip_inches", type: "double", required: true },
    { id: "growing_degree_days", label: "growing_degree_days", type: "integer", required: true },
    { id: "soil_organic_matter_pct", label: "soil_organic_matter_pct", type: "double", required: true },
    { id: "yield_bu_per_acre", label: "yield_bu_per_acre", type: "double", required: true }
  ];
}
