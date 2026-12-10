import {MODEL_RESOURCE_TYPE, MODEL_TRAINING_JOB_RESOURCE_TYPE, type ModelStudioModelRecord, type ModelStudioModelVersionRecord, type ModelStudioTrainingJobRecord} from "#shared";
import type {PlatformModelStudioService} from "../../../core/runtime/platform_runtime_services.js";
import {PlatformOperationError, type PlatformOperationContext} from "../../operations/platform_operation_registry.js";
import {platformOperationAuthorityDigest as hash, resolvePlatformOperationProjectAuthority, type PlatformOperationAuthorityServices} from "../../operations/platform_operation_project_authority.js";
import type {ModelStudioOperationAction} from "./model_studio_operation_contract.js";
export interface ModelStudioOperationServices extends PlatformOperationAuthorityServices {modelStudio(): PlatformModelStudioService | undefined}
export const modelStudioOperationUnavailable = (message = "Model Studio record or its current resource authority is unavailable.", status = 409): never => {
  throw new PlatformOperationError("model_studio_unavailable", message, status);
};
export async function modelStudioOperationAuthority(services: ModelStudioOperationServices, context: PlatformOperationContext, action: ModelStudioOperationAction) {
  context.signal?.throwIfAborted();
  return resolvePlatformOperationProjectAuthority(services, context, {requireActiveResource: true,
    resourceTypes: [action === "trainingJob" || action === "trainingJobs" ? MODEL_TRAINING_JOB_RESOURCE_TYPE : MODEL_RESOURCE_TYPE]});
}
type Current = Awaited<ReturnType<typeof modelStudioOperationAuthority>>;
export async function modelStudioOperationSources(services: ModelStudioOperationServices, current: Current, context: PlatformOperationContext,
  action: ModelStudioOperationAction, input: Readonly<Record<string, unknown>>) {
  const native = services.modelStudio();
  if (!native?.snapshot) return modelStudioOperationUnavailable("Read-only Model Studio snapshots are unavailable.", 503);
  const projects = services.projects();
  if (!projects?.getResource) return modelStudioOperationUnavailable("Native model resource reads are unavailable.", 503);
  const getResource = projects.getResource.bind(projects);
  const projectId = current.project!.projectId;
  const snapshot = await native.snapshot({...current.projectAccess, projectId,
    ...(current.resource ? {resourceId: current.resource.resourceId, resourceType: current.resource.resourceType} : {})});
  const sources = new Map<string, string>();
  async function visible(record: ModelStudioModelRecord | ModelStudioTrainingJobRecord, resourceType: string, identity: string) {
    context.signal?.throwIfAborted();
    const binding = record.projectBinding;
    if (!binding || binding.projectId !== projectId || binding.resourceType !== resourceType
      || current.resource && current.resource.resourceId !== binding.resourceId) return false;
    try {
      const resource = (await getResource(projectId, binding.resourceId, current.projectAccess)).resource;
      if (!resource || resource.projectId !== projectId || resource.resourceId !== binding.resourceId || resource.resourceType !== resourceType
        || resource.status !== "active" || resource.metadata?.source !== "model-studio"
        || resource.metadata[resourceType === MODEL_RESOURCE_TYPE ? "modelId" : "jobId"] !== identity) return false;
      sources.set(`${resourceType}/${identity}`, hash({record, resource}));
      return true;
    } catch (error) {
      if ([403, 404].includes((error as {status?: number})?.status ?? 0)) return false;
      throw error;
    }
  }
  const models: ModelStudioModelRecord[] = [], jobs: ModelStudioTrainingJobRecord[] = [];
  // No training dataset paths, runtime configuration, artifacts or diagnostics
  // leave the domain. Each included record has its own current resource ACL.
  if (action !== "trainingJobs" && action !== "trainingJob") {
    for (const model of snapshot.models) if ((!input.modelId || model.modelId === input.modelId)
      && await visible(model, MODEL_RESOURCE_TYPE, model.modelId)) models.push(model);
  } else {
    for (const job of snapshot.trainingJobs) if ((!input.jobId || job.jobId === input.jobId)
      && await visible(job, MODEL_TRAINING_JOB_RESOURCE_TYPE, job.jobId)) jobs.push(job);
  }
  return {models, jobs, sources};
}
export type ModelStudioOperationSources = Awaited<ReturnType<typeof modelStudioOperationSources>>;
const normalized = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
export function publicModelStudioModel(model: ModelStudioModelRecord, sources: ModelStudioOperationSources) {
  return normalized({modelId: model.modelId, resourceId: model.projectBinding!.resourceId, name: model.name, description: model.description,
    status: model.status, taskType: model.taskType, latestVersionId: model.latestVersionId, versionCount: model.versions.length,
    updatedAt: model.updatedAt, sha256: sources.sources.get(`${MODEL_RESOURCE_TYPE}/${model.modelId}`)!});
}
export function publicModelStudioVersion(version: ModelStudioModelVersionRecord) {
  return normalized({versionId: version.versionId, modelId: version.modelId, status: version.status, framework: version.framework,
    createdAt: version.createdAt,
    inputSchema: version.inputSchema.map(({id, label, type, required}) => ({id, label, type, required})),
    outputSchema: version.outputSchema.map(({id, label, type, required}) => ({id, label, type, required})),
    metrics: publicMetrics(version.metrics), sha256: hash(version)});
}
export function publicModelStudioJob(job: ModelStudioTrainingJobRecord, sources: ModelStudioOperationSources) {
  return normalized({jobId: job.jobId, resourceId: job.projectBinding!.resourceId, name: job.name, status: job.status, taskType: job.taskType,
    framework: job.framework, createdAt: job.createdAt, updatedAt: job.updatedAt, metrics: publicMetrics(job.metrics),
    sha256: sources.sources.get(`${MODEL_TRAINING_JOB_RESOURCE_TYPE}/${job.jobId}`)!});
}
function publicMetrics(metrics: ModelStudioModelVersionRecord["metrics"]) {
  return metrics.map(({id, label, value, unit, direction}) => ({id, label, value, ...(unit !== undefined ? {unit} : {}), ...(direction ? {direction} : {})}));
}
