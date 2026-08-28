import {
  MODEL_RESOURCE_TYPE,
  MODEL_TRAINING_JOB_RESOURCE_TYPE,
  type ModelStudioModelRecord,
  type ModelStudioModelVersionRecord,
  type ModelStudioProjectBinding,
  type ModelStudioTrainingJobRecord
} from "#shared";
import { withProjectIdQuery, withProjectResourceQuery } from "../../../shared/project-query";
import type { FileExplorerRecord, Selection } from "../../../shared/types";

export function modelStudioPath(projectContext: FileExplorerRecord | null, selection: Selection): string {
  const binding = modelStudioBindingFromSelection(selection, projectContext);
  if (binding) {
    return withProjectResourceQuery("/api/model-studio", binding.projectId, binding.resourceId, binding.resourceType);
  }
  return withProjectIdQuery("/api/model-studio", projectContext?.kind === "project" ? projectContext.id : undefined);
}

export function hasModelStudioProjectScope(projectContext: FileExplorerRecord | null, selection: Selection): boolean {
  return Boolean(modelStudioBindingFromSelection(selection, projectContext) || projectContext?.kind === "project");
}

export function modelStudioTrainingJobPath(projectBinding: ModelStudioProjectBinding | null, projectContext: FileExplorerRecord | null): string {
  if (projectBinding) {
    return withProjectResourceQuery(
      "/api/model-studio/training-jobs",
      projectBinding.projectId,
      projectBinding.resourceId,
      projectBinding.resourceType
    );
  }
  return withProjectIdQuery("/api/model-studio/training-jobs", projectContext?.kind === "project" ? projectContext.id : undefined);
}

export function modelStudioModelVersionPromotePath(
  model: ModelStudioModelRecord,
  version: ModelStudioModelVersionRecord,
  projectContext: FileExplorerRecord | null,
  selection: Selection
): string {
  const basePath = `/api/model-studio/models/${encodeURIComponent(model.modelId)}/versions/${encodeURIComponent(version.versionId)}/promote`;
  const selectionBinding = modelStudioBindingFromSelection(selection, projectContext);
  const modelBinding = model.projectBinding?.resourceType === MODEL_RESOURCE_TYPE ? model.projectBinding : null;
  const binding = modelBinding ?? (selectionBinding?.resourceType === MODEL_RESOURCE_TYPE ? selectionBinding : null);
  if (binding) {
    return withProjectResourceQuery(basePath, binding.projectId, binding.resourceId, binding.resourceType);
  }
  return withProjectIdQuery(basePath, projectContext?.kind === "project" ? projectContext.id : undefined);
}

export function modelStudioDirectDeploymentPath(
  model: ModelStudioModelRecord,
  version: ModelStudioModelVersionRecord,
  projectContext: FileExplorerRecord | null,
  selection: Selection
): string {
  return modelStudioModelActionPath(
    `/api/model-studio/models/${encodeURIComponent(model.modelId)}/versions/${encodeURIComponent(version.versionId)}/deployment`,
    model,
    projectContext,
    selection
  );
}

export function modelStudioPublishFunctionPath(
  model: ModelStudioModelRecord,
  deploymentId: string,
  projectContext: FileExplorerRecord | null,
  selection: Selection
): string {
  return modelStudioModelActionPath(
    `/api/model-studio/models/${encodeURIComponent(model.modelId)}/deployments/${encodeURIComponent(deploymentId)}/publish-function`,
    model,
    projectContext,
    selection
  );
}

function modelStudioModelActionPath(
  basePath: string,
  model: ModelStudioModelRecord,
  projectContext: FileExplorerRecord | null,
  selection: Selection
): string {
  const selectionBinding = modelStudioBindingFromSelection(selection, projectContext);
  const modelBinding = model.projectBinding?.resourceType === MODEL_RESOURCE_TYPE ? model.projectBinding : null;
  const binding = modelBinding ?? (selectionBinding?.resourceType === MODEL_RESOURCE_TYPE ? selectionBinding : null);
  return binding
    ? withProjectResourceQuery(basePath, binding.projectId, binding.resourceId, binding.resourceType)
    : withProjectIdQuery(basePath, projectContext?.kind === "project" ? projectContext.id : undefined);
}

export function modelStudioNewTrainingBinding(projectContext: FileExplorerRecord | null, name: string): ModelStudioProjectBinding | null {
  if (projectContext?.kind !== "project") return null;
  return {
    projectId: projectContext.id,
    resourceId: modelStudioTrainingJobResourceId(name),
    resourceType: MODEL_TRAINING_JOB_RESOURCE_TYPE,
    resourceName: name
  };
}

