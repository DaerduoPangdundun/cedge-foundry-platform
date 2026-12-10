import type { ModelStudioModelRecord, ModelStudioTrainingJobRecord } from "#shared";
import type { PlatformPersistenceWriteOperation } from "../../core/persistence/platform_persistence_service.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectResourceCreateRequest,
  PlatformProjectResourceUpdateRequest,
  PlatformProjectService
} from "../projects/platform_project_contract.js";
import { propagatedProjectAccessElevation } from "../projects/access/platform_project_access_elevation.js";

export interface ModelStudioProjectResourceSyncOptions extends PlatformProjectAccessOptions {
  projects?: PlatformProjectService;
}

export async function trainingJobProjectResourceWriteOperations(
  job: ModelStudioTrainingJobRecord,
  options: ModelStudioProjectResourceSyncOptions
): Promise<PlatformPersistenceWriteOperation[]> {
  const binding = job.projectBinding;
  if (!options.projects || !binding) return [];
  return projectResourceWriteOperations(
    options.projects,
    binding.projectId,
    binding.resourceId,
    trainingJobUpdateRequest(job, options),
    trainingJobCreateRequest(job, options)
  );
}

export async function modelProjectResourceWriteOperations(
  model: ModelStudioModelRecord,
  options: ModelStudioProjectResourceSyncOptions
): Promise<PlatformPersistenceWriteOperation[]> {
  const binding = model.projectBinding;
  if (!options.projects || !binding) return [];
  return projectResourceWriteOperations(
    options.projects,
    binding.projectId,
    binding.resourceId,
    modelUpdateRequest(model, options),
    modelCreateRequest(model, options)
  );
}

export async function upsertTrainingJobProjectResource(
  job: ModelStudioTrainingJobRecord,
  options: ModelStudioProjectResourceSyncOptions
): Promise<void> {
  const binding = job.projectBinding;
  if (!options.projects || !binding) return;
  const updateRequest = trainingJobUpdateRequest(job, options);
  try {
    await options.projects.updateResource(binding.projectId, binding.resourceId, updateRequest);
    return;
  } catch (error) {
    if (!isStatusError(error, 404)) throw error;
  }
  const createRequest = trainingJobCreateRequest(job, options);
  await options.projects.createResource(binding.projectId, createRequest);
}

export async function upsertModelProjectResource(
  model: ModelStudioModelRecord,
  options: ModelStudioProjectResourceSyncOptions
): Promise<void> {
  const binding = model.projectBinding;
  if (!options.projects || !binding) return;
  const updateRequest = modelUpdateRequest(model, options);
  try {
    await options.projects.updateResource(binding.projectId, binding.resourceId, updateRequest);
    return;
  } catch (error) {
    if (!isStatusError(error, 404)) throw error;
  }
  const createRequest = modelCreateRequest(model, options);
  await options.projects.createResource(binding.projectId, createRequest);
}

async function projectResourceWriteOperations(
  projects: PlatformProjectService,
  projectId: string,
  resourceId: string,
  updateRequest: PlatformProjectResourceUpdateRequest,
  createRequest: PlatformProjectResourceCreateRequest
): Promise<PlatformPersistenceWriteOperation[]> {
  if (!projects.getResourceUpdateOperations || !projects.getResourceCreateOperations) {
    throw new Error("atomic Model Studio project resource persistence is unavailable");
  }
  try {
    return (await projects.getResourceUpdateOperations(projectId, resourceId, updateRequest)).operations;
  } catch (error) {
    if (!isStatusError(error, 404)) throw error;
  }
  return (await projects.getResourceCreateOperations(projectId, createRequest)).operations;
}

function trainingJobUpdateRequest(
  job: ModelStudioTrainingJobRecord,
  options: ModelStudioProjectResourceSyncOptions
): PlatformProjectResourceUpdateRequest {
  const binding = job.projectBinding!;
  return {
    name: binding.resourceName,
    status: "active",
    icon: "learning",
    section: "modelStudio",
    actor: requireProjectResourceActor(options.actor),
    ...projectAccessOptions(options),
    tags: ["model-studio", "training-job"],
    metadata: trainingJobProjectResourceMetadata(job)
  };
}

function trainingJobCreateRequest(
  job: ModelStudioTrainingJobRecord,
  options: ModelStudioProjectResourceSyncOptions
): PlatformProjectResourceCreateRequest {
  const binding = job.projectBinding!;
  return {
    resourceId: binding.resourceId,
    name: binding.resourceName,
    kind: "workspace",
    resourceType: binding.resourceType,
    icon: "learning",
    status: "active",
    section: "modelStudio",
    actor: requireProjectResourceActor(options.actor),
    ...projectAccessOptions(options),
    tags: ["model-studio", "training-job"],
    metadata: trainingJobProjectResourceMetadata(job)
  };
}

