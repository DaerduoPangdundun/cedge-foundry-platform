export const MODEL_STUDIO_RESOURCE_TYPE = "model-studio" as const;
export const MODEL_RESOURCE_TYPE = "model" as const;
export const MODEL_TRAINING_JOB_RESOURCE_TYPE = "model-training-job" as const;

export type ModelStudioResourceType =
  | typeof MODEL_STUDIO_RESOURCE_TYPE
  | typeof MODEL_RESOURCE_TYPE
  | typeof MODEL_TRAINING_JOB_RESOURCE_TYPE;