export function modelStudioTrainingBindingForCreate(
  projectContext: FileExplorerRecord | null,
  selection: Selection,
  name: string
): ModelStudioProjectBinding | null {
  const selectedBinding = modelStudioBindingFromSelection(selection, projectContext);
  if (selectedBinding?.resourceType === MODEL_TRAINING_JOB_RESOURCE_TYPE) {
    return {
      ...selectedBinding,
      resourceName: selectedBinding.resourceName || name
    };
  }
  return modelStudioNewTrainingBinding(projectContext, name);
}

export function modelStudioTrainingJobResourceId(name: string): string {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48);
  return `model-training-${slug || "new"}-${Date.now().toString(36)}`;
}

export function modelStudioBindingFromSelection(selection: Selection, projectContext: FileExplorerRecord | null): ModelStudioProjectBinding | null {
  if (!selection) return null;
  const binding = modelStudioBindingFromUnknown(selection.payload);
  if (binding && (!projectContext?.id || binding.projectId === projectContext.id)) return binding;
  if (binding) return null;
  if (selection.type !== "model" && selection.type !== "modelTrainingJob") return null;
  if (projectContext?.kind !== "project") return null;
  return {
    projectId: projectContext.id,
    resourceId: selection.id,
    resourceType: selection.type === "model" ? MODEL_RESOURCE_TYPE : MODEL_TRAINING_JOB_RESOURCE_TYPE,
    resourceName: selection.id
  };
}

export function modelStudioBindingFromUnknown(value: unknown): ModelStudioProjectBinding | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const nestedResource = "resource" in value ? (value as { resource?: unknown }).resource : null;
  const binding = "projectBinding" in value ? (value as { projectBinding?: unknown }).projectBinding : value;
  const directBinding = modelStudioBindingFromRecord(binding);
  if (directBinding) return directBinding;
  return modelStudioBindingFromUnknown(nestedResource);
}

export function selectedModelForSelection(
  models: ModelStudioModelRecord[],
  trainingJobs: ModelStudioTrainingJobRecord[],
  selection: Selection,
  projectContext: FileExplorerRecord | null
): ModelStudioModelRecord | null {
  if (!selection) return null;
  const explicitBinding = modelStudioBindingFromUnknown(selection.payload);
  if (explicitBinding && projectContext?.id && explicitBinding.projectId !== projectContext.id) return null;
  const binding = modelStudioBindingFromSelection(selection, projectContext);
  if (binding?.resourceType === MODEL_RESOURCE_TYPE) {
    return models.find((model) => model.modelId === binding.resourceId || model.projectBinding?.resourceId === binding.resourceId) ?? null;
  }
  if (binding?.resourceType === MODEL_TRAINING_JOB_RESOURCE_TYPE) {
    const job = trainingJobs.find((item) => item.jobId === binding.resourceId || item.projectBinding?.resourceId === binding.resourceId);
    const modelId = job?.outputModelId;
    if (modelId) return models.find((model) => model.modelId === modelId) ?? null;
    return models.find((model) => model.versions.some((version) => version.trainingJobId === binding.resourceId || version.trainingJobId === job?.jobId)) ?? null;
  }
  if (selection.type === "model") {
    return models.find((model) => model.modelId === selection.id || model.projectBinding?.resourceId === selection.id) ?? null;
  }
  if (selection.type === "modelTrainingJob") {
    const job = trainingJobs.find((item) => item.jobId === selection.id || item.projectBinding?.resourceId === selection.id);
    const modelId = job?.outputModelId;
    if (modelId) return models.find((model) => model.modelId === modelId) ?? null;
    return models.find((model) => model.versions.some((version) => version.trainingJobId === selection.id || version.trainingJobId === job?.jobId)) ?? null;
  }
  return null;
}

function modelStudioBindingFromRecord(binding: unknown): ModelStudioProjectBinding | null {
  if (!binding || typeof binding !== "object" || Array.isArray(binding)) return null;
  const record = binding as Record<string, unknown>;
  const projectId = stringValue(record.projectId);
  const resourceId = stringValue(record.resourceId);
  const resourceType = stringValue(record.resourceType);
  const resourceName = stringValue(record.resourceName) ?? stringValue(record.name);
  if (!projectId || !resourceId || !resourceName) return null;
  if (resourceType !== MODEL_RESOURCE_TYPE && resourceType !== MODEL_TRAINING_JOB_RESOURCE_TYPE) return null;
  return {
    projectId,
    resourceId,
    resourceType,
    resourceName
  };
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