function modelUpdateRequest(
  model: ModelStudioModelRecord,
  options: ModelStudioProjectResourceSyncOptions
): PlatformProjectResourceUpdateRequest {
  const binding = model.projectBinding!;
  return {
    name: binding.resourceName,
    status: "active",
    icon: "cube",
    section: "modelStudio",
    actor: requireProjectResourceActor(options.actor),
    ...projectAccessOptions(options),
    tags: ["model-studio", "model", model.status],
    metadata: modelProjectResourceMetadata(model)
  };
}

function modelCreateRequest(
  model: ModelStudioModelRecord,
  options: ModelStudioProjectResourceSyncOptions
): PlatformProjectResourceCreateRequest {
  const binding = model.projectBinding!;
  return {
    resourceId: binding.resourceId,
    name: binding.resourceName,
    kind: "workspace",
    resourceType: binding.resourceType,
    icon: "cube",
    status: "active",
    section: "modelStudio",
    actor: requireProjectResourceActor(options.actor),
    ...projectAccessOptions(options),
    tags: ["model-studio", "model", model.status],
    metadata: modelProjectResourceMetadata(model)
  };
}

export function trainingJobProjectResourceMetadata(job: ModelStudioTrainingJobRecord): Record<string, unknown> {
  return {
    artifactType: "model-training-job",
    source: "model-studio",
    jobId: job.jobId,
    taskType: job.taskType,
    framework: job.framework,
    status: job.status,
    inputDatasetId: job.inputDataset.datasetId,
    inputDatasetSourceId: job.inputDataset.sourceId,
    inputDatasetProjectId: job.inputDataset.projectId,
    inputDatasetResourceId: job.inputDataset.resourceId,
    inputDatasetResourceType: job.inputDataset.resourceType,
    inputDatasetPath: job.inputDataset.path,
    evaluationDatasetId: job.evaluationDataset?.datasetId,
    evaluationDatasetSourceId: job.evaluationDataset?.sourceId,
    evaluationDatasetProjectId: job.evaluationDataset?.projectId,
    evaluationDatasetResourceId: job.evaluationDataset?.resourceId,
    evaluationDatasetResourceType: job.evaluationDataset?.resourceType,
    evaluationDatasetPath: job.evaluationDataset?.path,
    targetColumn: job.targetColumn,
    featureColumns: [...job.featureColumns],
    runtimeJobRef: job.runtimeJobRef,
    runtimeArtifactUri: job.runtimeArtifactUri,
    runtimeArtifactDigest: job.runtimeArtifactDigest,
    runtimeDatasetEvidence: job.runtimeDatasetEvidence,
    outputModelId: job.outputModelId,
    outputVersionId: job.outputVersionId,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt
  };
}

export function modelProjectResourceMetadata(model: ModelStudioModelRecord): Record<string, unknown> {
  const latestVersion = model.versions.find((version) => version.versionId === model.latestVersionId) ?? model.versions[0];
  return {
    artifactType: "model",
    source: "model-studio",
    modelId: model.modelId,
    taskType: model.taskType,
    status: model.status,
    latestVersionId: model.latestVersionId,
    latestArtifactUri: latestVersion?.artifactUri,
    latestArtifactDigest: latestVersion?.artifactDigest,
    latestDatasetEvidence: latestVersion?.datasetEvidence,
    latestContractDigest: latestVersion?.contractDigest,
    latestTrainingJobId: latestVersion?.trainingJobId,
    versionCount: model.versions.length,
    createdAt: model.createdAt,
    updatedAt: model.updatedAt
  };
}

function isStatusError(error: unknown, status: number): boolean {
  return Boolean(error && typeof error === "object" && "status" in error && (error as { status?: unknown }).status === status);
}

function cleanString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function requireProjectResourceActor(actor: unknown): string {
  const value = cleanString(actor);
  if (!value) {
    throw new Error("model studio project resource sync requires verified actor");
  }
  return value;
}

function projectAccessOptions(options: ModelStudioProjectResourceSyncOptions): PlatformProjectAccessOptions {
  return {
    ...(options.organizationId ? { organizationId: options.organizationId } : {}),
    ...(options.spaceId ? { spaceId: options.spaceId } : {}),
    ...propagatedProjectAccessElevation(options),
    ...(options.actorGroups?.length ? { actorGroups: options.actorGroups } : {})
  };
}
