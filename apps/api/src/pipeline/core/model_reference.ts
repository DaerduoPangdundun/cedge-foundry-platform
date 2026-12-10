import {
  MODEL_RESOURCE_TYPE,
  type ModelStudioModelRecord
} from "#shared";
import type {
  PipelineModelResourceBinding,
  PipelineTrainedModelReference
} from "#shared/pipeline";
import type { PlatformModelStudioService } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformProjectContextFilters } from "../../platform/projects/access/project_context_filtering.js";

export interface PipelineResolvedModelReference {
  model: PipelineTrainedModelReference;
  diagnostics: string[];
}

export async function resolvePipelineModelReference(
  reference: PipelineTrainedModelReference,
  modelStudio: PlatformModelStudioService | undefined,
  scope: PlatformProjectContextFilters
): Promise<PipelineResolvedModelReference> {
  if (!modelStudio) {
    return {
      model: reference,
      diagnostics: ["Model Studio service is not configured; using the model reference supplied by the pipeline request."]
    };
  }

  const workspace = await modelStudio.workspace(scope.projectId ? { projectId: scope.projectId } : {});
  const model = workspace.models.find((candidate) => modelMatchesReference(candidate, reference));
  if (!model) {
    return {
      model: reference,
      diagnostics: [`Model Studio model not found: ${reference.modelId}.`]
    };
  }

  const version = model.versions.find((candidate) => candidate.versionId === reference.modelVersionId)
    ?? model.versions.find((candidate) => candidate.versionId === model.latestVersionId)
    ?? model.versions[0];
  if (!version) {
    return {
      model: {
        ...reference,
        modelId: model.modelId,
        modelName: model.name,
        modelResource: modelResourceBinding(model) ?? reference.modelResource
      },
      diagnostics: [`Model Studio model has no published versions: ${model.modelId}.`]
    };
  }

  return {
    model: {
      modelId: model.modelId,
      modelName: model.name,
      modelVersionId: version.versionId,
      modelResource: modelResourceBinding(model) ?? reference.modelResource,
      artifactUri: version.artifactUri ?? reference.artifactUri,
      adapterKind: version.adapter.kind,
      inputSchema: version.inputSchema,
      outputSchema: version.outputSchema
    },
    diagnostics: reference.modelVersionId === version.versionId
      ? []
      : [`Requested model version ${reference.modelVersionId} was not found; using ${version.versionId}.`]
  };
}

function modelMatchesReference(
  model: ModelStudioModelRecord,
  reference: PipelineTrainedModelReference
): boolean {
  if (model.modelId === reference.modelId) return true;
  if (reference.modelResource?.resourceId && model.projectBinding?.resourceId === reference.modelResource.resourceId) {
    return true;
  }
  return false;
}

function modelResourceBinding(model: ModelStudioModelRecord): PipelineModelResourceBinding | undefined {
  const binding = model.projectBinding;
  if (!binding || binding.resourceType !== MODEL_RESOURCE_TYPE) return undefined;
  return {
    projectId: binding.projectId,
    resourceId: binding.resourceId,
    resourceType: MODEL_RESOURCE_TYPE,
    resourceName: binding.resourceName
  };
}
