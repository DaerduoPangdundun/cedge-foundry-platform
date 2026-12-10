import type {
  ModelStudioDatasetReference,
  ModelStudioProjectBinding,
  ModelStudioRuntimeDescriptor,
  ModelStudioTrainingJobCreateRequest,
  ModelStudioTrainingJobRecord
} from "#shared";
import { MODEL_TRAINING_JOB_RESOURCE_TYPE } from "#shared";
import type { PlatformProjectContextFilters } from "../projects/access/project_context_filtering.js";
import { PlatformModelStudioError } from "./platform_model_studio_errors.js";

export interface ModelStudioTrainingJobRecordOptions {
  jobId: string;
  now: string;
  runtime: ModelStudioRuntimeDescriptor;
}

export function createModelStudioTrainingJobRecord(
  request: ModelStudioTrainingJobCreateRequest,
  filters: PlatformProjectContextFilters | undefined,
  options: ModelStudioTrainingJobRecordOptions
): ModelStudioTrainingJobRecord {
  const inputDataset = normalizeDatasetReference(request.inputDataset, filters, "inputDataset");
  const evaluationDataset = request.evaluationDataset
    ? normalizeDatasetReference(request.evaluationDataset, filters, "evaluationDataset")
    : undefined;
  const targetColumn = cleanString(request.targetColumn);
  if (!targetColumn) {
    throw new PlatformModelStudioError("model studio training job creation requires an explicit targetColumn", 400);
  }
  if (!inputDataset.schema.some((field) => field.id === targetColumn)) {
    throw new PlatformModelStudioError(`model studio targetColumn ${targetColumn} is not present in the input dataset schema`, 400);
  }
  if (evaluationDataset && evaluationDataset.datasetId === inputDataset.datasetId) {
    throw new PlatformModelStudioError("model studio evaluationDataset must be independent from inputDataset", 400);
  }
  if (evaluationDataset && !evaluationDataset.schema.some((field) => field.id === targetColumn)) {
    throw new PlatformModelStudioError(`model studio targetColumn ${targetColumn} is not present in the evaluation dataset schema`, 400);
  }
  const featureColumns = request.featureColumns?.filter((item) => typeof item === "string" && item.trim()).map((item) => item.trim());
  const normalizedFeatureColumns = featureColumns?.length
    ? Array.from(new Set(featureColumns))
    : inputDataset.schema.filter((field) => field.id !== targetColumn).map((field) => field.id);
  const invalidFeatureColumns = normalizedFeatureColumns.filter(
    (fieldId) => fieldId === targetColumn || !inputDataset.schema.some((field) => field.id === fieldId)
  );
  if (!normalizedFeatureColumns.length || invalidFeatureColumns.length) {
    throw new PlatformModelStudioError(
      `model studio featureColumns must be non-empty input schema fields and exclude targetColumn${invalidFeatureColumns.length ? `: ${invalidFeatureColumns.join(", ")}` : ""}`,
      400
    );
  }
  const missingEvaluationFeatureColumns = evaluationDataset
    ? normalizedFeatureColumns.filter((fieldId) => !evaluationDataset.schema.some((field) => field.id === fieldId))
    : [];
  if (missingEvaluationFeatureColumns.length) {
    throw new PlatformModelStudioError(
      `model studio evaluationDataset schema is missing featureColumns: ${missingEvaluationFeatureColumns.join(", ")}`,
      400
    );
  }
  const jobName = cleanString(request.name) ?? "New model training";
  const projectBinding = trainingJobProjectBinding(request.projectBinding, filters, options.jobId, jobName);
  const trainSplit = validatedRatio(request.trainSplit, 0.8, "trainSplit");
  const validationSplit = validatedRatio(request.validationSplit, 0.2, "validationSplit");
  if (trainSplit + validationSplit > 1) {
    throw new PlatformModelStudioError("model studio trainSplit and validationSplit must sum to 1 or less", 400);
  }
  return {
    jobId: options.jobId,
    name: jobName,
    status: "queued",
    taskType: request.taskType ?? "regression",
    framework: request.framework ?? "sklearn",
    createdAt: options.now,
    updatedAt: options.now,
    createdBy: requiredModelStudioActor(request.actor, "model training job creation"),
    projectBinding,
    inputDataset,
    ...(evaluationDataset ? { evaluationDataset } : {}),
    targetColumn,
    featureColumns: normalizedFeatureColumns,
    trainSplit,
    validationSplit,
    metrics: [],
    diagnostics: [
      "Training job accepted by the platform registry.",
      options.runtime.trainingExecutionSupported
        ? "The independent model-runtime training worker is explicitly enabled for execution handoff."
        : options.runtime.status === "configured"
          ? "The model-runtime endpoint is an acceptance scaffold; training execution remains blocked."
        : "MODEL_RUNTIME_URL is not configured; the job remains queued until a runtime is attached."
    ]
  };
}

