import type {
  ModelStudioModelRecord,
  ModelStudioModelVersionRecord,
  ModelStudioTrainingJobRecord
} from "#shared";
import { MODEL_RESOURCE_TYPE } from "#shared";
import { withModelStudioVersionContract } from "./platform_model_studio_contract.js";

export interface ModelStudioTrainingPublicationResult {
  job: ModelStudioTrainingJobRecord;
  model: ModelStudioModelRecord;
}

export function publishModelFromSucceededTrainingJob(
  job: ModelStudioTrainingJobRecord,
  models: ModelStudioModelRecord[],
  publishedAt: string
): ModelStudioTrainingPublicationResult | null {
  if (job.status !== "succeeded" || !job.runtimeArtifactDigest) return null;
  const modelId = job.outputModelId ?? modelIdFromTrainingJob(job);
  const versionId = job.outputVersionId ?? versionIdFromTrainingJob(job);
  const existing = models.find((model) => model.modelId === modelId);
  if (existing?.versions.some((version) => version.versionId === versionId) && job.outputModelId && job.outputVersionId) {
    return null;
  }

  const modelName = existing?.name ?? modelNameFromTrainingJob(job);
  const rawVersion = modelVersionFromTrainingJob(job, modelId, versionId, publishedAt);
  const version = withModelStudioVersionContract({ modelId, taskType: job.taskType }, rawVersion);
  const existingPublishedVersion = existing?.status === "published"
    ? existing.versions.find((item) => item.versionId === existing.latestVersionId && item.status === "published")
    : undefined;
  const model: ModelStudioModelRecord = {
    modelId,
    name: modelName,
    description: existing?.description ?? `Published from ${job.name}.`,
    status: existingPublishedVersion ? "published" : "validated",
    taskType: job.taskType,
    createdAt: existing?.createdAt ?? publishedAt,
    updatedAt: publishedAt,
    createdBy: existing?.createdBy ?? job.createdBy,
    ...(modelProjectBinding(job, modelId, modelName) ? { projectBinding: modelProjectBinding(job, modelId, modelName) } : {}),
    latestVersionId: existingPublishedVersion?.versionId ?? versionId,
    versions: uniqueVersions([version, ...(existing?.versions ?? [])]),
    consumers: existing?.consumers ?? []
  };

  return {
    job: {
      ...job,
      outputModelId: modelId,
      outputVersionId: versionId,
      diagnostics: uniqueStrings([
        ...job.diagnostics,
        `Registered validated Model Studio model ${modelId} version ${versionId}; explicit promotion is still required.`
      ])
    },
    model
  };
}

function modelVersionFromTrainingJob(
  job: ModelStudioTrainingJobRecord,
  modelId: string,
  versionId: string,
  publishedAt: string
): ModelStudioModelVersionRecord {
  const inputSchema = job.inputDataset.schema.filter((field) => field.id !== job.targetColumn);
  const target = job.inputDataset.schema.find((field) => field.id === job.targetColumn) ?? {
    id: job.targetColumn,
    label: job.targetColumn,
    type: "double" as const,
    required: true
  };
  return {
    versionId,
    modelId,
    status: "validated",
    framework: job.framework,
    createdAt: publishedAt,
    createdBy: job.createdBy,
    artifactUri: job.runtimeArtifactUri ?? `model-artifacts://${job.runtimeJobRef ?? job.jobId}`,
    artifactDigest: job.runtimeArtifactDigest,
    ...(job.runtimeDatasetEvidence ? { datasetEvidence: job.runtimeDatasetEvidence } : {}),
    adapter: {
      kind: adapterKind(job.framework),
      entrypoint: job.framework === "onnx" ? "model/model.onnx" : "model/predict.py"
    },
    inputSchema,
    outputSchema: [...inputSchema, target],
    metrics: [...job.metrics],
    trainingJobId: job.jobId
  };
}

function modelProjectBinding(
  job: ModelStudioTrainingJobRecord,
  modelId: string,
  modelName: string
): ModelStudioModelRecord["projectBinding"] {
  if (!job.projectBinding) return undefined;
  return {
    projectId: job.projectBinding.projectId,
    resourceId: modelId,
    resourceType: MODEL_RESOURCE_TYPE,
    resourceName: modelName
  };
}

function adapterKind(framework: ModelStudioTrainingJobRecord["framework"]): ModelStudioModelVersionRecord["adapter"]["kind"] {
  if (framework === "onnx") return "onnx";
  if (framework === "sklearn" || framework === "xgboost") return "sklearn";
  return "python";
}

function modelIdFromTrainingJob(job: ModelStudioTrainingJobRecord): string {
  const source = job.projectBinding?.resourceId ?? job.jobId;
  const withoutTrainingPrefix = source
    .replace(/^model-training-/, "model-")
    .replace(/^train-/, "model-");
  const id = safeId(withoutTrainingPrefix);
  return id.startsWith("model-") ? id : `model-${id}`;
}

function versionIdFromTrainingJob(job: ModelStudioTrainingJobRecord): string {
  const source = safeId(job.jobId.replace(/^train-/, ""));
  return source.startsWith("version-") ? source : `version-${source}`;
}

function modelNameFromTrainingJob(job: ModelStudioTrainingJobRecord): string {
  const base = job.name.replace(/\btraining\b/gi, "").trim().replace(/\s+/g, " ");
  return `${base || job.name} Model`;
}

function uniqueVersions(versions: ModelStudioModelVersionRecord[]): ModelStudioModelVersionRecord[] {
  const seen = new Set<string>();
  return versions.filter((version) => {
    if (seen.has(version.versionId)) return false;
    seen.add(version.versionId);
    return true;
  });
}

function uniqueStrings(values: string[]): string[] {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean)));
}

function safeId(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9_.-]+/g, "-").replace(/^-+|-+$/g, "") || "model";
}
