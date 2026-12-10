import type {
  ModelStudioModelRecord,
  ModelStudioTrainingJobRecord,
  ModelStudioWorkspaceResponse
} from "#shared";
import type { PlatformProjectContextFilters } from "../projects/access/project_context_filtering.js";
import { modelRuntimeDescriptor } from "./platform_model_studio_runtime.js";

export function modelStudioWorkspaceResponse(
  models: ModelStudioModelRecord[],
  trainingJobs: ModelStudioTrainingJobRecord[],
  filters?: PlatformProjectContextFilters,
  runtime: ModelStudioWorkspaceResponse["runtime"] = modelRuntimeDescriptor()
): ModelStudioWorkspaceResponse {
  const directlyScopedModels = models.filter((model) => matchesScope(model.projectBinding, filters));
  const directlyScopedJobs = trainingJobs.filter((job) => matchesScope(job.projectBinding, filters));
  const relatedJobIds = new Set(directlyScopedModels.flatMap((model) => model.versions.map((version) => version.trainingJobId).filter((value): value is string => Boolean(value))));
  const relatedModelIds = new Set(directlyScopedJobs.map((job) => job.outputModelId).filter((value): value is string => Boolean(value)));
  const scopedModels = uniqueByModelId([
    ...directlyScopedModels,
    ...models.filter((model) => relatedModelIds.has(model.modelId) && matchesProject(model.projectBinding, filters))
  ]);
  const scopedJobs = uniqueByJobId([
    ...directlyScopedJobs,
    ...trainingJobs.filter((job) => relatedJobIds.has(job.jobId) && matchesProject(job.projectBinding, filters))
  ]);
  const generatedAt = new Date().toISOString();
  return {
    ok: true,
    kind: "model_studio_workspace",
    generatedAt,
    runtime,
    summary: {
      models: scopedModels.length,
      publishedModels: scopedModels.filter((model) => model.status === "published").length,
      trainingJobs: scopedJobs.length,
      runningJobs: scopedJobs.filter((job) => job.status === "running" || job.status === "queued").length,
      failedJobs: scopedJobs.filter((job) => job.status === "failed").length
    },
    models: scopedModels,
    trainingJobs: scopedJobs,
    nextActions: [
      "Attach the model-runtime worker before executing training jobs.",
      "Publish successful training outputs as Model resources.",
      "Expose published models to Pipeline Builder as trained model nodes."
    ]
  };
}

function matchesScope(
  binding: ModelStudioModelRecord["projectBinding"] | ModelStudioTrainingJobRecord["projectBinding"],
  filters?: PlatformProjectContextFilters
): boolean {
  if (!filters?.projectId) return true;
  if (!binding) return false;
  if (binding.projectId !== filters.projectId) return false;
  if (filters.resourceId && binding.resourceId !== filters.resourceId) return false;
  if (filters.resourceType && binding.resourceType !== filters.resourceType) return false;
  return true;
}

function matchesProject(
  binding: ModelStudioModelRecord["projectBinding"] | ModelStudioTrainingJobRecord["projectBinding"],
  filters?: PlatformProjectContextFilters
): boolean {
  if (!filters?.projectId) return true;
  return binding?.projectId === filters.projectId;
}

function uniqueByModelId(models: ModelStudioModelRecord[]): ModelStudioModelRecord[] {
  const seen = new Set<string>();
  return models.filter((model) => {
    if (seen.has(model.modelId)) return false;
    seen.add(model.modelId);
    return true;
  });
}

function uniqueByJobId(jobs: ModelStudioTrainingJobRecord[]): ModelStudioTrainingJobRecord[] {
  const seen = new Set<string>();
  return jobs.filter((job) => {
    if (seen.has(job.jobId)) return false;
    seen.add(job.jobId);
    return true;
  });
}