function normalizeDatasetReference(
  value: Partial<ModelStudioDatasetReference> | undefined,
  filters: PlatformProjectContextFilters | undefined,
  label: string
): ModelStudioDatasetReference {
  if (!value) {
    throw new PlatformModelStudioError(`model studio training job creation requires ${label}`, 400);
  }
  const datasetId = cleanString(value.datasetId) ?? cleanString(value.sourceId) ?? cleanString(value.resourceId);
  if (!datasetId) {
    throw new PlatformModelStudioError(`model studio ${label} requires datasetId`, 400);
  }
  const schema = value.schema?.filter((field) => cleanString(field.id) && cleanString(field.label));
  if (!schema?.length) {
    throw new PlatformModelStudioError(`model studio ${label} requires schema`, 400);
  }
  return {
    ...value,
    datasetId,
    sourceId: cleanString(value.sourceId) ?? datasetId,
    projectId: cleanString(value.projectId) ?? filters?.projectId,
    resourceId: cleanString(value.resourceId) ?? datasetId,
    ...(cleanString(value.resourceType) ? { resourceType: cleanString(value.resourceType) } : {}),
    name: cleanString(value.name) ?? datasetId,
    path: cleanString(value.path) ?? `/${filters?.projectId ?? "project"}/datasets/${datasetId}`,
    schema
  };
}

function validatedRatio(value: unknown, fallback: number, label: string): number {
  if (value === undefined) return fallback;
  if (typeof value === "number" && Number.isFinite(value) && value > 0 && value < 1) return value;
  throw new PlatformModelStudioError(`model studio ${label} must be a finite number greater than 0 and less than 1`, 400);
}

function scopedProjectBinding(
  filters: PlatformProjectContextFilters | undefined,
  resourceType: ModelStudioProjectBinding["resourceType"],
  fallbackResourceId: string,
  resourceName: string
) {
  if (!filters?.projectId) return undefined;
  return {
    projectId: filters.projectId,
    resourceId: filters.resourceId ?? fallbackResourceId,
    resourceType,
    resourceName
  };
}

function trainingJobProjectBinding(
  requestBinding: ModelStudioProjectBinding | undefined,
  filters: PlatformProjectContextFilters | undefined,
  fallbackResourceId: string,
  resourceName: string
): ModelStudioProjectBinding {
  if (!filters?.projectId || !filters.resourceId || filters.resourceType !== MODEL_TRAINING_JOB_RESOURCE_TYPE) {
    throw new PlatformModelStudioError("model studio training job creation requires projectId, resourceId, and resourceType model-training-job", 400);
  }
  const binding = requestBinding ?? scopedProjectBinding(filters, MODEL_TRAINING_JOB_RESOURCE_TYPE, fallbackResourceId, resourceName);
  if (!binding) {
    throw new PlatformModelStudioError("model studio training job creation requires project binding", 400);
  }
  if (
    binding.projectId !== filters.projectId ||
    binding.resourceId !== filters.resourceId ||
    binding.resourceType !== MODEL_TRAINING_JOB_RESOURCE_TYPE
  ) {
    throw new PlatformModelStudioError("model studio training job project binding must match request scope", 409);
  }
  return {
    ...binding,
    resourceName: cleanString(binding.resourceName) ?? resourceName
  };
}

function cleanString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function requiredModelStudioActor(value: unknown, label: string): string {
  const actor = cleanString(value);
  if (!actor) throw new PlatformModelStudioError(`${label} verified actor is required`, 401);
  return actor;
}
